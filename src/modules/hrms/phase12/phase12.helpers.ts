import type { HrmsCapability, Prisma } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { fileTypeFromBuffer } from 'file-type';
import multer, { MulterError } from 'multer';
import { prisma } from '../../../config/database.js';
import { malwareScannerService } from '../../../services/security/malware-scanner.service.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext } from '../../admins/admin.types.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { sanitizeDownloadFilename } from '../hrms.constants.js';

const P12_ALLOWED_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const P12_ALLOWED_EXTS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);

export function createPhase12MemoryUpload(fieldName: string, maxBytes: number) {
  const uploader = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1, fields: 40, fieldSize: 64 * 1024 },
  }).single(fieldName);

  return (req: Request, res: Response, next: NextFunction): void => {
    uploader(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof MulterError && err.code === 'LIMIT_FILE_SIZE') {
          next(ApiError.badRequest(`File exceeds maximum size of ${Math.round(maxBytes / (1024 * 1024))} MB`, 'FILE_TOO_LARGE'));
          return;
        }
        next(ApiError.badRequest('Invalid file upload request', 'INVALID_UPLOAD'));
        return;
      }
      const file = req.file;
      if (!file) {
        next(ApiError.validation([{ field: fieldName, message: 'File is required' }]));
        return;
      }
      const ext = file.originalname.includes('.')
        ? file.originalname.slice(file.originalname.lastIndexOf('.')).toLowerCase()
        : '';
      if (!P12_ALLOWED_EXTS.has(ext) || !P12_ALLOWED_MIMES.has(file.mimetype)) {
        next(ApiError.badRequest('Only PDF, JPG, JPEG, PNG, and WEBP files are allowed', 'UNSUPPORTED_FILE_TYPE'));
        return;
      }
      void (async () => {
        try {
          const detected = await fileTypeFromBuffer(file.buffer);
          if (!detected || !P12_ALLOWED_MIMES.has(detected.mime)) {
            next(ApiError.badRequest('File content does not match an allowed document or image format', 'INVALID_FILE_SIGNATURE'));
            return;
          }
          const scan = await malwareScannerService.scanBuffer(file.buffer, {
            mimeType: detected.mime,
            size: file.size,
          });
          if (scan.status === 'INFECTED') {
            next(ApiError.badRequest('File rejected by security scan', 'MALWARE_DETECTED'));
            return;
          }
          file.mimetype = detected.mime;
          next();
        } catch (scanErr) {
          next(scanErr);
        }
      })();
    });
  };
}

export function validatedBody<T>(res: Response): T {
  return res.locals.validated?.body as T;
}

export function validatedQuery<T>(res: Response): T {
  return res.locals.validated?.query as T;
}

export function validatedParams<T>(res: Response): T {
  return res.locals.validated?.params as T;
}

export function setPrivateFileHeaders(
  res: Response,
  mimeType: string,
  filename: string,
  buffer: Buffer,
): void {
  const safe = sanitizeDownloadFilename(filename);
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${safe}"`);
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Length', String(buffer.length));
  res.status(200).send(buffer);
}

/**
 * Enforces explicit-grant-only Phase 12 capability check with branch scoping.
 * Super Admin has organization-level access; Admins/HR/Employees require explicit grants.
 */
export async function requirePhase12Scope(
  auth: AdminAuthorizationContext,
  capabilities: HrmsCapability | HrmsCapability[],
  action: 'READ' | 'WRITE',
  branchId?: string | null,
): Promise<{ isSuperAdmin: boolean; branchIds: string[] }> {
  await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
  if (auth.isSuperAdmin) {
    return { isSuperAdmin: true, branchIds: [] };
  }
  const capList = Array.isArray(capabilities) ? capabilities : [capabilities];
  if (branchId) {
    for (const cap of capList) {
      try {
        await hrmsAccessService.assertHrmsBranchScope(auth, cap, action, branchId);
        return { isSuperAdmin: false, branchIds: [branchId] };
      } catch {
        // Try next allowed capability
      }
    }
    throw ApiError.forbidden(
      `Explicit ${capList.join(' or ')} ${action} permission required for branch`,
      'FORBIDDEN',
    );
  }
  const union = new Set<string>();
  for (const cap of capList) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, cap, action);
    for (const b of scope.branchIds) union.add(b);
  }
  if (union.size === 0) {
    throw ApiError.forbidden(
      `Explicit ${capList.join(' or ')} ${action} permission required`,
      'FORBIDDEN',
    );
  }
  return { isSuperAdmin: false, branchIds: Array.from(union) };
}

export async function nextLoanCode(
  tx: Prisma.TransactionClient,
  organizationId: string,
  prefix: 'LN' | 'ADV' | 'LAPP',
): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ last_value: number }>>`
    INSERT INTO "loan_code_counters" ("organization_id", "prefix", "last_value", "updated_at")
    VALUES (${organizationId}::uuid, ${prefix}, 1, NOW())
    ON CONFLICT ("organization_id", "prefix") DO UPDATE
    SET "last_value" = "loan_code_counters"."last_value" + 1,
        "updated_at" = NOW()
    RETURNING "last_value"
  `;
  return `${prefix}-${String(rows[0]?.last_value ?? 1).padStart(6, '0')}`;
}

export async function nextExpenseClaimCode(
  tx: Prisma.TransactionClient,
  organizationId: string,
): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ last_value: number }>>`
    INSERT INTO "expense_code_counters" ("organization_id", "last_value", "updated_at")
    VALUES (${organizationId}::uuid, 1, NOW())
    ON CONFLICT ("organization_id") DO UPDATE
    SET "last_value" = "expense_code_counters"."last_value" + 1,
        "updated_at" = NOW()
    RETURNING "last_value"
  `;
  return `EXP-${String(rows[0]?.last_value ?? 1).padStart(6, '0')}`;
}

export async function nextBonusAwardCode(
  tx: Prisma.TransactionClient,
  organizationId: string,
  prefix: 'BON' | 'INC' | 'SBON',
): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ last_value: number }>>`
    INSERT INTO "bonus_code_counters" ("organization_id", "prefix", "last_value", "updated_at")
    VALUES (${organizationId}::uuid, ${prefix}, 1, NOW())
    ON CONFLICT ("organization_id", "prefix") DO UPDATE
    SET "last_value" = "bonus_code_counters"."last_value" + 1,
        "updated_at" = NOW()
    RETURNING "last_value"
  `;
  return `${prefix}-${String(rows[0]?.last_value ?? 1).padStart(6, '0')}`;
}

export async function resolveEmployeePayrollBranch(
  organizationId: string,
  employeeProfileId: string,
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<string> {
  const salaryAssign = await db.employeeSalaryAssignment.findFirst({
    where: { organizationId, employeeProfileId, status: 'ACTIVE' },
    orderBy: { effectiveFrom: 'desc' },
    select: { payrollBranchId: true },
  });
  if (salaryAssign?.payrollBranchId) return salaryAssign.payrollBranchId;

  const deptAssign = await db.employeeDepartmentAssignment.findFirst({
    where: { organizationId, employeeProfileId, effectiveTo: null },
    orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
    select: { branchId: true },
  });
  if (deptAssign?.branchId) return deptAssign.branchId;

  const modAssign = await db.employeeModuleAssignment.findFirst({
    where: { organizationId, employeeProfileId, revokedAt: null },
    select: { branchId: true },
  });
  if (modAssign?.branchId) return modAssign.branchId;

  throw ApiError.conflict(
    'Employee does not have an assigned payroll or department branch',
    'MISSING_PAYROLL_BRANCH',
  );
}

/**
 * Computes completed whole months between two UTC dates (date-only).
 */
export function diffWholeMonths(fromDate: Date, toDate: Date): number {
  let months =
    (toDate.getUTCFullYear() - fromDate.getUTCFullYear()) * 12 +
    (toDate.getUTCMonth() - fromDate.getUTCMonth());
  if (toDate.getUTCDate() < fromDate.getUTCDate()) {
    months -= 1;
  }
  return Math.max(0, months);
}

/**
 * Derives Indian financial/tax year string (Apr-Mar) from an ISO date string (YYYY-MM-DD).
 * e.g. 2027-01-15 -> "2026-27", 2027-04-01 -> "2027-28"
 */
export function resolveIndianTaxYear(isoDate: string): string {
  const year = Number.parseInt(isoDate.slice(0, 4), 10);
  const month = Number.parseInt(isoDate.slice(5, 7), 10);
  const startYear = month >= 4 ? year : year - 1;
  const endTwo = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endTwo}`;
}
