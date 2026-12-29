import type { PayrollExternalInputCategory, PayrollExternalInputStatus, Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { d, dSub, formatMoney } from '../payroll/payroll-decimal.js';

export interface UpsertExternalInputParams {
  organizationId: string;
  employeeProfileId: string;
  payrollPeriodId: string;
  payrollBranchId?: string | null;
  category: PayrollExternalInputCategory;
  inputCode: string;
  inputName: string;
  affectsNetPay: boolean;
  isDeduction: boolean;
  isRequired: boolean;
  amount: Prisma.Decimal | string | null;
  currency?: string;
  status: PayrollExternalInputStatus;
  sourceModule: string;
  externalRefId: string;
  sourceRevision?: number;
  statutoryRuleVersionId?: string | null;
  calculationSnapshot?: Prisma.InputJsonValue;
  reservationStatus?: string;
  inclusionStatus?: string;
  settlementStatus?: string;
  verifiedBy?: string | null;
}

/**
 * Single authoritative integration bridge into Phase 11 `payroll_external_inputs`.
 * Guarantees:
 * - Unique idempotent upsert by (organizationId, employeeProfileId, payrollPeriodId, inputCode)
 * - Never mutates locked payroll runs; marks draft runs stale OR creates PayrollArrearsRequirement
 * - Preserves full calculation snapshot & statutory rule version references
 */
export class Phase12PayrollIntegrationService {
  public async upsertExternalInput(
    tx: Prisma.TransactionClient,
    params: UpsertExternalInputParams,
  ) {
    const decimalAmt = params.amount !== null ? d(params.amount) : null;
    const now = new Date();
    const record = await tx.payrollExternalInput.upsert({
      where: {
        organizationId_employeeProfileId_payrollPeriodId_inputCode: {
          organizationId: params.organizationId,
          employeeProfileId: params.employeeProfileId,
          payrollPeriodId: params.payrollPeriodId,
          inputCode: params.inputCode,
        },
      },
      create: {
        organizationId: params.organizationId,
        employeeProfileId: params.employeeProfileId,
        payrollPeriodId: params.payrollPeriodId,
        payrollBranchId: params.payrollBranchId ?? null,
        category: params.category,
        inputCode: params.inputCode,
        inputName: params.inputName,
        affectsNetPay: params.affectsNetPay,
        isDeduction: params.isDeduction,
        isRequired: params.isRequired,
        amount: decimalAmt,
        currency: params.currency ?? 'INR',
        status: params.status,
        sourceModule: params.sourceModule,
        externalRefId: params.externalRefId,
        sourceRevision: params.sourceRevision ?? 1,
        statutoryRuleVersionId: params.statutoryRuleVersionId ?? null,
        calculationSnapshot: params.calculationSnapshot,
        reservationStatus: params.reservationStatus ?? 'RESERVED',
        inclusionStatus: params.inclusionStatus ?? 'PENDING',
        settlementStatus: params.settlementStatus ?? 'UNSETTLED',
        verifiedBy: params.status === 'VERIFIED' ? (params.verifiedBy ?? null) : null,
        verifiedAt: params.status === 'VERIFIED' ? now : null,
      },
      update: {
        inputName: params.inputName,
        amount: decimalAmt,
        status: params.status,
        externalRefId: params.externalRefId,
        sourceRevision: params.sourceRevision ?? 1,
        statutoryRuleVersionId: params.statutoryRuleVersionId ?? null,
        calculationSnapshot: params.calculationSnapshot,
        reservationStatus: params.reservationStatus ?? 'RESERVED',
        inclusionStatus: params.inclusionStatus ?? 'PENDING',
        settlementStatus: params.settlementStatus ?? 'UNSETTLED',
        verifiedBy: params.status === 'VERIFIED' ? (params.verifiedBy ?? null) : null,
        verifiedAt: params.status === 'VERIFIED' ? now : null,
      },
    });

    return record;
  }

  /**
   * Handles source-record changes after payroll approval/locking:
   * - Draft/Calculated runs in the period are flagged stale (require recalculation).
   * - Locked/Paid runs are NEVER mutated; a PayrollArrearsRequirement is created for future adjustment.
   */
  public async handlePostApprovalSourceChange(
    tx: Prisma.TransactionClient,
    params: {
      organizationId: string;
      employeeProfileId: string;
      payrollPeriodId: string;
      previousAmount: Prisma.Decimal | string;
      newAmount: Prisma.Decimal | string;
      currency?: string;
      reason: string;
      actorId: string;
    },
  ): Promise<{ draftRunsMarkedStale: number; arrearsCreated: boolean; arrearsId: string | null }> {
    const runs = await tx.payrollRun.findMany({
      where: {
        organizationId: params.organizationId,
        payrollPeriodId: params.payrollPeriodId,
        status: { not: 'CANCELLED' },
      },
      select: { id: true, status: true, notes: true },
    });

    let draftRunsMarkedStale = 0;
    let hasLockedOrPaid = false;

    for (const run of runs) {
      if (['LOCKED', 'PARTIALLY_PAID', 'PAID'].includes(run.status)) {
        hasLockedOrPaid = true;
      } else if (['CALCULATED', 'UNDER_REVIEW', 'APPROVED'].includes(run.status)) {
        await tx.payrollRun.update({
          where: { id: run.id },
          data: {
            status: 'DRAFT',
            notes: `${run.notes ? `${run.notes}\n` : ''}[STALE] Source changed: ${params.reason}`,
          },
        });
        draftRunsMarkedStale += 1;
      }
    }

    if (hasLockedOrPaid) {
      const delta = dSub(params.newAmount, params.previousAmount);
      const arrears = await tx.payrollArrearsRequirement.create({
        data: {
          organizationId: params.organizationId,
          employeeProfileId: params.employeeProfileId,
          affectedPeriodId: params.payrollPeriodId,
          deltaAmount: delta,
          currency: params.currency ?? 'INR',
          reason: params.reason,
          status: 'PENDING_REVIEW',
          createdBy: params.actorId,
        },
      });
      return { draftRunsMarkedStale, arrearsCreated: true, arrearsId: arrears.id };
    }

    return { draftRunsMarkedStale, arrearsCreated: false, arrearsId: null };
  }

  public async reconcileFinancialInputs(organizationId: string, payrollPeriodId?: string) {
    const inputs = await prisma.payrollExternalInput.findMany({
      where: {
        organizationId,
        ...(payrollPeriodId ? { payrollPeriodId } : {}),
        status: { not: 'CANCELLED' },
      },
    });
    const byCategory: Record<string, { count: number; totalAmount: string }> = {};
    let blockedCount = 0;
    for (const inp of inputs) {
      if (inp.status === 'MISSING_REQUIRED' || inp.status === 'PENDING_VERIFICATION') {
        blockedCount += 1;
      }
      const key = inp.category;
      const cur = byCategory[key] ?? { count: 0, totalAmount: '0.00' };
      cur.count += 1;
      cur.totalAmount = formatMoney(d(cur.totalAmount).plus(inp.amount ?? 0));
      byCategory[key] = cur;
    }
    return {
      totalInputs: inputs.length,
      blockedCount,
      byCategory,
    };
  }
}

export const phase12PayrollIntegrationService = new Phase12PayrollIntegrationService();
