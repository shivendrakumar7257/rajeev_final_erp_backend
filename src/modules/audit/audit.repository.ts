import type { AuditAction, Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';

export type PrismaDbClient = typeof prisma | Prisma.TransactionClient;

export interface CreateAuditLogData {
  organizationId?: string | null;
  actorId?: string | null;
  action: AuditAction;
  entityType: string;
  entityId?: string | null;
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Prisma.InputJsonValue;
}

/**
 * Append-only audit repository. Do NOT add update or delete methods.
 */
export class AuditRepository {
  async create(data: CreateAuditLogData, db: PrismaDbClient = prisma): Promise<void> {
    await db.auditLog.create({
      data: {
        organizationId: data.organizationId ?? null,
        actorId: data.actorId ?? null,
        action: data.action,
        entityType: data.entityType,
        entityId: data.entityId ?? null,
        requestId: data.requestId ?? null,
        ipAddress: data.ipAddress ?? null,
        userAgent: data.userAgent ?? null,
        metadata: data.metadata,
      },
    });
  }
}

export const auditRepository = new AuditRepository();
