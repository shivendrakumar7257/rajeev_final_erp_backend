import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext } from '../../admins/admin.types.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { listIsoDatesInRange, getMonthDateRange } from '../attendance/timezone.utils.js';
import { formatDateOnly, getTodayIsoDateUtc, parseIsoDateOnly } from '../hrms.constants.js';
import { dec, decAdd, requireAuthenticatedEmployee } from './phase10.helpers.js';

/**
 * Prepares reliable, audited, payroll-ready attendance/leave/overtime source data for Phase 11.
 * STRICTLY does NOT calculate salaries or assume a fixed 26-day or 30-day salary basis.
 */
export class PayrollReadinessService {
  public async getPayrollSummary(
    auth: AdminAuthorizationContext,
    query: {
      employeeProfileId?: string;
      branchId?: string;
      departmentId?: string;
      year?: number;
      month?: number;
      fromDate?: string;
      toDate?: string;
    },
  ) {
    const scope = await hrmsAccessService.getAccessibleHrBranches(
      auth.userId,
      'HR_ATTENDANCE_REGULARIZATION',
      'READ',
    );
    if (!scope.isSuperAdmin && query.branchId && !scope.branchIds.includes(query.branchId)) {
      throw ApiError.forbidden('You do not have access to this branch', 'FORBIDDEN');
    }

    let fromIso: string;
    let toIso: string;
    if (query.fromDate && query.toDate) {
      fromIso = query.fromDate;
      toIso = query.toDate;
    } else if (query.year && query.month) {
      const range = getMonthDateRange(query.year, query.month);
      fromIso = range.startIso;
      toIso = range.endIso;
    } else {
      const now = new Date();
      const range = getMonthDateRange(now.getUTCFullYear(), now.getUTCMonth() + 1);
      fromIso = range.startIso;
      toIso = range.endIso;
    }

    const fromDate = parseIsoDateOnly(fromIso);
    const toDate = parseIsoDateOnly(toIso);
    const calendarDays = listIsoDatesInRange(fromIso, toIso).length;

    const empWhere = {
      organizationId: auth.organizationId,
      ...(query.employeeProfileId ? { id: query.employeeProfileId } : {}),
      ...(!scope.isSuperAdmin
        ? {
            departmentAssignments: {
              some: {
                effectiveTo: null,
                branchId: { in: query.branchId ? [query.branchId] : scope.branchIds },
                ...(query.departmentId ? { departmentId: query.departmentId } : {}),
              },
            },
          }
        : query.branchId || query.departmentId
          ? {
              departmentAssignments: {
                some: {
                  effectiveTo: null,
                  ...(query.branchId ? { branchId: query.branchId } : {}),
                  ...(query.departmentId ? { departmentId: query.departmentId } : {}),
                },
              },
            }
          : {}),
    };

    const employees = await prisma.employeeProfile.findMany({
      where: empWhere,
      include: { user: { select: { fullName: true } } },
    });

    const summaries = [];
    for (const emp of employees) {
      const [
        effDays,
        attDays,
        otRecords,
        pendingRegs,
        openConflicts,
        compOffCredits,
      ] = await Promise.all([
        prisma.effectiveAttendanceDay.findMany({
          where: { employeeProfileId: emp.id, dutyDate: { gte: fromDate, lte: toDate } },
        }),
        prisma.attendanceDay.findMany({
          where: { employeeProfileId: emp.id, dutyDate: { gte: fromDate, lte: toDate } },
        }),
        prisma.overtimeRecord.findMany({
          where: { employeeProfileId: emp.id, dutyDate: { gte: fromDate, lte: toDate } },
        }),
        prisma.attendanceRegularizationRequest.count({
          where: {
            employeeProfileId: emp.id,
            dutyDate: { gte: fromDate, lte: toDate },
            status: { in: ['SUBMITTED', 'IN_REVIEW'] },
          },
        }),
        prisma.reconciliationConflict.count({
          where: {
            employeeProfileId: emp.id,
            dutyDate: { gte: fromDate, lte: toDate },
            status: 'OPEN',
          },
        }),
        prisma.compOffCredit.findMany({
          where: {
            employeeProfileId: emp.id,
            sourceDutyDate: { gte: fromDate, lte: toDate },
            status: { in: ['ACTIVE', 'PARTIALLY_USED', 'FULLY_USED'] },
          },
        }),
      ]);

      const joiningIso = formatDateOnly(emp.joiningDate);
      const employmentEligibleDays = listIsoDatesInRange(fromIso, toIso).filter((d) => d >= joiningIso).length;

      let presentDays = 0;
      let halfDays = 0;
      let absentUnits = dec(0);
      let paidLeaveUnits = dec(0);
      let unpaidLeaveUnits = dec(0);
      let partiallyPaidLeaveUnits = dec(0);
      let weeklyOffs = 0;
      let paidHolidays = 0;
      let holidayDutySeconds = 0;
      let scheduledWorkingSeconds = 0;
      let actualCreditedWorkingSeconds = 0;
      let lateArrivalCount = 0;
      let earlyExitCount = 0;

      if (effDays.length > 0) {
        for (const d of effDays) {
          scheduledWorkingSeconds += d.scheduledSeconds;
          actualCreditedWorkingSeconds += d.workedNetSeconds;
          paidLeaveUnits = decAdd(paidLeaveUnits, d.paidLeaveUnits);
          unpaidLeaveUnits = decAdd(unpaidLeaveUnits, d.unpaidLeaveUnits);
          partiallyPaidLeaveUnits = decAdd(partiallyPaidLeaveUnits, d.partiallyPaidLeaveUnits);
          if (d.isLate) lateArrivalCount += 1;
          if (d.isEarlyExit) earlyExitCount += 1;
          if (d.effectiveClassification === 'PRESENT') presentDays += 1;
          else if (d.effectiveClassification === 'HALF_DAY') halfDays += 1;
          else if (d.effectiveClassification === 'ABSENT') absentUnits = decAdd(absentUnits, 1);
          else if (d.effectiveClassification === 'WEEKLY_OFF') weeklyOffs += 1;
          else if (d.effectiveClassification === 'HOLIDAY' || d.effectiveClassification === 'OPTIONAL_HOLIDAY') paidHolidays += 1;
          else if (d.effectiveClassification === 'HOLIDAY_WORKED') {
            paidHolidays += 1;
            holidayDutySeconds += d.workedNetSeconds;
          }
        }
      } else {
        for (const d of attDays) {
          scheduledWorkingSeconds += d.scheduledSeconds;
          actualCreditedWorkingSeconds += d.netWorkingSeconds;
          if (d.isLate) lateArrivalCount += 1;
          if (d.isEarlyExit) earlyExitCount += 1;
          if (d.attendanceStatus === 'PRESENT') presentDays += 1;
          else if (d.attendanceStatus === 'HALF_DAY') halfDays += 1;
          else if (d.attendanceStatus === 'ABSENT') absentUnits = decAdd(absentUnits, 1);
          else if (d.attendanceStatus === 'WEEKLY_OFF') weeklyOffs += 1;
        }
      }

      const missedPunchCount = attDays.filter((d) => d.hasMissedPunch).length;
      const approvedOvertimeSeconds = otRecords.reduce((s, r) => s + r.approvedOvertimeSeconds, 0);
      const pendingOvertimeSeconds = otRecords
        .filter((r) => r.status === 'PENDING_APPROVAL')
        .reduce((s, r) => s + r.requestedOvertimeSeconds, 0);
      const pendingOtCount = otRecords.filter((r) => r.status === 'PENDING_APPROVAL').length;
      const reevalCount = otRecords.filter((r) => r.status === 'REEVALUATION_REQUIRED').length;
      const compOffUnits = compOffCredits.reduce((s, c) => decAdd(s, c.creditedUnits), dec(0));

      const blockingReasons: string[] = [];
      if (pendingRegs > 0) blockingReasons.push(`PENDING_REGULARIZATIONS:${pendingRegs}`);
      if (missedPunchCount > 0) blockingReasons.push(`MISSED_PUNCHES:${missedPunchCount}`);
      if (openConflicts > 0) blockingReasons.push(`UNRESOLVED_CONFLICTS:${openConflicts}`);
      if (pendingOtCount > 0) blockingReasons.push(`PENDING_OVERTIME:${pendingOtCount}`);
      if (reevalCount > 0) blockingReasons.push(`OVERTIME_REEVALUATION_REQUIRED:${reevalCount}`);

      const outstandingReviewCount = pendingRegs + missedPunchCount + openConflicts + pendingOtCount + reevalCount;

      summaries.push({
        employeeProfileId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.user.fullName,
        periodFrom: fromIso,
        periodTo: toIso,
        calendarDays,
        employmentEligibleDays,
        scheduledWorkingDays: effDays.length > 0 ? effDays.filter((d) => !d.isHoliday && !d.isWeeklyOff).length : attDays.length,
        scheduledWorkingSeconds,
        actualCreditedWorkingSeconds,
        presentDays,
        halfDays,
        absentUnits: absentUnits.toNumber(),
        paidLeaveUnits: paidLeaveUnits.toNumber(),
        unpaidLeaveUnits: unpaidLeaveUnits.toNumber(),
        partiallyPaidLeaveUnits: partiallyPaidLeaveUnits.toNumber(),
        weeklyOffs,
        paidHolidays,
        holidayDutySeconds,
        approvedOvertimeSeconds,
        pendingOvertimeSeconds,
        compensatoryCreditUnits: compOffUnits.toNumber(),
        lateArrivalCount,
        earlyExitCount,
        pendingRegularizations: pendingRegs,
        missedPunchCount,
        unresolvedConflicts: openConflicts,
        sourceRevisionIdentifiers: {
          effectiveAttendanceRevisions: effDays.map((d) => ({ date: formatDateOnly(d.dutyDate), rev: d.revisionNumber })),
          overtimeRecordIds: otRecords.map((r) => r.id),
        },
        isReadyForPayroll: blockingReasons.length === 0,
        blockingReasons,
        outstandingReviewCount,
      });
    }

    return {
      periodFrom: fromIso,
      periodTo: toIso,
      employeeCount: summaries.length,
      allReadyForPayroll: summaries.every((s) => s.isReadyForPayroll),
      summaries,
    };
  }

  public async getMyTimeOffSummary(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const today = parseIsoDateOnly(getTodayIsoDateUtc());
    const [balances, pendingLeaves, pendingRegs, upcomingHolidays, compOffCredits] = await Promise.all([
      prisma.leaveBalanceAccount.findMany({
        where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
        include: { leaveType: { select: { leaveCode: true, leaveName: true, balanceUnit: true } } },
      }),
      prisma.leaveRequest.count({
        where: { employeeProfileId: emp.id, status: { in: ['SUBMITTED', 'IN_REVIEW'] } },
      }),
      prisma.attendanceRegularizationRequest.count({
        where: { employeeProfileId: emp.id, status: { in: ['SUBMITTED', 'IN_REVIEW'] } },
      }),
      prisma.holiday.count({
        where: { organizationId: auth.organizationId, status: 'PUBLISHED', deletedAt: null, startDate: { gte: today } },
      }),
      prisma.compOffCredit.findMany({
        where: { employeeProfileId: emp.id, status: { in: ['ACTIVE', 'PARTIALLY_USED'] } },
      }),
    ]);
    const availableCompOffUnits = compOffCredits.reduce((s, c) => decAdd(s, c.remainingUnits), dec(0));
    return {
      balances: balances.map((b) => ({
        leaveCode: b.leaveType.leaveCode,
        leaveName: b.leaveType.leaveName,
        leaveYearKey: b.leaveYearKey,
        availableUnits: b.availableUnits.toNumber(),
        reservedUnits: b.reservedUnits.toNumber(),
        usedUnits: b.usedUnits.toNumber(),
      })),
      pendingLeaves,
      pendingRegularizations: pendingRegs,
      upcomingHolidays,
      availableCompOffUnits: availableCompOffUnits.toNumber(),
    };
  }
}

export const payrollReadinessService = new PayrollReadinessService();
