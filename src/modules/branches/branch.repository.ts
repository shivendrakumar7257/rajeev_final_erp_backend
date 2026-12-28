import type { Branch, BranchCertification, Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';
import type { BranchListQuery, BranchSortField, BranchSummaryDto } from './branch.types.js';
import type { BranchWithCertificationCount, BranchWithCertifications } from './branch.mapper.js';

const SORT_FIELD_MAP: Record<BranchSortField, keyof Prisma.BranchOrderByWithRelationInput> = {
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  branchName: 'branchName',
  branchCode: 'branchCode',
  isActive: 'isActive',
};

export function formatBranchCode(sequenceNumber: number): string {
  return `BR-${String(sequenceNumber).padStart(4, '0')}`;
}

export class BranchRepository {
  /**
   * Atomically increments and returns the next per-organization branch code sequence number.
   * Row-level locking on upsert makes this safe under concurrent creation requests.
   * Never uses row count and never decrements on deletion.
   */
  public async generateNextBranchCode(
    organizationId: string,
    db: PrismaDbClient = prisma,
  ): Promise<string> {
    const rows = await db.$queryRaw<Array<{ last_value: number }>>`
      INSERT INTO "branch_code_counters" ("organization_id", "last_value", "updated_at")
      VALUES (${organizationId}::uuid, 1, NOW())
      ON CONFLICT ("organization_id") DO UPDATE
      SET "last_value" = "branch_code_counters"."last_value" + 1,
          "updated_at" = NOW()
      RETURNING "last_value"
    `;
    const nextValue = rows[0]?.last_value;
    if (typeof nextValue !== 'number' || nextValue < 1) {
      throw new Error('Failed to generate branch code counter value');
    }
    return formatBranchCode(nextValue);
  }

  /**
   * Acquires a row-level FOR UPDATE lock on an active (non-deleted) branch row
   * inside a transaction to serialize concurrent certification uploads.
   */
  public async lockActiveBranchForUpdate(
    organizationId: string,
    branchId: string,
    db: PrismaDbClient,
  ): Promise<boolean> {
    const rows = await db.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "branches"
      WHERE "id" = ${branchId}::uuid
        AND "organization_id" = ${organizationId}::uuid
        AND "deleted_at" IS NULL
      FOR UPDATE
    `;
    return rows.length > 0;
  }

  public async findActiveByNameInsensitive(
    organizationId: string,
    branchName: string,
    excludeBranchId?: string,
    db: PrismaDbClient = prisma,
  ): Promise<Branch | null> {
    return db.branch.findFirst({
      where: {
        organizationId,
        deletedAt: null,
        branchName: {
          equals: branchName,
          mode: 'insensitive',
        },
        ...(excludeBranchId ? { id: { not: excludeBranchId } } : {}),
      },
    });
  }

  public async createBranchWithCertifications(
    branchData: Prisma.BranchUncheckedCreateInput,
    certificationsData: Prisma.BranchCertificationUncheckedCreateInput[],
    db: PrismaDbClient,
  ): Promise<{ branch: Branch; certifications: BranchCertification[] }> {
    const branch = await db.branch.create({
      data: branchData,
    });

    const certifications: BranchCertification[] = [];
    for (const certData of certificationsData) {
      const createdCert = await db.branchCertification.create({
        data: certData,
      });
      certifications.push(createdCert);
    }

    return { branch, certifications };
  }

  public async findById(
    organizationId: string,
    branchId: string,
    db: PrismaDbClient = prisma,
  ): Promise<Branch | null> {
    return db.branch.findFirst({
      where: {
        id: branchId,
        organizationId,
      },
    });
  }

  public async findByIdWithActiveCertifications(
    organizationId: string,
    branchId: string,
    db: PrismaDbClient = prisma,
  ): Promise<BranchWithCertifications | null> {
    return db.branch.findFirst({
      where: {
        id: branchId,
        organizationId,
      },
      include: {
        certifications: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
  }

  public async countActiveCertifications(
    branchId: string,
    db: PrismaDbClient = prisma,
  ): Promise<number> {
    return db.branchCertification.count({
      where: {
        branchId,
        deletedAt: null,
      },
    });
  }

  public async findMany(
    organizationId: string,
    query: BranchListQuery,
  ): Promise<{ branches: BranchWithCertificationCount[]; totalRecords: number }> {
    const where: Prisma.BranchWhereInput = {
      organizationId,
    };

    if (query.status === 'active') {
      where.deletedAt = null;
      where.isActive = true;
    } else if (query.status === 'inactive') {
      where.deletedAt = null;
      where.isActive = false;
    } else if (query.status === 'deleted') {
      where.deletedAt = { not: null };
    } else if (query.status === 'all') {
      // No deletedAt filter
    } else {
      // Default: return active and inactive, exclude soft-deleted
      where.deletedAt = null;
    }

    if (query.search) {
      where.OR = [
        { branchName: { contains: query.search, mode: 'insensitive' } },
        { branchCode: { contains: query.search, mode: 'insensitive' } },
        { branchAddress: { contains: query.search, mode: 'insensitive' } },
        { branchMobile: { contains: query.search, mode: 'insensitive' } },
        { branchEmail: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const orderColumn = SORT_FIELD_MAP[query.sortBy];
    const orderBy: Prisma.BranchOrderByWithRelationInput[] = [
      { [orderColumn]: query.sortOrder },
      { id: 'asc' },
    ];

    const skip = (query.page - 1) * query.limit;

    const [branches, totalRecords] = await Promise.all([
      prisma.branch.findMany({
        where,
        orderBy,
        skip,
        take: query.limit,
        include: {
          _count: {
            select: {
              certifications: {
                where: { deletedAt: null },
              },
            },
          },
        },
      }),
      prisma.branch.count({ where }),
    ]);

    return { branches, totalRecords };
  }

  public async getSummary(organizationId: string): Promise<BranchSummaryDto> {
    const [totalBranches, activeBranches, inactiveBranches, deletedBranches] = await Promise.all([
      prisma.branch.count({
        where: { organizationId, deletedAt: null },
      }),
      prisma.branch.count({
        where: { organizationId, deletedAt: null, isActive: true },
      }),
      prisma.branch.count({
        where: { organizationId, deletedAt: null, isActive: false },
      }),
      prisma.branch.count({
        where: { organizationId, deletedAt: { not: null } },
      }),
    ]);

    return {
      totalBranches,
      activeBranches,
      inactiveBranches,
      deletedBranches,
    };
  }

  public async updateBranchAndAppendCertifications(
    branchId: string,
    updateData: Prisma.BranchUncheckedUpdateInput,
    newCertifications: Prisma.BranchCertificationUncheckedCreateInput[],
    db: PrismaDbClient,
  ): Promise<{ branch: BranchWithCertifications; createdCertifications: BranchCertification[] }> {
    await db.branch.update({
      where: { id: branchId },
      data: updateData,
    });

    const createdCertifications: BranchCertification[] = [];
    for (const certData of newCertifications) {
      const created = await db.branchCertification.create({
        data: certData,
      });
      createdCertifications.push(created);
    }

    const updated = await db.branch.findUniqueOrThrow({
      where: { id: branchId },
      include: {
        certifications: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    return { branch: updated, createdCertifications };
  }

  public async updateStatus(
    branchId: string,
    isActive: boolean,
    updatedBy: string,
    db: PrismaDbClient,
  ): Promise<Branch> {
    return db.branch.update({
      where: { id: branchId },
      data: {
        isActive,
        updatedBy,
      },
    });
  }

  public async softDelete(
    branchId: string,
    deletedBy: string,
    db: PrismaDbClient,
  ): Promise<Branch> {
    return db.branch.update({
      where: { id: branchId },
      data: {
        isActive: false,
        deletedAt: new Date(),
        deletedBy,
        updatedBy: deletedBy,
      },
    });
  }

  public async restore(
    branchId: string,
    restoredBy: string,
    db: PrismaDbClient,
  ): Promise<BranchWithCertifications> {
    return db.branch.update({
      where: { id: branchId },
      data: {
        deletedAt: null,
        deletedBy: null,
        isActive: false,
        updatedBy: restoredBy,
      },
      include: {
        certifications: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
  }

  public async findActiveCertification(
    organizationId: string,
    branchId: string,
    certificationId: string,
    db: PrismaDbClient = prisma,
  ): Promise<BranchCertification | null> {
    return db.branchCertification.findFirst({
      where: {
        id: certificationId,
        branchId,
        deletedAt: null,
        branch: {
          organizationId,
        },
      },
    });
  }

  public async softDeleteCertification(
    certificationId: string,
    deletedBy: string,
    db: PrismaDbClient,
  ): Promise<BranchCertification> {
    return db.branchCertification.update({
      where: { id: certificationId },
      data: {
        deletedAt: new Date(),
        deletedBy,
      },
    });
  }
}

export const branchRepository = new BranchRepository();
