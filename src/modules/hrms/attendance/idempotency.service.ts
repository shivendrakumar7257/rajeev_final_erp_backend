import crypto from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { ApiError } from '../../../utils/apiError.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { getTrustedServerNow } from './clock.js';

function stableStringify(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

export function computeIdempotencyPayloadHash(payload: unknown): string {
  return crypto.createHash('sha256').update(stableStringify(payload)).digest('hex');
}

export interface IdempotencyLookupResult {
  hit: boolean;
  responseStatus?: number;
  responseBody?: Record<string, unknown>;
}

export async function checkIdempotencyRecord(
  params: {
    organizationId: string;
    actorUserId: string;
    endpoint: string;
    idempotencyKey: string | undefined;
    payloadHash: string;
  },
  db: PrismaDbClient = prisma,
): Promise<IdempotencyLookupResult> {
  if (!params.idempotencyKey) return { hit: false };
  const key = params.idempotencyKey.trim();
  if (!key) return { hit: false };

  const existing = await db.attendanceIdempotencyRecord.findUnique({
    where: {
      organizationId_actorUserId_endpoint_idempotencyKey: {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        endpoint: params.endpoint,
        idempotencyKey: key,
      },
    },
  });

  if (!existing) return { hit: false };
  if (existing.expiresAt <= getTrustedServerNow()) {
    await db.attendanceIdempotencyRecord.delete({ where: { id: existing.id } }).catch(() => undefined);
    return { hit: false };
  }

  if (existing.payloadHash !== params.payloadHash) {
    throw ApiError.conflict(
      'Idempotency-Key was already used with a different request payload',
      'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD',
    );
  }

  return {
    hit: true,
    responseStatus: existing.responseStatus,
    responseBody: existing.responseBody as Record<string, unknown>,
  };
}

export async function saveIdempotencyRecord(
  params: {
    organizationId: string;
    actorUserId: string;
    endpoint: string;
    idempotencyKey: string | undefined;
    payloadHash: string;
    responseStatus: number;
    responseBody: Record<string, unknown>;
  },
  db: PrismaDbClient = prisma,
): Promise<void> {
  if (!params.idempotencyKey) return;
  const key = params.idempotencyKey.trim();
  if (!key) return;

  const expiresAt = new Date(
    getTrustedServerNow().getTime() + env.ATTENDANCE_IDEMPOTENCY_TTL_HOURS * 60 * 60 * 1000,
  );

  await db.attendanceIdempotencyRecord.upsert({
    where: {
      organizationId_actorUserId_endpoint_idempotencyKey: {
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        endpoint: params.endpoint,
        idempotencyKey: key,
      },
    },
    create: {
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      endpoint: params.endpoint,
      idempotencyKey: key,
      payloadHash: params.payloadHash,
      responseStatus: params.responseStatus,
      responseBody: params.responseBody as Prisma.InputJsonValue,
      expiresAt,
    },
    update: {
      payloadHash: params.payloadHash,
      responseStatus: params.responseStatus,
      responseBody: params.responseBody as Prisma.InputJsonValue,
      expiresAt,
    },
  });
}
