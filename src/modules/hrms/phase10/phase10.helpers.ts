import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import ExcelJS from 'exceljs';
import { fileTypeFromBuffer } from 'file-type';
import multer, { MulterError } from 'multer';
import { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { malwareScannerService } from '../../../services/security/malware-scanner.service.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import { extractClientIp, extractUserAgent } from '../../../utils/device.js';
import { decryptIdentityDocument, encryptIdentityDocument } from '../../../utils/encryption.js';
import type { RequestAuditMeta } from '../../admins/admin.types.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { sanitizeSpreadsheetCell } from '../attendance/attendance-export.service.js';
import { getTrustedServerNow } from '../attendance/clock.js';
import { readStreamToBuffer, UUID_REGEX } from '../hrms.constants.js';

export function getAuditMeta(req: Request, res: Response): RequestAuditMeta {
  return {
    requestId: res.locals.requestId ?? 'unknown',
    ipAddress: extractClientIp(req.ip),
    userAgent: extractUserAgent(req.header('user-agent')),
  };
}

export function assertUuid(id: string, fieldName = 'id'): string {
  if (!UUID_REGEX.test(id)) {
    throw ApiError.validation([{ field: fieldName, message: `${fieldName} must be a valid UUID` }]);
  }
  return id;
}

/**
 * Resolves the active EmployeeProfile for the authenticated user ONLY.
 * Never accepts another employee's ID from self-service payloads.
 */
export async function requireAuthenticatedEmployee(
  organizationId: string,
  userId: string,
  db: PrismaDbClient = prisma,
) {
  const employee = await db.employeeProfile.findFirst({
    where: { organizationId, userId },
    include: {
      user: { select: { id: true, fullName: true, email: true, isActive: true } },
      departmentAssignments: {
        where: { effectiveTo: null },
        orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
        take: 10,
      },
      assignments: {
        where: { revokedAt: null },
        select: { branchId: true, moduleId: true, assignmentRole: true },
      },
    },
  });
  if (!employee || !employee.user.isActive) {
    throw ApiError.forbidden(
      'Active employee profile is required for self-service operations',
      'EMPLOYEE_PROFILE_REQUIRED',
    );
  }
  return employee;
}

/**
 * Returns true if the employee has an active relationship to the requested branch
 * (via department assignment OR module assignment).
 */
export async function assertEmployeeEligibleForBranch(
  organizationId: string,
  employeeProfileId: string,
  branchId: string,
  db: PrismaDbClient = prisma,
): Promise<void> {
  const branch = await db.branch.findFirst({
    where: { id: branchId, organizationId, deletedAt: null },
    select: { id: true },
  });
  if (!branch) {
    throw ApiError.notFound('Branch not found in organization', 'BRANCH_NOT_FOUND');
  }
  const deptAssign = await db.employeeDepartmentAssignment.findFirst({
    where: { organizationId, employeeProfileId, branchId, effectiveTo: null },
    select: { id: true },
  });
  const modAssign = deptAssign
    ? null
    : await db.employeeModuleAssignment.findFirst({
        where: { organizationId, employeeProfileId, branchId, revokedAt: null },
        select: { id: true },
      });
  if (!deptAssign && !modAssign) {
    throw ApiError.forbidden(
      'Employee is not actively assigned to the requested branch',
      'BRANCH_ACCESS_DENIED',
    );
  }
}

/**
 * Decimal arithmetic helpers — never use JS floating-point math for authoritative balances.
 */
export function dec(value: Prisma.Decimal | string | number | null | undefined): Prisma.Decimal {
  if (value === null || value === undefined) return new Prisma.Decimal(0);
  if (value instanceof Prisma.Decimal) return value;
  return new Prisma.Decimal(value);
}

export function decAdd(a: Prisma.Decimal | string | number, b: Prisma.Decimal | string | number): Prisma.Decimal {
  return dec(a).plus(dec(b));
}

export function decSub(a: Prisma.Decimal | string | number, b: Prisma.Decimal | string | number): Prisma.Decimal {
  return dec(a).minus(dec(b));
}

export function decMax(a: Prisma.Decimal | string | number, b: Prisma.Decimal | string | number): Prisma.Decimal {
  const da = dec(a);
  const db = dec(b);
  return da.gte(db) ? da : db;
}

export function decMin(a: Prisma.Decimal | string | number, b: Prisma.Decimal | string | number): Prisma.Decimal {
  const da = dec(a);
  const db = dec(b);
  return da.lte(db) ? da : db;
}

/**
 * Multi-worker safe PostgreSQL advisory lock using existing `scheduled_job_locks` table.
 */
export async function runWithJobLock<T>(
  jobName: string,
  workerId: string,
  lockDurationMs: number,
  fn: () => Promise<T>,
  referenceTime?: Date,
): Promise<{ skippedDueToLock: true } | { skippedDueToLock: false; result: T }> {
  const now = referenceTime ?? getTrustedServerNow();
  const lockUntil = new Date(now.getTime() + lockDurationMs);

  const rows = await prisma.$queryRaw<Array<{ locked_by: string }>>`
    INSERT INTO "scheduled_job_locks" ("job_name", "locked_until", "locked_by", "updated_at")
    VALUES (${jobName}, ${lockUntil}::timestamptz, ${workerId}, NOW())
    ON CONFLICT ("job_name") DO UPDATE
    SET "locked_until" = ${lockUntil}::timestamptz,
        "locked_by" = ${workerId},
        "updated_at" = NOW()
    WHERE "scheduled_job_locks"."locked_until" < ${now}::timestamptz
    RETURNING "locked_by"
  `;

  if (rows.length === 0 || rows[0]?.locked_by !== workerId) {
    return { skippedDueToLock: true };
  }

  let status = 'COMPLETED';
  try {
    const result = await fn();
    return { skippedDueToLock: false, result };
  } catch (err) {
    status = 'FAILED';
    throw err;
  } finally {
    await prisma.scheduledJobLock.updateMany({
      where: { jobName, lockedBy: workerId },
      data: {
        lockedUntil: new Date(0),
        lastRunAt: getTrustedServerNow(),
        lastStatus: status,
      },
    });
  }
}

/**
 * Generic CSV / XLSX export builders protected against spreadsheet formula injection.
 */
export interface ExportColumn<T> {
  key: keyof T & string;
  header: string;
  width?: number;
}

function escapeCsvCell(value: unknown): string {
  const normalized: string | number =
    value === null || value === undefined
      ? ''
      : typeof value === 'number'
        ? value
        : typeof value === 'string'
          ? value
          : typeof value === 'boolean'
            ? String(value)
            : JSON.stringify(value);
  const safe = sanitizeSpreadsheetCell(normalized);
  const str = String(safe);
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvBuffer<T extends Record<string, unknown>>(
  columns: Array<ExportColumn<T>>,
  rows: T[],
): Buffer {
  const lines = [columns.map((c) => escapeCsvCell(c.header)).join(',')];
  for (const row of rows) {
    lines.push(columns.map((c) => escapeCsvCell(row[c.key])).join(','));
  }
  return Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
}

export async function buildXlsxBuffer<T extends Record<string, unknown>>(
  sheetName: string,
  columns: Array<ExportColumn<T>>,
  rows: T[],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Rajeev Healthcare ERP';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(sheetName.slice(0, 31), {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  sheet.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 18 }));
  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F4C81' } };
  for (const row of rows) {
    const safeRow: Record<string, string | number> = {};
    for (const c of columns) {
      const v = row[c.key];
      const normalized: string | number =
        v === null || v === undefined
          ? ''
          : typeof v === 'number'
            ? v
            : typeof v === 'string'
              ? v
              : typeof v === 'boolean'
                ? String(v)
                : JSON.stringify(v);
      safeRow[c.key] = sanitizeSpreadsheetCell(normalized);
    }
    sheet.addRow(safeRow);
  }
  const ab = await workbook.xlsx.writeBuffer();
  return Buffer.from(ab);
}

/**
 * Validated, encrypted private attachment upload & retrieval (PDF / JPG / JPEG / PNG / WEBP).
 */
const ALLOWED_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_EXTS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);
const TEMP_UPLOAD_DIR = path.join(os.tmpdir(), 'rajeev-erp-phase10-uploads');

function mapExt(mime: string): string {
  if (mime === 'application/pdf') return 'pdf';
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'bin';
}

export function createPhase10AttachmentUpload(
  fieldName: string,
  maxBytes: number,
  optional = false,
) {
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      try {
        fs.mkdirSync(TEMP_UPLOAD_DIR, { recursive: true, mode: 0o700 });
        cb(null, TEMP_UPLOAD_DIR);
      } catch (err) {
        cb(err as Error, TEMP_UPLOAD_DIR);
      }
    },
    filename: (_req, _file, cb) => {
      cb(null, `${crypto.randomUUID()}.upload`);
    },
  });

  const uploader = multer({
    storage,
    limits: { fileSize: maxBytes, files: 1, fields: 40, fieldSize: 64 * 1024 },
  }).single(fieldName);

  return (req: Request, res: Response, next: NextFunction): void => {
    const contentType = req.header('content-type') ?? '';
    if (optional && !contentType.toLowerCase().includes('multipart/form-data')) {
      next();
      return;
    }
    uploader(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            next(
              ApiError.badRequest(
                `Attachment exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB`,
                'FILE_TOO_LARGE',
              ),
            );
            return;
          }
          next(ApiError.badRequest(err.message, 'INVALID_FILE_UPLOAD'));
          return;
        }
        next(err);
        return;
      }
      next();
    });
  };
}

export async function validateAndEncryptAttachment(
  file: Express.Multer.File,
  storageKeyPrefix: string,
): Promise<{
  storageKey: string;
  originalFileName: string;
  mimeType: string;
  fileSize: number;
  isEncrypted: boolean;
}> {
  try {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      throw ApiError.badRequest(
        'Unsupported attachment file type. Allowed formats: PDF, JPG, JPEG, PNG, WEBP',
        'INVALID_FILE_TYPE',
      );
    }
    const rawBuffer = await fsp.readFile(file.path);
    if (rawBuffer.length === 0) {
      throw ApiError.badRequest('Attachment file is empty', 'EMPTY_FILE');
    }

    const head = rawBuffer.subarray(0, Math.min(256, rawBuffer.length)).toString('utf8').trimStart().toLowerCase();
    if (
      head.startsWith('<svg') ||
      head.startsWith('<html') ||
      head.startsWith('<!doctype html') ||
      head.startsWith('<script') ||
      (rawBuffer.length >= 2 && rawBuffer[0] === 0x4d && rawBuffer[1] === 0x5a) ||
      (rawBuffer.length >= 4 && rawBuffer[0] === 0x7f && rawBuffer[1] === 0x45)
    ) {
      throw ApiError.badRequest('Executable or unsafe file content rejected', 'INVALID_FILE_TYPE');
    }

    const detected = await fileTypeFromBuffer(rawBuffer);
    let mime = detected?.mime;
    if (!mime && rawBuffer.length >= 5 && rawBuffer.subarray(0, 5).toString('ascii') === '%PDF-') {
      mime = 'application/pdf';
    }
    if (!mime || !ALLOWED_MIMES.has(mime)) {
      throw ApiError.badRequest(
        'File signature does not match an allowed format (PDF, JPG, JPEG, PNG, WEBP)',
        'INVALID_FILE_TYPE',
      );
    }

    const scanResult = await malwareScannerService.scanBuffer(rawBuffer, {
      mimeType: mime,
      size: rawBuffer.length,
    });
    if (scanResult.status === 'INFECTED') {
      throw ApiError.badRequest('Attachment rejected by security scanner', 'MALWARE_DETECTED');
    }

    const storageKey = `${storageKeyPrefix}/${crypto.randomUUID()}.${mapExt(mime)}`;
    let bufferToStore: Buffer = rawBuffer;
    let isEncrypted = false;
    if (env.IDENTITY_DOCUMENT_ENCRYPTION_KEY) {
      bufferToStore = Buffer.from(encryptIdentityDocument(rawBuffer));
      isEncrypted = true;
    }

    await storageService.putObject({
      key: storageKey,
      body: bufferToStore,
      contentType: isEncrypted ? 'application/octet-stream' : mime,
    });

    return {
      storageKey,
      originalFileName: path.basename(file.originalname || 'attachment').slice(0, 200),
      mimeType: mime,
      fileSize: rawBuffer.length,
      isEncrypted,
    };
  } finally {
    await fsp.rm(file.path, { force: true }).catch(() => undefined);
  }
}

export async function readAttachmentBuffer(storageKey: string, isEncrypted: boolean): Promise<Buffer> {
  const result = await storageService.getObjectStream(storageKey);
  const stored = await readStreamToBuffer(result.stream);
  return isEncrypted ? decryptIdentityDocument(stored) : stored;
}
