import type { BillingCapability } from '@prisma/client';
import type { Request, Router } from 'express';
import { Router as ExpressRouter } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { validate } from '../../middlewares/validate.js';
import { ApiError } from '../../utils/apiError.js';
import { sendSuccess } from '../../utils/response.js';
import { requireOnboardedUser } from '../access/authorization.service.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody, getValidatedQuery } from '../doctor-management/doctor.helpers.js';
import { billingAccessService } from './billing-access.service.js';
import { billingInvoicesService } from './billing-invoices.service.js';
import { billingPaymentsService } from './billing-payments.service.js';
import { generateInvoicePdf, generateReceiptPdf } from './billing-pdf.service.js';
import { billingRefundsService } from './billing-refunds.service.js';
import { billingReportsService } from './billing-reports.service.js';
import { ALL_BILLING_CAPABILITIES, formatDateOnly, formatMoney, isValidIsoCalendarDate } from './billing.constants.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');
const capEnum = z.enum(ALL_BILLING_CAPABILITIES as unknown as [BillingCapability, ...BillingCapability[]]);

export function mountBillingRoutes(apiRouter: Router): void {
  // 1. Billing Config, Fee Preview, Discounts, Reconciliation, Reports
  const billingRouter = ExpressRouter();
  billingRouter.use(authenticate, requireOnboardedUser);

  billingRouter.get('/configuration', async (req, res, next) => {
    try {
      const cfg = await billingAccessService.getConfiguration(getAuth(req).organizationId);
      sendSuccess(res, 200, 'Billing configuration fetched', { configured: Boolean(cfg), configuration: cfg });
    } catch (err) {
      next(err);
    }
  });

  billingRouter.put(
    '/configuration',
    validate({
      body: z.object({
        erpModuleId: z.string().uuid(),
        invoicePrefix: z.string().min(2).max(12).optional(),
        receiptPrefix: z.string().min(2).max(12).optional(),
        refundPrefix: z.string().min(2).max(12).optional(),
        creditNotePrefix: z.string().min(2).max(12).optional(),
        financialYearStartMonth: z.number().int().min(1).max(12).optional(),
        currency: z.string().length(3).optional(),
        organizationLegalName: z.string().max(200).optional(),
        billingAddress: z.string().max(500).optional(),
        gstRegistrationNumber: z.string().max(30).optional(),
        receiptFooter: z.string().max(500).optional(),
        invoiceTerms: z.string().max(1000).optional(),
        allowPartialPayments: z.boolean().optional(),
        allowAdvancePayments: z.boolean().optional(),
        autoIssueOnBooking: z.boolean().optional(),
        discountApprovalThreshold: z.union([z.string(), z.number()]).optional(),
        refundApprovalThreshold: z.union([z.string(), z.number()]).optional(),
        maxSelfDiscountPercent: z.union([z.string(), z.number()]).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const cfg = await billingAccessService.configureModule(
          getAuth(req),
          getValidatedBody(req, res),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 200, 'Billing configuration updated', cfg);
      } catch (err) {
        next(err);
      }
    },
  );

  billingRouter.post(
    '/permissions/grants',
    validate({
      body: z.object({
        userId: z.string().uuid(),
        branchId: z.string().uuid().nullable().optional(),
        capability: capEnum,
        canRead: z.boolean().default(true),
        canWrite: z.boolean().default(false),
        isDeny: z.boolean().default(false),
        reason: z.string().max(500).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const grant = await billingAccessService.grantCapability(
          getAuth(req),
          getValidatedBody(req, res),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 201, 'Billing capability granted', grant);
      } catch (err) {
        next(err);
      }
    },
  );

  billingRouter.post(
    '/fee-preview',
    validate({
      body: z.object({
        doctorId: z.string().uuid(),
        branchId: z.string().uuid(),
        consultationTypeId: z.string().uuid(),
        consultationMode: z.enum(['IN_CLINIC', 'VIDEO', 'AUDIO', 'HOME_VISIT', 'CHAT', 'FOLLOW_UP_ONLINE']).default('IN_CLINIC'),
        patientId: z.string().uuid().optional(),
        asOfDate: isoDate.optional(),
        discountAmount: z.union([z.string(), z.number()]).optional(),
        additionalCharges: z.union([z.string(), z.number()]).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const data = await billingInvoicesService.previewFee(auth.organizationId, getValidatedBody(req, res));
        sendSuccess(res, 200, 'Consultation fee preview calculated', data);
      } catch (err) {
        next(err);
      }
    },
  );

  billingRouter.post(
    '/discounts',
    validate({
      body: z.object({
        invoiceId: z.string().uuid(),
        discountType: z.enum(['FIXED', 'PERCENTAGE', 'WAIVER', 'FREE_FOLLOW_UP']),
        requestedValue: z.union([z.string(), z.number()]),
        reason: z.string().min(3).max(500),
      }),
    }),
    async (req, res, next) => {
      try {
        const disc = await billingInvoicesService.requestDiscount(
          getAuth(req),
          getValidatedBody(req, res),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 201, 'Discount request submitted', disc);
      } catch (err) {
        next(err);
      }
    },
  );

  billingRouter.post(
    '/discounts/:id/approve',
    validate({ params: z.object({ id: z.string().uuid() }) }),
    async (req, res, next) => {
      try {
        const inv = await billingInvoicesService.approveDiscount(
          getAuth(req),
          getParam(req, 'id'),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 200, 'Discount approved and applied', inv);
      } catch (err) {
        next(err);
      }
    },
  );

  billingRouter.get('/reconciliation', async (req, res, next) => {
    try {
      const auth = getAuth(req);
      await billingAccessService.assertCapability(auth, 'BILLING_RECONCILE', 'READ');
      const runs = await prisma.paymentReconciliation.findMany({
        where: { organizationId: auth.organizationId },
        orderBy: { startedAt: 'desc' },
        take: 30,
      });
      sendSuccess(res, 200, 'Reconciliation runs fetched', { runs });
    } catch (err) {
      next(err);
    }
  });

  billingRouter.post('/reconciliation/run', async (req, res, next) => {
    try {
      const run = await billingReportsService.runReconciliation(getAuth(req));
      sendSuccess(res, 200, 'Reconciliation run completed', run);
    } catch (err) {
      next(err);
    }
  });

  billingRouter.get(
    '/reports',
    validate({
      query: z.object({
        fromDate: isoDate.optional(),
        toDate: isoDate.optional(),
        branchId: z.string().uuid().optional(),
        doctorId: z.string().uuid().optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const report = await billingReportsService.getFinancialReport(getAuth(req), getValidatedQuery(res));
        sendSuccess(res, 200, 'Billing report generated', report);
      } catch (err) {
        next(err);
      }
    },
  );

  apiRouter.use('/billing', billingRouter);

  // 2. Invoices Router
  const invRouter = ExpressRouter();
  invRouter.use(authenticate, requireOnboardedUser);

  invRouter.post(
    '/',
    validate({
      body: z.object({
        branchId: z.string().uuid(),
        patientId: z.string().uuid(),
        appointmentId: z.string().uuid().optional(),
        doctorId: z.string().uuid().optional(),
        items: z
          .array(
            z.object({
              serviceType: z.string().max(40).optional(),
              serviceRefId: z.string().max(100).optional(),
              description: z.string().min(2).max(240),
              quantity: z.number().positive().optional(),
              unitPrice: z.union([z.string(), z.number()]),
              discountAmount: z.union([z.string(), z.number()]).optional(),
              taxRatePercent: z.union([z.string(), z.number()]).optional(),
            }),
          )
          .optional(),
        autoIssue: z.boolean().optional(),
        idempotencyKey: z.string().min(4).max(120).optional(),
        notes: z.string().max(500).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const inv = await billingInvoicesService.createInvoice(
          auth,
          auth.organizationId,
          getValidatedBody(req, res),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 201, 'Invoice created', inv);
      } catch (err) {
        next(err);
      }
    },
  );

  invRouter.get(
    '/',
    validate({
      query: z.object({
        branchId: z.string().uuid().optional(),
        patientId: z.string().uuid().optional(),
        status: z.string().max(40).optional(),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
      }),
    }),
    async (req, res, next) => {
      try {
        const data = await billingInvoicesService.listInvoices(getAuth(req), getValidatedQuery(res));
        sendSuccess(res, 200, 'Invoices fetched', data);
      } catch (err) {
        next(err);
      }
    },
  );

  invRouter.get(
    '/:id',
    validate({ params: z.object({ id: z.string().uuid() }) }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const inv = await prisma.billingInvoice.findFirst({
          where: { id: getParam(req, 'id'), organizationId: auth.organizationId },
          include: { items: true, allocations: true, receipts: true, discounts: true, refunds: true },
        });
        if (!inv) throw ApiError.notFound('Invoice not found', 'INVOICE_NOT_FOUND');
        await billingAccessService.assertCapability(auth, 'BILLING_INVOICE_READ', 'READ', inv.branchId);
        sendSuccess(res, 200, 'Invoice fetched', billingInvoicesService.formatInvoice(inv));
      } catch (err) {
        next(err);
      }
    },
  );

  invRouter.get(
    '/:id/pdf',
    validate({ params: z.object({ id: z.string().uuid() }) }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const inv = await prisma.billingInvoice.findFirst({
          where: { id: getParam(req, 'id'), organizationId: auth.organizationId },
          include: {
            organization: { select: { name: true, gstNumber: true } },
            branch: { select: { branchName: true, branchAddress: true } },
            doctor: { select: { professionalDisplayName: true } },
            items: true,
          },
        });
        if (!inv) throw ApiError.notFound('Invoice not found', 'INVOICE_NOT_FOUND');
        await billingAccessService.assertCapability(auth, 'BILLING_INVOICE_READ', 'READ', inv.branchId);
        const pdf = await generateInvoicePdf({
          organizationName: inv.organization.name,
          branchName: inv.branch.branchName,
          branchAddress: inv.branch.branchAddress,
          gstNumber: inv.organization.gstNumber,
          invoiceNumber: inv.invoiceNumber,
          invoiceDate: formatDateOnly(inv.invoiceDate),
          patientName: inv.patientNameSnapshot,
          uhid: inv.patientUhidSnapshot,
          doctorName: inv.doctor?.professionalDisplayName,
          status: inv.status,
          currency: inv.currency,
          items: inv.items.map((it) => ({
            description: it.description,
            quantity: it.quantity.toFixed(0),
            unitPrice: formatMoney(it.unitPrice),
            discountAmount: formatMoney(it.discountAmount),
            taxAmount: formatMoney(it.taxAmount),
            lineTotal: formatMoney(it.lineTotal),
          })),
          subtotal: formatMoney(inv.subtotal),
          discountTotal: formatMoney(inv.discountTotal),
          taxTotal: formatMoney(inv.taxTotal),
          grandTotal: formatMoney(inv.grandTotal),
          paidAmount: formatMoney(inv.paidAmountProjection),
          outstandingBalance: formatMoney(inv.outstandingBalance),
        });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="invoice-${inv.invoiceNumber}.pdf"`);
        res.status(200).send(pdf);
      } catch (err) {
        next(err);
      }
    },
  );

  invRouter.post(
    '/:id/issue',
    validate({ params: z.object({ id: z.string().uuid() }) }),
    async (req, res, next) => {
      try {
        const inv = await billingInvoicesService.issueInvoice(getAuth(req), getParam(req, 'id'), getAuditMeta(req, res));
        sendSuccess(res, 200, 'Invoice issued', inv);
      } catch (err) {
        next(err);
      }
    },
  );

  invRouter.post(
    '/:id/void',
    validate({
      params: z.object({ id: z.string().uuid() }),
      body: z.object({ reason: z.string().min(3).max(500) }),
    }),
    async (req, res, next) => {
      try {
        const b = getValidatedBody<{ reason: string }>(req, res);
        const inv = await billingInvoicesService.voidInvoice(getAuth(req), getParam(req, 'id'), b.reason, getAuditMeta(req, res));
        sendSuccess(res, 200, 'Invoice voided', inv);
      } catch (err) {
        next(err);
      }
    },
  );

  apiRouter.use('/invoices', invRouter);

  // 3. Payments Router (NOTE: Razorpay webhook MUST remain UNAUTHENTICATED + raw body verified!)
  const payRouter = ExpressRouter();

  payRouter.post('/webhooks/razorpay', async (req, res, next) => {
    try {
      const rawBuf = (req as Request & { rawBody?: Buffer }).rawBody;
      const rawBody = rawBuf ? rawBuf.toString('utf8') : JSON.stringify(req.body ?? {});
      const signature = req.header('x-razorpay-signature') ?? '';
      const eventId = req.header('x-razorpay-event-id');
      const result = await billingPaymentsService.processRazorpayWebhook(
        rawBody,
        signature,
        eventId,
        getAuditMeta(req, res),
      );
      sendSuccess(res, 200, 'Webhook received', result);
    } catch (err) {
      next(err);
    }
  });

  payRouter.use(authenticate, requireOnboardedUser);

  payRouter.post(
    '/cash',
    validate({
      body: z.object({
        invoiceId: z.string().uuid(),
        amount: z.union([z.string(), z.number()]),
        counterSessionId: z.string().uuid().optional(),
        idempotencyKey: z.string().min(4).max(120),
        isAdvance: z.boolean().optional(),
        remarks: z.string().max(500).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const data = await billingPaymentsService.collectCashPayment(
          getAuth(req),
          getValidatedBody(req, res),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 201, 'Cash payment collected', data);
      } catch (err) {
        next(err);
      }
    },
  );

  payRouter.post(
    '/manual',
    validate({
      body: z.object({
        invoiceId: z.string().uuid(),
        amount: z.union([z.string(), z.number()]),
        paymentMode: z.enum(['UPI', 'CARD', 'NET_BANKING', 'BANK_TRANSFER', 'OTHER_APPROVED_MODE']),
        externalReference: z.string().max(120).optional(),
        counterSessionId: z.string().uuid().optional(),
        idempotencyKey: z.string().min(4).max(120),
        isAdvance: z.boolean().optional(),
        remarks: z.string().max(500).optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const data = await billingPaymentsService.recordManualPayment(
          getAuth(req),
          getValidatedBody(req, res),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 201, 'Manual payment recorded', data);
      } catch (err) {
        next(err);
      }
    },
  );

  payRouter.post(
    '/razorpay/order',
    validate({
      body: z.object({
        invoiceId: z.string().uuid(),
        amountOverride: z.union([z.string(), z.number()]).optional(),
        bookingIntentId: z.string().uuid().optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const data = await billingPaymentsService.createGatewayOrder(
          auth,
          auth.organizationId,
          getValidatedBody(req, res),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 201, 'Razorpay order created', data);
      } catch (err) {
        next(err);
      }
    },
  );

  payRouter.post(
    '/razorpay/verify',
    validate({
      body: z.object({
        orderId: z.string().min(4).max(120),
        paymentId: z.string().min(4).max(120),
        signature: z.string().min(10).max(256),
      }),
    }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const data = await billingPaymentsService.verifyAndSettleGatewayPayment(
          auth.organizationId,
          getValidatedBody(req, res),
          auth.userId,
          getAuditMeta(req, res),
        );
        sendSuccess(res, 200, 'Payment verified and settled', data);
      } catch (err) {
        next(err);
      }
    },
  );

  payRouter.get('/', async (req, res, next) => {
    try {
      const auth = getAuth(req);
      await billingAccessService.assertCapability(auth, 'BILLING_PAYMENT_READ', 'READ');
      const items = await prisma.payment.findMany({
        where: { organizationId: auth.organizationId },
        include: { receipts: { select: { id: true, receiptNumber: true } } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      sendSuccess(res, 200, 'Payments fetched', { items });
    } catch (err) {
      next(err);
    }
  });

  payRouter.get(
    '/:id',
    validate({ params: z.object({ id: z.string().uuid() }) }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const p = await prisma.payment.findFirst({
          where: { id: getParam(req, 'id'), organizationId: auth.organizationId },
          include: { allocations: true, receipts: true, refunds: true },
        });
        if (!p) throw ApiError.notFound('Payment not found', 'PAYMENT_NOT_FOUND');
        await billingAccessService.assertCapability(auth, 'BILLING_PAYMENT_READ', 'READ', p.branchId);
        sendSuccess(res, 200, 'Payment fetched', p);
      } catch (err) {
        next(err);
      }
    },
  );

  payRouter.get(
    '/:id/receipt',
    validate({
      params: z.object({ id: z.string().uuid() }),
      query: z.object({ format: z.enum(['a4', '80mm']).default('a4') }),
    }),
    async (req, res, next) => {
      try {
        const auth = getAuth(req);
        const q = getValidatedQuery<{ format: 'a4' | '80mm' }>(res);
        const receipt = await prisma.paymentReceipt.findFirst({
          where: { paymentId: getParam(req, 'id'), organizationId: auth.organizationId },
          include: {
            organization: { select: { name: true } },
            invoice: { include: { branch: { select: { branchName: true } } } },
          },
        });
        if (!receipt) throw ApiError.notFound('Receipt not found', 'RECEIPT_NOT_FOUND');
        await billingAccessService.assertCapability(auth, 'BILLING_RECEIPT_PRINT', 'READ', receipt.invoice.branchId);
        await prisma.paymentReceipt.update({ where: { id: receipt.id }, data: { reprintCount: { increment: 1 } } });
        const pdf = await generateReceiptPdf(
          {
            organizationName: receipt.organization.name,
            branchName: receipt.invoice.branch.branchName,
            receiptNumber: receipt.receiptNumber,
            paymentDate: receipt.issuedAt.toISOString(),
            invoiceNumber: receipt.invoice.invoiceNumber,
            patientName: receipt.invoice.patientNameSnapshot,
            uhid: receipt.invoice.patientUhidSnapshot,
            amount: formatMoney(receipt.amount),
            paymentMode: receipt.paymentMode,
            maskedRef: receipt.maskedReference,
            outstandingBalance: formatMoney(receipt.invoice.outstandingBalance),
          },
          q.format,
        );
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="receipt-${receipt.receiptNumber}.pdf"`);
        res.status(200).send(pdf);
      } catch (err) {
        next(err);
      }
    },
  );

  apiRouter.use('/payments', payRouter);

  // 4. Refunds Router
  const refRouter = ExpressRouter();
  refRouter.use(authenticate, requireOnboardedUser);

  refRouter.post(
    '/',
    validate({
      body: z.object({
        paymentId: z.string().uuid(),
        requestedAmount: z.union([z.string(), z.number()]),
        refundMethod: z.enum(['CASH', 'UPI', 'CARD', 'NET_BANKING', 'RAZORPAY', 'BANK_TRANSFER', 'OTHER_APPROVED_MODE']).optional(),
        reason: z.string().min(3).max(500),
        reasonCode: z.string().max(40).optional(),
        idempotencyKey: z.string().min(4).max(120),
        counterSessionId: z.string().uuid().optional(),
      }),
    }),
    async (req, res, next) => {
      try {
        const refund = await billingRefundsService.requestRefund(
          getAuth(req),
          getValidatedBody(req, res),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 201, 'Refund requested', refund);
      } catch (err) {
        next(err);
      }
    },
  );

  refRouter.get('/', async (req, res, next) => {
    try {
      const auth = getAuth(req);
      await billingAccessService.assertCapability(auth, 'BILLING_PAYMENT_READ', 'READ');
      const items = await prisma.refund.findMany({
        where: { organizationId: auth.organizationId },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      sendSuccess(res, 200, 'Refunds fetched', { items });
    } catch (err) {
      next(err);
    }
  });

  refRouter.post(
    '/:id/approve',
    validate({ params: z.object({ id: z.string().uuid() }) }),
    async (req, res, next) => {
      try {
        const data = await billingRefundsService.approveRefund(
          getAuth(req),
          getParam(req, 'id'),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 200, 'Refund approved', data);
      } catch (err) {
        next(err);
      }
    },
  );

  refRouter.post(
    '/:id/reject',
    validate({
      params: z.object({ id: z.string().uuid() }),
      body: z.object({ reason: z.string().min(3).max(500) }),
    }),
    async (req, res, next) => {
      try {
        const b = getValidatedBody<{ reason: string }>(req, res);
        const data = await billingRefundsService.rejectRefund(
          getAuth(req),
          getParam(req, 'id'),
          b.reason,
          getAuditMeta(req, res),
        );
        sendSuccess(res, 200, 'Refund rejected', data);
      } catch (err) {
        next(err);
      }
    },
  );

  refRouter.post(
    '/:id/process',
    validate({ params: z.object({ id: z.string().uuid() }) }),
    async (req, res, next) => {
      try {
        const data = await billingRefundsService.processRefund(
          getAuth(req),
          getParam(req, 'id'),
          getAuditMeta(req, res),
        );
        sendSuccess(res, 200, 'Refund processed', data);
      } catch (err) {
        next(err);
      }
    },
  );

  apiRouter.use('/refunds', refRouter);
}
