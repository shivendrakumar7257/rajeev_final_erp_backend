import type { Request, Response } from 'express';
import { DateTime } from 'luxon';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/apiError.js';
import { extractClientIp, extractUserAgent } from '../../utils/device.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';
import {
  DEFAULT_PATIENT_TIMEZONE,
  DEFAULT_UHID_PADDING,
  DEFAULT_UHID_PREFIX,
  formatUhid,
} from './patient.constants.js';

export function getAuth(req: Request): AdminAuthorizationContext {
  if (!req.auth) {
    throw ApiError.unauthorized('Authentication required', 'UNAUTHORIZED');
  }
  return {
    userId: req.auth.userId,
    organizationId: req.auth.organizationId,
    isSuperAdmin: req.auth.isSuperAdmin,
  };
}

export function getAuditMeta(req: Request, res: Response): RequestAuditMeta {
  return {
    requestId: (res.locals as { requestId?: string }).requestId ?? 'unknown',
    ipAddress: extractClientIp(req.ip),
    userAgent: extractUserAgent(req.header('user-agent')),
  };
}

export function getParam(req: Request, key: string): string {
  const val = (req.params as Record<string, string | undefined>)[key];
  if (!val) {
    throw ApiError.validation([{ field: key, message: `${key} is required` }]);
  }
  return val;
}

export function getValidatedQuery<T>(res: Response): T {
  return (res.locals as { validated?: { query?: T } }).validated?.query as T;
}

export function getValidatedBody<T>(req: Request, res: Response): T {
  return ((res.locals as { validated?: { body?: T } }).validated?.body ?? req.body) as T;
}

/**
 * Resolve HMAC secret for patient OTPs and identifier blind indexes.
 * Never reuses JWT_ACCESS_SECRET; uses dedicated env secret in prod/when configured.
 */
export function getPatientOtpHmacSecret(): string {
  if (env.PATIENT_OTP_HMAC_SECRET && env.PATIENT_OTP_HMAC_SECRET.length >= 32) {
    return env.PATIENT_OTP_HMAC_SECRET;
  }
  if (env.IS_PRODUCTION) {
    throw ApiError.internal(
      'PATIENT_OTP_HMAC_SECRET must be configured in production.',
      'CONFIGURATION_ERROR',
    );
  }
  // Ephemeral deterministic secret for non-production only when unset
  return env.AADHAAR_HMAC_SECRET || 'dev_only_patient_otp_hmac_secret_do_not_use_in_prod_9f8e7d6c';
}

export function getPatientIdentifierHmacSecret(): string {
  if (env.AADHAAR_HMAC_SECRET && env.AADHAAR_HMAC_SECRET.length >= 32) {
    return env.AADHAAR_HMAC_SECRET;
  }
  if (env.IS_PRODUCTION) {
    throw ApiError.internal(
      'AADHAAR_HMAC_SECRET must be configured in production.',
      'CONFIGURATION_ERROR',
    );
  }
  return 'dev_only_patient_id_hmac_secret_do_not_use_in_prod_5b4a3c2d1e';
}

/**
 * Transaction-safe, concurrency-safe permanent UHID allocator.
 * Uses PostgreSQL INSERT ... ON CONFLICT DO UPDATE RETURNING on `patient_uhid_counters`.
 * Never uses COUNT(*) + 1. Never reuses archived or merged UHIDs.
 */
export async function allocateNextUhid(
  tx: PrismaDbClient,
  organizationId: string,
  options: {
    uhidPrefix?: string;
    uhidPadding?: number;
    uhidUseYear?: boolean;
    timezone?: string;
  } = {},
): Promise<{ uhid: string; patientNumber: number; yearKey: number }> {
  const tz = options.timezone ?? DEFAULT_PATIENT_TIMEZONE;
  const useYear = options.uhidUseYear ?? true;
  const yearKey = useYear ? DateTime.now().setZone(tz).year : 0;
  const prefix = options.uhidPrefix ?? DEFAULT_UHID_PREFIX;
  const padding = options.uhidPadding ?? DEFAULT_UHID_PADDING;

  const rows = await tx.$queryRaw<Array<{ last_value: number }>>`
    INSERT INTO "patient_uhid_counters" ("organization_id", "year", "last_value", "updated_at")
    VALUES (${organizationId}::uuid, ${yearKey}::int, 1, NOW())
    ON CONFLICT ("organization_id", "year")
    DO UPDATE SET
      "last_value" = "patient_uhid_counters"."last_value" + 1,
      "updated_at" = NOW()
    RETURNING "last_value"
  `;

  const seq = rows[0]?.last_value ?? 1;
  return {
    uhid: formatUhid(prefix, seq, padding, useYear ? yearKey : null),
    patientNumber: seq,
    yearKey,
  };
}
