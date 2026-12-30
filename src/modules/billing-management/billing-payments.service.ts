import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { PaymentMode } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import type { AdminAuthorizationContext, RequestAuditMeta } from '../admins/admin.types.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';
import { auditService } from '../audit/audit.service.js';
import { appointmentsService } from '../appointment-management/appointments.service.js';
import { receptionSessionsService } from '../receptionist-management/reception-sessions.service.js';
import { billingAccessService } from './billing-access.service.js';
import {
  formatMoney,
  isPrismaUniqueError,
  maskRef,
  money,
  nextBillingNumber,
  toDecimal,
  toPaise,
} from './billing.constants.js';
import { paymentGateway } from './payment-gateway.provider.js';

export class BillingPaymentsService {
  /**
   * Apply a verified payment allocation to an invoice and update its status & linked appointment.
   * Atomically generates ONE unique PaymentReceipt.
   */
  private async settlePaymentOnInvoiceTx(
    tx: PrismaDbClient,
    params: {
      organizationId: string;
      invoiceId: string;
      paymentId: string;
      amount: Prisma.Decimal;
      mode: PaymentMode;
      externalRef?: string | null;
      receiptPrefix: string;
      timezone: string;
      actorId?: string | null;
      counterSessionId?: string | null;
      autoConfirmAppointment?: boolean;
    },
  ) {
    await tx.$queryRaw`SELECT "id" FROM "billing_invoices" WHERE "id" = ${params.invoiceId}::uuid FOR UPDATE`;
    const inv = await tx.billingInvoice.findUniqueOrThrow({ where: { id: params.invoiceId } });

    if (inv.status === 'VOID' || inv.status === 'CANCELLED') {
      throw ApiError.conflict(`Cannot settle payment on ${inv.status} invoice`, 'INVOICE_NOT_PAYABLE');
    }

    // Prevent accidental overpayment beyond remaining outstanding balance
    if (params.amount.gt(inv.outstandingBalance)) {
      throw ApiError.conflict(
        `Payment amount (${params.amount.toFixed(2)}) exceeds invoice outstanding balance (${inv.outstandingBalance.toFixed(2)})`,
        'OVERPAYMENT_NOT_ALLOWED',
      );
    }

    await tx.paymentAllocation.create({
      data: {
        organizationId: params.organizationId,
        paymentId: params.paymentId,
        invoiceId: inv.id,
        amount: params.amount,
      },
    });

    const newPaid = inv.paidAmountProjection.add(params.amount).toDecimalPlaces(2);
    const newOutstanding = Prisma.Decimal.max(toDecimal(0), inv.grandTotal.sub(newPaid).toDecimalPlaces(2));
    const nextInvStatus = newOutstanding.eq(0) ? 'PAID' : 'PARTIALLY_PAID';

    const updatedInv = await tx.billingInvoice.update({
      where: { id: inv.id },
      data: {
        paidAmountProjection: newPaid,
        outstandingBalance: newOutstanding,
        status: nextInvStatus,
        version: { increment: 1 },
      },
    });

    // Generate unique receipt atomically
    const existingReceipt = await tx.paymentReceipt.findUnique({ where: { paymentId: params.paymentId } });
    const receipt =
      existingReceipt ??
      (await tx.paymentReceipt.create({
        data: {
          organizationId: params.organizationId,
          receiptNumber: await nextBillingNumber(
            tx,
            params.organizationId,
            'RECEIPT',
            params.receiptPrefix,
            params.timezone,
          ),
          paymentId: params.paymentId,
          invoiceId: inv.id,
          amount: params.amount,
          currency: inv.currency,
          paymentMode: params.mode,
          maskedReference: maskRef(params.externalRef),
          issuedBy: params.actorId ?? null,
        },
      }));

    // Update ReceptionCounterSession if linked (strictly separates physical cash vs digital totals!)
    if (params.counterSessionId && params.mode !== 'WAIVER') {
      await receptionSessionsService.recordCashOrDigitalMovement(tx, {
        organizationId: params.organizationId,
        sessionId: params.counterSessionId,
        mode: params.mode as never,
        kind: 'RECEIPT',
        amount: params.amount,
        referenceType: 'Payment',
        referenceId: params.paymentId,
        recordedBy: params.actorId ?? inv.createdBy,
        remarks: `Receipt ${receipt.receiptNumber}`,
      });
    }

    // Update linked appointment payment projection & auto-confirm if policy met
    let appointmentOutcome: { requiresReview: boolean; reviewReason?: string } | null = null;
    if (inv.appointmentId) {
      const paymentProjection = newOutstanding.eq(0) ? 'PAID' : 'PARTIALLY_PAID';
      const appt = await tx.appointment.findUnique({ where: { id: inv.appointmentId } });
      if (appt) {
        const advanceSatisfied =
          appt.advanceRequiredSnapshot.gt(0) && newPaid.gte(appt.advanceRequiredSnapshot);
        const shouldConfirm =
          params.autoConfirmAppointment !== false &&
          (newOutstanding.eq(0) || advanceSatisfied) &&
          ['PENDING_PAYMENT', 'PENDING_CONFIRMATION', 'EXPIRED'].includes(appt.appointmentStatus);

        if (shouldConfirm) {
          const confirmRes = await appointmentsService.confirmAppointmentInternal(tx, {
            organizationId: params.organizationId,
            appointmentId: appt.id,
            actorId: params.actorId,
            confirmationMode: 'AUTO_CONFIRMED',
            paymentProjection,
            reason: `Payment verified (Receipt ${receipt.receiptNumber})`,
          });
          appointmentOutcome = {
            requiresReview: confirmRes.requiresReview,
            reviewReason: confirmRes.reviewReason,
          };
        } else {
          await tx.appointment.update({
            where: { id: appt.id },
            data: { paymentStatusProjection: paymentProjection, version: { increment: 1 } },
          });
        }
      }
    }

    return { invoice: updatedInv, receipt, appointmentOutcome };
  }

  /**
   * Collect physical CASH payment at reception counter.
   */
  public async collectCashPayment(
    auth: AdminAuthorizationContext,
    input: {
      invoiceId: string;
      amount: string | number;
      counterSessionId?: string;
      idempotencyKey: string;
      isAdvance?: boolean;
      remarks?: string;
    },
    meta: RequestAuditMeta,
  ) {
    const config = await billingAccessService.requireConfiguration(auth.organizationId);
    const invPre = await prisma.billingInvoice.findFirst({
      where: { id: input.invoiceId, organizationId: auth.organizationId },
    });
    if (!invPre) throw ApiError.notFound('Invoice not found', 'INVOICE_NOT_FOUND');
    await billingAccessService.assertCapability(auth, 'BILLING_PAYMENT_COLLECT', 'WRITE', invPre.branchId);

    const existing = await prisma.payment.findUnique({
      where: { organizationId_idempotencyKey: { organizationId: auth.organizationId, idempotencyKey: input.idempotencyKey } },
      include: { receipts: true },
    });
    if (existing) return { payment: existing, receipt: existing.receipts[0] ?? null, idempotentReplay: true };

    const amount = money(input.amount);
    if (amount.lte(0)) {
      throw ApiError.validation([{ field: 'amount', message: 'Payment amount must be greater than zero' }]);
    }

    return prisma.$transaction(async (tx) => {
      const payment = await tx.payment.create({
        data: {
          organizationId: auth.organizationId,
          branchId: invPre.branchId,
          patientId: invPre.patientId,
          appointmentId: invPre.appointmentId,
          counterSessionId: input.counterSessionId ?? null,
          idempotencyKey: input.idempotencyKey,
          paymentMode: 'CASH',
          provider: 'MANUAL',
          amount,
          currency: invPre.currency,
          status: 'VERIFIED',
          verificationStatus: 'MANUAL_VERIFIED',
          isAdvance: input.isAdvance ?? false,
          paidAt: new Date(),
          receivedBy: auth.userId,
          verifiedBy: auth.userId,
          verifiedAt: new Date(),
          remarks: input.remarks?.trim() ?? null,
        },
      });

      const settled = await this.settlePaymentOnInvoiceTx(tx, {
        organizationId: auth.organizationId,
        invoiceId: invPre.id,
        paymentId: payment.id,
        amount,
        mode: 'CASH',
        receiptPrefix: config.receiptPrefix,
        timezone: config.defaultTimezone,
        actorId: auth.userId,
        counterSessionId: input.counterSessionId,
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PAYMENT_CASH_COLLECTED',
          entityType: 'Payment',
          entityId: payment.id,
          requestId: meta.requestId,
          metadata: { amount: formatMoney(amount), receiptNumber: settled.receipt.receiptNumber },
        },
        tx,
      );

      return {
        payment: { ...payment, amount: formatMoney(payment.amount), refundedAmount: formatMoney(payment.refundedAmount) },
        receipt: { ...settled.receipt, amount: formatMoney(settled.receipt.amount) },
        invoice: {
          ...settled.invoice,
          subtotal: formatMoney(settled.invoice.subtotal),
          discountTotal: formatMoney(settled.invoice.discountTotal),
          taxTotal: formatMoney(settled.invoice.taxTotal),
          grandTotal: formatMoney(settled.invoice.grandTotal),
          paidAmountProjection: formatMoney(settled.invoice.paidAmountProjection),
          refundedAmountProjection: formatMoney(settled.invoice.refundedAmountProjection),
          outstandingBalance: formatMoney(settled.invoice.outstandingBalance),
        },
        appointmentOutcome: settled.appointmentOutcome,
      };
    });
  }

  /**
   * Record manual UPI / Card / Bank Transfer payment.
   * NEVER marks manually entered UPI references as GATEWAY_VERIFIED!
   */
  public async recordManualPayment(
    auth: AdminAuthorizationContext,
    input: {
      invoiceId: string;
      amount: string | number;
      paymentMode: 'UPI' | 'CARD' | 'NET_BANKING' | 'BANK_TRANSFER' | 'OTHER_APPROVED_MODE';
      externalReference?: string;
      counterSessionId?: string;
      idempotencyKey: string;
      isAdvance?: boolean;
      remarks?: string;
    },
    meta: RequestAuditMeta,
  ) {
    const config = await billingAccessService.requireConfiguration(auth.organizationId);
    const invPre = await prisma.billingInvoice.findFirst({
      where: { id: input.invoiceId, organizationId: auth.organizationId },
    });
    if (!invPre) throw ApiError.notFound('Invoice not found', 'INVOICE_NOT_FOUND');
    await billingAccessService.assertCapability(auth, 'BILLING_PAYMENT_COLLECT', 'WRITE', invPre.branchId);

    const existing = await prisma.payment.findUnique({
      where: { organizationId_idempotencyKey: { organizationId: auth.organizationId, idempotencyKey: input.idempotencyKey } },
      include: { receipts: true },
    });
    if (existing) return { payment: existing, receipt: existing.receipts[0] ?? null, idempotentReplay: true };

    const amount = money(input.amount);
    if (amount.lte(0)) throw ApiError.validation([{ field: 'amount', message: 'Amount must be > 0' }]);

    return prisma.$transaction(async (tx) => {
      const payment = await tx.payment.create({
        data: {
          organizationId: auth.organizationId,
          branchId: invPre.branchId,
          patientId: invPre.patientId,
          appointmentId: invPre.appointmentId,
          counterSessionId: input.counterSessionId ?? null,
          idempotencyKey: input.idempotencyKey,
          paymentMode: input.paymentMode,
          provider: 'MANUAL',
          externalReference: input.externalReference?.trim() ?? null,
          amount,
          currency: invPre.currency,
          status: 'VERIFIED',
          verificationStatus: 'MANUAL_VERIFIED', // Explicitly distinct from GATEWAY_VERIFIED!
          isAdvance: input.isAdvance ?? false,
          paidAt: new Date(),
          receivedBy: auth.userId,
          verifiedBy: auth.userId,
          verifiedAt: new Date(),
          remarks: input.remarks?.trim() ?? null,
        },
      });

      const settled = await this.settlePaymentOnInvoiceTx(tx, {
        organizationId: auth.organizationId,
        invoiceId: invPre.id,
        paymentId: payment.id,
        amount,
        mode: input.paymentMode,
        externalRef: input.externalReference,
        receiptPrefix: config.receiptPrefix,
        timezone: config.defaultTimezone,
        actorId: auth.userId,
        counterSessionId: input.counterSessionId,
      });

      await auditService.record(
        {
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PAYMENT_MANUAL_RECORDED',
          entityType: 'Payment',
          entityId: payment.id,
          requestId: meta.requestId,
          metadata: { mode: input.paymentMode, amount: formatMoney(amount) },
        },
        tx,
      );

      return {
        payment: { ...payment, amount: formatMoney(payment.amount), refundedAmount: formatMoney(payment.refundedAmount) },
        receipt: { ...settled.receipt, amount: formatMoney(settled.receipt.amount) },
        invoice: {
          ...settled.invoice,
          subtotal: formatMoney(settled.invoice.subtotal),
          discountTotal: formatMoney(settled.invoice.discountTotal),
          taxTotal: formatMoney(settled.invoice.taxTotal),
          grandTotal: formatMoney(settled.invoice.grandTotal),
          paidAmountProjection: formatMoney(settled.invoice.paidAmountProjection),
          refundedAmountProjection: formatMoney(settled.invoice.refundedAmountProjection),
          outstandingBalance: formatMoney(settled.invoice.outstandingBalance),
        },
        appointmentOutcome: settled.appointmentOutcome,
      };
    });
  }

  /**
   * Create Razorpay order outside database transaction (never holds DB lock during external call!).
   */
  public async createGatewayOrder(
    auth: AdminAuthorizationContext | null,
    organizationId: string,
    input: { invoiceId: string; amountOverride?: string | number; bookingIntentId?: string },
    meta: RequestAuditMeta,
  ) {
    const inv = await prisma.billingInvoice.findFirst({
      where: { id: input.invoiceId, organizationId },
    });
    if (!inv) throw ApiError.notFound('Invoice not found', 'INVOICE_NOT_FOUND');
    if (auth) {
      await billingAccessService.assertCapability(auth, 'BILLING_PAYMENT_COLLECT', 'WRITE', inv.branchId);
    }

    const expectedAmount =
      input.amountOverride !== undefined
        ? Prisma.Decimal.min(inv.outstandingBalance, money(input.amountOverride))
        : inv.outstandingBalance;
    if (expectedAmount.lte(0)) {
      throw ApiError.conflict('Invoice has no remaining payable balance', 'INVOICE_ALREADY_PAID');
    }

    const amountPaise = toPaise(expectedAmount);
    const receiptRef = inv.invoiceNumber;

    // External API call strictly OUTSIDE database transaction
    const gwOrder = await paymentGateway.active.createOrder({
      amountPaise,
      currency: inv.currency,
      receipt: receiptRef,
      notes: {
        organizationId,
        invoiceId: inv.id,
        ...(inv.appointmentId ? { appointmentId: inv.appointmentId } : {}),
      },
    });

    const record = await prisma.paymentGatewayOrder.create({
      data: {
        organizationId,
        invoiceId: inv.id,
        appointmentId: inv.appointmentId,
        bookingIntentId: input.bookingIntentId ?? null,
        provider: paymentGateway.active.providerName,
        providerOrderId: gwOrder.providerOrderId,
        expectedAmount,
        amountPaise: gwOrder.amountPaise,
        currency: gwOrder.currency,
        receiptRef,
        status: 'CREATED',
        createdBy: auth?.userId ?? null,
      },
    });

    await auditService.record({
      organizationId,
      actorId: auth?.userId ?? null,
      action: 'PAYMENT_GATEWAY_ORDER_CREATED',
      entityType: 'PaymentGatewayOrder',
      entityId: record.id,
      requestId: meta.requestId,
      metadata: { providerOrderId: record.providerOrderId, amountPaise },
    });

    return {
      orderId: record.id,
      providerOrderId: record.providerOrderId,
      provider: record.provider,
      keyId: paymentGateway.active.keyIdPublic, // Public Key ID ONLY — never secret!
      amount: formatMoney(expectedAmount),
      amountPaise,
      currency: record.currency,
      invoiceId: inv.id,
    };
  }

  /**
   * Verify checkout callback signature + fetch authoritative provider status + settle atomically.
   */
  public async verifyAndSettleGatewayPayment(
    organizationId: string,
    input: { orderId: string; paymentId: string; signature: string },
    actorId: string | null,
    meta: RequestAuditMeta,
  ) {
    const order = await prisma.paymentGatewayOrder.findFirst({
      where: { providerOrderId: input.orderId, organizationId },
      include: { invoice: true },
    });
    if (!order) throw ApiError.notFound('Gateway order not found in organization', 'ORDER_NOT_FOUND');

    const sigValid = paymentGateway.active.verifyCheckoutSignature({
      orderId: input.orderId,
      paymentId: input.paymentId,
      signature: input.signature,
    });
    if (!sigValid) {
      throw ApiError.badRequest('Invalid payment gateway signature', 'INVALID_PAYMENT_SIGNATURE');
    }

    // Fetch authoritative status from provider OUTSIDE DB transaction
    const providerPay = await paymentGateway.active.fetchPayment(input.paymentId);
    if (providerPay.providerOrderId !== order.providerOrderId) {
      throw ApiError.badRequest('Provider payment does not belong to the specified order', 'ORDER_MISMATCH');
    }
    if (providerPay.currency.toUpperCase() !== order.currency.toUpperCase()) {
      throw ApiError.badRequest('Payment currency mismatch', 'CURRENCY_MISMATCH');
    }
    if (providerPay.amountPaise !== order.amountPaise) {
      throw ApiError.badRequest('Payment amount mismatch', 'AMOUNT_MISMATCH');
    }
    if (providerPay.status !== 'captured') {
      throw ApiError.conflict(
        `Payment is not captured yet (status: ${providerPay.status}). Authorized-only payments are not settled until captured.`,
        'PAYMENT_NOT_CAPTURED',
      );
    }

    return this.settleCapturedGatewayPayment(order.id, providerPay.providerPaymentId, 'GATEWAY_VERIFY', actorId, meta);
  }

  /**
   * Idempotent settlement helper shared by checkout verification and Razorpay webhooks.
   * Guarantees duplicate events NEVER create duplicate payments, receipts, or confirmations.
   */
  public async settleCapturedGatewayPayment(
    gatewayOrderDbId: string,
    providerPaymentId: string,
    source: string,
    actorId: string | null,
    meta: RequestAuditMeta,
  ) {
    return prisma.$transaction(async (tx) => {
      const order = await tx.paymentGatewayOrder.findUniqueOrThrow({
        where: { id: gatewayOrderDbId },
        include: { invoice: true },
      });
      const config = await billingAccessService.requireConfiguration(order.organizationId, tx);

      // Idempotency check by unique (provider, providerPaymentId)
      const existing = await tx.payment.findFirst({
        where: { provider: order.provider, providerPaymentId },
        include: { receipts: true },
      });
      if (existing) {
        return {
          settled: true,
          idempotentReplay: true,
          payment: existing,
          receipt: existing.receipts[0] ?? null,
        };
      }

      const payment = await tx.payment.create({
        data: {
          organizationId: order.organizationId,
          branchId: order.invoice.branchId,
          patientId: order.invoice.patientId,
          appointmentId: order.appointmentId,
          idempotencyKey: `gw:${order.provider}:${providerPaymentId}`,
          paymentMode: 'RAZORPAY',
          provider: order.provider,
          providerOrderId: order.providerOrderId,
          providerPaymentId,
          providerStatus: 'captured',
          externalReference: providerPaymentId,
          amount: order.expectedAmount,
          currency: order.currency,
          status: 'VERIFIED',
          verificationStatus: 'GATEWAY_VERIFIED',
          paidAt: new Date(),
          receivedBy: actorId,
          verifiedBy: actorId,
          verifiedAt: new Date(),
        },
      });

      await tx.paymentGatewayOrder.update({
        where: { id: order.id },
        data: { status: 'PAID', version: { increment: 1 } },
      });

      const settled = await this.settlePaymentOnInvoiceTx(tx, {
        organizationId: order.organizationId,
        invoiceId: order.invoiceId,
        paymentId: payment.id,
        amount: order.expectedAmount,
        mode: 'RAZORPAY',
        externalRef: providerPaymentId,
        receiptPrefix: config.receiptPrefix,
        timezone: config.defaultTimezone,
        actorId,
      });

      await auditService.record(
        {
          organizationId: order.organizationId,
          actorId,
          action: 'PAYMENT_GATEWAY_VERIFIED',
          entityType: 'Payment',
          entityId: payment.id,
          requestId: meta.requestId,
          metadata: {
            source,
            providerOrderId: order.providerOrderId,
            receiptNumber: settled.receipt.receiptNumber,
            appointmentRequiresReview: settled.appointmentOutcome?.requiresReview ?? false,
          },
        },
        tx,
      );

      return {
        settled: true,
        idempotentReplay: false,
        payment,
        receipt: settled.receipt,
        invoice: settled.invoice,
        appointmentOutcome: settled.appointmentOutcome,
      };
    });
  }

  /**
   * Process Razorpay webhook using EXACT raw body signature verification + durable deduplication.
   */
  public async processRazorpayWebhook(
    rawBody: string,
    signature: string,
    eventIdHeader: string | undefined,
    meta: RequestAuditMeta,
  ) {
    if (!paymentGateway.active.verifyWebhookSignature(rawBody, signature)) {
      throw ApiError.badRequest('Invalid Razorpay webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
    }

    const payload = JSON.parse(rawBody) as {
      event?: string;
      payload?: {
        payment?: { entity?: { id?: string; order_id?: string; status?: string; amount?: number; currency?: string } };
        order?: { entity?: { id?: string; status?: string } };
        refund?: { entity?: { id?: string; payment_id?: string; status?: string } };
      };
    };

    const eventType = payload.event ?? 'unknown';
    const payEntity = payload.payload?.payment?.entity;
    const refundEntity = payload.payload?.refund?.entity;
    const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');
    const eventId = eventIdHeader?.trim() || `${eventType}:${payEntity?.id ?? refundEntity?.id ?? payloadHash.slice(0, 16)}`;

    // Durable event deduplication!
    let gwEvent;
    try {
      gwEvent = await prisma.paymentGatewayEvent.create({
        data: {
          provider: paymentGateway.active.providerName,
          eventId,
          eventType,
          providerOrderId: payEntity?.order_id ?? payload.payload?.order?.entity?.id ?? null,
          providerPaymentId: payEntity?.id ?? refundEntity?.payment_id ?? null,
          payloadHash,
          redactedPayload: {
            event: eventType,
            orderId: payEntity?.order_id ?? null,
            paymentId: payEntity?.id ?? null,
            status: payEntity?.status ?? refundEntity?.status ?? null,
          },
          processingStatus: 'RECEIVED',
        },
      });
    } catch (err) {
      if (isPrismaUniqueError(err)) {
        return { accepted: true, duplicate: true, eventId };
      }
      throw err;
    }

    if ((eventType === 'payment.captured' || eventType === 'order.paid') && payEntity?.order_id && payEntity?.id) {
      const order = await prisma.paymentGatewayOrder.findUnique({
        where: { providerOrderId: payEntity.order_id },
      });
      if (order) {
        await this.settleCapturedGatewayPayment(order.id, payEntity.id, `WEBHOOK:${eventType}`, null, meta);
        await prisma.paymentGatewayEvent.update({
          where: { id: gwEvent.id },
          data: { organizationId: order.organizationId, processingStatus: 'PROCESSED', processedAt: new Date() },
        });
        return { accepted: true, duplicate: false, eventId, processed: true };
      }
    }

    if (eventType === 'refund.processed' && refundEntity?.id) {
      await prisma.refund.updateMany({
        where: { providerRefundId: refundEntity.id },
        data: { status: 'PROCESSED', processedAt: new Date() },
      });
      await prisma.paymentGatewayEvent.update({
        where: { id: gwEvent.id },
        data: { processingStatus: 'PROCESSED', processedAt: new Date() },
      });
      return { accepted: true, duplicate: false, eventId, processed: true };
    }

    await prisma.paymentGatewayEvent.update({
      where: { id: gwEvent.id },
      data: { processingStatus: 'IGNORED', processedAt: new Date() },
    });
    return { accepted: true, duplicate: false, eventId, processed: false };
  }
}

export const billingPaymentsService = new BillingPaymentsService();
