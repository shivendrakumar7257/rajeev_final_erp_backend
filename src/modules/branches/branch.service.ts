import crypto from 'node:crypto';
import type { Readable } from 'node:stream';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { storageService, type StorageService } from '../../services/storage/storage.service.js';
import { ApiError } from '../../utils/apiError.js';
import { auditService } from '../audit/audit.service.js';
import {
  mapBranchCreateResponse,
  mapBranchDetail,
  mapBranchListItem,
} from './branch.mapper.js';
import { branchRepository } from './branch.repository.js';
import type {
  BranchAuthorizationContext,
  BranchCreateResponseDto,
  BranchDetailDto,
  BranchListQuery,
  CreateBranchInput,
  ListBranchesResultDto,
  ProcessedBranchImage,
  ProcessedCertification,
  RequestAuditMeta,
  UpdateBranchInput,
} from './branch.types.js';
import {
  buildBranchImageKey,
  buildCertificationKey,
  formatContentDisposition,
  processBranchImageFile,
  processCertificationFile,
} from './branch.upload.js';

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === 'P2002'
  );
}

export type FileDeliveryResult =
  | { mode: 'redirect'; url: string }
  | {
      mode: 'stream';
      stream: Readable;
      contentType: string;
      contentLength?: number;
      contentDisposition?: string;
    };

export class BranchService {
  private readonly storage: StorageService;

  constructor(storage: StorageService = storageService) {
    this.storage = storage;
  }

  /**
   * Centralized authorization check designed so future dynamic permission-based
   * RBAC can be plugged in here without rewriting branch business logic.
   */
  private assertCanManageBranches(auth: BranchAuthorizationContext): void {
    if (!auth.isSuperAdmin) {
      throw ApiError.forbidden('Super Admin privileges required', 'FORBIDDEN');
    }
  }

  public async createBranch(
    auth: BranchAuthorizationContext,
    input: CreateBranchInput,
    branchImageFile: Express.Multer.File | undefined,
    certificationFiles: Express.Multer.File[],
    auditMeta: RequestAuditMeta,
  ): Promise<BranchCreateResponseDto> {
    this.assertCanManageBranches(auth);

    if (!branchImageFile) {
      throw ApiError.validation(
        [{ field: 'branchImage', message: 'Branch image is required' }],
        'Validation failed',
      );
    }

    if (certificationFiles.length > env.BRANCH_CERTIFICATION_MAX_COUNT) {
      throw ApiError.validation(
        [
          {
            field: 'certifications',
            message: `Maximum ${env.BRANCH_CERTIFICATION_MAX_COUNT} certifications are allowed per branch`,
          },
        ],
        'Certification count limit exceeded',
        'FILE_LIMIT_EXCEEDED',
      );
    }

    // Check name uniqueness early to avoid wasting CPU/storage processing uploads on obvious conflicts
    const existing = await branchRepository.findActiveByNameInsensitive(
      auth.organizationId,
      input.branchName,
    );
    if (existing) {
      throw ApiError.conflict(
        `A branch named "${input.branchName}" already exists in this organization`,
        'BRANCH_NAME_EXISTS',
      );
    }

    // Validate & process branch image + all certifications before touching storage
    const processedImage: ProcessedBranchImage = await processBranchImageFile(branchImageFile);
    const processedCerts: ProcessedCertification[] = [];
    for (const file of certificationFiles) {
      processedCerts.push(await processCertificationFile(file));
    }

    const branchId = crypto.randomUUID();
    const imageKey = buildBranchImageKey(branchId);
    const uploadedKeys: string[] = [];

    try {
      await this.storage.putObject({
        key: imageKey,
        body: processedImage.buffer,
        contentType: processedImage.mimeType,
        cacheControl: 'private, no-store',
      });
      uploadedKeys.push(imageKey);

      const certUploads: Array<{
        key: string;
        meta: ProcessedCertification;
      }> = [];

      for (const cert of processedCerts) {
        const certKey = buildCertificationKey(branchId, cert.extension);
        await this.storage.putObject({
          key: certKey,
          body: cert.buffer,
          contentType: cert.mimeType,
          contentDisposition: formatContentDisposition(cert.originalFileName),
          cacheControl: 'private, no-store',
        });
        uploadedKeys.push(certKey);
        certUploads.push({ key: certKey, meta: cert });
      }

      const { branch, certifications } = await prisma.$transaction(async (tx) => {
        const conflictInTx = await branchRepository.findActiveByNameInsensitive(
          auth.organizationId,
          input.branchName,
          undefined,
          tx,
        );
        if (conflictInTx) {
          throw ApiError.conflict(
            `A branch named "${input.branchName}" already exists in this organization`,
            'BRANCH_NAME_EXISTS',
          );
        }

        const branchCode = await branchRepository.generateNextBranchCode(
          auth.organizationId,
          tx,
        );

        const created = await branchRepository.createBranchWithCertifications(
          {
            id: branchId,
            organizationId: auth.organizationId,
            branchCode,
            branchName: input.branchName,
            branchAddress: input.branchAddress,
            branchMobile: input.branchMobile,
            branchEmail: input.branchEmail,
            branchImageKey: imageKey,
            branchImageMimeType: processedImage.mimeType,
            branchImageSize: processedImage.size,
            isActive: true,
            createdBy: auth.userId,
          },
          certUploads.map(({ key, meta }) => ({
            branchId,
            originalFileName: meta.originalFileName,
            fileKey: key,
            mimeType: meta.mimeType,
            fileSize: meta.size,
            uploadedBy: auth.userId,
          })),
          tx,
        );

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'BRANCH_CREATED',
            entityType: 'Branch',
            entityId: created.branch.id,
            requestId: auditMeta.requestId,
            ipAddress: auditMeta.ipAddress,
            userAgent: auditMeta.userAgent,
            metadata: {
              branchCode: created.branch.branchCode,
              changedFields: [
                'branchName',
                'branchAddress',
                'branchMobile',
                'branchEmail',
                'branchImage',
                ...(created.certifications.length > 0 ? ['certifications'] : []),
              ],
              certificationCount: created.certifications.length,
            },
          },
          tx,
        );

        if (created.certifications.length > 0) {
          await auditService.record(
            {
              organizationId: auth.organizationId,
              actorId: auth.userId,
              action: 'BRANCH_CERTIFICATION_UPLOADED',
              entityType: 'Branch',
              entityId: created.branch.id,
              requestId: auditMeta.requestId,
              ipAddress: auditMeta.ipAddress,
              userAgent: auditMeta.userAgent,
              metadata: {
                branchCode: created.branch.branchCode,
                uploadedCount: created.certifications.length,
                certificationIds: created.certifications.map((c) => c.id),
              },
            },
            tx,
          );
        }

        return created;
      });

      return mapBranchCreateResponse(branch, certifications, this.storage);
    } catch (err) {
      // Prevent orphan files whenever upload or database transaction fails
      await this.storage.deleteManyBestEffort(uploadedKeys, 'create-branch-rollback');

      if (isUniqueConstraintError(err)) {
        throw ApiError.conflict(
          `A branch named "${input.branchName}" already exists in this organization`,
          'BRANCH_NAME_EXISTS',
        );
      }
      throw err;
    }
  }

  public async listBranches(
    auth: BranchAuthorizationContext,
    query: BranchListQuery,
  ): Promise<ListBranchesResultDto> {
    this.assertCanManageBranches(auth);

    const [{ branches, totalRecords }, summary] = await Promise.all([
      branchRepository.findMany(auth.organizationId, query),
      branchRepository.getSummary(auth.organizationId),
    ]);

    const mappedBranches = await Promise.all(
      branches.map((branch) => mapBranchListItem(branch, this.storage)),
    );

    const totalPages = totalRecords === 0 ? 0 : Math.ceil(totalRecords / query.limit);

    return {
      branches: mappedBranches,
      pagination: {
        page: query.page,
        limit: query.limit,
        totalRecords,
        totalPages,
      },
      summary,
    };
  }

  public async getBranchById(
    auth: BranchAuthorizationContext,
    branchId: string,
  ): Promise<BranchDetailDto> {
    this.assertCanManageBranches(auth);

    const branch = await branchRepository.findByIdWithActiveCertifications(
      auth.organizationId,
      branchId,
    );
    if (!branch) {
      throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');
    }

    return mapBranchDetail(branch, this.storage);
  }

  public async updateBranch(
    auth: BranchAuthorizationContext,
    branchId: string,
    input: UpdateBranchInput,
    branchImageFile: Express.Multer.File | undefined,
    certificationFiles: Express.Multer.File[],
    auditMeta: RequestAuditMeta,
  ): Promise<BranchDetailDto> {
    this.assertCanManageBranches(auth);

    const textFieldsProvided = (
      Object.entries(input) as Array<[keyof UpdateBranchInput, string | undefined]>
    )
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key);

    if (
      textFieldsProvided.length === 0 &&
      !branchImageFile &&
      certificationFiles.length === 0
    ) {
      throw ApiError.validation(
        [{ field: 'body', message: 'At least one field or file must be provided for update' }],
        'No changes provided',
        'NO_CHANGES_PROVIDED',
      );
    }

    const existingBranch = await branchRepository.findById(auth.organizationId, branchId);
    if (!existingBranch) {
      throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');
    }
    if (existingBranch.deletedAt !== null) {
      throw ApiError.conflict(
        'Cannot update a deleted branch. Restore it first.',
        'BRANCH_DELETED',
      );
    }

    if (input.branchName !== undefined) {
      const nameConflict = await branchRepository.findActiveByNameInsensitive(
        auth.organizationId,
        input.branchName,
        branchId,
      );
      if (nameConflict) {
        throw ApiError.conflict(
          `A branch named "${input.branchName}" already exists in this organization`,
          'BRANCH_NAME_EXISTS',
        );
      }
    }

    if (certificationFiles.length > 0) {
      const currentCount = await branchRepository.countActiveCertifications(branchId);
      if (currentCount + certificationFiles.length > env.BRANCH_CERTIFICATION_MAX_COUNT) {
        throw ApiError.validation(
          [
            {
              field: 'certifications',
              message: `Maximum ${env.BRANCH_CERTIFICATION_MAX_COUNT} certifications are allowed per branch (currently ${currentCount})`,
            },
          ],
          'Certification count limit exceeded',
          'FILE_LIMIT_EXCEEDED',
        );
      }
    }

    // Validate & process new files before uploading
    const processedImage = branchImageFile
      ? await processBranchImageFile(branchImageFile)
      : undefined;

    const processedCerts: ProcessedCertification[] = [];
    for (const file of certificationFiles) {
      processedCerts.push(await processCertificationFile(file));
    }

    const newlyUploadedKeys: string[] = [];
    let newImageKey: string | undefined;
    let previousImageKeyToDelete: string | undefined;

    try {
      if (processedImage) {
        newImageKey = buildBranchImageKey(branchId);
        await this.storage.putObject({
          key: newImageKey,
          body: processedImage.buffer,
          contentType: processedImage.mimeType,
          cacheControl: 'private, no-store',
        });
        newlyUploadedKeys.push(newImageKey);
      }

      const certUploads: Array<{ key: string; meta: ProcessedCertification }> = [];
      for (const cert of processedCerts) {
        const certKey = buildCertificationKey(branchId, cert.extension);
        await this.storage.putObject({
          key: certKey,
          body: cert.buffer,
          contentType: cert.mimeType,
          contentDisposition: formatContentDisposition(cert.originalFileName),
          cacheControl: 'private, no-store',
        });
        newlyUploadedKeys.push(certKey);
        certUploads.push({ key: certKey, meta: cert });
      }

      const updatedBranch = await prisma.$transaction(async (tx) => {
        // Lock the branch row to prevent concurrent certification uploads from exceeding max count
        const locked = await branchRepository.lockActiveBranchForUpdate(
          auth.organizationId,
          branchId,
          tx,
        );
        if (!locked) {
          throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');
        }

        const currentBranch = await branchRepository.findById(auth.organizationId, branchId, tx);
        if (!currentBranch || currentBranch.deletedAt !== null) {
          throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');
        }

        if (input.branchName !== undefined) {
          const conflictInTx = await branchRepository.findActiveByNameInsensitive(
            auth.organizationId,
            input.branchName,
            branchId,
            tx,
          );
          if (conflictInTx) {
            throw ApiError.conflict(
              `A branch named "${input.branchName}" already exists in this organization`,
              'BRANCH_NAME_EXISTS',
            );
          }
        }

        if (certUploads.length > 0) {
          const lockedCertCount = await branchRepository.countActiveCertifications(branchId, tx);
          if (lockedCertCount + certUploads.length > env.BRANCH_CERTIFICATION_MAX_COUNT) {
            throw ApiError.validation(
              [
                {
                  field: 'certifications',
                  message: `Maximum ${env.BRANCH_CERTIFICATION_MAX_COUNT} certifications are allowed per branch (currently ${lockedCertCount})`,
                },
              ],
              'Certification count limit exceeded',
              'FILE_LIMIT_EXCEEDED',
            );
          }
        }

        const changedFields: string[] = [];
        const updateData: Record<string, unknown> = {
          updatedBy: auth.userId,
        };

        if (input.branchName !== undefined && input.branchName !== currentBranch.branchName) {
          updateData.branchName = input.branchName;
          changedFields.push('branchName');
        }
        if (
          input.branchAddress !== undefined &&
          input.branchAddress !== currentBranch.branchAddress
        ) {
          updateData.branchAddress = input.branchAddress;
          changedFields.push('branchAddress');
        }
        if (
          input.branchMobile !== undefined &&
          input.branchMobile !== currentBranch.branchMobile
        ) {
          updateData.branchMobile = input.branchMobile;
          changedFields.push('branchMobile');
        }
        if (input.branchEmail !== undefined && input.branchEmail !== currentBranch.branchEmail) {
          updateData.branchEmail = input.branchEmail;
          changedFields.push('branchEmail');
        }

        if (newImageKey && processedImage) {
          updateData.branchImageKey = newImageKey;
          updateData.branchImageMimeType = processedImage.mimeType;
          updateData.branchImageSize = processedImage.size;
          previousImageKeyToDelete = currentBranch.branchImageKey;
        }

        const { branch, createdCertifications } =
          await branchRepository.updateBranchAndAppendCertifications(
            branchId,
            updateData,
            certUploads.map(({ key, meta }) => ({
              branchId,
              originalFileName: meta.originalFileName,
              fileKey: key,
              mimeType: meta.mimeType,
              fileSize: meta.size,
              uploadedBy: auth.userId,
            })),
            tx,
          );

        if (changedFields.length > 0 || textFieldsProvided.length > 0) {
          await auditService.record(
            {
              organizationId: auth.organizationId,
              actorId: auth.userId,
              action: 'BRANCH_UPDATED',
              entityType: 'Branch',
              entityId: branch.id,
              requestId: auditMeta.requestId,
              ipAddress: auditMeta.ipAddress,
              userAgent: auditMeta.userAgent,
              metadata: {
                branchCode: branch.branchCode,
                changedFields: changedFields.length > 0 ? changedFields : textFieldsProvided,
              },
            },
            tx,
          );
        }

        if (newImageKey) {
          await auditService.record(
            {
              organizationId: auth.organizationId,
              actorId: auth.userId,
              action: 'BRANCH_IMAGE_UPDATED',
              entityType: 'Branch',
              entityId: branch.id,
              requestId: auditMeta.requestId,
              ipAddress: auditMeta.ipAddress,
              userAgent: auditMeta.userAgent,
              metadata: {
                branchCode: branch.branchCode,
                previousImageReplaced: true,
              },
            },
            tx,
          );
        }

        if (createdCertifications.length > 0) {
          await auditService.record(
            {
              organizationId: auth.organizationId,
              actorId: auth.userId,
              action: 'BRANCH_CERTIFICATION_UPLOADED',
              entityType: 'Branch',
              entityId: branch.id,
              requestId: auditMeta.requestId,
              ipAddress: auditMeta.ipAddress,
              userAgent: auditMeta.userAgent,
              metadata: {
                branchCode: branch.branchCode,
                uploadedCount: createdCertifications.length,
                certificationIds: createdCertifications.map((c) => c.id),
              },
            },
            tx,
          );
        }

        return branch;
      });

      // Delete old image ONLY after the database transaction commits cleanly
      if (previousImageKeyToDelete && previousImageKeyToDelete !== newImageKey) {
        await this.storage.deleteManyBestEffort(
          [previousImageKeyToDelete],
          'replace-branch-image-old-cleanup',
        );
      }

      return mapBranchDetail(updatedBranch, this.storage);
    } catch (err) {
      // On failure, clean up only newly uploaded objects; keep previous image intact
      await this.storage.deleteManyBestEffort(newlyUploadedKeys, 'update-branch-rollback');

      if (isUniqueConstraintError(err)) {
        throw ApiError.conflict(
          `A branch named "${input.branchName ?? ''}" already exists in this organization`,
          'BRANCH_NAME_EXISTS',
        );
      }
      throw err;
    }
  }

  public async updateBranchStatus(
    auth: BranchAuthorizationContext,
    branchId: string,
    isActive: boolean,
    auditMeta: RequestAuditMeta,
  ): Promise<{ id: string; branchCode: string; isActive: boolean; updatedAt: string }> {
    this.assertCanManageBranches(auth);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await branchRepository.findById(auth.organizationId, branchId, tx);
      if (!existing) {
        throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');
      }
      if (existing.deletedAt !== null) {
        throw ApiError.conflict(
          'Cannot change status of a deleted branch. Restore it first.',
          'BRANCH_DELETED',
        );
      }

      const branch = await branchRepository.updateStatus(branchId, isActive, auth.userId, tx);

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: isActive ? 'BRANCH_ACTIVATED' : 'BRANCH_DEACTIVATED',
          entityType: 'Branch',
          entityId: branch.id,
          requestId: auditMeta.requestId,
          ipAddress: auditMeta.ipAddress,
          userAgent: auditMeta.userAgent,
          metadata: {
            branchCode: branch.branchCode,
            changedFields: ['isActive'],
            isActive,
          },
        },
        tx,
      );

      return branch;
    });

    return {
      id: updated.id,
      branchCode: updated.branchCode,
      isActive: updated.isActive,
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  public async deleteBranch(
    auth: BranchAuthorizationContext,
    branchId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<{ id: string; branchCode: string; isActive: boolean; deletedAt: string }> {
    this.assertCanManageBranches(auth);

    const deleted = await prisma.$transaction(async (tx) => {
      const existing = await branchRepository.findById(auth.organizationId, branchId, tx);
      if (!existing) {
        throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');
      }
      if (existing.deletedAt !== null) {
        throw ApiError.conflict('Branch is already deleted', 'BRANCH_ALREADY_DELETED');
      }

      const branch = await branchRepository.softDelete(branchId, auth.userId, tx);

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'BRANCH_DELETED',
          entityType: 'Branch',
          entityId: branch.id,
          requestId: auditMeta.requestId,
          ipAddress: auditMeta.ipAddress,
          userAgent: auditMeta.userAgent,
          metadata: {
            branchCode: branch.branchCode,
            changedFields: ['isActive', 'deletedAt', 'deletedBy'],
          },
        },
        tx,
      );

      return branch;
    });

    return {
      id: deleted.id,
      branchCode: deleted.branchCode,
      isActive: deleted.isActive,
      deletedAt: deleted.deletedAt ? deleted.deletedAt.toISOString() : new Date().toISOString(),
    };
  }

  public async restoreBranch(
    auth: BranchAuthorizationContext,
    branchId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<BranchDetailDto> {
    this.assertCanManageBranches(auth);

    try {
      const restored = await prisma.$transaction(async (tx) => {
        const existing = await branchRepository.findById(auth.organizationId, branchId, tx);
        if (!existing) {
          throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');
        }
        if (existing.deletedAt === null) {
          throw ApiError.conflict('Branch is not deleted', 'BRANCH_NOT_DELETED');
        }

        const conflict = await branchRepository.findActiveByNameInsensitive(
          auth.organizationId,
          existing.branchName,
          branchId,
          tx,
        );
        if (conflict) {
          throw ApiError.conflict(
            `Cannot restore branch because another active branch named "${existing.branchName}" already exists`,
            'BRANCH_NAME_CONFLICT',
          );
        }

        const branch = await branchRepository.restore(branchId, auth.userId, tx);

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'BRANCH_RESTORED',
            entityType: 'Branch',
            entityId: branch.id,
            requestId: auditMeta.requestId,
            ipAddress: auditMeta.ipAddress,
            userAgent: auditMeta.userAgent,
            metadata: {
              branchCode: branch.branchCode,
              changedFields: ['deletedAt', 'deletedBy', 'isActive'],
              restoredAsInactive: true,
            },
          },
          tx,
        );

        return branch;
      });

      return mapBranchDetail(restored, this.storage);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw ApiError.conflict(
          'Cannot restore branch because another branch already uses this name',
          'BRANCH_NAME_CONFLICT',
        );
      }
      throw err;
    }
  }

  public async removeCertification(
    auth: BranchAuthorizationContext,
    branchId: string,
    certificationId: string,
    auditMeta: RequestAuditMeta,
  ): Promise<{ branchId: string; certificationId: string; deletedAt: string }> {
    this.assertCanManageBranches(auth);

    const deletedCert = await prisma.$transaction(async (tx) => {
      const branch = await branchRepository.findById(auth.organizationId, branchId, tx);
      if (!branch) {
        throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');
      }

      const cert = await branchRepository.findActiveCertification(
        auth.organizationId,
        branchId,
        certificationId,
        tx,
      );
      if (!cert) {
        throw ApiError.notFound('Certification not found', 'CERTIFICATION_NOT_FOUND');
      }

      const updatedCert = await branchRepository.softDeleteCertification(
        certificationId,
        auth.userId,
        tx,
      );

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'BRANCH_CERTIFICATION_DELETED',
          entityType: 'Branch',
          entityId: branch.id,
          requestId: auditMeta.requestId,
          ipAddress: auditMeta.ipAddress,
          userAgent: auditMeta.userAgent,
          metadata: {
            branchCode: branch.branchCode,
            certificationId: updatedCert.id,
            changedFields: ['deletedAt', 'deletedBy'],
          },
        },
        tx,
      );

      return updatedCert;
    });

    return {
      branchId,
      certificationId: deletedCert.id,
      deletedAt: deletedCert.deletedAt
        ? deletedCert.deletedAt.toISOString()
        : new Date().toISOString(),
    };
  }

  public async getBranchImage(
    auth: BranchAuthorizationContext,
    branchId: string,
  ): Promise<FileDeliveryResult> {
    this.assertCanManageBranches(auth);

    const branch = await branchRepository.findById(auth.organizationId, branchId);
    if (!branch) {
      throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');
    }

    if (this.storage.getProviderType() === 's3') {
      const signedUrl = await this.storage.getSignedDownloadUrl(branch.branchImageKey, {
        responseContentType: branch.branchImageMimeType,
      });
      if (signedUrl) {
        return { mode: 'redirect', url: signedUrl };
      }
    }

    try {
      const result = await this.storage.getObjectStream(branch.branchImageKey);
      return {
        mode: 'stream',
        stream: result.stream,
        contentType: branch.branchImageMimeType,
        contentLength: result.contentLength ?? branch.branchImageSize,
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        throw ApiError.notFound('Branch image file not found', 'FILE_NOT_FOUND');
      }
      throw err;
    }
  }

  public async getCertificationFile(
    auth: BranchAuthorizationContext,
    branchId: string,
    certificationId: string,
  ): Promise<FileDeliveryResult> {
    this.assertCanManageBranches(auth);

    const branch = await branchRepository.findById(auth.organizationId, branchId);
    if (!branch) {
      throw ApiError.notFound('Branch not found', 'BRANCH_NOT_FOUND');
    }

    const cert = await branchRepository.findActiveCertification(
      auth.organizationId,
      branchId,
      certificationId,
    );
    if (!cert) {
      throw ApiError.notFound('Certification not found', 'CERTIFICATION_NOT_FOUND');
    }

    const contentDisposition = formatContentDisposition(cert.originalFileName);

    if (this.storage.getProviderType() === 's3') {
      const signedUrl = await this.storage.getSignedDownloadUrl(cert.fileKey, {
        responseContentDisposition: contentDisposition,
        responseContentType: cert.mimeType,
      });
      if (signedUrl) {
        return { mode: 'redirect', url: signedUrl };
      }
    }

    try {
      const result = await this.storage.getObjectStream(cert.fileKey);
      return {
        mode: 'stream',
        stream: result.stream,
        contentType: cert.mimeType,
        contentLength: result.contentLength ?? cert.fileSize,
        contentDisposition,
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        throw ApiError.notFound('Certification file not found', 'FILE_NOT_FOUND');
      }
      throw err;
    }
  }
}

export const branchService = new BranchService();
