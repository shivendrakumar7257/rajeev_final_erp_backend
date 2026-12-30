import crypto from 'node:crypto';
import type { DoctorDocumentCategory, Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import {
  buildDoctorDocumentStorageKey,
  readDecryptedPrivateFile,
  storeEncryptedPrivateFile,
  validateDoctorUploadedFile,
} from '../doctor-upload.js';
import {
  addDaysIso,
  buildPagination,
  getTodayIsoDateInTimezone,
  parseIsoDateOnly,
  sanitizeDownloadFilename,
} from '../doctor.constants.js';

export class DoctorDocumentsService {
  public async uploadDocument(
    auth: AdminAuthorizationContext,
    doctorId: string,
    file: Express.Multer.File | undefined,
    input: {
      documentCategory: DoctorDocumentCategory;
      documentNumber?: string;
      title?: string;
      issuingAuthority?: string;
      issueDate?: string;
      expiryDate?: string;
      replaceDocumentGroupId?: string;
    },
    meta: RequestAuditMeta,
  ) {
    const isSigOrStamp =
      input.documentCategory === 'SIGNATURE' || input.documentCategory === 'DOCTOR_STAMP';
    await doctorAccessService.assertCapability(
      auth,
      isSigOrStamp ? 'DOCTOR_SIGNATURE_MANAGE' : 'DOCTOR_DOCUMENT_MANAGE',
      'WRITE',
    );

    const doctor = await prisma.doctorProfile.findFirst({
      where: { id: doctorId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!doctor) throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');

    if (input.issueDate && input.expiryDate && input.expiryDate < input.issueDate) {
      throw ApiError.validation([{ field: 'expiryDate', message: 'Expiry date cannot precede issue date' }]);
    }

    const processed = await validateDoctorUploadedFile(
      file,
      isSigOrStamp
        ? { allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp'], maxSizeMB: 2 }
        : undefined,
    );

    const storageKey = buildDoctorDocumentStorageKey(
      auth.organizationId,
      doctorId,
      input.documentCategory,
      processed.extension,
    );
    const { checksumSha256 } = await storeEncryptedPrivateFile(
      storageKey,
      processed.buffer,
      processed.mimeType,
    );

    const created = await prisma.$transaction(async (tx) => {
      const documentGroupId = input.replaceDocumentGroupId ?? crypto.randomUUID();
      let nextVersion = 1;

      if (input.replaceDocumentGroupId) {
        const prev = await tx.doctorProfessionalDocument.findFirst({
          where: {
            organizationId: auth.organizationId,
            doctorId,
            documentGroupId: input.replaceDocumentGroupId,
            isLatestVersion: true,
          },
        });
        if (!prev) {
          throw ApiError.notFound('Document group to replace not found', 'DOCUMENT_NOT_FOUND');
        }
        nextVersion = prev.documentVersion + 1;
        await tx.doctorProfessionalDocument.updateMany({
          where: { documentGroupId: prev.documentGroupId, isLatestVersion: true },
          data: { isLatestVersion: false },
        });
      }

      const doc = await tx.doctorProfessionalDocument.create({
        data: {
          organizationId: auth.organizationId,
          doctorId,
          documentGroupId,
          documentCategory: input.documentCategory,
          documentNumber: input.documentNumber?.trim() ?? null,
          title: input.title?.trim() ?? null,
          issuingAuthority: input.issuingAuthority?.trim() ?? null,
          issueDate: input.issueDate ? parseIsoDateOnly(input.issueDate) : null,
          expiryDate: input.expiryDate ? parseIsoDateOnly(input.expiryDate) : null,
          documentVersion: nextVersion,
          isLatestVersion: true,
          // Always resets to PENDING on replacement so stale verification NEVER carries over
          verificationStatus: 'PENDING',
          storageKey,
          originalFileName: processed.originalFileName,
          mimeType: processed.mimeType,
          fileSize: processed.size,
          isEncrypted: true,
          checksumSha256,
          uploadedBy: auth.userId,
        },
        select: {
          id: true,
          doctorId: true,
          documentGroupId: true,
          documentCategory: true,
          documentNumber: true,
          title: true,
          issuingAuthority: true,
          issueDate: true,
          expiryDate: true,
          documentVersion: true,
          isLatestVersion: true,
          verificationStatus: true,
          originalFileName: true,
          mimeType: true,
          fileSize: true,
          checksumSha256: true,
          uploadedBy: true,
          createdAt: true,
        },
      });

      // Automatically link latest signature/stamp asset IDs — note: stored image != legally verified digital signature
      if (input.documentCategory === 'SIGNATURE') {
        await tx.doctorProfile.update({
          where: { id: doctorId },
          data: { signatureAssetId: doc.id, updatedBy: auth.userId },
        });
      } else if (input.documentCategory === 'DOCTOR_STAMP') {
        await tx.doctorProfile.update({
          where: { id: doctorId },
          data: { stampAssetId: doc.id, updatedBy: auth.userId },
        });
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: input.replaceDocumentGroupId ? 'DOCTOR_DOCUMENT_REPLACED' : 'DOCTOR_DOCUMENT_UPLOADED',
          entityType: 'DoctorProfessionalDocument',
          entityId: doc.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            doctorId,
            documentCategory: input.documentCategory,
            version: nextVersion,
          },
        },
        tx,
      );

      return doc;
    });

    return created;
  }

  public async listDocuments(
    auth: AdminAuthorizationContext,
    doctorId: string,
    includeHistory = false,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_DOCUMENT_MANAGE', 'READ');
    const doctor = await prisma.doctorProfile.findFirst({
      where: { id: doctorId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!doctor) throw ApiError.notFound('Doctor profile not found', 'DOCTOR_NOT_FOUND');

    return prisma.doctorProfessionalDocument.findMany({
      where: {
        organizationId: auth.organizationId,
        doctorId,
        archivedAt: null,
        ...(includeHistory ? {} : { isLatestVersion: true }),
      },
      select: {
        id: true,
        documentGroupId: true,
        documentCategory: true,
        documentNumber: true,
        title: true,
        issuingAuthority: true,
        issueDate: true,
        expiryDate: true,
        documentVersion: true,
        isLatestVersion: true,
        verificationStatus: true,
        rejectionReason: true,
        originalFileName: true,
        mimeType: true,
        fileSize: true,
        verifiedBy: true,
        verifiedAt: true,
        createdAt: true,
      },
      orderBy: [{ documentCategory: 'asc' }, { documentVersion: 'desc' }],
    });
  }

  public async verifyDocument(
    auth: AdminAuthorizationContext,
    documentId: string,
    input: { status: 'VERIFIED' | 'REJECTED'; rejectionReason?: string },
    meta: RequestAuditMeta,
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_DOCUMENT_VERIFY', 'WRITE');
    const existing = await prisma.doctorProfessionalDocument.findFirst({
      where: { id: documentId, organizationId: auth.organizationId, isLatestVersion: true },
    });
    if (!existing) throw ApiError.notFound('Document not found', 'DOCUMENT_NOT_FOUND');
    if (input.status === 'REJECTED' && !input.rejectionReason?.trim()) {
      throw ApiError.validation([{ field: 'rejectionReason', message: 'Rejection reason is required' }]);
    }

    const updated = await prisma.doctorProfessionalDocument.update({
      where: { id: documentId },
      data: {
        verificationStatus: input.status,
        verifiedBy: auth.userId,
        verifiedAt: new Date(),
        rejectionReason: input.status === 'REJECTED' ? input.rejectionReason!.trim() : null,
      },
      select: {
        id: true,
        doctorId: true,
        documentCategory: true,
        documentVersion: true,
        verificationStatus: true,
        rejectionReason: true,
        verifiedBy: true,
        verifiedAt: true,
      },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: input.status === 'VERIFIED' ? 'DOCTOR_DOCUMENT_VERIFIED' : 'DOCTOR_DOCUMENT_REJECTED',
      entityType: 'DoctorProfessionalDocument',
      entityId: documentId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { doctorId: existing.doctorId, category: existing.documentCategory, status: input.status },
    });

    return updated;
  }

  public async downloadDocument(
    auth: AdminAuthorizationContext,
    documentId: string,
    meta: RequestAuditMeta,
  ): Promise<{ buffer: Buffer; mimeType: string; fileName: string }> {
    const doc = await prisma.doctorProfessionalDocument.findFirst({
      where: { id: documentId, organizationId: auth.organizationId, archivedAt: null },
    });
    if (!doc) throw ApiError.notFound('Document not found', 'DOCUMENT_NOT_FOUND');

    const isSigOrStamp =
      doc.documentCategory === 'SIGNATURE' || doc.documentCategory === 'DOCTOR_STAMP';
    await doctorAccessService.assertCapability(
      auth,
      isSigOrStamp ? 'DOCTOR_SIGNATURE_MANAGE' : 'DOCTOR_DOCUMENT_MANAGE',
      'READ',
    );

    const buffer = await readDecryptedPrivateFile(doc.storageKey);

    await prisma.doctorDocumentAccessLog.create({
      data: {
        organizationId: auth.organizationId,
        documentId: doc.id,
        accessedBy: auth.userId,
        accessType: isSigOrStamp ? 'SIGNATURE_RENDER' : 'DOWNLOAD',
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      },
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: isSigOrStamp ? 'DOCTOR_SIGNATURE_ACCESSED' : 'DOCTOR_DOCUMENT_DOWNLOADED',
      entityType: 'DoctorProfessionalDocument',
      entityId: doc.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { doctorId: doc.doctorId, category: doc.documentCategory },
    });

    return {
      buffer,
      mimeType: doc.mimeType,
      fileName: sanitizeDownloadFilename(doc.originalFileName, 'doctor-document'),
    };
  }

  public async listExpiringOrExpired(
    auth: AdminAuthorizationContext,
    options: { mode: 'expiring' | 'expired'; daysAhead: number; page: number; limit: number },
  ) {
    await doctorAccessService.assertCapability(auth, 'DOCTOR_DOCUMENT_MANAGE', 'READ');
    const todayIso = getTodayIsoDateInTimezone();
    const today = parseIsoDateOnly(todayIso);
    const cutoff = parseIsoDateOnly(addDaysIso(todayIso, options.daysAhead));

    const where: Prisma.DoctorProfessionalDocumentWhereInput = {
      organizationId: auth.organizationId,
      isLatestVersion: true,
      archivedAt: null,
      expiryDate: options.mode === 'expired' ? { lt: today } : { gte: today, lte: cutoff },
    };

    const [total, rows] = await Promise.all([
      prisma.doctorProfessionalDocument.count({ where }),
      prisma.doctorProfessionalDocument.findMany({
        where,
        include: { doctor: { select: { id: true, doctorCode: true, professionalDisplayName: true } } },
        orderBy: { expiryDate: 'asc' },
        skip: (options.page - 1) * options.limit,
        take: options.limit,
      }),
    ]);

    return {
      documents: rows.map((d) => ({
        id: d.id,
        doctor: d.doctor,
        documentCategory: d.documentCategory,
        documentNumber: d.documentNumber,
        expiryDate: d.expiryDate,
        verificationStatus: d.verificationStatus,
      })),
      pagination: buildPagination(options.page, options.limit, total),
    };
  }
}

export const doctorDocumentsService = new DoctorDocumentsService();
