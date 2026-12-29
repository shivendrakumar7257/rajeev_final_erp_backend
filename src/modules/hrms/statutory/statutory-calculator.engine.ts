import type { Prisma, StatutoryWageComponentTreatment } from '@prisma/client';
import { ApiError } from '../../../utils/apiError.js';
import { d, dAdd, dDiv, dMax, dMin, dMul, dPctOf, dSub, formatMoney, roundMoney, ZERO } from '../payroll/payroll-decimal.js';

export interface WageComponentEntry {
  componentCode: string;
  amount: Prisma.Decimal | string | number;
}

export interface WageBaseRuleEntry {
  componentCode: string;
  treatment: StatutoryWageComponentTreatment;
  exclusionLimit?: Prisma.Decimal | string | number | null;
  exclusionPercent?: Prisma.Decimal | string | number | null;
}

export interface WageBaseResult {
  wageBase: Prisma.Decimal;
  included: Array<{ componentCode: string; amount: Prisma.Decimal }>;
  excluded: Array<{ componentCode: string; amount: Prisma.Decimal; reason: string }>;
}

/**
 * Scheme-specific statutory wage-base resolver.
 * Never assumes Basic === Gross === Statutory Wage.
 */
export function computeStatutoryWageBase(
  components: WageComponentEntry[],
  rules: WageBaseRuleEntry[],
): WageBaseResult {
  const ruleMap = new Map(rules.map((r) => [r.componentCode.toUpperCase(), r]));
  let total = ZERO;
  const included: WageBaseResult['included'] = [];
  const excluded: WageBaseResult['excluded'] = [];

  for (const c of components) {
    const code = c.componentCode.toUpperCase();
    const amt = dMax(ZERO, d(c.amount));
    const rule = ruleMap.get(code);
    if (!rule) {
      excluded.push({ componentCode: code, amount: amt, reason: 'NOT_IN_SCHEME_WAGE_DEFINITION' });
      continue;
    }
    switch (rule.treatment) {
      case 'INCLUDED':
      case 'CONDITIONAL_INCLUSION':
      case 'TAXABLE_BENEFIT':
        total = dAdd(total, amt);
        included.push({ componentCode: code, amount: amt });
        break;
      case 'LIMITED_EXCLUSION': {
        const limit = rule.exclusionLimit !== null && rule.exclusionLimit !== undefined ? d(rule.exclusionLimit) : ZERO;
        const excludedPart = dMin(amt, limit);
        const includedPart = dMax(ZERO, dSub(amt, excludedPart));
        if (includedPart.gt(ZERO)) {
          total = dAdd(total, includedPart);
          included.push({ componentCode: code, amount: includedPart });
        }
        if (excludedPart.gt(ZERO)) {
          excluded.push({ componentCode: code, amount: excludedPart, reason: 'LIMITED_EXCLUSION_CAP' });
        }
        break;
      }
      case 'EXCLUDED':
      case 'EMPLOYER_ONLY':
      case 'NON_CASH_BENEFIT':
      default:
        excluded.push({ componentCode: code, amount: amt, reason: rule.treatment });
        break;
    }
  }
  return { wageBase: roundMoney(total), included, excluded };
}

/**
 * Configurable EPF / EPS / EDLI / Admin Charge calculator.
 * Employer contributions are returned strictly separate from employee deduction.
 */
export function calculateEpfContributions(params: {
  rawWageBase: Prisma.Decimal | string | number;
  wageCeiling?: Prisma.Decimal | string | number | null;
  employeeRate: Prisma.Decimal | string | number;
  employerRate: Prisma.Decimal | string | number;
  epsAllocationRate?: Prisma.Decimal | string | number | null;
  epsWageCeiling?: Prisma.Decimal | string | number | null;
  edliRate?: Prisma.Decimal | string | number | null;
  adminChargeRate?: Prisma.Decimal | string | number | null;
  voluntaryEmployeeRate?: Prisma.Decimal | string | number | null;
  isExistingMember: boolean;
  isPensionEligible: boolean;
  applyCeiling?: boolean;
}) {
  const raw = dMax(ZERO, d(params.rawWageBase));
  const ceiling = params.wageCeiling !== null && params.wageCeiling !== undefined ? d(params.wageCeiling) : null;
  const applyCap = params.applyCeiling !== false && ceiling !== null && ceiling.gt(ZERO);
  const contributionBase = applyCap && ceiling ? dMin(raw, ceiling) : raw;

  const empRate = dAdd(dMax(ZERO, d(params.employeeRate)), dMax(ZERO, d(params.voluntaryEmployeeRate ?? ZERO)));
  const employeeEpf = roundMoney(dPctOf(contributionBase, empRate));

  const totalEmployerTarget = roundMoney(dPctOf(contributionBase, dMax(ZERO, d(params.employerRate))));
  let employerEps = ZERO;
  if (params.isPensionEligible && params.epsAllocationRate !== null && params.epsAllocationRate !== undefined) {
    const epsCap = params.epsWageCeiling !== null && params.epsWageCeiling !== undefined ? d(params.epsWageCeiling) : ceiling;
    const epsBase = epsCap !== null && epsCap.gt(ZERO) ? dMin(raw, epsCap) : contributionBase;
    employerEps = roundMoney(dPctOf(epsBase, dMax(ZERO, d(params.epsAllocationRate))));
    employerEps = dMin(employerEps, totalEmployerTarget);
  }
  const employerEpf = dMax(ZERO, dSub(totalEmployerTarget, employerEps));

  const edliAmount = params.edliRate
    ? roundMoney(dPctOf(contributionBase, dMax(ZERO, d(params.edliRate))))
    : ZERO;
  const adminChargesAmount = params.adminChargeRate
    ? roundMoney(dPctOf(contributionBase, dMax(ZERO, d(params.adminChargeRate))))
    : ZERO;

  return {
    contributionBase,
    employeeEpf,
    employerEpf,
    employerEps,
    edliAmount,
    adminChargesAmount,
    totalEmployerCost: dAdd(dAdd(employerEpf, employerEps), dAdd(edliAmount, adminChargesAmount)),
    isExistingMemberContinuation: params.isExistingMember,
  };
}

/**
 * Configurable ESI contribution calculator with contribution-period continuation support.
 */
export function calculateEsiContributions(params: {
  wageBase: Prisma.Decimal | string | number;
  wageCeiling?: Prisma.Decimal | string | number | null;
  employeeRate: Prisma.Decimal | string | number;
  employerRate: Prisma.Decimal | string | number;
  isContinuedInContributionPeriod?: boolean;
  isEmployeeExempt?: boolean;
}) {
  const wage = dMax(ZERO, d(params.wageBase));
  const ceiling = params.wageCeiling !== null && params.wageCeiling !== undefined ? d(params.wageCeiling) : null;
  const covered =
    Boolean(params.isContinuedInContributionPeriod) ||
    ceiling === null ||
    wage.lte(ceiling);

  if (!covered) {
    return { covered: false, wageBase: wage, employeeEsi: ZERO, employerEsi: ZERO };
  }

  const employeeEsi = params.isEmployeeExempt ? ZERO : roundMoney(dPctOf(wage, dMax(ZERO, d(params.employeeRate))));
  const employerEsi = roundMoney(dPctOf(wage, dMax(ZERO, d(params.employerRate))));

  return { covered: true, wageBase: wage, employeeEsi, employerEsi };
}

export interface RateSlabInput {
  slabOrder: number;
  minAmount: Prisma.Decimal | string | number;
  maxAmount?: Prisma.Decimal | string | number | null;
  ratePercentage?: Prisma.Decimal | string | number | null;
  employeeFixedAmount?: Prisma.Decimal | string | number | null;
  employerFixedAmount?: Prisma.Decimal | string | number | null;
}

/**
 * State-specific fixed slab calculator (used for Professional Tax & LWF).
 */
export function calculateFixedSlabContribution(
  wageBase: Prisma.Decimal | string | number,
  slabs: RateSlabInput[],
) {
  const wage = dMax(ZERO, d(wageBase));
  const sorted = [...slabs].sort((a, b) => a.slabOrder - b.slabOrder);
  for (const s of sorted) {
    const min = d(s.minAmount);
    const max = s.maxAmount !== null && s.maxAmount !== undefined ? d(s.maxAmount) : null;
    if (wage.gte(min) && (max === null || wage.lte(max))) {
      return {
        matched: true,
        employeeAmount: roundMoney(s.employeeFixedAmount ?? ZERO),
        employerAmount: roundMoney(s.employerFixedAmount ?? ZERO),
      };
    }
  }
  return { matched: false, employeeAmount: ZERO, employerAmount: ZERO };
}

/**
 * Gratuity liability estimator (separate from employee net salary).
 */
export function calculateGratuityLiability(params: {
  lastDrawnWageBase: Prisma.Decimal | string | number;
  serviceYearsCompleted: number;
  minEligibilityYears: number;
  ceiling?: Prisma.Decimal | string | number | null;
  numerator?: number;
  denominator?: number;
}) {
  if (params.serviceYearsCompleted < params.minEligibilityYears) {
    return { eligible: false, estimatedLiability: ZERO };
  }
  const wage = dMax(ZERO, d(params.lastDrawnWageBase));
  const num = params.numerator ?? 15;
  const den = params.denominator ?? 26;
  const raw = dDiv(dMul(dMul(wage, num), params.serviceYearsCompleted), den);
  const capped =
    params.ceiling !== null && params.ceiling !== undefined && d(params.ceiling).gt(ZERO)
      ? dMin(raw, d(params.ceiling))
      : raw;
  return { eligible: true, estimatedLiability: roundMoney(capped) };
}

/**
 * Statutory Bonus estimator (distinct from discretionary company bonus).
 */
export function calculateStatutoryBonus(params: {
  monthlyWage: Prisma.Decimal | string | number;
  wageCeiling?: Prisma.Decimal | string | number | null;
  bonusRatePercent: Prisma.Decimal | string | number;
  monthsWorked: number;
}) {
  const wage = dMax(ZERO, d(params.monthlyWage));
  const effectiveBase =
    params.wageCeiling !== null && params.wageCeiling !== undefined && d(params.wageCeiling).gt(ZERO)
      ? dMin(wage, d(params.wageCeiling))
      : wage;
  const annualEligibleBase = dMul(effectiveBase, Math.max(0, Math.min(12, params.monthsWorked)));
  return {
    effectiveMonthlyBase: roundMoney(effectiveBase),
    annualEligibleBase: roundMoney(annualEligibleBase),
    estimatedBonus: roundMoney(dPctOf(annualEligibleBase, dMax(ZERO, d(params.bonusRatePercent)))),
  };
}

export interface ProgressiveTaxSlab {
  minAmount: Prisma.Decimal | string | number;
  maxAmount?: Prisma.Decimal | string | number | null;
  ratePercentage: Prisma.Decimal | string | number;
}

export interface SurchargeSlab {
  minIncome: Prisma.Decimal | string | number;
  maxIncome?: Prisma.Decimal | string | number | null;
  ratePercentage: Prisma.Decimal | string | number;
}

/**
 * Pure arbitrary-precision Progressive Salary TDS Calculator.
 * - Supports verified rule slabs, standard deduction, approved declarations only,
 *   rebate, surcharge with marginal relief, cess, previous employer income/TDS,
 *   already-deducted TDS, and remaining payroll months.
 * - Never emits negative monthly TDS; flags excess deduction for authorized review.
 */
export function calculateProgressiveAnnualTds(params: {
  taxYear: string;
  taxRegime: string;
  projectedAnnualIncome: Prisma.Decimal | string | number;
  previousEmployerIncome?: Prisma.Decimal | string | number;
  previousEmployerTds?: Prisma.Decimal | string | number;
  standardDeduction?: Prisma.Decimal | string | number;
  approvedExemptions?: Prisma.Decimal | string | number;
  approvedDeclarations?: Prisma.Decimal | string | number;
  slabs: ProgressiveTaxSlab[];
  rebateIncomeLimit?: Prisma.Decimal | string | number | null;
  rebateMaxAmount?: Prisma.Decimal | string | number | null;
  surchargeSlabs?: SurchargeSlab[];
  cessRatePercent?: Prisma.Decimal | string | number;
  tdsAlreadyDeducted?: Prisma.Decimal | string | number;
  remainingPayrollMonths: number;
}) {
  const projected = dMax(ZERO, d(params.projectedAnnualIncome));
  const prevIncome = dMax(ZERO, d(params.previousEmployerIncome ?? ZERO));
  const grossTotalIncome = dAdd(projected, prevIncome);
  const stdDed = dMax(ZERO, d(params.standardDeduction ?? ZERO));
  const exemptions = dMax(ZERO, d(params.approvedExemptions ?? ZERO));
  const approvedDecl = dMax(ZERO, d(params.approvedDeclarations ?? ZERO));
  const taxableIncome = dMax(ZERO, dSub(dSub(dSub(grossTotalIncome, stdDed), exemptions), approvedDecl));

  const sortedSlabs = [...params.slabs].sort((a, b) => d(a.minAmount).comparedTo(d(b.minAmount)));
  let slabTax = ZERO;
  const slabBreakdown: Array<{ from: string; to: string; rate: string; taxableSlice: string; tax: string }> = [];

  for (const s of sortedSlabs) {
    const min = d(s.minAmount);
    const max = s.maxAmount !== null && s.maxAmount !== undefined ? d(s.maxAmount) : null;
    const rate = d(s.ratePercentage);
    if (taxableIncome.lte(min)) continue;
    const upper = max !== null ? dMin(taxableIncome, max) : taxableIncome;
    const slice = dMax(ZERO, dSub(upper, min));
    if (slice.lte(ZERO)) continue;
    const tax = roundMoney(dPctOf(slice, rate));
    slabTax = dAdd(slabTax, tax);
    slabBreakdown.push({
      from: formatMoney(min),
      to: max ? formatMoney(max) : 'ABOVE',
      rate: rate.toFixed(2),
      taxableSlice: formatMoney(slice),
      tax: formatMoney(tax),
    });
  }

  // Rebate
  let rebate = ZERO;
  if (
    params.rebateIncomeLimit !== null &&
    params.rebateIncomeLimit !== undefined &&
    taxableIncome.lte(d(params.rebateIncomeLimit))
  ) {
    const maxRebate = params.rebateMaxAmount ? d(params.rebateMaxAmount) : slabTax;
    rebate = dMin(slabTax, maxRebate);
  }
  const taxAfterRebate = dMax(ZERO, dSub(slabTax, rebate));

  // Surcharge with marginal relief
  let surcharge = ZERO;
  let marginalRelief = ZERO;
  const sSlabs = [...(params.surchargeSlabs ?? [])].sort((a, b) => d(a.minIncome).comparedTo(d(b.minIncome)));
  for (const ss of sSlabs) {
    const minInc = d(ss.minIncome);
    const maxInc = ss.maxIncome !== null && ss.maxIncome !== undefined ? d(ss.maxIncome) : null;
    if (taxableIncome.gt(minInc) && (maxInc === null || taxableIncome.lte(maxInc))) {
      const rawSurcharge = roundMoney(dPctOf(taxAfterRebate, d(ss.ratePercentage)));
      const excessIncome = dSub(taxableIncome, minInc);
      // Marginal relief: surcharge cannot exceed income above the threshold
      if (rawSurcharge.gt(excessIncome)) {
        marginalRelief = dSub(rawSurcharge, excessIncome);
        surcharge = dMax(ZERO, excessIncome);
      } else {
        surcharge = rawSurcharge;
      }
      break;
    }
  }

  const taxBeforeCess = dAdd(taxAfterRebate, surcharge);
  const cessRate = dMax(ZERO, d(params.cessRatePercent ?? ZERO));
  const cess = roundMoney(dPctOf(taxBeforeCess, cessRate));
  const totalEstimatedTax = roundMoney(dAdd(taxBeforeCess, cess));

  const alreadyDeducted = dAdd(dMax(ZERO, d(params.tdsAlreadyDeducted ?? ZERO)), dMax(ZERO, d(params.previousEmployerTds ?? ZERO)));
  const remainingLiabilityRaw = dSub(totalEstimatedTax, alreadyDeducted);
  const excessTdsReviewRequired = remainingLiabilityRaw.lt(ZERO);
  const remainingLiability = dMax(ZERO, remainingLiabilityRaw);
  const monthsLeft = Math.max(1, params.remainingPayrollMonths);
  const currentPayrollTds = roundMoney(dDiv(remainingLiability, monthsLeft));

  if (slabBreakdown.length === 0 && params.slabs.length === 0) {
    throw ApiError.conflict('No tax slabs configured for TDS calculation', 'MISSING_TAX_SLABS');
  }

  return {
    taxYear: params.taxYear,
    taxRegime: params.taxRegime,
    projectedAnnualIncome: formatMoney(projected),
    previousEmployerIncome: formatMoney(prevIncome),
    grossTotalIncome: formatMoney(grossTotalIncome),
    standardDeduction: formatMoney(stdDed),
    approvedExemptions: formatMoney(exemptions),
    approvedDeclarations: formatMoney(approvedDecl),
    taxableIncome: formatMoney(taxableIncome),
    slabBreakdown,
    taxBeforeRebate: formatMoney(slabTax),
    rebate: formatMoney(rebate),
    surcharge: formatMoney(surcharge),
    marginalRelief: formatMoney(marginalRelief),
    cess: formatMoney(cess),
    totalEstimatedTax: formatMoney(totalEstimatedTax),
    alreadyDeductedTax: formatMoney(alreadyDeducted),
    remainingLiability: formatMoney(remainingLiability),
    remainingPayrollMonths: monthsLeft,
    currentPayrollTds: formatMoney(currentPayrollTds),
    excessTdsReviewRequired,
    excessTdsAmount: excessTdsReviewRequired ? formatMoney(remainingLiabilityRaw.abs()) : '0.00',
  };
}
