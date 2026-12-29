import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';
import type { EmployeeFullRecord } from './employee.mapper.js';
import type { EmployeeListQuery, EmployeeSortField } from './employee.types.js';

export function formatEmployeeCode(sequenceNumber: number): string {
  return `EMP-${String(sequenceNumber).padStart(4, '0')}`;
}

export const EMPLOYEE_FULL_INCLUDE = {
  user: {
    select: {
      id: true,
      fullName: true,
      email: true,
      mobile: true,
      isActive: true,
      mustChangePassword: true,
      createdAt: true,
      updatedAt: true,
      adminInvitations: {
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
      },
    },
  },
  identityDocuments: {
    where: { deletedAt: null },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  assignments: {
    where: { revokedAt: null },
    orderBy: [{ branch: { branchCode: 'asc' } }, { module: { createdAt: 'asc' } }, { id: 'asc' }],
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
      module: {
        select: {
          id: true,
          moduleName: true,
        },
      },
    },
  },
} satisfies Prisma.EmployeeProfileInclude;

export class EmployeeRepository {
  /**
   * Atomically generates the next organization-scoped Employee ID (e.g. EMP-0001).
   * Row-level lock on upsert protects against concurrent creation races.
   */
  public async generateNextEmployeeCode(
    organizationId: string,
    db: PrismaDbClient = prisma,
  ): Promise<string> {
    const rows = await db.$queryRaw<Array<{ last_value: number }>>`
      INSERT INTO "employee_code_counters" ("organization_id", "last_value", "updated_at")
      VALUES (${organizationId}::uuid, 1, NOW())
      ON CONFLICT ("organization_id") DO UPDATE
      SET "last_value" = "employee_code_counters"."last_value" + 1,
          "updated_at" = NOW()
      RETURNING "last_value"
    `;
    const nextValue = rows[0]?.last_value;
    if (typeof nextValue !== 'number' || nextValue < 1) {
      throw new Error('Failed to generate employee code counter value');
    }
    return formatEmployeeCode(nextValue);
  }

  public async lockEmployeeForUpdate(
    organizationId: string,
    employeeId: string,
    db: PrismaDbClient,
  ): Promise<{ id: string; userId: string; employeeCode: string } | null> {
    const rows = await db.$queryRaw<Array<{ id: string; user_id: string; employee_code: string }>>`
      SELECT ep."id", ep."user_id", ep."employee_code"
      FROM "employee_profiles" ep
      INNER JOIN "users" u ON u."id" = ep."user_id"
      WHERE ep."id" = ${employeeId}::uuid
        AND ep."organization_id" = ${organizationId}::uuid
      FOR UPDATE OF ep, u
    `;
    const row = rows[0];
    return row ? { id: row.id, userId: row.user_id, employeeCode: row.employee_code } : null;
  }

  public async findById(
    organizationId: string,
    employeeId: string,
    db: PrismaDbClient = prisma,
  ): Promise<EmployeeFullRecord | null> {
    return db.employeeProfile.findFirst({
      where: { id: employeeId, organizationId },
      include: EMPLOYEE_FULL_INCLUDE,
    });
  }

  public async findByUserId(
    organizationId: string,
    userId: string,
    db: PrismaDbClient = prisma,
  ): Promise<EmployeeFullRecord | null> {
    return db.employeeProfile.findFirst({
      where: { userId, organizationId },
      include: EMPLOYEE_FULL_INCLUDE,
    });
  }

  public async findAadhaarRegistryConflict(
    organizationId: string,
    aadhaarFingerprint: string,
    db: PrismaDbClient = prisma,
  ): Promise<{ id: string; identityType: string } | null> {
    // Run sequentially so callers passing an interactive transaction client never overlap queries on a single pg.Client
    const registry = await db.aadhaarIdentityRegistry.findFirst({
      where: { organizationId, aadhaarFingerprint },
      select: { id: true, identityType: true },
    });
    if (registry) return registry;

    const adminMatch = await db.adminProfile.findFirst({
      where: { organizationId, aadhaarFingerprint },
      select: { id: true },
    });
    if (adminMatch) return { id: adminMatch.id, identityType: 'ADMIN' };

    const empMatch = await db.employeeProfile.findFirst({
      where: { organizationId, aadhaarFingerprint },
      select: { id: true },
    });
    if (empMatch) return { id: empMatch.id, identityType: 'EMPLOYEE' };
    return null;
  }

  private buildOrderBy(
    sortBy: EmployeeSortField,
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

  /**
   * Scoped employee directory query returning each employee exactly once
   * with strictly authorized total counts and pagination.
   */
  public async findManyScoped(
    organizationId: string,
    query: EmployeeListQuery,
    visibleScopes: Array<{ branchId: string; moduleId: string }> | null,
    db: PrismaDbClient = prisma,
  ): Promise<{ records: EmployeeFullRecord[]; totalRecords: number }> {
    const andConditions: Prisma.EmployeeProfileWhereInput[] = [{ organizationId }];

    // Non-Super-Admin scope restriction: employee must have at least one active assignment
    // in an active, non-deleted branch within viewer's visible scopes.
    if (visibleScopes !== null) {
      if (visibleScopes.length === 0) {
        return { records: [], totalRecords: 0 };
      }
      andConditions.push({
        assignments: {
          some: {
            organizationId,
            revokedAt: null,
            branch: { isActive: true, deletedAt: null },
            OR: visibleScopes.map((s) => ({ branchId: s.branchId, moduleId: s.moduleId })),
          },
        },
      });
    }

    if (query.branchId || query.moduleId || query.assignmentRole) {
      andConditions.push({
        assignments: {
          some: {
            organizationId,
            revokedAt: null,
            branch: { isActive: true, deletedAt: null },
            ...(query.branchId ? { branchId: query.branchId } : {}),
            ...(query.moduleId ? { moduleId: query.moduleId } : {}),
            ...(query.assignmentRole ? { assignmentRole: query.assignmentRole } : {}),
          },
        },
      });
    }

    if (query.status === 'active') {
      andConditions.push({ user: { isActive: true } });
    } else if (query.status === 'inactive') {
      andConditions.push({ user: { isActive: false } });
    }

    if (query.onboardingStatus === 'COMPLETED') {
      andConditions.push({
        onboardingCompletedAt: { not: null },
        user: { mustChangePassword: false },
      });
    } else if (query.onboardingStatus === 'PENDING') {
      andConditions.push({
        OR: [{ onboardingCompletedAt: null }, { user: { mustChangePassword: true } }],
      });
    }

    if (query.search) {
      andConditions.push({
        OR: [
          { employeeCode: { contains: query.search, mode: 'insensitive' } },
          { designation: { contains: query.search, mode: 'insensitive' } },
          { user: { fullName: { contains: query.search, mode: 'insensitive' } } },
          { user: { email: { contains: query.search, mode: 'insensitive' } } },
          { user: { mobile: { contains: query.search, mode: 'insensitive' } } },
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
      include: EMPLOYEE_FULL_INCLUDE,
    });
    const totalRecords = await db.employeeProfile.count({ where });

    return { records, totalRecords };
  }
}

export const employeeRepository = new EmployeeRepository();
