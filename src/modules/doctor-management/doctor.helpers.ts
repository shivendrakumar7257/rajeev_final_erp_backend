import type { Request, Response } from 'express';
import type { PrismaDbClient } from '../audit/audit.repository.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import { extractClientIp, extractUserAgent } from '../../utils/device.js';
import { ApiError } from '../../utils/apiError.js';
import { DateTime } from 'luxon';
import { DEFAULT_DOCTOR_TIMEZONE } from './doctor.constants.js';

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

export async function nextDoctorCode(
  tx: PrismaDbClient,
  organizationId: string,
): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ last_value: number }>>`
    INSERT INTO "doctor_code_counters" ("organization_id", "last_value", "updated_at")
    VALUES (${organizationId}::uuid, 1, NOW())
    ON CONFLICT ("organization_id")
    DO UPDATE SET "last_value" = "doctor_code_counters"."last_value" + 1, "updated_at" = NOW()
    RETURNING "last_value"
  `;
  const seq = rows[0]?.last_value ?? 1;
  return `DOC-${String(seq).padStart(4, '0')}`;
}

async function nextYearlyCode(
  tx: PrismaDbClient,
  tableName:
    | 'clinical_encounter_counters'
    | 'prescription_number_counters'
    | 'investigation_request_counters'
    | 'follow_up_number_counters',
  prefix: string,
  organizationId: string,
  timezone = DEFAULT_DOCTOR_TIMEZONE,
): Promise<string> {
  const currentYear = DateTime.now().setZone(timezone).year;
  // Atomic yearly rollover counter using organization-scoped upsert
  const rows = await tx.$queryRawUnsafe<Array<{ last_value: number; year: number }>>(
    `
    INSERT INTO "${tableName}" ("organization_id", "year", "last_value", "updated_at")
    VALUES ($1::uuid, $2::int, 1, NOW())
    ON CONFLICT ("organization_id")
    DO UPDATE SET
      "last_value" = CASE WHEN "${tableName}"."year" = $2::int THEN "${tableName}"."last_value" + 1 ELSE 1 END,
      "year" = $2::int,
      "updated_at" = NOW()
    RETURNING "last_value", "year"
    `,
    organizationId,
    currentYear,
  );
  const row = rows[0] ?? { last_value: 1, year: currentYear };
  return `${prefix}-${row.year}-${String(row.last_value).padStart(6, '0')}`;
}

export function nextEncounterNumber(tx: PrismaDbClient, organizationId: string, tz?: string) {
  return nextYearlyCode(tx, 'clinical_encounter_counters', 'ENC', organizationId, tz);
}

export function nextPrescriptionNumber(tx: PrismaDbClient, organizationId: string, tz?: string) {
  return nextYearlyCode(tx, 'prescription_number_counters', 'RX', organizationId, tz);
}

export function nextInvestigationRequestNumber(tx: PrismaDbClient, organizationId: string, tz?: string) {
  return nextYearlyCode(tx, 'investigation_request_counters', 'INV', organizationId, tz);
}

export function nextFollowUpNumber(tx: PrismaDbClient, organizationId: string, tz?: string) {
  return nextYearlyCode(tx, 'follow_up_number_counters', 'FUP', organizationId, tz);
}
