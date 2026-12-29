import type { HrWeekday } from '@prisma/client';
import { DateTime } from 'luxon';

export const LOCAL_TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidLocalTime(value: string): boolean {
  return LOCAL_TIME_REGEX.test(value);
}

export function localTimeToMinutes(hhmm: string): number {
  const match = LOCAL_TIME_REGEX.exec(hhmm);
  if (!match) {
    throw new Error(`Invalid local time format: ${hhmm}`);
  }
  return Number.parseInt(match[1]!, 10) * 60 + Number.parseInt(match[2]!, 10);
}

/**
 * Duration in whole seconds between two local HH:MM times on a reference day,
 * respecting endsNextDay (or automatic overnight wrap if end <= start when endsNextDay is true).
 */
export function computeLocalSegmentDurationMinutes(
  startTime: string,
  endTime: string,
  endsNextDay: boolean,
): number {
  const startMin = localTimeToMinutes(startTime);
  const endMin = localTimeToMinutes(endTime);
  const raw = endsNextDay ? endMin + 1440 - startMin : endMin - startMin;
  return raw;
}

/**
 * Resolve a calendar duty date (YYYY-MM-DD) and local wall-clock time (HH:MM)
 * in an IANA timezone into an exact UTC Date (DST-safe via Luxon).
 */
export function resolveLocalDateTimeToUtc(
  isoDate: string,
  hhmm: string,
  timezone: string,
  dayOffset = 0,
): Date {
  const [hourStr, minuteStr] = hhmm.split(':');
  const hour = Number.parseInt(hourStr!, 10);
  const minute = Number.parseInt(minuteStr!, 10);

  const dt = DateTime.fromISO(isoDate, { zone: timezone }).plus({ days: dayOffset }).set({
    hour,
    minute,
    second: 0,
    millisecond: 0,
  });

  if (!dt.isValid) {
    throw new Error(`Invalid date/time/timezone resolution: ${isoDate} ${hhmm} ${timezone}`);
  }

  // Luxon automatically shifts spring-forward gaps forward to a valid local instant
  return dt.toUTC().toJSDate();
}

export function getDutyDateInTimezone(instant: Date, timezone: string): string {
  const dt = DateTime.fromJSDate(instant, { zone: timezone });
  if (!dt.isValid) {
    return instant.toISOString().slice(0, 10);
  }
  return dt.toFormat('yyyy-MM-dd');
}

const LUXON_WEEKDAY_MAP: Record<number, HrWeekday> = {
  1: 'MONDAY',
  2: 'TUESDAY',
  3: 'WEDNESDAY',
  4: 'THURSDAY',
  5: 'FRIDAY',
  6: 'SATURDAY',
  7: 'SUNDAY',
};

export function getWeekdayForIsoDate(isoDate: string, timezone = 'UTC'): HrWeekday {
  const dt = DateTime.fromISO(isoDate, { zone: timezone });
  return LUXON_WEEKDAY_MAP[dt.weekday] ?? 'MONDAY';
}

export function listIsoDatesInRange(startIso: string, endIso: string): string[] {
  const dates: string[] = [];
  let current = DateTime.fromISO(startIso, { zone: 'UTC' }).startOf('day');
  const end = DateTime.fromISO(endIso, { zone: 'UTC' }).startOf('day');
  while (current <= end) {
    dates.push(current.toFormat('yyyy-MM-dd'));
    current = current.plus({ days: 1 });
  }
  return dates;
}

export function getMonthDateRange(year: number, month: number): { startIso: string; endIso: string } {
  const start = DateTime.fromObject({ year, month, day: 1 }, { zone: 'UTC' });
  const end = start.endOf('month');
  return {
    startIso: start.toFormat('yyyy-MM-dd'),
    endIso: end.toFormat('yyyy-MM-dd'),
  };
}

export function secondsBetween(start: Date, end: Date): number {
  const diffMs = end.getTime() - start.getTime();
  return Math.max(0, Math.floor(diffMs / 1000));
}

export function isValidSegmentOrderAndNonOverlapping(
  segments: Array<{ startTime: string; endTime: string; endsNextDay: boolean }>,
): { valid: boolean; reason?: string; totalMinutes: number } {
  if (segments.length === 0) {
    return { valid: false, reason: 'At least one segment is required', totalMinutes: 0 };
  }

  const intervals: Array<{ start: number; end: number; idx: number }> = [];
  let totalMinutes = 0;

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]!;
    const startMin = localTimeToMinutes(seg.startTime);
    const endMin = localTimeToMinutes(seg.endTime);
    const adjustedEnd = seg.endsNextDay ? endMin + 1440 : endMin;
    if (adjustedEnd <= startMin) {
      return {
        valid: false,
        reason: `Segment ${i + 1} must have positive duration`,
        totalMinutes: 0,
      };
    }
    const dur = adjustedEnd - startMin;
    if (dur > 1440) {
      return {
        valid: false,
        reason: `Segment ${i + 1} cannot exceed 24 hours`,
        totalMinutes: 0,
      };
    }
    totalMinutes += dur;
    intervals.push({ start: startMin, end: adjustedEnd, idx: i + 1 });
  }

  intervals.sort((a, b) => a.start - b.start);
  for (let i = 1; i < intervals.length; i += 1) {
    const prev = intervals[i - 1]!;
    const curr = intervals[i]!;
    if (curr.start < prev.end) {
      return {
        valid: false,
        reason: `Split shift segments ${prev.idx} and ${curr.idx} overlap`,
        totalMinutes: 0,
      };
    }
  }

  return { valid: true, totalMinutes };
}
