import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { BankAccountType, BankVerificationStatus, Prisma } from '@prisma/client';
import { fileTypeFromBuffer } from 'file-type';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { emailService } from '../../../services/email/email.service.js';
import { buildBankVerificationEmail } from '../../../services/email/templates/hrms-phase11.template.js';
import { malwareScannerService } from '../../../services/security/malware-scanner.service.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import {
  computeBankAccountFingerprint,
  decryptFinancialDocument,
  encryptBankAccountNumber,
  encryptFinancialDocument,
  isValidBankAccountNumber,
  isValidIfsc,
  maskBankAccountNumber,
  normalizeIfsc,
} from '../../../utils/bank-security.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { readStreamToBuffer } from '../hrms.constants.js';
import { requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';

const ALLOWED_PROOF_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_PROOF_EXTS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);

function mapProofExt(mime: string): string {
  if (mime === 'application/pdf') return 'pdf';
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'bin';
}

export interface SubmitBankAccountInput {
  accountHolderName: string;
  bankName: string;
  accountNumber: string;
  confirmAccountNumber: string;
  ifscCode: string;
  branchName: string;
  accountType: BankAccountType;
  isPrimary?: boolean;
  remarks?: string | null;
}

/**
 * Strictly masks account numbers and never exposes ciphertext, fingerprint, or storage keys.
 */
export function sanitizeBankAccount(row: {
  id: string;
  organizationId: string;
  employeeProfileId: string;
  accountHolderName: string;
  bankName: string;
  accountNumberLastFour: string;
  ifscCode: string;
  branchName: string;
  accountType: BankAccountType;
  isPrimary: boolean;
  requestedPrimary: boolean;
  verificationStatus: BankVerificationStatus;
  externalVerified: boolean;
  sharedAccountFlagged: boolean;
  sharedAccountNote: string | null;
  replacesAccountId: string | null;
  remarks: string | null;
  submittedBy: string;
  verifiedBy: string | null;
  verifiedAt: Date | null;
  rejectionReason: string | null;
  bankProofOriginalName: string;
  bankProofMimeType: string;
  bankProofSize: number;
  bankProofScanStatus: string;
  encryptionKeyVersion: number;
  createdAt: Date;
  updatedAt: Date;
  deactivatedAt: Date | null;
  employeeProfile?: { employeeCode: string; user?: { fullName: string } };
}) {
  return {
    id: row.id,
    organizationId: row.organizationId,
    employeeProfileId: row.employeeProfileId,
    ...(row.employeeProfile
      ? {
          employeeCode: row.employeeProfile.employeeCode,
          employeeName: row.employeeProfile.user?.fullName ?? null,
        }
      : {}),
    accountHolderName: row.accountHolderName,
    bankName: row.bankName,
    maskedAccountNumber: maskBankAccountNumber(row.accountNumberLastFour),
    accountNumberLastFour: row.accountNumberLastFour,
    ifscCode: row.ifscCode,
    branchName: row.branchName,
    accountType: row.accountType,
    isPrimary: row.isPrimary,
    requestedPrimary: row.requestedPrimary,
    verificationStatus: row.verificationStatus,
    externalVerified: row.externalVerified,
    sharedAccountFlagged: row.sharedAccountFlagged,
    sharedAccountNote: row.sharedAccountNote,
    replacesAccountId: row.replacesAccountId,
    remarks: row.remarks,
    verifiedBy: row.verifiedBy,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    rejectionReason: row.rejectionReason,
    bankProof: {
      originalName: row.bankProofOriginalName,
      mimeType: row.bankProofMimeType,
      size: row.bankProofSize,
      scanStatus: row.bankProofScanStatus,
    },
    encryptionKeyVersion: row.encryptionKeyVersion,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    deactivatedAt: row.deactivatedAt ? row.deactivatedAt.toISOString() : null,
  };
}

export class BankAccountsService {
  private async validateAndStoreBankProof(
    file: Express.Multer.File | undefined,
    employeeProfileId: string,
  ): Promise<{
    storageKey: string;
    originalName: string;
    mimeType: string;
    fileSize: number;
    scanStatus: string;
  }> {
    if (!file) {
      throw ApiError.validation([{ field: 'bankProof', message: 'Bank proof document is required' }]);
    }
    try {
      const ext = path.extname(file.originalname || '').toLowerCase();
      if (!ALLOWED_PROOF_EXTS.has(ext)) {
        throw ApiError.badRequest(
          'Unsupported bank proof format. Allowed: PDF, JPG, JPEG, PNG, WEBP',
          'INVALID_FILE_TYPE',
        );
      }
      const rawBuffer = await fsp.readFile(file.path);
      if (rawBuffer.length === 0) {
        throw ApiError.badRequest('Bank proof file is empty', 'EMPTY_FILE');
      }
      if (rawBuffer.length > env.PAYROLL_BANK_PROOF_MAX_SIZE_BYTES) {
        throw ApiError.badRequest(
          `Bank proof exceeds maximum allowed size of ${env.PAYROLL_BANK_PROOF_MAX_SIZE_MB} MB`,
          'FILE_TOO_LARGE',
        );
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
      if (!mime || !ALLOWED_PROOF_MIMES.has(mime)) {
        throw ApiError.badRequest(
          'Bank proof signature does not match an allowed format (PDF, JPG, JPEG, PNG, WEBP)',
          'INVALID_FILE_TYPE',
        );
      }

      const scanRes = await malwareScannerService.scanBuffer(rawBuffer, {
        mimeType: mime,
        size: rawBuffer.length,
      });
      if (scanRes.status === 'INFECTED') {
        throw ApiError.badRequest('Bank proof rejected by security scanner', 'MALWARE_DETECTED');
      }
      // Never falsely label unscanned documents as malware-free
      const scanStatus = scanRes.status === 'CLEAN' ? 'CLEAN' : 'UNSCANNED';

      const storageKey = `employees/${employeeProfileId}/bank-documents/${crypto.randomUUID()}.${mapProofExt(mime)}`;
      const encrypted = encryptFinancialDocument(rawBuffer, 'BANK_PROOF');
      await storageService.putObject({
        key: storageKey,
        body: encrypted,
        contentType: 'application/octet-stream',
      });

      return {
        storageKey,
        originalName: path.basename(file.originalname || 'bank-proof').slice(0, 200),
        mimeType: mime,
        fileSize: rawBuffer.length,
        scanStatus,
      };
    } finally {
      await fsp.rm(file.path, { force: true }).catch(() => undefined);
    }
  }

  private async getEmployeeAccessibleBranchIdsForBank(
    auth: AdminAuthorizationContext,
    capability: 'HR_BANK_DETAILS' | 'HR_BANK_VERIFICATION' | 'HR_BANK_SENSITIVE_VIEW',
    action: 'READ' | 'WRITE',
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (auth.isSuperAdmin) return { isSuperAdmin: true as const, branchIds: [] as string[] };
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, capability, action);
    if (scope.branchIds.length === 0) {
      throw ApiError.forbidden(`Explicit ${capability} ${action} permission required`, 'FORBIDDEN');
    }
    return { isSuperAdmin: false as const, branchIds: scope.branchIds };
  }

  private async assertEmployeeBankScope(
    auth: AdminAuthorizationContext,
    employeeProfileId: string,
    capability: 'HR_BANK_DETAILS' | 'HR_BANK_VERIFICATION' | 'HR_BANK_SENSITIVE_VIEW',
    action: 'READ' | 'WRITE',
  ) {
    const scope = await this.getEmployeeAccessibleBranchIdsForBank(auth, capability, action);
    if (scope.isSuperAdmin) return;
    // Prefer payroll-owning branch when assigned, otherwise active department branch
    const salaryAssign = await prisma.employeeSalaryAssignment.findFirst({
      where: { organizationId: auth.organizationId, employeeProfileId, status: 'ACTIVE' },
      orderBy: { effectiveFrom: 'desc' },
      select: { payrollBranchId: true },
    });
    if (salaryAssign) {
      if (!scope.branchIds.includes(salaryAssign.payrollBranchId)) {
        throw ApiError.forbidden(
          `You do not have ${capability} ${action} permission for this employee payroll branch`,
          'FORBIDDEN',
        );
      }
      return;
    }
    const deptAssign = await prisma.employeeDepartmentAssignment.findFirst({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId,
        effectiveTo: null,
        branchId: { in: scope.branchIds },
      },
      select: { id: true },
    });
    if (!deptAssign) {
      throw ApiError.forbidden(
        `You do not have ${capability} ${action} permission for this employee`,
        'FORBIDDEN',
      );
    }
  }

  private async createBankRecord(
    organizationId: string,
    employeeProfileId: string,
    actorUserId: string,
    input: SubmitBankAccountInput,
    file: Express.Multer.File | undefined,
    meta: RequestAuditMeta,
    replacesAccountId?: string,
  ) {
    if (!isValidBankAccountNumber(input.accountNumber)) {
      throw ApiError.validation([
        { field: 'accountNumber', message: 'Account number must be 6 to 20 digits' },
      ]);
    }
    if (input.accountNumber !== input.confirmAccountNumber) {
      throw ApiError.validation([
        { field: 'confirmAccountNumber', message: 'Account number confirmation does not match' },
      ]);
    }
    const ifsc = normalizeIfsc(input.ifscCode);
    if (!isValidIfsc(ifsc)) {
      throw ApiError.validation([{ field: 'ifscCode', message: 'Invalid IFSC code format' }]);
    }

    const proof = await this.validateAndStoreBankProof(file, employeeProfileId);
    const enc = encryptBankAccountNumber(input.accountNumber);
    const fingerprint = computeBankAccountFingerprint(input.accountNumber, ifsc);

    try {
      return await prisma.$transaction(async (tx) => {
        if (replacesAccountId) {
          const prev = await tx.employeeBankAccount.findFirst({
            where: { id: replacesAccountId, organizationId, employeeProfileId },
          });
          if (!prev) {
            throw ApiError.notFound('Bank account to replace not found', 'BANK_ACCOUNT_NOT_FOUND');
          }
        }

        // Detect same account used across different employees — flag for review, never auto-reject
        const sharedMatch = await tx.employeeBankAccount.findFirst({
          where: {
            organizationId,
            accountFingerprint: fingerprint,
            employeeProfileId: { not: employeeProfileId },
            verificationStatus: { in: ['PENDING_VERIFICATION', 'VERIFIED'] },
            deactivatedAt: null,
          },
          select: { id: true, employeeProfileId: true },
        });

        const created = await tx.employeeBankAccount.create({
          data: {
            organizationId,
            employeeProfileId,
            accountHolderName: input.accountHolderName.trim(),
            bankName: input.bankName.trim(),
            encryptedAccountNumber: enc.ciphertext,
            accountNumberLastFour: enc.lastFour,
            accountFingerprint: fingerprint,
            encryptionKeyVersion: enc.keyVersion,
            ifscCode: ifsc,
            branchName: input.branchName.trim(),
            accountType: input.accountType,
            isPrimary: false, // Becomes primary ONLY after authorized verification
            requestedPrimary: Boolean(input.isPrimary),
            verificationStatus: 'PENDING_VERIFICATION',
            externalVerified: false,
            sharedAccountFlagged: Boolean(sharedMatch),
            sharedAccountNote: sharedMatch
              ? 'Matching account fingerprint found on another employee record — authorized review required'
              : null,
            replacesAccountId: replacesAccountId ?? null,
            remarks: input.remarks ?? null,
            submittedBy: actorUserId,
            bankProofStorageKey: proof.storageKey,
            bankProofOriginalName: proof.originalName,
            bankProofMimeType: proof.mimeType,
            bankProofSize: proof.fileSize,
            bankProofScanStatus: proof.scanStatus,
            bankProofEncrypted: true,
          },
        });

        await tx.employeeBankAccountHistory.create({
          data: {
            organizationId,
            employeeProfileId,
            bankAccountId: created.id,
            eventType: replacesAccountId ? 'CHANGE_REQUESTED' : 'SUBMITTED',
            previousStatus: null,
            newStatus: 'PENDING_VERIFICATION',
            actorUserId,
            reason: input.remarks ?? null,
            metadata: {
              sharedAccountFlagged: Boolean(sharedMatch),
              replacesAccountId: replacesAccountId ?? null,
              maskedLastFour: enc.lastFour,
            },
          },
        });

        await auditService.record(
          {
            organizationId,
            actorId: actorUserId,
            action: replacesAccountId ? 'BANK_ACCOUNT_CHANGED' : 'BANK_ACCOUNT_SUBMITTED',
            entityType: 'EmployeeBankAccount',
            entityId: created.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              employeeProfileId,
              ifscCode: ifsc,
              accountType: input.accountType,
              sharedAccountFlagged: Boolean(sharedMatch),
              maskedLastFour: enc.lastFour,
            },
          },
          tx,
        );

        return sanitizeBankAccount(created);
      });
    } catch (err) {
      // Storage rollback on failed DB creation
      await storageService.deleteObject(proof.storageKey).catch(() => undefined);
      throw err;
    }
  }

  // Employee Self-Service
  public async submitOwn(
    auth: AdminAuthorizationContext,
    input: SubmitBankAccountInput,
    file: Express.Multer.File | undefined,
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return this.createBankRecord(auth.organizationId, emp.id, auth.userId, input, file, meta);
  }

  public async listOwn(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const rows = await prisma.employeeBankAccount.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(sanitizeBankAccount);
  }

  public async getOwnById(auth: AdminAuthorizationContext, id: string) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const row = await prisma.employeeBankAccount.findFirst({
      where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id },
    });
    if (!row) throw ApiError.notFound('Bank account not found', 'BANK_ACCOUNT_NOT_FOUND');
    return sanitizeBankAccount(row);
  }

  public async requestOwnChange(
    auth: AdminAuthorizationContext,
    existingAccountId: string,
    input: SubmitBankAccountInput,
    file: Express.Multer.File | undefined,
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return this.createBankRecord(
      auth.organizationId,
      emp.id,
      auth.userId,
      { ...input, isPrimary: input.isPrimary ?? true },
      file,
      meta,
      existingAccountId,
    );
  }

  public async requestOwnPrimary(
    auth: AdminAuthorizationContext,
    accountId: string,
    meta: RequestAuditMeta,
  ) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.$transaction(async (tx) => {
      const acct = await tx.employeeBankAccount.findFirst({
        where: { id: accountId, organizationId: auth.organizationId, employeeProfileId: emp.id },
      });
      if (!acct) throw ApiError.notFound('Bank account not found', 'BANK_ACCOUNT_NOT_FOUND');
      if (acct.deactivatedAt || acct.verificationStatus === 'REJECTED' || acct.verificationStatus === 'INACTIVE') {
        throw ApiError.conflict('Only active or pending accounts can request primary status', 'INVALID_STATE_TRANSITION');
      }
      const updated = await tx.employeeBankAccount.update({
        where: { id: accountId },
        data: { requestedPrimary: true },
      });
      await tx.employeeBankAccountHistory.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: emp.id,
          bankAccountId: accountId,
          eventType: 'PRIMARY_REQUESTED',
          previousStatus: acct.verificationStatus,
          newStatus: acct.verificationStatus,
          actorUserId: auth.userId,
        },
      });
      void meta;
      return sanitizeBankAccount(updated);
    });
  }

  public async downloadOwnProof(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const row = await prisma.employeeBankAccount.findFirst({
      where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id },
    });
    if (!row) throw ApiError.notFound('Bank account not found', 'BANK_ACCOUNT_NOT_FOUND');

    const obj = await storageService.getObjectStream(row.bankProofStorageKey);
    const stored = await readStreamToBuffer(obj.stream);
    const buffer = row.bankProofEncrypted ? decryptFinancialDocument(stored, 'BANK_PROOF') : stored;

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'BANK_PROOF_ACCESSED',
      entityType: 'EmployeeBankAccount',
      entityId: row.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { selfService: true },
    });

    return { buffer, mimeType: row.bankProofMimeType, originalName: row.bankProofOriginalName };
  }

  // HR Management
  public async submitForEmployee(
    auth: AdminAuthorizationContext,
    employeeProfileId: string,
    input: SubmitBankAccountInput,
    file: Express.Multer.File | undefined,
    meta: RequestAuditMeta,
  ) {
    await this.assertEmployeeBankScope(auth, employeeProfileId, 'HR_BANK_DETAILS', 'WRITE');
    const emp = await prisma.employeeProfile.findFirst({
      where: { id: employeeProfileId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    return this.createBankRecord(auth.organizationId, employeeProfileId, auth.userId, input, file, meta);
  }

  public async listForEmployee(auth: AdminAuthorizationContext, employeeProfileId: string) {
    await this.assertEmployeeBankScope(auth, employeeProfileId, 'HR_BANK_DETAILS', 'READ');
    const rows = await prisma.employeeBankAccount.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(sanitizeBankAccount);
  }

  public async listAll(
    auth: AdminAuthorizationContext,
    query: {
      page: number;
      limit: number;
      search?: string;
      branchId?: string;
      verificationStatus?: BankVerificationStatus;
      sharedAccountFlagged?: boolean;
    },
  ) {
    const scope = await this.getEmployeeAccessibleBranchIdsForBank(auth, 'HR_BANK_DETAILS', 'READ');
    if (!scope.isSuperAdmin && query.branchId && !scope.branchIds.includes(query.branchId)) {
      throw ApiError.forbidden('You do not have access to this branch', 'FORBIDDEN');
    }

    const where: Prisma.EmployeeBankAccountWhereInput = {
      organizationId: auth.organizationId,
      ...(query.verificationStatus ? { verificationStatus: query.verificationStatus } : {}),
      ...(query.sharedAccountFlagged !== undefined
        ? { sharedAccountFlagged: query.sharedAccountFlagged }
        : {}),
      ...(query.search
        ? {
            OR: [
              { accountHolderName: { contains: query.search, mode: 'insensitive' } },
              { bankName: { contains: query.search, mode: 'insensitive' } },
              { ifscCode: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(!scope.isSuperAdmin
        ? {
            employeeProfile: {
              departmentAssignments: {
                some: {
                  effectiveTo: null,
                  branchId: { in: query.branchId ? [query.branchId] : scope.branchIds },
                },
              },
            },
          }
        : query.branchId
          ? {
              employeeProfile: {
                departmentAssignments: { some: { effectiveTo: null, branchId: query.branchId } },
              },
            }
          : {}),
    };

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Math.min(200, Number(query.limit) || 20));
    const [total, items] = await Promise.all([
      prisma.employeeBankAccount.count({ where }),
      prisma.employeeBankAccount.findMany({
        where,
        include: {
          employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } },
        },
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      items: items.map(sanitizeBankAccount),
      pagination: { page, limit, total },
    };
  }

  public async getPendingVerification(auth: AdminAuthorizationContext, query: { page: number; limit: number; branchId?: string }) {
    return this.listAll(auth, {
      ...query,
      verificationStatus: 'PENDING_VERIFICATION',
    });
  }

  public async getById(auth: AdminAuthorizationContext, id: string) {
    const row = await prisma.employeeBankAccount.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } },
      },
    });
    if (!row) throw ApiError.notFound('Bank account not found', 'BANK_ACCOUNT_NOT_FOUND');
    await this.assertEmployeeBankScope(auth, row.employeeProfileId, 'HR_BANK_DETAILS', 'READ');
    return sanitizeBankAccount(row);
  }

  public async downloadProof(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    const row = await prisma.employeeBankAccount.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!row) throw ApiError.notFound('Bank account not found', 'BANK_ACCOUNT_NOT_FOUND');
    await this.assertEmployeeBankScope(auth, row.employeeProfileId, 'HR_BANK_SENSITIVE_VIEW', 'READ');

    const obj = await storageService.getObjectStream(row.bankProofStorageKey);
    const stored = await readStreamToBuffer(obj.stream);
    const buffer = row.bankProofEncrypted ? decryptFinancialDocument(stored, 'BANK_PROOF') : stored;

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'BANK_PROOF_ACCESSED',
      entityType: 'EmployeeBankAccount',
      entityId: row.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { employeeProfileId: row.employeeProfileId, selfService: false },
    });

    return { buffer, mimeType: row.bankProofMimeType, originalName: row.bankProofOriginalName };
  }

  public async verify(
    auth: AdminAuthorizationContext,
    id: string,
    input: { setAsPrimary?: boolean; sharedAccountNote?: string | null; remarks?: string | null },
    meta: RequestAuditMeta,
  ) {
    const res = await prisma.$transaction(async (tx) => {
      // Lock bank account row AND employee row FIRST to prevent TOCTOU race conditions
      const lockedAcct = await tx.$queryRaw<Array<{ employee_profile_id: string }>>`
        SELECT "employee_profile_id" FROM "employee_bank_accounts"
        WHERE "id" = ${id}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      if (lockedAcct.length === 0) {
        throw ApiError.notFound('Bank account not found', 'BANK_ACCOUNT_NOT_FOUND');
      }
      await tx.$queryRaw`
        SELECT "id" FROM "employee_profiles" WHERE "id" = ${lockedAcct[0]!.employee_profile_id}::uuid FOR UPDATE
      `;

      const existing = await tx.employeeBankAccount.findFirst({
        where: { id, organizationId: auth.organizationId },
        include: {
          employeeProfile: {
            select: { userId: true, user: { select: { fullName: true, email: true } } },
          },
          organization: { select: { name: true } },
        },
      });
      if (!existing) throw ApiError.notFound('Bank account not found', 'BANK_ACCOUNT_NOT_FOUND');

      await this.assertEmployeeBankScope(auth, existing.employeeProfileId, 'HR_BANK_VERIFICATION', 'WRITE');

      // Prevent employee self-verification
      if (existing.employeeProfile.userId === auth.userId) {
        throw ApiError.forbidden('You cannot verify your own bank account', 'SELF_VERIFICATION_FORBIDDEN');
      }

      if (existing.verificationStatus !== 'PENDING_VERIFICATION') {
        throw ApiError.conflict(
          `Bank account is in status ${existing.verificationStatus} and cannot be verified`,
          'INVALID_STATE_TRANSITION',
        );
      }

      const existingPrimary = await tx.employeeBankAccount.findFirst({
        where: {
          organizationId: auth.organizationId,
          employeeProfileId: existing.employeeProfileId,
          isPrimary: true,
          verificationStatus: 'VERIFIED',
          deactivatedAt: null,
          id: { not: existing.id },
        },
      });

      const makePrimary = input.setAsPrimary ?? (existing.requestedPrimary || !existingPrimary);

      if (makePrimary && existingPrimary) {
        await tx.employeeBankAccount.update({
          where: { id: existingPrimary.id },
          data: {
            isPrimary: false,
            ...(existing.replacesAccountId === existingPrimary.id
              ? { verificationStatus: 'SUPERSEDED' }
              : {}),
          },
        });
      }

      // If this replaced another account (non-primary), mark it SUPERSEDED
      if (existing.replacesAccountId && (!existingPrimary || existing.replacesAccountId !== existingPrimary.id)) {
        await tx.employeeBankAccount.updateMany({
          where: {
            id: existing.replacesAccountId,
            employeeProfileId: existing.employeeProfileId,
            verificationStatus: { in: ['VERIFIED', 'PENDING_VERIFICATION'] },
          },
          data: { verificationStatus: 'SUPERSEDED', isPrimary: false },
        });
      }

      const updated = await tx.employeeBankAccount.update({
        where: { id },
        data: {
          verificationStatus: 'VERIFIED',
          isPrimary: makePrimary,
          verifiedBy: auth.userId,
          verifiedAt: new Date(),
          sharedAccountNote: input.sharedAccountNote ?? existing.sharedAccountNote,
          remarks: input.remarks ?? existing.remarks,
        },
      });

      await tx.employeeBankAccountHistory.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: existing.employeeProfileId,
          bankAccountId: id,
          eventType: 'VERIFIED',
          previousStatus: 'PENDING_VERIFICATION',
          newStatus: 'VERIFIED',
          actorUserId: auth.userId,
          reason: input.remarks ?? null,
          metadata: { isPrimary: makePrimary, replacedAccountId: existing.replacesAccountId },
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'BANK_ACCOUNT_VERIFIED',
          entityType: 'EmployeeBankAccount',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            employeeProfileId: existing.employeeProfileId,
            isPrimary: makePrimary,
            maskedLastFour: existing.accountNumberLastFour,
          },
        },
        tx,
      );

      return { updated, employee: existing.employeeProfile, orgName: existing.organization.name };
    });

    // Post-commit sanitized notification (best-effort)
    const tpl = buildBankVerificationEmail({
      employeeName: res.employee.user.fullName,
      organizationName: res.orgName,
      maskedAccount: maskBankAccountNumber(res.updated.accountNumberLastFour),
      status: 'VERIFIED',
      portalUrl: env.ERP_LOGIN_URL,
    });
    void emailService
      .sendEmail({ to: res.employee.user.email, ...tpl })
      .catch(() => undefined);

    return sanitizeBankAccount(res.updated);
  }

  public async reject(
    auth: AdminAuthorizationContext,
    id: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    const res = await prisma.$transaction(async (tx) => {
      const existing = await tx.employeeBankAccount.findFirst({
        where: { id, organizationId: auth.organizationId },
        include: {
          employeeProfile: {
            select: { userId: true, user: { select: { fullName: true, email: true } } },
          },
          organization: { select: { name: true } },
        },
      });
      if (!existing) throw ApiError.notFound('Bank account not found', 'BANK_ACCOUNT_NOT_FOUND');
      await this.assertEmployeeBankScope(auth, existing.employeeProfileId, 'HR_BANK_VERIFICATION', 'WRITE');
      if (existing.employeeProfile.userId === auth.userId) {
        throw ApiError.forbidden('You cannot reject your own bank account', 'SELF_VERIFICATION_FORBIDDEN');
      }
      if (existing.verificationStatus !== 'PENDING_VERIFICATION') {
        throw ApiError.conflict(`Cannot reject bank account in status ${existing.verificationStatus}`, 'INVALID_STATE_TRANSITION');
      }

      const updated = await tx.employeeBankAccount.update({
        where: { id },
        data: {
          verificationStatus: 'REJECTED',
          isPrimary: false,
          rejectionReason: reason,
          verifiedBy: auth.userId,
          verifiedAt: new Date(),
        },
      });

      await tx.employeeBankAccountHistory.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: existing.employeeProfileId,
          bankAccountId: id,
          eventType: 'REJECTED',
          previousStatus: 'PENDING_VERIFICATION',
          newStatus: 'REJECTED',
          actorUserId: auth.userId,
          reason,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'BANK_ACCOUNT_REJECTED',
          entityType: 'EmployeeBankAccount',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: existing.employeeProfileId },
        },
        tx,
      );

      return { updated, employee: existing.employeeProfile, orgName: existing.organization.name };
    });

    const tpl = buildBankVerificationEmail({
      employeeName: res.employee.user.fullName,
      organizationName: res.orgName,
      maskedAccount: maskBankAccountNumber(res.updated.accountNumberLastFour),
      status: 'REJECTED',
      rejectionReason: reason,
      portalUrl: env.ERP_LOGIN_URL,
    });
    void emailService
      .sendEmail({ to: res.employee.user.email, ...tpl })
      .catch(() => undefined);

    return sanitizeBankAccount(res.updated);
  }

  public async setPrimary(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    return prisma.$transaction(async (tx) => {
      const target = await tx.employeeBankAccount.findFirst({
        where: { id, organizationId: auth.organizationId },
      });
      if (!target) throw ApiError.notFound('Bank account not found', 'BANK_ACCOUNT_NOT_FOUND');

      await tx.$queryRaw`
        SELECT "id" FROM "employee_profiles" WHERE "id" = ${target.employeeProfileId}::uuid FOR UPDATE
      `;
      await this.assertEmployeeBankScope(auth, target.employeeProfileId, 'HR_BANK_VERIFICATION', 'WRITE');

      if (target.verificationStatus !== 'VERIFIED' || target.deactivatedAt) {
        throw ApiError.conflict(
          'Only an active VERIFIED bank account can be set as primary',
          'ACCOUNT_NOT_VERIFIED',
        );
      }

      await tx.employeeBankAccount.updateMany({
        where: {
          organizationId: auth.organizationId,
          employeeProfileId: target.employeeProfileId,
          isPrimary: true,
          id: { not: target.id },
        },
        data: { isPrimary: false },
      });

      const updated = await tx.employeeBankAccount.update({
        where: { id: target.id },
        data: { isPrimary: true, requestedPrimary: false },
      });

      await tx.employeeBankAccountHistory.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: target.employeeProfileId,
          bankAccountId: target.id,
          eventType: 'SET_PRIMARY',
          previousStatus: target.verificationStatus,
          newStatus: target.verificationStatus,
          actorUserId: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'BANK_ACCOUNT_PRIMARY_CHANGED',
          entityType: 'EmployeeBankAccount',
          entityId: target.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: target.employeeProfileId },
        },
        tx,
      );

      return sanitizeBankAccount(updated);
    });
  }

  public async deactivate(
    auth: AdminAuthorizationContext,
    id: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      const target = await tx.employeeBankAccount.findFirst({
        where: { id, organizationId: auth.organizationId },
      });
      if (!target) throw ApiError.notFound('Bank account not found', 'BANK_ACCOUNT_NOT_FOUND');
      await this.assertEmployeeBankScope(auth, target.employeeProfileId, 'HR_BANK_DETAILS', 'WRITE');

      const updated = await tx.employeeBankAccount.update({
        where: { id },
        data: {
          verificationStatus: 'INACTIVE',
          isPrimary: false,
          deactivatedAt: new Date(),
          remarks: reason,
        },
      });

      await tx.employeeBankAccountHistory.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: target.employeeProfileId,
          bankAccountId: id,
          eventType: 'DEACTIVATED',
          previousStatus: target.verificationStatus,
          newStatus: 'INACTIVE',
          actorUserId: auth.userId,
          reason,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'BANK_ACCOUNT_DEACTIVATED',
          entityType: 'EmployeeBankAccount',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: target.employeeProfileId },
        },
        tx,
      );

      return sanitizeBankAccount(updated);
    });
  }

  public async getHistory(auth: AdminAuthorizationContext, employeeProfileId: string) {
    await this.assertEmployeeBankScope(auth, employeeProfileId, 'HR_BANK_DETAILS', 'READ');
    return prisma.employeeBankAccountHistory.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId },
      orderBy: { createdAt: 'desc' },
    });
  }
}

export const bankAccountsService = new BankAccountsService();
