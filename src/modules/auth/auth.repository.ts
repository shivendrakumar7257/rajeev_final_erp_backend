import type { LoginStatus, Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';
import { SAFE_ORGANIZATION_SELECT } from './auth.mappers.js';
import type { LoginHistoryQuery } from './auth.validation.js';

export class AuthRepository {
  async findUserByEmail(email: string, db: PrismaDbClient = prisma) {
    return db.user.findUnique({
      where: { email },
      include: {
        organization: { select: SAFE_ORGANIZATION_SELECT },
      },
    });
  }

  async findUserByMobile(mobile: string, db: PrismaDbClient = prisma) {
    return db.user.findUnique({
      where: { mobile },
      include: {
        organization: { select: SAFE_ORGANIZATION_SELECT },
      },
    });
  }

  async findUserWithPasswordById(userId: string, db: PrismaDbClient = prisma) {
    return db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        organizationId: true,
        passwordHash: true,
        isActive: true,
        isSuperAdmin: true,
        mustChangePassword: true,
      },
    });
  }

  /**
   * Atomically increment failed login attempts and apply temporary account lock
   * when threshold is reached. Resets the counter if a previous lock has already expired.
   */
  async recordFailedLoginAttemptAtomic(
    userId: string,
    maxAttempts: number,
    lockDurationMs: number,
  ): Promise<{ failedLoginAttempts: number; lockedUntil: Date | null; justLocked: boolean }> {
    const now = new Date();
    const lockUntilCandidate = new Date(now.getTime() + lockDurationMs);

    const rows = await prisma.$queryRaw<
      Array<{ failed_login_attempts: number; locked_until: Date | null }>
    >`
      UPDATE "users"
      SET
        "failed_login_attempts" = CASE
          WHEN "locked_until" IS NOT NULL AND "locked_until" <= ${now}::timestamptz THEN 1
          ELSE "failed_login_attempts" + 1
        END,
        "locked_until" = CASE
          WHEN (
            CASE
              WHEN "locked_until" IS NOT NULL AND "locked_until" <= ${now}::timestamptz THEN 1
              ELSE "failed_login_attempts" + 1
            END
          ) >= ${maxAttempts}::integer THEN ${lockUntilCandidate}::timestamptz
          ELSE NULL
        END,
        "updated_at" = ${now}::timestamptz
      WHERE "id" = ${userId}::uuid
      RETURNING "failed_login_attempts", "locked_until"
    `;

    const updated = rows[0];
    const attempts = updated?.failed_login_attempts ?? 1;
    const lockedUntil = updated?.locked_until ? new Date(updated.locked_until) : null;
    const justLocked = attempts === maxAttempts && lockedUntil !== null;

    return {
      failedLoginAttempts: attempts,
      lockedUntil,
      justLocked,
    };
  }

  async resetLoginFailuresAndUpdateLastLogin(
    userId: string,
    now: Date,
    db: PrismaDbClient = prisma,
  ): Promise<void> {
    await db.user.update({
      where: { id: userId },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: now,
      },
    });
  }

  async updatePasswordAndResetSecurity(
    userId: string,
    newPasswordHash: string,
    now: Date,
    db: PrismaDbClient = prisma,
  ): Promise<void> {
    await db.user.update({
      where: { id: userId },
      data: {
        passwordHash: newPasswordHash,
        passwordChangedAt: now,
        mustChangePassword: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });
  }

  async createRefreshToken(
    data: {
      sessionId: string;
      tokenHash: string;
      expiresAt: Date;
    },
    db: PrismaDbClient = prisma,
  ) {
    return db.refreshToken.create({
      data: {
        sessionId: data.sessionId,
        tokenHash: data.tokenHash,
        expiresAt: data.expiresAt,
      },
    });
  }

  async findRefreshTokenWithSession(tokenHash: string, db: PrismaDbClient = prisma) {
    return db.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        session: {
          include: {
            user: {
              select: {
                id: true,
                organizationId: true,
                isActive: true,
                isSuperAdmin: true,
              },
            },
          },
        },
      },
    });
  }

  async consumeRefreshTokenAtomically(
    tokenId: string,
    now: Date,
    db: PrismaDbClient = prisma,
  ): Promise<boolean> {
    const result = await db.refreshToken.updateMany({
      where: {
        id: tokenId,
        usedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        usedAt: now,
      },
    });
    return result.count === 1;
  }

  async linkReplacedToken(
    oldTokenId: string,
    newTokenId: string,
    db: PrismaDbClient = prisma,
  ): Promise<void> {
    await db.refreshToken.update({
      where: { id: oldTokenId },
      data: { replacedByTokenId: newTokenId },
    });
  }

  async createLoginHistory(
    data: {
      userId: string | null;
      attemptedIdentifier: string;
      ipAddress: string | null;
      userAgent: string | null;
      status: LoginStatus;
      failureReason?: string | null;
    },
    db: PrismaDbClient = prisma,
  ): Promise<void> {
    await db.loginHistory.create({
      data: {
        userId: data.userId,
        attemptedIdentifier: data.attemptedIdentifier,
        ipAddress: data.ipAddress,
        userAgent: data.userAgent,
        status: data.status,
        failureReason: data.failureReason ?? null,
      },
    });
  }

  async listLoginHistory(userId: string, query: LoginHistoryQuery) {
    const where: Prisma.LoginHistoryWhereInput = {
      userId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.dateFrom || query.dateTo
        ? {
            createdAt: {
              ...(query.dateFrom ? { gte: new Date(query.dateFrom) } : {}),
              ...(query.dateTo ? { lte: new Date(query.dateTo) } : {}),
            },
          }
        : {}),
    };

    const skip = (query.page - 1) * query.limit;

    const [items, total] = await Promise.all([
      prisma.loginHistory.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
        select: {
          id: true,
          attemptedIdentifier: true,
          ipAddress: true,
          userAgent: true,
          status: true,
          failureReason: true,
          createdAt: true,
        },
      }),
      prisma.loginHistory.count({ where }),
    ]);

    return { items, total };
  }
}

export const authRepository = new AuthRepository();
