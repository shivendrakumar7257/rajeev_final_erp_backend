import crypto from 'node:crypto';
import type { SalaryPaymentMode } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import {
  decryptBankAccountNumber,
  decryptFinancialDocument,
  encryptFinancialDocument,
  maskBankAccountNumber,
} from '../../../utils/bank-security.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { formatDateOnly, isPrismaUniqueError, parseIsoDateOnly, readStreamToBuffer } from '../hrms.constants.js';
import { buildCsvBuffer, buildXlsxBuffer, requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';
import { payrollAdjustmentsHoldsService } from './payroll-adjustments-holds.service.js';
import { d, dAdd, dSub, formatMoney, ZERO } from './payroll-decimal.js';

export class PayrollPaymentsService {
  private async requireCap(
    auth: AdminAuthorizationContext,
    cap: 'HR_PAYROLL_PAYMENT_RECORDING' | 'HR_BANK_TRANSFER_EXPORT',
    action: 'READ' | 'WRITE',
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (auth.isSuperAdmin) return;
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, cap, action);
    if (scope.branchIds.length === 0) {
      throw ApiError.forbidden(`Explicit ${cap} ${action} permission required`, 'FORBIDDEN');
    }
  }

  public async recordPayment(
    auth: AdminAuthorizationContext,
    input: {
      payrollRunEmployeeId: string;
      amount: string;
      paymentDate: string;
      paymentMode: SalaryPaymentMode;
      transactionReference?: string | null;
      batchReference?: string | null;
      idempotencyKey: string;
      status: 'PAID' | 'PAYMENT_PENDING' | 'FAILED';
      remarks?: string | null;
    },
    meta: RequestAuditMeta,
  ) {
    await this.requireCap(auth, 'HR_PAYROLL_PAYMENT_RECORDING', 'WRITE');

    try {
      return await prisma.$transaction(async (tx) => {
        // Idempotency check
        const existingIdemp = await tx.payrollPaymentRecord.findUnique({
          where: {
            organizationId_idempotencyKey: {
              organizationId: auth.organizationId,
              idempotencyKey: input.idempotencyKey,
            },
          },
          include: { allocations: true },
        });
        if (existingIdemp) {
          return {
            ...existingIdemp,
            paymentDate: formatDateOnly(existingIdemp.paymentDate),
            totalAmount: formatMoney(existingIdemp.totalAmount),
            allocations: existingIdemp.allocations.map((a) => ({
              ...a,
              amount: formatMoney(a.amount),
              reversedAmount: formatMoney(a.reversedAmount),
            })),
            idempotentReplay: true,
          };
        }

        const empRow = await tx.payrollRunEmployee.findFirst({
          where: { id: input.payrollRunEmployeeId, organizationId: auth.organizationId },
          include: { payrollRun: true },
        });
        if (!empRow) throw ApiError.notFound('Payroll employee record not found', 'PAYROLL_EMPLOYEE_NOT_FOUND');

        if (!['APPROVED', 'LOCKED', 'PARTIALLY_PAID'].includes(empRow.payrollRun.status)) {
          throw ApiError.conflict(
            `Payments can only be recorded for APPROVED/LOCKED payroll (current status: ${empRow.payrollRun.status})`,
            'PAYROLL_NOT_APPROVED',
          );
        }

        if (empRow.isHeld) {
          throw ApiError.conflict(
            'Cannot record payment for a held employee salary. Release the hold first.',
            'SALARY_HELD',
          );
        }

        let bankAccountId: string | null = null;
        if (input.paymentMode === 'BANK_TRANSFER') {
          const verifiedBank = await tx.employeeBankAccount.findFirst({
            where: {
              organizationId: auth.organizationId,
              employeeProfileId: empRow.employeeProfileId,
              isPrimary: true,
              verificationStatus: 'VERIFIED',
              deactivatedAt: null,
            },
            select: { id: true },
          });
          if (!verifiedBank) {
            throw ApiError.conflict(
              'Verified primary bank account is required before recording a BANK_TRANSFER payment',
              'UNVERIFIED_BANK_ACCOUNT',
            );
          }
          bankAccountId = verifiedBank.id;
        }

        const payAmount = d(input.amount);
        const effectivePaidSoFar = dSub(empRow.paidAmount, empRow.reversedAmount);
        const outstanding = dSub(empRow.netPay, effectivePaidSoFar);

        if (input.status !== 'FAILED' && payAmount.gt(outstanding)) {
          throw ApiError.conflict(
            `Overpayment rejected: payment (${formatMoney(payAmount)}) exceeds outstanding balance (${formatMoney(outstanding)})`,
            'OVERPAYMENT_REJECTED',
          );
        }

        // Prevent duplicate non-null transactionReference
        if (input.transactionReference && !input.batchReference && input.status !== 'FAILED') {
          const dupRef = await tx.payrollPaymentRecord.findFirst({
            where: {
              organizationId: auth.organizationId,
              transactionReference: input.transactionReference.trim(),
              status: { in: ['PAID', 'PAYMENT_PENDING'] },
            },
          });
          if (dupRef) {
            throw ApiError.conflict(
              `Duplicate transaction reference: ${input.transactionReference}`,
              'DUPLICATE_PAYMENT_REFERENCE',
            );
          }
        }

        const allocRef = `PAYALLOC-${crypto.randomUUID().slice(0, 12).toUpperCase()}`;
        const payment = await tx.payrollPaymentRecord.create({
          data: {
            organizationId: auth.organizationId,
            employeeProfileId: empRow.employeeProfileId,
            paymentDate: parseIsoDateOnly(input.paymentDate),
            paymentMode: input.paymentMode,
            currency: empRow.currency,
            totalAmount: payAmount,
            transactionReference: input.transactionReference?.trim() ?? null,
            batchReference: input.batchReference?.trim() ?? null,
            bankAccountId,
            idempotencyKey: input.idempotencyKey,
            status: input.status,
            remarks: input.remarks ?? null,
            recordedBy: auth.userId,
            allocations: {
              create: {
                payrollRunEmployeeId: empRow.id,
                allocationReference: allocRef,
                amount: payAmount,
                status: input.status,
              },
            },
          },
          include: { allocations: true },
        });

        if (input.status === 'PAID') {
          const nextPaid = dAdd(empRow.paidAmount, payAmount);
          const nextNetPaid = dSub(nextPaid, empRow.reversedAmount);
          const nextOutstanding = dSub(empRow.netPay, nextNetPaid);
          const nextPayStatus = nextOutstanding.lte(0) ? 'PAID' : 'PARTIALLY_PAID';

          await tx.payrollRunEmployee.update({
            where: { id: empRow.id },
            data: {
              paidAmount: nextPaid,
              outstandingAmount: nextOutstanding.gt(0) ? nextOutstanding : ZERO,
              paymentStatus: nextPayStatus,
            },
          });

          if (nextPayStatus === 'PAID') {
            await tx.payrollOvertimeReservation.updateMany({
              where: { payrollRunEmployeeId: empRow.id, status: 'COMMITTED' },
              data: { status: 'SETTLED' },
            });
          }

          await payrollAdjustmentsHoldsService.recomputeRunTotals(tx, empRow.payrollRunId);
        } else if (input.status === 'FAILED') {
          await tx.payrollRunEmployee.update({
            where: { id: empRow.id },
            data: { paymentStatus: 'FAILED' },
          });
        } else if (input.status === 'PAYMENT_PENDING') {
          await tx.payrollRunEmployee.update({
            where: { id: empRow.id },
            data: { paymentStatus: 'PAYMENT_PENDING' },
          });
        }

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'PAYMENT_RECORDED',
            entityType: 'PayrollPaymentRecord',
            entityId: payment.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              payrollRunEmployeeId: empRow.id,
              paymentMode: input.paymentMode,
              status: input.status,
              amount: formatMoney(payAmount),
            },
          },
          tx,
        );

        return {
          ...payment,
          paymentDate: formatDateOnly(payment.paymentDate),
          totalAmount: formatMoney(payment.totalAmount),
          allocations: payment.allocations.map((a) => ({
            ...a,
            amount: formatMoney(a.amount),
            reversedAmount: formatMoney(a.reversedAmount),
          })),
          idempotentReplay: false,
        };
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'Duplicate payment reference or idempotency key',
          'DUPLICATE_PAYMENT_REFERENCE',
        );
      }
      throw err;
    }
  }

  public async reversePayment(
    auth: AdminAuthorizationContext,
    paymentId: string,
    input: { amount?: string; reason: string; idempotencyKey?: string },
    meta: RequestAuditMeta,
  ) {
    await this.requireCap(auth, 'HR_PAYROLL_PAYMENT_RECORDING', 'WRITE');

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "payroll_payment_records"
        WHERE "id" = ${paymentId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;

      const original = await tx.payrollPaymentRecord.findFirst({
        where: { id: paymentId, organizationId: auth.organizationId },
        include: { allocations: true },
      });
      if (!original) throw ApiError.notFound('Payment record not found', 'PAYMENT_NOT_FOUND');
      if (original.status !== 'PAID') {
        throw ApiError.conflict(
          `Only PAID payments can be reversed (current status: ${original.status})`,
          'INVALID_REVERSAL',
        );
      }

      const alloc = original.allocations[0];
      if (!alloc) throw ApiError.conflict('Payment allocation missing', 'ALLOCATION_MISSING');

      const remainingReversible = dSub(alloc.amount, alloc.reversedAmount);
      if (remainingReversible.lte(0)) {
        throw ApiError.conflict('Payment has already been fully reversed', 'DOUBLE_REVERSAL_FORBIDDEN');
      }

      const revAmount = input.amount ? d(input.amount) : remainingReversible;
      if (revAmount.lte(0) || revAmount.gt(remainingReversible)) {
        throw ApiError.conflict(
          `Reversal amount (${formatMoney(revAmount)}) exceeds reversible balance (${formatMoney(remainingReversible)})`,
          'INVALID_REVERSAL_AMOUNT',
        );
      }

      const nextAllocReversed = dAdd(alloc.reversedAmount, revAmount);
      const isFullReversal = nextAllocReversed.eq(alloc.amount);

      await tx.payrollPaymentAllocation.update({
        where: { id: alloc.id },
        data: {
          reversedAmount: nextAllocReversed,
          ...(isFullReversal ? { status: 'REVERSED' } : {}),
        },
      });

      await tx.payrollPaymentRecord.update({
        where: { id: original.id },
        data: {
          status: isFullReversal ? 'REVERSED' : 'PAID',
          reversalReason: input.reason,
          reversedBy: auth.userId,
          reversedAt: new Date(),
        },
      });

      // Record immutable reversal entry referencing original payment
      const reversalEntry = await tx.payrollPaymentRecord.create({
        data: {
          organizationId: auth.organizationId,
          employeeProfileId: original.employeeProfileId,
          paymentDate: new Date(),
          paymentMode: original.paymentMode,
          currency: original.currency,
          totalAmount: revAmount,
          transactionReference: original.transactionReference ? `REV-${original.transactionReference}` : null,
          batchReference: original.batchReference,
          bankAccountId: original.bankAccountId,
          idempotencyKey: input.idempotencyKey ?? `REV-${original.id}-${crypto.randomUUID().slice(0, 8)}`,
          status: 'REVERSED',
          remarks: input.reason,
          reversalOfPaymentId: original.id,
          reversalReason: input.reason,
          recordedBy: auth.userId,
        },
      });

      const empRow = await tx.payrollRunEmployee.findUnique({ where: { id: alloc.payrollRunEmployeeId } });
      if (empRow) {
        const nextReversed = dAdd(empRow.reversedAmount, revAmount);
        const netPaid = dSub(empRow.paidAmount, nextReversed);
        const nextOutstanding = dSub(empRow.netPay, netPaid);
        const nextPayStatus = netPaid.lte(0) ? 'REVERSED' : nextOutstanding.gt(0) ? 'PARTIALLY_PAID' : 'PAID';

        await tx.payrollRunEmployee.update({
          where: { id: empRow.id },
          data: {
            reversedAmount: nextReversed,
            outstandingAmount: nextOutstanding.gt(0) ? nextOutstanding : ZERO,
            paymentStatus: nextPayStatus,
          },
        });
        await payrollAdjustmentsHoldsService.recomputeRunTotals(tx, empRow.payrollRunId);
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PAYMENT_REVERSED',
          entityType: 'PayrollPaymentRecord',
          entityId: original.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { reversalEntryId: reversalEntry.id, amount: formatMoney(revAmount) },
        },
        tx,
      );

      return {
        originalPaymentId: original.id,
        reversalEntryId: reversalEntry.id,
        reversedAmount: formatMoney(revAmount),
        isFullReversal,
      };
    });
  }

  public async listPayments(auth: AdminAuthorizationContext, payrollRunId?: string, employeeProfileId?: string) {
    await this.requireCap(auth, 'HR_PAYROLL_PAYMENT_RECORDING', 'READ');
    const rows = await prisma.payrollPaymentRecord.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(employeeProfileId ? { employeeProfileId } : {}),
        ...(payrollRunId
          ? { allocations: { some: { payrollRunEmployee: { payrollRunId } } } }
          : {}),
      },
      include: { allocations: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((p) => ({
      ...p,
      paymentDate: formatDateOnly(p.paymentDate),
      totalAmount: formatMoney(p.totalAmount),
      allocations: p.allocations.map((a) => ({
        ...a,
        amount: formatMoney(a.amount),
        reversedAmount: formatMoney(a.reversedAmount),
      })),
    }));
  }

  public async getPaymentById(auth: AdminAuthorizationContext, id: string) {
    await this.requireCap(auth, 'HR_PAYROLL_PAYMENT_RECORDING', 'READ');
    const p = await prisma.payrollPaymentRecord.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { allocations: true },
    });
    if (!p) throw ApiError.notFound('Payment record not found', 'PAYMENT_NOT_FOUND');
    return {
      ...p,
      paymentDate: formatDateOnly(p.paymentDate),
      totalAmount: formatMoney(p.totalAmount),
      allocations: p.allocations.map((a) => ({
        ...a,
        amount: formatMoney(a.amount),
        reversedAmount: formatMoney(a.reversedAmount),
      })),
    };
  }

  public async getRunPaymentSummary(auth: AdminAuthorizationContext, payrollRunId: string) {
    await this.requireCap(auth, 'HR_PAYROLL_PAYMENT_RECORDING', 'READ');
    const run = await prisma.payrollRun.findFirst({
      where: { id: payrollRunId, organizationId: auth.organizationId },
      include: { employees: { include: { holds: { where: { status: 'HELD' } } } } },
    });
    if (!run) throw ApiError.notFound('Payroll run not found', 'PAYROLL_RUN_NOT_FOUND');

    let expectedNet = ZERO;
    let totalPaid = ZERO;
    let totalReversed = ZERO;
    let totalHeld = ZERO;
    let totalOutstanding = ZERO;

    for (const e of run.employees) {
      expectedNet = dAdd(expectedNet, e.netPay);
      totalPaid = dAdd(totalPaid, e.paidAmount);
      totalReversed = dAdd(totalReversed, e.reversedAmount);
      const netPaid = dSub(e.paidAmount, e.reversedAmount);
      const out = dSub(e.netPay, netPaid);
      if (out.gt(0)) totalOutstanding = dAdd(totalOutstanding, out);
      if (e.isHeld) {
        const hAmt = e.holds.reduce((s, h) => dAdd(s, h.heldAmount), ZERO);
        totalHeld = dAdd(totalHeld, hAmt.gt(0) ? hAmt : out);
      }
    }

    const netDisbursed = dSub(totalPaid, totalReversed);
    const variance = dSub(expectedNet, dAdd(netDisbursed, totalOutstanding));

    return {
      payrollRunId: run.id,
      payrollCode: run.payrollCode,
      status: run.status,
      expectedNetTotal: formatMoney(expectedNet),
      totalPaid: formatMoney(totalPaid),
      totalReversed: formatMoney(totalReversed),
      netDisbursed: formatMoney(netDisbursed),
      totalHeld: formatMoney(totalHeld),
      totalOutstanding: formatMoney(totalOutstanding),
      variance: formatMoney(variance),
      isBalanced: variance.isZero(),
    };
  }

  public async previewPaymentImport(
    auth: AdminAuthorizationContext,
    input: {
      batchReference: string;
      rows: Array<{
        payrollRunEmployeeId: string;
        amount: string;
        paymentDate: string;
        paymentMode: SalaryPaymentMode;
        transactionReference?: string | null;
        status: 'PAID' | 'FAILED';
        remarks?: string | null;
      }>;
    },
  ) {
    await this.requireCap(auth, 'HR_PAYROLL_PAYMENT_RECORDING', 'READ');
    const results = [];
    for (let i = 0; i < input.rows.length; i += 1) {
      const row = input.rows[i]!;
      const empRow = await prisma.payrollRunEmployee.findFirst({
        where: { id: row.payrollRunEmployeeId, organizationId: auth.organizationId },
        include: { payrollRun: true },
      });
      const errors: string[] = [];
      if (!empRow) errors.push('Payroll employee record not found');
      else {
        if (!['APPROVED', 'LOCKED', 'PARTIALLY_PAID'].includes(empRow.payrollRun.status)) {
          errors.push(`Run not approved/locked (${empRow.payrollRun.status})`);
        }
        if (empRow.isHeld) errors.push('Employee salary is held');
        const out = dSub(empRow.netPay, dSub(empRow.paidAmount, empRow.reversedAmount));
        if (row.status === 'PAID' && d(row.amount).gt(out)) {
          errors.push(`Amount exceeds outstanding balance (${formatMoney(out)})`);
        }
      }
      results.push({ rowIndex: i, payrollRunEmployeeId: row.payrollRunEmployeeId, valid: errors.length === 0, errors });
    }
    return {
      batchReference: input.batchReference,
      totalRows: input.rows.length,
      validCount: results.filter((r) => r.valid).length,
      invalidCount: results.filter((r) => !r.valid).length,
      results,
    };
  }

  public async confirmPaymentImport(
    auth: AdminAuthorizationContext,
    input: {
      batchReference: string;
      idempotencyKey?: string;
      rows: Array<{
        payrollRunEmployeeId: string;
        amount: string;
        paymentDate: string;
        paymentMode: SalaryPaymentMode;
        transactionReference?: string | null;
        status: 'PAID' | 'FAILED';
        remarks?: string | null;
      }>;
    },
    meta: RequestAuditMeta,
  ) {
    await this.requireCap(auth, 'HR_PAYROLL_PAYMENT_RECORDING', 'WRITE');
    const baseKey = input.idempotencyKey ?? `IMP-${input.batchReference}`;
    const results = [];
    for (let i = 0; i < input.rows.length; i += 1) {
      const row = input.rows[i]!;
      try {
        const recorded = await this.recordPayment(
          auth,
          {
            ...row,
            batchReference: input.batchReference,
            idempotencyKey: `${baseKey}:${i}:${row.payrollRunEmployeeId}`,
          },
          meta,
        );
        results.push({ rowIndex: i, success: true, paymentId: recorded.id });
      } catch (err) {
        results.push({
          rowIndex: i,
          success: false,
          error: err instanceof Error ? err.message : 'Failed to record payment',
        });
      }
    }
    return {
      batchReference: input.batchReference,
      totalRows: input.rows.length,
      successCount: results.filter((r) => r.success).length,
      failureCount: results.filter((r) => !r.success).length,
      results,
    };
  }

  // ============================================================================
  // Bank Transfer File Export
  // ============================================================================

  private async resolveEligibleBankExportRows(
    organizationId: string,
    payrollRunId: string,
    employeeProfileIds?: string[],
  ) {
    const run = await prisma.payrollRun.findFirst({
      where: { id: payrollRunId, organizationId },
      include: { payrollPeriod: true },
    });
    if (!run) throw ApiError.notFound('Payroll run not found', 'PAYROLL_RUN_NOT_FOUND');
    if (!['LOCKED', 'PARTIALLY_PAID'].includes(run.status)) {
      throw ApiError.conflict(
        `Bank transfer export requires a LOCKED payroll run (current status: ${run.status})`,
        'PAYROLL_NOT_LOCKED',
      );
    }

    const empRows = await prisma.payrollRunEmployee.findMany({
      where: {
        payrollRunId,
        organizationId,
        paymentMode: 'BANK_TRANSFER',
        ...(employeeProfileIds?.length ? { employeeProfileId: { in: employeeProfileIds } } : {}),
      },
      include: {
        employeeProfile: { select: { employeeCode: true, user: { select: { fullName: true } } } },
        bankExportAllocs: { where: { status: 'GENERATED' } },
      },
    });

    const eligible = [];
    const excluded = [];

    for (const row of empRows) {
      if (row.isHeld) {
        excluded.push({ employeeCode: row.employeeProfile.employeeCode, reason: 'SALARY_HELD' });
        continue;
      }
      const outstanding = dSub(row.netPay, dSub(row.paidAmount, row.reversedAmount));
      if (outstanding.lte(0)) {
        excluded.push({ employeeCode: row.employeeProfile.employeeCode, reason: 'ALREADY_PAID' });
        continue;
      }
      if (row.bankExportAllocs.length > 0) {
        excluded.push({ employeeCode: row.employeeProfile.employeeCode, reason: 'IN_ACTIVE_EXPORT_BATCH' });
        continue;
      }

      const bank = await prisma.employeeBankAccount.findFirst({
        where: {
          organizationId,
          employeeProfileId: row.employeeProfileId,
          isPrimary: true,
          verificationStatus: 'VERIFIED',
          deactivatedAt: null,
        },
      });
      if (!bank) {
        excluded.push({ employeeCode: row.employeeProfile.employeeCode, reason: 'NO_VERIFIED_PRIMARY_BANK' });
        continue;
      }

      const pendingChange = await prisma.employeeBankAccount.findFirst({
        where: {
          organizationId,
          employeeProfileId: row.employeeProfileId,
          verificationStatus: 'PENDING_VERIFICATION',
          replacesAccountId: bank.id,
        },
      });
      if (pendingChange) {
        excluded.push({ employeeCode: row.employeeProfile.employeeCode, reason: 'PENDING_BANK_CHANGE' });
        continue;
      }

      eligible.push({ row, bank, outstanding });
    }

    return { run, eligible, excluded };
  }

  public async previewBankExport(
    auth: AdminAuthorizationContext,
    payrollRunId: string,
    employeeProfileIds?: string[],
  ) {
    await this.requireCap(auth, 'HR_BANK_TRANSFER_EXPORT', 'READ');
    const { run, eligible, excluded } = await this.resolveEligibleBankExportRows(
      auth.organizationId,
      payrollRunId,
      employeeProfileIds,
    );

    const totalAmount = eligible.reduce((s, e) => dAdd(s, e.outstanding), ZERO);
    return {
      payrollRunId: run.id,
      payrollCode: run.payrollCode,
      currency: run.currency,
      eligibleCount: eligible.length,
      excludedCount: excluded.length,
      totalAmount: formatMoney(totalAmount),
      // Strictly masked bank details in preview!
      rows: eligible.map((e) => ({
        employeeCode: e.row.employeeProfile.employeeCode,
        beneficiaryName: e.bank.accountHolderName,
        maskedAccountNumber: maskBankAccountNumber(e.bank.accountNumberLastFour),
        ifscCode: e.bank.ifscCode,
        amount: formatMoney(e.outstanding),
        currency: run.currency,
      })),
      excluded,
      disclaimer:
        'Generic bank instruction file only. Specific banks may require custom upload templates. This system does not initiate bank transfers.',
    };
  }

  public async generateBankExport(
    auth: AdminAuthorizationContext,
    payrollRunId: string,
    input: { format: 'CSV' | 'XLSX'; confirmExport: boolean; narration?: string; employeeProfileIds?: string[] },
    meta: RequestAuditMeta,
  ) {
    await this.requireCap(auth, 'HR_BANK_TRANSFER_EXPORT', 'WRITE');
    if (!input.confirmExport) {
      throw ApiError.validation([
        { field: 'confirmExport', message: 'Explicit confirmExport: true is required to generate sensitive bank transfer files' },
      ]);
    }

    const { run, eligible, excluded } = await this.resolveEligibleBankExportRows(
      auth.organizationId,
      payrollRunId,
      input.employeeProfileIds,
    );

    if (eligible.length === 0) {
      throw ApiError.conflict('No eligible unpaid employees found for bank transfer export', 'NO_ELIGIBLE_ROWS');
    }

    const batchCode = `BEXP-${run.payrollPeriod.year}${String(run.payrollPeriod.month).padStart(2, '0')}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const totalAmount = eligible.reduce((s, e) => dAdd(s, e.outstanding), ZERO);
    const narration = input.narration ?? `Salary ${run.payrollPeriod.periodCode}`;

    // Decrypt bank accounts strictly in-memory for generating the controlled file — NEVER log them!
    const fileRows = eligible.map((e) => {
      const accountNumber = decryptBankAccountNumber(e.bank.encryptedAccountNumber);
      const payRef = `${batchCode}-${e.row.employeeProfile.employeeCode}`;
      return {
        employeeCode: e.row.employeeProfile.employeeCode,
        beneficiaryName: e.bank.accountHolderName,
        accountNumber: `'${accountNumber}`, // Preserve leading zeros & prevent scientific notation
        rawAccountNumber: accountNumber,
        ifscCode: e.bank.ifscCode,
        paymentAmount: formatMoney(e.outstanding),
        currency: run.currency,
        paymentReference: payRef,
        paymentNarration: narration,
        rowId: e.row.id,
        bankId: e.bank.id,
        outstanding: e.outstanding,
      };
    });

    const columns = [
      { key: 'employeeCode' as const, header: 'Employee Code', width: 16 },
      { key: 'beneficiaryName' as const, header: 'Beneficiary Name', width: 26 },
      { key: 'accountNumber' as const, header: 'Account Number', width: 24 },
      { key: 'ifscCode' as const, header: 'IFSC Code', width: 16 },
      { key: 'paymentAmount' as const, header: 'Payment Amount', width: 18 },
      { key: 'currency' as const, header: 'Currency', width: 10 },
      { key: 'paymentReference' as const, header: 'Payment Reference', width: 28 },
      { key: 'paymentNarration' as const, header: 'Payment Narration', width: 30 },
    ];

    const rawFile =
      input.format === 'CSV'
        ? buildCsvBuffer(columns, fileRows as unknown as Array<Record<string, unknown>>)
        : await buildXlsxBuffer('Bank Transfer', columns, fileRows as unknown as Array<Record<string, unknown>>);

    const ext = input.format === 'CSV' ? 'csv' : 'xlsx';
    const storageKey = `payroll/${run.payrollPeriodId}/bank-exports/${batchCode}.${ext}`;
    const encrypted = encryptFinancialDocument(rawFile, 'BANK_PROOF');
    await storageService.putObject({
      key: storageKey,
      body: encrypted,
      contentType: 'application/octet-stream',
    });

    const expiresAt = new Date(Date.now() + env.PAYROLL_EXPORT_EXPIRY_MINUTES * 60 * 1000);

    try {
      const exportHistory = await prisma.$transaction(async (tx) => {
        const created = await tx.payrollExportHistory.create({
          data: {
            organizationId: auth.organizationId,
            payrollRunId: run.id,
            batchCode,
            exportType: input.format === 'CSV' ? 'BANK_TRANSFER_CSV' : 'BANK_TRANSFER_XLSX',
            status: 'GENERATED',
            employeeCount: fileRows.length,
            totalAmount,
            currency: run.currency,
            fileStorageKey: storageKey,
            fileEncrypted: true,
            expiresAt,
            generatedBy: auth.userId,
            allocations: {
              create: fileRows.map((fr) => ({
                payrollRunEmployeeId: fr.rowId,
                amount: fr.outstanding,
                bankAccountId: fr.bankId,
                paymentReference: fr.paymentReference,
                status: 'GENERATED',
              })),
            },
          },
        });

        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'BANK_EXPORT_GENERATED',
            entityType: 'PayrollExportHistory',
            entityId: created.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: { batchCode, format: input.format, employeeCount: fileRows.length },
          },
          tx,
        );

        return created;
      });

      return {
        id: exportHistory.id,
        batchCode: exportHistory.batchCode,
        exportType: exportHistory.exportType,
        status: exportHistory.status,
        employeeCount: exportHistory.employeeCount,
        excludedCount: excluded.length,
        totalAmount: formatMoney(exportHistory.totalAmount),
        currency: exportHistory.currency,
        expiresAt: exportHistory.expiresAt?.toISOString() ?? null,
        downloadUrl: `/api/v1/hrms/payroll-bank-exports/${exportHistory.id}/download`,
        excluded,
      };
    } catch (err) {
      await storageService.deleteObject(storageKey).catch(() => undefined);
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          'One or more employees already belong to an active bank transfer export batch',
          'DUPLICATE_BANK_EXPORT_BATCH',
        );
      }
      throw err;
    }
  }

  public async downloadBankExport(auth: AdminAuthorizationContext, exportId: string, meta: RequestAuditMeta) {
    await this.requireCap(auth, 'HR_BANK_TRANSFER_EXPORT', 'WRITE');
    const exp = await prisma.payrollExportHistory.findFirst({
      where: { id: exportId, organizationId: auth.organizationId },
    });
    if (!exp || !exp.fileStorageKey) {
      throw ApiError.notFound('Bank export not found', 'EXPORT_NOT_FOUND');
    }
    if (exp.status === 'CANCELLED') {
      throw ApiError.conflict('This bank export batch has been cancelled', 'EXPORT_CANCELLED');
    }

    const obj = await storageService.getObjectStream(exp.fileStorageKey);
    const stored = await readStreamToBuffer(obj.stream);
    const buffer = exp.fileEncrypted ? decryptFinancialDocument(stored, 'BANK_PROOF') : stored;
    const isCsv = exp.exportType === 'BANK_TRANSFER_CSV';

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'BANK_EXPORT_DOWNLOADED',
      entityType: 'PayrollExportHistory',
      entityId: exp.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { batchCode: exp.batchCode },
    });

    return {
      buffer,
      filename: `${exp.batchCode}.${isCsv ? 'csv' : 'xlsx'}`,
      mimeType: isCsv
        ? 'text/csv; charset=utf-8'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  public async cancelBankExport(
    auth: AdminAuthorizationContext,
    exportId: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    await this.requireCap(auth, 'HR_BANK_TRANSFER_EXPORT', 'WRITE');
    return prisma.$transaction(async (tx) => {
      const exp = await tx.payrollExportHistory.findFirst({
        where: { id: exportId, organizationId: auth.organizationId },
      });
      if (!exp) throw ApiError.notFound('Bank export not found', 'EXPORT_NOT_FOUND');
      const updated = await tx.payrollExportHistory.update({
        where: { id: exportId },
        data: { status: 'CANCELLED', cancelReason: reason, cancelledBy: auth.userId, cancelledAt: new Date() },
      });
      await tx.payrollBankExportAllocation.updateMany({
        where: { exportHistoryId: exportId },
        data: { status: 'CANCELLED' },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'BANK_EXPORT_CANCELLED',
          entityType: 'PayrollExportHistory',
          entityId: exportId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { batchCode: exp.batchCode },
        },
        tx,
      );
      return { ...updated, totalAmount: formatMoney(updated.totalAmount) };
    });
  }

  public async getBankExportHistory(auth: AdminAuthorizationContext) {
    await this.requireCap(auth, 'HR_BANK_TRANSFER_EXPORT', 'READ');
    const rows = await prisma.payrollExportHistory.findMany({
      where: {
        organizationId: auth.organizationId,
        exportType: { in: ['BANK_TRANSFER_CSV', 'BANK_TRANSFER_XLSX'] },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      id: r.id,
      payrollRunId: r.payrollRunId,
      batchCode: r.batchCode,
      exportType: r.exportType,
      status: r.status,
      employeeCount: r.employeeCount,
      totalAmount: formatMoney(r.totalAmount),
      currency: r.currency,
      expiresAt: r.expiresAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  // Employee self-service payment history
  public async getMySalaryPayments(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const rows = await prisma.payrollPaymentRecord.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: { allocations: true },
      orderBy: { paymentDate: 'desc' },
    });
    return rows.map((p) => ({
      id: p.id,
      paymentDate: formatDateOnly(p.paymentDate),
      paymentMode: p.paymentMode,
      currency: p.currency,
      amount: formatMoney(p.totalAmount),
      status: p.status,
      transactionReference: p.transactionReference,
      remarks: p.remarks,
    }));
  }

  public async getMySalaryPaymentById(auth: AdminAuthorizationContext, id: string) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    const p = await prisma.payrollPaymentRecord.findFirst({
      where: { id, organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: { allocations: true },
    });
    if (!p) throw ApiError.notFound('Salary payment not found', 'PAYMENT_NOT_FOUND');
    return {
      id: p.id,
      paymentDate: formatDateOnly(p.paymentDate),
      paymentMode: p.paymentMode,
      currency: p.currency,
      amount: formatMoney(p.totalAmount),
      status: p.status,
      transactionReference: p.transactionReference,
      remarks: p.remarks,
      allocations: p.allocations.map((a) => ({
        allocationReference: a.allocationReference,
        amount: formatMoney(a.amount),
        reversedAmount: formatMoney(a.reversedAmount),
        status: a.status,
      })),
    };
  }
}

export const payrollPaymentsService = new PayrollPaymentsService();
