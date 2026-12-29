import type { Prisma, EffectiveAttendanceStatus } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import type { PrismaDbClient } from '../../audit/audit.repository.js';
import { calculateDailyAttendance, type CalcBreakInterval, type CalcSessionInterval } from '../attendance/attendance-calc.service.js';
import { formatDateOnly, parseIsoDateOnly } from '../hrms.constants.js';
import { dec, decAdd } from './phase10.helpers.js';

export interface EffectiveIntervalBreakdown {
  type: 'WORK' | 'PAID_LEAVE' | 'UNPAID_LEAVE' | 'PARTIALLY_PAID_LEAVE' | 'HOLIDAY' | 'WEEKLY_OFF' | 'ADJUSTED_WORK';
  startAt?: string | null;
  endAt?: string | null;
  seconds?: number;
  leaveUnits?: string;
  sourceId?: string | null;
}

/**
 * Centralized Effective Attendance Resolver (Phase 10).
 * Combines Phase 9 raw attendance punches/sessions (NEVER mutating attendance_punches!),
 * approved append-only AttendanceAdjustments, approved LeaveRequestDays, published Holidays,
 * OptionalHolidaySelections, DutyRoster weekly offs, and approved OvertimeRecords.
 */
export class EffectiveAttendanceService {
  public async resolveEmployeeDay(
    organizationId: string,
    employeeProfileId: string,
    dutyDateIso: string,
    db: PrismaDbClient = prisma,
  ) {
    const dutyDate = parseIsoDateOnly(dutyDateIso);

    // Execute sequentially to avoid concurrent queries when `db` is a Prisma transaction client
    const attendanceDay = await db.attendanceDay.findUnique({
      where: { employeeProfileId_dutyDate: { employeeProfileId, dutyDate } },
      include: {
        sessions: { include: { breaks: { orderBy: { startedAt: 'asc' } } }, orderBy: { checkInAt: 'asc' } },
      },
    });
    const rosterEntry = await db.dutyRosterEntry.findFirst({
      where: { organizationId, employeeProfileId, dutyDate, isPublishedActive: true },
      include: { segments: { orderBy: { segmentOrder: 'asc' } } },
    });
    const leaveDays = await db.leaveRequestDay.findMany({
      where: {
        employeeProfileId,
        businessDate: dutyDate,
        isCancelled: false,
        leaveRequest: { organizationId, status: { in: ['APPROVED', 'PARTIALLY_CANCELLED'] } },
      },
      include: { leaveRequest: { select: { id: true, leaveTypeId: true, status: true } } },
    });
    const adjustment = await db.attendanceAdjustment.findFirst({
      where: { organizationId, employeeProfileId, dutyDate },
      include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
      orderBy: { revisionNumber: 'desc' },
    });
    const overtimeRecords = await db.overtimeRecord.findMany({
      where: { organizationId, employeeProfileId, dutyDate },
    });
    const holidayMatch = await db.holiday.findFirst({
      where: {
        organizationId,
        status: 'PUBLISHED',
        deletedAt: null,
        isOptional: false,
        startDate: { lte: dutyDate },
        endDate: { gte: dutyDate },
      },
      include: { branches: true },
    });
    const optSelection = await db.optionalHolidaySelection.findFirst({
      where: {
        organizationId,
        employeeProfileId,
        status: 'SELECTED',
        holiday: {
          status: 'PUBLISHED',
          deletedAt: null,
          startDate: { lte: dutyDate },
          endDate: { gte: dutyDate },
        },
      },
      include: { holiday: true },
    });
    const empDepts = await db.employeeDepartmentAssignment.findFirst({
      where: { organizationId, employeeProfileId, effectiveTo: null },
      orderBy: [{ isPrimary: 'desc' }],
    });
    const conflicts = await db.reconciliationConflict.count({
      where: { organizationId, employeeProfileId, dutyDate, status: 'OPEN' },
    });

    const branchId = attendanceDay?.branchId ?? rosterEntry?.branchId ?? empDepts?.branchId;
    if (!branchId) return null;

    // Determine holiday applicability for branch
    const branchHoliday =
      holidayMatch &&
      (holidayMatch.isOrgWide || holidayMatch.branches.some((b) => b.branchId === branchId))
        ? holidayMatch
        : null;
    const isOptionalHoliday = Boolean(optSelection);
    const isHoliday = Boolean(branchHoliday || isOptionalHoliday);
    const isWeeklyOff = rosterEntry?.dutyType === 'WEEKLY_OFF';

    // Build effective sessions (adjusted if latest AttendanceAdjustment exists, otherwise raw Phase 9 sessions)
    const latestAdjVersion = adjustment?.versions[0];
    let calcSessions: CalcSessionInterval[] = [];
    const intervalBreakdown: EffectiveIntervalBreakdown[] = [];

    if (latestAdjVersion && Array.isArray(latestAdjVersion.effectiveIntervals)) {
      const intervals = latestAdjVersion.effectiveIntervals as Array<{
        checkInAt: string;
        checkOutAt: string | null;
        breaks?: Array<{ startedAt: string; endedAt: string | null; isPaid: boolean; allowedSeconds: number | null }>;
      }>;
      calcSessions = intervals.map((iv) => ({
        checkInAt: new Date(iv.checkInAt),
        checkOutAt: iv.checkOutAt ? new Date(iv.checkOutAt) : null,
        breaks: (iv.breaks ?? []).map((b): CalcBreakInterval => ({
          startedAt: new Date(b.startedAt),
          endedAt: b.endedAt ? new Date(b.endedAt) : null,
          isPaid: Boolean(b.isPaid),
          allowedSeconds: b.allowedSeconds ?? null,
        })),
      }));
      for (const s of calcSessions) {
        intervalBreakdown.push({
          type: 'ADJUSTED_WORK',
          startAt: s.checkInAt.toISOString(),
          endAt: s.checkOutAt?.toISOString() ?? null,
          seconds: s.checkOutAt ? Math.max(0, Math.floor((s.checkOutAt.getTime() - s.checkInAt.getTime()) / 1000)) : 0,
          sourceId: adjustment.id,
        });
      }
    } else if (attendanceDay) {
      calcSessions = attendanceDay.sessions.map((s) => ({
        checkInAt: s.checkInAt,
        checkOutAt: s.checkOutAt,
        breaks: s.breaks.map((b) => ({
          startedAt: b.startedAt,
          endedAt: b.endedAt,
          isPaid: b.isPaid,
          allowedSeconds: b.allowedSeconds,
        })),
      }));
      for (const s of calcSessions) {
        intervalBreakdown.push({
          type: 'WORK',
          startAt: s.checkInAt.toISOString(),
          endAt: s.checkOutAt?.toISOString() ?? null,
          seconds: s.checkOutAt ? Math.max(0, Math.floor((s.checkOutAt.getTime() - s.checkInAt.getTime()) / 1000)) : 0,
        });
      }
    }

    const shiftSnap = (rosterEntry?.shiftSnapshot ?? {}) as Record<string, unknown>;
    const policySnap = (rosterEntry?.policySnapshot ?? {}) as Record<string, unknown>;
    const shiftType = (shiftSnap.shiftType as 'FIXED' | 'FLEXIBLE' | 'ROTATIONAL' | 'SPLIT') ?? 'FIXED';
    const graceMin = Number(shiftSnap.gracePeriodMinutes ?? policySnap.gracePeriodMinutes ?? 0);
    const earlyTolMin = Number(shiftSnap.earlyExitToleranceMinutes ?? policySnap.earlyCheckoutToleranceMinutes ?? 0);
    const reqMin = Number(shiftSnap.flexibleRequiredWorkingMinutes ?? policySnap.defaultWorkingMinutes ?? 480);
    const fullMin = Number(shiftSnap.minimumFullDayMinutes ?? policySnap.minimumFullDayMinutes ?? 420);
    const halfMin = Number(shiftSnap.minimumHalfDayMinutes ?? policySnap.minimumHalfDayMinutes ?? 240);
    const breakMin = Number(shiftSnap.defaultBreakMinutes ?? policySnap.defaultBreakMinutes ?? 60);

    const calc = calculateDailyAttendance({
      dutyType: rosterEntry?.dutyType ?? 'REGULAR',
      scheduledSegments:
        rosterEntry?.segments.map((s) => ({
          scheduledStartAt: s.scheduledStartAt,
          scheduledEndAt: s.scheduledEndAt,
        })) ?? [],
      sessions: calcSessions,
      thresholds: {
        shiftType,
        gracePeriodSeconds: graceMin * 60,
        earlyExitToleranceSeconds: earlyTolMin * 60,
        requiredWorkingSeconds: attendanceDay?.requiredWorkingSeconds || reqMin * 60,
        minimumFullDaySeconds: fullMin * 60,
        minimumHalfDaySeconds: halfMin * 60,
        defaultBreakSeconds: breakMin * 60,
        breakPaid: Boolean(shiftSnap.breakPaid ?? false),
      },
      isDutyWindowEnded: Boolean(attendanceDay?.finalizedAt || !calcSessions.some((s) => !s.checkOutAt)),
      isMissedCheckout: latestAdjVersion ? false : Boolean(attendanceDay?.hasMissedPunch),
      requiresReview: latestAdjVersion ? false : Boolean(attendanceDay?.requiresReview),
      futureApprovedLeave: leaveDays.length > 0,
      futureHoliday: isHoliday,
    });

    // Aggregate leave units
    let paidLeaveUnits = dec(0);
    let unpaidLeaveUnits = dec(0);
    let partiallyPaidLeaveUnits = dec(0);
    for (const ld of leaveDays) {
      if (ld.paymentType === 'PAID') {
        paidLeaveUnits = decAdd(paidLeaveUnits, ld.deductionUnits);
        intervalBreakdown.push({
          type: 'PAID_LEAVE',
          startAt: ld.intervalStartAt?.toISOString() ?? null,
          endAt: ld.intervalEndAt?.toISOString() ?? null,
          leaveUnits: ld.deductionUnits.toString(),
          sourceId: ld.leaveRequestId,
        });
      } else if (ld.paymentType === 'UNPAID') {
        unpaidLeaveUnits = decAdd(unpaidLeaveUnits, ld.deductionUnits);
        intervalBreakdown.push({
          type: 'UNPAID_LEAVE',
          startAt: ld.intervalStartAt?.toISOString() ?? null,
          endAt: ld.intervalEndAt?.toISOString() ?? null,
          leaveUnits: ld.deductionUnits.toString(),
          sourceId: ld.leaveRequestId,
        });
      } else {
        partiallyPaidLeaveUnits = decAdd(partiallyPaidLeaveUnits, ld.deductionUnits);
        intervalBreakdown.push({
          type: 'PARTIALLY_PAID_LEAVE',
          startAt: ld.intervalStartAt?.toISOString() ?? null,
          endAt: ld.intervalEndAt?.toISOString() ?? null,
          leaveUnits: ld.deductionUnits.toString(),
          sourceId: ld.leaveRequestId,
        });
      }
    }

    if (isHoliday && calcSessions.length === 0) {
      intervalBreakdown.push({
        type: 'HOLIDAY',
        sourceId: branchHoliday?.id ?? optSelection?.holidayId ?? null,
      });
    } else if (isWeeklyOff && calcSessions.length === 0) {
      intervalBreakdown.push({ type: 'WEEKLY_OFF', sourceId: rosterEntry?.id ?? null });
    }

    const totalLeaveUnits = decAdd(decAdd(paidLeaveUnits, unpaidLeaveUnits), partiallyPaidLeaveUnits);
    const hasWorked = calc.netWorkingSeconds > 0 || calcSessions.length > 0;
    const approvedOvertimeSeconds = overtimeRecords.reduce((sum, r) => sum + r.approvedOvertimeSeconds, 0);

    // Determine effective classification (never false-absent on approved leave/holiday/weekly off!)
    let effectiveClassification: EffectiveAttendanceStatus;
    if (isHoliday && hasWorked) {
      effectiveClassification = 'HOLIDAY_WORKED';
    } else if (isWeeklyOff && hasWorked) {
      effectiveClassification = 'WEEKLY_OFF_WORKED';
    } else if (calc.hasMissedPunch) {
      effectiveClassification = 'INCOMPLETE';
    } else if (totalLeaveUnits.gte(1)) {
      if (paidLeaveUnits.gte(1)) effectiveClassification = 'PAID_LEAVE';
      else if (unpaidLeaveUnits.gte(1)) effectiveClassification = 'UNPAID_LEAVE';
      else effectiveClassification = 'PARTIALLY_PAID_LEAVE';
    } else if (totalLeaveUnits.gt(0) && hasWorked) {
      // Partial day combination (e.g. half-day worked + half-day paid leave) -> covered, no false absence!
      if (paidLeaveUnits.gt(0) && calc.netWorkingSeconds >= halfMin * 60) {
        effectiveClassification = 'PRESENT';
      } else {
        effectiveClassification = 'HALF_DAY';
      }
    } else if (totalLeaveUnits.gt(0)) {
      if (paidLeaveUnits.gt(0)) effectiveClassification = 'PAID_LEAVE';
      else if (unpaidLeaveUnits.gt(0)) effectiveClassification = 'UNPAID_LEAVE';
      else effectiveClassification = 'PARTIALLY_PAID_LEAVE';
    } else if (isHoliday) {
      effectiveClassification = isOptionalHoliday && !branchHoliday ? 'OPTIONAL_HOLIDAY' : 'HOLIDAY';
    } else if (isWeeklyOff) {
      effectiveClassification = 'WEEKLY_OFF';
    } else if (calc.attendanceStatus === 'PRESENT') {
      effectiveClassification = 'PRESENT';
    } else if (calc.attendanceStatus === 'HALF_DAY') {
      effectiveClassification = 'HALF_DAY';
    } else if (calc.attendanceStatus === 'ABSENT') {
      effectiveClassification = 'ABSENT';
    } else if (calc.attendanceStatus === 'INCOMPLETE') {
      effectiveClassification = 'INCOMPLETE';
    } else if (calc.requiresReview) {
      effectiveClassification = 'PENDING_REVIEW';
    } else if (hasWorked) {
      effectiveClassification = 'ON_DUTY';
    } else {
      effectiveClassification = 'PENDING_REVIEW';
    }

    const existingEff = await db.effectiveAttendanceDay.findUnique({
      where: { employeeProfileId_dutyDate: { employeeProfileId, dutyDate } },
    });

    const sourceRevisionRefs = {
      attendanceDayId: attendanceDay?.id ?? null,
      attendanceUpdatedAt: attendanceDay?.updatedAt.toISOString() ?? null,
      adjustmentId: adjustment?.id ?? null,
      adjustmentRevision: adjustment?.revisionNumber ?? 0,
      leaveRequestIds: leaveDays.map((l) => l.leaveRequestId),
      holidayId: branchHoliday?.id ?? optSelection?.holidayId ?? null,
      overtimeRecordIds: overtimeRecords.map((o) => o.id),
    };

    const upserted = await db.effectiveAttendanceDay.upsert({
      where: { employeeProfileId_dutyDate: { employeeProfileId, dutyDate } },
      create: {
        organizationId,
        employeeProfileId,
        branchId,
        attendanceDayId: attendanceDay?.id ?? null,
        dutyDate,
        effectiveClassification,
        revisionNumber: 1,
        scheduledSeconds: calc.scheduledSeconds,
        workedNetSeconds: calc.netWorkingSeconds,
        paidBreakSeconds: calc.paidBreakSeconds,
        unpaidBreakSeconds: calc.unpaidBreakSeconds,
        paidLeaveUnits,
        unpaidLeaveUnits,
        partiallyPaidLeaveUnits,
        extraWorkingSeconds: calc.extraWorkingSeconds,
        approvedOvertimeSeconds,
        isLate: calc.isLate,
        isEarlyExit: calc.isEarlyExit,
        isHoliday,
        isWeeklyOff,
        hasAdjustment: Boolean(adjustment),
        hasUnresolvedConflict: conflicts > 0,
        intervalBreakdown: intervalBreakdown as unknown as Prisma.InputJsonValue,
        sourceRevisionRefs,
      },
      update: {
        branchId,
        attendanceDayId: attendanceDay?.id ?? null,
        effectiveClassification,
        revisionNumber: (existingEff?.revisionNumber ?? 0) + 1,
        scheduledSeconds: calc.scheduledSeconds,
        workedNetSeconds: calc.netWorkingSeconds,
        paidBreakSeconds: calc.paidBreakSeconds,
        unpaidBreakSeconds: calc.unpaidBreakSeconds,
        paidLeaveUnits,
        unpaidLeaveUnits,
        partiallyPaidLeaveUnits,
        extraWorkingSeconds: calc.extraWorkingSeconds,
        approvedOvertimeSeconds,
        isLate: calc.isLate,
        isEarlyExit: calc.isEarlyExit,
        isHoliday,
        isWeeklyOff,
        hasAdjustment: Boolean(adjustment),
        hasUnresolvedConflict: conflicts > 0,
        intervalBreakdown: intervalBreakdown as unknown as Prisma.InputJsonValue,
        sourceRevisionRefs,
        resolvedAt: new Date(),
      },
    });

    return { ...upserted, calc, dutyDateIso: formatDateOnly(dutyDate) };
  }
}

export const effectiveAttendanceService = new EffectiveAttendanceService();
