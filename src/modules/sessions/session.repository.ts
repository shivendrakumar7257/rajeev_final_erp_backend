import { prisma } from '../../config/database.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';

export class SessionRepository {
  async createSession(
    data: {
      userId: string;
      ipAddress: string | null;
      userAgent: string | null;
      deviceName: string | null;
      expiresAt: Date;
    },
    db: PrismaDbClient = prisma,
  ) {
    return db.authSession.create({
      data: {
        userId: data.userId,
        ipAddress: data.ipAddress,
        userAgent: data.userAgent,
        deviceName: data.deviceName,
        expiresAt: data.expiresAt,
      },
    });
  }

  async findActiveSessionsByUser(userId: string, now: Date) {
    return prisma.authSession.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { lastUsedAt: 'desc' },
      select: {
        id: true,
        deviceName: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        lastUsedAt: true,
        expiresAt: true,
      },
    });
  }

  async findByIdForUser(sessionId: string, userId: string, db: PrismaDbClient = prisma) {
    return db.authSession.findFirst({
      where: {
        id: sessionId,
        userId,
      },
      select: {
        id: true,
        userId: true,
        revokedAt: true,
        expiresAt: true,
      },
    });
  }

  async touchSession(sessionId: string, now: Date, db: PrismaDbClient = prisma): Promise<void> {
    await db.authSession.update({
      where: { id: sessionId },
      data: { lastUsedAt: now },
    });
  }

  async revokeSessionAndTokens(
    sessionId: string,
    reason: string,
    now: Date,
    db: PrismaDbClient = prisma,
  ): Promise<boolean> {
    const updated = await db.authSession.updateMany({
      where: {
        id: sessionId,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
        revokedReason: reason,
      },
    });

    await db.refreshToken.updateMany({
      where: {
        sessionId,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
      },
    });

    return updated.count === 1;
  }

  async revokeAllUserSessionsAndTokens(
    userId: string,
    reason: string,
    now: Date,
    db: PrismaDbClient = prisma,
  ): Promise<number> {
    const activeSessions = await db.authSession.findMany({
      where: {
        userId,
        revokedAt: null,
      },
      select: { id: true },
    });

    if (activeSessions.length === 0) {
      return 0;
    }

    const sessionIds = activeSessions.map((s) => s.id);

    await db.authSession.updateMany({
      where: {
        id: { in: sessionIds },
        revokedAt: null,
      },
      data: {
        revokedAt: now,
        revokedReason: reason,
      },
    });

    await db.refreshToken.updateMany({
      where: {
        sessionId: { in: sessionIds },
        revokedAt: null,
      },
      data: {
        revokedAt: now,
      },
    });

    return sessionIds.length;
  }
}

export const sessionRepository = new SessionRepository();
