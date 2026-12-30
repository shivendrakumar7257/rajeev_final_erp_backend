import crypto from 'node:crypto';
import type { CommercePayerType, CommercePaymentPurpose, Prisma } from '@prisma/client';
import PDFDocument from 'pdfkit';
import { prisma } from '../../config/database.js';
import { ApiError } from '../../utils/apiError.js';
import { amountToIndianWords } from '../billing-management/billing.constants.js';
import { paymentGateway } from '../billing-management/payment-gateway.provider.js';
import type { PrismaDbClient } from '../audit/audit.repository.js';
import {
  formatMoney,
  money,
  nextCommerceNumber,
  toDecimal,
  toPaise,
} from './website-hub.constants.js';

export interface CreateCommerceInvoiceInput {
  organizationId: string;
  websiteId: string;
  paymentPurpose: CommercePaymentPurpose;
  referenceType: 'STORE_ORDER' | 'ACADEMY_PURCHASE';
  referenceId: string;
  payerType: CommercePayerType;
  payerId?: string | null;
  payerName: string;
  payerEmail?: string | null;
  payerPhone?: string | null;
  billingAddressSnapshot?: Record<string, unknown> | null;
  subtotal: Prisma.Decimal;
  discountTotal?: Prisma.Decimal;
  shippingTotal?: Prisma.Decimal;
  taxTotal?: Prisma.Decimal;
  grandTotal: Prisma.Decimal;
  currency?: string;
  prefix?: string;
  items: Array<{
    description: string;
    hsnCode?: string | null;
    quantity: number | Prisma.Decimal;
    unitPrice: Prisma.Decimal;
    discountAmount?: Prisma.Decimal;
    taxRatePercent?: Prisma.Decimal;
    taxAmount?: Prisma.Decimal;
    lineTotal: Prisma.Decimal;
  }>;
}

export class CommerceBillingService {
  /**
   * Creates a commercial invoice inside a caller transaction (or standalone) WITHOUT requiring a hospital Patient.
   * Idempotent by (referenceType, referenceId).
   */
  public async createInvoiceTx(tx: PrismaDbClient, input: CreateCommerceInvoiceInput) {
    const existing = await tx.commerceInvoice.findUnique({
      where: {
        referenceType_referenceId: {
          referenceType: input.referenceType,
          referenceId: input.referenceId,
        },
      },
      include: { items: true },
    });
    if (existing) return existing;

    const invoiceNumber = await nextCommerceNumber(
      tx,
      input.organizationId,
      input.websiteId,
      `INV_${input.paymentPurpose}`,
      input.prefix ?? (input.paymentPurpose === 'ACADEMY_COURSE' ? 'AINV' : 'SINV'),
    );

    return tx.commerceInvoice.create({
      data: {
        organizationId: input.organizationId,
        websiteId: input.websiteId,
        invoiceNumber,
        paymentPurpose: input.paymentPurpose,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        payerType: input.payerType,
        payerId: input.payerId ?? null,
        payerNameSnapshot: input.payerName,
        payerEmailSnapshot: input.payerEmail ?? null,
        payerPhoneSnapshot: input.payerPhone ?? null,
        billingAddressSnapshot: (input.billingAddressSnapshot ?? null) as Prisma.InputJsonValue,
        subtotal: money(input.subtotal),
        discountTotal: money(input.discountTotal ?? 0),
        shippingTotal: money(input.shippingTotal ?? 0),
        taxTotal: money(input.taxTotal ?? 0),
        grandTotal: money(input.grandTotal),
        currency: input.currency ?? 'INR',
        status: 'ISSUED',
        items: {
          create: input.items.map((item) => ({
            description: item.description,
            hsnCode: item.hsnCode ?? null,
            quantity: toDecimal(item.quantity),
            unitPrice: money(item.unitPrice),
            discountAmount: money(item.discountAmount ?? 0),
            taxRatePercent: toDecimal(item.taxRatePercent ?? 0),
            taxAmount: money(item.taxAmount ?? 0),
            lineTotal: money(item.lineTotal),
          })),
        },
      },
      include: { items: true },
    });
  }

  /**
   * Creates a Razorpay gateway order reusing Phase 20 PaymentGatewayRegistry.
   * Strictly binds order to (organizationId, websiteId, paymentPurpose, referenceId).
   */
  public async createGatewayOrder(params: {
    organizationId: string;
    websiteId: string;
    paymentPurpose: CommercePaymentPurpose;
    invoiceId: string;
    referenceType: 'STORE_ORDER' | 'ACADEMY_PURCHASE';
    referenceId: string;
  }) {
    const invoice = await prisma.commerceInvoice.findFirst({
      where: {
        id: params.invoiceId,
        organizationId: params.organizationId,
        websiteId: params.websiteId,
        paymentPurpose: params.paymentPurpose,
      },
    });
    if (!invoice) {
      throw ApiError.notFound('Commerce invoice not found for this website', 'COMMERCE_INVOICE_NOT_FOUND');
    }
    if (invoice.status === 'PAID') {
      throw ApiError.conflict('Invoice is already paid', 'INVOICE_ALREADY_PAID');
    }

    const amountPaise = toPaise(invoice.grandTotal);
    if (amountPaise <= 0) {
      throw ApiError.badRequest('Gateway order amount must be greater than zero', 'INVALID_PAYMENT_AMOUNT');
    }

    const receiptRef = `${params.paymentPurpose.slice(0, 3)}-${invoice.invoiceNumber}`.slice(0, 40);
    const providerOrder = await paymentGateway.active.createOrder({
      amountPaise,
      currency: invoice.currency,
      receipt: receiptRef,
      notes: {
        websiteId: params.websiteId,
        paymentPurpose: params.paymentPurpose,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        invoiceNumber: invoice.invoiceNumber,
      },
    });

    const record = await prisma.commercePaymentGatewayOrder.create({
      data: {
        organizationId: params.organizationId,
        websiteId: params.websiteId,
        paymentPurpose: params.paymentPurpose,
        invoiceId: invoice.id,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        provider: paymentGateway.active.providerName,
        providerOrderId: providerOrder.providerOrderId,
        expectedAmount: invoice.grandTotal,
        amountPaise,
        currency: invoice.currency,
        receiptRef,
        status: 'CREATED',
        providerMetadata: (providerOrder.rawMeta ?? {}) as Prisma.InputJsonValue,
      },
    });

    return {
      gatewayOrderId: record.id,
      provider: record.provider,
      providerOrderId: record.providerOrderId,
      amount: formatMoney(record.expectedAmount),
      amountPaise: record.amountPaise,
      currency: record.currency,
      keyId: paymentGateway.active.keyIdPublic,
      invoiceNumber: invoice.invoiceNumber,
    };
  }

  /**
   * Verifies checkout signature & provider payment details, enforces website + paymentPurpose isolation,
   * and atomically records ONE verified CommercePayment (idempotent against replay/duplicates).
   */
  public async verifyAndRecordPayment(params: {
    organizationId: string;
    websiteId: string;
    paymentPurpose: CommercePaymentPurpose;
    providerOrderId: string;
    providerPaymentId: string;
    signature: string;
    skipSignatureForWebhook?: boolean;
  }) {
    const gwOrder = await prisma.commercePaymentGatewayOrder.findUnique({
      where: { providerOrderId: params.providerOrderId },
      include: { invoice: true },
    });
    if (!gwOrder) {
      throw ApiError.notFound('Payment gateway order not found', 'PAYMENT_ORDER_NOT_FOUND');
    }

    // Strict cross-website & payment-purpose isolation
    if (
      gwOrder.organizationId !== params.organizationId ||
      gwOrder.websiteId !== params.websiteId ||
      gwOrder.paymentPurpose !== params.paymentPurpose
    ) {
      throw ApiError.forbidden(
        'Cross-website or cross-purpose payment allocation is forbidden',
        'PAYMENT_CONTEXT_MISMATCH',
      );
    }

    if (!params.skipSignatureForWebhook) {
      const sigValid = paymentGateway.active.verifyCheckoutSignature({
        orderId: params.providerOrderId,
        paymentId: params.providerPaymentId,
        signature: params.signature,
      });
      if (!sigValid) {
        throw ApiError.badRequest('Invalid payment signature', 'INVALID_PAYMENT_SIGNATURE');
      }
    }

    const providerDetails = await paymentGateway.active.fetchPayment(params.providerPaymentId);
    if (
      providerDetails.providerOrderId !== params.providerOrderId ||
      providerDetails.amountPaise !== gwOrder.amountPaise ||
      providerDetails.currency !== gwOrder.currency ||
      !['authorized', 'captured'].includes(providerDetails.status)
    ) {
      throw ApiError.badRequest('Provider payment details do not match order', 'PAYMENT_VERIFICATION_FAILED');
    }

    return prisma.$transaction(async (tx) => {
      // Idempotency check by (provider, providerPaymentId)
      const existing = await tx.commercePayment.findUnique({
        where: {
          provider_providerPaymentId: {
            provider: gwOrder.provider,
            providerPaymentId: params.providerPaymentId,
          },
        },
      });
      if (existing) {
        return {
          payment: existing,
          invoice: gwOrder.invoice,
          gatewayOrder: gwOrder,
          idempotentReplay: true,
        };
      }

      const payment = await tx.commercePayment.create({
        data: {
          organizationId: gwOrder.organizationId,
          websiteId: gwOrder.websiteId,
          paymentPurpose: gwOrder.paymentPurpose,
          invoiceId: gwOrder.invoiceId,
          referenceType: gwOrder.referenceType,
          referenceId: gwOrder.referenceId,
          payerType: gwOrder.invoice.payerType,
          payerId: gwOrder.invoice.payerId,
          idempotencyKey: `gw:${gwOrder.provider}:${params.providerPaymentId}`,
          paymentMode: 'RAZORPAY',
          provider: gwOrder.provider,
          providerOrderId: gwOrder.providerOrderId,
          providerPaymentId: params.providerPaymentId,
          amount: gwOrder.expectedAmount,
          currency: gwOrder.currency,
          status: 'VERIFIED',
          verificationStatus: 'GATEWAY_VERIFIED',
          paidAt: new Date(),
        },
      });

      await tx.commercePaymentGatewayOrder.update({
        where: { id: gwOrder.id },
        data: { status: 'PAID', version: { increment: 1 } },
      });

      const updatedInvoice = await tx.commerceInvoice.update({
        where: { id: gwOrder.invoiceId },
        data: {
          paidAmount: gwOrder.expectedAmount,
          status: 'PAID',
          version: { increment: 1 },
        },
      });

      return {
        payment,
        invoice: updatedInvoice,
        gatewayOrder: gwOrder,
        idempotentReplay: false,
      };
    });
  }

  /**
   * Process a refund safely with row-level lock preventing excess refunds.
   */
  public async processRefund(params: {
    organizationId: string;
    websiteId: string;
    paymentId: string;
    requestedAmount: string | number;
    reason: string;
    idempotencyKey: string;
    actorId?: string | null;
    autoApproveAndProcess?: boolean;
  }) {
    const existing = await prisma.commerceRefund.findUnique({
      where: { websiteId_idempotencyKey: { websiteId: params.websiteId, idempotencyKey: params.idempotencyKey } },
    });
    if (existing) return { refund: existing, idempotentReplay: true };

    const amount = money(params.requestedAmount);
    if (amount.lte(0)) {
      throw ApiError.validation([{ field: 'requestedAmount', message: 'Refund amount must be positive' }]);
    }

    return prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "commerce_payments"
        WHERE "id" = ${params.paymentId}::uuid
          AND "organization_id" = ${params.organizationId}::uuid
          AND "website_id" = ${params.websiteId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) {
        throw ApiError.notFound('Payment not found for this website', 'PAYMENT_NOT_FOUND');
      }

      const payment = await tx.commercePayment.findUniqueOrThrow({ where: { id: params.paymentId } });
      const refundable = payment.amount.sub(payment.refundedAmount).toDecimalPlaces(2);
      if (amount.gt(refundable)) {
        throw ApiError.conflict(
          `Refund amount (${formatMoney(amount)}) exceeds refundable balance (${formatMoney(refundable)})`,
          'EXCESS_REFUND_NOT_ALLOWED',
        );
      }

      const refundNumber = await nextCommerceNumber(tx, params.organizationId, params.websiteId, 'REFUND', 'CREF');

      let providerRefundId: string | null = null;
      let status: 'PENDING_APPROVAL' | 'PROCESSED' = 'PENDING_APPROVAL';
      let processedAt: Date | null = null;

      if (params.autoApproveAndProcess) {
        if (payment.paymentMode === 'RAZORPAY' && payment.providerPaymentId) {
          const r = await paymentGateway.active.createRefund({
            providerPaymentId: payment.providerPaymentId,
            amountPaise: toPaise(amount),
            notes: { refundNumber, reason: params.reason.slice(0, 120) },
          });
          providerRefundId = r.providerRefundId;
        } else {
          providerRefundId = `MANREF-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
        }
        status = 'PROCESSED';
        processedAt = new Date();
      }

      const refund = await tx.commerceRefund.create({
        data: {
          organizationId: params.organizationId,
          websiteId: params.websiteId,
          paymentPurpose: payment.paymentPurpose,
          refundNumber,
          paymentId: payment.id,
          invoiceId: payment.invoiceId,
          referenceType: payment.referenceType,
          referenceId: payment.referenceId,
          requestedAmount: amount,
          approvedAmount: status === 'PROCESSED' ? amount : null,
          currency: payment.currency,
          reason: params.reason.trim(),
          status,
          provider: payment.provider,
          providerRefundId,
          idempotencyKey: params.idempotencyKey,
          requestedBy: params.actorId ?? null,
          approvedBy: status === 'PROCESSED' ? (params.actorId ?? null) : null,
          processedBy: status === 'PROCESSED' ? (params.actorId ?? null) : null,
          processedAt,
        },
      });

      if (status === 'PROCESSED') {
        const newRefunded = payment.refundedAmount.add(amount).toDecimalPlaces(2);
        const fullRefund = newRefunded.gte(payment.amount);
        await tx.commercePayment.update({
          where: { id: payment.id },
          data: {
            refundedAmount: newRefunded,
            status: fullRefund ? 'REFUNDED' : 'VERIFIED',
            version: { increment: 1 },
          },
        });
        await tx.commerceInvoice.update({
          where: { id: payment.invoiceId },
          data: {
            refundedAmount: { increment: amount },
            status: fullRefund ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
            version: { increment: 1 },
          },
        });
      }

      return { refund, idempotentReplay: false };
    });
  }

  /**
   * Generates a clean, downloadable PDF invoice buffer for Store Orders & Academy Courses.
   */
  public async generateInvoicePdfBuffer(invoiceId: string, websiteId: string): Promise<{ buffer: Buffer; filename: string }> {
    const invoice = await prisma.commerceInvoice.findFirst({
      where: { id: invoiceId, websiteId },
      include: { items: true, website: true },
    });
    if (!invoice) throw ApiError.notFound('Invoice not found', 'INVOICE_NOT_FOUND');

    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));

    await new Promise<void>((resolve, reject) => {
      doc.on('end', resolve);
      doc.on('error', reject);

      doc.fontSize(18).text(invoice.website.websiteName, { align: 'left' });
      doc.fontSize(10).text(invoice.website.primaryDomain);
      if (invoice.website.supportEmail) doc.text(`Support: ${invoice.website.supportEmail}`);
      doc.moveDown();

      doc.fontSize(14).text(`TAX INVOICE — ${invoice.invoiceNumber}`);
      doc.fontSize(10).text(`Purpose: ${invoice.paymentPurpose}`);
      doc.text(`Issued At: ${invoice.issuedAt.toISOString()}`);
      doc.text(`Status: ${invoice.status}`);
      doc.moveDown();

      doc.text(`Billed To: ${invoice.payerNameSnapshot}`);
      if (invoice.payerEmailSnapshot) doc.text(`Email: ${invoice.payerEmailSnapshot}`);
      if (invoice.payerPhoneSnapshot) doc.text(`Phone: ${invoice.payerPhoneSnapshot}`);
      doc.moveDown();

      doc.fontSize(11).text('Items:', { underline: true });
      doc.moveDown(0.5);
      for (const item of invoice.items) {
        doc
          .fontSize(10)
          .text(
            `${item.description} | Qty: ${item.quantity.toString()} | Unit: ${invoice.currency} ${formatMoney(item.unitPrice)} | Tax: ${formatMoney(item.taxAmount)} | Total: ${invoice.currency} ${formatMoney(item.lineTotal)}`,
          );
      }

      doc.moveDown();
      doc.fontSize(10).text(`Subtotal: ${invoice.currency} ${formatMoney(invoice.subtotal)}`);
      doc.text(`Discount: ${invoice.currency} ${formatMoney(invoice.discountTotal)}`);
      doc.text(`Shipping: ${invoice.currency} ${formatMoney(invoice.shippingTotal)}`);
      doc.text(`Tax: ${invoice.currency} ${formatMoney(invoice.taxTotal)}`);
      doc.fontSize(12).text(`Grand Total: ${invoice.currency} ${formatMoney(invoice.grandTotal)}`);
      doc.fontSize(9).text(`Amount in Words: ${amountToIndianWords(invoice.grandTotal)}`);
      doc.moveDown();
      doc.fontSize(8).text('This is a computer-generated invoice issued by Dr. Rajeev\'s Abhi Healthcare.');

      doc.end();
    });

    return { buffer: Buffer.concat(chunks), filename: `${invoice.invoiceNumber}.pdf` };
  }
}

export const commerceBillingService = new CommerceBillingService();
