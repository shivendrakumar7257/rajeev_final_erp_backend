import type { PayrollAdjustmentStatus, PayrollAdjustmentType } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { hrmsAccessService } from '../access/hrms-access.service.js';
import { isPrismaUniqueError } from '../hrms.constants.js';
import { d, dSub, formatMoney } from './payroll-decimal.js';

export class PayrollAdjustmentsHoldsService {
  private async requireCap(
    auth: AdminAuthorizationContext,
    cap: 'HR_PAYROLL_ADJUSTMENT' | 'HR_PAYROLL_HOLD_RELEASE',
    action: 'READ' | 'WRITE',
  ) {
    await hrmsAccessService.requireHrmsConfiguration(auth.organizationId);
    if (auth.isSuperAdmin) return;
    const scope = await hrmsAccessService.getAccessibleHrBranches(auth.userId, cap, action);
    if (scope.branchIds.length === 0) {
      throw ApiError.forbidden(`Explicit ${cap} ${action} permission required`, 'FORBIDDEN');
    }
  }

  public async createAdjustment(
    auth: AdminAuthorizationContext,
    input: {
      employeeProfileId: string;
      payrollPeriodId: string;
      adjustmentType: PayrollAdjustmentType;
      amount: string;
      currency: string;
      referenceCode: string;
      reason: string;
      supportingEvidence?: string | null;
      externalSourceType?: string | null;
      externalSourceId?: string | null;
    },
    meta: RequestAuditMeta,
  ) {
    await this.requireCap(auth, 'HR_PAYROLL_ADJUSTMENT', 'WRITE');
    const [emp, period] = await Promise.all([
      prisma.employeeProfile.findFirst({
        where: { id: input.employeeProfileId, organizationId: auth.organizationId },
        select: { id: true },
      }),
      prisma.payrollPeriod.findFirst({
        where: { id: input.payrollPeriodId, organizationId: auth.organizationId },
        select: { id: true },
      }),
    ]);
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    if (!period) throw ApiError.notFound('Payroll period not found', 'PAYROLL_PERIOD_NOT_FOUND');

    try {
      return await prisma.$transaction(async (tx) => {
        const created = await tx.payrollAdjustment.create({
          data: {
            organizationId: auth.organizationId,
            employeeProfileId: input.employeeProfileId,
            payrollPeriodId: input.payrollPeriodId,
            adjustmentType: input.adjustmentType,
            amount: d(input.amount),
            currency: input.currency,
            referenceCode: input.referenceCode.trim().toUpperCase(),
            reason: input.reason,
            supportingEvidence: input.supportingEvidence ?? null,
            externalSourceType: input.externalSourceType ?? null,
            externalSourceId: input.externalSourceId ?? null,
            status: 'PENDING_APPROVAL',
            createdBy: auth.userId,
          },
        });
        await auditService.record(
          {
            organizationId: auth.organizationId,
            actorId: auth.userId,
            action: 'PAYROLL_ADJUSTMENT_CREATED',
            entityType: 'PayrollAdjustment',
            entityId: created.id,
            requestId: meta.requestId,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            metadata: {
              employeeProfileId: input.employeeProfileId,
              adjustmentType: input.adjustmentType,
              referenceCode: created.referenceCode,
            },
          },
          tx,
        );
        return { ...created, amount: formatMoney(created.amount) };
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        throw ApiError.conflict(
          `Adjustment with referenceCode "${input.referenceCode}" already exists`,
          'DUPLICATE_ADJUSTMENT_REFERENCE',
        );
      }
      throw err;
    }
  }

  public async listAdjustments(
    auth: AdminAuthorizationContext,
    query: { payrollPeriodId?: string; employeeProfileId?: string; status?: PayrollAdjustmentStatus },
  ) {
    await this.requireCap(auth, 'HR_PAYROLL_ADJUSTMENT', 'READ');
    const rows = await prisma.payrollAdjustment.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(query.payrollPeriodId ? { payrollPeriodId: query.payrollPeriodId } : {}),
        ...(query.employeeProfileId ? { employeeProfileId: query.employeeProfileId } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({ ...r, amount: formatMoney(r.amount) }));
  }

  public async getAdjustmentById(auth: AdminAuthorizationContext, id: string) {
    await this.requireCap(auth, 'HR_PAYROLL_ADJUSTMENT', 'READ');
    const row = await prisma.payrollAdjustment.findFirst({
      where: { id, organizationId: auth.organizationId },
    });
    if (!row) throw ApiError.notFound('Payroll adjustment not found', 'PAYROLL_ADJUSTMENT_NOT_FOUND');
    return { ...row, amount: formatMoney(row.amount) };
  }

  public async approveAdjustment(auth: AdminAuthorizationContext, id: string, meta: RequestAuditMeta) {
    await this.requireCap(auth, 'HR_PAYROLL_ADJUSTMENT', 'WRITE');
    return prisma.$transaction(async (tx) => {
      const adj = await tx.payrollAdjustment.findFirst({
        where: { id, organizationId: auth.organizationId },
        include: { employeeProfile: { select: { userId: true } } },
      });
      if (!adj) throw ApiError.notFound('Payroll adjustment not found', 'PAYROLL_ADJUSTMENT_NOT_FOUND');
      if (adj.status !== 'PENDING_APPROVAL') {
        throw ApiError.conflict(`Cannot approve adjustment in status ${adj.status}`, 'INVALID_STATE_TRANSITION');
      }
      if (adj.createdBy === auth.userId || adj.employeeProfile.userId === auth.userId) {
        throw ApiError.forbidden(
          'You cannot approve an adjustment you created or that applies to yourself',
          'SELF_APPROVAL_FORBIDDEN',
        );
      }

      const updated = await tx.payrollAdjustment.update({
        where: { id },
        data: { status: 'APPROVED', approvedBy: auth.userId, approvedAt: new Date() },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PAYROLL_ADJUSTMENT_APPROVED',
          entityType: 'PayrollAdjustment',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { referenceCode: adj.referenceCode, employeeProfileId: adj.employeeProfileId },
        },
        tx,
      );
      return { ...updated, amount: formatMoney(updated.amount) };
    });
  }

  public async rejectAdjustment(auth: AdminAuthorizationContext, id: string, reason: string, meta: RequestAuditMeta) {
    await this.requireCap(auth, 'HR_PAYROLL_ADJUSTMENT', 'WRITE');
    return prisma.$transaction(async (tx) => {
      const adj = await tx.payrollAdjustment.findFirst({
        where: { id, organizationId: auth.organizationId },
      });
      if (!adj) throw ApiError.notFound('Payroll adjustment not found', 'PAYROLL_ADJUSTMENT_NOT_FOUND');
      if (adj.status !== 'PENDING_APPROVAL') {
        throw ApiError.conflict(`Cannot reject adjustment in status ${adj.status}`, 'INVALID_STATE_TRANSITION');
      }
      const updated = await tx.payrollAdjustment.update({
        where: { id },
        data: { status: 'REJECTED', rejectionReason: reason, approvedBy: auth.userId, approvedAt: new Date() },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PAYROLL_ADJUSTMENT_REJECTED',
          entityType: 'PayrollAdjustment',
          entityId: id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { referenceCode: adj.referenceCode },
        },
        tx,
      );
      return { ...updated, amount: formatMoney(updated.amount) };
    });
  }

  // ============================================================================
  // Salary Hold & Release
  // ============================================================================

  public async holdSalary(
    auth: AdminAuthorizationContext,
    payrollRunEmployeeId: string,
    input: { reason: string; remarks?: string | null; supportingDocRef?: string | null; heldAmount?: string },
    meta: RequestAuditMeta,
  ) {
    await this.requireCap(auth, 'HR_PAYROLL_HOLD_RELEASE', 'WRITE');
    return prisma.$transaction(async (tx) => {
      const empRow = await tx.payrollRunEmployee.findFirst({
        where: { id: payrollRunEmployeeId, organizationId: auth.organizationId },
      });
      if (!empRow) throw ApiError.notFound('Payroll employee record not found', 'PAYROLL_EMPLOYEE_NOT_FOUND');
      if (empRow.isHeld) {
        throw ApiError.conflict('Employee salary is already held', 'ALREADY_HELD');
      }
      if (empRow.paymentStatus === 'PAID') {
        throw ApiError.conflict('Cannot hold salary that is already fully paid', 'ALREADY_PAID');
      }

      const outstanding = dSub(empRow.netPay, dSub(empRow.paidAmount, empRow.reversedAmount));
      const heldAmount = input.heldAmount ? d(input.heldAmount) : outstanding;
      if (heldAmount.lte(0) || heldAmount.gt(outstanding)) {
        throw ApiError.validation([
          {
            field: 'heldAmount',
            message: `heldAmount must be > 0 and <= outstanding balance (${formatMoney(outstanding)})`,
          },
        ]);
      }

      const hold = await tx.payrollHold.create({
        data: {
          organizationId: auth.organizationId,
          payrollRunEmployeeId,
          employeeProfileId: empRow.employeeProfileId,
          heldAmount,
          reason: input.reason,
          remarks: input.remarks ?? null,
          supportingDocRef: input.supportingDocRef ?? null,
          status: 'HELD',
          heldBy: auth.userId,
        },
      });

      await tx.payrollRunEmployee.update({
        where: { id: payrollRunEmployeeId },
        data: { isHeld: true, paymentStatus: 'HELD' },
      });

      // Recompute run totalHeldAmount
      await this.recomputeRunTotals(tx, empRow.payrollRunId);

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'SALARY_HELD',
          entityType: 'PayrollHold',
          entityId: hold.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { payrollRunEmployeeId, employeeProfileId: empRow.employeeProfileId },
        },
        tx,
      );

      return { ...hold, heldAmount: formatMoney(hold.heldAmount) };
    });
  }

  public async releaseSalary(
    auth: AdminAuthorizationContext,
    payrollRunEmployeeId: string,
    remarks: string,
    meta: RequestAuditMeta,
  ) {
    await this.requireCap(auth, 'HR_PAYROLL_HOLD_RELEASE', 'WRITE');
    return prisma.$transaction(async (tx) => {
      const empRow = await tx.payrollRunEmployee.findFirst({
        where: { id: payrollRunEmployeeId, organizationId: auth.organizationId },
      });
      if (!empRow) throw ApiError.notFound('Payroll employee record not found', 'PAYROLL_EMPLOYEE_NOT_FOUND');

      const activeHold = await tx.payrollHold.findFirst({
        where: { payrollRunEmployeeId, status: 'HELD' },
        orderBy: { heldAt: 'desc' },
      });
      if (!activeHold) throw ApiError.conflict('No active salary hold found', 'NO_ACTIVE_HOLD');

      const updatedHold = await tx.payrollHold.update({
        where: { id: activeHold.id },
        data: { status: 'RELEASED', releasedBy: auth.userId, releasedAt: new Date(), releaseRemarks: remarks },
      });

      const netPaid = dSub(empRow.paidAmount, empRow.reversedAmount);
      const nextPayStatus = netPaid.gte(empRow.netPay)
        ? 'PAID'
        : netPaid.gt(0)
          ? 'PARTIALLY_PAID'
          : 'UNPAID';

      await tx.payrollRunEmployee.update({
        where: { id: payrollRunEmployeeId },
        data: { isHeld: false, paymentStatus: nextPayStatus },
      });

      await this.recomputeRunTotals(tx, empRow.payrollRunId);

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'SALARY_RELEASED',
          entityType: 'PayrollHold',
          entityId: updatedHold.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { payrollRunEmployeeId, employeeProfileId: empRow.employeeProfileId },
        },
        tx,
      );

      return { ...updatedHold, heldAmount: formatMoney(updatedHold.heldAmount) };
    });
  }

  public async getHoldHistory(auth: AdminAuthorizationContext, payrollRunEmployeeId: string) {
    await this.requireCap(auth, 'HR_PAYROLL_HOLD_RELEASE', 'READ');
    const rows = await prisma.payrollHold.findMany({
      where: { payrollRunEmployeeId, organizationId: auth.organizationId },
      orderBy: { heldAt: 'desc' },
    });
    return rows.map((h) => ({ ...h, heldAmount: formatMoney(h.heldAmount) }));
  }

  public async recomputeRunTotals(tx: typeof prisma | Parameters<Parameters<typeof prisma.$transaction>[0]>[0], payrollRunId: string) {
    const run = await tx.payrollRun.findUnique({
      where: { id: payrollRunId },
      include: { employees: { include: { holds: { where: { status: 'HELD' } } } } },
    });
    if (!run) return;

    let totalPaid = d(0);
    let totalHeld = d(0);
    let totalOutstanding = d(0);

    for (const emp of run.employees) {
      const effectivePaid = dSub(emp.paidAmount, emp.reversedAmount);
      totalPaid = totalPaid.plus(effectivePaid);
      const out = dSub(emp.netPay, effectivePaid);
      totalOutstanding = totalOutstanding.plus(out.gt(0) ? out : d(0));
      if (emp.isHeld) {
        const holdAmt = emp.holds.reduce((s, h) => s.plus(h.heldAmount), d(0));
        totalHeld = totalHeld.plus(holdAmt.gt(0) ? holdAmt : out);
      }
    }

    let nextStatus = run.status;
    if (['LOCKED', 'PARTIALLY_PAID', 'PAID'].includes(run.status)) {
      if (totalOutstanding.isZero() && totalHeld.isZero() && run.employees.length > 0) {
        nextStatus = 'PAID';
      } else if (totalPaid.gt(0)) {
        nextStatus = 'PARTIALLY_PAID';
      } else {
        nextStatus = 'LOCKED';
      }
    }

    await tx.payrollRun.update({
      where: { id: payrollRunId },
      data: {
        totalPaidAmount: totalPaid,
        totalHeldAmount: totalHeld,
        totalOutstanding,
        status: nextStatus,
      },
    });
  }
}

export const payrollAdjustmentsHoldsService = new PayrollAdjustmentsHoldsService();
