import type {
  AttendanceClassification,
  AttendanceOperationalState,
  DutyType,
} from '@prisma/client';
import { secondsBetween } from './timezone.utils.js';

export interface CalcBreakInterval {
  startedAt: Date;
  endedAt: Date | null;
  isPaid: boolean;
  allowedSeconds: number | null;
}

export interface CalcSessionInterval {
  checkInAt: Date;
  checkOutAt: Date | null;
  breaks: CalcBreakInterval[];
}

export interface CalcScheduledSegment {
  scheduledStartAt: Date;
  scheduledEndAt: Date;
}

export interface CalcPolicyThresholds {
  shiftType: 'FIXED' | 'FLEXIBLE' | 'ROTATIONAL' | 'SPLIT';
  gracePeriodSeconds: number;
  earlyExitToleranceSeconds: number;
  requiredWorkingSeconds: number;
  minimumFullDaySeconds: number;
  minimumHalfDaySeconds: number;
  defaultBreakSeconds: number;
  breakPaid: boolean;
}

export interface AttendanceSessionCalcResult {
  grossSeconds: number;
  totalBreakSeconds: number;
  paidBreakSeconds: number;
  unpaidBreakSeconds: number;
  netWorkingSeconds: number;
  excessBreakSeconds: number;
  hasExcessBreak: boolean;
  hasOpenBreak: boolean;
}

/**
 * Pure, deterministic integer-second calculation for a single attendance session.
 * For open sessions, pass `asOf` (trusted server time) to compute live running duration.
 */
export function calculateSessionDurations(
  session: CalcSessionInterval,
  asOf?: Date,
): AttendanceSessionCalcResult {
  const effectiveEnd = session.checkOutAt ?? asOf ?? session.checkInAt;
  const grossSeconds = secondsBetween(session.checkInAt, effectiveEnd);

  let totalBreakSeconds = 0;
  let paidBreakSeconds = 0;
  let unpaidBreakSeconds = 0;
  let excessBreakSeconds = 0;
  let hasOpenBreak = false;

  for (const brk of session.breaks) {
    if (!brk.endedAt) {
      hasOpenBreak = true;
    }
    const breakEnd = brk.endedAt ?? asOf ?? brk.startedAt;
    const clampedEnd = breakEnd > effectiveEnd ? effectiveEnd : breakEnd;
    const clampedStart = brk.startedAt < session.checkInAt ? session.checkInAt : brk.startedAt;
    const dur = secondsBetween(clampedStart, clampedEnd);

    totalBreakSeconds += dur;
    if (brk.isPaid) {
      paidBreakSeconds += dur;
    } else {
      unpaidBreakSeconds += dur;
    }
    if (brk.allowedSeconds !== null && dur > brk.allowedSeconds) {
      excessBreakSeconds += dur - brk.allowedSeconds;
    }
  }

  // Never double-deduct: only actual recorded unpaid breaks reduce credited working time.
  const netWorkingSeconds = Math.max(0, grossSeconds - unpaidBreakSeconds);

  return {
    grossSeconds,
    totalBreakSeconds,
    paidBreakSeconds,
    unpaidBreakSeconds,
    netWorkingSeconds,
    excessBreakSeconds,
    hasExcessBreak: excessBreakSeconds > 0,
    hasOpenBreak,
  };
}

export interface CalculateLateSecondsInput {
  shiftType: 'FIXED' | 'FLEXIBLE' | 'ROTATIONAL' | 'SPLIT';
  scheduledStartAt: Date | null;
  checkInAt: Date;
  gracePeriodSeconds: number;
}

export function calculateLateSeconds(input: CalculateLateSecondsInput): {
  lateSeconds: number;
  isLate: boolean;
} {
  // Flexible shifts do not mark late against a rigid arrival minute
  if (input.shiftType === 'FLEXIBLE' || !input.scheduledStartAt) {
    return { lateSeconds: 0, isLate: false };
  }
  const rawLate = secondsBetween(input.scheduledStartAt, input.checkInAt);
  if (rawLate <= input.gracePeriodSeconds) {
    return { lateSeconds: 0, isLate: false };
  }
  return { lateSeconds: rawLate, isLate: true };
}

export interface CalculateEarlyExitSecondsInput {
  shiftType: 'FIXED' | 'FLEXIBLE' | 'ROTATIONAL' | 'SPLIT';
  scheduledEndAt: Date | null;
  checkOutAt: Date | null;
  earlyExitToleranceSeconds: number;
}

export function calculateEarlyExitSeconds(input: CalculateEarlyExitSecondsInput): {
  earlyExitSeconds: number;
  isEarlyExit: boolean;
} {
  if (input.shiftType === 'FLEXIBLE' || !input.scheduledEndAt || !input.checkOutAt) {
    return { earlyExitSeconds: 0, isEarlyExit: false };
  }
  const rawEarly = secondsBetween(input.checkOutAt, input.scheduledEndAt);
  if (rawEarly <= input.earlyExitToleranceSeconds) {
    return { earlyExitSeconds: 0, isEarlyExit: false };
  }
  return { earlyExitSeconds: rawEarly, isEarlyExit: true };
}

export interface DailyAttendanceCalcInput {
  dutyType: DutyType;
  scheduledSegments: CalcScheduledSegment[];
  sessions: CalcSessionInterval[];
  thresholds: CalcPolicyThresholds;
  asOf?: Date;
  isDutyWindowEnded: boolean;
  isMissedCheckout?: boolean;
  requiresReview?: boolean;
  // Extension seams for Phase 10+ (leave, holiday, regularization) without rewriting core engine
  futureApprovedLeave?: boolean;
  futureHoliday?: boolean;
}

export interface DailyAttendanceCalcResult {
  scheduledSeconds: number;
  requiredWorkingSeconds: number;
  grossWorkingSeconds: number;
  totalBreakSeconds: number;
  paidBreakSeconds: number;
  unpaidBreakSeconds: number;
  netWorkingSeconds: number;
  lateSeconds: number;
  earlyExitSeconds: number;
  extraWorkingSeconds: number;
  excessBreakSeconds: number;
  operationalState: AttendanceOperationalState;
  attendanceStatus: AttendanceClassification;
  isLate: boolean;
  isEarlyExit: boolean;
  hasMissedPunch: boolean;
  hasOpenSession: boolean;
  hasExcessBreak: boolean;
  hasExtraWorkingTime: boolean;
  requiresReview: boolean;
}

/**
 * Aggregates all sessions (including split-shift segments — off-duty gaps are NEVER counted)
 * into authoritative daily attendance durations, flags, operational state, and classification.
 */
export function calculateDailyAttendance(
  input: DailyAttendanceCalcInput,
): DailyAttendanceCalcResult {
  const scheduledSeconds = input.scheduledSegments.reduce(
    (sum, seg) => sum + secondsBetween(seg.scheduledStartAt, seg.scheduledEndAt),
    0,
  );

  let grossWorkingSeconds = 0;
  let totalBreakSeconds = 0;
  let paidBreakSeconds = 0;
  let unpaidBreakSeconds = 0;
  let excessBreakSeconds = 0;
  let hasOpenSession = false;
  let hasOpenBreak = false;

  for (const session of input.sessions) {
    if (!session.checkOutAt) {
      hasOpenSession = true;
    }
    const sCalc = calculateSessionDurations(session, input.asOf);
    grossWorkingSeconds += sCalc.grossSeconds;
    totalBreakSeconds += sCalc.totalBreakSeconds;
    paidBreakSeconds += sCalc.paidBreakSeconds;
    unpaidBreakSeconds += sCalc.unpaidBreakSeconds;
    excessBreakSeconds += sCalc.excessBreakSeconds;
    if (sCalc.hasOpenBreak) {
      hasOpenBreak = true;
    }
  }

  const netWorkingSeconds = Math.max(0, grossWorkingSeconds - unpaidBreakSeconds);
  const requiredWorkingSeconds = Math.max(0, input.thresholds.requiredWorkingSeconds);
  const extraWorkingSeconds = Math.max(0, netWorkingSeconds - requiredWorkingSeconds);
  const hasExcessBreak = excessBreakSeconds > 0;
  const hasExtraWorkingTime = extraWorkingSeconds > 0;

  // Late arrival relative to first scheduled segment & first check-in
  const sortedSegs = [...input.scheduledSegments].sort(
    (a, b) => a.scheduledStartAt.getTime() - b.scheduledStartAt.getTime(),
  );
  const sortedSessions = [...input.sessions].sort(
    (a, b) => a.checkInAt.getTime() - b.checkInAt.getTime(),
  );

  const firstSeg = sortedSegs[0] ?? null;
  const lastSeg = sortedSegs[sortedSegs.length - 1] ?? null;
  const firstSession = sortedSessions[0] ?? null;
  const lastClosedSession = [...sortedSessions].reverse().find((s) => s.checkOutAt !== null) ?? null;

  const lateResult = firstSession
    ? calculateLateSeconds({
        shiftType: input.thresholds.shiftType,
        scheduledStartAt: firstSeg?.scheduledStartAt ?? null,
        checkInAt: firstSession.checkInAt,
        gracePeriodSeconds: input.thresholds.gracePeriodSeconds,
      })
    : { lateSeconds: 0, isLate: false };

  const allSessionsClosed = input.sessions.length > 0 && !hasOpenSession;
  const earlyResult =
    allSessionsClosed && lastClosedSession
      ? calculateEarlyExitSeconds({
          shiftType: input.thresholds.shiftType,
          scheduledEndAt: lastSeg?.scheduledEndAt ?? null,
          checkOutAt: lastClosedSession.checkOutAt,
          earlyExitToleranceSeconds: input.thresholds.earlyExitToleranceSeconds,
        })
      : { earlyExitSeconds: 0, isEarlyExit: false };

  const hasMissedPunch = Boolean(input.isMissedCheckout);
  const requiresReview = Boolean(input.requiresReview || hasMissedPunch || hasOpenBreak && input.isDutyWindowEnded);

  // Operational state
  let operationalState: AttendanceOperationalState;
  if (input.sessions.length === 0) {
    operationalState = 'NOT_CHECKED_IN';
  } else if (hasMissedPunch) {
    operationalState = 'MISSED_CHECKOUT';
  } else if (hasOpenSession) {
    operationalState = hasOpenBreak ? 'ON_BREAK' : 'WORKING';
  } else if (requiresReview) {
    operationalState = 'PENDING_REVIEW';
  } else {
    operationalState = 'CHECKED_OUT';
  }

  // Daily classification — never prematurely mark ABSENT or FINAL half-day!
  let attendanceStatus: AttendanceClassification;
  if (input.dutyType === 'WEEKLY_OFF' && input.sessions.length === 0) {
    attendanceStatus = 'WEEKLY_OFF';
  } else if (hasMissedPunch) {
    attendanceStatus = 'INCOMPLETE';
  } else if (input.sessions.length === 0) {
    attendanceStatus = input.isDutyWindowEnded ? 'ABSENT' : 'PENDING';
  } else if (hasOpenSession) {
    attendanceStatus = 'PENDING';
  } else if (
    input.scheduledSegments.length > 1 &&
    input.sessions.length < input.scheduledSegments.length &&
    !input.isDutyWindowEnded
  ) {
    // Split shift not all segments completed yet
    attendanceStatus = 'PENDING';
  } else if (netWorkingSeconds >= input.thresholds.minimumFullDaySeconds) {
    attendanceStatus = 'PRESENT';
  } else if (netWorkingSeconds >= input.thresholds.minimumHalfDaySeconds) {
    attendanceStatus = 'HALF_DAY';
  } else if (!input.isDutyWindowEnded) {
    attendanceStatus = 'PENDING';
  } else {
    attendanceStatus = 'INCOMPLETE';
  }

  return {
    scheduledSeconds,
    requiredWorkingSeconds,
    grossWorkingSeconds,
    totalBreakSeconds,
    paidBreakSeconds,
    unpaidBreakSeconds,
    netWorkingSeconds,
    lateSeconds: lateResult.lateSeconds,
    earlyExitSeconds: earlyResult.earlyExitSeconds,
    extraWorkingSeconds,
    excessBreakSeconds,
    operationalState,
    attendanceStatus,
    isLate: lateResult.isLate,
    isEarlyExit: earlyResult.isEarlyExit,
    hasMissedPunch,
    hasOpenSession,
    hasExcessBreak,
    hasExtraWorkingTime,
    requiresReview,
  };
}
