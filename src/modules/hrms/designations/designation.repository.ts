import type { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { getTodayIsoDateUtc, normalizeComparisonKey, parseIsoDateOnly } from '../hrms.constants.js';

export function formatDesignationCode(sequence: number): string {
  return `DES-${String(sequence).padStart(4, '0')}`;
}

export const DESIGNATION_DETAIL_INCLUDE = {
  department: {
    select: {
      id: true,
      departmentCode: true,
      departmentName: true,
      isActive: true,
      deletedAt: true,
      branches: {
        where: { isActive: true },
        select: {
          branchId: true,
          branch: {
            select: {
              id: true,
              branchCode: true,
              branchName: true,
              isActive: true,
              deletedAt: true,
            },
          },
        },
      },
    },
  },
} satisfies Prisma.DesignationInclude;

export type DesignationDetailRow = Prisma.DesignationGetPayload<{
  include: typeof DESIGNATION_DETAIL_INCLUDE;
}>;

export interface DesignationListFilters {
  page: number;
  limit: number;
  departmentId?: string;
  branchId?: string;
  search?: string;
  status: 'all' | 'active' | 'inactive';
  includeDeleted: boolean;
  sortBy: 'createdAt' | 'updatedAt' | 'designationName' | 'designationCode' | 'isActive';
  sortOrder: 'asc' | 'desc';
}

export class DesignationRepository {
  public async generateNextDesignationCode(
    organizationId: string,
    db: PrismaDbClient = prisma,
  ): Promise<string> {
    const rows = await db.$queryRaw<Array<{ last_value: number }>>`
      INSERT INTO "designation_code_counters" ("organization_id", "last_value", "updated_at")
      VALUES (${organizationId}::uuid, 1, NOW())
      ON CONFLICT ("organization_id") DO UPDATE
      SET "last_value" = "designation_code_counters"."last_value" + 1,
          "updated_at" = NOW()
      RETURNING "last_value"
    `;
    const nextValue = rows[0]?.last_value;
    if (typeof nextValue !== 'number' || nextValue < 1) {
      throw new Error('Failed to generate designation code counter value');
    }
    return formatDesignationCode(nextValue);
  }

  public async lockDesignationForUpdate(
    organizationId: string,
    designationId: string,
    db: PrismaDbClient,
  ): Promise<{
    id: string;
    departmentId: string;
    designationCode: string;
    designationName: string;
    isActive: boolean;
    deletedAt: Date | null;
  } | null> {
    const rows = await db.$queryRaw<
      Array<{
        id: string;
        department_id: string;
        designation_code: string;
        designation_name: string;
        is_active: boolean;
        deleted_at: Date | null;
      }>
    >`
      SELECT "id", "department_id", "designation_code", "designation_name", "is_active", "deleted_at"
      FROM "designations"
      WHERE "id" = ${designationId}::uuid
        AND "organization_id" = ${organizationId}::uuid
      FOR UPDATE
    `;
    const r = rows[0];
    return r
      ? {
          id: r.id,
          departmentId: r.department_id,
          designationCode: r.designation_code,
          designationName: r.designation_name,
          isActive: r.is_active,
          deletedAt: r.deleted_at,
        }
      : null;
  }

  public async findDuplicateByNameInDepartment(
    organizationId: string,
    departmentId: string,
    designationName: string,
    excludeId?: string,
    db: PrismaDbClient = prisma,
  ): Promise<{ id: string } | null> {
    const normalized = normalizeComparisonKey(designationName);
    const rows = excludeId
      ? await db.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "designations"
          WHERE "organization_id" = ${organizationId}::uuid
            AND "department_id" = ${departmentId}::uuid
            AND "deleted_at" IS NULL
            AND "id" <> ${excludeId}::uuid
            AND LOWER(REGEXP_REPLACE(BTRIM("designation_name"), '\s+', ' ', 'g')) = ${normalized}
          LIMIT 1
        `
      : await db.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "designations"
          WHERE "organization_id" = ${organizationId}::uuid
            AND "department_id" = ${departmentId}::uuid
            AND "deleted_at" IS NULL
            AND LOWER(REGEXP_REPLACE(BTRIM("designation_name"), '\s+', ' ', 'g')) = ${normalized}
          LIMIT 1
        `;
    return rows[0] ?? null;
  }

  public async findById(
    organizationId: string,
    designationId: string,
    db: PrismaDbClient = prisma,
  ): Promise<DesignationDetailRow | null> {
    return db.designation.findFirst({
      where: { id: designationId, organizationId },
      include: DESIGNATION_DETAIL_INCLUDE,
    });
  }

  public async findManyScoped(
    organizationId: string,
    filters: DesignationListFilters,
    visibleBranchIds: string[] | null,
    db: PrismaDbClient = prisma,
  ): Promise<{ records: DesignationDetailRow[]; totalRecords: number }> {
    const andConditions: Prisma.DesignationWhereInput[] = [{ organizationId }];

    if (!filters.includeDeleted) {
      andConditions.push({ deletedAt: null });
    }
    if (filters.departmentId) {
      andConditions.push({ departmentId: filters.departmentId });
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
        department: {
          branches: {
            some: {
              isActive: true,
              branchId: { in: visibleBranchIds },
              branch: { isActive: true, deletedAt: null },
            },
          },
        },
      });
    }

    if (filters.branchId) {
      andConditions.push({
        department: {
          branches: {
            some: {
              isActive: true,
              branchId: filters.branchId,
              branch: { isActive: true, deletedAt: null },
            },
          },
        },
      });
    }

    if (filters.search) {
      andConditions.push({
        OR: [
          { designationName: { contains: filters.search, mode: 'insensitive' } },
          { designationCode: { contains: filters.search, mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.DesignationWhereInput = { AND: andConditions };
    const orderBy: Prisma.DesignationOrderByWithRelationInput[] = [
      { [filters.sortBy]: filters.sortOrder },
      { id: 'asc' },
    ];
    const skip = (filters.page - 1) * filters.limit;

    const records = await db.designation.findMany({
      where,
      orderBy,
      skip,
      take: filters.limit,
      include: DESIGNATION_DETAIL_INCLUDE,
    });
    const totalRecords = await db.designation.count({ where });

    return { records, totalRecords };
  }

  public async countActiveEmployeesByDesignation(
    organizationId: string,
    designationIds: string[],
    visibleBranchIds: string[] | null,
    db: PrismaDbClient = prisma,
  ): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    if (designationIds.length === 0) return result;
    const today = parseIsoDateOnly(getTodayIsoDateUtc());

    const rows = await db.employeeDepartmentAssignment.findMany({
      where: {
        organizationId,
        designationId: { in: designationIds },
        ...(visibleBranchIds !== null ? { branchId: { in: visibleBranchIds } } : {}),
        effectiveFrom: { lte: today },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
        branch: { isActive: true, deletedAt: null },
      },
      select: { designationId: true, employeeProfileId: true },
    });

    const empSets = new Map<string, Set<string>>();
    for (const r of rows) {
      let s = empSets.get(r.designationId);
      if (!s) {
        s = new Set();
        empSets.set(r.designationId, s);
      }
      s.add(r.employeeProfileId);
    }
    for (const [desigId, empSet] of empSets.entries()) {
      result.set(desigId, empSet.size);
    }
    return result;
  }

  public async countActiveAssignments(
    organizationId: string,
    designationId: string,
    db: PrismaDbClient,
  ): Promise<number> {
    const today = parseIsoDateOnly(getTodayIsoDateUtc());
    return db.employeeDepartmentAssignment.count({
      where: {
        organizationId,
        designationId,
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
      },
    });
  }
}

export const designationRepository = new DesignationRepository();
