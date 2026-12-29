import { prisma } from '../../config/database.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';

export class AdminAccessRepository {
  /**
   * Lock target AdminProfile row inside a transaction to prevent concurrent lost updates
   * when replacing, revoking, or modifying branch/module permissions.
   */
  public async lockAdminProfileForAccessUpdate(
    organizationId: string,
    adminProfileId: string,
    db: PrismaDbClient,
  ): Promise<{ id: string; userId: string; adminCode: string; accessVersion: number } | null> {
    const rows = await db.$queryRaw<
      Array<{ id: string; user_id: string; admin_code: string; access_version: number }>
    >`
      SELECT ap."id", ap."user_id", ap."admin_code", ap."access_version"
      FROM "admin_profiles" ap
      INNER JOIN "users" u ON u."id" = ap."user_id"
      WHERE ap."id" = ${adminProfileId}::uuid
        AND ap."organization_id" = ${organizationId}::uuid
        AND u."is_super_admin" = false
      FOR UPDATE OF ap
    `;
    const row = rows[0];
    return row
      ? {
          id: row.id,
          userId: row.user_id,
          adminCode: row.admin_code,
          accessVersion: row.access_version,
        }
      : null;
  }

  public async findAdminIdentity(
    organizationId: string,
    adminProfileId: string,
    db: PrismaDbClient = prisma,
  ) {
    return db.adminProfile.findFirst({
      where: {
        id: adminProfileId,
        organizationId,
        user: {
          isSuperAdmin: false,
        },
      },
      select: {
        id: true,
        userId: true,
        adminCode: true,
        accessVersion: true,
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            isActive: true,
          },
        },
      },
    });
  }

  public async findActiveAssignmentsWithPermissions(
    organizationId: string,
    adminProfileId: string,
    db: PrismaDbClient = prisma,
  ) {
    return db.adminBranchAssignment.findMany({
      where: {
        organizationId,
        adminProfileId,
        revokedAt: null,
      },
      orderBy: [{ branch: { branchCode: 'asc' } }, { id: 'asc' }],
      select: {
        id: true,
        branchId: true,
        assignedBy: true,
        assignedAt: true,
        updatedAt: true,
        branch: {
          select: {
            id: true,
            branchCode: true,
            branchName: true,
            isActive: true,
            deletedAt: true,
          },
        },
        modulePermissions: {
          where: { organizationId },
          orderBy: [{ module: { createdAt: 'asc' } }, { id: 'asc' }],
          select: {
            id: true,
            moduleId: true,
            canRead: true,
            canWrite: true,
            assignedBy: true,
            updatedBy: true,
            createdAt: true,
            updatedAt: true,
            module: {
              select: {
                id: true,
                moduleName: true,
              },
            },
          },
        },
      },
    });
  }

  public async findEligibleBranchesByIds(
    organizationId: string,
    branchIds: string[],
    db: PrismaDbClient,
  ) {
    if (branchIds.length === 0) return [];
    return db.branch.findMany({
      where: {
        organizationId,
        id: { in: branchIds },
      },
      select: {
        id: true,
        branchCode: true,
        branchName: true,
        isActive: true,
        deletedAt: true,
      },
    });
  }

  public async findModulesByIds(
    organizationId: string,
    moduleIds: string[],
    db: PrismaDbClient,
  ) {
    if (moduleIds.length === 0) return [];
    return db.erpModule.findMany({
      where: {
        organizationId,
        id: { in: moduleIds },
      },
      select: {
        id: true,
        moduleName: true,
      },
    });
  }
}

export const adminAccessRepository = new AdminAccessRepository();
