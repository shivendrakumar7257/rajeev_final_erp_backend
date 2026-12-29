import type { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { getTodayIsoDateUtc, normalizeComparisonKey, parseIsoDateOnly } from '../hrms.constants.js';

export function formatDepartmentCode(sequence: number): string {
  return `DEP-${String(sequence).padStart(4, '0')}`;
}

export const DEPARTMENT_DETAIL_INCLUDE = {
  branches: {
    where: { isActive: true },
    orderBy: [{ branch: { branchCode: 'asc' } }],
    include: {
      branch: {
        select: {
          id: true,
          branchCode: true,
          branchName: true,
          isActive: true,
          deletedAt: true,
        },
      },
      headAssignments: {
        orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
        include: {
          employeeProfile: {
            select: {
              id: true,
              employeeCode: true,
              user: {
                select: {
                  fullName: true,
                  isActive: true,
                },
              },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.DepartmentInclude;

export type DepartmentDetailRow = Prisma.DepartmentGetPayload<{
  include: typeof DEPARTMENT_DETAIL_INCLUDE;
}>;

export interface DepartmentListFilters {
  page: number;
  limit: number;
  search?: string;
  branchId?: string;
  status: 'all' | 'active' | 'inactive';
  includeDeleted: boolean;
  sortBy: 'createdAt' | 'updatedAt' | 'departmentName' | 'departmentCode' | 'isActive';
  sortOrder: 'asc' | 'desc';
}

export class DepartmentRepository {
  public async generateNextDepartmentCode(
    organizationId: string,
    db: PrismaDbClient = prisma,
  ): Promise<string> {
    const rows = await db.$queryRaw<Array<{ last_value: number }>>`
      INSERT INTO "department_code_counters" ("organization_id", "last_value", "updated_at")
      VALUES (${organizationId}::uuid, 1, NOW())
      ON CONFLICT ("organization_id") DO UPDATE
      SET "last_value" = "department_code_counters"."last_value" + 1,
          "updated_at" = NOW()
      RETURNING "last_value"
    `;
    const nextValue = rows[0]?.last_value;
    if (typeof nextValue !== 'number' || nextValue < 1) {
      throw new Error('Failed to generate department code counter value');
    }
    return formatDepartmentCode(nextValue);
  }

  public async lockDepartmentForUpdate(
    organizationId: string,
    departmentId: string,
    db: PrismaDbClient,
  ): Promise<{ id: string; departmentCode: string; departmentName: string; isActive: boolean; deletedAt: Date | null } | null> {
    const rows = await db.$queryRaw<
      Array<{
        id: string;
        department_code: string;
        department_name: string;
        is_active: boolean;
        deleted_at: Date | null;
      }>
    >`
      SELECT "id", "department_code", "department_name", "is_active", "deleted_at"
      FROM "departments"
      WHERE "id" = ${departmentId}::uuid
        AND "organization_id" = ${organizationId}::uuid
      FOR UPDATE
    `;
    const r = rows[0];
    return r
      ? {
          id: r.id,
          departmentCode: r.department_code,
          departmentName: r.department_name,
          isActive: r.is_active,
          deletedAt: r.deleted_at,
        }
      : null;
  }

  public async findDuplicateByName(
    organizationId: string,
    departmentName: string,
    excludeId?: string,
    db: PrismaDbClient = prisma,
  ): Promise<{ id: string } | null> {
    const normalized = normalizeComparisonKey(departmentName);
    const rows = excludeId
      ? await db.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "departments"
          WHERE "organization_id" = ${organizationId}::uuid
            AND "deleted_at" IS NULL
            AND "id" <> ${excludeId}::uuid
            AND LOWER(REGEXP_REPLACE(BTRIM("department_name"), '\s+', ' ', 'g')) = ${normalized}
          LIMIT 1
        `
      : await db.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "departments"
          WHERE "organization_id" = ${organizationId}::uuid
            AND "deleted_at" IS NULL
            AND LOWER(REGEXP_REPLACE(BTRIM("department_name"), '\s+', ' ', 'g')) = ${normalized}
          LIMIT 1
        `;
    return rows[0] ?? null;
  }

  public async findById(
    organizationId: string,
    departmentId: string,
    db: PrismaDbClient = prisma,
  ): Promise<DepartmentDetailRow | null> {
    return db.department.findFirst({
      where: { id: departmentId, organizationId },
      include: DEPARTMENT_DETAIL_INCLUDE,
    });
  }

  public async findManyScoped(
    organizationId: string,
    filters: DepartmentListFilters,
    visibleBranchIds: string[] | null,
    db: PrismaDbClient = prisma,
  ): Promise<{ records: DepartmentDetailRow[]; totalRecords: number }> {
    const andConditions: Prisma.DepartmentWhereInput[] = [{ organizationId }];

    if (!filters.includeDeleted) {
      andConditions.push({ deletedAt: null });
    }
    if (filters.status === 'active') {
      andConditions.push({ isActive: true });
    } else if (filters.status === 'inactive') {
      andConditions.push({ isActive: false });
    }

    if (visibleBranchIds !== null) {
      if (visibleBranchIds.length === 0) {
        return { records: [], totalRecords: 0 };
      }
      andConditions.push({
        branches: {
          some: {
            isActive: true,
            branchId: { in: visibleBranchIds },
            branch: { isActive: true, deletedAt: null },
          },
        },
      });
    }

    if (filters.branchId) {
      andConditions.push({
        branches: {
          some: {
            isActive: true,
            branchId: filters.branchId,
            branch: { isActive: true, deletedAt: null },
          },
        },
      });
    }

    if (filters.search) {
      andConditions.push({
        OR: [
          { departmentName: { contains: filters.search, mode: 'insensitive' } },
          { departmentCode: { contains: filters.search, mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.DepartmentWhereInput = { AND: andConditions };
    const orderBy: Prisma.DepartmentOrderByWithRelationInput[] = [
      { [filters.sortBy]: filters.sortOrder },
      { id: 'asc' },
    ];
    const skip = (filters.page - 1) * filters.limit;

    const records = await db.department.findMany({
      where,
      orderBy,
      skip,
      take: filters.limit,
      include: DEPARTMENT_DETAIL_INCLUDE,
    });
    const totalRecords = await db.department.count({ where });

    return { records, totalRecords };
  }

  public async countActiveEmployeesByDepartment(
    organizationId: string,
    departmentIds: string[],
    visibleBranchIds: string[] | null,
    db: PrismaDbClient = prisma,
  ): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    if (departmentIds.length === 0) return result;
    const today = parseIsoDateOnly(getTodayIsoDateUtc());

    const rows = await db.employeeDepartmentAssignment.findMany({
      where: {
        organizationId,
        departmentId: { in: departmentIds },
        ...(visibleBranchIds !== null ? { branchId: { in: visibleBranchIds } } : {}),
        effectiveFrom: { lte: today },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
        branch: { isActive: true, deletedAt: null },
      },
      select: {
        departmentId: true,
        employeeProfileId: true,
      },
    });

    const empSets = new Map<string, Set<string>>();
    for (const r of rows) {
      let s = empSets.get(r.departmentId);
      if (!s) {
        s = new Set();
        empSets.set(r.departmentId, s);
      }
      s.add(r.employeeProfileId);
    }
    for (const [deptId, empSet] of empSets.entries()) {
      result.set(deptId, empSet.size);
    }
    return result;
  }

  public async countActiveDependencies(
    organizationId: string,
    departmentId: string,
    db: PrismaDbClient,
  ): Promise<{ activeEmployeeAssignments: number; activeDesignations: number }> {
    const today = parseIsoDateOnly(getTodayIsoDateUtc());
    const activeEmployeeAssignments = await db.employeeDepartmentAssignment.count({
      where: {
        organizationId,
        departmentId,
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
      },
    });
    const activeDesignations = await db.designation.count({
      where: {
        organizationId,
        departmentId,
        deletedAt: null,
        isActive: true,
      },
    });
    return { activeEmployeeAssignments, activeDesignations };
  }
}

export const departmentRepository = new DepartmentRepository();
