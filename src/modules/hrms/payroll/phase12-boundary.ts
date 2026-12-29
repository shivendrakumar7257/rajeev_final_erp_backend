import type {
  PayrollExternalInputCategory,
  PayrollExternalInputStatus,
} from '@prisma/client';
import type { Prisma } from '@prisma/client';

/**
 * Clean Phase 12 Integration Boundary.
 *
 * Phase 12 will implement:
 * - Employee Loans & Recoveries
 * - Salary Advances
 * - Reimbursements & Expenses
 * - Dedicated Bonus & Incentive Management
 * - Statutory Compliance Engine (PF / ESI / TDS / PT)
 *
 * Phase 11 MUST NOT invent statutory rules or silently treat missing required
 * statutory obligations as zero. Any required input in status MISSING_REQUIRED
 * or PENDING_VERIFICATION blocks final payroll approval/locking/export.
 */
export interface Phase12PayrollInputItem {
  id: string;
  category: PayrollExternalInputCategory;
  inputCode: string;
  inputName: string;
  affectsNetPay: boolean;
  isDeduction: boolean;
  isRequired: boolean;
  amount: Prisma.Decimal | null;
  currency: string;
  status: PayrollExternalInputStatus;
  sourceModule: string;
  externalRefId: string | null;
}

export interface Phase12PayrollInputResolution {
  verifiedItems: Phase12PayrollInputItem[];
  blockingItems: Array<{
    inputCode: string;
    inputName: string;
    category: PayrollExternalInputCategory;
    reason: string;
  }>;
}

export const EMPLOYER_ONLY_EXTERNAL_CATEGORIES: ReadonlySet<PayrollExternalInputCategory> =
  new Set<PayrollExternalInputCategory>([
    'STATUTORY_EMPLOYER_CONTRIBUTION',
    'EMPLOYER_EPF',
    'EMPLOYER_EPS',
    'EDLI',
    'EMPLOYER_ESI',
    'LABOUR_WELFARE_EMPLOYER',
  ]);

export const STATUTORY_EXTERNAL_CATEGORIES: ReadonlySet<PayrollExternalInputCategory> =
  new Set<PayrollExternalInputCategory>([
    'STATUTORY_DEDUCTION',
    'STATUTORY_EMPLOYER_CONTRIBUTION',
    'EMPLOYEE_EPF',
    'EMPLOYER_EPF',
    'EMPLOYER_EPS',
    'EDLI',
    'EMPLOYEE_ESI',
    'EMPLOYER_ESI',
    'TDS',
    'PROFESSIONAL_TAX',
    'LABOUR_WELFARE_EMPLOYEE',
    'LABOUR_WELFARE_EMPLOYER',
  ]);

export function evaluatePhase12ExternalInputs(
  inputs: Phase12PayrollInputItem[],
  requireStatutoryInputsVerified: boolean,
): Phase12PayrollInputResolution {
  const verifiedItems: Phase12PayrollInputItem[] = [];
  const blockingItems: Phase12PayrollInputResolution['blockingItems'] = [];

  for (const item of inputs) {
    if (item.status === 'CANCELLED') continue;

    if (item.status === 'MISSING_REQUIRED') {
      blockingItems.push({
        inputCode: item.inputCode,
        inputName: item.inputName,
        category: item.category,
        reason: `MISSING_REQUIRED_INPUT:${item.inputCode}`,
      });
      continue;
    }

    if (item.status === 'PENDING_VERIFICATION') {
      if (
        item.isRequired ||
        (requireStatutoryInputsVerified && STATUTORY_EXTERNAL_CATEGORIES.has(item.category))
      ) {
        blockingItems.push({
          inputCode: item.inputCode,
          inputName: item.inputName,
          category: item.category,
          reason: `UNVERIFIED_REQUIRED_INPUT:${item.inputCode}`,
        });
      }
      continue;
    }

    if ((item.status === 'VERIFIED' || item.status === 'CONSUMED') && item.amount !== null) {
      verifiedItems.push(item);
    } else if (item.isRequired && item.amount === null) {
      blockingItems.push({
        inputCode: item.inputCode,
        inputName: item.inputName,
        category: item.category,
        reason: `MISSING_REQUIRED_AMOUNT:${item.inputCode}`,
      });
    }
  }

  return { verifiedItems, blockingItems };
}
