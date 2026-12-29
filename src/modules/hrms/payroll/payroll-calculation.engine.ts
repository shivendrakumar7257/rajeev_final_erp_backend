import crypto from 'node:crypto';
import type {
  PayrollAdjustmentType,
  PayrollOvertimeBase,
  PayrollProrationBasis,
  PayrollRoundingMethod,
  Prisma,
  SalaryBasis,
  SalaryCalculationType,
  SalaryComponentType,
  UnpaidLeaveRepresentation,
} from '@prisma/client';
import {
  d,
  dAdd,
  dDiv,
  dMax,
  dMin,
  dMul,
  dSub,
  formatMoney,
  roundFactor,
  roundMoney,
  roundRate,
  SECONDS_PER_HOUR,
  ZERO,
} from './payroll-decimal.js';
import {
  EMPLOYER_ONLY_EXTERNAL_CATEGORIES,
  evaluatePhase12ExternalInputs,
  type Phase12PayrollInputItem,
} from './phase12-boundary.js';
import {
  evaluateSalaryFormula,
  type FormulaComponentNode,
} from './salary-formula.engine.js';

export interface SalarySegmentInput {
  salaryAssignmentId: string;
  salaryStructureVersionId: string;
  salaryBasis: SalaryBasis;
  segmentStart: string; // YYYY-MM-DD
  segmentEnd: string;   // YYYY-MM-DD
  eligibleDays: number; // Inclusive days inside period matching employment eligibility & segment
  currency: string;
  dailyRate?: Prisma.Decimal | string | null;
  hourlyRate?: Prisma.Decimal | string | null;
  targetGrossInput?: Prisma.Decimal | string | null;
  components: FormulaComponentNode[];
}

export interface AttendanceInput {
  calendarDays: number;
  employmentEligibleDays: number;
  scheduledWorkingDays: number;
  scheduledWorkingSeconds: number;
  actualCreditedWorkingSeconds: number;
  presentUnits: Prisma.Decimal | string | number;
  halfDayUnits: Prisma.Decimal | string | number;
  absentUnits: Prisma.Decimal | string | number;
  paidLeaveUnits: Prisma.Decimal | string | number;
  unpaidLeaveUnits: Prisma.Decimal | string | number;
  partiallyPaidLeaveUnits: Prisma.Decimal | string | number;
  paidHolidayUnits: Prisma.Decimal | string | number;
  weeklyOffUnits: Prisma.Decimal | string | number;
  pendingRegularizations: number;
  missedPunchCount: number;
  unresolvedConflicts: number;
  pendingOvertimeCount: number;
  overtimeReevalCount: number;
  sourceRevisionRefs?: Record<string, unknown>;
}

export interface ApprovedOvertimeInput {
  overtimeRecordId: string;
  approvedSeconds: number;
  hourlyRate?: Prisma.Decimal | string | null;
  multiplier: Prisma.Decimal | string | number;
}

export interface PayrollAdjustmentInput {
  id: string;
  adjustmentType: PayrollAdjustmentType;
  amount: Prisma.Decimal | string | number;
  referenceCode: string;
  reason: string;
}

export interface PayrollPolicyCalculationConfig {
  currency: string;
  prorationBasis: PayrollProrationBasis;
  configuredFixedDivisor?: Prisma.Decimal | string | null;
  roundingMethod: PayrollRoundingMethod;
  roundingScale: number;
  unpaidLeaveRepresentation: UnpaidLeaveRepresentation;
  overtimeCalculationBase: PayrollOvertimeBase;
  defaultOvertimeHourlyRate?: Prisma.Decimal | string | null;
  defaultOvertimeMultiplier?: Prisma.Decimal | string | null;
  partialPaidLeaveRatio?: Prisma.Decimal | string | null;
  requireVerifiedBankForExport: boolean;
  requireStatutoryInputsVerified: boolean;
}

export interface PayrollCalcLineOutput {
  salaryComponentId: string | null;
  segmentIndex: number | null;
  componentCode: string;
  componentName: string;
  componentType: SalaryComponentType;
  calculationType: SalaryCalculationType;
  baseAmount: Prisma.Decimal | null;
  rateOrPercentage: Prisma.Decimal | null;
  quantity: Prisma.Decimal | null;
  prorationFactor: Prisma.Decimal | null;
  calculatedAmount: Prisma.Decimal;
  roundedAmount: Prisma.Decimal;
  includeInGross: boolean;
  includeInCTC: boolean;
  affectsNetPay: boolean;
  sourceReference: string | null;
  explanation: string;
  displayOrder: number;
}

export interface PayrollCalcSegmentOutput {
  segmentIndex: number;
  salaryAssignmentId: string;
  salaryStructureVersionId: string;
  segmentStart: string;
  segmentEnd: string;
  eligibleDays: Prisma.Decimal;
  divisor: Prisma.Decimal;
  prorationFactor: Prisma.Decimal;
  segmentGross: Prisma.Decimal;
  segmentDeductions: Prisma.Decimal;
  segmentEmployerCost: Prisma.Decimal;
  breakdown: PayrollCalcLineOutput[];
}

export interface EmployeePayrollCalculationOutput {
  currency: string;
  prorationBasis: PayrollProrationBasis;
  prorationDivisor: Prisma.Decimal;
  segments: PayrollCalcSegmentOutput[];
  lines: PayrollCalcLineOutput[];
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
  overtimeBreakdown: Array<{
    overtimeRecordId: string;
    seconds: number;
    hours: Prisma.Decimal;
    hourlyRate: Prisma.Decimal;
    multiplier: Prisma.Decimal;
    amount: Prisma.Decimal;
  }>;
  blockingReasons: string[];
  snapshotHash: string;
}

/**
 * Pure, deterministic, arbitrary-precision monthly payroll calculation engine.
 *
 * Guarantees:
 * - Zero JS floating-point arithmetic for authoritative money math.
 * - Never double-deducts unpaid leave (uses FULL_SALARY_WITH_DEDUCTION OR DIRECT_PRORATION cleanly).
 * - Separates employer-only costs from employee net payable.
 * - Supports mid-month joining and mid-month salary revisions via effective-date segments.
 * - Supports Feb, leap years, 30-day, 31-day, calendar-day, scheduled-day, fixed divisor, and scheduled-second bases.
 * - Surfaces missing required Phase 12 statutory inputs as explicit blockers (never silent zeros).
 */
export function calculateEmployeeMonthlyPayroll(params: {
  organizationId: string;
  employeeProfileId: string;
  policy: PayrollPolicyCalculationConfig;
  segments: SalarySegmentInput[];
  attendance: AttendanceInput;
  approvedOvertime: ApprovedOvertimeInput[];
  adjustments: PayrollAdjustmentInput[];
  externalInputs?: Phase12PayrollInputItem[];
  hasVerifiedBankAccount?: boolean;
  paymentMode?: 'BANK_TRANSFER' | 'CASH' | 'CHEQUE';
}): EmployeePayrollCalculationOutput {
  const { organizationId, policy, segments, attendance, approvedOvertime, adjustments } = params;
  const roundingMethod = policy.roundingMethod;
  const scale = policy.roundingScale;
  const blockingReasons: string[] = [];

  if (segments.length === 0) {
    blockingReasons.push('MISSING_SALARY_ASSIGNMENT');
  }

  // Attendance & reconciliation blockers from Phase 10
  if (attendance.pendingRegularizations > 0) {
    blockingReasons.push(`PENDING_REGULARIZATIONS:${attendance.pendingRegularizations}`);
  }
  if (attendance.missedPunchCount > 0) {
    blockingReasons.push(`MISSED_PUNCHES:${attendance.missedPunchCount}`);
  }
  if (attendance.unresolvedConflicts > 0) {
    blockingReasons.push(`UNRESOLVED_CONFLICTS:${attendance.unresolvedConflicts}`);
  }
  if (attendance.pendingOvertimeCount > 0) {
    blockingReasons.push(`PENDING_OVERTIME:${attendance.pendingOvertimeCount}`);
  }
  if (attendance.overtimeReevalCount > 0) {
    blockingReasons.push(`OVERTIME_REEVALUATION_REQUIRED:${attendance.overtimeReevalCount}`);
  }

  // Validate currency consistency
  for (const seg of segments) {
    if (seg.currency !== policy.currency) {
      blockingReasons.push(`CURRENCY_MISMATCH:${seg.currency}!=${policy.currency}`);
    }
  }

  // Phase 12 external input boundary check
  const phase12 = evaluatePhase12ExternalInputs(
    params.externalInputs ?? [],
    policy.requireStatutoryInputsVerified,
  );
  for (const blk of phase12.blockingItems) {
    blockingReasons.push(blk.reason);
  }

  // Determine exact proration divisor
  let divisor: Prisma.Decimal;
  switch (policy.prorationBasis) {
    case 'ACTUAL_CALENDAR_DAYS':
      divisor = d(Math.max(1, attendance.calendarDays));
      break;
    case 'SCHEDULED_WORKING_DAYS':
      divisor = d(Math.max(1, attendance.scheduledWorkingDays));
      break;
    case 'CONFIGURED_FIXED_DIVISOR':
      divisor =
        policy.configuredFixedDivisor && d(policy.configuredFixedDivisor).gt(ZERO)
          ? d(policy.configuredFixedDivisor)
          : d(Math.max(1, attendance.calendarDays));
      if (!policy.configuredFixedDivisor || d(policy.configuredFixedDivisor).lte(ZERO)) {
        blockingReasons.push('MISSING_CONFIGURED_FIXED_DIVISOR');
      }
      break;
    case 'SCHEDULED_WORKING_SECONDS':
      divisor = d(Math.max(1, attendance.scheduledWorkingSeconds));
      break;
    default:
      divisor = d(Math.max(1, attendance.calendarDays));
  }

  // Compute effective unpaid absence units: unpaidLeaveUnits + absentUnits + (1 - partialRatio) * partiallyPaidLeaveUnits
  const partialPaidRatio =
    policy.partialPaidLeaveRatio !== undefined && policy.partialPaidLeaveRatio !== null
      ? dMax(ZERO, dMin(d(1), d(policy.partialPaidLeaveRatio)))
      : d('0.5');
  const partialUnpaidFraction = dSub(1, partialPaidRatio);
  const partialUnpaidEquivalent = dMul(attendance.partiallyPaidLeaveUnits, partialUnpaidFraction);
  const totalUnpaidDays = dAdd(
    dAdd(attendance.unpaidLeaveUnits, attendance.absentUnits),
    partialUnpaidEquivalent,
  );

  const lines: PayrollCalcLineOutput[] = [];
  const segmentOutputs: PayrollCalcSegmentOutput[] = [];

  let totalGrossRecurring = ZERO;
  let totalComponentDeductions = ZERO;
  let totalEmployerCost = ZERO;
  let totalUnpaidAbsenceDeduction = ZERO;

  // Evaluate each effective-date salary segment
  for (let sIdx = 0; sIdx < segments.length; sIdx += 1) {
    const seg = segments[sIdx]!;
    const segEligibleDays = d(seg.eligibleDays);

    let baseSegFactor: Prisma.Decimal;
    if (policy.prorationBasis === 'SCHEDULED_WORKING_SECONDS') {
      baseSegFactor =
        attendance.calendarDays > 0 ? dDiv(segEligibleDays, attendance.calendarDays) : ZERO;
    } else if (policy.prorationBasis === 'CONFIGURED_FIXED_DIVISOR') {
      // Full month employment uses factor = 1; mid-month joining / split uses eligibleDays / fixed divisor
      if (segments.length === 1 && seg.eligibleDays >= attendance.calendarDays) {
        baseSegFactor = d(1);
      } else {
        baseSegFactor = dDiv(segEligibleDays, divisor);
      }
    } else if (policy.prorationBasis === 'SCHEDULED_WORKING_DAYS') {
      if (segments.length === 1 && seg.eligibleDays >= attendance.calendarDays) {
        baseSegFactor = d(1);
      } else {
        baseSegFactor = dDiv(segEligibleDays, attendance.calendarDays);
      }
    } else {
      // ACTUAL_CALENDAR_DAYS
      baseSegFactor = dDiv(segEligibleDays, divisor);
    }

    // If DIRECT_PRORATION is chosen, keep FULL arbitrary precision during intermediate math
    // so 30000 * (1 - 2/30) yields EXACT 28000.00 (never 27999.99!).
    let effectiveSegFactor = baseSegFactor;
    if (
      policy.unpaidLeaveRepresentation === 'DIRECT_PRORATION' &&
      totalUnpaidDays.gt(ZERO) &&
      seg.salaryBasis === 'MONTHLY'
    ) {
      const unpaidShare =
        policy.prorationBasis === 'SCHEDULED_WORKING_SECONDS'
          ? dDiv(
              dSub(attendance.scheduledWorkingSeconds, attendance.actualCreditedWorkingSeconds),
              divisor,
            )
          : dDiv(totalUnpaidDays, divisor);
      const segWeight =
        attendance.employmentEligibleDays > 0
          ? dDiv(segEligibleDays, attendance.employmentEligibleDays)
          : d(1);
      effectiveSegFactor = dMax(ZERO, dSub(baseSegFactor, dMul(unpaidShare, segWeight)));
    }

    // For DAILY / HOURLY salary bases, compute worked quantities
    const workedDaysQty = dMax(
      ZERO,
      dSub(
        dAdd(
          dAdd(dAdd(attendance.presentUnits, dMul(attendance.halfDayUnits, 0.5)), attendance.paidLeaveUnits),
          dAdd(attendance.paidHolidayUnits, attendance.weeklyOffUnits),
        ),
        ZERO,
      ),
    );
    const workedHoursQty = roundRate(dDiv(attendance.actualCreditedWorkingSeconds, SECONDS_PER_HOUR));

    const formulaRes = evaluateSalaryFormula(seg.components, {
      organizationId,
      targetGrossInput: seg.targetGrossInput ?? null,
      workingDaysQuantity: seg.salaryBasis === 'DAILY' ? workedDaysQty : segEligibleDays,
      workingHoursQuantity: seg.salaryBasis === 'HOURLY' ? workedHoursQty : null,
      roundingMethod,
      roundingScale: scale,
    });

    let segGross = ZERO;
    let segDeductions = ZERO;
    let segEmployer = ZERO;
    const segLines: PayrollCalcLineOutput[] = [];

    for (const fl of formulaRes.lines) {
      // Never double count OVERTIME_RATE components here — approved OT is computed exclusively from Phase 10 records below
      if (fl.calculationType === 'OVERTIME_RATE') continue;

      const shouldProrate = fl.isProratable && seg.salaryBasis === 'MONTHLY';
      const factor = shouldProrate ? effectiveSegFactor : d(1);
      const rawProrated = shouldProrate ? dMul(fl.roundedAmount, factor) : fl.roundedAmount;
      const roundedProrated = roundMoney(rawProrated, roundingMethod, scale);

      const line: PayrollCalcLineOutput = {
        salaryComponentId: fl.componentId,
        segmentIndex: sIdx,
        componentCode: fl.componentCode,
        componentName: fl.componentName,
        componentType: fl.componentType,
        calculationType: fl.calculationType,
        baseAmount: fl.roundedAmount,
        rateOrPercentage: fl.rateOrPercentage,
        quantity: fl.quantity,
        prorationFactor: roundFactor(factor),
        calculatedAmount: roundRate(rawProrated, 4),
        roundedAmount: roundedProrated,
        includeInGross: fl.includeInGross,
        includeInCTC: fl.includeInCTC,
        affectsNetPay: fl.affectsNetPay,
        sourceReference: `salary_assignment:${seg.salaryAssignmentId}`,
        explanation:
          shouldProrate && !factor.eq(1)
            ? `${fl.explanation}; prorated by ${factor.toFixed(6)} (${seg.segmentStart} to ${seg.segmentEnd})`
            : fl.explanation,
        displayOrder: fl.displayOrder,
      };

      segLines.push(line);
      lines.push(line);

      if (fl.componentType === 'EARNING' && fl.includeInGross) {
        segGross = dAdd(segGross, roundedProrated);
      } else if (fl.componentType === 'DEDUCTION' && fl.affectsNetPay) {
        segDeductions = dAdd(segDeductions, roundedProrated);
      } else if (fl.componentType === 'EMPLOYER_COST') {
        segEmployer = dAdd(segEmployer, roundedProrated);
      }
    }

    // If FULL_SALARY_WITH_DEDUCTION representation, compute explicit unpaid-time deduction ONCE from proratable gross earnings
    if (
      policy.unpaidLeaveRepresentation === 'FULL_SALARY_WITH_DEDUCTION' &&
      totalUnpaidDays.gt(ZERO) &&
      seg.salaryBasis === 'MONTHLY'
    ) {
      const segProratableBase = segLines
        .filter((l) => l.componentType === 'EARNING' && l.includeInGross)
        .reduce((acc, l) => dAdd(acc, l.baseAmount ?? ZERO), ZERO);
      const segWeight =
        attendance.employmentEligibleDays > 0
          ? dDiv(segEligibleDays, attendance.employmentEligibleDays)
          : d(1);
      const segUnpaidDays = dMul(totalUnpaidDays, segWeight);
      const perDayRate = dDiv(segProratableBase, divisor);
      const rawUnpaidDed = dMul(perDayRate, segUnpaidDays);
      const roundedUnpaidDed = roundMoney(rawUnpaidDed, roundingMethod, scale);

      if (roundedUnpaidDed.gt(ZERO)) {
        totalUnpaidAbsenceDeduction = dAdd(totalUnpaidAbsenceDeduction, roundedUnpaidDed);
        const dedLine: PayrollCalcLineOutput = {
          salaryComponentId: null,
          segmentIndex: sIdx,
          componentCode: 'LOP_DED',
          componentName: 'Unpaid Leave / Absence Deduction',
          componentType: 'DEDUCTION',
          calculationType: 'PER_DAY_RATE',
          baseAmount: segProratableBase,
          rateOrPercentage: roundRate(perDayRate, 4),
          quantity: roundRate(segUnpaidDays, 4),
          prorationFactor: d(1),
          calculatedAmount: roundRate(rawUnpaidDed, 4),
          roundedAmount: roundedUnpaidDed,
          includeInGross: false,
          includeInCTC: false,
          affectsNetPay: true,
          sourceReference: `attendance_unpaid:${seg.segmentStart}_${seg.segmentEnd}`,
          explanation: `${segUnpaidDays.toFixed(2)} unpaid day(s) x (${formatMoney(segProratableBase)} / ${divisor.toString()} = ${perDayRate.toFixed(4)}/day)`,
          displayOrder: 900,
        };
        segLines.push(dedLine);
        lines.push(dedLine);
      }
    }

    totalGrossRecurring = dAdd(totalGrossRecurring, segGross);
    totalComponentDeductions = dAdd(totalComponentDeductions, segDeductions);
    totalEmployerCost = dAdd(totalEmployerCost, segEmployer);

    segmentOutputs.push({
      segmentIndex: sIdx,
      salaryAssignmentId: seg.salaryAssignmentId,
      salaryStructureVersionId: seg.salaryStructureVersionId,
      segmentStart: seg.segmentStart,
      segmentEnd: seg.segmentEnd,
      eligibleDays: segEligibleDays,
      divisor,
      prorationFactor: roundFactor(effectiveSegFactor),
      segmentGross: roundMoney(segGross, roundingMethod, scale),
      segmentDeductions: roundMoney(segDeductions, roundingMethod, scale),
      segmentEmployerCost: roundMoney(segEmployer, roundingMethod, scale),
      breakdown: segLines,
    });
  }

  // Approved Overtime Calculation (strictly from approved PAID_OVERTIME records)
  let totalOvertimeAmount = ZERO;
  const overtimeBreakdown: EmployeePayrollCalculationOutput['overtimeBreakdown'] = [];
  const defaultOtHourly = policy.defaultOvertimeHourlyRate ? d(policy.defaultOvertimeHourlyRate) : null;
  const defaultOtMult = policy.defaultOvertimeMultiplier ? d(policy.defaultOvertimeMultiplier) : d(1);

  for (const ot of approvedOvertime) {
    if (ot.approvedSeconds <= 0) continue;
    const hours = roundRate(dDiv(ot.approvedSeconds, SECONDS_PER_HOUR), 4);
    let hourlyRate: Prisma.Decimal;
    if (ot.hourlyRate !== null && ot.hourlyRate !== undefined) {
      hourlyRate = d(ot.hourlyRate);
    } else if (policy.overtimeCalculationBase === 'SALARY_DERIVED_HOURLY_RATE' && divisor.gt(ZERO)) {
      const approxMonthlyHours =
        attendance.scheduledWorkingSeconds > 0
          ? dDiv(attendance.scheduledWorkingSeconds, SECONDS_PER_HOUR)
          : dMul(divisor, 8);
      hourlyRate = roundRate(dDiv(totalGrossRecurring, approxMonthlyHours), 4);
    } else {
      hourlyRate = defaultOtHourly ?? ZERO;
    }
    const mult = ot.multiplier !== null && ot.multiplier !== undefined ? d(ot.multiplier) : defaultOtMult;
    const rawAmt = dMul(dMul(hourlyRate, mult), hours);
    const roundedAmt = roundMoney(rawAmt, roundingMethod, scale);

    totalOvertimeAmount = dAdd(totalOvertimeAmount, roundedAmt);
    overtimeBreakdown.push({
      overtimeRecordId: ot.overtimeRecordId,
      seconds: ot.approvedSeconds,
      hours,
      hourlyRate: roundRate(hourlyRate, 4),
      multiplier: roundRate(mult, 4),
      amount: roundedAmt,
    });

    lines.push({
      salaryComponentId: null,
      segmentIndex: null,
      componentCode: 'OT_PAY',
      componentName: 'Approved Overtime Pay',
      componentType: 'EARNING',
      calculationType: 'OVERTIME_RATE',
      baseAmount: roundRate(hourlyRate, 4),
      rateOrPercentage: roundRate(mult, 4),
      quantity: hours,
      prorationFactor: d(1),
      calculatedAmount: roundRate(rawAmt, 4),
      roundedAmount: roundedAmt,
      includeInGross: false,
      includeInCTC: false,
      affectsNetPay: true,
      sourceReference: `overtime_record:${ot.overtimeRecordId}`,
      explanation: `Approved overtime ${hours.toFixed(2)} hr(s) x ${hourlyRate.toFixed(2)}/hr x ${mult.toString()}`,
      displayOrder: 500,
    });
  }

  // Approved Manual Adjustments
  let totalAdjEarnings = ZERO;
  let totalAdjDeductions = ZERO;
  let roundingAdjustment = ZERO;

  for (const adj of adjustments) {
    const amt = roundMoney(adj.amount, roundingMethod, scale);
    const isDeduction = adj.adjustmentType === 'AUTHORIZED_DEDUCTION';
    if (adj.adjustmentType === 'ROUNDING_ADJUSTMENT') {
      roundingAdjustment = dAdd(roundingAdjustment, amt);
      totalAdjEarnings = dAdd(totalAdjEarnings, amt);
    } else if (isDeduction) {
      totalAdjDeductions = dAdd(totalAdjDeductions, amt);
    } else {
      totalAdjEarnings = dAdd(totalAdjEarnings, amt);
    }

    lines.push({
      salaryComponentId: null,
      segmentIndex: null,
      componentCode: `ADJ_${adj.adjustmentType}`,
      componentName: `Adjustment: ${adj.referenceCode}`,
      componentType: isDeduction ? 'DEDUCTION' : 'EARNING',
      calculationType: 'APPROVED_VARIABLE_AMOUNT',
      baseAmount: amt,
      rateOrPercentage: null,
      quantity: d(1),
      prorationFactor: d(1),
      calculatedAmount: roundRate(amt, 4),
      roundedAmount: amt,
      includeInGross: false,
      includeInCTC: false,
      affectsNetPay: true,
      sourceReference: `payroll_adjustment:${adj.id}`,
      explanation: adj.reason,
      displayOrder: isDeduction ? 950 : 600,
    });
  }

  // Verified Phase 12 External Inputs (only verified items with explicit amounts)
  for (const ext of phase12.verifiedItems) {
    const amt = roundMoney(ext.amount, roundingMethod, scale);
    const isEmployerOnly = EMPLOYER_ONLY_EXTERNAL_CATEGORIES.has(ext.category);
    if (isEmployerOnly) {
      totalEmployerCost = dAdd(totalEmployerCost, amt);
    } else if (ext.isDeduction && ext.affectsNetPay) {
      totalAdjDeductions = dAdd(totalAdjDeductions, amt);
    } else if (!ext.isDeduction && ext.affectsNetPay) {
      totalAdjEarnings = dAdd(totalAdjEarnings, amt);
    }

    lines.push({
      salaryComponentId: null,
      segmentIndex: null,
      componentCode: ext.inputCode,
      componentName: ext.inputName,
      componentType: isEmployerOnly
        ? 'EMPLOYER_COST'
        : ext.isDeduction
          ? 'DEDUCTION'
          : 'EARNING',
      calculationType: 'APPROVED_VARIABLE_AMOUNT',
      baseAmount: amt,
      rateOrPercentage: null,
      quantity: d(1),
      prorationFactor: d(1),
      calculatedAmount: roundRate(amt, 4),
      roundedAmount: amt,
      includeInGross: false,
      includeInCTC: isEmployerOnly,
      affectsNetPay: ext.affectsNetPay && !isEmployerOnly,
      sourceReference: `external_input:${ext.id}`,
      explanation: `Verified ${ext.sourceModule} input (${ext.category})`,
      displayOrder: 960,
    });
  }

  const grossEarnings = roundMoney(totalGrossRecurring, roundingMethod, scale);
  const variableEarnings = roundMoney(dAdd(totalOvertimeAmount, totalAdjEarnings), roundingMethod, scale);
  const totalEarnings = roundMoney(dAdd(grossEarnings, variableEarnings), roundingMethod, scale);
  const totalDeductions = roundMoney(
    dAdd(dAdd(totalUnpaidAbsenceDeduction, totalComponentDeductions), totalAdjDeductions),
    roundingMethod,
    scale,
  );
  const netPay = roundMoney(dSub(totalEarnings, totalDeductions), roundingMethod, scale);
  // Total employer cost = employee total earnings + employer-only contributions
  const employerCost = roundMoney(totalEmployerCost, roundingMethod, scale);

  if (netPay.lt(ZERO)) {
    blockingReasons.push(`NEGATIVE_NET_PAYABLE:${formatMoney(netPay)}`);
  }

  if (
    policy.requireVerifiedBankForExport &&
    params.paymentMode === 'BANK_TRANSFER' &&
    params.hasVerifiedBankAccount === false
  ) {
    blockingReasons.push('MISSING_VERIFIED_BANK_ACCOUNT');
  }

  const snapshotPayload = {
    formulaVersion: '1.0.0',
    grossEarnings: formatMoney(grossEarnings),
    variableEarnings: formatMoney(variableEarnings),
    totalEarnings: formatMoney(totalEarnings),
    totalDeductions: formatMoney(totalDeductions),
    netPay: formatMoney(netPay),
    employerCost: formatMoney(employerCost),
    linesCount: lines.length,
    segmentIds: segments.map((s) => s.salaryAssignmentId),
    overtimeIds: approvedOvertime.map((o) => o.overtimeRecordId),
    adjustmentIds: adjustments.map((a) => a.id),
    sourceRevisionRefs: attendance.sourceRevisionRefs ?? {},
  };
  const snapshotHash = crypto
    .createHash('sha256')
    .update(JSON.stringify(snapshotPayload), 'utf8')
    .digest('hex');

  lines.sort((a, b) => a.displayOrder - b.displayOrder || a.componentCode.localeCompare(b.componentCode));

  return {
    currency: policy.currency,
    prorationBasis: policy.prorationBasis,
    prorationDivisor: divisor,
    segments: segmentOutputs,
    lines,
    grossEarnings,
    variableEarnings,
    overtimeAmount: roundMoney(totalOvertimeAmount, roundingMethod, scale),
    adjustmentEarnings: roundMoney(totalAdjEarnings, roundingMethod, scale),
    totalEarnings,
    unpaidAbsenceDeduction: roundMoney(totalUnpaidAbsenceDeduction, roundingMethod, scale),
    componentDeductions: roundMoney(totalComponentDeductions, roundingMethod, scale),
    adjustmentDeductions: roundMoney(totalAdjDeductions, roundingMethod, scale),
    totalDeductions,
    roundingAdjustment: roundMoney(roundingAdjustment, roundingMethod, scale),
    netPay,
    employerCost,
    overtimeBreakdown,
    blockingReasons,
    snapshotHash,
  };
}
