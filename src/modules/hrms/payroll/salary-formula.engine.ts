import {
  Prisma,
  type PayrollRoundingMethod,
  type SalaryCalculationType,
  type SalaryComponentType,
} from '@prisma/client';
import { ApiError } from '../../../utils/apiError.js';
import {
  d,
  dAdd,
  dMax,
  dMin,
  dMul,
  dPctOf,
  formatMoney,
  formatMoneyOrNull,
  roundMoney,
  roundRate,
  TWELVE,
  ZERO,
} from './payroll-decimal.js';

export interface FormulaComponentNode {
  componentId: string;
  organizationId: string;
  componentCode: string;
  componentName: string;
  componentType: SalaryComponentType;
  calculationType: SalaryCalculationType;
  isRecurring: boolean;
  isProratable: boolean;
  includeInGross: boolean;
  includeInCTC: boolean;
  affectsNetPay: boolean;
  displayOrder: number;
  fixedAmount?: Prisma.Decimal | string | number | null;
  percentageValue?: Prisma.Decimal | string | number | null;
  baseComponentId?: string | null;
  baseComponentIds?: string[] | null;
  perDayRate?: Prisma.Decimal | string | number | null;
  perHourRate?: Prisma.Decimal | string | number | null;
  overtimeMultiplier?: Prisma.Decimal | string | number | null;
  minAmount?: Prisma.Decimal | string | number | null;
  maxAmount?: Prisma.Decimal | string | number | null;
}

export interface FormulaContext {
  organizationId: string;
  targetGrossInput?: Prisma.Decimal | string | number | null;
  workingDaysQuantity?: Prisma.Decimal | string | number | null;
  workingHoursQuantity?: Prisma.Decimal | string | number | null;
  overtimeHoursQuantity?: Prisma.Decimal | string | number | null;
  overtimeHourlyRate?: Prisma.Decimal | string | number | null;
  variableAmountsByComponentId?: Record<string, Prisma.Decimal | string | number>;
  roundingMethod?: PayrollRoundingMethod;
  roundingScale?: number;
}

export interface ComputedComponentLine {
  componentId: string;
  componentCode: string;
  componentName: string;
  componentType: SalaryComponentType;
  calculationType: SalaryCalculationType;
  isRecurring: boolean;
  isProratable: boolean;
  includeInGross: boolean;
  includeInCTC: boolean;
  affectsNetPay: boolean;
  displayOrder: number;
  baseAmount: Prisma.Decimal | null;
  rateOrPercentage: Prisma.Decimal | null;
  quantity: Prisma.Decimal | null;
  calculatedAmount: Prisma.Decimal;
  roundedAmount: Prisma.Decimal;
  explanation: string;
}

export interface SalaryFormulaResult {
  orderedComponentIds: string[];
  lines: ComputedComponentLine[];
  monthlyGrossEarnings: Prisma.Decimal;
  monthlyRecurringDeductions: Prisma.Decimal;
  monthlyEmployerCosts: Prisma.Decimal;
  monthlyNonCashBenefits: Prisma.Decimal;
  monthlyNetPayableEstimate: Prisma.Decimal;
  annualizedRecurringCost: Prisma.Decimal;
  annualCTC: Prisma.Decimal | null;
  unresolvedDifferences: string[];
}

export function validateComponentFlags(input: {
  componentType: SalaryComponentType;
  includeInGross: boolean;
  includeInCTC: boolean;
  affectsNetPay: boolean;
}): void {
  if (input.componentType === 'EMPLOYER_COST' && input.affectsNetPay) {
    throw ApiError.validation([
      {
        field: 'affectsNetPay',
        message: 'Employer-only cost components must never reduce or affect employee net pay',
      },
    ]);
  }
  if (input.componentType === 'EMPLOYER_COST' && input.includeInGross) {
    throw ApiError.validation([
      {
        field: 'includeInGross',
        message: 'Employer-only cost components must not be included in employee gross earnings',
      },
    ]);
  }
  if (input.componentType === 'INFORMATIONAL' && (input.affectsNetPay || input.includeInGross)) {
    throw ApiError.validation([
      {
        field: 'componentType',
        message: 'Informational components cannot affect gross earnings or net pay',
      },
    ]);
  }
  if (input.componentType === 'DEDUCTION' && input.includeInGross) {
    throw ApiError.validation([
      {
        field: 'includeInGross',
        message: 'Deduction components cannot be included in gross earnings',
      },
    ]);
  }
}

/**
 * Validates all dependencies and returns topological evaluation order.
 * Detects:
 * - Self-references
 * - Circular dependencies (DFS 3-color cycle detection)
 * - Missing dependency references
 * - Cross-organization references
 * - Invalid percentages, negative values, and duplicate components
 *
 * Strictly declarative — NEVER uses eval, Function, or executable templates.
 */
export function resolveComponentTopologicalOrder(
  nodes: FormulaComponentNode[],
  organizationId: string,
): FormulaComponentNode[] {
  const byId = new Map<string, FormulaComponentNode>();
  for (const node of nodes) {
    if (node.organizationId !== organizationId) {
      throw ApiError.forbidden(
        `Cross-organization salary component reference detected: ${node.componentCode}`,
        'CROSS_ORG_COMPONENT_REFERENCE',
      );
    }
    if (byId.has(node.componentId)) {
      throw ApiError.validation([
        {
          field: 'components',
          message: `Duplicate salary component in structure: ${node.componentCode}`,
        },
      ]);
    }
    validateComponentFlags({
      componentType: node.componentType,
      includeInGross: node.includeInGross,
      includeInCTC: node.includeInCTC,
      affectsNetPay: node.affectsNetPay,
    });
    byId.set(node.componentId, node);
  }

  // Validate monetary/percentage inputs & build adjacency list (dep -> node)
  const depsOf = new Map<string, string[]>();
  for (const node of nodes) {
    const deps: string[] = [];

    if (node.fixedAmount !== null && node.fixedAmount !== undefined) {
      const amt = d(node.fixedAmount);
      if (amt.lt(ZERO)) {
        throw ApiError.validation([
          {
            field: 'fixedAmount',
            message: `Negative fixed amount is not allowed for component ${node.componentCode}`,
          },
        ]);
      }
    }

    if (node.perDayRate !== null && node.perDayRate !== undefined && d(node.perDayRate).lt(ZERO)) {
      throw ApiError.validation([
        {
          field: 'perDayRate',
          message: `Negative per-day rate is not allowed for component ${node.componentCode}`,
        },
      ]);
    }

    if (node.perHourRate !== null && node.perHourRate !== undefined && d(node.perHourRate).lt(ZERO)) {
      throw ApiError.validation([
        {
          field: 'perHourRate',
          message: `Negative per-hour rate is not allowed for component ${node.componentCode}`,
        },
      ]);
    }

    if (node.percentageValue !== null && node.percentageValue !== undefined) {
      const pct = d(node.percentageValue);
      if (pct.lt(ZERO) || pct.gt(new Prisma.Decimal(1000))) {
        throw ApiError.validation([
          {
            field: 'percentageValue',
            message: `Percentage value for ${node.componentCode} must be between 0 and 1000`,
          },
        ]);
      }
    }

    if (node.calculationType === 'PERCENTAGE_OF_COMPONENT') {
      if (!node.baseComponentId) {
        throw ApiError.validation([
          {
            field: 'baseComponentId',
            message: `Component ${node.componentCode} requires baseComponentId`,
          },
        ]);
      }
      if (node.baseComponentId === node.componentId) {
        throw ApiError.validation([
          {
            field: 'baseComponentId',
            message: `Self-referencing dependency detected on component ${node.componentCode}`,
          },
        ]);
      }
      if (!byId.has(node.baseComponentId)) {
        throw ApiError.validation([
          {
            field: 'baseComponentId',
            message: `Missing base component dependency (${node.baseComponentId}) for ${node.componentCode}`,
          },
        ]);
      }
      deps.push(node.baseComponentId);
    }

    if (node.calculationType === 'PERCENTAGE_OF_DEFINED_BASE') {
      const baseIds = node.baseComponentIds ?? [];
      if (baseIds.length === 0) {
        throw ApiError.validation([
          {
            field: 'baseComponentIds',
            message: `Component ${node.componentCode} requires at least one baseComponentIds entry`,
          },
        ]);
      }
      const uniqueBase = new Set<string>();
      for (const bid of baseIds) {
        if (bid === node.componentId) {
          throw ApiError.validation([
            {
              field: 'baseComponentIds',
              message: `Self-referencing dependency detected on component ${node.componentCode}`,
            },
          ]);
        }
        if (!byId.has(bid)) {
          throw ApiError.validation([
            {
              field: 'baseComponentIds',
              message: `Missing base component dependency (${bid}) for ${node.componentCode}`,
            },
          ]);
        }
        if (uniqueBase.has(bid)) {
          throw ApiError.validation([
            {
              field: 'baseComponentIds',
              message: `Duplicate base component dependency (${bid}) in ${node.componentCode} would double count`,
            },
          ]);
        }
        uniqueBase.add(bid);
        deps.push(bid);
      }
    }

    depsOf.set(node.componentId, deps);
  }

  // DFS 3-color cycle detection: 0 = unvisited, 1 = visiting, 2 = visited
  const state = new Map<string, number>();
  const ordered: FormulaComponentNode[] = [];

  const visit = (id: string, stack: string[]) => {
    const s = state.get(id) ?? 0;
    if (s === 1) {
      const cycleStart = stack.indexOf(id);
      const cycleCodes = [...stack.slice(cycleStart), id]
        .map((cid) => byId.get(cid)?.componentCode ?? cid)
        .join(' -> ');
      throw ApiError.validation([
        {
          field: 'components',
          message: `Circular salary component dependency detected: ${cycleCodes}`,
        },
      ]);
    }
    if (s === 2) return;
    state.set(id, 1);
    const deps = depsOf.get(id) ?? [];
    for (const depId of deps) {
      visit(depId, [...stack, id]);
    }
    state.set(id, 2);
    ordered.push(byId.get(id)!);
  };

  // Stable order by displayOrder before topological DFS
  const sortedInput = [...nodes].sort(
    (a, b) => a.displayOrder - b.displayOrder || a.componentCode.localeCompare(b.componentCode),
  );
  for (const node of sortedInput) {
    if ((state.get(node.componentId) ?? 0) === 0) {
      visit(node.componentId, []);
    }
  }

  return ordered;
}

/**
 * Evaluate a validated set of salary components declaratively with Prisma.Decimal.
 */
export function evaluateSalaryFormula(
  nodes: FormulaComponentNode[],
  context: FormulaContext,
): SalaryFormulaResult {
  const ordered = resolveComponentTopologicalOrder(nodes, context.organizationId);
  const roundingMethod = context.roundingMethod ?? 'HALF_UP';
  const roundingScale = context.roundingScale ?? 2;

  const computedById = new Map<string, Prisma.Decimal>();
  const lines: ComputedComponentLine[] = [];
  const unresolvedDifferences: string[] = [];

  for (const node of ordered) {
    let baseAmount: Prisma.Decimal | null = null;
    let rateOrPercentage: Prisma.Decimal | null = null;
    let quantity: Prisma.Decimal | null = null;
    let calculatedAmount: Prisma.Decimal;
    let explanation: string;

    switch (node.calculationType) {
      case 'FIXED_AMOUNT': {
        if (node.fixedAmount === null || node.fixedAmount === undefined) {
          throw ApiError.validation([
            {
              field: 'fixedAmount',
              message: `FIXED_AMOUNT component ${node.componentCode} requires fixedAmount`,
            },
          ]);
        }
        calculatedAmount = d(node.fixedAmount);
        baseAmount = calculatedAmount;
        explanation = `Fixed amount ${formatMoney(calculatedAmount)}`;
        break;
      }
      case 'PERCENTAGE_OF_COMPONENT': {
        const pct = d(node.percentageValue ?? ZERO);
        const base = computedById.get(node.baseComponentId!) ?? ZERO;
        baseAmount = base;
        rateOrPercentage = pct;
        calculatedAmount = dPctOf(base, pct);
        explanation = `${pct.toFixed(2)}% of base component (${formatMoney(base)})`;
        break;
      }
      case 'PERCENTAGE_OF_DEFINED_BASE': {
        const pct = d(node.percentageValue ?? ZERO);
        let baseSum = ZERO;
        for (const bid of node.baseComponentIds ?? []) {
          baseSum = dAdd(baseSum, computedById.get(bid) ?? ZERO);
        }
        baseAmount = baseSum;
        rateOrPercentage = pct;
        calculatedAmount = dPctOf(baseSum, pct);
        explanation = `${pct.toFixed(2)}% of defined component group (${formatMoney(baseSum)})`;
        break;
      }
      case 'PERCENTAGE_OF_TARGET_GROSS': {
        if (context.targetGrossInput === null || context.targetGrossInput === undefined) {
          throw ApiError.validation([
            {
              field: 'targetGrossInput',
              message: `Component ${node.componentCode} uses PERCENTAGE_OF_TARGET_GROSS and requires an explicit targetGrossInput`,
            },
          ]);
        }
        const targetGross = d(context.targetGrossInput);
        if (targetGross.lt(ZERO)) {
          throw ApiError.validation([
            { field: 'targetGrossInput', message: 'targetGrossInput cannot be negative' },
          ]);
        }
        const pct = d(node.percentageValue ?? ZERO);
        baseAmount = targetGross;
        rateOrPercentage = pct;
        calculatedAmount = dPctOf(targetGross, pct);
        explanation = `${pct.toFixed(2)}% of explicit target gross (${formatMoney(targetGross)})`;
        break;
      }
      case 'PER_DAY_RATE': {
        const rate = roundRate(node.perDayRate ?? ZERO);
        const qty = d(context.workingDaysQuantity ?? 1);
        rateOrPercentage = rate;
        quantity = qty;
        calculatedAmount = dMul(rate, qty);
        explanation = `Per-day rate ${rate.toFixed(4)} x ${qty.toString()} day(s)`;
        break;
      }
      case 'PER_HOUR_RATE': {
        const rate = roundRate(node.perHourRate ?? ZERO);
        const qty = d(context.workingHoursQuantity ?? 1);
        rateOrPercentage = rate;
        quantity = qty;
        calculatedAmount = dMul(rate, qty);
        explanation = `Per-hour rate ${rate.toFixed(4)} x ${qty.toString()} hour(s)`;
        break;
      }
      case 'OVERTIME_RATE': {
        const rate = roundRate(context.overtimeHourlyRate ?? node.perHourRate ?? ZERO);
        const mult = d(node.overtimeMultiplier ?? 1);
        const qty = d(context.overtimeHoursQuantity ?? 0);
        baseAmount = rate;
        rateOrPercentage = mult;
        quantity = qty;
        calculatedAmount = dMul(dMul(rate, mult), qty);
        explanation = `Overtime ${qty.toString()} hr(s) x ${rate.toFixed(4)} x ${mult.toString()}`;
        break;
      }
      case 'APPROVED_VARIABLE_AMOUNT': {
        const varVal = context.variableAmountsByComponentId?.[node.componentId];
        calculatedAmount = varVal !== undefined ? d(varVal) : d(node.fixedAmount ?? ZERO);
        explanation =
          varVal !== undefined
            ? `Approved variable amount ${formatMoney(calculatedAmount)}`
            : 'No approved variable amount supplied for preview (0.00)';
        break;
      }
      default:
        throw ApiError.validation([
          {
            field: 'calculationType',
            message: `Unsupported calculationType on ${node.componentCode}`,
          },
        ]);
    }

    if (node.minAmount !== null && node.minAmount !== undefined) {
      calculatedAmount = dMax(calculatedAmount, d(node.minAmount));
    }
    if (node.maxAmount !== null && node.maxAmount !== undefined) {
      calculatedAmount = dMin(calculatedAmount, d(node.maxAmount));
    }

    const roundedAmount = roundMoney(calculatedAmount, roundingMethod, roundingScale);
    computedById.set(node.componentId, roundedAmount);

    lines.push({
      componentId: node.componentId,
      componentCode: node.componentCode,
      componentName: node.componentName,
      componentType: node.componentType,
      calculationType: node.calculationType,
      isRecurring: node.isRecurring,
      isProratable: node.isProratable,
      includeInGross: node.includeInGross,
      includeInCTC: node.includeInCTC,
      affectsNetPay: node.affectsNetPay,
      displayOrder: node.displayOrder,
      baseAmount,
      rateOrPercentage,
      quantity,
      calculatedAmount: roundRate(calculatedAmount, 4),
      roundedAmount,
      explanation,
    });
  }

  let monthlyGrossEarnings = ZERO;
  let monthlyRecurringDeductions = ZERO;
  let monthlyEmployerCosts = ZERO;
  let monthlyNonCashBenefits = ZERO;
  let ctcMonthlyTotal = ZERO;
  let hasUndefinedCtcItem = false;

  for (const line of lines) {
    if (line.componentType === 'EARNING' && line.includeInGross) {
      monthlyGrossEarnings = dAdd(monthlyGrossEarnings, line.roundedAmount);
    }
    if (line.componentType === 'DEDUCTION' && line.affectsNetPay && line.isRecurring) {
      monthlyRecurringDeductions = dAdd(monthlyRecurringDeductions, line.roundedAmount);
    }
    if (line.componentType === 'EMPLOYER_COST') {
      monthlyEmployerCosts = dAdd(monthlyEmployerCosts, line.roundedAmount);
    }
    if (line.componentType === 'INFORMATIONAL') {
      monthlyNonCashBenefits = dAdd(monthlyNonCashBenefits, line.roundedAmount);
    }
    if (line.includeInCTC) {
      if (line.calculationType === 'APPROVED_VARIABLE_AMOUNT' && line.roundedAmount.isZero()) {
        hasUndefinedCtcItem = true;
      }
      if (line.componentType !== 'DEDUCTION') {
        ctcMonthlyTotal = dAdd(ctcMonthlyTotal, line.roundedAmount);
      }
    }
  }

  if (context.targetGrossInput !== null && context.targetGrossInput !== undefined) {
    const target = roundMoney(context.targetGrossInput, roundingMethod, roundingScale);
    const diff = target.minus(monthlyGrossEarnings);
    if (!diff.isZero()) {
      unresolvedDifferences.push(
        `Target gross (${formatMoney(target)}) differs from calculated gross earnings (${formatMoney(monthlyGrossEarnings)}) by ${formatMoney(diff)}`,
      );
    }
  }

  const monthlyNetPayableEstimate = roundMoney(
    monthlyGrossEarnings.minus(monthlyRecurringDeductions),
    roundingMethod,
    roundingScale,
  );
  const annualizedRecurringCost = roundMoney(
    dMul(monthlyGrossEarnings.plus(monthlyEmployerCosts), TWELVE),
    roundingMethod,
    roundingScale,
  );
  const annualCTC = hasUndefinedCtcItem
    ? null
    : roundMoney(dMul(ctcMonthlyTotal, TWELVE), roundingMethod, roundingScale);

  // Sort lines back into display order for presentation
  lines.sort(
    (a, b) => a.displayOrder - b.displayOrder || a.componentCode.localeCompare(b.componentCode),
  );

  return {
    orderedComponentIds: ordered.map((n) => n.componentId),
    lines,
    monthlyGrossEarnings: roundMoney(monthlyGrossEarnings, roundingMethod, roundingScale),
    monthlyRecurringDeductions: roundMoney(monthlyRecurringDeductions, roundingMethod, roundingScale),
    monthlyEmployerCosts: roundMoney(monthlyEmployerCosts, roundingMethod, roundingScale),
    monthlyNonCashBenefits: roundMoney(monthlyNonCashBenefits, roundingMethod, roundingScale),
    monthlyNetPayableEstimate,
    annualizedRecurringCost,
    annualCTC,
    unresolvedDifferences,
  };
}

export function serializeFormulaResult(res: SalaryFormulaResult) {
  return {
    orderedComponentIds: res.orderedComponentIds,
    lines: res.lines.map((l) => ({
      componentId: l.componentId,
      componentCode: l.componentCode,
      componentName: l.componentName,
      componentType: l.componentType,
      calculationType: l.calculationType,
      isRecurring: l.isRecurring,
      isProratable: l.isProratable,
      includeInGross: l.includeInGross,
      includeInCTC: l.includeInCTC,
      affectsNetPay: l.affectsNetPay,
      baseAmount: formatMoneyOrNull(l.baseAmount),
      rateOrPercentage: l.rateOrPercentage ? l.rateOrPercentage.toFixed(4) : null,
      quantity: l.quantity ? l.quantity.toFixed(4) : null,
      calculatedAmount: l.calculatedAmount.toFixed(4),
      roundedAmount: formatMoney(l.roundedAmount),
      explanation: l.explanation,
    })),
    monthlyGrossEarnings: formatMoney(res.monthlyGrossEarnings),
    monthlyRecurringDeductions: formatMoney(res.monthlyRecurringDeductions),
    monthlyEmployerCosts: formatMoney(res.monthlyEmployerCosts),
    monthlyNonCashBenefits: formatMoney(res.monthlyNonCashBenefits),
    monthlyNetPayableEstimate: formatMoney(res.monthlyNetPayableEstimate),
    annualizedRecurringCost: formatMoney(res.annualizedRecurringCost),
    annualCTC: formatMoneyOrNull(res.annualCTC),
    unresolvedDifferences: res.unresolvedDifferences,
  };
}
