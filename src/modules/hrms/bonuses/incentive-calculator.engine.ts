import type { BonusCalculationMethod, Prisma } from '@prisma/client';
import { ApiError } from '../../../utils/apiError.js';
import { d, dMax, dMin, dMul, dPctOf, formatMoney, roundMoney, ZERO } from '../payroll/payroll-decimal.js';

export interface IncentiveSlabInput {
  minValue: Prisma.Decimal | string | number;
  maxValue?: Prisma.Decimal | string | number | null;
  awardAmount?: Prisma.Decimal | string | number | null;
  awardPercentage?: Prisma.Decimal | string | number | null;
  slabOrder: number;
}

export interface BonusCalcResult {
  method: BonusCalculationMethod;
  rawCalculatedAmount: Prisma.Decimal;
  cappedAmount: Prisma.Decimal;
  finalAmount: Prisma.Decimal;
  roundingDelta: Prisma.Decimal;
  appliedSlab: IncentiveSlabInput | null;
  explanation: string;
}

/**
 * Validates declarative incentive slabs:
 * - Prevents negative thresholds or minValue > maxValue
 * - Prevents overlapping or contradictory slab ranges
 * - Prevents duplicate slabOrder
 */
export function validateIncentiveSlabs(slabs: IncentiveSlabInput[]): IncentiveSlabInput[] {
  if (slabs.length === 0) return [];
  const sorted = [...slabs].sort((a, b) => d(a.minValue).comparedTo(d(b.minValue)));
  const orders = new Set<number>();

  for (let i = 0; i < sorted.length; i += 1) {
    const cur = sorted[i]!;
    if (orders.has(cur.slabOrder)) {
      throw ApiError.validation([{ field: 'slabs', message: `Duplicate slabOrder: ${cur.slabOrder}` }]);
    }
    orders.add(cur.slabOrder);

    const minV = d(cur.minValue);
    if (minV.lt(ZERO)) {
      throw ApiError.validation([{ field: 'slabs.minValue', message: 'Slab minValue cannot be negative' }]);
    }
    if (cur.maxValue !== null && cur.maxValue !== undefined) {
      const maxV = d(cur.maxValue);
      if (maxV.lt(minV)) {
        throw ApiError.validation([
          { field: 'slabs.maxValue', message: `Slab maxValue (${maxV.toString()}) cannot be less than minValue (${minV.toString()})` },
        ]);
      }
    }

    if (i > 0) {
      const prev = sorted[i - 1]!;
      if (prev.maxValue === null || prev.maxValue === undefined) {
        throw ApiError.validation([
          { field: 'slabs', message: 'An open-ended slab (null maxValue) can only be the final slab' },
        ]);
      }
      if (minV.lte(d(prev.maxValue))) {
        throw ApiError.validation([
          {
            field: 'slabs',
            message: `Overlapping slab range: [${minV.toString()}, ...] overlaps previous slab ending at ${d(prev.maxValue).toString()}`,
          },
        ]);
      }
    }
  }
  return sorted;
}

/**
 * Pure arbitrary-precision Decimal bonus & incentive calculation engine.
 * Never executes arbitrary JavaScript expressions or floats.
 */
export function calculateBonusOrIncentive(params: {
  method: BonusCalculationMethod;
  fixedAmount?: Prisma.Decimal | string | number | null;
  percentageRate?: Prisma.Decimal | string | number | null;
  baseAmount?: Prisma.Decimal | string | number | null;
  perUnitAmount?: Prisma.Decimal | string | number | null;
  unitCount?: Prisma.Decimal | string | number | null;
  metricValue?: Prisma.Decimal | string | number | null;
  manualAmount?: Prisma.Decimal | string | number | null;
  slabs?: IncentiveSlabInput[];
  maxAwardAmount?: Prisma.Decimal | string | number | null;
}): BonusCalcResult {
  let raw = ZERO;
  let appliedSlab: IncentiveSlabInput | null = null;
  let explanation = '';

  switch (params.method) {
    case 'FIXED': {
      raw = dMax(ZERO, d(params.fixedAmount ?? ZERO));
      explanation = `Fixed award amount: ${formatMoney(raw)}`;
      break;
    }
    case 'PERCENTAGE_OF_COMPONENT':
    case 'PERCENTAGE_OF_ELIGIBLE_EARNINGS': {
      const base = dMax(ZERO, d(params.baseAmount ?? ZERO));
      const rate = dMax(ZERO, d(params.percentageRate ?? ZERO));
      raw = dPctOf(base, rate);
      explanation = `${rate.toString()}% of eligible base ${formatMoney(base)} = ${formatMoney(raw)}`;
      break;
    }
    case 'PER_ELIGIBLE_SHIFT':
    case 'PER_ELIGIBLE_DAY': {
      const rate = dMax(ZERO, d(params.perUnitAmount ?? ZERO));
      const qty = dMax(ZERO, d(params.unitCount ?? ZERO));
      raw = dMul(rate, qty);
      explanation = `${qty.toString()} eligible unit(s) x ${formatMoney(rate)} = ${formatMoney(raw)}`;
      break;
    }
    case 'TARGET_SLAB': {
      const validated = validateIncentiveSlabs(params.slabs ?? []);
      const metric = d(params.metricValue ?? ZERO);
      const base = dMax(ZERO, d(params.baseAmount ?? ZERO));
      for (const slab of validated) {
        const minV = d(slab.minValue);
        const maxV = slab.maxValue !== null && slab.maxValue !== undefined ? d(slab.maxValue) : null;
        if (metric.gte(minV) && (maxV === null || metric.lte(maxV))) {
          appliedSlab = slab;
          if (slab.awardAmount !== null && slab.awardAmount !== undefined) {
            raw = dMax(ZERO, d(slab.awardAmount));
          } else if (slab.awardPercentage !== null && slab.awardPercentage !== undefined) {
            raw = dPctOf(base, dMax(ZERO, d(slab.awardPercentage)));
          }
          explanation = `Metric ${metric.toString()} matched slab [${minV.toString()}, ${maxV ? maxV.toString() : '∞'}] => ${formatMoney(raw)}`;
          break;
        }
      }
      if (!appliedSlab) {
        explanation = `Metric ${metric.toString()} did not match any slab => 0.00`;
      }
      break;
    }
    case 'MANUAL_APPROVED_AMOUNT': {
      raw = dMax(ZERO, d(params.manualAmount ?? ZERO));
      explanation = `Manual authorized award: ${formatMoney(raw)}`;
      break;
    }
    default: {
      throw ApiError.validation([{ field: 'calculationMethod', message: `Unsupported calculation method` }]);
    }
  }

  const maxCap =
    params.maxAwardAmount !== null && params.maxAwardAmount !== undefined
      ? dMax(ZERO, d(params.maxAwardAmount))
      : null;
  const cappedAmount = maxCap !== null ? dMin(raw, maxCap) : raw;
  const finalAmount = roundMoney(cappedAmount, 'HALF_UP', 2);
  const roundingDelta = finalAmount.minus(cappedAmount);

  return {
    method: params.method,
    rawCalculatedAmount: raw,
    cappedAmount,
    finalAmount,
    roundingDelta,
    appliedSlab,
    explanation: maxCap !== null && raw.gt(maxCap)
      ? `${explanation} (capped at ${formatMoney(maxCap)})`
      : explanation,
  };
}
