import type { PaymentMode } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import { auditService } from '../audit/audit.service.js';
import { receptionSessionsService } from '../receptionist-management/reception-sessions.service.js';
import { billingAccessService } from './billing-access.service.js';
import { formatMoney, money, nextBillingNumber, toDecimal, toPaise } from './billing.constants.js';
import { paymentGateway } from './payment-gateway.provider.js';

export class BillingRefundsService {
  /**
   * Request a refund against a verified payment.
   * Enforces remaining refundable balance INCLUDING pending/approved refunds to prevent over-refund!
   */
  public async requestRefund(
    auth: AdminAuthorizationContext,
    input: {
      paymentId: string;
      requestedAmount: string | number;
      refundMethod?: PaymentMode;
      reason: string;
      reasonCode?: string;
      idempotencyKey: string;
      counterSessionId?: string;
    },
    meta: RequestAuditMeta,
  ) {
    const config = await billingAccessService.requireConfiguration(auth.organizationId);
    const existing = await prisma.refund.findUnique({
      where: { organizationId_idempotencyKey: { organizationId: auth.organizationId, idempotencyKey: input.idempotencyKey } },
    });
    if (existing) return existing;

    const reqAmount = money(input.requestedAmount);
    if (reqAmount.lte(0)) {
      throw ApiError.validation([{ field: 'requestedAmount', message: 'Refund amount must be greater than zero' }]);
    }

    return prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "payments"
        WHERE "id" = ${input.paymentId}::uuid AND "organization_id" = ${auth.organizationId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) throw ApiError.notFound('Payment not found', 'PAYMENT_NOT_FOUND');

      const payment = await tx.payment.findUniqueOrThrow({
        where: { id: input.paymentId },
        include: { allocations: true },
      });
      await billingAccessService.assertCapability(auth, 'BILLING_REFUND_REQUEST', 'WRITE', payment.branchId, tx);

      if (!['VERIFIED', 'CAPTURED', 'PARTIALLY_REFUNDED'].includes(payment.status)) {
        throw ApiError.conflict(`Payment in status ${payment.status} cannot be refunded`, 'PAYMENT_NOT_REFUNDABLE');
      }

      const invoiceId = payment.allocations[0]?.invoiceId;
      if (!invoiceId) throw ApiError.conflict('Payment has no invoice allocation', 'ALLOCATION_MISSING');

      // Sum ALL non-rejected/non-failed refunds to prevent concurrent over-refund requests!
      const committedRefunds = await tx.refund.aggregate({
        where: {
          paymentId: payment.id,
          status: { in: ['REQUESTED', 'PENDING_APPROVAL', 'APPROVED', 'PROCESSING', 'PROCESSED', 'REQUIRES_RECONCILIATION'] },
        },
        _sum: { requestedAmount: true },
      });
      const alreadyCommitted = committedRefunds._sum.requestedAmount ?? toDecimal(0);
      const remainingRefundable = payment.amount.sub(alreadyCommitted).toDecimalPlaces(2);

      if (reqAmount.gt(remainingRefundable)) {
        throw ApiError.conflict(
          `Refund amount (${reqAmount.toFixed(2)}) exceeds remaining refundable balance (${remainingRefundable.toFixed(2)})`,
          'REFUND_EXCEEDS_BALANCE',
        );
      }

      const refundNumber = await nextBillingNumber(
        tx,
        auth.organizationId,
        'REFUND',
        config.refundPrefix,
        config.defaultTimezone,
      );

      const refund = await tx.refund.create({
        data: {
          organizationId: auth.organizationId,
          branchId: payment.branchId,
          refundNumber,
          paymentId: payment.id,
          invoiceId,
          patientId: payment.patientId,
          counterSessionId: input.counterSessionId ?? payment.counterSessionId ?? null,
          idempotencyKey: input.idempotencyKey,
          requestedAmount: reqAmount,
          currency: payment.currency,
          refundMethod: input.refundMethod ?? payment.paymentMode,
          reasonCode: input.reasonCode ?? null,
          reason: input.reason.trim(),
          status: 'PENDING_APPROVAL',
          provider: payment.provider,
          requestedBy: auth.userId,
        },
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'REFUND_REQUESTED',
          entityType: 'Refund',
          entityId: refund.id,
          requestId: meta.requestId,
          metadata: { refundNumber, amount: formatMoney(reqAmount), remainingAfter: formatMoney(remainingRefundable.sub(reqAmount)) },
        },
        tx,
      );

      return refund;
    });
  }

  /**
   * Approve refund — strictly enforces SEPARATION OF DUTIES (requester !== approver).
   */
  public async approveRefund(
    auth: AdminAuthorizationContext,
    refundId: string,
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      const refund = await tx.refund.findFirst({ where: { id: refundId, organizationId: auth.organizationId } });
      if (!refund) throw ApiError.notFound('Refund not found', 'REFUND_NOT_FOUND');
      await billingAccessService.assertCapability(auth, 'BILLING_REFUND_APPROVE', 'WRITE', refund.branchId, tx);

      if (refund.requestedBy === auth.userId) {
        throw ApiError.forbidden(
          'Requester cannot approve their own refund (separation of duties enforced).',
          'SELF_APPROVAL_FORBIDDEN',
        );
      }
      if (refund.status !== 'PENDING_APPROVAL' && refund.status !== 'REQUESTED') {
        throw ApiError.conflict(`Refund is already ${refund.status}`, 'INVALID_REFUND_STATUS');
      }

      const updated = await tx.refund.update({
        where: { id: refundId },
        data: {
          status: 'APPROVED',
          approvedAmount: refund.requestedAmount,
          approvedBy: auth.userId,
          approvedAt: new Date(),
          version: { increment: 1 },
        },
      });
      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'REFUND_APPROVED',
          entityType: 'Refund',
          entityId: refundId,
          requestId: meta.requestId,
        },
        tx,
      );
      return updated;
    });
  }

  public async rejectRefund(
    auth: AdminAuthorizationContext,
    refundId: string,
    reason: string,
    meta: RequestAuditMeta,
  ) {
    const refund = await prisma.refund.findFirst({ where: { id: refundId, organizationId: auth.organizationId } });
    if (!refund) throw ApiError.notFound('Refund not found', 'REFUND_NOT_FOUND');
    await billingAccessService.assertCapability(auth, 'BILLING_REFUND_APPROVE', 'WRITE', refund.branchId);
    const updated = await prisma.refund.update({
      where: { id: refundId },
      data: { status: 'REJECTED', rejectedBy: auth.userId, rejectionReason: reason.trim(), version: { increment: 1 } },
    });
    await auditService.record({
      organizationId: auth.organizationId,
      actorId: auth.userId,
      action: 'REFUND_REJECTED',
      entityType: 'Refund',
      entityId: refundId,
      requestId: meta.requestId,
    });
    return updated;
  }

  /**
   * Process an APPROVED refund.
   * Calls external payment gateway strictly outside DB transaction, using idempotency record
   * so timeout uncertainty NEVER issues a duplicate gateway refund.
   */
  public async processRefund(
    auth: AdminAuthorizationContext,
    refundId: string,
    meta: RequestAuditMeta,
  ) {
    const pre = await prisma.refund.findFirst({
      where: { id: refundId, organizationId: auth.organizationId },
      include: { payment: true },
    });
    if (!pre) throw ApiError.notFound('Refund not found', 'REFUND_NOT_FOUND');
    await billingAccessService.assertCapability(auth, 'BILLING_REFUND_PROCESS', 'WRITE', pre.branchId);

    if (pre.status === 'PROCESSED') return pre;
    if (pre.status !== 'APPROVED') {
      throw ApiError.conflict(`Only APPROVED refunds can be processed (current: ${pre.status})`, 'INVALID_REFUND_STATUS');
    }

    const amount = pre.approvedAmount ?? pre.requestedAmount;
    let providerRefundId: string | null = pre.providerRefundId;

    // External gateway refund strictly OUTSIDE transaction
    if (pre.payment.provider !== 'MANUAL' && pre.payment.providerPaymentId) {
      await prisma.refund.update({ where: { id: pre.id }, data: { status: 'PROCESSING' } });
      try {
        const res = await paymentGateway.active.createRefund({
          providerPaymentId: pre.payment.providerPaymentId,
          amountPaise: toPaise(amount),
          notes: { refundNumber: pre.refundNumber, organizationId: auth.organizationId },
          idempotencyKey: `refund:${pre.id}:1`,
        });
        providerRefundId = res.providerRefundId;
        await prisma.refundAttempt.create({
          data: {
            refundId: pre.id,
            attemptNumber: 1,
            idempotencyKey: `refund:${pre.id}:1`,
            status: res.status.toUpperCase(),
            providerRefundId: res.providerRefundId,
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message.slice(0, 200) : 'REFUND_GATEWAY_ERROR';
        await prisma.refund.update({
          where: { id: pre.id },
          data: { status: 'REQUIRES_RECONCILIATION', sanitizedError: msg },
        });
        throw ApiError.serviceUnavailable(
          'Refund gateway call encountered an uncertain error; marked REQUIRES_RECONCILIATION to prevent duplicate refund.',
          'REFUND_RECONCILIATION_REQUIRED',
        );
      }
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.refund.update({
        where: { id: pre.id },
        data: {
          status: 'PROCESSED',
          providerRefundId,
          processedBy: auth.userId,
          processedAt: new Date(),
          version: { increment: 1 },
        },
      });

      const nextPayRefunded = pre.payment.refundedAmount.add(amount).toDecimalPlaces(2);
      const nextPayStatus = nextPayRefunded.gte(pre.payment.amount) ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
      await tx.payment.update({
        where: { id: pre.payment.id },
        data: { refundedAmount: nextPayRefunded, status: nextPayStatus, version: { increment: 1 } },
      });

      const inv = await tx.billingInvoice.findUniqueOrThrow({ where: { id: pre.invoiceId } });
      await tx.billingInvoice.update({
        where: { id: inv.id },
        data: { refundedAmountProjection: inv.refundedAmountProjection.add(amount).toDecimalPlaces(2) },
      });

      await tx.refundAllocation.create({
        data: { refundId: pre.id, invoiceId: pre.invoiceId, amount },
      });

      if (pre.counterSessionId) {
        await receptionSessionsService.recordCashOrDigitalMovement(tx, {
          organizationId: auth.organizationId,
          sessionId: pre.counterSessionId,
          mode: pre.refundMethod === 'WAIVER' ? 'OTHER_APPROVED_MODE' : (pre.refundMethod as never),
          kind: 'REFUND',
          amount,
          referenceType: 'Refund',
          referenceId: pre.id,
          recordedBy: auth.userId,
          remarks: `Refund ${pre.refundNumber}`,
        });
      }

      if (pre.payment.appointmentId) {
        await tx.appointment.updateMany({
          where: { id: pre.payment.appointmentId },
          data: { paymentStatusProjection: nextPayStatus },
        });
      }

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'REFUND_PROCESSED',
          entityType: 'Refund',
          entityId: pre.id,
          requestId: meta.requestId,
          metadata: { refundNumber: pre.refundNumber, amount: formatMoney(amount), providerRefundId },
        },
        tx,
      );

      return updated;
    });
  }
}

export const billingRefundsService = new BillingRefundsService();
