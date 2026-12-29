import crypto from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database.js';
import { storageService } from '../../../services/storage/storage.service.js';
import { ApiError } from '../../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../../admins/admin.types.js';
import { auditService } from '../../audit/audit.service.js';
import { requirePhase15Scope } from '../exits/exit.service.js';
import { getTodayIsoDateUtc, parseIsoDateOnly, readStreamToBuffer } from '../hrms.constants.js';
import { d, dAdd, dSub, dSum, roundMoney } from '../payroll/payroll-decimal.js';
import { requireAuthenticatedEmployee } from '../phase10/phase10.helpers.js';
import { generateBrandedLetterPdf } from '../phase13/phase13-pdf.service.js';

export interface SettlementComponentInput {
  componentType: 'EARNING' | 'RECOVERY';
  code: string;
  label: string;
  amount: string | number;
  sourceType?: string;
  sourceId?: string;
  isAuthorized?: boolean;
  notes?: string;
}

/**
 * Pure exact-Decimal Full & Final Settlement calculator.
 * Never uses JS floating-point arithmetic for authoritative money totals.
 */
export function computeFinalSettlementTotals(components: SettlementComponentInput[]) {
  const authorizedEarnings = components.filter((c) => c.componentType === 'EARNING' && c.isAuthorized !== false);
  const authorizedRecoveries = components.filter((c) => c.componentType === 'RECOVERY' && c.isAuthorized !== false);
  const disputed = components.filter((c) => c.isAuthorized === false);

  const totalEarnings = roundMoney(dSum(authorizedEarnings.map((c) => c.amount)), 'HALF_UP', 2);
  const totalRecoveries = roundMoney(dSum(authorizedRecoveries.map((c) => c.amount)), 'HALF_UP', 2);
  const netPayable = roundMoney(dSub(totalEarnings, totalRecoveries), 'HALF_UP', 2);

  return {
    totalEarnings,
    totalRecoveries,
    netPayable,
    isNegativePayable: netPayable.isNegative(),
    disputedItemsCount: disputed.length,
    disputedTotal: roundMoney(dSum(disputed.map((c) => c.amount)), 'HALF_UP', 2),
  };
}

export class SettlementService {
  public previewSettlement(components: SettlementComponentInput[]) {
    const totals = computeFinalSettlementTotals(components);
    return {
      totalEarnings: totals.totalEarnings.toFixed(2),
      totalRecoveries: totals.totalRecoveries.toFixed(2),
      netPayable: totals.netPayable.toFixed(2),
      isNegativePayable: totals.isNegativePayable,
      negativePayableWarning: totals.isNegativePayable
        ? 'Negative net payable must NOT be silently collected; requires separate authorized recovery agreement.'
        : null,
      disputedItemsCount: totals.disputedItemsCount,
      disputedTotal: totals.disputedTotal.toFixed(2),
      components,
    };
  }

  public async createSettlement(
    auth: AdminAuthorizationContext,
    input: {
      employeeProfileId: string;
      separationId?: string;
      components: SettlementComponentInput[];
    },
    meta: RequestAuditMeta,
  ) {
    const emp = await prisma.employeeProfile.findFirst({
      where: { id: input.employeeProfileId, organizationId: auth.organizationId },
      include: { departmentAssignments: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }], take: 1 } },
    });
    if (!emp) throw ApiError.notFound('Employee not found', 'EMPLOYEE_NOT_FOUND');
    const branchId = emp.departmentAssignments[0]?.branchId;
    if (!branchId) throw ApiError.badRequest('Employee has no branch record', 'BRANCH_REQUIRED');
    await requirePhase15Scope(auth, ['HR_FINAL_SETTLEMENT'], 'WRITE', branchId);

    if (input.separationId) {
      const existingSep = await prisma.finalSettlement.findUnique({ where: { separationId: input.separationId } });
      if (existingSep) {
        throw ApiError.conflict('A final settlement already exists for this separation', 'DUPLICATE_SETTLEMENT');
      }
    }

    const totals = computeFinalSettlementTotals(input.components);
    const settlementNumber = `FNF-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const created = await prisma.$transaction(async (tx) => {
      const fsRow = await tx.finalSettlement.create({
        data: {
          organizationId: auth.organizationId,
          separationId: input.separationId ?? null,
          employeeProfileId: emp.id,
          branchId,
          settlementNumber,
          currentVersion: 1,
          totalEarnings: totals.totalEarnings,
          totalRecoveries: totals.totalRecoveries,
          netPayable: totals.netPayable,
          outstandingAmount: totals.netPayable.isNegative() ? d(0) : totals.netPayable,
          status: 'CALCULATED',
          createdBy: auth.userId,
          components: {
            create: input.components.map((c) => ({
              componentType: c.componentType,
              code: c.code,
              label: c.label,
              amount: roundMoney(d(c.amount), 'HALF_UP', 2),
              sourceType: c.sourceType ?? null,
              sourceId: c.sourceId ?? null,
              isAuthorized: c.isAuthorized !== false,
              notes: c.notes ?? null,
            })),
          },
          versions: {
            create: {
              versionNumber: 1,
              totalEarnings: totals.totalEarnings,
              totalRecoveries: totals.totalRecoveries,
              netPayable: totals.netPayable,
              breakdown: JSON.parse(JSON.stringify({ components: input.components })) as Prisma.InputJsonValue,
              calculatedBy: auth.userId,
            },
          },
          snapshots: {
            create: {
              snapshotData: {
                capturedAt: new Date().toISOString(),
                employeeCode: emp.employeeCode,
                totals: {
                  totalEarnings: totals.totalEarnings.toFixed(2),
                  totalRecoveries: totals.totalRecoveries.toFixed(2),
                  netPayable: totals.netPayable.toFixed(2),
                },
              },
            },
          },
          history: {
            create: { action: 'CREATED', fromStatus: null, toStatus: 'CALCULATED', actorId: auth.userId },
          },
        },
        include: { components: true, versions: true },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'FINAL_SETTLEMENT_CREATED',
          entityType: 'FinalSettlement',
          entityId: fsRow.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { settlementNumber, netPayable: totals.netPayable.toFixed(2) },
        },
        tx,
      );
      return fsRow;
    });
    return created;
  }

  public async listSettlements(auth: AdminAuthorizationContext) {
    const scope = await requirePhase15Scope(auth, ['HR_FINAL_SETTLEMENT', 'HR_FINAL_SETTLEMENT_APPROVAL'], 'READ');
    return prisma.finalSettlement.findMany({
      where: {
        organizationId: auth.organizationId,
        ...(!scope.isOrgWide ? { branchId: { in: scope.allowedBranchIds } } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async getSettlementById(auth: AdminAuthorizationContext, id: string) {
    const s = await prisma.finalSettlement.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: {
        components: true,
        versions: { orderBy: { versionNumber: 'desc' } },
        adjustments: true,
        approvals: true,
        payments: { orderBy: { createdAt: 'desc' } },
        history: { orderBy: { createdAt: 'asc' } },
        documents: true,
      },
    });
    if (!s) throw ApiError.notFound('Final settlement not found', 'SETTLEMENT_NOT_FOUND');
    await requirePhase15Scope(auth, ['HR_FINAL_SETTLEMENT', 'HR_FINAL_SETTLEMENT_APPROVAL'], 'READ', s.branchId);
    return s;
  }

  public async recalculate(
    auth: AdminAuthorizationContext,
    id: string,
    components: SettlementComponentInput[],
    meta: RequestAuditMeta,
  ) {
    const s = await prisma.finalSettlement.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!s) throw ApiError.notFound('Final settlement not found', 'SETTLEMENT_NOT_FOUND');
    await requirePhase15Scope(auth, ['HR_FINAL_SETTLEMENT'], 'WRITE', s.branchId);
    if (s.lockedAt || s.status === 'LOCKED' || s.status === 'PAID' || s.status === 'PARTIALLY_PAID') {
      throw ApiError.conflict('Locked or paid settlement cannot be recalculated', 'SETTLEMENT_LOCKED');
    }

    const totals = computeFinalSettlementTotals(components);
    const nextVer = s.currentVersion + 1;

    const updated = await prisma.$transaction(async (tx) => {
      await tx.finalSettlementComponent.deleteMany({ where: { settlementId: id } });
      await tx.finalSettlementComponent.createMany({
        data: components.map((c) => ({
          settlementId: id,
          componentType: c.componentType,
          code: c.code,
          label: c.label,
          amount: roundMoney(d(c.amount), 'HALF_UP', 2),
          sourceType: c.sourceType ?? null,
          sourceId: c.sourceId ?? null,
          isAuthorized: c.isAuthorized !== false,
          notes: c.notes ?? null,
        })),
      });
      await tx.finalSettlementVersion.create({
        data: {
          settlementId: id,
          versionNumber: nextVer,
          totalEarnings: totals.totalEarnings,
          totalRecoveries: totals.totalRecoveries,
          netPayable: totals.netPayable,
          breakdown: JSON.parse(JSON.stringify({ components })) as Prisma.InputJsonValue,
          calculatedBy: auth.userId,
        },
      });
      await tx.finalSettlementHistory.create({
        data: { settlementId: id, action: 'RECALCULATED', fromStatus: s.status, toStatus: 'CALCULATED', actorId: auth.userId, remarks: `Version ${nextVer}` },
      });
      return tx.finalSettlement.update({
        where: { id },
        data: {
          currentVersion: nextVer,
          totalEarnings: totals.totalEarnings,
          totalRecoveries: totals.totalRecoveries,
          netPayable: totals.netPayable,
          outstandingAmount: totals.netPayable.isNegative() ? d(0) : totals.netPayable,
          status: 'CALCULATED',
        },
        include: { components: true, versions: true },
      });
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'FINAL_SETTLEMENT_CALCULATED',
      entityType: 'FinalSettlement',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { version: nextVer, netPayable: totals.netPayable.toFixed(2) },
    });
    return updated;
  }

  public async transitionStatus(
    auth: AdminAuthorizationContext,
    id: string,
    action: 'submit' | 'approve' | 'reject' | 'lock',
    remarks: string | undefined,
    meta: RequestAuditMeta,
  ) {
    const s = await prisma.finalSettlement.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!s) throw ApiError.notFound('Final settlement not found', 'SETTLEMENT_NOT_FOUND');

    if (action === 'approve' || action === 'reject' || action === 'lock') {
      await requirePhase15Scope(auth, ['HR_FINAL_SETTLEMENT_APPROVAL'], 'WRITE', s.branchId);
      if (action === 'approve' && !auth.isSuperAdmin && s.createdBy === auth.userId) {
        throw ApiError.forbidden('Maker-checker violation: cannot self-approve final settlement', 'SELF_APPROVAL_DENIED');
      }
    } else {
      await requirePhase15Scope(auth, ['HR_FINAL_SETTLEMENT'], 'WRITE', s.branchId);
    }

    let nextStatus = s.status;
    if (action === 'submit') {
      if (s.status !== 'CALCULATED' && s.status !== 'DRAFT' && s.status !== 'REJECTED') {
        throw ApiError.conflict(`Cannot submit settlement in status ${s.status}`, 'INVALID_STATUS');
      }
      nextStatus = 'SUBMITTED';
    } else if (action === 'approve') {
      if (s.status !== 'SUBMITTED') {
        throw ApiError.conflict('Only SUBMITTED settlements can be approved', 'INVALID_STATUS');
      }
      nextStatus = 'APPROVED';
    } else if (action === 'reject') {
      if (s.status !== 'SUBMITTED') {
        throw ApiError.conflict('Only SUBMITTED settlements can be rejected', 'INVALID_STATUS');
      }
      nextStatus = 'REJECTED';
    } else {
      if (s.status !== 'APPROVED') {
        throw ApiError.conflict('Only APPROVED settlements can be locked', 'INVALID_STATUS');
      }
      nextStatus = 'LOCKED';
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (action === 'approve' || action === 'reject') {
        await tx.finalSettlementApproval.create({
          data: { settlementId: id, approverId: auth.userId, decision: action === 'approve' ? 'APPROVED' : 'REJECTED', remarks: remarks ?? null },
        });
      }
      await tx.finalSettlementHistory.create({
        data: { settlementId: id, action: action.toUpperCase(), fromStatus: s.status, toStatus: nextStatus, remarks: remarks ?? null, actorId: auth.userId },
      });
      return tx.finalSettlement.update({
        where: { id },
        data: {
          status: nextStatus,
          ...(action === 'approve' ? { approvedBy: auth.userId, approvedAt: new Date() } : {}),
          ...(action === 'lock' ? { lockedBy: auth.userId, lockedAt: new Date() } : {}),
        },
      });
    });

    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action:
        action === 'submit'
          ? 'FINAL_SETTLEMENT_SUBMITTED'
          : action === 'approve'
            ? 'FINAL_SETTLEMENT_APPROVED'
            : action === 'reject'
              ? 'FINAL_SETTLEMENT_REJECTED'
              : 'FINAL_SETTLEMENT_LOCKED',
      entityType: 'FinalSettlement',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { to: nextStatus },
    });
    return updated;
  }

  public async recordPayment(
    auth: AdminAuthorizationContext,
    id: string,
    input: { amount: string; paymentMode: string; paymentReference: string; paymentDate?: string; idempotencyKey: string },
    meta: RequestAuditMeta,
  ) {
    const s = await prisma.finalSettlement.findFirst({ where: { id, organizationId: auth.organizationId } });
    if (!s) throw ApiError.notFound('Final settlement not found', 'SETTLEMENT_NOT_FOUND');
    await requirePhase15Scope(auth, ['HR_FINAL_SETTLEMENT_APPROVAL'], 'WRITE', s.branchId);
    if (s.status !== 'LOCKED' && s.status !== 'PARTIALLY_PAID') {
      throw ApiError.conflict('Settlement must be LOCKED before recording payments', 'SETTLEMENT_NOT_LOCKED');
    }

    const existingPay = await prisma.finalSettlementPayment.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existingPay) return existingPay;

    const amt = roundMoney(d(input.amount), 'HALF_UP', 2);
    if (amt.lte(d(0))) {
      throw ApiError.validation([{ field: 'amount', message: 'Payment amount must be greater than zero' }]);
    }
    if (amt.gt(d(s.outstandingAmount))) {
      throw ApiError.conflict('Payment amount exceeds outstanding settlement balance', 'OVERPAYMENT_DENIED');
    }

    const newPaid = roundMoney(dAdd(s.paidAmount, amt), 'HALF_UP', 2);
    const newOut = roundMoney(dSub(s.netPayable, newPaid), 'HALF_UP', 2);
    const nextStatus = newOut.isZero() ? 'PAID' : 'PARTIALLY_PAID';

    const payment = await prisma.$transaction(async (tx) => {
      const p = await tx.finalSettlementPayment.create({
        data: {
          settlementId: id,
          amount: amt,
          paymentMode: input.paymentMode,
          paymentReference: input.paymentReference,
          paymentDate: parseIsoDateOnly(input.paymentDate ?? getTodayIsoDateUtc()),
          idempotencyKey: input.idempotencyKey,
          status: 'RECORDED',
          recordedBy: auth.userId,
        },
      });
      await tx.finalSettlement.update({
        where: { id },
        data: { paidAmount: newPaid, outstandingAmount: newOut, status: nextStatus },
      });
      await tx.finalSettlementHistory.create({
        data: { settlementId: id, action: 'PAYMENT_RECORDED', fromStatus: s.status, toStatus: nextStatus, remarks: `${amt.toFixed(2)} via ${input.paymentMode}`, actorId: auth.userId },
      });
      return p;
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'FINAL_SETTLEMENT_PAYMENT_RECORDED',
      entityType: 'FinalSettlement',
      entityId: id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { amount: amt.toFixed(2), reference: input.paymentReference },
    });
    return payment;
  }

  public async reversePayment(
    auth: AdminAuthorizationContext,
    paymentId: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    const p = await prisma.finalSettlementPayment.findUnique({
      where: { id: paymentId },
      include: { settlement: true },
    });
    if (!p || p.settlement.organizationId !== auth.organizationId) {
      throw ApiError.notFound('Payment record not found', 'PAYMENT_NOT_FOUND');
    }
    await requirePhase15Scope(auth, ['HR_FINAL_SETTLEMENT_APPROVAL'], 'WRITE', p.settlement.branchId);
    if (p.status === 'REVERSED') {
      throw ApiError.conflict('Payment has already been reversed', 'ALREADY_REVERSED');
    }

    const newPaid = roundMoney(dSub(p.settlement.paidAmount, p.amount), 'HALF_UP', 2);
    const newOut = roundMoney(dSub(p.settlement.netPayable, newPaid), 'HALF_UP', 2);
    const nextStatus = newPaid.isZero() ? 'LOCKED' : 'PARTIALLY_PAID';

    const updated = await prisma.$transaction(async (tx) => {
      const rp = await tx.finalSettlementPayment.update({
        where: { id: paymentId },
        data: { status: 'REVERSED', reversedReason: reason, reversedBy: auth.userId, reversedAt: new Date() },
      });
      await tx.finalSettlement.update({
        where: { id: p.settlementId },
        data: { paidAmount: newPaid, outstandingAmount: newOut, status: nextStatus },
      });
      await tx.finalSettlementHistory.create({
        data: { settlementId: p.settlementId, action: 'PAYMENT_REVERSED', fromStatus: p.settlement.status, toStatus: nextStatus, remarks: reason, actorId: auth.userId },
      });
      return rp;
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'FINAL_SETTLEMENT_PAYMENT_REVERSED',
      entityType: 'FinalSettlementPayment',
      entityId: paymentId,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { reason, amount: p.amount.toFixed(2) },
    });
    return updated;
  }

  public async downloadSettlementPdf(auth: AdminAuthorizationContext, id: string) {
    const s = await prisma.finalSettlement.findFirst({
      where: { id, organizationId: auth.organizationId },
      include: { components: true, organization: { select: { name: true } } },
    });
    if (!s) throw ApiError.notFound('Final settlement not found', 'SETTLEMENT_NOT_FOUND');
    await requirePhase15Scope(auth, ['HR_FINAL_SETTLEMENT', 'HR_FINAL_SETTLEMENT_APPROVAL'], 'READ', s.branchId);

    const emp = await prisma.employeeProfile.findUnique({
      where: { id: s.employeeProfileId },
      include: { user: { select: { fullName: true } } },
    });

    const pdf = await generateBrandedLetterPdf({
      organizationName: s.organization.name,
      documentTitle: 'FULL & FINAL SETTLEMENT STATEMENT',
      referenceNumber: s.settlementNumber,
      issueDate: getTodayIsoDateUtc(),
      recipientName: emp?.user.fullName ?? 'Employee',
      recipientMeta: emp ? [`Employee Code: ${emp.employeeCode}`] : [],
      paragraphs: [
        'Below is the itemized summary of your Full and Final Settlement calculation.',
      ],
      keyValues: [
        ...s.components.map((c) => ({
          label: `${c.componentType === 'EARNING' ? '[+]' : '[-]'} ${c.label}`,
          value: `₹ ${c.amount.toFixed(2)}`,
        })),
        { label: 'Total Earnings', value: `₹ ${s.totalEarnings.toFixed(2)}` },
        { label: 'Total Recoveries', value: `₹ ${s.totalRecoveries.toFixed(2)}` },
        { label: 'Net Payable', value: `₹ ${s.netPayable.toFixed(2)}` },
        { label: 'Paid Amount', value: `₹ ${s.paidAmount.toFixed(2)}` },
        { label: 'Outstanding Balance', value: `₹ ${s.outstandingAmount.toFixed(2)}` },
      ],
    });
    const key = `hrms/settlements/${auth.organizationId}/${s.settlementNumber}-v${s.currentVersion}.pdf`;
    await storageService.putObject({ key, body: pdf, contentType: 'application/pdf' });
    await prisma.finalSettlementDocument.upsert({
      where: { storageKey: key },
      update: {},
      create: { settlementId: id, storageKey: key, generatedBy: auth.userId },
    });
    const obj = await storageService.getObjectStream(key);
    return { buffer: await readStreamToBuffer(obj.stream), mimeType: 'application/pdf', filename: `${s.settlementNumber}.pdf` };
  }

  public async getMySettlement(auth: AdminAuthorizationContext) {
    const emp = await requireAuthenticatedEmployee(auth.organizationId, auth.userId);
    return prisma.finalSettlement.findMany({
      where: { organizationId: auth.organizationId, employeeProfileId: emp.id },
      include: { components: true, payments: true },
      orderBy: { createdAt: 'desc' },
    });
  }
}

export const settlementService = new SettlementService();
