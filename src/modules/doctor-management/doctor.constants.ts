import type { DoctorCapability, HrWeekday } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';
import {
  formatDateOnly,
  isPgErrorCode,
  isPrismaUniqueError,
  isValidIanaTimezone,
  isValidIsoCalendarDate,
  normalizeComparisonKey,
  normalizeDisplayName,
  parseIsoDateOnly,
  sanitizeDownloadFilename,
  UUID_REGEX,
} from '../hrms/hrms.constants.js';

export {
  formatDateOnly,
  isPgErrorCode,
  isPrismaUniqueError,
  isValidIanaTimezone,
  isValidIsoCalendarDate,
  normalizeComparisonKey,
  normalizeDisplayName,
  parseIsoDateOnly,
  sanitizeDownloadFilename,
  UUID_REGEX,
};

export const DEFAULT_DOCTOR_TIMEZONE = 'Asia/Kolkata';
export const DEFAULT_SLOT_HOLD_MINUTES = 10;
export const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export const ALL_DOCTOR_CAPABILITIES: readonly DoctorCapability[] = [
  'DOCTOR_PROFILE_CREATE',
  'DOCTOR_PROFILE_READ',
  'DOCTOR_PROFILE_UPDATE',
  'DOCTOR_PROFILE_ARCHIVE',
  'DOCTOR_PROFILE_RESTORE',
  'DOCTOR_PROFILE_VERIFY',
  'DOCTOR_DOCUMENT_MANAGE',
  'DOCTOR_DOCUMENT_VERIFY',
  'DOCTOR_SPECIALISATION_MANAGE',
  'DOCTOR_BRANCH_ASSIGN',
  'DOCTOR_CONSULTATION_TYPE_MANAGE',
  'DOCTOR_FEE_MANAGE',
  'DOCTOR_SCHEDULE_MANAGE',
  'DOCTOR_AVAILABILITY_MANAGE',
  'DOCTOR_SLOT_MANAGE',
  'DOCTOR_APPOINTMENT_VIEW',
  'DOCTOR_QUEUE_MANAGE',
  'DOCTOR_PATIENT_HISTORY_READ',
  'DOCTOR_CONSULTATION_CREATE',
  'DOCTOR_CONSULTATION_UPDATE',
  'DOCTOR_CONSULTATION_FINALIZE',
  'DOCTOR_CONSULTATION_AMEND',
  'DOCTOR_PRESCRIPTION_CREATE',
  'DOCTOR_PRESCRIPTION_SIGN',
  'DOCTOR_INVESTIGATION_REQUEST',
  'DOCTOR_LAB_REPORT_REVIEW',
  'DOCTOR_FOLLOWUP_MANAGE',
  'DOCTOR_TEMPLATE_MANAGE',
  'DOCTOR_REPORT_VIEW',
  'DOCTOR_REPORT_EXPORT',
  'DOCTOR_REVENUE_VIEW',
  'DOCTOR_PUBLIC_PROFILE_MANAGE',
  'DOCTOR_SIGNATURE_MANAGE',
] as const;

/**
 * Clinical & signing capabilities strictly require:
 * 1) Explicit capability grant (default deny — NEVER inherited by Admins or Module Heads)
 * 2) Active, verified doctor profile linked to an active employee (for clinical writes/signing)
 */
export const CLINICAL_DOCTOR_CAPABILITIES: ReadonlySet<DoctorCapability> = new Set([
  'DOCTOR_PATIENT_HISTORY_READ',
  'DOCTOR_CONSULTATION_CREATE',
  'DOCTOR_CONSULTATION_UPDATE',
  'DOCTOR_CONSULTATION_FINALIZE',
  'DOCTOR_CONSULTATION_AMEND',
  'DOCTOR_PRESCRIPTION_CREATE',
  'DOCTOR_PRESCRIPTION_SIGN',
  'DOCTOR_INVESTIGATION_REQUEST',
  'DOCTOR_LAB_REPORT_REVIEW',
  'DOCTOR_FOLLOWUP_MANAGE',
  'DOCTOR_SIGNATURE_MANAGE',
]);

/**
 * Capabilities that even Super Admin cannot use to sign prescriptions on behalf of a doctor
 * without an active doctor profile.
 */
export const REQUIRES_ACTIVE_DOCTOR_PROFILE: ReadonlySet<DoctorCapability> = new Set([
  'DOCTOR_CONSULTATION_CREATE',
  'DOCTOR_CONSULTATION_UPDATE',
  'DOCTOR_CONSULTATION_FINALIZE',
  'DOCTOR_CONSULTATION_AMEND',
  'DOCTOR_PRESCRIPTION_CREATE',
  'DOCTOR_PRESCRIPTION_SIGN',
  'DOCTOR_INVESTIGATION_REQUEST',
  'DOCTOR_LAB_REPORT_REVIEW',
]);

/**
 * Non-clinical capabilities that require explicit grant for Admins too (never blindly inherited).
 */
export const EXPLICIT_GRANT_ONLY_ADMIN_CAPABILITIES: ReadonlySet<DoctorCapability> = new Set([
  ...CLINICAL_DOCTOR_CAPABILITIES,
  'DOCTOR_PROFILE_VERIFY',
  'DOCTOR_DOCUMENT_VERIFY',
  'DOCTOR_REPORT_EXPORT',
  'DOCTOR_REVENUE_VIEW',
  'DOCTOR_PUBLIC_PROFILE_MANAGE',
]);

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120);
}

export function timeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  return Number(hStr) * 60 + Number(mStr);
}

export function isTimeRangeOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
  bufferMinutes = 0,
): boolean {
  const a0 = timeToMinutes(aStart);
  const a1 = timeToMinutes(aEnd) + bufferMinutes;
  const b0 = timeToMinutes(bStart);
  const b1 = timeToMinutes(bEnd) + bufferMinutes;
  return a0 < b1 && b0 < a1;
}

export function getWeekdayForIsoDate(isoDate: string, timezone = DEFAULT_DOCTOR_TIMEZONE): HrWeekday {
  const dt = DateTime.fromISO(isoDate, { zone: timezone });
  const map: Record<number, HrWeekday> = {
    1: 'MONDAY',
    2: 'TUESDAY',
    3: 'WEDNESDAY',
    4: 'THURSDAY',
    5: 'FRIDAY',
    6: 'SATURDAY',
    7: 'SUNDAY',
  };
  return map[dt.weekday] ?? 'MONDAY';
}

export function localDateTimeToUtc(
  isoDate: string,
  hhmm: string,
  timezone = DEFAULT_DOCTOR_TIMEZONE,
): Date {
  const dt = DateTime.fromISO(`${isoDate}T${hhmm}:00`, { zone: timezone });
  return dt.toUTC().toJSDate();
}

export function getTodayIsoDateInTimezone(timezone = DEFAULT_DOCTOR_TIMEZONE): string {
  return DateTime.now().setZone(timezone).toISODate() ?? formatDateOnly(new Date());
}

export function addDaysIso(isoDate: string, days: number): string {
  return DateTime.fromISO(isoDate, { zone: 'UTC' }).plus({ days }).toISODate() ?? isoDate;
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const a = DateTime.fromISO(fromIso, { zone: 'UTC' });
  const b = DateTime.fromISO(toIso, { zone: 'UTC' });
  return Math.round(b.diff(a, 'days').days);
}

export function calculateExperienceYears(
  practiceStartDate: Date | null | undefined,
  overrideYears?: number | null,
): number | null {
  if (overrideYears !== null && overrideYears !== undefined) return Math.max(0, overrideYears);
  if (!practiceStartDate) return null;
  const start = DateTime.fromJSDate(practiceStartDate, { zone: 'UTC' });
  const years = Math.floor(DateTime.utc().diff(start, 'years').years);
  return Math.max(0, years);
}

export function calculateBmi(
  heightCm: Prisma.Decimal | number | null | undefined,
  weightKg: Prisma.Decimal | number | null | undefined,
): Prisma.Decimal | null {
  if (heightCm === null || heightCm === undefined || weightKg === null || weightKg === undefined) {
    return null;
  }
  const h = new Prisma.Decimal(heightCm);
  const w = new Prisma.Decimal(weightKg);
  if (h.lte(0) || w.lte(0)) return null;
  const heightMeters = h.div(100);
  return w.div(heightMeters.mul(heightMeters)).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function toDecimal(value: string | number | Prisma.Decimal): Prisma.Decimal {
  return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(value);
}

export function isPgExclusionError(err: unknown): boolean {
  return isPgErrorCode(err, '23P01');
}

export function isPgCheckError(err: unknown): boolean {
  return isPgErrorCode(err, '23514');
}

export function buildPagination(page: number, limit: number, totalRecords: number) {
  return {
    page,
    limit,
    totalRecords,
    totalPages: Math.max(1, Math.ceil(totalRecords / limit)),
  };
}

export function csvEscapeFormulaSafe(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str =
    typeof value === 'string'
      ? value
      : typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint'
        ? String(value)
        : value instanceof Date
          ? value.toISOString()
          : JSON.stringify(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
