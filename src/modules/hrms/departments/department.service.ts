import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import {
  formatDateOnly,
  getPreviousIsoDate,
  getTodayIsoDateUtc,
  isPrismaUniqueError,
  parseIsoDateOnly,
} from '../hrms.constants.js';
import {
  type DepartmentDetailRow,
  type DepartmentListFilters,
  departmentRepository,
} from './department.repository.js';

export interface CreateDepartmentInput {
  departmentName: string;
  description?: string | null;
  branchIds: string[];
  heads?: Array<{
    branchId: string;
    employeeProfileId: string;
    effectiveFrom?: string;
  }>;
}

export interface UpdateDepartmentInput {
  departmentName?: string;
  description?: string | null;
}

function mapDepartmentDto(
  row: DepartmentDetailRow,
  visibleBranchIds: string[] | null,
  employeeCount: number,
) {
  const branchSet = visibleBranchIds === null ? null : new Set(visibleBranchIds);
  const visibleBranches = row.branches.filter((db) =>
    branchSet === null ? true : branchSet.has(db.branchId),
  );

  return {
    id: row.id,
    departmentCode: row.departmentCode,
    departmentName: row.departmentName,
    description: row.description,
    isActive: row.isActive,
    isDeleted: row.deletedAt !== null,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    branchCount: visibleBranches.length,
    employeeCount,
    branches: visibleBranches.map((db) => {
      const currentHead = db.headAssignments.find((h) => h.effectiveTo === null) ?? null;
      return {
        departmentBranchId: db.id,
        branchId: db.branch.id,
        branchCode: db.branch.branchCode,
        branchName: db.branch.branchName,
        isActive: db.branch.isActive,
        currentHead: currentHead
          ? {
              assignmentId: currentHead.id,
              employeeProfileId: currentHead.employeeProfile.id,
              employeeCode: currentHead.employeeProfile.employeeCode,
              fullName: currentHead.employeeProfile.user.fullName,
              effectiveFrom: formatDateOnly(currentHead.effectiveFrom),
            }
          : null,
        headHistory: db.headAssignments.map((h) => ({
          assignmentId: h.id,
          employeeProfileId: h.employeeProfile.id,
          employeeCode: h.employeeProfile.employeeCode,
          fullName: h.employeeProfile.user.fullName,
          effectiveFrom: formatDateOnly(h.effectiveFrom),
          effectiveTo: h.effectiveTo ? formatDateOnly(h.effectiveTo) : null,
        })),
      };
    }),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class DepartmentService {
  /**
   * Ensures caller has HR_DEPARTMENTS WRITE on EVERY active branch of the department
   * (prevents branch-scoped Admin/HR from globally modifying shared departments).
   */
  private async assertCoversAllDepartmentBranches(
    auth: AdminAuthorizationContext,
    departmentId: string,
    tx: PrismaDbClient,
  ): Promise<string[]> {
    const activeBranches = await tx.departmentBranch.findMany({
      where: {
        organizationId: auth.organizationId,
        departmentId,
        isActive: true,
        branch: { isActive: true, deletedAt: null },
      },
      select: { branchId: true },
    });
    const branchIds = activeBranches.map((b) => b.branchId);
    if (auth.isSuperAdmin) return branchIds;

    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_DEPARTMENTS',
      'WRITE',
      tx,
    );
    const allowedSet = new Set(scope.branchIds);
    const unauthorizedBranch = branchIds.find((id) => !allowedSet.has(id));
    if (unauthorizedBranch || branchIds.length === 0) {
      throw ApiError.forbidden(
        'Cannot perform an organization-wide change on a department that spans branches outside your authorized scope',
        'SHARED_DEPARTMENT_FORBIDDEN',
      );
    }
    return branchIds;
  }

  private async validateEligibleHeadEmployee(
    organizationId: string,
    branchId: string,
    employeeProfileId: string,
    tx: PrismaDbClient,
  ): Promise<{ id: string; employeeCode: string; fullName: string }> {
    const emp = await tx.employeeProfile.findFirst({
      where: {
        id: employeeProfileId,
        organizationId,
      },
      select: {
        id: true,
        employeeCode: true,
        user: { select: { fullName: true, isActive: true } },
        assignments: {
          where: {
            revokedAt: null,
            branchId,
            branch: { isActive: true, deletedAt: null },
          },
          select: { id: true },
        },
        departmentAssignments: {
          where: {
            branchId,
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: parseIsoDateOnly(getTodayIsoDateUtc()) } }],
          },
          select: { id: true },
        },
      },
    });

    if (!emp) {
      throw ApiError.notFound('Employee not found in organization', 'EMPLOYEE_NOT_FOUND');
    }
    if (!emp.user.isActive) {
      throw ApiError.conflict(
        'Cannot assign an inactive employee as Department Head',
        'EMPLOYEE_INACTIVE',
      );
    }
    if (emp.assignments.length === 0 && emp.departmentAssignments.length === 0) {
      throw ApiError.validation(
        [
          {
            field: 'employeeProfileId',
            message: 'Selected employee does not belong to the specified branch',
          },
        ],
        'Invalid Department Head assignment',
      );
    }

    return {
      id: emp.id,
      employeeCode: emp.employeeCode,
      fullName: emp.user.fullName,
    };
  }

  public async createDepartment(
    auth: AdminAuthorizationContext,
    input: CreateDepartmentInput,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);

    // Verify caller has WRITE permission on EVERY requested branch
    for (const branchId of input.branchIds) {
      await hrmsAccessService.assertHrmsBranchScope(
        auth,
        'HR_DEPARTMENTS',
        'WRITE',
        branchId,
      );
    }

    try {
      const created = await prisma.$transaction(async (tx) => {
        const dup = await departmentRepository.findDuplicateByName(
          auth.organizationId,
          input.departmentName,
          undefined,
          tx,
        );
        if (dup) {
          throw ApiError.conflict(
            'A department with this name already exists in the organization',
            'DEPARTMENT_NAME_EXISTS',
          );
        }

        const branches = await tx.branch.findMany({
          where: {
            id: { in: input.branchIds },
            organizationId: auth.organizationId,
            isActive: true,
            deletedAt: null,
          },
          select: { id: true },
        });
        if (branches.length !== input.branchIds.length) {
          throw ApiError.validation(
            [{ field: 'branchIds', message: 'One or more branches are invalid, inactive, or deleted' }],
            'Invalid branch selection',
          );
        }

        const departmentCode = await departmentRepository.generateNextDepartmentCode(
          auth.organizationId,
          tx,
        );

        const department = await tx.department.create({
          data: {
            organizationId: auth.organizationId,
            departmentCode,
            departmentName: input.departmentName,
            description: input.description ?? null,
            isActive: true,
            createdBy: auth.userId,
          },
          select: { id: true },
        });

        const branchLinkByBranchId = new Map<string, string>();
        for (const branchId of input.branchIds) {
          const link = await tx.departmentBranch.create({
            data: {
              organizationId: auth.organizationId,
              departmentId: department.id,
              branchId,
              isActive: true,
              assignedBy: auth.userId,
            },
            select: { id: true },
          });
          branchLinkByBranchId.set(branchId, link.id);
        }

        if (input.heads && input.heads.length > 0) {
          const todayIso = getTodayIsoDateUtc();
          for (const head of input.heads) {
            const emp = await this.validateEligibleHeadEmployee(
              auth.organizationId,
              head.branchId,
              head.employeeProfileId,
              tx,
            );
            const departmentBranchId = branchLinkByBranchId.get(head.branchId)!;
            const headRow = await tx.departmentHeadAssignment.create({
              data: {
                organizationId: auth.organizationId,
                departmentBranchId,
                employeeProfileId: emp.id,
                assignedBy: auth.userId,
                effectiveFrom: parseIsoDateOnly(head.effectiveFrom ?? todayIso),
              },
              select: { id: true },
            });
            await auditService.record(
              {
                organizationId: auth.organizationId,
                actorId: auth.userId,
                action: 'DEPARTMENT_HEAD_ASSIGNED',
                entityType: 'DepartmentHeadAssignment',
                entityId: headRow.id,
                requestId: meta.requestId,
                ipAddress: meta.ipAddress,
                userAgent: meta.userAgent,
                metadata: {
                  departmentId: department.id,
                  branchId: head.branchId,
                  employeeProfileId: emp.id,
                  employeeCode: emp.employeeCode,
                },
              },
              tx,
            );
          }
        }

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'DEPARTMENT_CREATED',
            entityType: 'Department',
            entityId: department.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              departmentCode,
              departmentName: input.departmentName,
              branchIds: input.branchIds,
            },
          },
          tx,
        );

        return departmentRepository.findById(auth.organizationId, department.id, tx);
      });

      return mapDepartmentDto(created!, auth.isSuperAdmin ? null : input.branchIds, 0);
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'A department with this name already exists in the organization',
          'DEPARTMENT_NAME_EXISTS',
        );
      }
      throw err;
    }
  }

  public async listDepartments(auth: AdminAuthorizationContext, filters: DepartmentListFilters) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_DEPARTMENTS',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_DEPARTMENTS READ permission', 'FORBIDDEN');
    }
    if (filters.branchId && !scope.isSuperAdmin && !scope.branchIds.includes(filters.branchId)) {
      throw ApiError.forbidden(
        'You do not have HR_DEPARTMENTS READ permission for the requested branch',
        'FORBIDDEN',
      );
    }

    const visibleBranchIds = scope.isSuperAdmin ? null : scope.branchIds;
    const { records, totalRecords } = await departmentRepository.findManyScoped(
      auth.organizationId,
      filters,
      visibleBranchIds,
    );

    const counts = await departmentRepository.countActiveEmployeesByDepartment(
      auth.organizationId,
      records.map((r) => r.id),
      visibleBranchIds,
    );

    return {
      departments: records.map((r) =>
        mapDepartmentDto(r, visibleBranchIds, counts.get(r.id) ?? 0),
      ),
      pagination: {
        page: filters.page,
        limit: filters.limit,
        totalRecords,
        totalPages: Math.max(1, Math.ceil(totalRecords / filters.limit)),
      },
    };
  }

  public async getDepartmentById(auth: AdminAuthorizationContext, departmentId: string) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_DEPARTMENTS',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_DEPARTMENTS READ permission', 'FORBIDDEN');
    }

    const row = await departmentRepository.findById(auth.organizationId, departmentId);
    if (!row) {
      throw ApiError.notFound('Department not found', 'DEPARTMENT_NOT_FOUND');
    }

    if (!scope.isSuperAdmin) {
      const allowedSet = new Set(scope.branchIds);
      const hasVisible = row.branches.some((b) => allowedSet.has(b.branchId));
      if (!hasVisible) {
        throw ApiError.forbidden(
          'Department is outside your authorized branch scope',
          'FORBIDDEN',
        );
      }
    }

    const visibleBranchIds = scope.isSuperAdmin ? null : scope.branchIds;
    const counts = await departmentRepository.countActiveEmployeesByDepartment(
      auth.organizationId,
      [row.id],
      visibleBranchIds,
    );
    return mapDepartmentDto(row, visibleBranchIds, counts.get(row.id) ?? 0);
  }

  public async updateDepartment(
    auth: AdminAuthorizationContext,
    departmentId: string,
    input: UpdateDepartmentInput,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const locked = await departmentRepository.lockDepartmentForUpdate(
          auth.organizationId,
          departmentId,
          tx,
        );
        if (!locked) {
          throw ApiError.notFound('Department not found', 'DEPARTMENT_NOT_FOUND');
        }
        if (locked.deletedAt !== null) {
          throw ApiError.conflict('Cannot update a deleted department. Restore it first.', 'DEPARTMENT_DELETED');
        }

        await this.assertCoversAllDepartmentBranches(auth, departmentId, tx);

        if (input.departmentName !== undefined) {
          const dup = await departmentRepository.findDuplicateByName(
            auth.organizationId,
            input.departmentName,
            departmentId,
            tx,
          );
          if (dup) {
            throw ApiError.conflict(
              'A department with this name already exists in the organization',
              'DEPARTMENT_NAME_EXISTS',
            );
          }
        }

        await tx.department.update({
          where: { id: departmentId },
          data: {
            ...(input.departmentName !== undefined ? { departmentName: input.departmentName } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            updatedBy: auth.userId,
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'DEPARTMENT_UPDATED',
            entityType: 'Department',
            entityId: departmentId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              departmentCode: locked.departmentCode,
              changedFields: Object.keys(input),
            },
          },
          tx,
        );

        return departmentRepository.findById(auth.organizationId, departmentId, tx);
      });

      const counts = await departmentRepository.countActiveEmployeesByDepartment(
        auth.organizationId,
        [departmentId],
        null,
      );
      return mapDepartmentDto(updated!, null, counts.get(departmentId) ?? 0);
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'A department with this name already exists in the organization',
          'DEPARTMENT_NAME_EXISTS',
        );
      }
      throw err;
    }
  }

  public async updateDepartmentStatus(
    auth: AdminAuthorizationContext,
    departmentId: string,
    isActive: boolean,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);

    const updated = await prisma.$transaction(async (tx) => {
      const locked = await departmentRepository.lockDepartmentForUpdate(
        auth.organizationId,
        departmentId,
        tx,
      );
      if (!locked) {
        throw ApiError.notFound('Department not found', 'DEPARTMENT_NOT_FOUND');
      }
      if (locked.deletedAt !== null) {
        throw ApiError.conflict('Cannot change status of a deleted department', 'DEPARTMENT_DELETED');
      }

      await this.assertCoversAllDepartmentBranches(auth, departmentId, tx);

      if (!isActive && locked.isActive) {
        const deps = await departmentRepository.countActiveDependencies(
          auth.organizationId,
          departmentId,
          tx,
        );
        if (deps.activeEmployeeAssignments > 0 || deps.activeDesignations > 0) {
          throw ApiError.conflict(
            'Cannot deactivate department while active employee assignments or active designations exist',
            'DEPARTMENT_HAS_ACTIVE_DEPENDENCIES',
          );
        }
      }

      await tx.department.update({
        where: { id: departmentId },
        data: { isActive, updatedBy: auth.userId },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: isActive ? 'DEPARTMENT_ACTIVATED' : 'DEPARTMENT_DEACTIVATED',
          entityType: 'Department',
          entityId: departmentId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { departmentCode: locked.departmentCode, isActive },
        },
        tx,
      );

      return departmentRepository.findById(auth.organizationId, departmentId, tx);
    });

    const counts = await departmentRepository.countActiveEmployeesByDepartment(
      auth.organizationId,
      [departmentId],
      null,
    );
    return mapDepartmentDto(updated!, null, counts.get(departmentId) ?? 0);
  }

  public async deleteDepartment(
    auth: AdminAuthorizationContext,
    departmentId: string,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);

    await prisma.$transaction(async (tx) => {
      const locked = await departmentRepository.lockDepartmentForUpdate(
        auth.organizationId,
        departmentId,
        tx,
      );
      if (!locked) {
        throw ApiError.notFound('Department not found', 'DEPARTMENT_NOT_FOUND');
      }
      if (locked.deletedAt !== null) {
        throw ApiError.conflict('Department is already deleted', 'DEPARTMENT_ALREADY_DELETED');
      }

      await this.assertCoversAllDepartmentBranches(auth, departmentId, tx);

      const deps = await departmentRepository.countActiveDependencies(
        auth.organizationId,
        departmentId,
        tx,
      );
      if (deps.activeEmployeeAssignments > 0 || deps.activeDesignations > 0) {
        throw ApiError.conflict(
          'Cannot delete department while active employee assignments or active designations exist',
          'DEPARTMENT_HAS_ACTIVE_DEPENDENCIES',
        );
      }

      await tx.department.update({
        where: { id: departmentId },
        data: {
          isActive: false,
          deletedAt: new Date(),
          deletedBy: auth.userId,
          updatedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DEPARTMENT_DELETED',
          entityType: 'Department',
          entityId: departmentId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { departmentCode: locked.departmentCode },
        },
        tx,
      );
    });

    return { deleted: true, id: departmentId };
  }

  public async restoreDepartment(
    auth: AdminAuthorizationContext,
    departmentId: string,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);

    const restored = await prisma.$transaction(async (tx) => {
      const locked = await departmentRepository.lockDepartmentForUpdate(
        auth.organizationId,
        departmentId,
        tx,
      );
      if (!locked) {
        throw ApiError.notFound('Department not found', 'DEPARTMENT_NOT_FOUND');
      }
      if (locked.deletedAt === null) {
        throw ApiError.conflict('Department is not deleted', 'DEPARTMENT_NOT_DELETED');
      }

      await this.assertCoversAllDepartmentBranches(auth, departmentId, tx);

      const dup = await departmentRepository.findDuplicateByName(
        auth.organizationId,
        locked.departmentName,
        departmentId,
        tx,
      );
      if (dup) {
        throw ApiError.conflict(
          'Another active department already uses this name',
          'DEPARTMENT_NAME_EXISTS',
        );
      }

      await tx.department.update({
        where: { id: departmentId },
        data: {
          isActive: true,
          deletedAt: null,
          deletedBy: null,
          updatedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DEPARTMENT_RESTORED',
          entityType: 'Department',
          entityId: departmentId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { departmentCode: locked.departmentCode },
        },
        tx,
      );

      return departmentRepository.findById(auth.organizationId, departmentId, tx);
    });

    return mapDepartmentDto(restored!, null, 0);
  }

  public async assignBranches(
    auth: AdminAuthorizationContext,
    departmentId: string,
    branchIds: string[],
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);

    for (const branchId of branchIds) {
      await hrmsAccessService.assertHrmsBranchScope(
        auth,
        'HR_DEPARTMENTS',
        'WRITE',
        branchId,
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const locked = await departmentRepository.lockDepartmentForUpdate(
        auth.organizationId,
        departmentId,
        tx,
      );
      if (!locked || locked.deletedAt !== null) {
        throw ApiError.notFound('Department not found', 'DEPARTMENT_NOT_FOUND');
      }

      for (const branchId of branchIds) {
        const existing = await tx.departmentBranch.findUnique({
          where: { departmentId_branchId: { departmentId, branchId } },
        });
        if (existing) {
          if (!existing.isActive) {
            await tx.departmentBranch.update({
              where: { id: existing.id },
              data: { isActive: true, assignedBy: auth.userId },
            });
          }
        } else {
          await tx.departmentBranch.create({
            data: {
              organizationId: auth.organizationId,
              departmentId,
              branchId,
              isActive: true,
              assignedBy: auth.userId,
            },
          });
        }

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'DEPARTMENT_BRANCH_ASSIGNED',
            entityType: 'Department',
            entityId: departmentId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { departmentCode: locked.departmentCode, branchId },
          },
          tx,
        );
      }

      return departmentRepository.findById(auth.organizationId, departmentId, tx);
    });

    const visible = auth.isSuperAdmin
      ? null
      : (await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_DEPARTMENTS', 'READ'))
          .branchIds;
    const counts = await departmentRepository.countActiveEmployeesByDepartment(
      auth.organizationId,
      [departmentId],
      visible,
    );
    return mapDepartmentDto(updated!, visible, counts.get(departmentId) ?? 0);
  }

  public async removeBranch(
    auth: AdminAuthorizationContext,
    departmentId: string,
    branchId: string,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_DEPARTMENTS',
      'WRITE',
      branchId,
    );

    await prisma.$transaction(async (tx) => {
      const locked = await departmentRepository.lockDepartmentForUpdate(
        auth.organizationId,
        departmentId,
        tx,
      );
      if (!locked || locked.deletedAt !== null) {
        throw ApiError.notFound('Department not found', 'DEPARTMENT_NOT_FOUND');
      }

      const link = await tx.departmentBranch.findUnique({
        where: { departmentId_branchId: { departmentId, branchId } },
      });
      if (!link || !link.isActive) {
        throw ApiError.notFound(
          'Department is not active in the specified branch',
          'DEPARTMENT_BRANCH_NOT_FOUND',
        );
      }

      const today = parseIsoDateOnly(getTodayIsoDateUtc());
      const activeEmpCount = await tx.employeeDepartmentAssignment.count({
        where: {
          organizationId: auth.organizationId,
          departmentId,
          branchId,
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
        },
      });
      if (activeEmpCount > 0) {
        throw ApiError.conflict(
          'Cannot remove branch from department while active employee assignments exist in this branch',
          'DEPARTMENT_BRANCH_HAS_ACTIVE_EMPLOYEES',
        );
      }

      const activeHead = await tx.departmentHeadAssignment.findFirst({
        where: { departmentBranchId: link.id, effectiveTo: null },
      });
      if (activeHead) {
        const effFromIso = formatDateOnly(activeHead.effectiveFrom);
        const todayIso = getTodayIsoDateUtc();
        const closeIso = effFromIso < todayIso ? getPreviousIsoDate(todayIso) : effFromIso;
        await tx.departmentHeadAssignment.update({
          where: { id: activeHead.id },
          data: { effectiveTo: parseIsoDateOnly(closeIso) },
        });
      }

      await tx.departmentBranch.update({
        where: { id: link.id },
        data: { isActive: false },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DEPARTMENT_BRANCH_REMOVED',
          entityType: 'Department',
          entityId: departmentId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { departmentCode: locked.departmentCode, branchId },
        },
        tx,
      );
    });

    return { removed: true, departmentId, branchId };
  }

  public async setDepartmentHead(
    auth: AdminAuthorizationContext,
    departmentId: string,
    branchId: string,
    employeeProfileId: string,
    effectiveFrom: string | undefined,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_DEPARTMENTS',
      'WRITE',
      branchId,
    );

    const effFromIso = effectiveFrom ?? getTodayIsoDateUtc();

    const updated = await prisma.$transaction(async (tx) => {
      const locked = await departmentRepository.lockDepartmentForUpdate(
        auth.organizationId,
        departmentId,
        tx,
      );
      if (!locked || locked.deletedAt !== null) {
        throw ApiError.notFound('Department not found', 'DEPARTMENT_NOT_FOUND');
      }
      if (!locked.isActive) {
        throw ApiError.conflict(
          'Cannot assign a Department Head to an inactive department',
          'DEPARTMENT_INACTIVE',
        );
      }

      const link = await tx.departmentBranch.findUnique({
        where: { departmentId_branchId: { departmentId, branchId } },
      });
      if (!link || !link.isActive) {
        throw ApiError.notFound(
          'Department is not active in the specified branch',
          'DEPARTMENT_BRANCH_NOT_FOUND',
        );
      }

      const emp = await this.validateEligibleHeadEmployee(
        auth.organizationId,
        branchId,
        employeeProfileId,
        tx,
      );

      // Lock department_branch row to serialize head replacements
      await tx.$queryRaw`
        SELECT "id" FROM "department_branches" WHERE "id" = ${link.id}::uuid FOR UPDATE
      `;

      const existingHead = await tx.departmentHeadAssignment.findFirst({
        where: { departmentBranchId: link.id, effectiveTo: null },
      });

      if (existingHead) {
        if (existingHead.employeeProfileId === emp.id) {
          return departmentRepository.findById(auth.organizationId, departmentId, tx);
        }
        const existingFromIso = formatDateOnly(existingHead.effectiveFrom);
        const closeIso = existingFromIso < effFromIso ? getPreviousIsoDate(effFromIso) : existingFromIso;
        await tx.departmentHeadAssignment.update({
          where: { id: existingHead.id },
          data: { effectiveTo: parseIsoDateOnly(closeIso) },
        });
      }

      const createdHead = await tx.departmentHeadAssignment.create({
        data: {
          organizationId: auth.organizationId,
          departmentBranchId: link.id,
          employeeProfileId: emp.id,
          assignedBy: auth.userId,
          effectiveFrom: parseIsoDateOnly(effFromIso),
        },
        select: { id: true },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DEPARTMENT_HEAD_ASSIGNED',
          entityType: 'DepartmentHeadAssignment',
          entityId: createdHead.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            departmentId,
            branchId,
            employeeProfileId: emp.id,
            employeeCode: emp.employeeCode,
            replacedPreviousHeadId: existingHead?.employeeProfileId ?? null,
            effectiveFrom: effFromIso,
          },
        },
        tx,
      );

      return departmentRepository.findById(auth.organizationId, departmentId, tx);
    });

    const visible = auth.isSuperAdmin
      ? null
      : (await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_DEPARTMENTS', 'READ'))
          .branchIds;
    const counts = await departmentRepository.countActiveEmployeesByDepartment(
      auth.organizationId,
      [departmentId],
      visible,
    );
    return mapDepartmentDto(updated!, visible, counts.get(departmentId) ?? 0);
  }

  public async removeDepartmentHead(
    auth: AdminAuthorizationContext,
    departmentId: string,
    branchId: string,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_DEPARTMENTS',
      'WRITE',
      branchId,
    );

    await prisma.$transaction(async (tx) => {
      const link = await tx.departmentBranch.findUnique({
        where: { departmentId_branchId: { departmentId, branchId } },
      });
      if (!link || link.organizationId !== auth.organizationId) {
        throw ApiError.notFound(
          'Department branch association not found',
          'DEPARTMENT_BRANCH_NOT_FOUND',
        );
      }

      const existingHead = await tx.departmentHeadAssignment.findFirst({
        where: { departmentBranchId: link.id, effectiveTo: null },
      });
      if (!existingHead) {
        throw ApiError.notFound(
          'No active Department Head assigned for this department and branch',
          'DEPARTMENT_HEAD_NOT_FOUND',
        );
      }

      const existingFromIso = formatDateOnly(existingHead.effectiveFrom);
      const todayIso = getTodayIsoDateUtc();
      const closeIso = existingFromIso < todayIso ? getPreviousIsoDate(todayIso) : existingFromIso;

      await tx.departmentHeadAssignment.update({
        where: { id: existingHead.id },
        data: { effectiveTo: parseIsoDateOnly(closeIso) },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DEPARTMENT_HEAD_REMOVED',
          entityType: 'DepartmentHeadAssignment',
          entityId: existingHead.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            departmentId,
            branchId,
            employeeProfileId: existingHead.employeeProfileId,
            effectiveTo: closeIso,
          },
        },
        tx,
      );
    });

    return { removed: true, departmentId, branchId };
  }

  public async listDepartmentEmployees(
    auth: AdminAuthorizationContext,
    departmentId: string,
    query: { page: number; limit: number; branchId?: string; search?: string },
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_DEPARTMENTS',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_DEPARTMENTS READ permission', 'FORBIDDEN');
    }
    if (query.branchId && !scope.isSuperAdmin && !scope.branchIds.includes(query.branchId)) {
      throw ApiError.forbidden('Requested branch is outside your authorized scope', 'FORBIDDEN');
    }

    const dept = await prisma.department.findFirst({
      where: { id: departmentId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!dept) {
      throw ApiError.notFound('Department not found', 'DEPARTMENT_NOT_FOUND');
    }

    const today = parseIsoDateOnly(getTodayIsoDateUtc());
    const where = {
      organizationId: auth.organizationId,
      departmentId,
      ...(query.branchId
        ? { branchId: query.branchId }
        : scope.isSuperAdmin
          ? {}
          : { branchId: { in: scope.branchIds } }),
      branch: { isActive: true, deletedAt: null },
      effectiveFrom: { lte: today },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
      ...(query.search
        ? {
            employeeProfile: {
              OR: [
                { employeeCode: { contains: query.search, mode: 'insensitive' as const } },
                { user: { fullName: { contains: query.search, mode: 'insensitive' as const } } },
              ],
            },
          }
        : {}),
    };

    const skip = (query.page - 1) * query.limit;
    const rows = await prisma.employeeDepartmentAssignment.findMany({
      where,
      skip,
      take: query.limit,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: {
        id: true,
        isPrimary: true,
        effectiveFrom: true,
        effectiveTo: true,
        branch: { select: { id: true, branchCode: true, branchName: true } },
        designation: { select: { id: true, designationCode: true, designationName: true } },
        employeeProfile: {
          select: {
            id: true,
            employeeCode: true,
            user: { select: { fullName: true, email: true, isActive: true } },
          },
        },
      },
    });
    const totalRecords = await prisma.employeeDepartmentAssignment.count({ where });

    return {
      employees: rows.map((r) => ({
        assignmentId: r.id,
        employeeId: r.employeeProfile.id,
        employeeCode: r.employeeProfile.employeeCode,
        fullName: r.employeeProfile.user.fullName,
        email: r.employeeProfile.user.email,
        isActive: r.employeeProfile.user.isActive,
        branchId: r.branch.id,
        branchCode: r.branch.branchCode,
        branchName: r.branch.branchName,
        designationId: r.designation.id,
        designationCode: r.designation.designationCode,
        designationName: r.designation.designationName,
        isPrimary: r.isPrimary,
        effectiveFrom: formatDateOnly(r.effectiveFrom),
        effectiveTo: r.effectiveTo ? formatDateOnly(r.effectiveTo) : null,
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

export const departmentService = new DepartmentService();
