import crypto from 'node:crypto';
import { Prisma, type PayrollRunStatus, type PayrollRunType } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { listIsoDatesInRange } from '../attendance/timezone.utils.js';
import { formatDateOnly, parseIsoDateOnly } from '../hrms.constants.js';
import {
  calculateEmployeeMonthlyPayroll,
  type AttendanceInput,
  type SalarySegmentInput,
} from './payroll-calculation.engine.js';
import { d, dAdd, dSub, formatMoney, ZERO } from './payroll-decimal.js';
import type { FormulaComponentNode } from './salary-formula.engine.js';

function serializeRun(r: {
  id: string;
  organizationId: string;
  payrollPeriodId: string;
  payrollPolicyVersionId: string | null;
  payrollCode: string;
  branchId: string | null;
  revisionNumber: number;
  previousRunId: string | null;
  runType: PayrollRunType;
  status: PayrollRunStatus;
  currency: string;
  employeeCount: number;
  blockerCount: number;
  totalGross: Prisma.Decimal;
  totalVariableEarnings: Prisma.Decimal;
  totalEarnings: Prisma.Decimal;
  totalDeductions: Prisma.Decimal;
  totalNetPay: Prisma.Decimal;
  totalEmployerCost: Prisma.Decimal;
  totalPaidAmount: Prisma.Decimal;
  totalHeldAmount: Prisma.Decimal;
  totalOutstanding: Prisma.Decimal;
  calculationVersion: number;
  sourceRevisionHash: string | null;
  notes: string | null;
  rejectionReason: string | null;
  changesRequestedNote: string | null;
  approvalRequestId: string | null;
  calculatedAt: Date | null;
  submittedAt: Date | null;
  submittedBy: string | null;
  approvedAt: Date | null;
  approvedBy: string | null;
  lockedAt: Date | null;
  lockedBy: string | null;
  cancelledAt: Date | null;
  cancelledBy: string | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  payrollPeriod?: { periodCode: string; year: number; month: number; periodStart: Date; periodEnd: Date; paymentDate: Date };
}) {
  return {
    id: r.id,
    organizationId: r.organizationId,
    payrollPeriodId: r.payrollPeriodId,
    ...(r.payrollPeriod
      ? {
          periodCode: r.payrollPeriod.periodCode,
          year: r.payrollPeriod.year,
          month: r.payrollPeriod.month,
          periodStart: formatDateOnly(r.payrollPeriod.periodStart),
          periodEnd: formatDateOnly(r.payrollPeriod.periodEnd),
          paymentDate: formatDateOnly(r.payrollPeriod.paymentDate),
        }
      : {}),
    payrollPolicyVersionId: r.payrollPolicyVersionId,
    payrollCode: r.payrollCode,
    branchId: r.branchId,
    revisionNumber: r.revisionNumber,
    previousRunId: r.previousRunId,
    runType: r.runType,
    status: r.status,
    currency: r.currency,
    employeeCount: r.employeeCount,
    blockerCount: r.blockerCount,
    totalGross: formatMoney(r.totalGross),
    totalVariableEarnings: formatMoney(r.totalVariableEarnings),
    totalEarnings: formatMoney(r.totalEarnings),
    totalDeductions: formatMoney(r.totalDeductions),
    totalNetPay: formatMoney(r.totalNetPay),
    totalEmployerCost: formatMoney(r.totalEmployerCost),
    totalPaidAmount: formatMoney(r.totalPaidAmount),
    totalHeldAmount: formatMoney(r.totalHeldAmount),
    totalOutstanding: formatMoney(r.totalOutstanding),
    calculationVersion: r.calculationVersion,
    sourceRevisionHash: r.sourceRevisionHash,
    notes: r.notes,
    rejectionReason: r.rejectionReason,
    changesRequestedNote: r.changesRequestedNote,
    calculatedAt: r.calculatedAt ? r.calculatedAt.toISOString() : null,
    submittedAt: r.submittedAt ? r.submittedAt.toISOString() : null,
    submittedBy: r.submittedBy,
    approvedAt: r.approvedAt ? r.approvedAt.toISOString() : null,
    approvedBy: r.approvedBy,
    lockedAt: r.lockedAt ? r.lockedAt.toISOString() : null,
    lockedBy: r.lockedBy,
    createdBy: r.createdBy,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export function serializeRunEmployee(re: {
  id: string;
  payrollRunId: string;
  employeeProfileId: string;
  payrollBranchId: string;
  salaryAssignmentId: string | null;
  salaryStructureVersionId: string | null;
  bankAccountId: string | null;
  paymentMode: string;
  currency: string;
  calendarDays: number;
  eligibleDays: Prisma.Decimal;
  scheduledDays: Prisma.Decimal;
  scheduledSeconds: number;
  workedSeconds: number;
  presentUnits: Prisma.Decimal;
  halfDayUnits: Prisma.Decimal;
  paidLeaveUnits: Prisma.Decimal;
  unpaidLeaveUnits: Prisma.Decimal;
  partiallyPaidLeaveUnits: Prisma.Decimal;
  paidHolidayUnits: Prisma.Decimal;
  weeklyOffUnits: Prisma.Decimal;
  approvedOvertimeSeconds: number;
  prorationDivisor: Prisma.Decimal;
  prorationBasis: string | null;
  grossEarnings: Prisma.Decimal;
  variableEarnings: Prisma.Decimal;
  overtimeAmount: Prisma.Decimal;
  adjustmentEarnings: Prisma.Decimal;
  totalEarnings: Prisma.Decimal;
  unpaidAbsenceDeduction: Prisma.Decimal;
  componentDeductions: Prisma.Decimal;
  adjustmentDeductions: Prisma.Decimal;
  totalDeductions: Prisma.Decimal;
  roundingAdjustment: Prisma.Decimal;
  netPay: Prisma.Decimal;
  employerCost: Prisma.Decimal;
  paidAmount: Prisma.Decimal;
  reversedAmount: Prisma.Decimal;
  outstandingAmount: Prisma.Decimal;
  payrollStatus: string;
  paymentStatus: string;
  isHeld: boolean;
  hasBlockers: boolean;
  blockingReasons: Prisma.JsonValue;
  calculationVersion: number;
  sourceRevision: string | null;
  employeeProfile?: { employeeCode: string; designation: string; user?: { fullName: string } };
  payrollBranch?: { branchCode: string; branchName: string };
}) {
  return {
    id: re.id,
    payrollRunId: re.payrollRunId,
    employeeProfileId: re.employeeProfileId,
    ...(re.employeeProfile
      ? {
          employeeCode: re.employeeProfile.employeeCode,
          employeeName: re.employeeProfile.user?.fullName ?? null,
          designation: re.employeeProfile.designation,
        }
      : {}),
    payrollBranchId: re.payrollBranchId,
    payrollBranch: re.payrollBranch ?? null,
    salaryAssignmentId: re.salaryAssignmentId,
    salaryStructureVersionId: re.salaryStructureVersionId,
    bankAccountId: re.bankAccountId,
    paymentMode: re.paymentMode,
    currency: re.currency,
    calendarDays: re.calendarDays,
    eligibleDays: re.eligibleDays.toFixed(4),
    scheduledDays: re.scheduledDays.toFixed(4),
    scheduledSeconds: re.scheduledSeconds,
    workedSeconds: re.workedSeconds,
    presentUnits: re.presentUnits.toFixed(4),
    halfDayUnits: re.halfDayUnits.toFixed(4),
    paidLeaveUnits: re.paidLeaveUnits.toFixed(4),
    unpaidLeaveUnits: re.unpaidLeaveUnits.toFixed(4),
    partiallyPaidLeaveUnits: re.partiallyPaidLeaveUnits.toFixed(4),
    paidHolidayUnits: re.paidHolidayUnits.toFixed(4),
    weeklyOffUnits: re.weeklyOffUnits.toFixed(4),
    approvedOvertimeSeconds: re.approvedOvertimeSeconds,
    prorationDivisor: re.prorationDivisor.toFixed(4),
    prorationBasis: re.prorationBasis,
    grossEarnings: formatMoney(re.grossEarnings),
    variableEarnings: formatMoney(re.variableEarnings),
    overtimeAmount: formatMoney(re.overtimeAmount),
    adjustmentEarnings: formatMoney(re.adjustmentEarnings),
    totalEarnings: formatMoney(re.totalEarnings),
    unpaidAbsenceDeduction: formatMoney(re.unpaidAbsenceDeduction),
    componentDeductions: formatMoney(re.componentDeductions),
    adjustmentDeductions: formatMoney(re.adjustmentDeductions),
    totalDeductions: formatMoney(re.totalDeductions),
    roundingAdjustment: formatMoney(re.roundingAdjustment),
    netPay: formatMoney(re.netPay),
    employerCost: formatMoney(re.employerCost),
    paidAmount: formatMoney(re.paidAmount),
    reversedAmount: formatMoney(re.reversedAmount),
    outstandingAmount: formatMoney(re.outstandingAmount),
    payrollStatus: re.payrollStatus,
    paymentStatus: re.paymentStatus,
    isHeld: re.isHeld,
    hasBlockers: re.hasBlockers,
    blockingReasons: re.blockingReasons,
    calculationVersion: re.calculationVersion,
    sourceRevision: re.sourceRevision,
  };
}

export class PayrollRunsService {
  private async nextPayrollCode(
    tx: Prisma.TransactionClient,
    organizationId: string,
    year: number,
    month: number,
  ): Promise<string> {
    const periodKey = `${year}-${String(month).padStart(2, '0')}`;
    const rows = await tx.$queryRaw<Array<{ last_value: number }>>`
      INSERT INTO "payroll_code_counters" ("organization_id", "period_key", "last_value", "updated_at")
      VALUES (${organizationId}::uuid, ${periodKey}, 1, NOW())
      ON CONFLICT ("organization_id", "period_key") DO UPDATE
      SET "last_value" = "payroll_code_counters"."last_value" + 1,
          "updated_at" = NOW()
      RETURNING "last_value"
    `;
    const seq = rows[0]?.last_value ?? 1;
    return `PAY-${periodKey}-${String(seq).padStart(4, '0')}`;
  }

  private async requirePayrollCapability(
    auth: AdminAuthorizationContext,
    capability: 'HR_PAYROLL_PROCESSING' | 'HR_PAYROLL_REVIEW' | 'HR_PAYROLL_APPROVAL' | 'HR_PAYROLL_LOCK',
    action: 'READ' | 'WRITE',
    branchId?: string | null,
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (auth.isSuperAdmin) return;
    if (branchId) {
      await hrmsAccessService.assertHrmsBranchScope(auth, capability, action, branchId);
      return;
    }
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, capability, action);
    if (scope.branchIds.length === 0) {
      throw ApiError.forbidden(`Explicit ${capability} ${action} permission required`, 'FORBIDDEN');
    }
  }

  private async resolvePolicyVersionForRun(
    tx: Prisma.TransactionClient,
    organizationId: string,
    branchId: string | null,
    periodStart: Date,
    explicitPolicyVersionId?: string | null,
  ) {
    if (explicitPolicyVersionId) {
      const explicit = await tx.payrollPolicyVersion.findFirst({
        where: { id: explicitPolicyVersionId, organizationId },
      });
      if (!explicit) throw ApiError.notFound('Payroll policy version not found', 'POLICY_VERSION_NOT_FOUND');
      return explicit;
    }

    if (branchId) {
      const branchPol = await tx.payrollPolicyVersion.findFirst({
        where: {
          organizationId,
          status: 'PUBLISHED',
          effectiveFrom: { lte: periodStart },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: periodStart } }],
          policy: { organizationId, branchId },
        },
        orderBy: [{ effectiveFrom: 'desc' }, { versionNumber: 'desc' }],
      });
      if (branchPol) return branchPol;
    }

    const orgPol = await tx.payrollPolicyVersion.findFirst({
      where: {
        organizationId,
        status: 'PUBLISHED',
        effectiveFrom: { lte: periodStart },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: periodStart } }],
        policy: { organizationId, branchId: null },
      },
      orderBy: [{ effectiveFrom: 'desc' }, { versionNumber: 'desc' }],
    });
    if (!orgPol) {
      throw ApiError.conflict(
        'No published payroll policy found for this period. Create and publish a payroll policy first.',
        'MISSING_PAYROLL_POLICY',
      );
    }
    return orgPol;
  }

  private async loadEmployeeSegmentsAndAttendance(
    tx: Prisma.TransactionClient,
    organizationId: string,
    employeeProfileId: string,
    periodStartIso: string,
    periodEndIso: string,
    payrollRunId: string,
  ) {
    const periodStart = parseIsoDateOnly(periodStartIso);
    const periodEnd = parseIsoDateOnly(periodEndIso);
    const allDates = listIsoDatesInRange(periodStartIso, periodEndIso);
    const calendarDays = allDates.length;

    const emp = await tx.employeeProfile.findFirst({
      where: { id: employeeProfileId, organizationId },
      include: {
        user: { select: { id: true, fullName: true, email: true, isActive: true } },
        departmentAssignments: {
          where: { effectiveTo: null },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
          include: { department: { select: { departmentName: true } }, designation: { select: { designationName: true } }, branch: { select: { branchName: true, branchCode: true } } },
        },
      },
    });
    if (!emp) return null;

    const joiningIso = formatDateOnly(emp.joiningDate);
    const eligibleDates = allDates.filter((dt) => dt >= joiningIso);
    const eligibleDateSet = new Set(eligibleDates);

    // Effective salary assignments intersecting this period
    const assignments = await tx.employeeSalaryAssignment.findMany({
      where: {
        organizationId,
        employeeProfileId,
        status: 'ACTIVE',
        effectiveFrom: { lte: periodEnd },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: periodStart } }],
      },
      orderBy: { effectiveFrom: 'asc' },
      include: {
        overrides: true,
        structureVer: {
          include: {
            salaryStructure: { select: { id: true, structureCode: true, structureName: true } },
            components: { include: { component: true }, orderBy: { displayOrder: 'asc' } },
          },
        },
      },
    });

    const segments: SalarySegmentInput[] = [];
    for (const assign of assignments) {
      const aStart = formatDateOnly(assign.effectiveFrom);
      const aEnd = assign.effectiveTo ? formatDateOnly(assign.effectiveTo) : periodEndIso;
      const segStart = aStart > periodStartIso ? aStart : periodStartIso;
      const segEnd = aEnd < periodEndIso ? aEnd : periodEndIso;
      const segDays = listIsoDatesInRange(segStart, segEnd).filter((dt) => eligibleDateSet.has(dt));
      if (segDays.length === 0) continue;

      const ovMap = new Map(assign.overrides.map((o) => [o.salaryComponentId, o]));
      const nodes: FormulaComponentNode[] = assign.structureVer.components.map((c) => {
        const ov = ovMap.get(c.salaryComponentId);
        return {
          componentId: c.salaryComponentId,
          organizationId: c.component.organizationId,
          componentCode: c.component.componentCode,
          componentName: c.component.componentName,
          componentType: c.component.componentType,
          calculationType: ov?.calculationType ?? c.calculationType,
          isRecurring: c.component.isRecurring,
          isProratable: c.isProratableOverride ?? c.component.isProratable,
          includeInGross: c.component.includeInGross,
          includeInCTC: c.component.includeInCTC,
          affectsNetPay: c.component.affectsNetPay,
          displayOrder: c.displayOrder,
          fixedAmount: ov?.fixedAmount !== undefined ? ov.fixedAmount : c.fixedAmount,
          percentageValue: ov?.percentageValue !== undefined ? ov.percentageValue : c.percentageValue,
          baseComponentId: c.baseComponentId,
          baseComponentIds: Array.isArray(c.baseComponentIds) ? (c.baseComponentIds as string[]) : null,
          perDayRate: ov?.perDayRate !== undefined ? ov.perDayRate : (assign.dailyRate ?? c.perDayRate),
          perHourRate: ov?.perHourRate !== undefined ? ov.perHourRate : (assign.hourlyRate ?? c.perHourRate),
          overtimeMultiplier: ov?.overtimeMultiplier !== undefined ? ov.overtimeMultiplier : c.overtimeMultiplier,
          minAmount: c.minAmount,
          maxAmount: c.maxAmount,
        };
      });

      segments.push({
        salaryAssignmentId: assign.id,
        salaryStructureVersionId: assign.salaryStructureVersionId,
        salaryBasis: assign.salaryBasis,
        segmentStart: segStart,
        segmentEnd: segEnd,
        eligibleDays: segDays.length,
        currency: assign.currency,
        dailyRate: assign.dailyRate,
        hourlyRate: assign.hourlyRate,
        targetGrossInput: assign.targetGrossInput,
        components: nodes,
      });
    }

    // Reuse Phase 10 EffectiveAttendanceDay / AttendanceDay / OvertimeRecord / ReconciliationConflict
    // Execute sequentially on transaction client `tx` to avoid pg concurrent-query deprecation warnings.
    const effDays = await tx.effectiveAttendanceDay.findMany({
      where: { employeeProfileId, dutyDate: { gte: periodStart, lte: periodEnd } },
    });
    const attDays = await tx.attendanceDay.findMany({
      where: { employeeProfileId, dutyDate: { gte: periodStart, lte: periodEnd } },
    });
    const otRecords = await tx.overtimeRecord.findMany({
      where: { employeeProfileId, dutyDate: { gte: periodStart, lte: periodEnd } },
      include: {
        payrollOvertimeReservations: {
          where: { status: { not: 'RELEASED' } },
        },
      },
    });
    const pendingRegs = await tx.attendanceRegularizationRequest.count({
      where: {
        employeeProfileId,
        dutyDate: { gte: periodStart, lte: periodEnd },
        status: { in: ['SUBMITTED', 'IN_REVIEW'] },
      },
    });
    const openConflicts = await tx.reconciliationConflict.count({
      where: {
        employeeProfileId,
        dutyDate: { gte: periodStart, lte: periodEnd },
        status: 'OPEN',
      },
    });
    const verifiedBank = await tx.employeeBankAccount.findFirst({
      where: {
        organizationId,
        employeeProfileId,
        isPrimary: true,
        verificationStatus: 'VERIFIED',
        deactivatedAt: null,
      },
      select: { id: true, accountNumberLastFour: true, ifscCode: true, bankName: true },
    });
    const adjustments = await tx.payrollAdjustment.findMany({
      where: {
        organizationId,
        employeeProfileId,
        payrollPeriod: { periodStart, periodEnd },
        status: 'APPROVED',
        OR: [{ includedInRunId: null }, { includedInRunId: payrollRunId }],
      },
    });
    const externalInputs = await tx.payrollExternalInput.findMany({
      where: {
        organizationId,
        employeeProfileId,
        payrollPeriod: { periodStart, periodEnd },
        status: { not: 'CANCELLED' },
      },
    });

    let presentUnits = ZERO;
    let halfDayUnits = ZERO;
    let absentUnits = ZERO;
    let paidLeaveUnits = ZERO;
    let unpaidLeaveUnits = ZERO;
    let partiallyPaidLeaveUnits = ZERO;
    let weeklyOffUnits = ZERO;
    let paidHolidayUnits = ZERO;
    let scheduledWorkingSeconds = 0;
    let actualCreditedWorkingSeconds = 0;
    let scheduledWorkingDays = 0;

    if (effDays.length > 0) {
      for (const day of effDays) {
        scheduledWorkingSeconds += day.scheduledSeconds;
        actualCreditedWorkingSeconds += day.workedNetSeconds;
        paidLeaveUnits = dAdd(paidLeaveUnits, day.paidLeaveUnits);
        unpaidLeaveUnits = dAdd(unpaidLeaveUnits, day.unpaidLeaveUnits);
        partiallyPaidLeaveUnits = dAdd(partiallyPaidLeaveUnits, day.partiallyPaidLeaveUnits);
        if (!day.isHoliday && !day.isWeeklyOff) scheduledWorkingDays += 1;
        if (day.effectiveClassification === 'PRESENT') presentUnits = dAdd(presentUnits, 1);
        else if (day.effectiveClassification === 'HALF_DAY') halfDayUnits = dAdd(halfDayUnits, 1);
        else if (day.effectiveClassification === 'ABSENT') absentUnits = dAdd(absentUnits, 1);
        else if (day.effectiveClassification === 'WEEKLY_OFF') weeklyOffUnits = dAdd(weeklyOffUnits, 1);
        else if (
          day.effectiveClassification === 'HOLIDAY' ||
          day.effectiveClassification === 'OPTIONAL_HOLIDAY' ||
          day.effectiveClassification === 'HOLIDAY_WORKED'
        ) {
          paidHolidayUnits = dAdd(paidHolidayUnits, 1);
        }
      }
    } else if (attDays.length > 0) {
      scheduledWorkingDays = attDays.length;
      for (const day of attDays) {
        scheduledWorkingSeconds += day.scheduledSeconds;
        actualCreditedWorkingSeconds += day.netWorkingSeconds;
        if (day.attendanceStatus === 'PRESENT') presentUnits = dAdd(presentUnits, 1);
        else if (day.attendanceStatus === 'HALF_DAY') halfDayUnits = dAdd(halfDayUnits, 1);
        else if (day.attendanceStatus === 'ABSENT') absentUnits = dAdd(absentUnits, 1);
        else if (day.attendanceStatus === 'WEEKLY_OFF') weeklyOffUnits = dAdd(weeklyOffUnits, 1);
      }
    } else {
      // No attendance rows yet — use eligible calendar days as default scheduled context
      scheduledWorkingDays = eligibleDates.length;
    }

    const missedPunchCount = attDays.filter((dy) => dy.hasMissedPunch).length;
    const pendingOvertimeCount = otRecords.filter((r) => r.status === 'PENDING_APPROVAL').length;
    const overtimeReevalCount = otRecords.filter((r) => r.status === 'REEVALUATION_REQUIRED').length;

    // Only approved PAID_OVERTIME records NOT already reserved/settled by another run!
    const eligibleOvertime = otRecords.filter(
      (r) =>
        r.status === 'APPROVED' &&
        r.settlementMethod === 'PAID_OVERTIME' &&
        r.approvedOvertimeSeconds > 0 &&
        r.payrollOvertimeReservations.every((res) => res.payrollRunId === payrollRunId),
    );

    const attendance: AttendanceInput = {
      calendarDays,
      employmentEligibleDays: eligibleDates.length,
      scheduledWorkingDays: scheduledWorkingDays || calendarDays,
      scheduledWorkingSeconds,
      actualCreditedWorkingSeconds,
      presentUnits,
      halfDayUnits,
      absentUnits,
      paidLeaveUnits,
      unpaidLeaveUnits,
      partiallyPaidLeaveUnits,
      paidHolidayUnits,
      weeklyOffUnits,
      pendingRegularizations: pendingRegs,
      missedPunchCount,
      unresolvedConflicts: openConflicts,
      pendingOvertimeCount,
      overtimeReevalCount,
      sourceRevisionRefs: {
        effectiveAttendanceRevisions: effDays.map((e) => ({
          date: formatDateOnly(e.dutyDate),
          rev: e.revisionNumber,
        })),
        overtimeRecordIds: eligibleOvertime.map((o) => o.id),
        assignmentIds: assignments.map((a) => a.id),
      },
    };

    const primaryAssign = assignments[assignments.length - 1] ?? null;
    const payrollBranchId =
      primaryAssign?.payrollBranchId ?? emp.departmentAssignments[0]?.branchId ?? null;

    return {
      emp,
      assignments,
      primaryAssign,
      payrollBranchId,
      segments,
      attendance,
      eligibleOvertime,
      verifiedBank,
      adjustments,
      externalInputs,
    };
  }

  public async createRun(
    auth: AdminAuthorizationContext,
    input: {
      payrollPeriodId: string;
      branchId?: string | null;
      payrollPolicyVersionId?: string | null;
      runType: PayrollRunType;
      employeeProfileIds?: string[];
      notes?: string | null;
    },
    meta: RequestAuditMeta,
  ) {
    await this.requirePayrollCapability(auth, 'HR_PAYROLL_PROCESSING', 'WRITE', input.branchId);

    return prisma.$transaction(async (tx) => {
      const period = await tx.payrollPeriod.findFirst({
        where: { id: input.payrollPeriodId, organizationId: auth.organizationId },
      });
      if (!period) throw ApiError.notFound('Payroll period not found', 'PAYROLL_PERIOD_NOT_FOUND');

      const policyVer = await this.resolvePolicyVersionForRun(
        tx,
        auth.organizationId,
        input.branchId ?? null,
        period.periodStart,
        input.payrollPolicyVersionId,
      );

      const payrollCode = await this.nextPayrollCode(tx, auth.organizationId, period.year, period.month);
      const run = await tx.payrollRun.create({
        data: {
          organizationId: auth.organizationId,
          payrollPeriodId: period.id,
          payrollPolicyVersionId: policyVer.id,
          payrollCode,
          branchId: input.branchId ?? null,
          runType: input.runType,
          status: 'DRAFT',
          currency: period.currency,
          notes: input.notes ?? null,
          createdBy: auth.userId,
        },
        include: { payrollPeriod: true },
      });

      // Optionally pre-populate explicit employee list
      if (input.employeeProfileIds && input.employeeProfileIds.length > 0) {
        const uniqueIds = Array.from(new Set(input.employeeProfileIds));
        const emps = await tx.employeeProfile.findMany({
          where: { id: { in: uniqueIds }, organizationId: auth.organizationId },
          include: {
            salaryAssignments: {
              where: { status: 'ACTIVE' },
              orderBy: { effectiveFrom: 'desc' },
              take: 1,
            },
            departmentAssignments: {
              where: { effectiveTo: null },
              orderBy: [{ isPrimary: 'desc' }],
              take: 1,
            },
          },
        });
        for (const emp of emps) {
          const branchId = emp.salaryAssignments[0]?.payrollBranchId ?? emp.departmentAssignments[0]?.branchId;
          if (!branchId) continue;
          await tx.payrollRunEmployee.create({
            data: {
              organizationId: auth.organizationId,
              payrollRunId: run.id,
              employeeProfileId: emp.id,
              payrollBranchId: branchId,
              currency: run.currency,
              payrollStatus: 'DRAFT',
            },
          });
        }
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PAYROLL_RUN_CREATED',
          entityType: 'PayrollRun',
          entityId: run.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { payrollCode, payrollPeriodId: period.id, runType: input.runType },
        },
        tx,
      );

      return serializeRun(run);
    });
  }

  public async listRuns(
    auth: AdminAuthorizationContext,
    query: { page: number; limit: number; payrollPeriodId?: string; branchId?: string; status?: PayrollRunStatus },
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    let branchFilter: string[] | null = null;
    if (!auth.isSuperAdmin) {
      const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_PAYROLL_PROCESSING', 'READ');
      const revScope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_PAYROLL_REVIEW', 'READ');
      const appScope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, 'HR_PAYROLL_APPROVAL', 'READ');
      const union = Array.from(new Set([...scope.branchIds, ...revScope.branchIds, ...appScope.branchIds]));
      if (union.length === 0) {
        throw ApiError.forbidden('Explicit payroll permission required', 'FORBIDDEN');
      }
      branchFilter = union;
    }

    const where: Prisma.PayrollRunWhereInput = {
      organizationId: auth.organizationId,
      ...(query.payrollPeriodId ? { payrollPeriodId: query.payrollPeriodId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.branchId ? { branchId: query.branchId } : {}),
      ...(branchFilter ? { OR: [{ branchId: null }, { branchId: { in: branchFilter } }] } : {}),
    };

    const [total, items] = await Promise.all([
      prisma.payrollRun.count({ where }),
      prisma.payrollRun.findMany({
        where,
        include: { payrollPeriod: true },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return { items: items.map(serializeRun), pagination: { page: query.page, limit: query.limit, total } };
  }

  public async getRunById(auth: AdminAuthorizationContext, runId: string) {
    const run = await prisma.payrollRun.findFirst({
      where: { id: runId, organizationId: auth.organizationId },
      include: { payrollPeriod: true },
    });
    if (!run) throw ApiError.notFound('Payroll run not found', 'PAYROLL_RUN_NOT_FOUND');
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (!auth.isSuperAdmin) {
      const ok =
        (await hrmsAccessService.hasHrmsCapability(auth.userId, 'HR_PAYROLL_PROCESSING', 'READ', run.branchId ?? undefined)) ||
        (await hrmsAccessService.hasHrmsCapability(auth.userId, 'HR_PAYROLL_REVIEW', 'READ', run.branchId ?? undefined)) ||
        (await hrmsAccessService.hasHrmsCapability(auth.userId, 'HR_PAYROLL_APPROVAL', 'READ', run.branchId ?? undefined));
      if (!ok) throw ApiError.forbidden('Explicit payroll permission required', 'FORBIDDEN');
    }
    return serializeRun(run);
  }

  public async calculateRun(
    auth: AdminAuthorizationContext,
    runId: string,
    options: { isRecalculation?: boolean; previewOnly?: boolean; employeeProfileIds?: string[] },
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      // Concurrency lock on payroll run row
      await tx.$queryRaw`
        SELECT "id" FROM "payroll_runs"
        WHERE "id" = ${runId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;

      const run = await tx.payrollRun.findFirst({
        where: { id: runId, organizationId: auth.organizationId },
        include: { payrollPeriod: true, payrollPolicyVersion: true },
      });
      if (!run) throw ApiError.notFound('Payroll run not found', 'PAYROLL_RUN_NOT_FOUND');

      await this.requirePayrollCapability(auth, 'HR_PAYROLL_PROCESSING', 'WRITE', run.branchId);

      const allowedStatuses: PayrollRunStatus[] = [
        'DRAFT',
        'VALIDATING',
        'CALCULATED',
        'CHANGES_REQUESTED',
        'UNDER_REVIEW',
      ];
      if (!options.previewOnly && !allowedStatuses.includes(run.status)) {
        throw ApiError.conflict(
          `Cannot calculate or mutate payroll run in status ${run.status}`,
          'PAYROLL_RUN_IMMUTABLE',
        );
      }

      const policy = run.payrollPolicyVersion
        ? run.payrollPolicyVersion
        : await this.resolvePolicyVersionForRun(tx, auth.organizationId, run.branchId, run.payrollPeriod.periodStart);

      const periodStartIso = formatDateOnly(run.payrollPeriod.periodStart);
      const periodEndIso = formatDateOnly(run.payrollPeriod.periodEnd);

      // Determine deduplicated list of eligible employees (multi-branch safe!)
      let employeeIds: string[];
      if (options.employeeProfileIds && options.employeeProfileIds.length > 0) {
        employeeIds = Array.from(new Set(options.employeeProfileIds));
      } else {
        const existingRunEmps = await tx.payrollRunEmployee.findMany({
          where: { payrollRunId: run.id },
          select: { employeeProfileId: true },
        });
        if (existingRunEmps.length > 0) {
          employeeIds = Array.from(new Set(existingRunEmps.map((e) => e.employeeProfileId)));
        } else {
          // Resolve eligible employees by payroll-owning branch assignment (deduplicated per employee!)
          const empWhere: Prisma.EmployeeProfileWhereInput = {
            organizationId: auth.organizationId,
            joiningDate: { lte: run.payrollPeriod.periodEnd },
            user: { isActive: true },
            ...(run.branchId
              ? {
                  OR: [
                    { salaryAssignments: { some: { status: 'ACTIVE', payrollBranchId: run.branchId } } },
                    {
                      AND: [
                        { salaryAssignments: { none: { status: 'ACTIVE' } } },
                        { departmentAssignments: { some: { effectiveTo: null, branchId: run.branchId } } },
                      ],
                    },
                  ],
                }
              : {}),
          };
          const emps = await tx.employeeProfile.findMany({
            where: empWhere,
            select: { id: true },
            orderBy: { employeeCode: 'asc' },
          });
          employeeIds = emps.map((e) => e.id);
        }
      }

      const nextCalcVersion = run.calculationVersion + 1;
      let totalGross = ZERO;
      let totalVariable = ZERO;
      let totalEarnings = ZERO;
      let totalDeductions = ZERO;
      let totalNetPay = ZERO;
      let totalEmployerCost = ZERO;
      let totalBlockers = 0;

      const previewResults = [];

      if (!options.previewOnly) {
        // Release prior draft overtime reservations for this run before recalculating
        await tx.payrollOvertimeReservation.updateMany({
          where: { payrollRunId: run.id, status: 'DRAFT_RESERVED' },
          data: { status: 'RELEASED' },
        });
      }

      const runHashes: string[] = [];

      for (const empId of employeeIds) {
        const ctx = await this.loadEmployeeSegmentsAndAttendance(
          tx,
          auth.organizationId,
          empId,
          periodStartIso,
          periodEndIso,
          run.id,
        );
        if (!ctx || !ctx.payrollBranchId) continue;

        // Check for duplicate REGULAR payroll in another active run for the same period & employee
        const dupReasons: string[] = [];
        if (run.runType === 'REGULAR') {
          const dup = await tx.payrollRunEmployee.findFirst({
            where: {
              organizationId: auth.organizationId,
              employeeProfileId: empId,
              payrollRunId: { not: run.id },
              payrollRun: {
                payrollPeriodId: run.payrollPeriodId,
                runType: 'REGULAR',
                status: { notIn: ['CANCELLED', 'SUPERSEDED'] },
              },
            },
            select: { payrollRun: { select: { payrollCode: true } } },
          });
          if (dup) {
            dupReasons.push(`DUPLICATE_REGULAR_PAYROLL:${dup.payrollRun.payrollCode}`);
          }
        }

        const calc = calculateEmployeeMonthlyPayroll({
          organizationId: auth.organizationId,
          employeeProfileId: empId,
          policy: {
            currency: run.currency,
            prorationBasis: policy.prorationBasis,
            configuredFixedDivisor: policy.configuredFixedDivisor,
            roundingMethod: policy.roundingMethod,
            roundingScale: policy.roundingScale,
            unpaidLeaveRepresentation: policy.unpaidLeaveRepresentation,
            overtimeCalculationBase: policy.overtimeCalculationBase,
            defaultOvertimeHourlyRate: policy.defaultOvertimeHourlyRate,
            defaultOvertimeMultiplier: policy.defaultOvertimeMultiplier,
            partialPaidLeaveRatio: policy.partialPaidLeaveRatio,
            requireVerifiedBankForExport: policy.requireVerifiedBankForExport,
            requireStatutoryInputsVerified: policy.requireStatutoryInputsVerified,
          },
          segments: ctx.segments,
          attendance: ctx.attendance,
          approvedOvertime: ctx.eligibleOvertime.map((o) => ({
            overtimeRecordId: o.id,
            approvedSeconds: o.approvedOvertimeSeconds,
            hourlyRate: ctx.primaryAssign?.hourlyRate ?? policy.defaultOvertimeHourlyRate ?? null,
            multiplier: o.applicableMultiplier ?? policy.defaultOvertimeMultiplier ?? d(1),
          })),
          adjustments: ctx.adjustments.map((a) => ({
            id: a.id,
            adjustmentType: a.adjustmentType,
            amount: a.amount,
            referenceCode: a.referenceCode,
            reason: a.reason,
          })),
          externalInputs: ctx.externalInputs,
          hasVerifiedBankAccount: Boolean(ctx.verifiedBank),
          paymentMode: ctx.primaryAssign?.paymentMode ?? 'BANK_TRANSFER',
        });

        const allBlockers = [...dupReasons, ...calc.blockingReasons];
        if (allBlockers.length > 0) totalBlockers += allBlockers.length;
        runHashes.push(calc.snapshotHash);

        totalGross = dAdd(totalGross, calc.grossEarnings);
        totalVariable = dAdd(totalVariable, calc.variableEarnings);
        totalEarnings = dAdd(totalEarnings, calc.totalEarnings);
        totalDeductions = dAdd(totalDeductions, calc.totalDeductions);
        totalNetPay = dAdd(totalNetPay, calc.netPay);
        totalEmployerCost = dAdd(totalEmployerCost, calc.employerCost);

        if (options.previewOnly) {
          previewResults.push({
            employeeProfileId: empId,
            employeeCode: ctx.emp.employeeCode,
            employeeName: ctx.emp.user.fullName,
            payrollBranchId: ctx.payrollBranchId,
            grossEarnings: formatMoney(calc.grossEarnings),
            variableEarnings: formatMoney(calc.variableEarnings),
            overtimeAmount: formatMoney(calc.overtimeAmount),
            totalEarnings: formatMoney(calc.totalEarnings),
            totalDeductions: formatMoney(calc.totalDeductions),
            netPay: formatMoney(calc.netPay),
            employerCost: formatMoney(calc.employerCost),
            blockingReasons: allBlockers,
            lines: calc.lines.map((l) => ({
              ...l,
              baseAmount: l.baseAmount ? formatMoney(l.baseAmount) : null,
              calculatedAmount: l.calculatedAmount.toFixed(4),
              roundedAmount: formatMoney(l.roundedAmount),
              rateOrPercentage: l.rateOrPercentage ? l.rateOrPercentage.toFixed(4) : null,
              quantity: l.quantity ? l.quantity.toFixed(4) : null,
              prorationFactor: l.prorationFactor ? l.prorationFactor.toFixed(6) : null,
            })),
          });
          continue;
        }

        // Upsert PayrollRunEmployee
        const runEmp = await tx.payrollRunEmployee.upsert({
          where: {
            payrollRunId_employeeProfileId: {
              payrollRunId: run.id,
              employeeProfileId: empId,
            },
          },
          create: {
            organizationId: auth.organizationId,
            payrollRunId: run.id,
            employeeProfileId: empId,
            payrollBranchId: ctx.payrollBranchId,
            salaryAssignmentId: ctx.primaryAssign?.id ?? null,
            salaryStructureVersionId: ctx.primaryAssign?.salaryStructureVersionId ?? null,
            bankAccountId: ctx.verifiedBank?.id ?? null,
            paymentMode: ctx.primaryAssign?.paymentMode ?? 'BANK_TRANSFER',
            currency: run.currency,
            calendarDays: ctx.attendance.calendarDays,
            eligibleDays: d(ctx.attendance.employmentEligibleDays),
            scheduledDays: d(ctx.attendance.scheduledWorkingDays),
            scheduledSeconds: ctx.attendance.scheduledWorkingSeconds,
            workedSeconds: ctx.attendance.actualCreditedWorkingSeconds,
            presentUnits: ctx.attendance.presentUnits,
            halfDayUnits: ctx.attendance.halfDayUnits,
            paidLeaveUnits: ctx.attendance.paidLeaveUnits,
            unpaidLeaveUnits: ctx.attendance.unpaidLeaveUnits,
            partiallyPaidLeaveUnits: ctx.attendance.partiallyPaidLeaveUnits,
            paidHolidayUnits: ctx.attendance.paidHolidayUnits,
            weeklyOffUnits: ctx.attendance.weeklyOffUnits,
            approvedOvertimeSeconds: ctx.eligibleOvertime.reduce((s, o) => s + o.approvedOvertimeSeconds, 0),
            prorationDivisor: calc.prorationDivisor,
            prorationBasis: calc.prorationBasis,
            grossEarnings: calc.grossEarnings,
            variableEarnings: calc.variableEarnings,
            overtimeAmount: calc.overtimeAmount,
            adjustmentEarnings: calc.adjustmentEarnings,
            totalEarnings: calc.totalEarnings,
            unpaidAbsenceDeduction: calc.unpaidAbsenceDeduction,
            componentDeductions: calc.componentDeductions,
            adjustmentDeductions: calc.adjustmentDeductions,
            totalDeductions: calc.totalDeductions,
            roundingAdjustment: calc.roundingAdjustment,
            netPay: calc.netPay,
            employerCost: calc.employerCost,
            outstandingAmount: calc.netPay,
            payrollStatus: 'CALCULATED',
            paymentStatus: 'UNPAID',
            hasBlockers: allBlockers.length > 0,
            blockingReasons: allBlockers,
            calculationVersion: nextCalcVersion,
            sourceRevision: calc.snapshotHash,
          },
          update: {
            payrollBranchId: ctx.payrollBranchId,
            salaryAssignmentId: ctx.primaryAssign?.id ?? null,
            salaryStructureVersionId: ctx.primaryAssign?.salaryStructureVersionId ?? null,
            bankAccountId: ctx.verifiedBank?.id ?? null,
            paymentMode: ctx.primaryAssign?.paymentMode ?? 'BANK_TRANSFER',
            calendarDays: ctx.attendance.calendarDays,
            eligibleDays: d(ctx.attendance.employmentEligibleDays),
            scheduledDays: d(ctx.attendance.scheduledWorkingDays),
            scheduledSeconds: ctx.attendance.scheduledWorkingSeconds,
            workedSeconds: ctx.attendance.actualCreditedWorkingSeconds,
            presentUnits: ctx.attendance.presentUnits,
            halfDayUnits: ctx.attendance.halfDayUnits,
            paidLeaveUnits: ctx.attendance.paidLeaveUnits,
            unpaidLeaveUnits: ctx.attendance.unpaidLeaveUnits,
            partiallyPaidLeaveUnits: ctx.attendance.partiallyPaidLeaveUnits,
            paidHolidayUnits: ctx.attendance.paidHolidayUnits,
            weeklyOffUnits: ctx.attendance.weeklyOffUnits,
            approvedOvertimeSeconds: ctx.eligibleOvertime.reduce((s, o) => s + o.approvedOvertimeSeconds, 0),
            prorationDivisor: calc.prorationDivisor,
            prorationBasis: calc.prorationBasis,
            grossEarnings: calc.grossEarnings,
            variableEarnings: calc.variableEarnings,
            overtimeAmount: calc.overtimeAmount,
            adjustmentEarnings: calc.adjustmentEarnings,
            totalEarnings: calc.totalEarnings,
            unpaidAbsenceDeduction: calc.unpaidAbsenceDeduction,
            componentDeductions: calc.componentDeductions,
            adjustmentDeductions: calc.adjustmentDeductions,
            totalDeductions: calc.totalDeductions,
            roundingAdjustment: calc.roundingAdjustment,
            netPay: calc.netPay,
            employerCost: calc.employerCost,
            outstandingAmount: calc.netPay,
            payrollStatus: 'CALCULATED',
            hasBlockers: allBlockers.length > 0,
            blockingReasons: allBlockers,
            calculationVersion: nextCalcVersion,
            sourceRevision: calc.snapshotHash,
          },
        });

        // Replace segments & component lines for this draft calculation
        await tx.payrollRunEmployeeSegment.deleteMany({ where: { payrollRunEmployeeId: runEmp.id } });
        await tx.payrollEmployeeComponent.deleteMany({ where: { payrollRunEmployeeId: runEmp.id } });

        for (const seg of calc.segments) {
          await tx.payrollRunEmployeeSegment.create({
            data: {
              payrollRunEmployeeId: runEmp.id,
              segmentIndex: seg.segmentIndex,
              salaryAssignmentId: seg.salaryAssignmentId,
              salaryStructureVersionId: seg.salaryStructureVersionId,
              segmentStart: parseIsoDateOnly(seg.segmentStart),
              segmentEnd: parseIsoDateOnly(seg.segmentEnd),
              eligibleDays: seg.eligibleDays,
              divisor: seg.divisor,
              prorationFactor: seg.prorationFactor,
              segmentGross: seg.segmentGross,
              segmentDeductions: seg.segmentDeductions,
              segmentEmployerCost: seg.segmentEmployerCost,
              breakdownJson: seg.breakdown.map((b) => ({
                code: b.componentCode,
                name: b.componentName,
                type: b.componentType,
                roundedAmount: formatMoney(b.roundedAmount),
              })),
            },
          });
        }

        if (calc.lines.length > 0) {
          await tx.payrollEmployeeComponent.createMany({
            data: calc.lines.map((l) => ({
              payrollRunEmployeeId: runEmp.id,
              salaryComponentId: l.salaryComponentId,
              segmentIndex: l.segmentIndex,
              componentCode: l.componentCode,
              componentName: l.componentName,
              componentType: l.componentType,
              calculationType: l.calculationType,
              baseAmount: l.baseAmount,
              rateOrPercentage: l.rateOrPercentage,
              quantity: l.quantity,
              prorationFactor: l.prorationFactor,
              calculatedAmount: l.calculatedAmount,
              roundedAmount: l.roundedAmount,
              includeInGross: l.includeInGross,
              includeInCTC: l.includeInCTC,
              affectsNetPay: l.affectsNetPay,
              sourceReference: l.sourceReference,
              explanation: l.explanation,
              displayOrder: l.displayOrder,
            })),
          });
        }

        // Draft-reserve consumed overtime records (prevent duplicate inclusion)
        for (const ot of calc.overtimeBreakdown) {
          await tx.payrollOvertimeReservation.create({
            data: {
              organizationId: auth.organizationId,
              overtimeRecordId: ot.overtimeRecordId,
              payrollRunId: run.id,
              payrollRunEmployeeId: runEmp.id,
              reservedSeconds: ot.seconds,
              hourlyRate: ot.hourlyRate,
              multiplier: ot.multiplier,
              amount: ot.amount,
              status: 'DRAFT_RESERVED',
            },
          });
        }

        // Store reproducible calculation snapshot
        const primaryDept = ctx.emp.departmentAssignments[0];
        await tx.payrollInputSnapshot.upsert({
          where: { payrollRunEmployeeId: runEmp.id },
          create: {
            payrollRunEmployeeId: runEmp.id,
            formulaVersion: '1.0.0',
            employeeIdentityJson: {
              employeeProfileId: ctx.emp.id,
              employeeCode: ctx.emp.employeeCode,
              fullName: ctx.emp.user.fullName,
              designation: primaryDept?.designation?.designationName ?? ctx.emp.designation,
              department: primaryDept?.department?.departmentName ?? null,
              branchName: primaryDept?.branch?.branchName ?? null,
              joiningDate: formatDateOnly(ctx.emp.joiningDate),
              employmentType: ctx.emp.employmentType,
            },
            salaryStructureJson: {
              segments: ctx.segments.map((s) => ({
                assignmentId: s.salaryAssignmentId,
                versionId: s.salaryStructureVersionId,
                start: s.segmentStart,
                end: s.segmentEnd,
                eligibleDays: s.eligibleDays,
                basis: s.salaryBasis,
              })),
            },
            attendanceSummaryJson: {
              calendarDays: ctx.attendance.calendarDays,
              eligibleDays: ctx.attendance.employmentEligibleDays,
              scheduledDays: ctx.attendance.scheduledWorkingDays,
              scheduledSeconds: ctx.attendance.scheduledWorkingSeconds,
              workedSeconds: ctx.attendance.actualCreditedWorkingSeconds,
              presentUnits: d(ctx.attendance.presentUnits).toFixed(4),
              halfDayUnits: d(ctx.attendance.halfDayUnits).toFixed(4),
              absentUnits: d(ctx.attendance.absentUnits).toFixed(4),
              paidHolidayUnits: d(ctx.attendance.paidHolidayUnits).toFixed(4),
              weeklyOffUnits: d(ctx.attendance.weeklyOffUnits).toFixed(4),
            },
            leaveSummaryJson: {
              paidLeaveUnits: d(ctx.attendance.paidLeaveUnits).toFixed(4),
              unpaidLeaveUnits: d(ctx.attendance.unpaidLeaveUnits).toFixed(4),
              partiallyPaidLeaveUnits: d(ctx.attendance.partiallyPaidLeaveUnits).toFixed(4),
            },
            overtimeReferencesJson: calc.overtimeBreakdown.map((o) => ({
              overtimeRecordId: o.overtimeRecordId,
              seconds: o.seconds,
              hourlyRate: o.hourlyRate.toFixed(4),
              multiplier: o.multiplier.toFixed(4),
              amount: formatMoney(o.amount),
            })),
            adjustmentRefsJson: ctx.adjustments.map((a) => ({
              id: a.id,
              referenceCode: a.referenceCode,
              type: a.adjustmentType,
              amount: formatMoney(a.amount),
            })),
            externalInputsJson: ctx.externalInputs.map((e) => ({
              id: e.id,
              code: e.inputCode,
              category: e.category,
              status: e.status,
              amount: e.amount ? formatMoney(e.amount) : null,
            })),
            bankAccountRefJson: ctx.verifiedBank
              ? {
                  bankAccountId: ctx.verifiedBank.id,
                  bankName: ctx.verifiedBank.bankName,
                  maskedAccountNumber: `XXXXXXXX${ctx.verifiedBank.accountNumberLastFour}`,
                  ifscCode: ctx.verifiedBank.ifscCode,
                }
              : Prisma.JsonNull,
            policyVersionRefJson: {
              policyVersionId: policy.id,
              versionNumber: policy.versionNumber,
              prorationBasis: policy.prorationBasis,
              configuredFixedDivisor: policy.configuredFixedDivisor?.toString() ?? null,
              roundingMethod: policy.roundingMethod,
              unpaidLeaveRepresentation: policy.unpaidLeaveRepresentation,
            },
            calculationInputsJson: {
              prorationDivisor: calc.prorationDivisor.toFixed(4),
              sourceRevisionRefs: ctx.attendance.sourceRevisionRefs ?? {},
            } as unknown as Prisma.InputJsonValue,
            totalsJson: {
              grossEarnings: formatMoney(calc.grossEarnings),
              variableEarnings: formatMoney(calc.variableEarnings),
              overtimeAmount: formatMoney(calc.overtimeAmount),
              totalEarnings: formatMoney(calc.totalEarnings),
              totalDeductions: formatMoney(calc.totalDeductions),
              netPay: formatMoney(calc.netPay),
              employerCost: formatMoney(calc.employerCost),
            },
            snapshotHash: calc.snapshotHash,
            isLocked: false,
          },
          update: {
            employeeIdentityJson: {
              employeeProfileId: ctx.emp.id,
              employeeCode: ctx.emp.employeeCode,
              fullName: ctx.emp.user.fullName,
              designation: primaryDept?.designation?.designationName ?? ctx.emp.designation,
              department: primaryDept?.department?.departmentName ?? null,
              branchName: primaryDept?.branch?.branchName ?? null,
              joiningDate: formatDateOnly(ctx.emp.joiningDate),
              employmentType: ctx.emp.employmentType,
            },
            attendanceSummaryJson: {
              calendarDays: ctx.attendance.calendarDays,
              eligibleDays: ctx.attendance.employmentEligibleDays,
              scheduledDays: ctx.attendance.scheduledWorkingDays,
              presentUnits: d(ctx.attendance.presentUnits).toFixed(4),
              halfDayUnits: d(ctx.attendance.halfDayUnits).toFixed(4),
              absentUnits: d(ctx.attendance.absentUnits).toFixed(4),
              paidHolidayUnits: d(ctx.attendance.paidHolidayUnits).toFixed(4),
              weeklyOffUnits: d(ctx.attendance.weeklyOffUnits).toFixed(4),
            },
            leaveSummaryJson: {
              paidLeaveUnits: d(ctx.attendance.paidLeaveUnits).toFixed(4),
              unpaidLeaveUnits: d(ctx.attendance.unpaidLeaveUnits).toFixed(4),
              partiallyPaidLeaveUnits: d(ctx.attendance.partiallyPaidLeaveUnits).toFixed(4),
            },
            overtimeReferencesJson: calc.overtimeBreakdown.map((o) => ({
              overtimeRecordId: o.overtimeRecordId,
              seconds: o.seconds,
              hourlyRate: o.hourlyRate.toFixed(4),
              multiplier: o.multiplier.toFixed(4),
              amount: formatMoney(o.amount),
            })),
            totalsJson: {
              grossEarnings: formatMoney(calc.grossEarnings),
              variableEarnings: formatMoney(calc.variableEarnings),
              overtimeAmount: formatMoney(calc.overtimeAmount),
              totalEarnings: formatMoney(calc.totalEarnings),
              totalDeductions: formatMoney(calc.totalDeductions),
              netPay: formatMoney(calc.netPay),
              employerCost: formatMoney(calc.employerCost),
            },
            snapshotHash: calc.snapshotHash,
          },
        });
      }

      const sourceRevisionHash = crypto
        .createHash('sha256')
        .update(runHashes.sort().join('|'), 'utf8')
        .digest('hex');

      if (options.previewOnly) {
        return {
          payrollRunId: run.id,
          previewOnly: true,
          employeeCount: previewResults.length,
          blockerCount: totalBlockers,
          totalGross: formatMoney(totalGross),
          totalVariableEarnings: formatMoney(totalVariable),
          totalEarnings: formatMoney(totalEarnings),
          totalDeductions: formatMoney(totalDeductions),
          totalNetPay: formatMoney(totalNetPay),
          totalEmployerCost: formatMoney(totalEmployerCost),
          employees: previewResults,
        };
      }

      // Invalidate any stale approvals when recalculating
      const updatedRun = await tx.payrollRun.update({
        where: { id: run.id },
        data: {
          status: 'CALCULATED',
          employeeCount: employeeIds.length,
          blockerCount: totalBlockers,
          totalGross,
          totalVariableEarnings: totalVariable,
          totalEarnings,
          totalDeductions,
          totalNetPay,
          totalEmployerCost,
          totalOutstanding: totalNetPay,
          calculationVersion: nextCalcVersion,
          sourceRevisionHash,
          calculatedAt: new Date(),
          approvedAt: null,
          approvedBy: null,
        },
        include: { payrollPeriod: true },
      });

      await tx.payrollCalculationHistory.create({
        data: {
          payrollRunId: run.id,
          calculationVersion: nextCalcVersion,
          employeeCount: employeeIds.length,
          blockerCount: totalBlockers,
          totalGross,
          totalEarnings,
          totalDeductions,
          totalNetPay,
          totalEmployerCost,
          sourceRevisionHash,
          reason: options.isRecalculation ? 'Recalculation' : 'Initial calculation',
          calculatedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: options.isRecalculation ? 'PAYROLL_RECALCULATED' : 'PAYROLL_CALCULATED',
          entityType: 'PayrollRun',
          entityId: run.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            payrollCode: run.payrollCode,
            calculationVersion: nextCalcVersion,
            employeeCount: employeeIds.length,
            blockerCount: totalBlockers,
          },
        },
        tx,
      );

      return serializeRun(updatedRun);
    });
  }

  public async getBlockers(auth: AdminAuthorizationContext, runId: string) {
    await this.getRunById(auth, runId);
    const rows = await prisma.payrollRunEmployee.findMany({
      where: { payrollRunId: runId, organizationId: auth.organizationId, hasBlockers: true },
      include: { employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } } },
    });
    return {
      payrollRunId: runId,
      blockedEmployeeCount: rows.length,
      blockers: rows.map((r) => ({
        payrollRunEmployeeId: r.id,
        employeeProfileId: r.employeeProfileId,
        employeeCode: r.employeeProfile.employeeCode,
        employeeName: r.employeeProfile.user.fullName,
        blockingReasons: r.blockingReasons,
      })),
    };
  }

  public async listRunEmployees(auth: AdminAuthorizationContext, runId: string) {
    await this.getRunById(auth, runId);
    const rows = await prisma.payrollRunEmployee.findMany({
      where: { payrollRunId: runId, organizationId: auth.organizationId },
      include: {
        employeeProfile: { select: { employeeCode: true, designation: true, user: { select: { fullName: true } } } },
        payrollBranch: { select: { branchCode: true, branchName: true } },
      },
      orderBy: { employeeProfile: { employeeCode: 'asc' } },
    });
    return rows.map(serializeRunEmployee);
  }

  public async getRunEmployeeDetail(auth: AdminAuthorizationContext, runId: string, employeeId: string) {
    await this.getRunById(auth, runId);
    const row = await prisma.payrollRunEmployee.findFirst({
      where: {
        payrollRunId: runId,
        organizationId: auth.organizationId,
        OR: [{ id: employeeId }, { employeeProfileId: employeeId }],
      },
      include: {
        employeeProfile: { select: { employeeCode: true, designation: true, user: { select: { fullName: true } } } },
        payrollBranch: { select: { branchCode: true, branchName: true } },
        components: { orderBy: { displayOrder: 'asc' } },
        segments: { orderBy: { segmentIndex: 'asc' } },
        inputSnapshot: true,
      },
    });
    if (!row) throw ApiError.notFound('Payroll employee record not found', 'PAYROLL_EMPLOYEE_NOT_FOUND');

    return {
      ...serializeRunEmployee(row),
      segments: row.segments.map((s) => ({
        ...s,
        segmentStart: formatDateOnly(s.segmentStart),
        segmentEnd: formatDateOnly(s.segmentEnd),
        eligibleDays: s.eligibleDays.toFixed(4),
        divisor: s.divisor.toFixed(4),
        prorationFactor: s.prorationFactor.toFixed(6),
        segmentGross: formatMoney(s.segmentGross),
        segmentDeductions: formatMoney(s.segmentDeductions),
        segmentEmployerCost: formatMoney(s.segmentEmployerCost),
      })),
      components: row.components.map((c) => ({
        ...c,
        baseAmount: c.baseAmount ? formatMoney(c.baseAmount) : null,
        rateOrPercentage: c.rateOrPercentage ? c.rateOrPercentage.toFixed(4) : null,
        quantity: c.quantity ? c.quantity.toFixed(4) : null,
        prorationFactor: c.prorationFactor ? c.prorationFactor.toFixed(6) : null,
        calculatedAmount: c.calculatedAmount.toFixed(4),
        roundedAmount: formatMoney(c.roundedAmount),
      })),
      snapshot: row.inputSnapshot,
    };
  }

  public async getCalculationHistory(auth: AdminAuthorizationContext, runId: string) {
    await this.getRunById(auth, runId);
    const rows = await prisma.payrollCalculationHistory.findMany({
      where: { payrollRunId: runId },
      orderBy: { calculationVersion: 'desc' },
    });
    return rows.map((h) => ({
      ...h,
      totalGross: formatMoney(h.totalGross),
      totalEarnings: formatMoney(h.totalEarnings),
      totalDeductions: formatMoney(h.totalDeductions),
      totalNetPay: formatMoney(h.totalNetPay),
      totalEmployerCost: formatMoney(h.totalEmployerCost),
    }));
  }

  public async submitRun(auth: AdminAuthorizationContext, runId: string, comments: string | null | undefined, meta: RequestAuditMeta) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "payroll_runs" WHERE "id" = ${runId}::uuid FOR UPDATE`;
      const run = await tx.payrollRun.findFirst({
        where: { id: runId, organizationId: auth.organizationId },
        include: { payrollPeriod: true },
      });
      if (!run) throw ApiError.notFound('Payroll run not found', 'PAYROLL_RUN_NOT_FOUND');
      await this.requirePayrollCapability(auth, 'HR_PAYROLL_PROCESSING', 'WRITE', run.branchId);
      if (run.status !== 'CALCULATED' && run.status !== 'CHANGES_REQUESTED') {
        throw ApiError.conflict(`Cannot submit payroll run in status ${run.status}`, 'INVALID_STATE_TRANSITION');
      }
      if (run.employeeCount === 0) {
        throw ApiError.conflict('Cannot submit an empty payroll run', 'EMPTY_PAYROLL_RUN');
      }

      const updated = await tx.payrollRun.update({
        where: { id: run.id },
        data: { status: 'UNDER_REVIEW', submittedBy: auth.userId, submittedAt: new Date() },
        include: { payrollPeriod: true },
      });
      await tx.payrollApproval.create({
        data: { payrollRunId: run.id, action: 'SUBMITTED', actorUserId: auth.userId, comments: comments ?? null },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PAYROLL_SUBMITTED',
          entityType: 'PayrollRun',
          entityId: run.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { payrollCode: run.payrollCode },
        },
        tx,
      );
      return serializeRun(updated);
    });
  }

  public async approveRun(
    auth: AdminAuthorizationContext,
    runId: string,
    comments: string | null | undefined,
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "payroll_runs" WHERE "id" = ${runId}::uuid FOR UPDATE`;
      const run = await tx.payrollRun.findFirst({
        where: { id: runId, organizationId: auth.organizationId },
        include: { payrollPeriod: true, payrollPolicyVersion: true },
      });
      if (!run) throw ApiError.notFound('Payroll run not found', 'PAYROLL_RUN_NOT_FOUND');
      await this.requirePayrollCapability(auth, 'HR_PAYROLL_APPROVAL', 'WRITE', run.branchId);

      if (run.status !== 'UNDER_REVIEW') {
        throw ApiError.conflict(`Cannot approve payroll run in status ${run.status}`, 'INVALID_STATE_TRANSITION');
      }

      // Maker-checker separation of duties
      const requireMakerChecker = run.payrollPolicyVersion?.requireMakerChecker ?? true;
      if (requireMakerChecker && (run.submittedBy === auth.userId || run.createdBy === auth.userId)) {
        throw ApiError.forbidden(
          'Separation of duties: payroll preparer/submitter cannot approve the same payroll run',
          'SELF_APPROVAL_FORBIDDEN',
        );
      }

      // Block approval when unresolved blockers remain
      if (run.blockerCount > 0 && !(run.payrollPolicyVersion?.allowLockWithPendingReview ?? false)) {
        throw ApiError.conflict(
          `Cannot approve payroll run with ${run.blockerCount} unresolved blocker(s). Resolve blockers and recalculate.`,
          'PAYROLL_BLOCKERS_REMAIN',
        );
      }

      const updated = await tx.payrollRun.update({
        where: { id: run.id },
        data: { status: 'APPROVED', approvedBy: auth.userId, approvedAt: new Date() },
        include: { payrollPeriod: true },
      });
      await tx.payrollApproval.create({
        data: { payrollRunId: run.id, action: 'APPROVED', actorUserId: auth.userId, comments: comments ?? null },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PAYROLL_APPROVED',
          entityType: 'PayrollRun',
          entityId: run.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { payrollCode: run.payrollCode },
        },
        tx,
      );
      return serializeRun(updated);
    });
  }

  public async rejectRun(auth: AdminAuthorizationContext, runId: string, reason: string, meta: RequestAuditMeta) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "payroll_runs" WHERE "id" = ${runId}::uuid FOR UPDATE`;
      const run = await tx.payrollRun.findFirst({
        where: { id: runId, organizationId: auth.organizationId },
        include: { payrollPeriod: true },
      });
      if (!run) throw ApiError.notFound('Payroll run not found', 'PAYROLL_RUN_NOT_FOUND');
      await this.requirePayrollCapability(auth, 'HR_PAYROLL_APPROVAL', 'WRITE', run.branchId);
      if (run.status !== 'UNDER_REVIEW') {
        throw ApiError.conflict(`Cannot reject payroll run in status ${run.status}`, 'INVALID_STATE_TRANSITION');
      }

      const updated = await tx.payrollRun.update({
        where: { id: run.id },
        data: { status: 'CHANGES_REQUESTED', rejectionReason: reason },
        include: { payrollPeriod: true },
      });
      await tx.payrollApproval.create({
        data: { payrollRunId: run.id, action: 'REJECTED', actorUserId: auth.userId, comments: reason },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PAYROLL_REJECTED',
          entityType: 'PayrollRun',
          entityId: run.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { payrollCode: run.payrollCode },
        },
        tx,
      );
      return serializeRun(updated);
    });
  }

  public async requestChanges(auth: AdminAuthorizationContext, runId: string, note: string, meta: RequestAuditMeta) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "payroll_runs" WHERE "id" = ${runId}::uuid FOR UPDATE`;
      const run = await tx.payrollRun.findFirst({
        where: { id: runId, organizationId: auth.organizationId },
        include: { payrollPeriod: true },
      });
      if (!run) throw ApiError.notFound('Payroll run not found', 'PAYROLL_RUN_NOT_FOUND');
      await this.requirePayrollCapability(auth, 'HR_PAYROLL_REVIEW', 'WRITE', run.branchId);
      if (run.status !== 'UNDER_REVIEW') {
        throw ApiError.conflict(`Cannot request changes on payroll run in status ${run.status}`, 'INVALID_STATE_TRANSITION');
      }

      const updated = await tx.payrollRun.update({
        where: { id: run.id },
        data: { status: 'CHANGES_REQUESTED', changesRequestedNote: note },
        include: { payrollPeriod: true },
      });
      await tx.payrollApproval.create({
        data: { payrollRunId: run.id, action: 'CHANGES_REQUESTED', actorUserId: auth.userId, comments: note },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PAYROLL_CHANGES_REQUESTED',
          entityType: 'PayrollRun',
          entityId: run.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { payrollCode: run.payrollCode },
        },
        tx,
      );
      return serializeRun(updated);
    });
  }

  public async lockRun(auth: AdminAuthorizationContext, runId: string, meta: RequestAuditMeta) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "payroll_runs" WHERE "id" = ${runId}::uuid FOR UPDATE`;
      const run = await tx.payrollRun.findFirst({
        where: { id: runId, organizationId: auth.organizationId },
        include: { payrollPeriod: true, payrollPolicyVersion: true },
      });
      if (!run) throw ApiError.notFound('Payroll run not found', 'PAYROLL_RUN_NOT_FOUND');
      await this.requirePayrollCapability(auth, 'HR_PAYROLL_LOCK', 'WRITE', run.branchId);

      if (run.status !== 'APPROVED') {
        throw ApiError.conflict(
          `Only APPROVED payroll runs can be locked (current status: ${run.status})`,
          'INVALID_STATE_TRANSITION',
        );
      }

      if (run.blockerCount > 0) {
        throw ApiError.conflict(
          `Cannot lock payroll run with ${run.blockerCount} unresolved blocker(s)`,
          'PAYROLL_BLOCKERS_REMAIN',
        );
      }

      // Lock all employee snapshots and commit overtime reservations
      const empRows = await tx.payrollRunEmployee.findMany({
        where: { payrollRunId: run.id },
        select: { id: true, employeeProfileId: true },
      });
      const empRunIds = empRows.map((e) => e.id);

      await tx.payrollRunEmployee.updateMany({
        where: { payrollRunId: run.id },
        data: { payrollStatus: 'LOCKED' },
      });
      await tx.payrollInputSnapshot.updateMany({
        where: { payrollRunEmployeeId: { in: empRunIds } },
        data: { isLocked: true },
      });
      await tx.payrollOvertimeReservation.updateMany({
        where: { payrollRunId: run.id, status: 'DRAFT_RESERVED' },
        data: { status: 'COMMITTED' },
      });
      await tx.payrollAdjustment.updateMany({
        where: {
          organizationId: auth.organizationId,
          payrollPeriodId: run.payrollPeriodId,
          employeeProfileId: { in: empRows.map((e) => e.employeeProfileId) },
          status: 'APPROVED',
        },
        data: { status: 'INCLUDED', includedInRunId: run.id },
      });

      const updated = await tx.payrollRun.update({
        where: { id: run.id },
        data: { status: 'LOCKED', lockedBy: auth.userId, lockedAt: new Date() },
        include: { payrollPeriod: true },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PAYROLL_LOCKED',
          entityType: 'PayrollRun',
          entityId: run.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { payrollCode: run.payrollCode, employeeCount: empRows.length },
        },
        tx,
      );

      return serializeRun(updated);
    });
  }

  public async cancelRun(auth: AdminAuthorizationContext, runId: string, reason: string | null | undefined, meta: RequestAuditMeta) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "payroll_runs" WHERE "id" = ${runId}::uuid FOR UPDATE`;
      const run = await tx.payrollRun.findFirst({
        where: { id: runId, organizationId: auth.organizationId },
        include: { payrollPeriod: true },
      });
      if (!run) throw ApiError.notFound('Payroll run not found', 'PAYROLL_RUN_NOT_FOUND');
      await this.requirePayrollCapability(auth, 'HR_PAYROLL_PROCESSING', 'WRITE', run.branchId);
      if (['LOCKED', 'PARTIALLY_PAID', 'PAID'].includes(run.status)) {
        throw ApiError.conflict(
          'Locked or paid payroll runs cannot be cancelled. Create a correction run instead.',
          'PAYROLL_RUN_IMMUTABLE',
        );
      }

      await tx.payrollOvertimeReservation.updateMany({
        where: { payrollRunId: run.id, status: 'DRAFT_RESERVED' },
        data: { status: 'RELEASED' },
      });

      const updated = await tx.payrollRun.update({
        where: { id: run.id },
        data: { status: 'CANCELLED', cancelledBy: auth.userId, cancelledAt: new Date(), notes: reason ?? run.notes },
        include: { payrollPeriod: true },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PAYROLL_CANCELLED',
          entityType: 'PayrollRun',
          entityId: run.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { payrollCode: run.payrollCode },
        },
        tx,
      );
      return serializeRun(updated);
    });
  }

  public async createCorrectionRun(
    auth: AdminAuthorizationContext,
    originalRunId: string,
    input: { reason: string; employeeProfileIds?: string[] },
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      const original = await tx.payrollRun.findFirst({
        where: { id: originalRunId, organizationId: auth.organizationId },
        include: { payrollPeriod: true },
      });
      if (!original) throw ApiError.notFound('Original payroll run not found', 'PAYROLL_RUN_NOT_FOUND');
      await this.requirePayrollCapability(auth, 'HR_PAYROLL_PROCESSING', 'WRITE', original.branchId);

      const payrollCode = await this.nextPayrollCode(
        tx,
        auth.organizationId,
        original.payrollPeriod.year,
        original.payrollPeriod.month,
      );
      const correction = await tx.payrollRun.create({
        data: {
          organizationId: auth.organizationId,
          payrollPeriodId: original.payrollPeriodId,
          payrollPolicyVersionId: original.payrollPolicyVersionId,
          payrollCode,
          branchId: original.branchId,
          revisionNumber: original.revisionNumber + 1,
          previousRunId: original.id,
          runType: 'CORRECTION',
          status: 'DRAFT',
          currency: original.currency,
          notes: input.reason,
          createdBy: auth.userId,
        },
        include: { payrollPeriod: true },
      });

      await tx.payrollRevision.create({
        data: {
          payrollRunId: correction.id,
          previousRunId: original.id,
          revisionNumber: correction.revisionNumber,
          reason: input.reason,
          deltaGross: dSub(correction.totalGross, original.totalGross),
          deltaDeductions: dSub(correction.totalDeductions, original.totalDeductions),
          deltaNetPay: dSub(correction.totalNetPay, original.totalNetPay),
          createdBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PAYROLL_CORRECTION_CREATED',
          entityType: 'PayrollRun',
          entityId: correction.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { originalRunId, payrollCode },
        },
        tx,
      );

      return serializeRun(correction);
    });
  }

  public async getRevisions(auth: AdminAuthorizationContext, runId: string) {
    await this.getRunById(auth, runId);
    const rows = await prisma.payrollRevision.findMany({
      where: { OR: [{ payrollRunId: runId }, { previousRunId: runId }] },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      ...r,
      deltaGross: formatMoney(r.deltaGross),
      deltaDeductions: formatMoney(r.deltaDeductions),
      deltaNetPay: formatMoney(r.deltaNetPay),
    }));
  }
}

export const payrollRunsService = new PayrollRunsService();
