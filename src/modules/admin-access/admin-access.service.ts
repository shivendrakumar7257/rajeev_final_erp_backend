import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import { auditService } from '../audit/audit.service.js';
import { adminAccessRepository } from './admin-access.repository.js';
import type {
  AdminAccessResponseDto,
  ReplaceAdminAccessInput,
} from './admin-access.types.js';

function assertSuperAdmin(auth: AdminAuthorizationContext): void {
  if (!auth.isSuperAdmin) {
    throw ApiError.forbidden('Super Admin privileges required', 'FORBIDDEN');
  }
}

interface SanitizedAccessSnapshot {
  branches: Array<{
    branchId: string;
    modules: Array<{
      moduleId: string;
      canRead: boolean;
      canWrite: boolean;
    }>;
  }>;
}

function buildSanitizedSnapshot(
  assignments: Awaited<
    ReturnType<typeof adminAccessRepository.findActiveAssignmentsWithPermissions>
  >,
): SanitizedAccessSnapshot {
  return {
    branches: assignments.map((a) => ({
      branchId: a.branchId,
      modules: a.modulePermissions.map((m) => ({
        moduleId: m.moduleId,
        canRead: m.canRead,
        canWrite: m.canWrite,
      })),
    })),
  };
}

function mapAccessResponse(
  admin: NonNullable<Awaited<ReturnType<typeof adminAccessRepository.findAdminIdentity>>>,
  assignments: Awaited<
    ReturnType<typeof adminAccessRepository.findActiveAssignmentsWithPermissions>
  >,
): AdminAccessResponseDto {
  return {
    admin: {
      id: admin.id,
      userId: admin.userId,
      adminCode: admin.adminCode,
      fullName: admin.user.fullName,
      email: admin.user.email,
      isActive: admin.user.isActive,
    },
    accessVersion: admin.accessVersion,
    branches: assignments.map((assignment) => ({
      assignmentId: assignment.id,
      branchId: assignment.branch.id,
      branchCode: assignment.branch.branchCode,
      branchName: assignment.branch.branchName,
      isActive: assignment.branch.isActive,
      isDeleted: assignment.branch.deletedAt !== null,
      assignedBy: assignment.assignedBy,
      assignedAt: assignment.assignedAt.toISOString(),
      updatedAt: assignment.updatedAt.toISOString(),
      modules: assignment.modulePermissions.map((perm) => ({
        id: perm.id,
        moduleId: perm.moduleId,
        moduleName: perm.module.moduleName,
        canRead: perm.canRead,
        canWrite: perm.canWrite,
        assignedBy: perm.assignedBy,
        updatedBy: perm.updatedBy,
        createdAt: perm.createdAt.toISOString(),
        updatedAt: perm.updatedAt.toISOString(),
      })),
    })),
  };
}

export class AdminAccessService {
  public async getAdminAccess(
    auth: AdminAuthorizationContext,
    adminProfileId: string,
  ): Promise<AdminAccessResponseDto> {
    assertSuperAdmin(auth);

    const admin = await adminAccessRepository.findAdminIdentity(
      auth.organizationId,
      adminProfileId,
    );
    if (!admin) {
      throw ApiError.notFound('Admin not found', 'ADMIN_NOT_FOUND');
    }

    const assignments = await adminAccessRepository.findActiveAssignmentsWithPermissions(
      auth.organizationId,
      adminProfileId,
    );

    return mapAccessResponse(admin, assignments);
  }

  public async replaceAdminAccess(
    auth: AdminAuthorizationContext,
    adminProfileId: string,
    input: ReplaceAdminAccessInput,
    meta: RequestAuditMeta,
  ): Promise<AdminAccessResponseDto> {
    assertSuperAdmin(auth);

    const requestedBranchIds = input.branches.map((b) => b.branchId);
    const requestedModuleIds = Array.from(
      new Set(input.branches.flatMap((b) => b.modules.map((m) => m.moduleId))),
    );

    const now = new Date();

    const result = await prisma.$transaction(async (tx) => {
      // Lock AdminProfile row to serialize concurrent access updates
      const locked = await adminAccessRepository.lockAdminProfileForAccessUpdate(
        auth.organizationId,
        adminProfileId,
        tx,
      );
      if (!locked) {
        throw ApiError.notFound('Admin not found', 'ADMIN_NOT_FOUND');
      }

      if (locked.userId === auth.userId) {
        throw ApiError.forbidden('You cannot modify your own permissions', 'FORBIDDEN');
      }

      if (
        input.expectedVersion !== undefined &&
        locked.accessVersion !== input.expectedVersion
      ) {
        throw ApiError.conflict(
          'Admin access permissions were modified concurrently. Refresh and retry.',
          'ACCESS_VERSION_CONFLICT',
        );
      }

      // Validate all requested branches belong to the org, are active, and are not soft-deleted
      const existingBranches = await adminAccessRepository.findEligibleBranchesByIds(
        auth.organizationId,
        requestedBranchIds,
        tx,
      );
      const branchById = new Map(existingBranches.map((b) => [b.id, b]));

      const validationErrors: Array<{ field: string; message: string }> = [];
      input.branches.forEach((bInput, bIdx) => {
        const branch = branchById.get(bInput.branchId);
        if (!branch) {
          validationErrors.push({
            field: `branches.${bIdx}.branchId`,
            message: `Branch not found in organization: ${bInput.branchId}`,
          });
        } else if (branch.deletedAt !== null) {
          validationErrors.push({
            field: `branches.${bIdx}.branchId`,
            message: `Cannot assign deleted branch: ${branch.branchCode}`,
          });
        } else if (!branch.isActive) {
          validationErrors.push({
            field: `branches.${bIdx}.branchId`,
            message: `Cannot assign inactive branch: ${branch.branchCode}`,
          });
        }
      });

      // Validate all requested modules exist in the organization
      const existingModules = await adminAccessRepository.findModulesByIds(
        auth.organizationId,
        requestedModuleIds,
        tx,
      );
      const moduleById = new Map(existingModules.map((m) => [m.id, m]));

      input.branches.forEach((bInput, bIdx) => {
        bInput.modules.forEach((mInput, mIdx) => {
          if (!moduleById.has(mInput.moduleId)) {
            validationErrors.push({
              field: `branches.${bIdx}.modules.${mIdx}.moduleId`,
              message: `Module not found in organization: ${mInput.moduleId}`,
            });
          }
          if (mInput.canWrite && !mInput.canRead) {
            validationErrors.push({
              field: `branches.${bIdx}.modules.${mIdx}.canRead`,
              message: 'canWrite requires canRead to be true',
            });
          }
        });
      });

      if (validationErrors.length > 0) {
        throw ApiError.validation(validationErrors, 'Invalid branch or module assignment');
      }

      // Snapshot previous active permissions for sanitized audit trail
      const previousAssignments =
        await adminAccessRepository.findActiveAssignmentsWithPermissions(
          auth.organizationId,
          adminProfileId,
          tx,
        );
      const previousSnapshot = buildSanitizedSnapshot(previousAssignments);
      const hadExistingAssignments = previousAssignments.length > 0;

      const previousByBranchId = new Map(previousAssignments.map((a) => [a.branchId, a]));
      const requestedBranchIdSet = new Set(requestedBranchIds);

      // 1. Soft-revoke omitted active branch assignments (preserves history)
      const omittedAssignments = previousAssignments.filter(
        (a) => !requestedBranchIdSet.has(a.branchId),
      );
      for (const omitted of omittedAssignments) {
        await tx.adminBranchAssignment.update({
          where: { id: omitted.id },
          data: {
            revokedAt: now,
            revokedBy: auth.userId,
          },
        });
      }

      // 2. Create or update requested branch assignments and their module permissions
      for (const branchInput of input.branches) {
        const existingAssignment = previousByBranchId.get(branchInput.branchId);
        let assignmentId: string;

        if (existingAssignment) {
          assignmentId = existingAssignment.id;
          const existingPermsByModuleId = new Map(
            existingAssignment.modulePermissions.map((p) => [p.moduleId, p]),
          );
          const requestedModuleIdSet = new Set(branchInput.modules.map((m) => m.moduleId));

          // Delete omitted module permissions on this active branch assignment
          const toDeleteIds = existingAssignment.modulePermissions
            .filter((p) => !requestedModuleIdSet.has(p.moduleId))
            .map((p) => p.id);

          if (toDeleteIds.length > 0) {
            await tx.adminModulePermission.deleteMany({
              where: {
                id: { in: toDeleteIds },
                organizationId: auth.organizationId,
              },
            });
          }

          // Upsert requested module permissions
          for (const modInput of branchInput.modules) {
            const existingPerm = existingPermsByModuleId.get(modInput.moduleId);
            if (existingPerm) {
              if (
                existingPerm.canRead !== modInput.canRead ||
                existingPerm.canWrite !== modInput.canWrite
              ) {
                await tx.adminModulePermission.update({
                  where: { id: existingPerm.id },
                  data: {
                    canRead: modInput.canRead,
                    canWrite: modInput.canWrite,
                    updatedBy: auth.userId,
                  },
                });
              }
            } else {
              await tx.adminModulePermission.create({
                data: {
                  organizationId: auth.organizationId,
                  adminBranchAssignmentId: assignmentId,
                  moduleId: modInput.moduleId,
                  canRead: modInput.canRead,
                  canWrite: modInput.canWrite,
                  assignedBy: auth.userId,
                },
              });
            }
          }
        } else {
          // Create a new active branch assignment row (preserving any previously revoked history)
          const createdAssignment = await tx.adminBranchAssignment.create({
            data: {
              organizationId: auth.organizationId,
              adminProfileId,
              branchId: branchInput.branchId,
              assignedBy: auth.userId,
              assignedAt: now,
            },
            select: { id: true },
          });
          assignmentId = createdAssignment.id;

          await tx.adminModulePermission.createMany({
            data: branchInput.modules.map((modInput) => ({
              organizationId: auth.organizationId,
              adminBranchAssignmentId: assignmentId,
              moduleId: modInput.moduleId,
              canRead: modInput.canRead,
              canWrite: modInput.canWrite,
              assignedBy: auth.userId,
            })),
          });
        }
      }

      // 3. Increment access_version atomically for optimistic concurrency control
      await tx.adminProfile.update({
        where: { id: adminProfileId },
        data: {
          accessVersion: { increment: 1 },
          updatedBy: auth.userId,
        },
      });

      const updatedAssignments =
        await adminAccessRepository.findActiveAssignmentsWithPermissions(
          auth.organizationId,
          adminProfileId,
          tx,
        );
      const updatedSnapshot = buildSanitizedSnapshot(updatedAssignments);
      const updatedAdmin = await adminAccessRepository.findAdminIdentity(
        auth.organizationId,
        adminProfileId,
        tx,
      );

      if (!updatedAdmin) {
        throw ApiError.notFound('Admin not found', 'ADMIN_NOT_FOUND');
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: hadExistingAssignments ? 'ADMIN_ACCESS_UPDATED' : 'ADMIN_ACCESS_ASSIGNED',
          entityType: 'AdminProfile',
          entityId: adminProfileId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            adminCode: locked.adminCode,
            targetUserId: locked.userId,
            previousVersion: locked.accessVersion,
            newVersion: updatedAdmin.accessVersion,
            previousPermissions: previousSnapshot,
            newPermissions: updatedSnapshot,
          },
        },
        tx,
      );

      return mapAccessResponse(updatedAdmin, updatedAssignments);
    });

    return result;
  }

  public async revokeBranchAccess(
    auth: AdminAuthorizationContext,
    adminProfileId: string,
    branchId: string,
    meta: RequestAuditMeta,
  ): Promise<AdminAccessResponseDto> {
    assertSuperAdmin(auth);
    const now = new Date();

    return prisma.$transaction(async (tx) => {
      const locked = await adminAccessRepository.lockAdminProfileForAccessUpdate(
        auth.organizationId,
        adminProfileId,
        tx,
      );
      if (!locked) {
        throw ApiError.notFound('Admin not found', 'ADMIN_NOT_FOUND');
      }

      if (locked.userId === auth.userId) {
        throw ApiError.forbidden('You cannot modify your own permissions', 'FORBIDDEN');
      }

      const activeAssignment = await tx.adminBranchAssignment.findFirst({
        where: {
          organizationId: auth.organizationId,
          adminProfileId,
          branchId,
          revokedAt: null,
        },
        include: {
          modulePermissions: {
            select: {
              moduleId: true,
              canRead: true,
              canWrite: true,
            },
          },
        },
      });

      if (!activeAssignment) {
        throw ApiError.notFound(
          'Active branch assignment not found for this Admin',
          'BRANCH_ACCESS_NOT_FOUND',
        );
      }

      await tx.adminBranchAssignment.update({
        where: { id: activeAssignment.id },
        data: {
          revokedAt: now,
          revokedBy: auth.userId,
        },
      });

      await tx.adminProfile.update({
        where: { id: adminProfileId },
        data: {
          accessVersion: { increment: 1 },
          updatedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ADMIN_BRANCH_ACCESS_REVOKED',
          entityType: 'AdminBranchAssignment',
          entityId: activeAssignment.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            adminProfileId,
            adminCode: locked.adminCode,
            targetUserId: locked.userId,
            branchId,
            revokedModules: activeAssignment.modulePermissions,
          },
        },
        tx,
      );

      const updatedAdmin = await adminAccessRepository.findAdminIdentity(
        auth.organizationId,
        adminProfileId,
        tx,
      );
      const updatedAssignments =
        await adminAccessRepository.findActiveAssignmentsWithPermissions(
          auth.organizationId,
          adminProfileId,
          tx,
        );

      if (!updatedAdmin) {
        throw ApiError.notFound('Admin not found', 'ADMIN_NOT_FOUND');
      }

      return mapAccessResponse(updatedAdmin, updatedAssignments);
    });
  }

  public async revokeModuleAccess(
    auth: AdminAuthorizationContext,
    adminProfileId: string,
    branchId: string,
    moduleId: string,
    meta: RequestAuditMeta,
  ): Promise<AdminAccessResponseDto> {
    assertSuperAdmin(auth);

    return prisma.$transaction(async (tx) => {
      const locked = await adminAccessRepository.lockAdminProfileForAccessUpdate(
        auth.organizationId,
        adminProfileId,
        tx,
      );
      if (!locked) {
        throw ApiError.notFound('Admin not found', 'ADMIN_NOT_FOUND');
      }

      if (locked.userId === auth.userId) {
        throw ApiError.forbidden('You cannot modify your own permissions', 'FORBIDDEN');
      }

      const activeAssignment = await tx.adminBranchAssignment.findFirst({
        where: {
          organizationId: auth.organizationId,
          adminProfileId,
          branchId,
          revokedAt: null,
        },
        select: { id: true },
      });

      if (!activeAssignment) {
        throw ApiError.notFound(
          'Active branch assignment not found for this Admin',
          'BRANCH_ACCESS_NOT_FOUND',
        );
      }

      const existingPerm = await tx.adminModulePermission.findFirst({
        where: {
          organizationId: auth.organizationId,
          adminBranchAssignmentId: activeAssignment.id,
          moduleId,
        },
        select: {
          id: true,
          canRead: true,
          canWrite: true,
        },
      });

      if (!existingPerm) {
        throw ApiError.notFound(
          'Module permission not found for this Admin and branch',
          'MODULE_ACCESS_NOT_FOUND',
        );
      }

      await tx.adminModulePermission.delete({
        where: { id: existingPerm.id },
      });

      await tx.adminProfile.update({
        where: { id: adminProfileId },
        data: {
          accessVersion: { increment: 1 },
          updatedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'ADMIN_MODULE_ACCESS_REVOKED',
          entityType: 'AdminModulePermission',
          entityId: existingPerm.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            adminProfileId,
            adminCode: locked.adminCode,
            targetUserId: locked.userId,
            branchId,
            moduleId,
            previousPermission: {
              canRead: existingPerm.canRead,
              canWrite: existingPerm.canWrite,
            },
          },
        },
        tx,
      );

      const updatedAdmin = await adminAccessRepository.findAdminIdentity(
        auth.organizationId,
        adminProfileId,
        tx,
      );
      const updatedAssignments =
        await adminAccessRepository.findActiveAssignmentsWithPermissions(
          auth.organizationId,
          adminProfileId,
          tx,
        );

      if (!updatedAdmin) {
        throw ApiError.notFound('Admin not found', 'ADMIN_NOT_FOUND');
      }

      return mapAccessResponse(updatedAdmin, updatedAssignments);
    });
  }
}

export const adminAccessService = new AdminAccessService();
