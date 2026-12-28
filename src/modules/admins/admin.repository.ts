import type { AdminInvitation, AdminProfile, EmailDeliveryStatus, Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';
import type { AdminRecordWithUserAndInvitation } from './admin.mapper.js';
import type { AdminListQuery, AdminSortField, AdminSummaryDto } from './admin.types.js';

export function formatAdminCode(sequenceNumber: number): string {
  return `ADM-${String(sequenceNumber).padStart(4, '0')}`;
}

const ADMIN_INCLUDE = {
  user: {
    select: {
      id: true,
      fullName: true,
      email: true,
      mobile: true,
      isActive: true,
      isSuperAdmin: true,
      mustChangePassword: true,
      lastLoginAt: true,
      createdAt: true,
      updatedAt: true,
      adminInvitations: {
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
      },
    },
  },
} satisfies Prisma.AdminProfileInclude;

export class AdminRepository {
  /**
   * Atomically increments and returns the next per-organization Admin ID (e.g. ADM-0001).
   * Row-level locking on upsert prevents collisions under concurrent Admin creation.
   * Never uses row count and never reuses codes.
   */
  public async generateNextAdminCode(
    organizationId: string,
    db: PrismaDbClient = prisma,
  ): Promise<string> {
    const rows = await db.$queryRaw<Array<{ last_value: number }>>`
      INSERT INTO "admin_code_counters" ("organization_id", "last_value", "updated_at")
      VALUES (${organizationId}::uuid, 1, NOW())
      ON CONFLICT ("organization_id") DO UPDATE
      SET "last_value" = "admin_code_counters"."last_value" + 1,
          "updated_at" = NOW()
      RETURNING "last_value"
    `;
    const nextValue = rows[0]?.last_value;
    if (typeof nextValue !== 'number' || nextValue < 1) {
      throw new Error('Failed to generate admin code counter value');
    }
    return formatAdminCode(nextValue);
  }

  /**
   * Acquires row-level FOR UPDATE locks on admin_profiles and users inside a transaction
   * to serialize concurrent updates, status changes, and invitation resends.
   */
  public async lockAdminForUpdate(
    organizationId: string,
    adminId: string,
    db: PrismaDbClient,
  ): Promise<{ id: string; userId: string } | null> {
    const rows = await db.$queryRaw<Array<{ id: string; user_id: string }>>`
      SELECT ap."id", ap."user_id"
      FROM "admin_profiles" ap
      INNER JOIN "users" u ON u."id" = ap."user_id"
      WHERE ap."id" = ${adminId}::uuid
        AND ap."organization_id" = ${organizationId}::uuid
        AND u."is_super_admin" = false
      FOR UPDATE OF ap, u
    `;
    const row = rows[0];
    return row ? { id: row.id, userId: row.user_id } : null;
  }

  public async findUserByEmailInsensitive(email: string, db: PrismaDbClient = prisma) {
    return db.user.findFirst({
      where: {
        email: {
          equals: email,
          mode: 'insensitive',
        },
      },
      select: { id: true, organizationId: true },
    });
  }

  public async findUserByMobile(mobile: string, db: PrismaDbClient = prisma) {
    return db.user.findUnique({
      where: { mobile },
      select: { id: true, organizationId: true },
    });
  }

  public async findByAadhaarFingerprint(
    organizationId: string,
    aadhaarFingerprint: string,
    excludeAdminId?: string,
    db: PrismaDbClient = prisma,
  ): Promise<Pick<AdminProfile, 'id'> | null> {
    return db.adminProfile.findFirst({
      where: {
        organizationId,
        aadhaarFingerprint,
        ...(excludeAdminId ? { id: { not: excludeAdminId } } : {}),
      },
      select: { id: true },
    });
  }

  public async findById(
    organizationId: string,
    adminId: string,
    db: PrismaDbClient = prisma,
  ): Promise<AdminRecordWithUserAndInvitation | null> {
    return db.adminProfile.findFirst({
      where: {
        id: adminId,
        organizationId,
        user: {
          isSuperAdmin: false,
        },
      },
      include: ADMIN_INCLUDE,
    });
  }

  public async findRawById(
    organizationId: string,
    adminId: string,
    db: PrismaDbClient = prisma,
  ) {
    return db.adminProfile.findFirst({
      where: {
        id: adminId,
        organizationId,
        user: {
          isSuperAdmin: false,
        },
      },
      include: {
        user: {
          select: {
            id: true,
            organizationId: true,
            fullName: true,
            email: true,
            mobile: true,
            isActive: true,
            isSuperAdmin: true,
            mustChangePassword: true,
          },
        },
      },
    });
  }

  public async findUserIdsByLatestInvitationStatus(
    organizationId: string,
    status: EmailDeliveryStatus,
  ): Promise<string[]> {
    const rows = await prisma.$queryRaw<Array<{ user_id: string }>>`
      SELECT latest."user_id"
      FROM (
        SELECT DISTINCT ON ("user_id")
          "user_id",
          "email_delivery_status"
        FROM "admin_invitations"
        WHERE "organization_id" = ${organizationId}::uuid
        ORDER BY "user_id", "created_at" DESC, "id" DESC
      ) latest
      WHERE latest."email_delivery_status" = ${status}::"EmailDeliveryStatus"
    `;
    return rows.map((r) => r.user_id);
  }

  public async findMany(
    organizationId: string,
    query: AdminListQuery,
  ): Promise<{ records: AdminRecordWithUserAndInvitation[]; totalRecords: number }> {
    const where: Prisma.AdminProfileWhereInput = {
      organizationId,
      user: {
        isSuperAdmin: false,
      },
    };

    const userFilter: Prisma.UserWhereInput = {
      isSuperAdmin: false,
    };

    if (query.status === 'active') {
      userFilter.isActive = true;
    } else if (query.status === 'inactive') {
      userFilter.isActive = false;
    }

    if (query.onboardingStatus === 'COMPLETED') {
      where.onboardingCompletedAt = { not: null };
      userFilter.mustChangePassword = false;
    } else if (query.onboardingStatus === 'PENDING') {
      where.OR = [
        { onboardingCompletedAt: null },
        { user: { mustChangePassword: true } },
      ];
    }

    if (query.emailDeliveryStatus && query.emailDeliveryStatus !== 'all') {
      const matchingUserIds = await this.findUserIdsByLatestInvitationStatus(
        organizationId,
        query.emailDeliveryStatus,
      );
      userFilter.id = { in: matchingUserIds };
    }

    if (query.search) {
      const searchCondition: Prisma.AdminProfileWhereInput[] = [
        { adminCode: { contains: query.search, mode: 'insensitive' } },
        { user: { fullName: { contains: query.search, mode: 'insensitive' } } },
        { user: { email: { contains: query.search, mode: 'insensitive' } } },
        { user: { mobile: { contains: query.search, mode: 'insensitive' } } },
      ];
      if (where.OR) {
        where.AND = [{ OR: where.OR }, { OR: searchCondition }];
        delete where.OR;
      } else {
        where.OR = searchCondition;
      }
    }

    where.user = userFilter;

    const orderBy = this.buildOrderBy(query.sortBy, query.sortOrder);
    const skip = (query.page - 1) * query.limit;

    const [records, totalRecords] = await Promise.all([
      prisma.adminProfile.findMany({
        where,
        orderBy,
        skip,
        take: query.limit,
        include: ADMIN_INCLUDE,
      }),
      prisma.adminProfile.count({ where }),
    ]);

    return { records, totalRecords };
  }

  private buildOrderBy(
    sortBy: AdminSortField,
    sortOrder: 'asc' | 'desc',
  ): Prisma.AdminProfileOrderByWithRelationInput[] {
    switch (sortBy) {
      case 'fullName':
        return [{ user: { fullName: sortOrder } }, { id: 'asc' }];
      case 'lastLoginAt':
        return [{ user: { lastLoginAt: sortOrder } }, { id: 'asc' }];
      case 'isActive':
        return [{ user: { isActive: sortOrder } }, { id: 'asc' }];
      case 'adminCode':
        return [{ adminCode: sortOrder }, { id: 'asc' }];
      case 'joiningDate':
        return [{ joiningDate: sortOrder }, { id: 'asc' }];
      case 'updatedAt':
        return [{ updatedAt: sortOrder }, { id: 'asc' }];
      case 'createdAt':
      default:
        return [{ createdAt: sortOrder }, { id: 'asc' }];
    }
  }

  public async getSummary(organizationId: string): Promise<AdminSummaryDto> {
    const baseWhere: Prisma.AdminProfileWhereInput = {
      organizationId,
      user: { isSuperAdmin: false },
    };

    const [
      totalAdmins,
      activeAdmins,
      inactiveAdmins,
      completedOnboarding,
      failedInvitationRows,
    ] = await Promise.all([
      prisma.adminProfile.count({ where: baseWhere }),
      prisma.adminProfile.count({
        where: { organizationId, user: { isSuperAdmin: false, isActive: true } },
      }),
      prisma.adminProfile.count({
        where: { organizationId, user: { isSuperAdmin: false, isActive: false } },
      }),
      prisma.adminProfile.count({
        where: {
          organizationId,
          onboardingCompletedAt: { not: null },
          user: { isSuperAdmin: false, mustChangePassword: false },
        },
      }),
      prisma.$queryRaw<Array<{ cnt: bigint }>>`
        SELECT COUNT(*)::bigint AS cnt
        FROM (
          SELECT DISTINCT ON (ai."user_id")
            ai."user_id",
            ai."email_delivery_status"
          FROM "admin_invitations" ai
          INNER JOIN "admin_profiles" ap ON ap."user_id" = ai."user_id"
          INNER JOIN "users" u ON u."id" = ai."user_id"
          WHERE ai."organization_id" = ${organizationId}::uuid
            AND u."is_super_admin" = false
          ORDER BY ai."user_id", ai."created_at" DESC, ai."id" DESC
        ) latest
        WHERE latest."email_delivery_status" = 'FAILED'::"EmailDeliveryStatus"
      `,
    ]);

    const failedInvitationEmails = Number(failedInvitationRows[0]?.cnt ?? 0);
    const pendingOnboarding = Math.max(0, totalAdmins - completedOnboarding);

    return {
      totalAdmins,
      activeAdmins,
      inactiveAdmins,
      pendingOnboarding,
      completedOnboarding,
      failedInvitationEmails,
    };
  }

  public async createAdminGraph(
    params: {
      adminProfileId: string;
      organizationId: string;
      adminCode: string;
      fullName: string;
      email: string;
      mobile: string;
      secondaryMobile: string;
      address: string;
      aadhaarLastFour: string;
      aadhaarFingerprint: string;
      aadhaarDocumentKey: string;
      aadhaarDocumentMimeType: string;
      aadhaarDocumentSize: number;
      profilePhotoKey: string;
      joiningDate: Date;
      passwordHash: string;
      createdBy: string;
      invitationExpiresAt: Date;
    },
    db: PrismaDbClient,
  ): Promise<{ record: AdminRecordWithUserAndInvitation; invitation: AdminInvitation }> {
    const user = await db.user.create({
      data: {
        organizationId: params.organizationId,
        fullName: params.fullName,
        email: params.email,
        mobile: params.mobile,
        passwordHash: params.passwordHash,
        isSuperAdmin: false,
        isActive: true,
        mustChangePassword: true,
      },
    });

    await db.adminProfile.create({
      data: {
        id: params.adminProfileId,
        userId: user.id,
        organizationId: params.organizationId,
        adminCode: params.adminCode,
        secondaryMobile: params.secondaryMobile,
        address: params.address,
        aadhaarLastFour: params.aadhaarLastFour,
        aadhaarFingerprint: params.aadhaarFingerprint,
        aadhaarDocumentKey: params.aadhaarDocumentKey,
        aadhaarDocumentMimeType: params.aadhaarDocumentMimeType,
        aadhaarDocumentSize: params.aadhaarDocumentSize,
        profilePhotoKey: params.profilePhotoKey,
        joiningDate: params.joiningDate,
        createdBy: params.createdBy,
      },
    });

    const invitation = await db.adminInvitation.create({
      data: {
        userId: user.id,
        organizationId: params.organizationId,
        expiresAt: params.invitationExpiresAt,
        createdBy: params.createdBy,
        emailDeliveryStatus: 'PENDING',
        deliveryAttempts: 0,
      },
    });

    const record = await db.adminProfile.findUniqueOrThrow({
      where: { id: params.adminProfileId },
      include: ADMIN_INCLUDE,
    });

    return { record, invitation };
  }

  public async updateInvitationDeliveryResult(
    invitationId: string,
    result: {
      accepted: boolean;
      sanitizedFailureReason: string | null;
      sentAt: Date;
    },
    db: PrismaDbClient = prisma,
  ): Promise<AdminInvitation> {
    return db.adminInvitation.update({
      where: { id: invitationId },
      data: {
        emailDeliveryStatus: result.accepted ? 'ACCEPTED' : 'FAILED',
        emailSentAt: result.accepted ? result.sentAt : null,
        deliveryAttempts: { increment: 1 },
        sanitizedFailureReason: result.accepted ? null : result.sanitizedFailureReason,
        // Revoke undelivered temporary credentials so they cannot be used
        ...(result.accepted ? {} : { revokedAt: result.sentAt }),
      },
    });
  }

  public async revokeActiveInvitationsAndChallenges(
    userId: string,
    now: Date,
    db: PrismaDbClient,
  ): Promise<void> {
    await db.adminInvitation.updateMany({
      where: {
        userId,
        revokedAt: null,
        consumedAt: null,
      },
      data: {
        revokedAt: now,
      },
    });

    await db.firstLoginChallenge.updateMany({
      where: {
        userId,
        revokedAt: null,
        consumedAt: null,
      },
      data: {
        revokedAt: now,
      },
    });
  }

  public async getInvitationRateLimitInfo(
    userId: string,
    oneHourAgo: Date,
    db: PrismaDbClient = prisma,
  ): Promise<{ latestCreatedAt: Date | null; countInLastHour: number }> {
    const [latest, countInLastHour] = await Promise.all([
      db.adminInvitation.findFirst({
        where: { userId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { createdAt: true },
      }),
      db.adminInvitation.count({
        where: {
          userId,
          createdAt: { gte: oneHourAgo },
        },
      }),
    ]);

    return {
      latestCreatedAt: latest?.createdAt ?? null,
      countInLastHour,
    };
  }

  public async createInvitation(
    params: {
      userId: string;
      organizationId: string;
      expiresAt: Date;
      createdBy: string;
    },
    db: PrismaDbClient,
  ): Promise<AdminInvitation> {
    return db.adminInvitation.create({
      data: {
        userId: params.userId,
        organizationId: params.organizationId,
        expiresAt: params.expiresAt,
        createdBy: params.createdBy,
        emailDeliveryStatus: 'PENDING',
        deliveryAttempts: 0,
      },
    });
  }

  public async findActiveInvitationForUser(
    userId: string,
    db: PrismaDbClient,
  ): Promise<AdminInvitation | null> {
    return db.adminInvitation.findFirst({
      where: {
        userId,
        consumedAt: null,
        revokedAt: null,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  public async consumeInvitationAtomically(
    invitationId: string,
    now: Date,
    db: PrismaDbClient,
  ): Promise<boolean> {
    const result = await db.adminInvitation.updateMany({
      where: {
        id: invitationId,
        consumedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        consumedAt: now,
      },
    });
    return result.count === 1;
  }

  public async createFirstLoginChallenge(
    params: {
      userId: string;
      invitationId: string;
      tokenDigest: string;
      expiresAt: Date;
    },
    db: PrismaDbClient,
  ) {
    return db.firstLoginChallenge.create({
      data: {
        userId: params.userId,
        invitationId: params.invitationId,
        tokenDigest: params.tokenDigest,
        expiresAt: params.expiresAt,
      },
    });
  }

  public async findFirstLoginChallengeByDigest(
    tokenDigest: string,
    db: PrismaDbClient = prisma,
  ) {
    return db.firstLoginChallenge.findUnique({
      where: { tokenDigest },
      include: {
        user: {
          select: {
            id: true,
            organizationId: true,
            fullName: true,
            email: true,
            passwordHash: true,
            isActive: true,
            isSuperAdmin: true,
            mustChangePassword: true,
          },
        },
        invitation: {
          select: {
            id: true,
            userId: true,
            revokedAt: true,
          },
        },
      },
    });
  }

  public async consumeFirstLoginChallengeAtomically(
    challengeId: string,
    now: Date,
    db: PrismaDbClient,
  ): Promise<boolean> {
    const result = await db.firstLoginChallenge.updateMany({
      where: {
        id: challengeId,
        consumedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        consumedAt: now,
      },
    });
    return result.count === 1;
  }
}

export const adminRepository = new AdminRepository();
