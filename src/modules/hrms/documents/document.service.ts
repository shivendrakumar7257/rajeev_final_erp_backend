import crypto from 'node:crypto';
import type { DocumentVerificationStatus, EmploymentType, Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import {
  decryptIdentityDocument,
  encryptIdentityDocument,
} from '../../../utils/encryption.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import {
  addDaysToIsoDate,
  formatDateOnly,
  getTodayIsoDateUtc,
  isPrismaUniqueError,
  parseIsoDateOnly,
  readStreamToBuffer,
  sanitizeDownloadFilename,
} from '../hrms.constants.js';
import {
  buildEmployeeDocumentStorageKey,
  validateAndProcessHrmsDocument,
} from './document.upload.js';

function mapVersionDto(v: {
  id: string;
  documentId: string;
  versionNumber: number;
  originalFileName: string;
  mimeType: string;
  fileSize: number;
  isEncrypted: boolean;
  issueDate: Date | null;
  expiryDate: Date | null;
  verificationStatus: DocumentVerificationStatus;
  verifiedBy: string | null;
  verifiedAt: Date | null;
  rejectionReason: string | null;
  rowVersion: number;
  uploadedBy: string;
  uploadedAt: Date;
  replacedAt: Date | null;
}) {
  const todayIso = getTodayIsoDateUtc();
  const expiryIso = v.expiryDate ? formatDateOnly(v.expiryDate) : null;
  return {
    id: v.id,
    documentId: v.documentId,
    versionNumber: v.versionNumber,
    originalFileName: v.originalFileName,
    mimeType: v.mimeType,
    fileSize: v.fileSize,
    isEncrypted: v.isEncrypted,
    issueDate: v.issueDate ? formatDateOnly(v.issueDate) : null,
    expiryDate: expiryIso,
    isExpired: expiryIso !== null && expiryIso < todayIso,
    verificationStatus: v.verificationStatus,
    verifiedBy: v.verifiedBy,
    verifiedAt: v.verifiedAt?.toISOString() ?? null,
    rejectionReason: v.rejectionReason,
    rowVersion: v.rowVersion,
    uploadedBy: v.uploadedBy,
    uploadedAt: v.uploadedAt.toISOString(),
    replacedAt: v.replacedAt?.toISOString() ?? null,
  };
}

export class DocumentManagementService {
  // ============================================================================
  // Dynamic Document Categories
  // ============================================================================

  public async createCategory(
    auth: AdminAuthorizationContext,
    input: {
      categoryCode: string;
      categoryName: string;
      description?: string | null;
      isRequired: boolean;
      allowMultiple: boolean;
      requiresVerification: boolean;
      requiresExpiryDate: boolean;
      isSensitive: boolean;
      employeeCanUpload: boolean;
      employeeCanDownload: boolean;
      allowedFileTypes: string[];
      maximumFileSizeMB: number;
      applicableBranchIds: string[];
      applicableDepartmentIds: string[];
      applicableDesignationIds: string[];
      applicableEmploymentTypes: EmploymentType[];
    },
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      const scope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_DOCUMENT_CATEGORIES',
        'WRITE',
      );
      if (scope.branchIds.length === 0) {
        throw ApiError.forbidden(
          'Explicit HR_DOCUMENT_CATEGORIES WRITE permission is required',
          'FORBIDDEN',
        );
      }
      if (input.isSensitive) {
        const sens = await hrmsAccessService.getAccessibleHrBranches(
          auth.userId,
          'HR_SENSITIVE_DOCUMENTS',
          'WRITE',
        );
        if (sens.branchIds.length === 0) {
          throw ApiError.forbidden(
            'HR_SENSITIVE_DOCUMENTS WRITE permission is required for sensitive category settings',
            'FORBIDDEN',
          );
        }
      }
    } else {
      await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    }

    try {
      return await prisma.$transaction(async (tx) => {
        const created = await tx.employeeDocumentCategory.create({
          data: {
            organizationId: auth.organizationId,
            ...input,
            description: input.description ?? null,
            createdBy: auth.userId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'HR_DOCUMENT_CATEGORY_CREATED',
            entityType: 'EmployeeDocumentCategory',
            entityId: created.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              categoryCode: created.categoryCode,
              categoryName: created.categoryName,
              isSensitive: created.isSensitive,
              isRequired: created.isRequired,
            },
          },
          tx,
        );
        return created;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'A document category with this code or name already exists in the organization',
          'DOCUMENT_CATEGORY_EXISTS',
        );
      }
      throw err;
    }
  }

  public async listCategories(
    auth: AdminAuthorizationContext,
    query: {
      page: number;
      limit: number;
      search?: string;
      includeDeleted: boolean;
      isActive?: boolean;
    },
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (!auth.isSuperAdmin) {
      const catScope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_DOCUMENT_CATEGORIES',
        'READ',
      );
      const docScope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_EMPLOYEE_DOCUMENTS',
        'READ',
      );
      if (catScope.branchIds.length === 0 && docScope.branchIds.length === 0) {
        // Regular employees can view active categories they are allowed to upload to
        const emp = await prisma.employeeProfile.findFirst({
          where: { userId: auth.userId, organizationId: auth.organizationId },
          select: { id: true },
        });
        if (!emp) {
          throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
        }
        const categories = await prisma.employeeDocumentCategory.findMany({
          where: {
            organizationId: auth.organizationId,
            deletedAt: null,
            isActive: true,
            employeeCanUpload: true,
          },
          orderBy: [{ categoryName: 'asc' }],
        });
        return {
          categories,
          pagination: {
            page: 1,
            limit: Math.max(categories.length, 1),
            totalRecords: categories.length,
            totalPages: 1,
          },
        };
      }
    }

    const where: Prisma.EmployeeDocumentCategoryWhereInput = {
      organizationId: auth.organizationId,
      ...(query.includeDeleted ? {} : { deletedAt: null }),
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(query.search
        ? {
            OR: [
              { categoryCode: { contains: query.search, mode: 'insensitive' } },
              { categoryName: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const categories = await prisma.employeeDocumentCategory.findMany({
      where,
      orderBy: [{ categoryName: 'asc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    const totalRecords = await prisma.employeeDocumentCategory.count({ where });

    return {
      categories,
      pagination: {
        page: query.page,
        limit: query.limit,
        totalRecords,
        totalPages: Math.max(1, Math.ceil(totalRecords / query.limit)),
      },
    };
  }

  public async getCategoryById(auth: AdminAuthorizationContext, id: string) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (!auth.isSuperAdmin) {
      const catScope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_DOCUMENT_CATEGORIES',
        'READ',
      );
      const docScope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_EMPLOYEE_DOCUMENTS',
        'READ',
      );
      if (catScope.branchIds.length === 0 && docScope.branchIds.length === 0) {
        throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
      }
    }
    const cat = await prisma.employeeDocumentCategory.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!cat) throw ApiError.notFound('Document category not found', 'DOCUMENT_CATEGORY_NOT_FOUND');
    return cat;
  }

  public async updateCategory(
    auth: AdminAuthorizationContext,
    id: string,
    input: Record<string, unknown>,
    meta: RequestAuditMeta,
  ) {
    if (!auth.isSuperAdmin) {
      const scope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_DOCUMENT_CATEGORIES',
        'WRITE',
      );
      if (scope.branchIds.length === 0) {
        throw ApiError.forbidden('HR_DOCUMENT_CATEGORIES WRITE permission is required', 'FORBIDDEN');
      }
    } else {
      await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    }

    try {
      return await prisma.$transaction(async (tx) => {
        const existing = await tx.employeeDocumentCategory.findFirst({
          where: { id, organizationId: auth.organizationId, deletedAt: null },
        });
        if (!existing) {
          throw ApiError.notFound('Document category not found', 'DOCUMENT_CATEGORY_NOT_FOUND');
        }
        if (input.isSensitive !== undefined && !auth.isSuperAdmin) {
          const sens = await hrmsAccessService.getAccessibleHrBranches(
            auth.userId,
            'HR_SENSITIVE_DOCUMENTS',
            'WRITE',
            tx,
          );
          if (sens.branchIds.length === 0) {
            throw ApiError.forbidden(
              'HR_SENSITIVE_DOCUMENTS WRITE permission is required to change sensitivity',
              'FORBIDDEN',
            );
          }
        }
        const updated = await tx.employeeDocumentCategory.update({
          where: { id },
          data: {
            ...(input as Prisma.EmployeeDocumentCategoryUncheckedUpdateInput),
            updatedBy: auth.userId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'HR_DOCUMENT_CATEGORY_UPDATED',
            entityType: 'EmployeeDocumentCategory',
            entityId: id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { updatedFields: Object.keys(input) },
          },
          tx,
        );
        return updated;
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'A document category with this name already exists',
          'DOCUMENT_CATEGORY_EXISTS',
        );
      }
      throw err;
    }
  }

  public async updateCategoryStatus(
    auth: AdminAuthorizationContext,
    id: string,
    isActive: boolean,
    meta: RequestAuditMeta,
  ) {
    return this.updateCategory(auth, id, { isActive }, meta);
  }

  public async deleteCategory(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    if (!auth.isSuperAdmin) {
      const scope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_DOCUMENT_CATEGORIES',
        'WRITE',
      );
      if (scope.branchIds.length === 0) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    }

    await prisma.$transaction(async (tx) => {
      const existing = await tx.employeeDocumentCategory.findFirst({
        where: { id, organizationId: auth.organizationId, deletedAt: null },
      });
      if (!existing) {
        throw ApiError.notFound('Document category not found', 'DOCUMENT_CATEGORY_NOT_FOUND');
      }
      await tx.employeeDocumentCategory.update({
        where: { id },
        data: { deletedAt: new Date(), deletedBy: auth.userId, isActive: false },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'HR_DOCUMENT_CATEGORY_DELETED',
          entityType: 'EmployeeDocumentCategory',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
    });
  }

  public async restoreCategory(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    if (!auth.isSuperAdmin) {
      const scope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_DOCUMENT_CATEGORIES',
        'WRITE',
      );
      if (scope.branchIds.length === 0) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    }

    return prisma.$transaction(async (tx) => {
      const existing = await tx.employeeDocumentCategory.findFirst({
        where: { id, organizationId: auth.organizationId },
      });
      if (!existing) {
        throw ApiError.notFound('Document category not found', 'DOCUMENT_CATEGORY_NOT_FOUND');
      }
      const restored = await tx.employeeDocumentCategory.update({
        where: { id },
        data: { deletedAt: null, deletedBy: null, isActive: true, updatedBy: auth.userId },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'HR_DOCUMENT_CATEGORY_RESTORED',
          entityType: 'EmployeeDocumentCategory',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
      return restored;
    });
  }

  // ============================================================================
  // Employee Document Upload, Versioning, Retrieval & Download
  // ============================================================================

  public async uploadDocument(
    auth: AdminAuthorizationContext,
    employeeId: string,
    input: {
      categoryId: string;
      title: string;
      description?: string;
      issueDate?: string;
      expiryDate?: string;
    },
    file: Express.Multer.File | undefined,
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ) {
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_DOCUMENTS',
        'WRITE',
      );
    }

    const category = await prisma.employeeDocumentCategory.findFirst({
      where: {
        id: input.categoryId,
        organizationId: auth.organizationId,
        isActive: true,
        deletedAt: null,
      },
    });
    if (!category) {
      throw ApiError.notFound('Document category not found or inactive', 'DOCUMENT_CATEGORY_NOT_FOUND');
    }

    if (mode === 'SELF' && !category.employeeCanUpload) {
      throw ApiError.forbidden(
        'Employees are not allowed to upload documents in this category',
        'UPLOAD_NOT_ALLOWED',
      );
    }

    if (mode === 'HR' && category.isSensitive && !auth.isSuperAdmin) {
      const canSensitive = await hrmsAccessService.canAccessEmployeeCapability(
        auth,
        employeeId,
        'HR_SENSITIVE_DOCUMENTS',
        'WRITE',
      );
      if (!canSensitive) {
        throw ApiError.forbidden(
          'HR_SENSITIVE_DOCUMENTS WRITE permission is required for sensitive documents',
          'FORBIDDEN',
        );
      }
    }

    if (category.requiresExpiryDate && !input.expiryDate) {
      throw ApiError.validation([
        { field: 'expiryDate', message: 'expiryDate is required for this document category' },
      ]);
    }

    if (!category.allowMultiple) {
      const existingCount = await prisma.employeeDocument.count({
        where: {
          organizationId: auth.organizationId,
          employeeProfileId: employeeId,
          categoryId: category.id,
          deletedAt: null,
        },
      });
      if (existingCount > 0) {
        throw ApiError.conflict(
          'Multiple documents are not allowed in this category. Upload a new version instead.',
          'MULTIPLE_DOCUMENTS_NOT_ALLOWED',
        );
      }
    }

    const processed = await validateAndProcessHrmsDocument(file, {
      allowedFileTypes: category.allowedFileTypes,
      maximumFileSizeMB: category.maximumFileSizeMB,
    });

    const documentId = crypto.randomUUID();
    const storageKey = buildEmployeeDocumentStorageKey(employeeId, documentId, processed.extension);
    const shouldEncrypt = category.isSensitive;
    const payloadBuffer = shouldEncrypt ? encryptIdentityDocument(processed.buffer) : processed.buffer;

    await storageService.putObject({
      key: storageKey,
      body: payloadBuffer,
      contentType: shouldEncrypt ? 'application/octet-stream' : processed.mimeType,
      cacheControl: 'private, no-store',
    });

    try {
      const result = await prisma.$transaction(async (tx) => {
        const versionId = crypto.randomUUID();
        const initialStatus: DocumentVerificationStatus = category.requiresVerification
          ? 'PENDING'
          : 'VERIFIED';

        await tx.employeeDocument.create({
          data: {
            id: documentId,
            organizationId: auth.organizationId,
            employeeProfileId: employeeId,
            categoryId: category.id,
            title: input.title,
            description: input.description ?? null,
            uploadedBy: auth.userId,
          },
        });

        const version = await tx.employeeDocumentVersion.create({
          data: {
            id: versionId,
            documentId,
            versionNumber: 1,
            storageKey,
            originalFileName: processed.originalFileName,
            mimeType: processed.mimeType,
            fileSize: processed.size,
            isEncrypted: shouldEncrypt,
            issueDate: input.issueDate ? parseIsoDateOnly(input.issueDate) : null,
            expiryDate: input.expiryDate ? parseIsoDateOnly(input.expiryDate) : null,
            verificationStatus: initialStatus,
            uploadedBy: auth.userId,
          },
        });

        const doc = await tx.employeeDocument.update({
          where: { id: documentId },
          data: { currentVersionId: versionId },
          include: {
            category: {
              select: {
                id: true,
                categoryCode: true,
                categoryName: true,
                isSensitive: true,
                employeeCanDownload: true,
              },
            },
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'EMPLOYEE_DOCUMENT_UPLOADED',
            entityType: 'EmployeeDocument',
            entityId: documentId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              employeeProfileId: employeeId,
              categoryCode: category.categoryCode,
              versionNumber: 1,
              isSensitive: shouldEncrypt,
              mimeType: processed.mimeType,
              fileSize: processed.size,
            },
          },
          tx,
        );

        return {
          ...doc,
          currentVersion: mapVersionDto(version),
        };
      });
      return result;
    } catch (err) {
      await storageService.deleteManyBestEffort([storageKey], 'hrms-document-upload-rollback');
      throw err;
    }
  }

  public async uploadNewVersion(
    auth: AdminAuthorizationContext,
    documentId: string,
    input: { issueDate?: string; expiryDate?: string },
    file: Express.Multer.File | undefined,
    meta: RequestAuditMeta,
  ) {
    const doc = await prisma.employeeDocument.findFirst({
      where: { id: documentId, organizationId: auth.organizationId, deletedAt: null },
      include: { category: true },
    });
    if (!doc) throw ApiError.notFound('Document not found', 'DOCUMENT_NOT_FOUND');

    const ownEmp = await prisma.employeeProfile.findFirst({
      where: { userId: auth.userId, organizationId: auth.organizationId },
      select: { id: true },
    });
    const isSelf = ownEmp?.id === doc.employeeProfileId;

    if (isSelf) {
      if (!doc.category.employeeCanUpload) {
        throw ApiError.forbidden('Employees cannot upload replacements in this category', 'FORBIDDEN');
      }
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        doc.employeeProfileId,
        'HR_EMPLOYEE_DOCUMENTS',
        'WRITE',
      );
      if (doc.category.isSensitive && !auth.isSuperAdmin) {
        const canSens = await hrmsAccessService.canAccessEmployeeCapability(
          auth,
          doc.employeeProfileId,
          'HR_SENSITIVE_DOCUMENTS',
          'WRITE',
        );
        if (!canSens) throw ApiError.forbidden('Sensitive document write permission required', 'FORBIDDEN');
      }
    }

    if (doc.category.requiresExpiryDate && !input.expiryDate) {
      throw ApiError.validation([
        { field: 'expiryDate', message: 'expiryDate is required for this document category' },
      ]);
    }

    const processed = await validateAndProcessHrmsDocument(file, {
      allowedFileTypes: doc.category.allowedFileTypes,
      maximumFileSizeMB: doc.category.maximumFileSizeMB,
    });

    const storageKey = buildEmployeeDocumentStorageKey(
      doc.employeeProfileId,
      doc.id,
      processed.extension,
    );
    const shouldEncrypt = doc.category.isSensitive;
    const payloadBuffer = shouldEncrypt ? encryptIdentityDocument(processed.buffer) : processed.buffer;

    await storageService.putObject({
      key: storageKey,
      body: payloadBuffer,
      contentType: shouldEncrypt ? 'application/octet-stream' : processed.mimeType,
      cacheControl: 'private, no-store',
    });

    try {
      return await prisma.$transaction(async (tx) => {
        // Lock parent document row to serialize concurrent replacement uploads
        await tx.$queryRaw`
          SELECT "id" FROM "employee_documents" WHERE "id" = ${documentId}::uuid FOR UPDATE
        `;

        const latest = await tx.employeeDocumentVersion.findFirst({
          where: { documentId },
          orderBy: [{ versionNumber: 'desc' }],
          select: { id: true, versionNumber: true },
        });
        const nextVersionNumber = (latest?.versionNumber ?? 0) + 1;

        // Mark previous version as replaced (DO NOT delete historical file or row!)
        if (latest) {
          await tx.employeeDocumentVersion.update({
            where: { id: latest.id },
            data: { replacedAt: new Date() },
          });
        }

        const newVersion = await tx.employeeDocumentVersion.create({
          data: {
            documentId,
            versionNumber: nextVersionNumber,
            storageKey,
            originalFileName: processed.originalFileName,
            mimeType: processed.mimeType,
            fileSize: processed.size,
            isEncrypted: shouldEncrypt,
            issueDate: input.issueDate ? parseIsoDateOnly(input.issueDate) : null,
            expiryDate: input.expiryDate ? parseIsoDateOnly(input.expiryDate) : null,
            // Never inherit previous verification status!
            verificationStatus: doc.category.requiresVerification ? 'PENDING' : 'VERIFIED',
            uploadedBy: auth.userId,
          },
        });

        await tx.employeeDocument.update({
          where: { id: documentId },
          data: { currentVersionId: newVersion.id },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'EMPLOYEE_DOCUMENT_VERSION_UPLOADED',
            entityType: 'EmployeeDocumentVersion',
            entityId: newVersion.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              documentId,
              employeeProfileId: doc.employeeProfileId,
              versionNumber: nextVersionNumber,
              replacedVersionId: latest?.id ?? null,
              isSensitive: shouldEncrypt,
            },
          },
          tx,
        );

        return mapVersionDto(newVersion);
      });
    } catch (err) {
      await storageService.deleteManyBestEffort([storageKey], 'hrms-document-version-rollback');
      throw err;
    }
  }

  public async listEmployeeDocuments(
    auth: AdminAuthorizationContext,
    employeeId: string,
    query: {
      page: number;
      limit: number;
      search?: string;
      categoryId?: string;
      verificationStatus?: DocumentVerificationStatus;
      includeDeleted: boolean;
    },
    mode: 'HR' | 'SELF',
  ) {
    let includeSensitive: boolean;
    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== employeeId) throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
      includeSensitive = true;
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        employeeId,
        'HR_EMPLOYEE_DOCUMENTS',
        'READ',
      );
      includeSensitive =
        auth.isSuperAdmin ||
        (await hrmsAccessService.canAccessEmployeeCapability(
          auth,
          employeeId,
          'HR_SENSITIVE_DOCUMENTS',
          'READ',
        ));
    }

    const where: Prisma.EmployeeDocumentWhereInput = {
      organizationId: auth.organizationId,
      employeeProfileId: employeeId,
      ...(query.includeDeleted && mode === 'HR' ? {} : { deletedAt: null }),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(includeSensitive ? {} : { category: { isSensitive: false } }),
      ...(query.search ? { title: { contains: query.search, mode: 'insensitive' } } : {}),
      ...(query.verificationStatus
        ? { currentVersion: { verificationStatus: query.verificationStatus } }
        : {}),
    };

    const rows = await prisma.employeeDocument.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      include: {
        category: {
          select: {
            id: true,
            categoryCode: true,
            categoryName: true,
            isSensitive: true,
            requiresVerification: true,
            employeeCanDownload: true,
          },
        },
        currentVersion: true,
      },
    });
    const totalRecords = await prisma.employeeDocument.count({ where });

    // Integrate existing Phase 6 Aadhaar identity document references (metadata only — no raw keys or numbers!)
    const identityDocs = includeSensitive
      ? await prisma.employeeIdentityDocument.findMany({
          where: { employeeProfileId: employeeId, deletedAt: null },
          select: { id: true, mimeType: true, fileSize: true, createdAt: true },
        })
      : [];

    return {
      documents: rows.map((d) => ({
        id: d.id,
        employeeProfileId: d.employeeProfileId,
        category: d.category,
        title: d.title,
        description: d.description,
        currentVersion: d.currentVersion ? mapVersionDto(d.currentVersion) : null,
        deletedAt: d.deletedAt?.toISOString() ?? null,
        createdAt: d.createdAt.toISOString(),
        updatedAt: d.updatedAt.toISOString(),
      })),
      identityDocumentReferences: identityDocs.map((idDoc) => ({
        id: idDoc.id,
        type: 'AADHAAR_IDENTITY_DOCUMENT',
        mimeType: idDoc.mimeType,
        fileSize: idDoc.fileSize,
        protectedEndpoint: `/api/v1/employees/${employeeId}/documents/${idDoc.id}`,
        createdAt: idDoc.createdAt.toISOString(),
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        totalRecords,
        totalPages: Math.max(1, Math.ceil(totalRecords / query.limit)),
      },
    };
  }

  public async getDocumentById(auth: AdminAuthorizationContext, documentId: string) {
    const doc = await prisma.employeeDocument.findFirst({
      where: { id: documentId, organizationId: auth.organizationId },
      include: {
        category: true,
        currentVersion: true,
        versions: { orderBy: [{ versionNumber: 'desc' }] },
      },
    });
    if (!doc) throw ApiError.notFound('Document not found', 'DOCUMENT_NOT_FOUND');

    const own = await prisma.employeeProfile.findFirst({
      where: { userId: auth.userId, organizationId: auth.organizationId },
      select: { id: true },
    });
    const isSelf = own?.id === doc.employeeProfileId;

    if (!isSelf) {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        doc.employeeProfileId,
        'HR_EMPLOYEE_DOCUMENTS',
        'READ',
      );
      if (doc.category.isSensitive && !auth.isSuperAdmin) {
        const canSens = await hrmsAccessService.canAccessEmployeeCapability(
          auth,
          doc.employeeProfileId,
          'HR_SENSITIVE_DOCUMENTS',
          'READ',
        );
        if (!canSens) throw ApiError.forbidden('Sensitive document permission required', 'FORBIDDEN');
      }
    }

    return {
      id: doc.id,
      employeeProfileId: doc.employeeProfileId,
      category: {
        id: doc.category.id,
        categoryCode: doc.category.categoryCode,
        categoryName: doc.category.categoryName,
        isSensitive: doc.category.isSensitive,
        requiresVerification: doc.category.requiresVerification,
        employeeCanDownload: doc.category.employeeCanDownload,
      },
      title: doc.title,
      description: doc.description,
      deletedAt: doc.deletedAt?.toISOString() ?? null,
      currentVersion: doc.currentVersion ? mapVersionDto(doc.currentVersion) : null,
      versions: doc.versions.map(mapVersionDto),
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
    };
  }

  public async listDocumentVersions(auth: AdminAuthorizationContext, documentId: string) {
    const detail = await this.getDocumentById(auth, documentId);
    return { documentId: detail.id, versions: detail.versions };
  }

  public async downloadDocumentVersion(
    auth: AdminAuthorizationContext,
    documentId: string,
    versionId: string | undefined,
    mode: 'HR' | 'SELF',
    meta: RequestAuditMeta,
  ): Promise<{ buffer: Buffer; mimeType: string; fileName: string }> {
    const doc = await prisma.employeeDocument.findFirst({
      where: { id: documentId, organizationId: auth.organizationId, deletedAt: null },
      include: { category: true },
    });
    if (!doc) throw ApiError.notFound('Document not found', 'DOCUMENT_NOT_FOUND');

    if (mode === 'SELF') {
      const own = await hrmsAccessService.requireOwnEmployeeProfile(auth);
      if (own.id !== doc.employeeProfileId) {
        throw ApiError.forbidden('Forbidden', 'FORBIDDEN');
      }
      if (!doc.category.employeeCanDownload) {
        throw ApiError.forbidden(
          'Downloading this document category is restricted for employees',
          'DOWNLOAD_NOT_ALLOWED',
        );
      }
    } else {
      await hrmsAccessService.assertEmployeeHrmsScope(
        auth,
        doc.employeeProfileId,
        'HR_EMPLOYEE_DOCUMENTS',
        'READ',
      );
      if (doc.category.isSensitive && !auth.isSuperAdmin) {
        const canSens = await hrmsAccessService.canAccessEmployeeCapability(
          auth,
          doc.employeeProfileId,
          'HR_SENSITIVE_DOCUMENTS',
          'READ',
        );
        if (!canSens) {
          throw ApiError.forbidden(
            'HR_SENSITIVE_DOCUMENTS READ permission is required to download sensitive documents',
            'FORBIDDEN',
          );
        }
      }
    }

    const targetVersionId = versionId ?? doc.currentVersionId;
    if (!targetVersionId) {
      throw ApiError.notFound('Document has no uploaded version', 'DOCUMENT_VERSION_NOT_FOUND');
    }

    const version = await prisma.employeeDocumentVersion.findFirst({
      where: { id: targetVersionId, documentId: doc.id },
    });
    if (!version) {
      throw ApiError.notFound('Document version not found', 'DOCUMENT_VERSION_NOT_FOUND');
    }

    const stored = await storageService.getObjectStream(version.storageKey);
    const rawBuffer = await readStreamToBuffer(stored.stream);
    const plaintext = version.isEncrypted ? decryptIdentityDocument(rawBuffer) : rawBuffer;

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'EMPLOYEE_DOCUMENT_DOWNLOADED',
      entityType: 'EmployeeDocumentVersion',
      entityId: version.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        documentId: doc.id,
        employeeProfileId: doc.employeeProfileId,
        versionNumber: version.versionNumber,
        mode,
        isSensitive: doc.category.isSensitive,
      },
    });

    return {
      buffer: plaintext,
      mimeType: version.mimeType,
      fileName: sanitizeDownloadFilename(version.originalFileName, 'document'),
    };
  }

  // ============================================================================
  // Verification Workflow (optimistic concurrency + anti-self-approval)
  // ============================================================================

  public async reviewDocumentVersion(
    auth: AdminAuthorizationContext,
    documentId: string,
    versionId: string,
    action: 'VERIFIED' | 'REJECTED' | 'REUPLOAD_REQUIRED',
    options: { reason?: string; expectedRowVersion?: number },
    meta: RequestAuditMeta,
  ) {
    const doc = await prisma.employeeDocument.findFirst({
      where: { id: documentId, organizationId: auth.organizationId, deletedAt: null },
      include: {
        category: { select: { isSensitive: true } },
        employeeProfile: { select: { userId: true } },
      },
    });
    if (!doc) throw ApiError.notFound('Document not found', 'DOCUMENT_NOT_FOUND');

    await hrmsAccessService.assertEmployeeHrmsScope(
      auth,
      doc.employeeProfileId,
      'HR_DOCUMENT_VERIFICATION',
      'WRITE',
    );

    if (doc.employeeProfile.userId === auth.userId) {
      throw ApiError.forbidden(
        'Employees cannot verify, reject, or review their own documents',
        'SELF_APPROVAL_FORBIDDEN',
      );
    }

    if ((action === 'REJECTED' || action === 'REUPLOAD_REQUIRED') && !options.reason) {
      throw ApiError.validation([
        { field: 'reason', message: 'A mandatory reason is required for rejection or re-upload request' },
      ]);
    }

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "employee_documents" WHERE "id" = ${documentId}::uuid FOR UPDATE
      `;
      const freshDoc = await tx.employeeDocument.findUniqueOrThrow({
        where: { id: documentId },
        select: { currentVersionId: true },
      });
      if (freshDoc.currentVersionId !== versionId) {
        throw ApiError.conflict(
          'Cannot review a replaced/stale document version. Please review the current version.',
          'STALE_DOCUMENT_VERSION',
        );
      }

      const version = await tx.employeeDocumentVersion.findFirst({
        where: { id: versionId, documentId },
      });
      if (!version) {
        throw ApiError.notFound('Document version not found', 'DOCUMENT_VERSION_NOT_FOUND');
      }

      if (
        options.expectedRowVersion !== undefined &&
        version.rowVersion !== options.expectedRowVersion
      ) {
        throw ApiError.conflict(
          'Document version was concurrently modified. Refresh and try again.',
          'CONCURRENCY_CONFLICT',
        );
      }

      const updated = await tx.employeeDocumentVersion.update({
        where: { id: versionId },
        data: {
          verificationStatus: action,
          verifiedBy: auth.userId,
          verifiedAt: new Date(),
          rejectionReason: action === 'VERIFIED' ? null : (options.reason ?? null),
          rowVersion: { increment: 1 },
        },
      });

      const auditAction =
        action === 'VERIFIED'
          ? 'EMPLOYEE_DOCUMENT_VERIFIED'
          : action === 'REJECTED'
            ? 'EMPLOYEE_DOCUMENT_REJECTED'
            : 'EMPLOYEE_DOCUMENT_REUPLOAD_REQUESTED';

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: auditAction,
          entityType: 'EmployeeDocumentVersion',
          entityId: versionId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            documentId,
            employeeProfileId: doc.employeeProfileId,
            versionNumber: version.versionNumber,
            status: action,
          },
        },
        tx,
      );

      return mapVersionDto(updated);
    });
  }

  public async softDeleteDocument(
    auth: AdminAuthorizationContext,
    documentId: string,
    meta: RequestAuditMeta,
  ) {
    const doc = await prisma.employeeDocument.findFirst({
      where: { id: documentId, organizationId: auth.organizationId, deletedAt: null },
    });
    if (!doc) throw ApiError.notFound('Document not found', 'DOCUMENT_NOT_FOUND');

    await hrmsAccessService.assertEmployeeHrmsScope(
      auth,
      doc.employeeProfileId,
      'HR_EMPLOYEE_DOCUMENTS',
      'WRITE',
    );

    await prisma.$transaction(async (tx) => {
      await tx.employeeDocument.update({
        where: { id: documentId },
        data: { deletedAt: new Date(), deletedBy: auth.userId },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_DOCUMENT_DELETED',
          entityType: 'EmployeeDocument',
          entityId: documentId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: doc.employeeProfileId },
        },
        tx,
      );
    });
  }

  public async restoreDocument(
    auth: AdminAuthorizationContext,
    documentId: string,
    meta: RequestAuditMeta,
  ) {
    const doc = await prisma.employeeDocument.findFirst({
      where: { id: documentId, organizationId: auth.organizationId },
    });
    if (!doc) throw ApiError.notFound('Document not found', 'DOCUMENT_NOT_FOUND');

    await hrmsAccessService.assertEmployeeHrmsScope(
      auth,
      doc.employeeProfileId,
      'HR_EMPLOYEE_DOCUMENTS',
      'WRITE',
    );

    return prisma.$transaction(async (tx) => {
      const restored = await tx.employeeDocument.update({
        where: { id: documentId },
        data: { deletedAt: null, deletedBy: null },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_DOCUMENT_RESTORED',
          entityType: 'EmployeeDocument',
          entityId: documentId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { employeeProfileId: doc.employeeProfileId },
        },
        tx,
      );
      return restored;
    });
  }

  // ============================================================================
  // Expiring & Expired Document Lists
  // ============================================================================

  public async listExpiringOrExpiredDocuments(
    auth: AdminAuthorizationContext,
    mode: 'EXPIRING' | 'EXPIRED',
    query: { page: number; limit: number; withinDays: number; branchId?: string },
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_EMPLOYEE_DOCUMENTS',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('HR_EMPLOYEE_DOCUMENTS READ permission required', 'FORBIDDEN');
    }
    if (query.branchId && !scope.isSuperAdmin && !scope.branchIds.includes(query.branchId)) {
      throw ApiError.forbidden('Requested branch is outside your authorized scope', 'FORBIDDEN');
    }

    const todayIso = getTodayIsoDateUtc();
    const todayDate = parseIsoDateOnly(todayIso);
    const futureDate = parseIsoDateOnly(addDaysToIsoDate(todayIso, query.withinDays));

    const branchIds = query.branchId
      ? [query.branchId]
      : scope.isSuperAdmin
        ? null
        : scope.branchIds;

    const sensScope = auth.isSuperAdmin
      ? { isSuperAdmin: true, branchIds: [] as string[] }
      : await hrmsAccessService.getAccessibleHrBranches(
          auth.userId,
          'HR_SENSITIVE_DOCUMENTS',
          'READ',
        );
    const canSeeSensitive = sensScope.isSuperAdmin || sensScope.branchIds.length > 0;

    const where: Prisma.EmployeeDocumentWhereInput = {
      organizationId: auth.organizationId,
      deletedAt: null,
      ...(canSeeSensitive ? {} : { category: { isSensitive: false } }),
      currentVersion: {
        expiryDate:
          mode === 'EXPIRED'
            ? { lt: todayDate }
            : { gte: todayDate, lte: futureDate },
      },
      ...(branchIds !== null
        ? {
            employeeProfile: {
              OR: [
                { assignments: { some: { branchId: { in: branchIds }, revokedAt: null } } },
                { departmentAssignments: { some: { branchId: { in: branchIds }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: todayDate } }] } } },
              ],
            },
          }
        : {}),
    };

    const rows = await prisma.employeeDocument.findMany({
      where,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      orderBy: [{ currentVersion: { expiryDate: 'asc' } }],
      include: {
        category: { select: { id: true, categoryCode: true, categoryName: true, isSensitive: true } },
        currentVersion: true,
        employeeProfile: {
          select: {
            id: true,
            employeeCode: true,
            user: { select: { fullName: true } },
          },
        },
      },
    });
    const totalRecords = await prisma.employeeDocument.count({ where });

    return {
      documents: rows.map((r) => ({
        id: r.id,
        title: r.title,
        category: r.category,
        employee: {
          id: r.employeeProfile.id,
          employeeCode: r.employeeProfile.employeeCode,
          fullName: r.employeeProfile.user.fullName,
        },
        currentVersion: r.currentVersion ? mapVersionDto(r.currentVersion) : null,
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        totalRecords,
        totalPages: Math.max(1, Math.ceil(totalRecords / query.limit)),
      },
    };
  }
}

export const documentManagementService = new DocumentManagementService();
