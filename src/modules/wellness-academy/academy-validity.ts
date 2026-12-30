import type { CourseValidityUnit } from '@prisma/client';
import { DateTime } from 'luxon';

/**
 * Pure Luxon course validity calculator.
 * Month-end & leap-year rule (standard calendar clamping):
 * - Adding 1 MONTH to Jan 31 -> Feb 28 (non-leap) or Feb 29 (leap year).
 * - Adding 1 YEAR to Feb 29, 2024 -> Feb 28, 2025.
 * - Preserves exact local wall-clock time-of-day in the configured timezone (default Asia/Kolkata).
 */
export function calculateCourseExpiry(
  activatedAt: Date,
  unit: CourseValidityUnit,
  value: number,
  timezone = 'Asia/Kolkata',
): Date | null {
  if (unit === 'LIFETIME') {
    return null;
  }

  const start = DateTime.fromJSDate(activatedAt, { zone: timezone });
  const safeVal = Math.max(1, Math.floor(value));

  switch (unit) {
    case 'DAYS':
      return start.plus({ days: safeVal }).toUTC().toJSDate();
    case 'MONTHS':
      return start.plus({ months: safeVal }).toUTC().toJSDate();
    case 'YEARS':
      return start.plus({ years: safeVal }).toUTC().toJSDate();
    default:
      return start.plus({ days: 365 }).toUTC().toJSDate();
  }
}

/**
 * Strictly checks live access using current timestamp (never relying solely on cron jobs).
 */
export function isEnrolmentCurrentlyActive(
  accessStatus: string,
  expiresAt: Date | null,
  now: Date = new Date(),
): boolean {
  if (accessStatus !== 'ACTIVE') return false;
  if (expiresAt === null) return true; // LIFETIME
  return now.getTime() < expiresAt.getTime();
}

/**
 * Ensures short-lived signed URL TTL never exceeds remaining course access window.
 */
export function computeBoundedSignedUrlTtl(
  defaultTtlSeconds: number,
  expiresAt: Date | null,
  now: Date = new Date(),
): number {
  if (!expiresAt) return defaultTtlSeconds;
  const remainingSeconds = Math.floor((expiresAt.getTime() - now.getTime()) / 1000);
  if (remainingSeconds <= 0) return 0;
  return Math.max(1, Math.min(defaultTtlSeconds, remainingSeconds));
}
