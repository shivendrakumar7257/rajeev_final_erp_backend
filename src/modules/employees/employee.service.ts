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
import { authorizationService } from '../access/authorization.service.js';
import { adminRepository } from '../admins/admin.repository.js';
import type {
  AdminAuthorizationContext,
  RequestAuditMeta,
  StreamedDocumentResult,
} from '../admins/admin.types.js';
import { auditService } from '../audit/audit.service.js';
import { employeeDepartmentAssignmentService } from '../hrms/employee-assignments/assignment.service.js';
import { idCardService } from '../hrms/id-cards/id-card.service.js';
import { onboardingService } from '../hrms/onboarding/onboarding.service.js';
import { sessionRepository } from '../sessions/session.repository.js';
import {
  filterVisibleAssignments,
  toEmployeeAssignmentDto,
  toEmployeeCreateResponseDto,
  toEmployeeDetailDto,
  toEmployeeDirectoryItemDto,
} from './employee.mapper.js';
import { EMPLOYEE_FULL_INCLUDE, employeeRepository } from './employee.repository.js';
import type {
  CreateEmployeeInput,
  EmployeeAssignmentDto,
  EmployeeAssignmentInput,
  EmployeeCreateResponseDto,
  EmployeeDetailDto,
  EmployeeListQuery,
  EmployeeListResponseDto,
  ProcessedEmployeeDocument,
  ProcessedEmployeePhoto,
  UpdateEmployeeAssignmentInput,
  UpdateEmployeeInput,
  ViewerRole,
} from './employee.types.js';
import {
  buildEmployeeIdentityDocumentKey,
  buildEmployeeProfilePhotoKey,
  processEmployeeAadhaarDocuments,
  processEmployeeProfilePhoto,
} from './employee.upload.js';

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

function scopeKey(branchId: string, moduleId: string): string {
  return `${branchId}:${moduleId}`;
}

export class EmployeeService {
  /**
   * Resolve visible branch+module scopes for directory/listing operations.
   * null => full organization visibility (Super Admin).
   */
  private async resolveViewerDirectoryScopes(
    auth: AdminAuthorizationContext,
  ): Promise<{ viewerRole: 'SUPER_ADMIN' | 'ADMIN' | 'HEAD' | 'NONE'; scopes: Array<{ branchId: string; moduleId: string }> | null }> {
    if (auth.isSuperAdmin) {
      return { viewerRole: 'SUPER_ADMIN', scopes: null };
    }

    const [adminReadScopes, headScopes] = await Promise.all([
      authorizationService.getAdminReadScopes(auth.userId),
      authorizationService.getEmployeeHeadScopes(auth.userId),
    ]);

    if (adminReadScopes.length > 0) {
      // Combine deduplicated scopes if user happens to be both Admin and Head
      const merged = new Map<string, { branchId: string; moduleId: string }>();
      for (const s of [...adminReadScopes, ...headScopes]) {
        merged.set(scopeKey(s.branchId, s.moduleId), s);
      }
      return { viewerRole: 'ADMIN', scopes: Array.from(merged.values()) };
    }

    if (headScopes.length > 0) {
      return { viewerRole: 'HEAD', scopes: headScopes };
    }

    return { viewerRole: 'NONE', scopes: [] };
  }

  /**
   * Validate every requested assignment's branch/module existence, active status,
   * org ownership, and caller WRITE authorization (always rechecked inside the DB transaction!).
   */
  private async validateAssignmentsInTx(
    auth: AdminAuthorizationContext,
    assignments: EmployeeAssignmentInput[],
    tx: Prisma.TransactionClient,
  ): Promise<{
    branchNames: Map<string, string>;
    moduleNames: Map<string, string>;
  }> {
    const branchIds = Array.from(new Set(assignments.map((a) => a.branchId)));
    const moduleIds = Array.from(new Set(assignments.map((a) => a.moduleId)));

    const branches = await tx.branch.findMany({
      where: { id: { in: branchIds }, organizationId: auth.organizationId },
      select: { id: true, branchCode: true, branchName: true, isActive: true, deletedAt: true },
    });
    const modules = await tx.erpModule.findMany({
      where: { id: { in: moduleIds }, organizationId: auth.organizationId },
      select: { id: true, moduleName: true },
    });

    const branchMap = new Map(branches.map((b) => [b.id, b]));
    const moduleMap = new Map(modules.map((m) => [m.id, m]));

    const errors: Array<{ field: string; message: string }> = [];
    for (let i = 0; i < assignments.length; i += 1) {
      const item = assignments[i]!;
      const branch = branchMap.get(item.branchId);
      if (!branch) {
        errors.push({ field: `assignments.${i}.branchId`, message: 'Branch not found in organization' });
      } else if (branch.deletedAt !== null) {
        errors.push({ field: `assignments.${i}.branchId`, message: `Branch is deleted: ${branch.branchCode}` });
      } else if (!branch.isActive) {
        errors.push({ field: `assignments.${i}.branchId`, message: `Branch is inactive: ${branch.branchCode}` });
      }

      if (!moduleMap.has(item.moduleId)) {
        errors.push({ field: `assignments.${i}.moduleId`, message: 'Module not found in organization' });
      }

      if (item.canWrite && !item.canRead) {
        errors.push({ field: `assignments.${i}.canRead`, message: 'canWrite requires canRead to be true' });
      }
    }

    if (errors.length > 0) {
      throw ApiError.validation(errors, 'Invalid branch or module assignments');
    }

    // Strict authorization check for non-Super-Admin creators (rechecked at transaction time)
    if (!auth.isSuperAdmin) {
      for (const item of assignments) {
        const hasWrite = await authorizationService.hasAdminWriteScope(
          auth.userId,
          item.branchId,
          item.moduleId,
          tx,
        );
        if (!hasWrite) {
          throw ApiError.forbidden(
            'You must have Admin Write permission for every requested branch and module assignment',
            'FORBIDDEN',
          );
        }
      }
    }

    return {
      branchNames: new Map(branches.map((b) => [b.id, b.branchName])),
      moduleNames: new Map(modules.map((m) => [m.id, m.moduleName])),
    };
  }

  public async createEmployee(
    auth: AdminAuthorizationContext,
    input: CreateEmployeeInput,
    profilePhotoFile: Express.Multer.File | undefined,
    aadhaarDocumentFiles: Express.Multer.File[],
    meta: RequestAuditMeta,
  ): Promise<EmployeeCreateResponseDto> {
    // Preliminary creator check before expensive file/image processing
    if (!auth.isSuperAdmin) {
      const writeScopes = await authorizationService.getAdminWriteScopes(auth.userId);
      if (!writeScopes || (!writeScopes.isSuperAdmin && (!writeScopes.isAdmin || writeScopes.scopes.length === 0))) {
        throw ApiError.forbidden(
          'You do not have permission to create employees',
          'FORBIDDEN',
        );
      }
      const allowedSet = new Set(
        (writeScopes.scopes ?? []).map((s) => scopeKey(s.branchId, s.moduleId)),
      );
      for (const item of input.assignments) {
        if (!allowedSet.has(scopeKey(item.branchId, item.moduleId))) {
          throw ApiError.forbidden(
            'You must have Admin Write permission for every requested branch and module assignment',
            'FORBIDDEN',
          );
        }
      }
    }

    const fileErrors: Array<{ field: string; message: string }> = [];
    if (!profilePhotoFile) {
      fileErrors.push({ field: 'profilePhoto', message: 'Profile photo is required' });
    }
    if (!aadhaarDocumentFiles || aadhaarDocumentFiles.length < 1) {
      fileErrors.push({ field: 'aadhaarDocuments', message: 'At least one Aadhaar document is required' });
    }
    if (fileErrors.length > 0) {
      throw ApiError.validation(fileErrors, 'Required files are missing');
    }

    // Validate Aadhaar fingerprint & identity uniqueness across Users, Admins, and Employees
    const aadhaarFingerprint = computeAadhaarFingerprint(input.aadhaarNumber);
    const aadhaarLastFour = input.aadhaarNumber.slice(-4);

    const existingEmail = await adminRepository.findUserByEmailInsensitive(input.email);
    const existingMobile = await adminRepository.findUserByMobile(input.mobile);
    const existingAadhaar = await employeeRepository.findAadhaarRegistryConflict(
      auth.organizationId,
      aadhaarFingerprint,
    );

    if (existingEmail) {
      throw ApiError.conflict(
        'An account with this email address already exists. Contact Super Admin for identity review.',
        'EMAIL_EXISTS',
      );
    }
    if (existingMobile) {
      throw ApiError.conflict(
        'An account with this mobile number already exists. Contact Super Admin for identity review.',
        'MOBILE_EXISTS',
      );
    }
    if (existingAadhaar) {
      throw ApiError.conflict(
        'An identity with this Aadhaar number already exists in the organization',
        'AADHAAR_EXISTS',
      );
    }

    // Validate reporting manager if provided
    if (input.reportingManagerId) {
      const manager = await prisma.employeeProfile.findFirst({
        where: { id: input.reportingManagerId, organizationId: auth.organizationId },
        select: { id: true },
      });
      if (!manager) {
        throw ApiError.validation([
          { field: 'reportingManagerId', message: 'Reporting manager not found in organization' },
        ]);
      }
      if (!auth.isSuperAdmin) {
        const canViewManager = await authorizationService.canManageEmployee(
          auth.userId,
          input.reportingManagerId,
          'view',
        );
        if (!canViewManager) {
          throw ApiError.forbidden(
            'Selected reporting manager is outside your authorized scope',
            'FORBIDDEN',
          );
        }
      }
    }

    // Validate and process uploaded files
    const processedPhoto: ProcessedEmployeePhoto = await processEmployeeProfilePhoto(
      profilePhotoFile!,
    );
    const processedDocs: ProcessedEmployeeDocument[] = await processEmployeeAadhaarDocuments(
      aadhaarDocumentFiles,
    );

    const employeeProfileId = crypto.randomUUID();
    const profilePhotoKey = buildEmployeeProfilePhotoKey(employeeProfileId);
    const encryptedDocs = processedDocs.map((doc) => ({
      key: buildEmployeeIdentityDocumentKey(employeeProfileId, doc.extension),
      mimeType: doc.mimeType,
      size: doc.size,
      encryptedBuffer: encryptIdentityDocument(doc.buffer),
    }));

    const temporaryPassword = generateTemporaryPassword(24);
    const passwordHash = await hashPassword(temporaryPassword);

    const uploadedKeys: string[] = [];
    let txSummary: {
      employeeProfileId: string;
      invitationId: string;
      branchNames: string[];
      moduleNames: string[];
    };

    try {
      await storageService.putObject({
        key: profilePhotoKey,
        body: processedPhoto.buffer,
        contentType: processedPhoto.mimeType,
        cacheControl: 'private, no-store',
      });
      uploadedKeys.push(profilePhotoKey);

      for (const doc of encryptedDocs) {
        await storageService.putObject({
          key: doc.key,
          body: doc.encryptedBuffer,
          contentType: 'application/octet-stream',
          cacheControl: 'private, no-store',
        });
        uploadedKeys.push(doc.key);
      }

      const invitationExpiresAt = new Date(Date.now() + env.ADMIN_TEMP_PASSWORD_EXPIRY_MS);

      txSummary = await prisma.$transaction(async (tx) => {
        // Re-check all branch/module permissions at transaction time (prevents TOCTOU revocation races)
        if (!auth.isSuperAdmin) {
          // Lock the creator's admin profile row so concurrent permission revocation serializes cleanly
          await tx.$queryRaw`
            SELECT "id" FROM "admin_profiles" WHERE "user_id" = ${auth.userId}::uuid FOR SHARE
          `;
        }
        const { branchNames, moduleNames } = await this.validateAssignmentsInTx(
          auth,
          input.assignments,
          tx,
        );

        const employeeCode = await employeeRepository.generateNextEmployeeCode(
          auth.organizationId,
          tx,
        );

        const user = await tx.user.create({
          data: {
            organizationId: auth.organizationId,
            fullName: input.fullName,
            email: input.email,
            mobile: input.mobile,
            passwordHash,
            isSuperAdmin: false,
            isActive: true,
            mustChangePassword: true,
          },
        });

        await tx.aadhaarIdentityRegistry.create({
          data: {
            organizationId: auth.organizationId,
            userId: user.id,
            aadhaarFingerprint,
            identityType: 'EMPLOYEE',
          },
        });

        await tx.employeeProfile.create({
          data: {
            id: employeeProfileId,
            userId: user.id,
            organizationId: auth.organizationId,
            employeeCode,
            gender: input.gender,
            dateOfBirth: parseIsoDateOnly(input.dateOfBirth),
            address: input.address,
            currentAddress: input.address,
            permanentAddress: input.address,
            sameAsCurrentAddress: true,
            secondaryMobile: input.secondaryMobile ?? null,
            emergencyContactName: input.emergencyContactName ?? null,
            emergencyContactMobile: input.emergencyContactMobile ?? null,
            bloodGroup: input.bloodGroup ?? null,
            designation: input.designation,
            joiningDate: parseIsoDateOnly(input.joiningDate),
            employmentType: input.employmentType ?? null,
            reportingManagerId: input.reportingManagerId ?? null,
            aadhaarLastFour,
            aadhaarFingerprint,
            profilePhotoKey,
            createdBy: auth.userId,
          },
        });

        // Mirror initial emergency contact into Phase 8 EmployeeEmergencyContact table (no duplicates)
        if (input.emergencyContactName && input.emergencyContactMobile) {
          await tx.employeeEmergencyContact.create({
            data: {
              organizationId: auth.organizationId,
              employeeProfileId,
              fullName: input.emergencyContactName.trim(),
              relationship: 'Emergency Contact',
              mobile: input.emergencyContactMobile.trim(),
              isPrimary: true,
            },
          });
        }

        await tx.employeeIdentityDocument.createMany({
          data: encryptedDocs.map((doc) => ({
            employeeProfileId,
            encryptedFileKey: doc.key,
            mimeType: doc.mimeType,
            fileSize: doc.size,
            uploadedBy: auth.userId,
          })),
        });

        await tx.employeeModuleAssignment.createMany({
          data: input.assignments.map((a) => ({
            organizationId: auth.organizationId,
            employeeProfileId,
            branchId: a.branchId,
            moduleId: a.moduleId,
            assignmentRole: a.assignmentRole,
            canRead: a.canRead,
            canWrite: a.canWrite,
            assignedBy: auth.userId,
          })),
        });

        // Optional backward-compatible Phase 7 normalized department/designation assignments
        if (input.departmentAssignments && input.departmentAssignments.length > 0) {
          for (const deptAssign of input.departmentAssignments) {
            await employeeDepartmentAssignmentService.validateAndCreateInTx(tx, {
              organizationId: auth.organizationId,
              actorUserId: auth.userId,
              employeeProfileId,
              employeeCode,
              input: {
                branchId: deptAssign.branchId,
                departmentId: deptAssign.departmentId,
                designationId: deptAssign.designationId,
                isPrimary: deptAssign.isPrimary ?? false,
                effectiveFrom: deptAssign.effectiveFrom ?? input.joiningDate,
                effectiveTo: deptAssign.effectiveTo ?? null,
              },
              meta,
              requireExistingBranchLink: true,
            });
          }
        }

        const invitation = await adminRepository.createInvitation(
          {
            userId: user.id,
            organizationId: auth.organizationId,
            expiresAt: invitationExpiresAt,
            createdBy: auth.userId,
          },
          tx,
        );

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'EMPLOYEE_CREATED',
            entityType: 'EmployeeProfile',
            entityId: employeeProfileId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              employeeCode,
              targetUserId: user.id,
              designation: input.designation,
              joiningDate: input.joiningDate,
              assignmentCount: input.assignments.length,
              documentCount: encryptedDocs.length,
            },
          },
          tx,
        );

        for (const a of input.assignments) {
          if (a.assignmentRole === 'HEAD') {
            await auditService.record(
              {
                organizationId: auth.organizationId,
                actorId: auth.userId,
                action: 'EMPLOYEE_HEAD_ASSIGNED',
                entityType: 'EmployeeProfile',
                entityId: employeeProfileId,
                requestId: meta.requestId,
                ipAddress: meta.ipAddress,
                userAgent: meta.userAgent,
                metadata: {
                  employeeCode,
                  branchId: a.branchId,
                  moduleId: a.moduleId,
                },
              },
              tx,
            );
          }
        }

        return {
          employeeProfileId,
          invitationId: invitation.id,
          branchNames: Array.from(new Set(input.assignments.map((a) => branchNames.get(a.branchId) ?? ''))).filter(Boolean),
          moduleNames: Array.from(new Set(input.assignments.map((a) => moduleNames.get(a.moduleId) ?? ''))).filter(Boolean),
        };
      });
    } catch (err) {
      await storageService.deleteManyBestEffort(uploadedKeys, 'employee-create-rollback');
      if (isUniqueConstraintError(err)) {
        throw ApiError.conflict(
          'An account or identity with the provided email, mobile, or Aadhaar already exists',
          'EMPLOYEE_CONFLICT',
        );
      }
      throw err;
    }

    // Fetch full nested record AFTER transaction commits (prevents overlapping pg.Client queries inside tx)
    const createdRecord = await prisma.employeeProfile.findUniqueOrThrow({
      where: { id: txSummary.employeeProfileId },
      include: EMPLOYEE_FULL_INCLUDE,
    });

    // Send welcome email AFTER commit; preserve record & revoke undelivered credential on failure
    const emailResult = await emailService.sendEmployeeWelcomeEmail({
      fullName: createdRecord.user.fullName,
      employeeCode: createdRecord.employeeCode,
      designation: createdRecord.designation,
      joiningDate: input.joiningDate,
      branches: txSummary.branchNames,
      modules: txSummary.moduleNames,
      email: createdRecord.user.email,
      temporaryPassword,
    });

    const updatedInvitation = await adminRepository.updateInvitationDeliveryResult(
      txSummary.invitationId,
      {
        accepted: emailResult.accepted,
        sanitizedFailureReason: emailResult.sanitizedFailureReason,
        sentAt: new Date(),
      },
    );

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: emailResult.accepted ? 'EMPLOYEE_INVITATION_SENT' : 'EMPLOYEE_INVITATION_FAILED',
      entityType: 'AdminInvitation',
      entityId: updatedInvitation.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        employeeId: createdRecord.id,
        employeeCode: createdRecord.employeeCode,
        emailDeliveryStatus: updatedInvitation.emailDeliveryStatus,
        ...(updatedInvitation.sanitizedFailureReason
          ? { failureReason: updatedInvitation.sanitizedFailureReason }
          : {}),
      },
    });

    // Phase 8 non-blocking post-commit hooks (never fail employee creation!)
    const hrOnboarding = await onboardingService
      .tryAutoStartOnboarding(auth, createdRecord.id, meta)
      .catch(() => ({ started: false, status: 'NOT_STARTED' as const }));
    const idCardGeneration = await idCardService
      .tryAutoGenerateIdCard(auth, createdRecord.id, meta)
      .catch(() => ({ status: 'PENDING' as const, missing: ['autoGenerationError'] }));

    const responseDto = toEmployeeCreateResponseDto(
      createdRecord,
      updatedInvitation.emailDeliveryStatus,
    );
    return {
      ...responseDto,
      hrOnboarding,
      idCardGeneration,
    };
  }

  public async listEmployees(
    auth: AdminAuthorizationContext,
    query: EmployeeListQuery,
  ): Promise<EmployeeListResponseDto> {
    const { viewerRole, scopes } = await this.resolveViewerDirectoryScopes(auth);
    if (viewerRole === 'NONE') {
      throw ApiError.forbidden('You do not have permission to view the employee directory', 'FORBIDDEN');
    }

    const { records, totalRecords } = await employeeRepository.findManyScoped(
      auth.organizationId,
      query,
      scopes,
    );

    const totalPages = Math.max(1, Math.ceil(totalRecords / query.limit));

    return {
      employees: records.map((rec) => toEmployeeDirectoryItemDto(rec, scopes)),
      pagination: {
        page: query.page,
        limit: query.limit,
        totalRecords,
        totalPages,
      },
    };
  }

  public async listBranchModuleEmployees(
    auth: AdminAuthorizationContext,
    branchId: string,
    moduleId: string,
    query: EmployeeListQuery,
  ): Promise<EmployeeListResponseDto> {
    if (!auth.isSuperAdmin) {
      const canRead = await authorizationService.canReadModule(auth.userId, branchId, moduleId);
      if (!canRead) {
        throw ApiError.forbidden(
          'You do not have access to view employees in this branch and module',
          'FORBIDDEN',
        );
      }
      // Also ensure non-SA is either Admin with READ or Employee HEAD (normal EMPLOYEE cannot list team!)
      const [adminReadScopes, headScopes] = await Promise.all([
        authorizationService.getAdminReadScopes(auth.userId),
        authorizationService.getEmployeeHeadScopes(auth.userId),
      ]);
      const allowed = [...adminReadScopes, ...headScopes].some(
        (s) => s.branchId === branchId && s.moduleId === moduleId,
      );
      if (!allowed) {
        throw ApiError.forbidden(
          'Only Super Admin, authorized Admin, or Module Head can list module employees',
          'FORBIDDEN',
        );
      }
    }

    const scopedPair = [{ branchId, moduleId }];
    const { records, totalRecords } = await employeeRepository.findManyScoped(
      auth.organizationId,
      { ...query, branchId, moduleId },
      scopedPair,
    );

    const totalPages = Math.max(1, Math.ceil(totalRecords / query.limit));

    return {
      employees: records.map((rec) => toEmployeeDirectoryItemDto(rec, scopedPair)),
      pagination: {
        page: query.page,
        limit: query.limit,
        totalRecords,
        totalPages,
      },
    };
  }

  public async getEmployeeById(
    auth: AdminAuthorizationContext,
    employeeId: string,
  ): Promise<EmployeeDetailDto> {
    const record = await employeeRepository.findById(auth.organizationId, employeeId);
    if (!record) {
      throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    }

    if (auth.isSuperAdmin) {
      return toEmployeeDetailDto(record, 'SUPER_ADMIN', null);
    }

    if (record.userId === auth.userId) {
      return toEmployeeDetailDto(record, 'SELF', null);
    }

    const { viewerRole, scopes } = await this.resolveViewerDirectoryScopes(auth);
    if (viewerRole === 'NONE' || !scopes) {
      throw ApiError.forbidden('You do not have permission to view this employee', 'FORBIDDEN');
    }

    const allowedKeys = new Set(scopes.map((s) => scopeKey(s.branchId, s.moduleId)));
    const hasOverlap = record.assignments.some(
      (a) =>
        a.revokedAt === null &&
        a.branch.isActive &&
        a.branch.deletedAt === null &&
        allowedKeys.has(scopeKey(a.branchId, a.moduleId)),
    );

    if (!hasOverlap) {
      throw ApiError.forbidden('You do not have permission to view this employee', 'FORBIDDEN');
    }

    const role: ViewerRole = viewerRole === 'ADMIN' ? 'ADMIN' : 'HEAD';
    return toEmployeeDetailDto(record, role, scopes);
  }

  public async updateEmployee(
    auth: AdminAuthorizationContext,
    employeeId: string,
    input: UpdateEmployeeInput,
    meta: RequestAuditMeta,
  ): Promise<EmployeeDetailDto> {
    const canUpdate = await authorizationService.canManageEmployee(
      auth.userId,
      employeeId,
      'update_profile',
    );
    if (!canUpdate) {
      throw ApiError.forbidden('You do not have permission to update this employee', 'FORBIDDEN');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const locked = await employeeRepository.lockEmployeeForUpdate(
        auth.organizationId,
        employeeId,
        tx,
      );
      if (!locked) {
        throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
      }

      const existing = await tx.employeeProfile.findUniqueOrThrow({ where: { id: employeeId } });

      // Validate dateOfBirth < joiningDate against effective dates
      const nextDob = input.dateOfBirth ? parseIsoDateOnly(input.dateOfBirth) : existing.dateOfBirth;
      const nextJoining = input.joiningDate
        ? parseIsoDateOnly(input.joiningDate)
        : existing.joiningDate;
      if (nextDob >= nextJoining) {
        throw ApiError.validation([
          { field: 'dateOfBirth', message: 'Date of birth must precede joining date' },
        ]);
      }

      // Protect global identity fields (fullName, dateOfBirth, joiningDate) to Super Admin only
      if (!auth.isSuperAdmin && (input.fullName !== undefined || input.dateOfBirth !== undefined || input.joiningDate !== undefined)) {
        throw ApiError.forbidden(
          'Only Super Admin can modify global identity fields (fullName, dateOfBirth, joiningDate)',
          'FORBIDDEN',
        );
      }

      if (input.reportingManagerId) {
        if (input.reportingManagerId === employeeId) {
          throw ApiError.validation([
            { field: 'reportingManagerId', message: 'Employee cannot be their own reporting manager' },
          ]);
        }
        const manager = await tx.employeeProfile.findFirst({
          where: { id: input.reportingManagerId, organizationId: auth.organizationId },
          select: { id: true },
        });
        if (!manager) {
          throw ApiError.validation([
            { field: 'reportingManagerId', message: 'Reporting manager not found in organization' },
          ]);
        }
      }

      if (input.fullName !== undefined) {
        await tx.user.update({
          where: { id: locked.userId },
          data: { fullName: input.fullName },
        });
      }

      await tx.employeeProfile.update({
        where: { id: employeeId },
        data: {
          updatedBy: auth.userId,
          ...(input.gender !== undefined ? { gender: input.gender } : {}),
          ...(input.dateOfBirth !== undefined ? { dateOfBirth: nextDob } : {}),
          ...(input.address !== undefined ? { address: input.address } : {}),
          ...(input.designation !== undefined ? { designation: input.designation } : {}),
          ...(input.joiningDate !== undefined ? { joiningDate: nextJoining } : {}),
          ...(input.secondaryMobile !== undefined ? { secondaryMobile: input.secondaryMobile } : {}),
          ...(input.emergencyContactName !== undefined
            ? { emergencyContactName: input.emergencyContactName }
            : {}),
          ...(input.emergencyContactMobile !== undefined
            ? { emergencyContactMobile: input.emergencyContactMobile }
            : {}),
          ...(input.bloodGroup !== undefined ? { bloodGroup: input.bloodGroup } : {}),
          ...(input.employmentType !== undefined ? { employmentType: input.employmentType } : {}),
          ...(input.reportingManagerId !== undefined
            ? { reportingManagerId: input.reportingManagerId }
            : {}),
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_UPDATED',
          entityType: 'EmployeeProfile',
          entityId: employeeId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            employeeCode: locked.employeeCode,
            updatedFields: Object.keys(input),
          },
        },
        tx,
      );

      return employeeRepository.findById(auth.organizationId, employeeId, tx);
    });

    if (!updated) {
      throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    }

    if (auth.isSuperAdmin) {
      return toEmployeeDetailDto(updated, 'SUPER_ADMIN', null);
    }
    const { scopes } = await this.resolveViewerDirectoryScopes(auth);
    return toEmployeeDetailDto(updated, 'ADMIN', scopes);
  }

  public async updateEmployeeStatus(
    auth: AdminAuthorizationContext,
    employeeId: string,
    isActive: boolean,
    meta: RequestAuditMeta,
  ): Promise<EmployeeDetailDto> {
    if (!auth.isSuperAdmin) {
      throw ApiError.forbidden(
        'Only Super Admin can globally activate or deactivate an employee account',
        'FORBIDDEN',
      );
    }

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const locked = await employeeRepository.lockEmployeeForUpdate(
        auth.organizationId,
        employeeId,
        tx,
      );
      if (!locked) {
        throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
      }

      await tx.user.update({
        where: { id: locked.userId },
        data: { isActive },
      });

      await tx.employeeProfile.update({
        where: { id: employeeId },
        data: { updatedBy: auth.userId },
      });

      let revokedSessions = 0;
      if (!isActive) {
        revokedSessions = await sessionRepository.revokeAllUserSessionsAndTokens(
          locked.userId,
          'EMPLOYEE_DEACTIVATED',
          now,
          tx,
        );
        await adminRepository.revokeActiveInvitationsAndChallenges(locked.userId, now, tx);
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: isActive ? 'EMPLOYEE_ACTIVATED' : 'EMPLOYEE_DEACTIVATED',
          entityType: 'EmployeeProfile',
          entityId: employeeId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            employeeCode: locked.employeeCode,
            targetUserId: locked.userId,
            ...(!isActive ? { revokedSessions } : {}),
          },
        },
        tx,
      );

      return employeeRepository.findById(auth.organizationId, employeeId, tx);
    });

    if (!updated) {
      throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    }

    return toEmployeeDetailDto(updated, 'SUPER_ADMIN', null);
  }

  public async getEmployeeAssignments(
    auth: AdminAuthorizationContext,
    employeeId: string,
  ): Promise<EmployeeAssignmentDto[]> {
    const detail = await this.getEmployeeById(auth, employeeId);
    return detail.assignments;
  }

  public async addEmployeeAssignment(
    auth: AdminAuthorizationContext,
    employeeId: string,
    input: EmployeeAssignmentInput,
    meta: RequestAuditMeta,
  ): Promise<EmployeeAssignmentDto> {
    return prisma.$transaction(async (tx) => {
      const locked = await employeeRepository.lockEmployeeForUpdate(
        auth.organizationId,
        employeeId,
        tx,
      );
      if (!locked) {
        throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
      }

      await this.validateAssignmentsInTx(auth, [input], tx);

      const duplicate = await tx.employeeModuleAssignment.findFirst({
        where: {
          organizationId: auth.organizationId,
          employeeProfileId: employeeId,
          branchId: input.branchId,
          moduleId: input.moduleId,
          revokedAt: null,
        },
        select: { id: true },
      });
      if (duplicate) {
        throw ApiError.conflict(
          'Employee already has an active assignment for this branch and module',
          'ASSIGNMENT_EXISTS',
        );
      }

      const created = await tx.employeeModuleAssignment.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: employeeId,
          branchId: input.branchId,
          moduleId: input.moduleId,
          assignmentRole: input.assignmentRole,
          canRead: input.canRead,
          canWrite: input.canWrite,
          assignedBy: auth.userId,
        },
        include: {
          branch: { select: { id: true, branchCode: true, branchName: true, isActive: true, deletedAt: true } },
          module: { select: { id: true, moduleName: true } },
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_ASSIGNMENT_CREATED',
          entityType: 'EmployeeModuleAssignment',
          entityId: created.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            employeeProfileId: employeeId,
            employeeCode: locked.employeeCode,
            branchId: input.branchId,
            moduleId: input.moduleId,
            assignmentRole: input.assignmentRole,
            canRead: input.canRead,
            canWrite: input.canWrite,
          },
        },
        tx,
      );

      if (input.assignmentRole === 'HEAD') {
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'EMPLOYEE_HEAD_ASSIGNED',
            entityType: 'EmployeeModuleAssignment',
            entityId: created.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              employeeProfileId: employeeId,
              branchId: input.branchId,
              moduleId: input.moduleId,
            },
          },
          tx,
        );
      }

      return toEmployeeAssignmentDto(created);
    });
  }

  public async updateEmployeeAssignment(
    auth: AdminAuthorizationContext,
    employeeId: string,
    assignmentId: string,
    input: UpdateEmployeeAssignmentInput,
    meta: RequestAuditMeta,
  ): Promise<EmployeeAssignmentDto> {
    return prisma.$transaction(async (tx) => {
      const existing = await tx.employeeModuleAssignment.findFirst({
        where: {
          id: assignmentId,
          employeeProfileId: employeeId,
          organizationId: auth.organizationId,
          revokedAt: null,
        },
        include: {
          employeeProfile: { select: { employeeCode: true } },
        },
      });

      if (!existing) {
        throw ApiError.notFound('Active employee assignment not found', 'ASSIGNMENT_NOT_FOUND');
      }

      if (!auth.isSuperAdmin) {
        const hasWrite = await authorizationService.hasAdminWriteScope(
          auth.userId,
          existing.branchId,
          existing.moduleId,
          tx,
        );
        if (!hasWrite) {
          throw ApiError.forbidden(
            'You do not have write permission to modify this assignment',
            'FORBIDDEN',
          );
        }
      }

      const nextCanRead = input.canRead ?? existing.canRead;
      const nextCanWrite = input.canWrite ?? existing.canWrite;
      if (nextCanWrite && !nextCanRead) {
        throw ApiError.validation([
          { field: 'canRead', message: 'canWrite requires canRead to be true' },
        ]);
      }

      const nextRole = input.assignmentRole ?? existing.assignmentRole;

      const updated = await tx.employeeModuleAssignment.update({
        where: { id: assignmentId },
        data: {
          assignmentRole: nextRole,
          canRead: nextCanRead,
          canWrite: nextCanWrite,
          updatedBy: auth.userId,
        },
        include: {
          branch: { select: { id: true, branchCode: true, branchName: true, isActive: true, deletedAt: true } },
          module: { select: { id: true, moduleName: true } },
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_ASSIGNMENT_UPDATED',
          entityType: 'EmployeeModuleAssignment',
          entityId: assignmentId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            employeeProfileId: employeeId,
            employeeCode: existing.employeeProfile.employeeCode,
            branchId: existing.branchId,
            moduleId: existing.moduleId,
            previous: {
              assignmentRole: existing.assignmentRole,
              canRead: existing.canRead,
              canWrite: existing.canWrite,
            },
            updated: {
              assignmentRole: nextRole,
              canRead: nextCanRead,
              canWrite: nextCanWrite,
            },
          },
        },
        tx,
      );

      if (existing.assignmentRole !== nextRole) {
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: nextRole === 'HEAD' ? 'EMPLOYEE_HEAD_ASSIGNED' : 'EMPLOYEE_HEAD_REMOVED',
            entityType: 'EmployeeModuleAssignment',
            entityId: assignmentId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              employeeProfileId: employeeId,
              branchId: existing.branchId,
              moduleId: existing.moduleId,
            },
          },
          tx,
        );
      }

      return toEmployeeAssignmentDto(updated);
    });
  }

  public async revokeEmployeeAssignment(
    auth: AdminAuthorizationContext,
    employeeId: string,
    assignmentId: string,
    meta: RequestAuditMeta,
  ): Promise<void> {
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      const existing = await tx.employeeModuleAssignment.findFirst({
        where: {
          id: assignmentId,
          employeeProfileId: employeeId,
          organizationId: auth.organizationId,
          revokedAt: null,
        },
        include: {
          employeeProfile: { select: { employeeCode: true } },
        },
      });

      if (!existing) {
        throw ApiError.notFound('Active employee assignment not found', 'ASSIGNMENT_NOT_FOUND');
      }

      if (!auth.isSuperAdmin) {
        const hasWrite = await authorizationService.hasAdminWriteScope(
          auth.userId,
          existing.branchId,
          existing.moduleId,
          tx,
        );
        if (!hasWrite) {
          throw ApiError.forbidden(
            'You do not have write permission to revoke this assignment',
            'FORBIDDEN',
          );
        }
      }

      await tx.employeeModuleAssignment.update({
        where: { id: assignmentId },
        data: {
          revokedAt: now,
          revokedBy: auth.userId,
          updatedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_ASSIGNMENT_REVOKED',
          entityType: 'EmployeeModuleAssignment',
          entityId: assignmentId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            employeeProfileId: employeeId,
            employeeCode: existing.employeeProfile.employeeCode,
            branchId: existing.branchId,
            moduleId: existing.moduleId,
            assignmentRole: existing.assignmentRole,
          },
        },
        tx,
      );

      if (existing.assignmentRole === 'HEAD') {
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'EMPLOYEE_HEAD_REMOVED',
            entityType: 'EmployeeModuleAssignment',
            entityId: assignmentId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              employeeProfileId: employeeId,
              branchId: existing.branchId,
              moduleId: existing.moduleId,
            },
          },
          tx,
        );
      }
    });
  }

  public async resendInvitation(
    auth: AdminAuthorizationContext,
    employeeId: string,
    meta: RequestAuditMeta,
  ): Promise<{
    id: string;
    employeeCode: string;
    email: string;
    emailDeliveryStatus: string;
    expiresAt: string;
  }> {
    if (!auth.isSuperAdmin) {
      const allowed = await authorizationService.canManageEmployee(
        auth.userId,
        employeeId,
        'manage_assignments',
      );
      if (!allowed) {
        throw ApiError.forbidden(
          'You do not have permission to resend onboarding invitations for this employee',
          'FORBIDDEN',
        );
      }
    }

    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const expiresAt = new Date(now.getTime() + env.ADMIN_TEMP_PASSWORD_EXPIRY_MS);
    const temporaryPassword = generateTemporaryPassword(24);
    const passwordHash = await hashPassword(temporaryPassword);

    const prepared = await prisma.$transaction(async (tx) => {
      const locked = await employeeRepository.lockEmployeeForUpdate(
        auth.organizationId,
        employeeId,
        tx,
      );
      if (!locked) {
        throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
      }

      const existing = await employeeRepository.findById(auth.organizationId, employeeId, tx);
      if (!existing) {
        throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
      }

      if (!existing.user.isActive) {
        throw ApiError.conflict(
          'Cannot resend invitation for a deactivated employee account',
          'EMPLOYEE_INACTIVE',
        );
      }

      if (existing.onboardingCompletedAt !== null || !existing.user.mustChangePassword) {
        throw ApiError.conflict(
          'Invitation resend is only allowed for employees with incomplete onboarding',
          'ONBOARDING_ALREADY_COMPLETED',
        );
      }

      const rateInfo = await adminRepository.getInvitationRateLimitInfo(locked.userId, oneHourAgo, tx);
      if (rateInfo.countInLastHour >= env.ADMIN_INVITATION_MAX_PER_HOUR) {
        throw ApiError.tooManyRequests(
          `Maximum of ${env.ADMIN_INVITATION_MAX_PER_HOUR} invitations per hour reached`,
          'INVITATION_HOURLY_LIMIT_EXCEEDED',
        );
      }
      if (rateInfo.latestCreatedAt) {
        const elapsedMs = now.getTime() - rateInfo.latestCreatedAt.getTime();
        if (elapsedMs < env.ADMIN_INVITATION_COOLDOWN_MS) {
          throw ApiError.tooManyRequests(
            `Please wait ${env.ADMIN_INVITATION_COOLDOWN_SECONDS} seconds before resending`,
            'INVITATION_COOLDOWN_ACTIVE',
          );
        }
      }

      await adminRepository.revokeActiveInvitationsAndChallenges(locked.userId, now, tx);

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
          action: 'EMPLOYEE_INVITATION_RESENT',
          entityType: 'AdminInvitation',
          entityId: newInvitation.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            employeeId: existing.id,
            employeeCode: existing.employeeCode,
          },
        },
        tx,
      );

      return {
        employeeId: existing.id,
        employeeCode: existing.employeeCode,
        fullName: existing.user.fullName,
        email: existing.user.email,
        designation: existing.designation,
        joiningDate: existing.joiningDate.toISOString().slice(0, 10),
        branches: Array.from(new Set(existing.assignments.map((a) => a.branch.branchName))),
        modules: Array.from(new Set(existing.assignments.map((a) => a.module.moduleName))),
        invitationId: newInvitation.id,
      };
    });

    const emailResult = await emailService.sendEmployeeWelcomeEmail({
      fullName: prepared.fullName,
      employeeCode: prepared.employeeCode,
      designation: prepared.designation,
      joiningDate: prepared.joiningDate,
      branches: prepared.branches,
      modules: prepared.modules,
      email: prepared.email,
      temporaryPassword,
    });

    const updatedInvitation = await adminRepository.updateInvitationDeliveryResult(
      prepared.invitationId,
      {
        accepted: emailResult.accepted,
        sanitizedFailureReason: emailResult.sanitizedFailureReason,
        sentAt: new Date(),
      },
    );

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: emailResult.accepted ? 'EMPLOYEE_INVITATION_SENT' : 'EMPLOYEE_INVITATION_FAILED',
      entityType: 'AdminInvitation',
      entityId: updatedInvitation.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        employeeId: prepared.employeeId,
        employeeCode: prepared.employeeCode,
        emailDeliveryStatus: updatedInvitation.emailDeliveryStatus,
      },
    });

    return {
      id: prepared.employeeId,
      employeeCode: prepared.employeeCode,
      email: prepared.email,
      emailDeliveryStatus: updatedInvitation.emailDeliveryStatus,
      expiresAt: updatedInvitation.expiresAt.toISOString(),
    };
  }

  public async getEmployeePhoto(
    auth: AdminAuthorizationContext,
    employeeId: string,
    meta: RequestAuditMeta,
  ): Promise<StreamedDocumentResult> {
    const canView = await authorizationService.canManageEmployee(auth.userId, employeeId, 'view');
    if (!canView) {
      throw ApiError.forbidden('You do not have permission to view this employee photo', 'FORBIDDEN');
    }

    const record = await prisma.employeeProfile.findFirst({
      where: { id: employeeId, organizationId: auth.organizationId },
      select: { id: true, employeeCode: true, profilePhotoKey: true },
    });
    if (!record) {
      throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    }

    const result = await storageService.getObjectStream(record.profilePhotoKey);
    const buffer = await readStreamToBuffer(result.stream);

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'EMPLOYEE_DOCUMENT_VIEWED',
      entityType: 'EmployeeProfile',
      entityId: record.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        employeeCode: record.employeeCode,
        documentType: 'profilePhoto',
      },
    });

    return {
      buffer,
      contentType: 'image/webp',
      contentLength: buffer.byteLength,
    };
  }

  public async getEmployeeDocument(
    auth: AdminAuthorizationContext,
    employeeId: string,
    documentId: string,
    meta: RequestAuditMeta,
  ): Promise<StreamedDocumentResult> {
    // Strictly Super Admin only by default — Admins, Heads, and Employees cannot fetch Aadhaar docs
    if (!auth.isSuperAdmin) {
      void auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'UNAUTHORIZED_ACCESS_ATTEMPT',
        entityType: 'EmployeeIdentityDocument',
        entityId: documentId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { employeeId, reason: 'document_access_restricted' },
      });
      throw ApiError.forbidden(
        'Identity document access is restricted to Super Admin',
        'FORBIDDEN',
      );
    }

    const doc = await prisma.employeeIdentityDocument.findFirst({
      where: {
        id: documentId,
        employeeProfileId: employeeId,
        deletedAt: null,
        employeeProfile: { organizationId: auth.organizationId },
      },
      include: {
        employeeProfile: { select: { employeeCode: true } },
      },
    });

    if (!doc) {
      throw ApiError.notFound('Employee identity document not found', 'DOCUMENT_NOT_FOUND');
    }

    const result = await storageService.getObjectStream(doc.encryptedFileKey);
    const encryptedBuffer = await readStreamToBuffer(result.stream);
    const decryptedBuffer = decryptIdentityDocument(encryptedBuffer);

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'EMPLOYEE_DOCUMENT_VIEWED',
      entityType: 'EmployeeIdentityDocument',
      entityId: doc.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: {
        employeeId,
        employeeCode: doc.employeeProfile.employeeCode,
        documentType: 'identityDocument',
      },
    });

    return {
      buffer: decryptedBuffer,
      contentType: doc.mimeType,
      contentLength: decryptedBuffer.byteLength,
    };
  }

  public async getMyProfile(auth: AdminAuthorizationContext): Promise<EmployeeDetailDto> {
    const record = await employeeRepository.findByUserId(auth.organizationId, auth.userId);
    if (!record) {
      throw ApiError.notFound('Employee profile not found for current user', 'EMPLOYEE_NOT_FOUND');
    }
    return toEmployeeDetailDto(record, 'SELF', null);
  }

  public async getMyAssignments(auth: AdminAuthorizationContext): Promise<EmployeeAssignmentDto[]> {
    const record = await employeeRepository.findByUserId(auth.organizationId, auth.userId);
    if (!record) {
      throw ApiError.notFound('Employee profile not found for current user', 'EMPLOYEE_NOT_FOUND');
    }
    return filterVisibleAssignments(record.assignments, null);
  }

  public async getAssignmentOptions(auth: AdminAuthorizationContext): Promise<{
    branches: Array<{
      branchId: string;
      branchCode: string;
      branchName: string;
      modules: Array<{ moduleId: string; moduleName: string }>;
    }>;
  }> {
    if (auth.isSuperAdmin) {
      const [branches, modules] = await Promise.all([
        prisma.branch.findMany({
          where: { organizationId: auth.organizationId, isActive: true, deletedAt: null },
          orderBy: [{ branchCode: 'asc' }, { id: 'asc' }],
          select: { id: true, branchCode: true, branchName: true },
        }),
        prisma.erpModule.findMany({
          where: { organizationId: auth.organizationId },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: { id: true, moduleName: true },
        }),
      ]);

      return {
        branches: branches.map((b) => ({
          branchId: b.id,
          branchCode: b.branchCode,
          branchName: b.branchName,
          modules: modules.map((m) => ({ moduleId: m.id, moduleName: m.moduleName })),
        })),
      };
    }

    const writeScopes = await authorizationService.getAdminWriteScopes(auth.userId);
    if (!writeScopes || writeScopes.isSuperAdmin || !writeScopes.isAdmin || writeScopes.scopes.length === 0) {
      return { branches: [] };
    }

    const branchIds = Array.from(new Set(writeScopes.scopes.map((s) => s.branchId)));
    const moduleIds = Array.from(new Set(writeScopes.scopes.map((s) => s.moduleId)));

    const [branches, modules] = await Promise.all([
      prisma.branch.findMany({
        where: { id: { in: branchIds }, organizationId: auth.organizationId, isActive: true, deletedAt: null },
        orderBy: [{ branchCode: 'asc' }, { id: 'asc' }],
        select: { id: true, branchCode: true, branchName: true },
      }),
      prisma.erpModule.findMany({
        where: { id: { in: moduleIds }, organizationId: auth.organizationId },
        select: { id: true, moduleName: true },
      }),
    ]);

    const moduleMap = new Map(modules.map((m) => [m.id, m]));
    const allowedSet = new Set(writeScopes.scopes.map((s) => scopeKey(s.branchId, s.moduleId)));

    return {
      branches: branches
        .map((b) => ({
          branchId: b.id,
          branchCode: b.branchCode,
          branchName: b.branchName,
          modules: modules
            .filter((m) => allowedSet.has(scopeKey(b.id, m.id)) && moduleMap.has(m.id))
            .map((m) => ({ moduleId: m.id, moduleName: m.moduleName })),
        }))
        .filter((b) => b.modules.length > 0),
    };
  }
}

export const employeeService = new EmployeeService();
