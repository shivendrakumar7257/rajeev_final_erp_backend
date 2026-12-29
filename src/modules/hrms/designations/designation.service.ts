import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import {
  formatDateOnly,
  getTodayIsoDateUtc,
  isPrismaUniqueError,
  parseIsoDateOnly,
} from '../hrms.constants.js';
import {
  type DesignationDetailRow,
  type DesignationListFilters,
  designationRepository,
} from './designation.repository.js';

export interface CreateDesignationInput {
  designationName: string;
  departmentId: string;
  description?: string | null;
}

export interface UpdateDesignationInput {
  designationName?: string;
  description?: string | null;
}

function mapDesignationDto(row: DesignationDetailRow, employeeCount: number) {
  return {
    id: row.id,
    designationCode: row.designationCode,
    designationName: row.designationName,
    description: row.description,
    departmentId: row.departmentId,
    department: {
      id: row.department.id,
      departmentCode: row.department.departmentCode,
      departmentName: row.department.departmentName,
      isActive: row.department.isActive,
    },
    isActive: row.isActive,
    isDeleted: row.deletedAt !== null,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    employeeCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class DesignationService {
  private async assertCoversDepartmentWriteScope(
    auth: AdminAuthorizationContext,
    departmentId: string,
    tx: PrismaDbClient,
  ): Promise<void> {
    if (auth.isSuperAdmin) return;

    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_DESIGNATIONS',
      'WRITE',
      tx,
    );
    if (scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_DESIGNATIONS WRITE permission', 'FORBIDDEN');
    }

    const deptBranches = await tx.departmentBranch.findMany({
      where: {
        organizationId: auth.organizationId,
        departmentId,
        isActive: true,
        branch: { isActive: true, deletedAt: null },
      },
      select: { branchId: true },
    });

    const allowedSet = new Set(scope.branchIds);
    const hasUnauthorized = deptBranches.some((db) => !allowedSet.has(db.branchId));
    if (deptBranches.length === 0 || hasUnauthorized) {
      throw ApiError.forbidden(
        'Cannot manage designations for a department spanning branches outside your authorized HR_DESIGNATIONS WRITE scope',
        'SHARED_DEPARTMENT_FORBIDDEN',
      );
    }
  }

  public async createDesignation(
    auth: AdminAuthorizationContext,
    input: CreateDesignationInput,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);

    try {
      const created = await prisma.$transaction(async (tx) => {
        const dept = await tx.department.findFirst({
          where: { id: input.departmentId, organizationId: auth.organizationId },
          select: { id: true, departmentName: true, isActive: true, deletedAt: true },
        });
        if (!dept || dept.deletedAt !== null) {
          throw ApiError.notFound('Department not found in organization', 'DEPARTMENT_NOT_FOUND');
        }
        if (!dept.isActive) {
          throw ApiError.conflict(
            'Cannot create a designation under an inactive department',
            'DEPARTMENT_INACTIVE',
          );
        }

        await this.assertCoversDepartmentWriteScope(auth, dept.id, tx);

        const dup = await designationRepository.findDuplicateByNameInDepartment(
          auth.organizationId,
          dept.id,
          input.designationName,
          undefined,
          tx,
        );
        if (dup) {
          throw ApiError.conflict(
            'A designation with this name already exists in the selected department',
            'DESIGNATION_NAME_EXISTS',
          );
        }

        const designationCode = await designationRepository.generateNextDesignationCode(
          auth.organizationId,
          tx,
        );

        const designation = await tx.designation.create({
          data: {
            organizationId: auth.organizationId,
            departmentId: dept.id,
            designationCode,
            designationName: input.designationName,
            description: input.description ?? null,
            isActive: true,
            createdBy: auth.userId,
          },
          select: { id: true },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'DESIGNATION_CREATED',
            entityType: 'Designation',
            entityId: designation.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              designationCode,
              designationName: input.designationName,
              departmentId: dept.id,
            },
          },
          tx,
        );

        return designationRepository.findById(auth.organizationId, designation.id, tx);
      });

      return mapDesignationDto(created!, 0);
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'A designation with this name already exists in the selected department',
          'DESIGNATION_NAME_EXISTS',
        );
      }
      throw err;
    }
  }

  public async listDesignations(auth: AdminAuthorizationContext, filters: DesignationListFilters) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_DESIGNATIONS',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_DESIGNATIONS READ permission', 'FORBIDDEN');
    }
    if (filters.branchId && !scope.isSuperAdmin && !scope.branchIds.includes(filters.branchId)) {
      throw ApiError.forbidden(
        'You do not have HR_DESIGNATIONS READ permission for the requested branch',
        'FORBIDDEN',
      );
    }

    const visibleBranchIds = scope.isSuperAdmin ? null : scope.branchIds;
    const { records, totalRecords } = await designationRepository.findManyScoped(
      auth.organizationId,
      filters,
      visibleBranchIds,
    );
    const counts = await designationRepository.countActiveEmployeesByDesignation(
      auth.organizationId,
      records.map((r) => r.id),
      visibleBranchIds,
    );

    return {
      designations: records.map((r) => mapDesignationDto(r, counts.get(r.id) ?? 0)),
      pagination: {
        page: filters.page,
        limit: filters.limit,
        totalRecords,
        totalPages: Math.max(1, Math.ceil(totalRecords / filters.limit)),
      },
    };
  }

  public async getDesignationById(auth: AdminAuthorizationContext, designationId: string) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_DESIGNATIONS',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_DESIGNATIONS READ permission', 'FORBIDDEN');
    }

    const row = await designationRepository.findById(auth.organizationId, designationId);
    if (!row) {
      throw ApiError.notFound('Designation not found', 'DESIGNATION_NOT_FOUND');
    }

    if (!scope.isSuperAdmin) {
      const allowedSet = new Set(scope.branchIds);
      const visible = row.department.branches.some((b) => allowedSet.has(b.branchId));
      if (!visible) {
        throw ApiError.forbidden(
          'Designation is outside your authorized branch scope',
          'FORBIDDEN',
        );
      }
    }

    const visibleBranchIds = scope.isSuperAdmin ? null : scope.branchIds;
    const counts = await designationRepository.countActiveEmployeesByDesignation(
      auth.organizationId,
      [row.id],
      visibleBranchIds,
    );
    return mapDesignationDto(row, counts.get(row.id) ?? 0);
  }

  public async updateDesignation(
    auth: AdminAuthorizationContext,
    designationId: string,
    input: UpdateDesignationInput,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const locked = await designationRepository.lockDesignationForUpdate(
          auth.organizationId,
          designationId,
          tx,
        );
        if (!locked) {
          throw ApiError.notFound('Designation not found', 'DESIGNATION_NOT_FOUND');
        }
        if (locked.deletedAt !== null) {
          throw ApiError.conflict(
            'Cannot update a deleted designation. Restore it first.',
            'DESIGNATION_DELETED',
          );
        }

        await this.assertCoversDepartmentWriteScope(auth, locked.departmentId, tx);

        if (input.designationName !== undefined) {
          const dup = await designationRepository.findDuplicateByNameInDepartment(
            auth.organizationId,
            locked.departmentId,
            input.designationName,
            designationId,
            tx,
          );
          if (dup) {
            throw ApiError.conflict(
              'A designation with this name already exists in the department',
              'DESIGNATION_NAME_EXISTS',
            );
          }
        }

        await tx.designation.update({
          where: { id: designationId },
          data: {
            ...(input.designationName !== undefined ? { designationName: input.designationName } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            updatedBy: auth.userId,
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'DESIGNATION_UPDATED',
            entityType: 'Designation',
            entityId: designationId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              designationCode: locked.designationCode,
              changedFields: Object.keys(input),
            },
          },
          tx,
        );

        return designationRepository.findById(auth.organizationId, designationId, tx);
      });

      const counts = await designationRepository.countActiveEmployeesByDesignation(
        auth.organizationId,
        [designationId],
        null,
      );
      return mapDesignationDto(updated!, counts.get(designationId) ?? 0);
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'A designation with this name already exists in the department',
          'DESIGNATION_NAME_EXISTS',
        );
      }
      throw err;
    }
  }

  public async updateDesignationStatus(
    auth: AdminAuthorizationContext,
    designationId: string,
    isActive: boolean,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);

    const updated = await prisma.$transaction(async (tx) => {
      const locked = await designationRepository.lockDesignationForUpdate(
        auth.organizationId,
        designationId,
        tx,
      );
      if (!locked) {
        throw ApiError.notFound('Designation not found', 'DESIGNATION_NOT_FOUND');
      }
      if (locked.deletedAt !== null) {
        throw ApiError.conflict('Cannot change status of a deleted designation', 'DESIGNATION_DELETED');
      }

      await this.assertCoversDepartmentWriteScope(auth, locked.departmentId, tx);

      if (!isActive && locked.isActive) {
        const activeAssignments = await designationRepository.countActiveAssignments(
          auth.organizationId,
          designationId,
          tx,
        );
        if (activeAssignments > 0) {
          throw ApiError.conflict(
            'Cannot deactivate designation while active employee assignments exist',
            'DESIGNATION_HAS_ACTIVE_EMPLOYEES',
          );
        }
      }

      await tx.designation.update({
        where: { id: designationId },
        data: { isActive, updatedBy: auth.userId },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: isActive ? 'DESIGNATION_ACTIVATED' : 'DESIGNATION_DEACTIVATED',
          entityType: 'Designation',
          entityId: designationId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { designationCode: locked.designationCode, isActive },
        },
        tx,
      );

      return designationRepository.findById(auth.organizationId, designationId, tx);
    });

    const counts = await designationRepository.countActiveEmployeesByDesignation(
      auth.organizationId,
      [designationId],
      null,
    );
    return mapDesignationDto(updated!, counts.get(designationId) ?? 0);
  }

  public async deleteDesignation(
    auth: AdminAuthorizationContext,
    designationId: string,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);

    await prisma.$transaction(async (tx) => {
      const locked = await designationRepository.lockDesignationForUpdate(
        auth.organizationId,
        designationId,
        tx,
      );
      if (!locked) {
        throw ApiError.notFound('Designation not found', 'DESIGNATION_NOT_FOUND');
      }
      if (locked.deletedAt !== null) {
        throw ApiError.conflict('Designation is already deleted', 'DESIGNATION_ALREADY_DELETED');
      }

      await this.assertCoversDepartmentWriteScope(auth, locked.departmentId, tx);

      const activeAssignments = await designationRepository.countActiveAssignments(
        auth.organizationId,
        designationId,
        tx,
      );
      if (activeAssignments > 0) {
        throw ApiError.conflict(
          'Cannot delete designation while active employee assignments exist',
          'DESIGNATION_HAS_ACTIVE_EMPLOYEES',
        );
      }

      await tx.designation.update({
        where: { id: designationId },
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
          action: 'DESIGNATION_DELETED',
          entityType: 'Designation',
          entityId: designationId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { designationCode: locked.designationCode },
        },
        tx,
      );
    });

    return { deleted: true, id: designationId };
  }

  public async restoreDesignation(
    auth: AdminAuthorizationContext,
    designationId: string,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);

    const restored = await prisma.$transaction(async (tx) => {
      const locked = await designationRepository.lockDesignationForUpdate(
        auth.organizationId,
        designationId,
        tx,
      );
      if (!locked) {
        throw ApiError.notFound('Designation not found', 'DESIGNATION_NOT_FOUND');
      }
      if (locked.deletedAt === null) {
        throw ApiError.conflict('Designation is not deleted', 'DESIGNATION_NOT_DELETED');
      }

      await this.assertCoversDepartmentWriteScope(auth, locked.departmentId, tx);

      const dup = await designationRepository.findDuplicateByNameInDepartment(
        auth.organizationId,
        locked.departmentId,
        locked.designationName,
        designationId,
        tx,
      );
      if (dup) {
        throw ApiError.conflict(
          'Another active designation already uses this name in the department',
          'DESIGNATION_NAME_EXISTS',
        );
      }

      await tx.designation.update({
        where: { id: designationId },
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
          action: 'DESIGNATION_RESTORED',
          entityType: 'Designation',
          entityId: designationId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { designationCode: locked.designationCode },
        },
        tx,
      );

      return designationRepository.findById(auth.organizationId, designationId, tx);
    });

    return mapDesignationDto(restored!, 0);
  }

  public async listDesignationEmployees(
    auth: AdminAuthorizationContext,
    designationId: string,
    query: { page: number; limit: number; branchId?: string; search?: string },
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_DESIGNATIONS',
      'READ',
    );
    if (!scope.isSuperAdmin && scope.branchIds.length === 0) {
      throw ApiError.forbidden('You do not have HR_DESIGNATIONS READ permission', 'FORBIDDEN');
    }
    if (query.branchId && !scope.isSuperAdmin && !scope.branchIds.includes(query.branchId)) {
      throw ApiError.forbidden('Requested branch is outside your authorized scope', 'FORBIDDEN');
    }

    const desig = await prisma.designation.findFirst({
      where: { id: designationId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!desig) {
      throw ApiError.notFound('Designation not found', 'DESIGNATION_NOT_FOUND');
    }

    const today = parseIsoDateOnly(getTodayIsoDateUtc());
    const where = {
      organizationId: auth.organizationId,
      designationId,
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
        department: { select: { id: true, departmentCode: true, departmentName: true } },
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
        departmentId: r.department.id,
        departmentCode: r.department.departmentCode,
        departmentName: r.department.departmentName,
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

export const designationService = new DesignationService();
