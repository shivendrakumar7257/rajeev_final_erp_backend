import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import type {
  BillingIntegrationPort,
  BillingRevenueSummary,
} from '../doctor-management/integrations/doctor-integrations.types.js';
import { formatMoney, parseIsoDateOnly } from './billing.constants.js';

/**
 * REAL Phase 20 Billing & Payment adapter for Phase 16 Doctor Management reports.
 * Computes revenue strictly from verified financial records — NEVER from consultation price alone.
 */
export class BillingManagementDoctorAdapter implements BillingIntegrationPort {
  public readonly isAvailable = true;

  public async getConsultationRevenue(
    organizationId: string,
    filters: { fromDate: string; toDate: string; branchId?: string; doctorId?: string },
  ): Promise<BillingRevenueSummary> {
    const fromD = parseIsoDateOnly(filters.fromDate);
    const toD = parseIsoDateOnly(filters.toDate);

    const invoices = await prisma.billingInvoice.findMany({
      where: {
        organizationId,
        invoiceDate: { gte: fromD, lte: toD },
        status: { notIn: ['DRAFT', 'VOID', 'CANCELLED'] },
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
        ...(filters.doctorId ? { doctorId: filters.doctorId } : {}),
      },
      select: {
        branchId: true,
        doctorId: true,
        currency: true,
        grandTotal: true,
        paidAmountProjection: true,
        refundedAmountProjection: true,
      },
    });

    let totalBilled = new Prisma.Decimal(0);
    let totalCollected = new Prisma.Decimal(0);
    let totalRefunded = new Prisma.Decimal(0);

    const branchMap = new Map<string, { collected: Prisma.Decimal; invoiceCount: number }>();
    const doctorMap = new Map<string, { collected: Prisma.Decimal; invoiceCount: number }>();

    for (const inv of invoices) {
      totalBilled = totalBilled.add(inv.grandTotal);
      totalCollected = totalCollected.add(inv.paidAmountProjection);
      totalRefunded = totalRefunded.add(inv.refundedAmountProjection);

      const b = branchMap.get(inv.branchId) ?? { collected: new Prisma.Decimal(0), invoiceCount: 0 };
      b.collected = b.collected.add(inv.paidAmountProjection);
      b.invoiceCount += 1;
      branchMap.set(inv.branchId, b);

      if (inv.doctorId) {
        const d = doctorMap.get(inv.doctorId) ?? { collected: new Prisma.Decimal(0), invoiceCount: 0 };
        d.collected = d.collected.add(inv.paidAmountProjection);
        d.invoiceCount += 1;
        doctorMap.set(inv.doctorId, d);
      }
    }

    return {
      currency: invoices[0]?.currency ?? 'INR',
      totalBilled: formatMoney(totalBilled),
      totalCollected: formatMoney(totalCollected),
      totalRefunded: formatMoney(totalRefunded),
      invoiceCount: invoices.length,
      byBranch: Array.from(branchMap.entries()).map(([branchId, v]) => ({
        branchId,
        collected: formatMoney(v.collected),
        invoiceCount: v.invoiceCount,
      })),
      byDoctor: Array.from(doctorMap.entries()).map(([doctorId, v]) => ({
        doctorId,
        collected: formatMoney(v.collected),
        invoiceCount: v.invoiceCount,
      })),
    };
  }
}

export const billingDoctorAdapter = new BillingManagementDoctorAdapter();
