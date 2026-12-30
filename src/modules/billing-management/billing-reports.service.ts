import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import type { AdminAuthorizationContext } from '../admins/admin.types.js';
import { billingAccessService } from './billing-access.service.js';
import { addDaysIso, formatDateOnly, formatMoney, getTodayIsoDateInTimezone, parseIsoDateOnly } from './billing.constants.js';

export class BillingReportsService {
  public async getFinancialReport(
    auth: AdminAuthorizationContext,
    filters: { fromDate?: string; toDate?: string; branchId?: string; doctorId?: string },
  ) {
    await billingAccessService.assertCapability(auth, 'BILLING_REPORT_READ', 'READ', filters.branchId);
    const today = getTodayIsoDateInTimezone();
    const fromD = parseIsoDateOnly(filters.fromDate ?? addDaysIso(today, -30));
    const toD = parseIsoDateOnly(filters.toDate ?? today);
    const endExclusive = new Date(toD.getTime() + 86400000);

    const [invoices, payments, refunds, discounts] = await Promise.all([
      prisma.billingInvoice.findMany({
        where: {
          organizationId: auth.organizationId,
          invoiceDate: { gte: fromD, lte: toD },
          ...(filters.branchId ? { branchId: filters.branchId } : {}),
          ...(filters.doctorId ? { doctorId: filters.doctorId } : {}),
        },
        select: {
          status: true,
          grandTotal: true,
          paidAmountProjection: true,
          outstandingBalance: true,
          refundedAmountProjection: true,
          branchId: true,
          doctorId: true,
        },
      }),
      prisma.payment.findMany({
        where: {
          organizationId: auth.organizationId,
          createdAt: { gte: fromD, lt: endExclusive },
          ...(filters.branchId ? { branchId: filters.branchId } : {}),
        },
        select: { paymentMode: true, status: true, verificationStatus: true, amount: true, refundedAmount: true },
      }),
      prisma.refund.findMany({
        where: {
          organizationId: auth.organizationId,
          createdAt: { gte: fromD, lt: endExclusive },
          ...(filters.branchId ? { branchId: filters.branchId } : {}),
        },
        select: { status: true, requestedAmount: true, approvedAmount: true },
      }),
      prisma.billingDiscount.findMany({
        where: {
          organizationId: auth.organizationId,
          status: 'APPLIED',
          createdAt: { gte: fromD, lt: endExclusive },
        },
        select: { calculatedAmount: true },
      }),
    ]);

    const zero = new Prisma.Decimal(0);
    const validInv = invoices.filter((i) => !['DRAFT', 'VOID', 'CANCELLED'].includes(i.status));
    const billedAmount = validInv.reduce((a, i) => a.add(i.grandTotal), zero);
    const outstandingAmount = validInv.reduce((a, i) => a.add(i.outstandingBalance), zero);

    const verifiedPayments = payments.filter((p) => ['VERIFIED', 'CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(p.status));
    const collectedAmount = verifiedPayments.reduce((a, p) => a.add(p.amount), zero);

    const processedRefunds = refunds.filter((r) => r.status === 'PROCESSED');
    const refundedAmount = processedRefunds.reduce((a, r) => a.add(r.approvedAmount ?? r.requestedAmount), zero);

    const discountTotal = discounts.reduce((a, d) => a.add(d.calculatedAmount), zero);
    const netCollections = collectedAmount.sub(refundedAmount);

    const byMode: Record<string, string> = {};
    for (const p of verifiedPayments) {
      const prev = new Prisma.Decimal(byMode[p.paymentMode] ?? '0');
      byMode[p.paymentMode] = formatMoney(prev.add(p.amount));
    }

    return {
      dateRange: { fromDate: formatDateOnly(fromD), toDate: formatDateOnly(toD) },
      currency: 'INR',
      billedAmount: formatMoney(billedAmount),
      collectedAmount: formatMoney(collectedAmount),
      outstandingAmount: formatMoney(outstandingAmount),
      refundedAmount: formatMoney(refundedAmount),
      discountTotal: formatMoney(discountTotal),
      netCollections: formatMoney(netCollections),
      invoiceCount: validInv.length,
      failedPaymentCount: payments.filter((p) => p.status === 'FAILED').length,
      pendingReconciliationCount: payments.filter((p) => p.status === 'REQUIRES_RECONCILIATION').length,
      byMode,
    };
  }

  public async runReconciliation(auth: AdminAuthorizationContext) {
    await billingAccessService.assertCapability(auth, 'BILLING_RECONCILE', 'WRITE');
    const pendingOrders = await prisma.paymentGatewayOrder.findMany({
      where: { organizationId: auth.organizationId, status: { in: ['CREATED', 'ATTEMPTED'] } },
      take: 100,
    });
    const recon = await prisma.paymentReconciliation.create({
      data: {
        organizationId: auth.organizationId,
        runType: 'MANUAL',
        checkedCount: pendingOrders.length,
        matchedCount: 0,
        mismatchCount: 0,
        resolvedCount: 0,
        status: 'COMPLETED',
        details: { pendingOrderIds: pendingOrders.map((o) => o.providerOrderId) },
        runBy: auth.userId,
        completedAt: new Date(),
      },
    });
    return recon;
  }
}

export const billingReportsService = new BillingReportsService();
