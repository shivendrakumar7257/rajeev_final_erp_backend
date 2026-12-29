import crypto from 'node:crypto';
import type { HrmsCapability, Prisma } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { fileTypeFromBuffer } from 'file-type';
import multer, { MulterError } from 'multer';
import { prisma } from '../../../config/database.js';
import { malwareScannerService } from '../../../services/security/malware-scanner.service.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext } from '../../admins/admin.types.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { sanitizeDownloadFilename } from '../hrms.constants.js';

const P13_ALLOWED_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);
const P13_ALLOWED_EXTS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.docx']);

export function createPhase13MemoryUpload(fieldName: string, maxBytes = 10 * 1024 * 1024, required = true) {
  const uploader = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1, fields: 60, fieldSize: 64 * 1024 },
  }).single(fieldName);

  return (req: Request, res: Response, next: NextFunction): void => {
    uploader(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof MulterError && err.code === 'LIMIT_FILE_SIZE') {
          next(
            ApiError.badRequest(
              `File exceeds maximum size of ${Math.round(maxBytes / (1024 * 1024))} MB`,
              'FILE_TOO_LARGE',
            ),
          );
          return;
        }
        next(ApiError.badRequest('Invalid file upload request', 'INVALID_UPLOAD'));
        return;
      }
      const file = req.file;
      if (!file) {
        if (required) {
          next(ApiError.validation([{ field: fieldName, message: 'File is required' }]));
          return;
        }
        next();
        return;
      }
      const ext = file.originalname.includes('.')
        ? file.originalname.slice(file.originalname.lastIndexOf('.')).toLowerCase()
        : '';
      if (!P13_ALLOWED_EXTS.has(ext) || !P13_ALLOWED_MIMES.has(file.mimetype)) {
        next(
          ApiError.badRequest(
            'Only PDF, DOCX, JPG, JPEG, PNG, and WEBP files are allowed',
            'UNSUPPORTED_FILE_TYPE',
          ),
        );
        return;
      }
      void (async () => {
        try {
          const detected = await fileTypeFromBuffer(file.buffer);
          const validDetected =
            detected &&
            (P13_ALLOWED_MIMES.has(detected.mime) ||
              (ext === '.docx' && detected.mime === 'application/zip'));
          if (!validDetected) {
            next(
              ApiError.badRequest(
                'File content does not match an allowed document or image format',
                'INVALID_FILE_SIGNATURE',
              ),
            );
            return;
          }
          const resolvedMime =
            ext === '.docx' && detected.mime === 'application/zip'
              ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
              : detected.mime;
          const scan = await malwareScannerService.scanBuffer(file.buffer, {
            mimeType: resolvedMime,
            size: file.size,
          });
          if (scan.status === 'INFECTED') {
            next(ApiError.badRequest('File rejected by security scan', 'MALWARE_DETECTED'));
            return;
          }
          file.mimetype = resolvedMime;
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
 * Enforces explicit-grant-only Phase 13 capability check with branch scoping.
 * Super Admin has organization-level access; Admins/HR/Employees require explicit grants.
 */
export async function requirePhase13Scope(
  auth: AdminAuthorizationContext,
  capabilities: HrmsCapability[],
  action: 'READ' | 'WRITE',
  branchId?: string,
): Promise<{ isOrgWide: boolean; allowedBranchIds: string[] }> {
  await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
  if (auth.isSuperAdmin) {
    if (branchId) {
      const br = await prisma.branch.findFirst({
        where: { id: branchId, organizationId: auth.organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!br) throw ApiError.notFound('Branch not found in organization', 'BRANCH_NOT_FOUND');
      return { isOrgWide: false, allowedBranchIds: [branchId] };
    }
    return { isOrgWide: true, allowedBranchIds: [] };
  }

  if (branchId) {
    for (const cap of capabilities) {
      try {
        await hrmsAccessService.assertHrmsBranchScope(auth, cap, action, branchId);
        return { isOrgWide: false, allowedBranchIds: [branchId] };
      } catch {
        // try next capability
      }
    }
    throw ApiError.forbidden(
      `Missing required ${action} permission for capability: ${capabilities.join(' or ')}`,
      'HRMS_CAPABILITY_DENIED',
    );
  }

  const union = new Set<string>();
  for (const cap of capabilities) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, cap, action);
    for (const b of scope.branchIds) union.add(b);
  }

  if (union.size === 0) {
    throw ApiError.forbidden(
      `Missing required ${action} permission for capability: ${capabilities.join(' or ')}`,
      'HRMS_CAPABILITY_DENIED',
    );
  }

  return { isOrgWide: false, allowedBranchIds: Array.from(union) };
}

export async function generateNextJobCode(
  organizationId: string,
  tx: PrismaDbClient = prisma,
): Promise<string> {
  const row = await tx.jobCodeCounter.upsert({
    where: { organizationId },
    update: { lastNumber: { increment: 1 } },
    create: { organizationId, lastNumber: 1 },
    select: { lastNumber: true },
  });
  return `JOB-${String(row.lastNumber).padStart(6, '0')}`;
}

export function generateDocumentCode(prefix: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${datePart}-${rand}`;
}

export function generateSecureOneTimeToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  return { rawToken, tokenHash };
}

export function hashOneTimeToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function normalizeEmailKey(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizeMobileKey(mobile: string): string {
  return mobile.replace(/[^\d+]/g, '');
}

export function buildPaginationMeta(page: number, limit: number, total: number) {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export function toInputJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}
