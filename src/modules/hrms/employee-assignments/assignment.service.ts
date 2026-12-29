import type { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import {
  formatDateOnly,
  getTodayIsoDateUtc,
  isPgErrorCode,
  isPrismaUniqueError,
  parseIsoDateOnly,
} from '../hrms.constants.js';

export const EMP_DEPT_ASSIGNMENT_INCLUDE = {
  branch: {
    select: { id: true, branchCode: true, branchName: true, isActive: true, deletedAt: true },
  },
  department: {
    select: { id: true, departmentCode: true, departmentName: true, isActive: true, deletedAt: true },
  },
  designation: {
    select: { id: true, designationCode: true, designationName: true, isActive: true, deletedAt: true },
  },
} satisfies Prisma.EmployeeDepartmentAssignmentInclude;

export type EmpDeptAssignmentRow = Prisma.EmployeeDepartmentAssignmentGetPayload<{
  include: typeof EMP_DEPT_ASSIGNMENT_INCLUDE;
}>;

export interface CreateEmployeeDeptAssignmentInput {
  branchId: string;
  departmentId: string;
  designationId: string;
  isPrimary: boolean;
  effectiveFrom: string;
  effectiveTo?: string | null;
}

export interface UpdateEmployeeDeptAssignmentInput {
  designationId?: string;
  isPrimary?: boolean;
  effectiveTo?: string | null;
}

function mapAssignmentDto(row: EmpDeptAssignmentRow) {
  return {
    id: row.id,
    employeeProfileId: row.employeeProfileId,
    branchId: row.branchId,
    branchCode: row.branch.branchCode,
    branchName: row.branch.branchName,
    departmentId: row.departmentId,
    departmentCode: row.department.departmentCode,
    departmentName: row.department.departmentName,
    designationId: row.designationId,
    designationCode: row.designation.designationCode,
    designationName: row.designation.designationName,
    isPrimary: row.isPrimary,
    effectiveFrom: formatDateOnly(row.effectiveFrom),
    effectiveTo: row.effectiveTo ? formatDateOnly(row.effectiveTo) : null,
    assignedBy: row.assignedBy,
    updatedBy: row.updatedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function handleOverlapConstraintError(err: unknown): never {
  if (isPgErrorCode(err, '23P01') || isPrismaUniqueError(err)) {
    const message = err instanceof Error ? err.message : '';
    if (message.toLowerCase().includes('primary')) {
      throw ApiError.conflict(
        'Overlapping primary department assignment is not allowed for the same employee',
        'PRIMARY_ASSIGNMENT_OVERLAP',
      );
    }
    throw ApiError.conflict(
      'An overlapping duplicate department and designation assignment already exists for this employee',
      'DUPLICATE_DEPARTMENT_ASSIGNMENT',
    );
  }
  throw err;
}

export class EmployeeDepartmentAssignmentService {
  /**
   * Reusable helper to validate and insert a department/designation assignment inside an existing tx.
   * Also used by Phase 6 backward-compatible employee creation.
   */
  public async validateAndCreateInTx(
    tx: PrismaDbClient,
    params: {
      organizationId: string;
      actorUserId: string;
      employeeProfileId: string;
      employeeCode?: string;
      input: CreateEmployeeDeptAssignmentInput;
      meta: RequestAuditMeta;
      requireExistingBranchLink?: boolean;
    },
  ) {
    const { organizationId, actorUserId, employeeProfileId, input, meta } = params;

    const branch = await tx.branch.findFirst({
      where: {
        id: input.branchId,
        organizationId,
        isActive: true,
        deletedAt: null,
      },
      select: { id: true, branchCode: true },
    });
    if (!branch) {
      throw ApiError.validation(
        [{ field: 'branchId', message: 'Selected branch is invalid, inactive, or deleted' }],
        'Invalid branch selection',
      );
    }

    if (params.requireExistingBranchLink !== false) {
      const moduleLink = await tx.employeeModuleAssignment.findFirst({
        where: {
          organizationId,
          employeeProfileId,
          branchId: input.branchId,
          revokedAt: null,
          branch: { isActive: true, deletedAt: null },
        },
        select: { id: true },
      });
      if (!moduleLink) {
        throw ApiError.validation(
          [
            {
              field: 'branchId',
              message: 'Employee does not have an active assignment in the selected branch',
            },
          ],
          'Invalid employee branch relationship',
        );
      }
    }

    const department = await tx.department.findFirst({
      where: {
        id: input.departmentId,
        organizationId,
        deletedAt: null,
        isActive: true,
      },
      select: { id: true, departmentCode: true },
    });
    if (!department) {
      throw ApiError.validation(
        [{ field: 'departmentId', message: 'Department not found or inactive in organization' }],
        'Invalid department selection',
      );
    }

    const deptBranch = await tx.departmentBranch.findUnique({
      where: {
        departmentId_branchId: {
          departmentId: input.departmentId,
          branchId: input.branchId,
        },
      },
      select: { id: true, isActive: true },
    });
    if (!deptBranch || !deptBranch.isActive) {
      throw ApiError.validation(
        [
          {
            field: 'departmentId',
            message: 'Selected department is not active in the selected branch',
          },
        ],
        'Department unavailable in branch',
      );
    }

    const designation = await tx.designation.findFirst({
      where: {
        id: input.designationId,
        organizationId,
        deletedAt: null,
        isActive: true,
      },
      select: { id: true, departmentId: true, designationCode: true },
    });
    if (!designation) {
      throw ApiError.validation(
        [{ field: 'designationId', message: 'Designation not found or inactive in organization' }],
        'Invalid designation selection',
      );
    }
    if (designation.departmentId !== input.departmentId) {
      throw ApiError.validation(
        [
          {
            field: 'designationId',
            message: 'Selected designation does not belong to the specified department',
          },
        ],
        'Mismatched designation and department',
      );
    }

    // Proactive overlap checks inside transaction (DB trigger remains authoritative safety net)
    const effFromDate = parseIsoDateOnly(input.effectiveFrom);
    const effToDate = input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null;

    const dupOverlap = await tx.employeeDepartmentAssignment.findFirst({
      where: {
        employeeProfileId,
        branchId: input.branchId,
        departmentId: input.departmentId,
        designationId: input.designationId,
        ...(effToDate ? { effectiveFrom: { lte: effToDate } } : {}),
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: effFromDate } }],
      },
      select: { id: true },
    });
    if (dupOverlap) {
      throw ApiError.conflict(
        'An overlapping duplicate department and designation assignment already exists for this employee',
        'DUPLICATE_DEPARTMENT_ASSIGNMENT',
      );
    }

    if (input.isPrimary) {
      const primaryOverlap = await tx.employeeDepartmentAssignment.findFirst({
        where: {
          employeeProfileId,
          isPrimary: true,
          ...(effToDate ? { effectiveFrom: { lte: effToDate } } : {}),
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: effFromDate } }],
        },
        select: { id: true },
      });
      if (primaryOverlap) {
        throw ApiError.conflict(
          'Overlapping primary department assignment is not allowed for the same employee',
          'PRIMARY_ASSIGNMENT_OVERLAP',
        );
      }
    }

    const created = await tx.employeeDepartmentAssignment.create({
      data: {
        organizationId,
        employeeProfileId,
        branchId: input.branchId,
        departmentId: input.departmentId,
        designationId: input.designationId,
        isPrimary: input.isPrimary,
        effectiveFrom: effFromDate,
        effectiveTo: effToDate,
        assignedBy: actorUserId,
      },
      include: EMP_DEPT_ASSIGNMENT_INCLUDE,
    });

    await auditService.record(
      {
        organizationId,
        actorId: actorUserId,
        action: 'EMPLOYEE_DEPARTMENT_ASSIGNED',
        entityType: 'EmployeeDepartmentAssignment',
        entityId: created.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          employeeProfileId,
          ...(params.employeeCode ? { employeeCode: params.employeeCode } : {}),
          branchId: input.branchId,
          departmentId: input.departmentId,
          designationId: input.designationId,
          isPrimary: input.isPrimary,
          effectiveFrom: input.effectiveFrom,
          effectiveTo: input.effectiveTo ?? null,
        },
      },
      tx,
    );

    return created;
  }

  public async createAssignment(
    auth: AdminAuthorizationContext,
    employeeId: string,
    input: CreateEmployeeDeptAssignmentInput,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.assertHrmsBranchScope(
      auth,
      'HR_EMPLOYEE_ASSIGNMENTS',
      'WRITE',
      input.branchId,
    );

    try {
      const created = await prisma.$transaction(async (tx) => {
        const empRows = await tx.$queryRaw<Array<{ id: string; employee_code: string }>>`
          SELECT "id", "employee_code"
          FROM "employee_profiles"
          WHERE "id" = ${employeeId}::uuid
            AND "organization_id" = ${auth.organizationId}::uuid
          FOR UPDATE
        `;
        const emp = empRows[0];
        if (!emp) {
          throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
        }

        return this.validateAndCreateInTx(tx, {
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          employeeProfileId: emp.id,
          employeeCode: emp.employee_code,
          input,
          meta,
          requireExistingBranchLink: true,
        });
      });

      return mapAssignmentDto(created);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      handleOverlapConstraintError(err);
    }
  }

  public async listAssignments(
    auth: AdminAuthorizationContext,
    employeeId: string,
    includeHistory: boolean,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);

    const emp = await prisma.employeeProfile.findFirst({
      where: { id: employeeId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!emp) {
      throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    }

    let visibleBranchIds: string[] | null = null;
    if (!auth.isSuperAdmin) {
      const dirScope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_EMPLOYEE_DIRECTORY',
        'READ',
      );
      const assignScope = await hrmsAccessService.getAccessibleHrBranches(
        auth.userId,
        'HR_EMPLOYEE_ASSIGNMENTS',
        'READ',
      );
      const merged = Array.from(new Set([...dirScope.branchIds, ...assignScope.branchIds]));
      if (merged.length === 0) {
        throw ApiError.forbidden(
          'You do not have permission to view employee department assignments',
          'FORBIDDEN',
        );
      }
      visibleBranchIds = merged;
    }

    const today = parseIsoDateOnly(getTodayIsoDateUtc());
    const rows = await prisma.employeeDepartmentAssignment.findMany({
      where: {
        organizationId: auth.organizationId,
        employeeProfileId: employeeId,
        ...(visibleBranchIds !== null ? { branchId: { in: visibleBranchIds } } : {}),
        ...(includeHistory
          ? {}
          : {
              effectiveFrom: { lte: today },
              OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
            }),
      },
      orderBy: [{ isPrimary: 'desc' }, { effectiveFrom: 'desc' }, { createdAt: 'desc' }],
      include: EMP_DEPT_ASSIGNMENT_INCLUDE,
    });

    return {
      assignments: rows.map(mapAssignmentDto),
    };
  }

  public async updateAssignment(
    auth: AdminAuthorizationContext,
    employeeId: string,
    assignmentId: string,
    input: UpdateEmployeeDeptAssignmentInput,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const empRows = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "employee_profiles"
          WHERE "id" = ${employeeId}::uuid
            AND "organization_id" = ${auth.organizationId}::uuid
          FOR UPDATE
        `;
        if (!empRows[0]) {
          throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
        }

        const existing = await tx.employeeDepartmentAssignment.findFirst({
          where: {
            id: assignmentId,
            employeeProfileId: employeeId,
            organizationId: auth.organizationId,
          },
        });
        if (!existing) {
          throw ApiError.notFound(
            'Employee department assignment not found',
            'ASSIGNMENT_NOT_FOUND',
          );
        }

        await hrmsAccessService.assertHrmsBranchScope(
          auth,
          'HR_EMPLOYEE_ASSIGNMENTS',
          'WRITE',
          existing.branchId,
          tx,
        );

        if (input.designationId !== undefined) {
          const desig = await tx.designation.findFirst({
            where: {
              id: input.designationId,
              organizationId: auth.organizationId,
              deletedAt: null,
              isActive: true,
            },
            select: { id: true, departmentId: true },
          });
          if (!desig) {
            throw ApiError.validation(
              [{ field: 'designationId', message: 'Designation not found or inactive' }],
              'Invalid designation',
            );
          }
          if (desig.departmentId !== existing.departmentId) {
            throw ApiError.validation(
              [
                {
                  field: 'designationId',
                  message: 'Designation does not belong to the assignment department',
                },
              ],
              'Mismatched designation and department',
            );
          }
        }

        if (input.effectiveTo !== undefined && input.effectiveTo !== null) {
          const effFromIso = formatDateOnly(existing.effectiveFrom);
          if (input.effectiveTo < effFromIso) {
            throw ApiError.validation(
              [
                {
                  field: 'effectiveTo',
                  message: `effectiveTo must be on or after effectiveFrom (${effFromIso})`,
                },
              ],
              'Invalid date range',
            );
          }
        }

        const saved = await tx.employeeDepartmentAssignment.update({
          where: { id: assignmentId },
          data: {
            ...(input.designationId !== undefined ? { designationId: input.designationId } : {}),
            ...(input.isPrimary !== undefined ? { isPrimary: input.isPrimary } : {}),
            ...(input.effectiveTo !== undefined
              ? { effectiveTo: input.effectiveTo ? parseIsoDateOnly(input.effectiveTo) : null }
              : {}),
            updatedBy: auth.userId,
          },
          include: EMP_DEPT_ASSIGNMENT_INCLUDE,
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'EMPLOYEE_DEPARTMENT_UPDATED',
            entityType: 'EmployeeDepartmentAssignment',
            entityId: assignmentId,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              employeeProfileId: employeeId,
              branchId: existing.branchId,
              changedFields: Object.keys(input),
            },
          },
          tx,
        );

        return saved;
      });

      return mapAssignmentDto(updated);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      handleOverlapConstraintError(err);
    }
  }

  public async endAssignment(
    auth: AdminAuthorizationContext,
    employeeId: string,
    assignmentId: string,
    effectiveTo: string | undefined,
    meta: RequestAuditMeta,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);

    const ended = await prisma.$transaction(async (tx) => {
      const existing = await tx.employeeDepartmentAssignment.findFirst({
        where: {
          id: assignmentId,
          employeeProfileId: employeeId,
          organizationId: auth.organizationId,
        },
      });
      if (!existing) {
        throw ApiError.notFound(
          'Employee department assignment not found',
          'ASSIGNMENT_NOT_FOUND',
        );
      }

      await hrmsAccessService.assertHrmsBranchScope(
        auth,
        'HR_EMPLOYEE_ASSIGNMENTS',
        'WRITE',
        existing.branchId,
        tx,
      );

      if (existing.effectiveTo !== null) {
        throw ApiError.conflict(
          'This department assignment has already been ended',
          'ASSIGNMENT_ALREADY_ENDED',
        );
      }

      const effFromIso = formatDateOnly(existing.effectiveFrom);
      const endIso = effectiveTo ?? getTodayIsoDateUtc();
      if (endIso < effFromIso) {
        throw ApiError.validation(
          [
            {
              field: 'effectiveTo',
              message: `effectiveTo must be on or after effectiveFrom (${effFromIso})`,
            },
          ],
          'Invalid end date',
        );
      }

      const saved = await tx.employeeDepartmentAssignment.update({
        where: { id: assignmentId },
        data: {
          effectiveTo: parseIsoDateOnly(endIso),
          updatedBy: auth.userId,
        },
        include: EMP_DEPT_ASSIGNMENT_INCLUDE,
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'EMPLOYEE_DEPARTMENT_ENDED',
          entityType: 'EmployeeDepartmentAssignment',
          entityId: assignmentId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            employeeProfileId: employeeId,
            branchId: existing.branchId,
            effectiveTo: endIso,
          },
        },
        tx,
      );

      return saved;
    });

    return mapAssignmentDto(ended);
  }
}

export const employeeDepartmentAssignmentService = new EmployeeDepartmentAssignmentService();
