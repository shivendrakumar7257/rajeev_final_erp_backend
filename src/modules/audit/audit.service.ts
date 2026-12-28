import type { AuditAction, Prisma } from '@prisma/client';
import { logger, sanitizeForLog } from '../../config/logger.js';
import { auditRepository, type PrismaDbClient } from './audit.repository.js';

export interface RecordAuditEventInput {
  organizationId?: string | null;
  actorId?: string | null;
  action: AuditAction;
  entityType: string;
  entityId?: string | null;
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

export class AuditService {
  /**
   * Persist an append-only sanitized audit event.
   * When called inside a transaction (`db`), errors propagate so the transaction stays atomic.
   * When called outside a transaction, errors are logged without masking the primary HTTP response.
   */
  async record(input: RecordAuditEventInput, db?: PrismaDbClient): Promise<void> {
    const sanitizedMetadata = input.metadata
      ? (sanitizeForLog(input.metadata) as Prisma.InputJsonValue)
      : undefined;

    const payload = {
      organizationId: input.organizationId ?? null,
      actorId: input.actorId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      requestId: input.requestId ?? null,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ? input.userAgent.slice(0, 512) : null,
      metadata: sanitizedMetadata,
    };

    if (db) {
      await auditRepository.create(payload, db);
      return;
    }

    try {
      await auditRepository.create(payload);
    } catch (err) {
      logger.error(
        {
          action: input.action,
          entityType: input.entityType,
          requestId: input.requestId,
          err: err instanceof Error ? { name: err.name, message: err.message } : undefined,
        },
        'Failed to persist audit log event',
      );
    }
  }
}

export const auditService = new AuditService();
