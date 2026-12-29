import crypto from 'node:crypto';
import type { Readable } from 'node:stream';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { env } from '../../config/env.js';
import { emailService } from '../../services/email/email.service.js';
import { storageService } from '../../services/storage/storage.service.js';
import { computeAadhaarFingerprint } from '../../utils/aadhaar.js';
import { ApiError } from '../../utils/apiError.js';
import {
  decryptIdentityDocument,
  encryptIdentityDocument,
} from '../../utils/encryption.js';
import { generateTemporaryPassword, hashPassword } from '../../utils/password.js';
import { auditService } from '../audit/audit.service.js';
import { sessionRepository } from '../sessions/session.repository.js';
import {
  toAdminCreateResponseDto,
  toAdminDetailDto,
  toAdminListItemDto,
} from './admin.mapper.js';
import { adminRepository } from './admin.repository.js';
import type {
  AdminAuthorizationContext,
  AdminCreateResponseDto,
  AdminDetailDto,
  AdminListQuery,
  AdminListResponseDto,
  CreateAdminInput,
  ProcessedAadhaarDocument,
  ProcessedProfilePhoto,
  RequestAuditMeta,
  StreamedDocumentResult,
  UpdateAdminInput,
} from './admin.types.js';
import {
  buildAdminAadhaarDocumentKey,
  buildAdminProfilePhotoKey,
  processAdminAadhaarDocument,
  processAdminProfilePhoto,
} from './admin.upload.js';

function assertSuperAdmin(auth: AdminAuthorizationContext): void {
  if (!auth.isSuperAdmin) {
    throw ApiError.forbidden('Super Admin privileges required', 'FORBIDDEN');
  }
}

function parseIsoDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: string }).code === 'P2002'
  );
}

async function readStreamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
  }
  return Buffer.concat(chunks);
}

export class AdminService {
  public async createAdmin(
    auth: AdminAuthorizationContext,
    input: CreateAdminInput,
    profilePhotoFile: Express.Multer.File | undefined,
    aadhaarDocumentFile: Express.Multer.File | undefined,
    meta: RequestAuditMeta,
  ): Promise<AdminCreateResponseDto> {
    assertSuperAdmin(auth);

    const fileErrors: Array<{ field: string; message: string }> = [];
    if (!profilePhotoFile) {
      fileErrors.push({ field: 'profilePhoto', message: 'Profile photo is required' });
    }
    if (!aadhaarDocumentFile) {
      fileErrors.push({ field: 'aadhaarDocument', message: 'Aadhaar document is required' });
    }
    if (fileErrors.length > 0) {
      throw ApiError.validation(fileErrors, 'Required files are missing');
    }

    // Compute transient Aadhaar fingerprint & last four (never persist full Aadhaar number)
    const aadhaarFingerprint = computeAadhaarFingerprint(input.aadhaarNumber);
    const aadhaarLastFour = input.aadhaarNumber.slice(-4);

    // Pre-flight uniqueness checks before expensive image processing & file uploads
    const [existingEmail, existingMobile, existingAadhaar, existingRegistry] = await Promise.all([
      adminRepository.findUserByEmailInsensitive(input.email),
      adminRepository.findUserByMobile(input.mobile),
      adminRepository.findByAadhaarFingerprint(auth.organizationId, aadhaarFingerprint),
      prisma.aadhaarIdentityRegistry.findFirst({
        where: {
          organizationId: auth.organizationId,
          aadhaarFingerprint,
        },
        select: { id: true },
      }),
    ]);

    if (existingEmail) {
      throw ApiError.conflict('An account with this email address already exists', 'EMAIL_EXISTS');
    }
    if (existingMobile) {
      throw ApiError.conflict(
        'An account with this mobile number already exists',
        'MOBILE_EXISTS',
      );
    }
    if (existingAadhaar || existingRegistry) {
      throw ApiError.conflict(
        'An identity with this Aadhaar number already exists in the organization',
        'AADHAAR_EXISTS',
      );
    }

    // Validate and process uploaded files
    const processedPhoto: ProcessedProfilePhoto = await processAdminProfilePhoto(
      profilePhotoFile!,
    );
    const processedDocument: ProcessedAadhaarDocument = await processAdminAadhaarDocument(
      aadhaarDocumentFile!,
    );

    // Encrypt Aadhaar document at rest with dedicated AES-256-GCM key before storage write
    const encryptedDocumentBuffer = encryptIdentityDocument(processedDocument.buffer);

    // Pre-generate AdminProfile ID so storage keys use the real UUID
    const adminProfileId = crypto.randomUUID();
    const profilePhotoKey = buildAdminProfilePhotoKey(adminProfileId);
    const aadhaarDocumentKey = buildAdminAadhaarDocumentKey(
      adminProfileId,
      processedDocument.extension,
    );

    // Generate cryptographically secure temporary password and hash immediately with Argon2id
    const temporaryPassword = generateTemporaryPassword(24);
    const passwordHash = await hashPassword(temporaryPassword);

    const uploadedKeys: string[] = [];
    let createdResult: Awaited<ReturnType<typeof adminRepository.createAdminGraph>>;

    try {
      await storageService.putObject({
        key: profilePhotoKey,
        body: processedPhoto.buffer,
        contentType: processedPhoto.mimeType,
        cacheControl: 'private, no-store',
      });
      uploadedKeys.push(profilePhotoKey);

      await storageService.putObject({
        key: aadhaarDocumentKey,
        body: encryptedDocumentBuffer,
        contentType: 'application/octet-stream',
        cacheControl: 'private, no-store',
      });
      uploadedKeys.push(aadhaarDocumentKey);

      const invitationExpiresAt = new Date(Date.now() + env.ADMIN_TEMP_PASSWORD_EXPIRY_MS);

      createdResult = await prisma.$transaction(async (tx) => {
        const adminCode = await adminRepository.generateNextAdminCode(auth.organizationId, tx);

        const graph = await adminRepository.createAdminGraph(
          {
            adminProfileId,
            organizationId: auth.organizationId,
            adminCode,
            fullName: input.fullName,
            email: input.email,
            mobile: input.mobile,
            secondaryMobile: input.secondaryMobile,
            address: input.address,
            aadhaarLastFour,
            aadhaarFingerprint,
            aadhaarDocumentKey,
            aadhaarDocumentMimeType: processedDocument.mimeType,
            aadhaarDocumentSize: processedDocument.size,
            profilePhotoKey,
            joiningDate: parseIsoDateOnly(input.joiningDate),
            passwordHash,
            createdBy: auth.userId,
            invitationExpiresAt,
          },
          tx,
        );

        await tx.aadhaarIdentityRegistry.create({
          data: {
            organizationId: auth.organizationId,
            userId: graph.record.userId,
            aadhaarFingerprint,
            identityType: 'ADMIN',
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'ADMIN_CREATED',
            entityType: 'AdminProfile',
            entityId: graph.record.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              adminCode: graph.record.adminCode,
              userId: graph.record.userId,
              joiningDate: input.joiningDate,
              aadhaarDocumentMimeType: processedDocument.mimeType,
            },
          },
          tx,
        );

        return graph;
      });
    } catch (err) {
      // Roll back any newly uploaded files if storage write or DB transaction fails
      await storageService.deleteManyBestEffort(uploadedKeys, 'admin-create-rollback');

      if (isUniqueConstraintError(err)) {
        throw ApiError.conflict(
          'An administrator with the provided email, mobile, or Aadhaar number already exists',
          'ADMIN_CONFLICT',
        );
      }
      throw err;
    }

    // Send welcome email AFTER database transaction has committed
    const emailResult = await emailService.sendAdminWelcomeEmail({
      fullName: createdResult.record.user.fullName,
      adminCode: createdResult.record.adminCode,
      email: createdResult.record.user.email,
      temporaryPassword,
    });

    const sentAt = new Date();
    const updatedInvitation = await adminRepository.updateInvitationDeliveryResult(
      createdResult.invitation.id,
      {
        accepted: emailResult.accepted,
        sanitizedFailureReason: emailResult.sanitizedFailureReason,
        sentAt,
      },
    );

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: emailResult.accepted ? 'ADMIN_INVITATION_SENT' : 'ADMIN_INVITATION_FAILED',
      entityType: 'AdminInvitation',
      entityId: updatedInvitation.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        adminId: createdResult.record.id,
        adminCode: createdResult.record.adminCode,
        emailDeliveryStatus: updatedInvitation.emailDeliveryStatus,
        ...(updatedInvitation.sanitizedFailureReason
          ? { failureReason: updatedInvitation.sanitizedFailureReason }
          : {}),
      },
    });

    return toAdminCreateResponseDto(createdResult.record, updatedInvitation.emailDeliveryStatus);
  }

  public async listAdmins(
    auth: AdminAuthorizationContext,
    query: AdminListQuery,
  ): Promise<AdminListResponseDto> {
    assertSuperAdmin(auth);

    const [{ records, totalRecords }, summary] = await Promise.all([
      adminRepository.findMany(auth.organizationId, query),
      adminRepository.getSummary(auth.organizationId),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalRecords / query.limit));

    return {
      items: records.map(toAdminListItemDto),
      pagination: {
        page: query.page,
        limit: query.limit,
        total: totalRecords,
        totalPages,
        hasNext: query.page < totalPages,
        hasPrev: query.page > 1,
      },
      summary,
    };
  }

  public async getAdminById(
    auth: AdminAuthorizationContext,
    adminId: string,
  ): Promise<AdminDetailDto> {
    assertSuperAdmin(auth);

    const record = await adminRepository.findById(auth.organizationId, adminId);
    if (!record) {
      throw ApiError.notFound('Admin not found', 'ADMIN_NOT_FOUND');
    }

    return toAdminDetailDto(record);
  }

  public async updateAdmin(
    auth: AdminAuthorizationContext,
    adminId: string,
    input: UpdateAdminInput,
    profilePhotoFile: Express.Multer.File | undefined,
    aadhaarDocumentFile: Express.Multer.File | undefined,
    meta: RequestAuditMeta,
  ): Promise<AdminDetailDto> {
    assertSuperAdmin(auth);

    const hasFieldUpdate =
      input.fullName !== undefined ||
      input.secondaryMobile !== undefined ||
      input.address !== undefined ||
      input.aadhaarNumber !== undefined ||
      input.joiningDate !== undefined;

    if (!hasFieldUpdate && !profilePhotoFile && !aadhaarDocumentFile) {
      throw ApiError.validation(
        [{ field: 'body', message: 'At least one updatable field or file must be provided' }],
        'No updates provided',
      );
    }

    // When changing Aadhaar number, require a corresponding replacement document
    if (input.aadhaarNumber !== undefined && !aadhaarDocumentFile) {
      throw ApiError.validation(
        [
          {
            field: 'aadhaarDocument',
            message: 'A replacement Aadhaar document is required when updating Aadhaar number',
          },
        ],
        'Replacement Aadhaar document required',
      );
    }

    const existing = await adminRepository.findRawById(auth.organizationId, adminId);
    if (!existing) {
      throw ApiError.notFound('Admin not found', 'ADMIN_NOT_FOUND');
    }

    if (input.secondaryMobile !== undefined && input.secondaryMobile === existing.user.mobile) {
      throw ApiError.validation([
        {
          field: 'secondaryMobile',
          message: 'Secondary mobile number must be different from primary mobile number',
        },
      ]);
    }

    let newAadhaarFingerprint: string | undefined;
    let newAadhaarLastFour: string | undefined;
    if (input.aadhaarNumber !== undefined) {
      newAadhaarFingerprint = computeAadhaarFingerprint(input.aadhaarNumber);
      newAadhaarLastFour = input.aadhaarNumber.slice(-4);
      const duplicate = await adminRepository.findByAadhaarFingerprint(
        auth.organizationId,
        newAadhaarFingerprint,
        adminId,
      );
      const registryDuplicate = await prisma.aadhaarIdentityRegistry.findFirst({
        where: {
          organizationId: auth.organizationId,
          aadhaarFingerprint: newAadhaarFingerprint,
          userId: { not: existing.userId },
        },
        select: { id: true },
      });
      if (duplicate || registryDuplicate) {
        throw ApiError.conflict(
          'An identity with this Aadhaar number already exists in the organization',
          'AADHAAR_EXISTS',
        );
      }
    }

    const newlyUploadedKeys: string[] = [];
    const oldKeysToDeleteAfterCommit: string[] = [];
    let processedPhoto: ProcessedProfilePhoto | undefined;
    let processedDoc: ProcessedAadhaarDocument | undefined;
    let newPhotoKey: string | undefined;
    let newDocKey: string | undefined;

    try {
      if (profilePhotoFile) {
        processedPhoto = await processAdminProfilePhoto(profilePhotoFile);
        newPhotoKey = buildAdminProfilePhotoKey(adminId);
        await storageService.putObject({
          key: newPhotoKey,
          body: processedPhoto.buffer,
          contentType: processedPhoto.mimeType,
          cacheControl: 'private, no-store',
        });
        newlyUploadedKeys.push(newPhotoKey);
        oldKeysToDeleteAfterCommit.push(existing.profilePhotoKey);
      }

      if (aadhaarDocumentFile) {
        processedDoc = await processAdminAadhaarDocument(aadhaarDocumentFile);
        const encryptedBuffer = encryptIdentityDocument(processedDoc.buffer);
        newDocKey = buildAdminAadhaarDocumentKey(adminId, processedDoc.extension);
        await storageService.putObject({
          key: newDocKey,
          body: encryptedBuffer,
          contentType: 'application/octet-stream',
          cacheControl: 'private, no-store',
        });
        newlyUploadedKeys.push(newDocKey);
        oldKeysToDeleteAfterCommit.push(existing.aadhaarDocumentKey);
      }

      const updatedRecord = await prisma.$transaction(async (tx) => {
        const locked = await adminRepository.lockAdminForUpdate(auth.organizationId, adminId, tx);
        if (!locked) {
          throw ApiError.notFound('Admin not found', 'ADMIN_NOT_FOUND');
        }

        if (input.fullName !== undefined) {
          await tx.user.update({
            where: { id: locked.userId },
            data: { fullName: input.fullName },
          });
        }

        const profileUpdate: Prisma.AdminProfileUncheckedUpdateInput = {
          updatedBy: auth.userId,
          ...(input.secondaryMobile !== undefined
            ? { secondaryMobile: input.secondaryMobile }
            : {}),
          ...(input.address !== undefined ? { address: input.address } : {}),
          ...(input.joiningDate !== undefined
            ? { joiningDate: parseIsoDateOnly(input.joiningDate) }
            : {}),
          ...(newAadhaarFingerprint !== undefined
            ? { aadhaarFingerprint: newAadhaarFingerprint }
            : {}),
          ...(newAadhaarLastFour !== undefined ? { aadhaarLastFour: newAadhaarLastFour } : {}),
          ...(newPhotoKey !== undefined ? { profilePhotoKey: newPhotoKey } : {}),
          ...(newDocKey !== undefined && processedDoc
            ? {
                aadhaarDocumentKey: newDocKey,
                aadhaarDocumentMimeType: processedDoc.mimeType,
                aadhaarDocumentSize: processedDoc.size,
              }
            : {}),
        };

        await tx.adminProfile.update({
          where: { id: adminId },
          data: profileUpdate,
        });

        if (newAadhaarFingerprint !== undefined) {
          await tx.aadhaarIdentityRegistry.upsert({
            where: { userId: locked.userId },
            create: {
              organizationId: auth.organizationId,
              userId: locked.userId,
              aadhaarFingerprint: newAadhaarFingerprint,
              identityType: 'ADMIN',
            },
            update: {
              aadhaarFingerprint: newAadhaarFingerprint,
            },
          });
        }

        const updatedFields = [
          ...(input.fullName !== undefined ? ['fullName'] : []),
          ...(input.secondaryMobile !== undefined ? ['secondaryMobile'] : []),
          ...(input.address !== undefined ? ['address'] : []),
          ...(input.joiningDate !== undefined ? ['joiningDate'] : []),
          ...(input.aadhaarNumber !== undefined ? ['aadhaar'] : []),
          ...(newPhotoKey !== undefined ? ['profilePhoto'] : []),
          ...(newDocKey !== undefined ? ['aadhaarDocument'] : []),
        ];

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'ADMIN_UPDATED',
            entityType: 'AdminProfile',
            entityId: adminId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              adminCode: existing.adminCode,
              updatedFields,
            },
          },
          tx,
        );

        if (newPhotoKey !== undefined || newDocKey !== undefined) {
          await auditService.record(
            {
              organizationId: auth.organizationId,
              actorId: auth.userId,
              action: 'ADMIN_DOCUMENT_UPDATED',
              entityType: 'AdminProfile',
              entityId: adminId,
              requestId: meta.requestId,
              ipAddress: meta.ipAddress,
              userAgent: meta.userAgent,
              metadata: {
                adminCode: existing.adminCode,
                documentsUpdated: [
                  ...(newPhotoKey !== undefined ? ['profilePhoto'] : []),
                  ...(newDocKey !== undefined ? ['aadhaarDocument'] : []),
                ],
              },
            },
            tx,
          );
        }

        const refreshed = await adminRepository.findById(auth.organizationId, adminId, tx);
        if (!refreshed) {
          throw ApiError.notFound('Admin not found', 'ADMIN_NOT_FOUND');
        }
        return refreshed;
      });

      // Only remove replaced files after DB transaction commits successfully
      await storageService.deleteManyBestEffort(
        oldKeysToDeleteAfterCommit,
        'admin-update-old-cleanup',
      );

      return toAdminDetailDto(updatedRecord);
    } catch (err) {
      // Preserve existing files when replacement fails; remove only newly uploaded objects
      await storageService.deleteManyBestEffort(
        newlyUploadedKeys,
        'admin-update-rollback',
      );
      if (isUniqueConstraintError(err)) {
        throw ApiError.conflict(
          'An administrator with the provided Aadhaar number already exists in the organization',
          'AADHAAR_EXISTS',
        );
      }
      throw err;
    }
  }

  public async updateAdminStatus(
    auth: AdminAuthorizationContext,
    adminId: string,
    isActive: boolean,
    meta: RequestAuditMeta,
  ): Promise<AdminDetailDto> {
    assertSuperAdmin(auth);

    const now = new Date();

    const updatedRecord = await prisma.$transaction(async (tx) => {
      const locked = await adminRepository.lockAdminForUpdate(auth.organizationId, adminId, tx);
      if (!locked) {
        throw ApiError.notFound('Admin not found', 'ADMIN_NOT_FOUND');
      }

      const existing = await adminRepository.findById(auth.organizationId, adminId, tx);
      if (!existing) {
        throw ApiError.notFound('Admin not found', 'ADMIN_NOT_FOUND');
      }

      // Defensive guard: never allow deactivation of Super Admin accounts
      if (existing.user.isSuperAdmin) {
        throw ApiError.forbidden('Super Admin account status cannot be modified', 'FORBIDDEN');
      }

      await tx.user.update({
        where: { id: locked.userId },
        data: { isActive },
      });

      await tx.adminProfile.update({
        where: { id: adminId },
        data: { updatedBy: auth.userId },
      });

      let revokedSessions = 0;
      if (!isActive) {
        revokedSessions = await sessionRepository.revokeAllUserSessionsAndTokens(
          locked.userId,
          'ADMIN_DEACTIVATED',
          now,
          tx,
        );
        await adminRepository.revokeActiveInvitationsAndChallenges(locked.userId, now, tx);
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: isActive ? 'ADMIN_ACTIVATED' : 'ADMIN_DEACTIVATED',
          entityType: 'AdminProfile',
          entityId: adminId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            adminCode: existing.adminCode,
            userId: locked.userId,
            ...(!isActive ? { revokedSessions } : {}),
          },
        },
        tx,
      );

      const refreshed = await adminRepository.findById(auth.organizationId, adminId, tx);
      if (!refreshed) {
        throw ApiError.notFound('Admin not found', 'ADMIN_NOT_FOUND');
      }
      return refreshed;
    });

    return toAdminDetailDto(updatedRecord);
  }

  public async resendInvitation(
    auth: AdminAuthorizationContext,
    adminId: string,
    meta: RequestAuditMeta,
  ): Promise<{
    id: string;
    adminCode: string;
    email: string;
    emailDeliveryStatus: string;
    expiresAt: string;
  }> {
    assertSuperAdmin(auth);

    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const expiresAt = new Date(now.getTime() + env.ADMIN_TEMP_PASSWORD_EXPIRY_MS);

    const temporaryPassword = generateTemporaryPassword(24);
    const passwordHash = await hashPassword(temporaryPassword);

    const prepared = await prisma.$transaction(async (tx) => {
      const locked = await adminRepository.lockAdminForUpdate(auth.organizationId, adminId, tx);
      if (!locked) {
        throw ApiError.notFound('Admin not found', 'ADMIN_NOT_FOUND');
      }

      const existing = await adminRepository.findById(auth.organizationId, adminId, tx);
      if (!existing) {
        throw ApiError.notFound('Admin not found', 'ADMIN_NOT_FOUND');
      }

      if (!existing.user.isActive) {
        throw ApiError.conflict(
          'Cannot resend invitation for a deactivated Admin account. Reactivate the account first.',
          'ADMIN_INACTIVE',
        );
      }

      if (existing.onboardingCompletedAt !== null || !existing.user.mustChangePassword) {
        throw ApiError.conflict(
          'Invitation resend is only allowed for Admin accounts with incomplete onboarding',
          'ONBOARDING_ALREADY_COMPLETED',
        );
      }

      // Enforce per-Admin resend cooldown & hourly limit under row lock
      const rateInfo = await adminRepository.getInvitationRateLimitInfo(
        locked.userId,
        oneHourAgo,
        tx,
      );

      if (rateInfo.countInLastHour >= env.ADMIN_INVITATION_MAX_PER_HOUR) {
        throw ApiError.tooManyRequests(
          `Maximum of ${env.ADMIN_INVITATION_MAX_PER_HOUR} invitations per hour reached for this Admin`,
          'INVITATION_HOURLY_LIMIT_EXCEEDED',
        );
      }

      if (rateInfo.latestCreatedAt) {
        const elapsedMs = now.getTime() - rateInfo.latestCreatedAt.getTime();
        if (elapsedMs < env.ADMIN_INVITATION_COOLDOWN_MS) {
          throw ApiError.tooManyRequests(
            `Please wait ${env.ADMIN_INVITATION_COOLDOWN_SECONDS} seconds before resending an invitation`,
            'INVITATION_COOLDOWN_ACTIVE',
          );
        }
      }

      // Revoke all previous invitations and first-login challenges
      await adminRepository.revokeActiveInvitationsAndChallenges(locked.userId, now, tx);

      // Replace temporary password hash and clear lockout counters
      await tx.user.update({
        where: { id: locked.userId },
        data: {
          passwordHash,
          mustChangePassword: true,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });

      const newInvitation = await adminRepository.createInvitation(
        {
          userId: locked.userId,
          organizationId: auth.organizationId,
          expiresAt,
          createdBy: auth.userId,
        },
        tx,
      );

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ADMIN_INVITATION_RESENT',
          entityType: 'AdminInvitation',
          entityId: newInvitation.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            adminId: existing.id,
            adminCode: existing.adminCode,
          },
        },
        tx,
      );

      return {
        adminId: existing.id,
        adminCode: existing.adminCode,
        fullName: existing.user.fullName,
        email: existing.user.email,
        invitationId: newInvitation.id,
      };
    });

    const emailResult = await emailService.sendAdminWelcomeEmail({
      fullName: prepared.fullName,
      adminCode: prepared.adminCode,
      email: prepared.email,
      temporaryPassword,
    });

    const sentAt = new Date();
    const updatedInvitation = await adminRepository.updateInvitationDeliveryResult(
      prepared.invitationId,
      {
        accepted: emailResult.accepted,
        sanitizedFailureReason: emailResult.sanitizedFailureReason,
        sentAt,
      },
    );

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: emailResult.accepted ? 'ADMIN_INVITATION_SENT' : 'ADMIN_INVITATION_FAILED',
      entityType: 'AdminInvitation',
      entityId: updatedInvitation.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        adminId: prepared.adminId,
        adminCode: prepared.adminCode,
        emailDeliveryStatus: updatedInvitation.emailDeliveryStatus,
        ...(updatedInvitation.sanitizedFailureReason
          ? { failureReason: updatedInvitation.sanitizedFailureReason }
          : {}),
      },
    });

    return {
      id: prepared.adminId,
      adminCode: prepared.adminCode,
      email: prepared.email,
      emailDeliveryStatus: updatedInvitation.emailDeliveryStatus,
      expiresAt: updatedInvitation.expiresAt.toISOString(),
    };
  }

  public async getAdminPhoto(
    auth: AdminAuthorizationContext,
    adminId: string,
    meta: RequestAuditMeta,
  ): Promise<StreamedDocumentResult> {
    assertSuperAdmin(auth);

    const record = await adminRepository.findRawById(auth.organizationId, adminId);
    if (!record) {
      throw ApiError.notFound('Admin not found', 'ADMIN_NOT_FOUND');
    }

    const result = await storageService.getObjectStream(record.profilePhotoKey);
    const buffer = await readStreamToBuffer(result.stream);

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ADMIN_DOCUMENT_VIEWED',
      entityType: 'AdminProfile',
      entityId: record.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        adminCode: record.adminCode,
        documentType: 'profilePhoto',
      },
    });

    return {
      buffer,
      contentType: 'image/webp',
      contentLength: buffer.byteLength,
    };
  }

  public async getAdminAadhaarDocument(
    auth: AdminAuthorizationContext,
    adminId: string,
    meta: RequestAuditMeta,
  ): Promise<StreamedDocumentResult> {
    assertSuperAdmin(auth);

    const record = await adminRepository.findRawById(auth.organizationId, adminId);
    if (!record) {
      throw ApiError.notFound('Admin not found', 'ADMIN_NOT_FOUND');
    }

    const result = await storageService.getObjectStream(record.aadhaarDocumentKey);
    const encryptedBuffer = await readStreamToBuffer(result.stream);
    const decryptedBuffer = decryptIdentityDocument(encryptedBuffer);

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'ADMIN_DOCUMENT_VIEWED',
      entityType: 'AdminProfile',
      entityId: record.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        adminCode: record.adminCode,
        documentType: 'aadhaarDocument',
      },
    });

    return {
      buffer: decryptedBuffer,
      contentType: record.aadhaarDocumentMimeType,
      contentLength: decryptedBuffer.byteLength,
    };
  }
}

export const adminService = new AdminService();
