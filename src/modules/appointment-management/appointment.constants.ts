import type { AppointmentCapability, AppointmentStatus, AppointmentQueueStatus } from '@prisma/client';
import crypto from 'node:crypto';
import { DateTime } from 'luxon';
import type { PrismaDbClient } from '../audit/audit.repository.js';
import {
  addDaysIso,
  buildPagination,
  csvEscapeFormulaSafe,
  formatDateOnly,
  getTodayIsoDateInTimezone,
  isPgCheckError,
  isPgErrorCode,
  isPrismaUniqueError,
  isValidIanaTimezone,
  isValidIsoCalendarDate,
  parseIsoDateOnly,
  sanitizeDownloadFilename,
  toDecimal,
  UUID_REGEX,
} from '../doctor-management/doctor.constants.js';

export {
  addDaysIso,
  buildPagination,
  csvEscapeFormulaSafe,
  formatDateOnly,
  getTodayIsoDateInTimezone,
  isPgCheckError,
  isPgErrorCode,
  isPrismaUniqueError,
  isValidIanaTimezone,
  isValidIsoCalendarDate,
  parseIsoDateOnly,
  sanitizeDownloadFilename,
  toDecimal,
  UUID_REGEX,
};

export const DEFAULT_APPOINTMENT_TIMEZONE = 'Asia/Kolkata';

export const ALL_APPOINTMENT_CAPABILITIES: readonly AppointmentCapability[] = [
  'APPOINTMENT_CREATE',
  'APPOINTMENT_READ',
  'APPOINTMENT_CONFIRM',
  'APPOINTMENT_RESCHEDULE',
  'APPOINTMENT_CANCEL',
  'APPOINTMENT_CHECKIN',
  'APPOINTMENT_NO_SHOW',
  'APPOINTMENT_REASSIGN',
  'APPOINTMENT_TOKEN_GENERATE',
  'APPOINTMENT_QUEUE_MANAGE',
  'APPOINTMENT_PRIORITY_OVERRIDE',
  'APPOINTMENT_WAITLIST_MANAGE',
  'APPOINTMENT_POLICY_MANAGE',
  'APPOINTMENT_LEAVE_REVIEW',
  'APPOINTMENT_REPORT_READ',
  'APPOINTMENT_REPORT_EXPORT',
  'APPOINTMENT_OVERRIDE',
] as const;

/**
 * Explicit Appointment Lifecycle State Machine.
 * Payment state is tracked SEPARATELY (`paymentStatusProjection`).
 */
export const ALLOWED_APPOINTMENT_TRANSITIONS: Record<AppointmentStatus, ReadonlySet<AppointmentStatus>> = {
  DRAFT: new Set(['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'CONFIRMED', 'CANCELLED']),
  PENDING_PAYMENT: new Set(['CONFIRMED', 'EXPIRED', 'CANCELLED', 'REQUIRES_REVIEW']),
  PENDING_CONFIRMATION: new Set(['CONFIRMED', 'CANCELLED', 'RESCHEDULED', 'REQUIRES_REVIEW']),
  CONFIRMED: new Set(['CHECKED_IN', 'WAITING', 'CANCELLED', 'RESCHEDULED', 'NO_SHOW', 'REQUIRES_REVIEW']),
  CHECKED_IN: new Set(['WAITING', 'IN_CONSULTATION', 'CANCELLED', 'NO_SHOW']),
  WAITING: new Set(['IN_CONSULTATION', 'CHECKED_IN', 'CANCELLED', 'NO_SHOW']),
  IN_CONSULTATION: new Set(['COMPLETED', 'WAITING']),
  COMPLETED: new Set([]),
  CANCELLED: new Set([]),
  RESCHEDULED: new Set(['CONFIRMED', 'CHECKED_IN', 'CANCELLED', 'NO_SHOW']),
  NO_SHOW: new Set(['CHECKED_IN', 'RESCHEDULED']),
  EXPIRED: new Set(['REQUIRES_REVIEW', 'CONFIRMED']), // Controlled late-payment recovery only
  REQUIRES_REVIEW: new Set(['CONFIRMED', 'RESCHEDULED', 'CANCELLED']),
};

export const ALLOWED_QUEUE_TRANSITIONS: Record<AppointmentQueueStatus, ReadonlySet<AppointmentQueueStatus>> = {
  WAITING: new Set(['CALLED', 'IN_CONSULTATION', 'ON_HOLD', 'SKIPPED', 'CANCELLED', 'NO_SHOW']),
  CALLED: new Set(['IN_CONSULTATION', 'RECALLED', 'WAITING', 'ON_HOLD', 'SKIPPED', 'CANCELLED', 'NO_SHOW']),
  RECALLED: new Set(['IN_CONSULTATION', 'CALLED', 'ON_HOLD', 'SKIPPED', 'CANCELLED', 'NO_SHOW']),
  IN_CONSULTATION: new Set(['COMPLETED', 'ON_HOLD', 'WAITING']),
  ON_HOLD: new Set(['WAITING', 'CALLED', 'RECALLED', 'IN_CONSULTATION', 'SKIPPED', 'CANCELLED']),
  SKIPPED: new Set(['WAITING', 'CALLED', 'RECALLED', 'CANCELLED', 'NO_SHOW']),
  COMPLETED: new Set([]),
  CANCELLED: new Set([]),
  NO_SHOW: new Set([]),
};

export const PRIORITY_RANK_MAP: Record<string, number> = {
  NORMAL: 0,
  SENIOR_CITIZEN: 20,
  PEDIATRIC: 20,
  DIFFERENTLY_ABLED: 30,
  PREGNANT: 30,
  VIP: 40,
  CLINICIAN_URGENT: 100,
};

export async function nextAppointmentNumber(
  tx: PrismaDbClient,
  organizationId: string,
  prefix = 'APT',
  timezone = DEFAULT_APPOINTMENT_TIMEZONE,
): Promise<string> {
  const year = DateTime.now().setZone(timezone).year;
  const rows = await tx.$queryRaw<Array<{ last_value: number; year: number }>>`
    INSERT INTO "appointment_number_counters" ("organization_id", "year", "last_value", "updated_at")
    VALUES (${organizationId}::uuid, ${year}::int, 1, NOW())
    ON CONFLICT ("organization_id")
    DO UPDATE SET
      "last_value" = CASE WHEN "appointment_number_counters"."year" = ${year}::int THEN "appointment_number_counters"."last_value" + 1 ELSE 1 END,
      "year" = ${year}::int,
      "updated_at" = NOW()
    RETURNING "last_value", "year"
  `;
  const row = rows[0] ?? { last_value: 1, year };
  const cleanPrefix = prefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'APT';
  return `${cleanPrefix}-${row.year}-${String(row.last_value).padStart(6, '0')}`;
}

export function generatePublicBookingRef(): string {
  return `BK-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
}

export async function nextDailyTokenSequence(
  tx: PrismaDbClient,
  organizationId: string,
  scopeKey: string,
  businessDate: Date,
): Promise<number> {
  const dateStr = formatDateOnly(businessDate);
  const rows = await tx.$queryRaw<Array<{ last_value: number }>>`
    INSERT INTO "appointment_token_counters" ("organization_id", "scope_key", "business_date", "last_value", "updated_at")
    VALUES (${organizationId}::uuid, ${scopeKey}, ${dateStr}::date, 1, NOW())
    ON CONFLICT ("organization_id", "scope_key", "business_date")
    DO UPDATE SET "last_value" = "appointment_token_counters"."last_value" + 1, "updated_at" = NOW()
    RETURNING "last_value"
  `;
  return rows[0]?.last_value ?? 1;
}

export function formatTokenNumber(scopePrefix: string, seq: number): string {
  const clean = scopePrefix.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20);
  return `${clean}-${String(seq).padStart(3, '0')}`;
}
