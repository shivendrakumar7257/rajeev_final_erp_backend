import type { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { formatDateOnly, getTodayIsoDateUtc, parseIsoDateOnly } from '../hrms.constants.js';
import type { HrEmployeeDirectoryQuery } from './hrms-access.types.js';

export const HR_DIRECTORY_EMPLOYEE_SELECT = {
  id: true,
  employeeCode: true,
  designation: true,
  joiningDate: true,
  employmentType: true,
  user: {
    select: {
      id: true,
      fullName: true,
      email: true,
      mobile: true,
      isActive: true,
    },
  },
  assignments: {
    where: {
      revokedAt: null,
      branch: {
        isActive: true,
        deletedAt: null,
      },
    },
    orderBy: [{ branch: { branchCode: 'asc' } }, { module: { createdAt: 'asc' } }],
    select: {
      id: true,
      branchId: true,
      moduleId: true,
      assignmentRole: true,
      branch: {
        select: {
          branchCode: true,
          branchName: true,
        },
      },
      module: {
        select: {
          moduleName: true,
        },
      },
    },
  },
  departmentAssignments: {
    orderBy: [{ isPrimary: 'desc' }, { effectiveFrom: 'desc' }],
    select: {
      id: true,
      branchId: true,
      departmentId: true,
      designationId: true,
      isPrimary: true,
      effectiveFrom: true,
      effectiveTo: true,
      branch: {
        select: {
          branchCode: true,
          branchName: true,
          isActive: true,
          deletedAt: true,
        },
      },
      department: {
        select: {
          departmentCode: true,
          departmentName: true,
        },
      },
      designation: {
        select: {
          designationCode: true,
          designationName: true,
        },
      },
    },
  },
} satisfies Prisma.EmployeeProfileSelect;

export type HrDirectoryEmployeeRow = Prisma.EmployeeProfileGetPayload<{
  select: typeof HR_DIRECTORY_EMPLOYEE_SELECT;
}>;

export class HrmsAccessRepository {
  public async findConfiguration(organizationId: string, db: PrismaDbClient = prisma) {
    return db.hrmsConfiguration.findUnique({
      where: { organizationId },
      include: {
        erpModule: {
          select: {
            id: true,
            moduleName: true,
          },
        },
      },
    });
  }

  public async lockUserForAccessUpdate(
    organizationId: string,
    userId: string,
    db: PrismaDbClient,
  ): Promise<{ id: string; isSuperAdmin: boolean; isActive: boolean } | null> {
    const rows = await db.$queryRaw<Array<{ id: string; is_super_admin: boolean; is_active: boolean }>>`
      SELECT "id", "is_super_admin", "is_active"
      FROM "users"
      WHERE "id" = ${userId}::uuid
        AND "organization_id" = ${organizationId}::uuid
      FOR UPDATE
    `;
    const row = rows[0];
    return row
      ? { id: row.id, isSuperAdmin: row.is_super_admin, isActive: row.is_active }
      : null;
  }

  public async findUserIdentityWithProfiles(
    organizationId: string,
    userId: string,
    db: PrismaDbClient = prisma,
  ) {
    return db.user.findFirst({
      where: { id: userId, organizationId },
      select: {
        id: true,
        organizationId: true,
        fullName: true,
        email: true,
        isSuperAdmin: true,
        isActive: true,
        mustChangePassword: true,
        adminProfile: {
          select: {
            id: true,
            onboardingCompletedAt: true,
          },
        },
        employeeProfile: {
          select: {
            id: true,
            onboardingCompletedAt: true,
          },
        },
      },
    });
  }

  public async findActiveGrantsForUser(
    organizationId: string,
    userId: string,
    db: PrismaDbClient = prisma,
  ) {
    return db.hrmsPermissionGrant.findMany({
      where: {
        organizationId,
        userId,
        revokedAt: null,
      },
      orderBy: [{ branchId: 'asc' }, { capability: 'asc' }],
    });
  }

  public async findActiveAdminHrmsPermissions(
    organizationId: string,
    adminProfileId: string,
    hrmsModuleId: string,
    db: PrismaDbClient = prisma,
  ) {
    return db.adminModulePermission.findMany({
      where: {
        organizationId,
        moduleId: hrmsModuleId,
        canRead: true,
        adminBranchAssignment: {
          organizationId,
          adminProfileId,
          revokedAt: null,
          branch: {
            organizationId,
            isActive: true,
            deletedAt: null,
          },
        },
      },
      select: {
        canRead: true,
        canWrite: true,
        adminBranchAssignment: {
          select: {
            branchId: true,
            branch: {
              select: {
                id: true,
                branchCode: true,
                branchName: true,
              },
            },
          },
        },
      },
    });
  }

  public async findActiveEmployeeHrmsAssignments(
    organizationId: string,
    employeeProfileId: string,
    hrmsModuleId: string,
    db: PrismaDbClient = prisma,
  ) {
    return db.employeeModuleAssignment.findMany({
      where: {
        organizationId,
        employeeProfileId,
        moduleId: hrmsModuleId,
        revokedAt: null,
        canRead: true,
        branch: {
          organizationId,
          isActive: true,
          deletedAt: null,
        },
      },
      select: {
        assignmentRole: true,
        canRead: true,
        canWrite: true,
        branchId: true,
        branch: {
          select: {
            id: true,
            branchCode: true,
            branchName: true,
          },
        },
      },
    });
  }

  public async countActiveBindingsOnModule(
    organizationId: string,
    erpModuleId: string,
    db: PrismaDbClient,
  ): Promise<{ grants: number; adminPerms: number; empAssignments: number }> {
    const grants = await db.hrmsPermissionGrant.count({
      where: { organizationId, revokedAt: null },
    });
    const adminPerms = await db.adminModulePermission.count({
      where: {
        organizationId,
        moduleId: erpModuleId,
        adminBranchAssignment: { revokedAt: null },
      },
    });
    const empAssignments = await db.employeeModuleAssignment.count({
      where: {
        organizationId,
        moduleId: erpModuleId,
        revokedAt: null,
      },
    });
    return { grants, adminPerms, empAssignments };
  }

  public async findDirectoryEmployees(
    organizationId: string,
    query: HrEmployeeDirectoryQuery,
    accessibleBranchIds: string[] | null,
    db: PrismaDbClient = prisma,
  ): Promise<{ records: HrDirectoryEmployeeRow[]; totalRecords: number }> {
    const today = parseIsoDateOnly(getTodayIsoDateUtc());
    const andConditions: Prisma.EmployeeProfileWhereInput[] = [{ organizationId }];

    if (query.unassigned) {
      // Only callers with null scope (Super Admin) are allowed to reach here
      andConditions.push({
        assignments: {
          none: {
            organizationId,
            revokedAt: null,
            branch: { isActive: true, deletedAt: null },
          },
        },
        departmentAssignments: {
          none: {
            organizationId,
            branch: { isActive: true, deletedAt: null },
            effectiveFrom: { lte: today },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
          },
        },
      });
    } else if (accessibleBranchIds !== null) {
      if (accessibleBranchIds.length === 0) {
        return { records: [], totalRecords: 0 };
      }
      andConditions.push({
        OR: [
          {
            assignments: {
              some: {
                organizationId,
                revokedAt: null,
                branchId: { in: accessibleBranchIds },
                branch: { isActive: true, deletedAt: null },
              },
            },
          },
          {
            departmentAssignments: {
              some: {
                organizationId,
                branchId: { in: accessibleBranchIds },
                branch: { isActive: true, deletedAt: null },
                effectiveFrom: { lte: today },
                OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
              },
            },
          },
        ],
      });
    }

    if (query.branchId) {
      andConditions.push({
        OR: [
          {
            assignments: {
              some: {
                organizationId,
                revokedAt: null,
                branchId: query.branchId,
                branch: { isActive: true, deletedAt: null },
              },
            },
          },
          {
            departmentAssignments: {
              some: {
                organizationId,
                branchId: query.branchId,
                branch: { isActive: true, deletedAt: null },
                effectiveFrom: { lte: today },
                OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
              },
            },
          },
        ],
      });
    }

    if (query.moduleId) {
      andConditions.push({
        assignments: {
          some: {
            organizationId,
            revokedAt: null,
            moduleId: query.moduleId,
            branch: { isActive: true, deletedAt: null },
            ...(accessibleBranchIds !== null ? { branchId: { in: accessibleBranchIds } } : {}),
          },
        },
      });
    }

    if (query.departmentId || query.designationId) {
      andConditions.push({
        departmentAssignments: {
          some: {
            organizationId,
            ...(query.departmentId ? { departmentId: query.departmentId } : {}),
            ...(query.designationId ? { designationId: query.designationId } : {}),
            ...(accessibleBranchIds !== null ? { branchId: { in: accessibleBranchIds } } : {}),
            branch: { isActive: true, deletedAt: null },
            effectiveFrom: { lte: today },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
          },
        },
      });
    }

    if (query.awaitingDepartmentAssignment) {
      andConditions.push({
        departmentAssignments: {
          none: {
            organizationId,
            effectiveFrom: { lte: today },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
          },
        },
      });
    }

    if (query.employmentStatus === 'active') {
      andConditions.push({ user: { isActive: true } });
    } else if (query.employmentStatus === 'inactive') {
      andConditions.push({ user: { isActive: false } });
    }

    if (query.search) {
      andConditions.push({
        OR: [
          { employeeCode: { contains: query.search, mode: 'insensitive' } },
          { user: { fullName: { contains: query.search, mode: 'insensitive' } } },
          { designation: { contains: query.search, mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.EmployeeProfileWhereInput = { AND: andConditions };
    const orderBy = this.buildOrderBy(query.sortBy, query.sortOrder);
    const skip = (query.page - 1) * query.limit;

    const records = await db.employeeProfile.findMany({
      where,
      orderBy,
      skip,
      take: query.limit,
      select: HR_DIRECTORY_EMPLOYEE_SELECT,
    });
    const totalRecords = await db.employeeProfile.count({ where });

    return { records, totalRecords };
  }

  public async findDirectoryEmployeeById(
    organizationId: string,
    employeeId: string,
    db: PrismaDbClient = prisma,
  ): Promise<HrDirectoryEmployeeRow | null> {
    return db.employeeProfile.findFirst({
      where: { id: employeeId, organizationId },
      select: HR_DIRECTORY_EMPLOYEE_SELECT,
    });
  }

  private buildOrderBy(
    sortBy: HrEmployeeDirectoryQuery['sortBy'],
    sortOrder: 'asc' | 'desc',
  ): Prisma.EmployeeProfileOrderByWithRelationInput[] {
    switch (sortBy) {
      case 'fullName':
        return [{ user: { fullName: sortOrder } }, { id: 'asc' }];
      case 'employeeCode':
        return [{ employeeCode: sortOrder }, { id: 'asc' }];
      case 'joiningDate':
        return [{ joiningDate: sortOrder }, { id: 'asc' }];
      case 'isActive':
        return [{ user: { isActive: sortOrder } }, { id: 'asc' }];
      case 'updatedAt':
        return [{ updatedAt: sortOrder }, { id: 'asc' }];
      case 'createdAt':
      default:
        return [{ createdAt: sortOrder }, { id: 'asc' }];
    }
  }
}

export function mapHrDirectoryEmployee(
  row: HrDirectoryEmployeeRow,
  visibleBranchIds: string[] | null,
) {
  const todayIso = getTodayIsoDateUtc();
  const branchSet = visibleBranchIds === null ? null : new Set(visibleBranchIds);

  const visibleModules = row.assignments.filter((a) =>
    branchSet === null ? true : branchSet.has(a.branchId),
  );
  const visibleDepts = row.departmentAssignments.filter((d) => {
    if (!d.branch.isActive || d.branch.deletedAt !== null) return false;
    if (branchSet !== null && !branchSet.has(d.branchId)) return false;
    const effFrom = formatDateOnly(d.effectiveFrom);
    const effTo = d.effectiveTo ? formatDateOnly(d.effectiveTo) : null;
    return effFrom <= todayIso && (effTo === null || effTo >= todayIso);
  });

  return {
    id: row.id,
    employeeCode: row.employeeCode,
    fullName: row.user.fullName,
    email: row.user.email,
    mobile: row.user.mobile,
    legacyDesignation: row.designation,
    joiningDate: formatDateOnly(row.joiningDate),
    employmentType: row.employmentType,
    isActive: row.user.isActive,
    moduleAssignments: visibleModules.map((m) => ({
      id: m.id,
      branchId: m.branchId,
      branchCode: m.branch.branchCode,
      branchName: m.branch.branchName,
      moduleId: m.moduleId,
      moduleName: m.module.moduleName,
      assignmentRole: m.assignmentRole,
    })),
    departmentAssignments: visibleDepts.map((d) => ({
      id: d.id,
      branchId: d.branchId,
      branchCode: d.branch.branchCode,
      branchName: d.branch.branchName,
      departmentId: d.departmentId,
      departmentCode: d.department.departmentCode,
      departmentName: d.department.departmentName,
      designationId: d.designationId,
      designationCode: d.designation.designationCode,
      designationName: d.designation.designationName,
      isPrimary: d.isPrimary,
      effectiveFrom: formatDateOnly(d.effectiveFrom),
      effectiveTo: d.effectiveTo ? formatDateOnly(d.effectiveTo) : null,
    })),
  };
}

export const hrmsAccessRepository = new HrmsAccessRepository();
