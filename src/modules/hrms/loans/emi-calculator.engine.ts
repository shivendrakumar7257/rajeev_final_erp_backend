import { Prisma, type LoanInterestMethod } from '@prisma/client';
import { ApiError } from '../../../utils/apiError.js';
import { addMonthsToIsoDate } from '../hrms.constants.js';
import { d, dAdd, dDiv, dMax, dMin, dMul, dSub, formatMoney, roundMoney, TWELVE, ZERO } from '../payroll/payroll-decimal.js';

export interface EmiScheduleRow {
  installmentNumber: number;
  dueDate: string;
  openingPrincipal: Prisma.Decimal;
  principalComponent: Prisma.Decimal;
  interestComponent: Prisma.Decimal;
  installmentAmount: Prisma.Decimal;
  remainingPrincipal: Prisma.Decimal;
  remainingBalance: Prisma.Decimal;
}

export interface EmiCalculationResult {
  principal: Prisma.Decimal;
  interestMethod: LoanInterestMethod;
  annualInterestRate: Prisma.Decimal;
  repaymentMonths: number;
  monthlyEmi: Prisma.Decimal;
  totalInterest: Prisma.Decimal;
  totalRepayable: Prisma.Decimal;
  roundingAdjustment: Prisma.Decimal;
  schedule: EmiScheduleRow[];
}

/**
 * Pure arbitrary-precision Decimal EMI & Amortization Calculator.
 * - ZERO JavaScript floating-point math for authoritative calculations.
 * - Supports ZERO_INTEREST, FLAT_INTEREST, REDUCING_BALANCE.
 * - Absorbs rounding adjustments cleanly in the final installment so
 *   SUM(principalComponent) === principal and remainingBalance === 0.00.
 */
export function calculateLoanEmiSchedule(params: {
  principal: Prisma.Decimal | string | number;
  interestMethod: LoanInterestMethod;
  annualInterestRate: Prisma.Decimal | string | number;
  repaymentMonths: number;
  repaymentStartDateIso: string;
}): EmiCalculationResult {
  const principal = roundMoney(params.principal, 'HALF_UP', 2);
  const annualRate = d(params.annualInterestRate);
  const months = params.repaymentMonths;

  if (principal.lte(ZERO)) {
    throw ApiError.validation([{ field: 'principal', message: 'Loan principal must be greater than zero' }]);
  }
  if (!Number.isInteger(months) || months < 1 || months > 360) {
    throw ApiError.validation([{ field: 'repaymentMonths', message: 'Repayment tenure must be between 1 and 360 months' }]);
  }
  if (annualRate.lt(ZERO)) {
    throw ApiError.validation([{ field: 'annualInterestRate', message: 'Annual interest rate cannot be negative' }]);
  }

  const effectiveMethod: LoanInterestMethod = annualRate.isZero()
    ? 'ZERO_INTEREST'
    : params.interestMethod;

  const schedule: EmiScheduleRow[] = [];
  let totalInterest: Prisma.Decimal;
  let monthlyEmi: Prisma.Decimal;

  if (effectiveMethod === 'ZERO_INTEREST') {
    monthlyEmi = roundMoney(dDiv(principal, months), 'HALF_UP', 2);
    let remainingPrincipal = principal;
    for (let i = 1; i <= months; i += 1) {
      const openingPrincipal = remainingPrincipal;
      const isLast = i === months;
      const principalComponent = isLast ? remainingPrincipal : monthlyEmi;
      const installmentAmount = principalComponent;
      remainingPrincipal = dMax(ZERO, dSub(remainingPrincipal, principalComponent));
      schedule.push({
        installmentNumber: i,
        dueDate: addMonthsToIsoDate(params.repaymentStartDateIso, i - 1),
        openingPrincipal,
        principalComponent,
        interestComponent: ZERO,
        installmentAmount,
        remainingPrincipal,
        remainingBalance: remainingPrincipal,
      });
    }
    const lastRow = schedule[schedule.length - 1]!;
    const roundingAdjustment = dSub(lastRow.principalComponent, monthlyEmi);
    return {
      principal,
      interestMethod: effectiveMethod,
      annualInterestRate: ZERO,
      repaymentMonths: months,
      monthlyEmi,
      totalInterest: ZERO,
      totalRepayable: principal,
      roundingAdjustment,
      schedule,
    };
  }

  if (effectiveMethod === 'FLAT_INTEREST') {
    // Total flat interest = P * (annualRate / 100) * (months / 12)
    totalInterest = roundMoney(
      dDiv(dMul(dMul(principal, annualRate), months), dMul(100, TWELVE)),
      'HALF_UP',
      2,
    );
    const totalRepayable = dAdd(principal, totalInterest);
    const basePrincipal = roundMoney(dDiv(principal, months), 'HALF_UP', 2);
    const baseInterest = roundMoney(dDiv(totalInterest, months), 'HALF_UP', 2);
    monthlyEmi = roundMoney(dDiv(totalRepayable, months), 'HALF_UP', 2);

    let remainingPrincipal = principal;
    let remainingInterest = totalInterest;

    for (let i = 1; i <= months; i += 1) {
      const isLast = i === months;
      const openingPrincipal = remainingPrincipal;
      const principalComponent = isLast ? remainingPrincipal : basePrincipal;
      const interestComponent = isLast ? remainingInterest : baseInterest;
      const installmentAmount = dAdd(principalComponent, interestComponent);

      remainingPrincipal = dMax(ZERO, dSub(remainingPrincipal, principalComponent));
      remainingInterest = dMax(ZERO, dSub(remainingInterest, interestComponent));

      schedule.push({
        installmentNumber: i,
        dueDate: addMonthsToIsoDate(params.repaymentStartDateIso, i - 1),
        openingPrincipal,
        principalComponent,
        interestComponent,
        installmentAmount,
        remainingPrincipal,
        remainingBalance: dAdd(remainingPrincipal, remainingInterest),
      });
    }

    const lastRow = schedule[schedule.length - 1]!;
    const roundingAdjustment = dSub(lastRow.installmentAmount, monthlyEmi);
    return {
      principal,
      interestMethod: effectiveMethod,
      annualInterestRate: annualRate,
      repaymentMonths: months,
      monthlyEmi,
      totalInterest,
      totalRepayable,
      roundingAdjustment,
      schedule,
    };
  }

  // REDUCING_BALANCE using standard amortization formula with high-precision Prisma.Decimal:
  // r = annualRate / (12 * 100)
  // EMI = P * r * (1 + r)^n / ((1 + r)^n - 1)
  const r = annualRate.dividedBy(new Prisma.Decimal(1200));
  const onePlusR = new Prisma.Decimal(1).plus(r);
  // Exact decimal exponentiation (repeated squaring) — no JS Math.pow float loss
  const factor = onePlusR.pow(months);
  const rawEmi = principal.times(r).times(factor).dividedBy(factor.minus(1));
  monthlyEmi = roundMoney(rawEmi, 'HALF_UP', 2);

  let remainingPrincipal = principal;
  let runningInterest = ZERO;

  for (let i = 1; i <= months; i += 1) {
    const isLast = i === months;
    const openingPrincipal = remainingPrincipal;
    const interestComponent = roundMoney(openingPrincipal.times(r), 'HALF_UP', 2);
    const principalComponent = isLast
      ? remainingPrincipal
      : dMin(remainingPrincipal, dMax(ZERO, dSub(monthlyEmi, interestComponent)));
    const installmentAmount = dAdd(principalComponent, interestComponent);

    remainingPrincipal = dMax(ZERO, dSub(remainingPrincipal, principalComponent));
    runningInterest = dAdd(runningInterest, interestComponent);

    schedule.push({
      installmentNumber: i,
      dueDate: addMonthsToIsoDate(params.repaymentStartDateIso, i - 1),
      openingPrincipal,
      principalComponent,
      interestComponent,
      installmentAmount,
      remainingPrincipal,
      remainingBalance: remainingPrincipal,
    });
  }

  // Populate total remainingBalance (including remaining scheduled interest) cleanly backwards
  let remainingInterestAfter = ZERO;
  for (let i = schedule.length - 1; i >= 0; i -= 1) {
    const row = schedule[i]!;
    row.remainingBalance = dAdd(row.remainingPrincipal, remainingInterestAfter);
    remainingInterestAfter = dAdd(remainingInterestAfter, row.interestComponent);
  }

  const totalRepayable = dAdd(principal, runningInterest);
  const lastRow = schedule[schedule.length - 1]!;
  const roundingAdjustment = dSub(lastRow.installmentAmount, monthlyEmi);

  return {
    principal,
    interestMethod: effectiveMethod,
    annualInterestRate: annualRate,
    repaymentMonths: months,
    monthlyEmi,
    totalInterest: runningInterest,
    totalRepayable,
    roundingAdjustment,
    schedule,
  };
}

/**
 * Pure helper for partial recovery limit enforcement.
 * Never produces negative net salary or silently waives unrecovered dues.
 */
export function computeCappedLoanRecovery(params: {
  emiDue: Prisma.Decimal | string | number;
  maxRecoverable: Prisma.Decimal | string | number;
}): { recoveredAmount: Prisma.Decimal; deferredAmount: Prisma.Decimal; status: 'RECOVERED' | 'PARTIALLY_RECOVERED' | 'DEFERRED' } {
  const due = dMax(ZERO, roundMoney(params.emiDue));
  const cap = dMax(ZERO, roundMoney(params.maxRecoverable));
  if (due.isZero()) {
    return { recoveredAmount: ZERO, deferredAmount: ZERO, status: 'RECOVERED' };
  }
  const recoveredAmount = dMin(due, cap);
  const deferredAmount = dSub(due, recoveredAmount);
  if (recoveredAmount.isZero()) {
    return { recoveredAmount, deferredAmount, status: 'DEFERRED' };
  }
  if (deferredAmount.gt(ZERO)) {
    return { recoveredAmount, deferredAmount, status: 'PARTIALLY_RECOVERED' };
  }
  return { recoveredAmount, deferredAmount: ZERO, status: 'RECOVERED' };
}

export function serializeEmiResult(res: EmiCalculationResult) {
  return {
    principal: formatMoney(res.principal),
    interestMethod: res.interestMethod,
    annualInterestRate: res.annualInterestRate.toFixed(4),
    repaymentMonths: res.repaymentMonths,
    monthlyEmi: formatMoney(res.monthlyEmi),
    totalInterest: formatMoney(res.totalInterest),
    totalRepayable: formatMoney(res.totalRepayable),
    roundingAdjustment: formatMoney(res.roundingAdjustment),
    schedule: res.schedule.map((row) => ({
      installmentNumber: row.installmentNumber,
      dueDate: row.dueDate,
      openingPrincipal: formatMoney(row.openingPrincipal),
      principalComponent: formatMoney(row.principalComponent),
      interestComponent: formatMoney(row.interestComponent),
      installmentAmount: formatMoney(row.installmentAmount),
      remainingPrincipal: formatMoney(row.remainingPrincipal),
      remainingBalance: formatMoney(row.remainingBalance),
    })),
  };
}
