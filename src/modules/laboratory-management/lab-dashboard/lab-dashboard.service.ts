import ExcelJS from 'exceljs';
import { prisma } from '../../../config/database.js';
import type { AdminAuthorizationContext } from '../../admins/admin.types.js';
import { labAccessService } from '../lab-access/lab-access.service.js';
import { csvCell, formatMoney, getTodayIsoDateInTimezone, parseIsoDateOnly } from '../lab.constants.js';
import { generateLabSummaryReportPdf } from '../lab-reports/lab-pdf.service.js';

export class LabDashboardService {
  public async getDashboard(auth: AdminAuthorizationContext, branchId?: string) {
    await labAccessService.assertCapability(auth, 'LAB_DASHBOARD_READ', 'READ', branchId);
    const todayStart = parseIsoDateOnly(getTodayIsoDateInTimezone());
    const tomorrowStart = new Date(todayStart.getTime() + 86_400_000);
    const branchScope = branchId ? { branchId } : {};

    const [
      todaysOrders,
      pendingPayments,
      confirmedOrders,
      pendingReports,
      underReviewReports,
      approvedReports,
      releasedReports,
      cancelledOrders,
      externalReferrals,
      pendingExternalReports,
      revenueAgg,
      outstandingAgg,
    ] = await Promise.all([
      prisma.labOrder.count({ where: { organizationId: auth.organizationId, ...branchScope, createdAt: { gte: todayStart, lt: tomorrowStart } } }),
      prisma.labOrder.count({ where: { organizationId: auth.organizationId, ...branchScope, status: 'PENDING_PAYMENT' } }),
      prisma.labOrder.count({ where: { organizationId: auth.organizationId, ...branchScope, status: 'CONFIRMED' } }),
      prisma.labOrder.count({ where: { organizationId: auth.organizationId, ...branchScope, status: { in: ['REGISTERED', 'CONFIRMED', 'IN_PROGRESS'] } } }),
      prisma.labReportDocument.count({ where: { organizationId: auth.organizationId, ...branchScope, status: 'UNDER_REVIEW', isCurrent: true } }),
      prisma.labReportDocument.count({ where: { organizationId: auth.organizationId, ...branchScope, status: 'APPROVED', isCurrent: true } }),
      prisma.labReportDocument.count({ where: { organizationId: auth.organizationId, ...branchScope, status: 'RELEASED', isCurrent: true } }),
      prisma.labOrder.count({ where: { organizationId: auth.organizationId, ...branchScope, status: 'CANCELLED' } }),
      prisma.labOrder.count({ where: { organizationId: auth.organizationId, ...branchScope, externalPartnerId: { not: null } } }),
      prisma.labOrder.count({ where: { organizationId: auth.organizationId, ...branchScope, externalPartnerId: { not: null }, status: { notIn: ['RELEASED', 'CANCELLED'] } } }),
      prisma.billingInvoice.aggregate({
        where: {
          organizationId: auth.organizationId,
          ...branchScope,
          labOrders: { some: {} },
          invoiceDate: todayStart,
        },
        _sum: { paidAmountProjection: true },
      }),
      prisma.billingInvoice.aggregate({
        where: {
          organizationId: auth.organizationId,
          ...branchScope,
          labOrders: { some: {} },
          status: { notIn: ['VOID', 'CANCELLED', 'DRAFT'] },
        },
        _sum: { outstandingBalance: true },
      }),
    ]);

    return {
      todaysOrders,
      pendingPayments,
      confirmedOrders,
      pendingReports,
      reportsUnderReview: underReviewReports,
      approvedReports,
      releasedReports,
      cancelledOrders,
      externalReferrals,
      pendingExternalReports,
      todaysCollections: formatMoney(revenueAgg._sum.paidAmountProjection ?? 0),
      outstandingBalances: formatMoney(outstandingAgg._sum.outstandingBalance ?? 0),
      currency: 'INR',
    };
  }

  public async getReportData(
    auth: AdminAuthorizationContext,
    reportType: string,
    q: { fromDate?: string; toDate?: string; branchId?: string },
  ) {
    await labAccessService.assertCapability(auth, 'LAB_DASHBOARD_READ', 'READ', q.branchId);
    const from = q.fromDate ? parseIsoDateOnly(q.fromDate) : new Date(Date.now() - 30 * 86_400_000);
    const to = q.toDate ? new Date(parseIsoDateOnly(q.toDate).getTime() + 86_400_000) : new Date();
    const whereBase = {
      organizationId: auth.organizationId,
      ...(q.branchId ? { branchId: q.branchId } : {}),
      createdAt: { gte: from, lt: to },
    };

    switch (reportType) {
      case 'daily-orders':
      case 'monthly-orders': {
        const orders = await prisma.labOrder.findMany({
          where: whereBase,
          select: { orderNumber: true, status: true, bookingSource: true, grandTotal: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: 500,
        });
        return { reportType, totalOrders: orders.length, items: orders.map((o) => ({ ...o, grandTotal: formatMoney(o.grandTotal) })) };
      }
      case 'branch-wise': {
        const groups = await prisma.labOrder.groupBy({
          by: ['branchId'],
          where: whereBase,
          _count: { _all: true },
          _sum: { grandTotal: true },
        });
        return { reportType, items: groups.map((g) => ({ branchId: g.branchId, orderCount: g._count._all, revenue: formatMoney(g._sum.grandTotal ?? 0) })) };
      }
      case 'doctor-referrals': {
        const groups = await prisma.labOrder.groupBy({
          by: ['doctorId'],
          where: { ...whereBase, doctorId: { not: null } },
          _count: { _all: true },
          _sum: { grandTotal: true },
        });
        return { reportType, items: groups.map((g) => ({ doctorId: g.doctorId, orderCount: g._count._all, revenue: formatMoney(g._sum.grandTotal ?? 0) })) };
      }
      case 'category-wise':
      case 'service-revenue':
      case 'package-revenue': {
        const itemTypeFilter = reportType === 'package-revenue' ? 'PACKAGE' : reportType === 'service-revenue' ? 'TEST' : undefined;
        const items = await prisma.labOrderItem.groupBy({
          by: ['itemCodeSnapshot', 'itemNameSnapshot', 'itemType'],
          where: { order: whereBase, ...(itemTypeFilter ? { itemType: itemTypeFilter } : {}) },
          _count: { _all: true },
          _sum: { lineTotalSnapshot: true },
        });
        return { reportType, items: items.map((i) => ({ code: i.itemCodeSnapshot, name: i.itemNameSnapshot, type: i.itemType, count: i._count._all, revenue: formatMoney(i._sum.lineTotalSnapshot ?? 0) })) };
      }
      case 'pending-reports': {
        const orders = await prisma.labOrder.findMany({
          where: { ...whereBase, status: { in: ['REGISTERED', 'CONFIRMED', 'IN_PROGRESS', 'REPORT_RECEIVED', 'UNDER_REVIEW'] } },
          select: { id: true, orderNumber: true, status: true, expectedReportDate: true, branchId: true },
          take: 500,
        });
        return { reportType, count: orders.length, items: orders };
      }
      case 'released-reports': {
        const reports = await prisma.labReportDocument.findMany({
          where: { organizationId: auth.organizationId, ...(q.branchId ? { branchId: q.branchId } : {}), status: 'RELEASED', releasedAt: { gte: from, lt: to } },
          select: { id: true, reportNumber: true, versionNumber: true, releasedAt: true, approvedBy: true, branchId: true },
          take: 500,
        });
        return { reportType, count: reports.length, items: reports };
      }
      case 'corrected-reports': {
        const reports = await prisma.labReportDocument.findMany({
          where: { organizationId: auth.organizationId, ...(q.branchId ? { branchId: q.branchId } : {}), versionNumber: { gt: 1 }, createdAt: { gte: from, lt: to } },
          select: { id: true, reportNumber: true, versionNumber: true, status: true, correctionReason: true, previousVersionId: true, createdAt: true },
          take: 500,
        });
        return { reportType, count: reports.length, items: reports };
      }
      case 'external-partners': {
        const groups = await prisma.labOrder.groupBy({
          by: ['externalPartnerId'],
          where: { ...whereBase, externalPartnerId: { not: null } },
          _count: { _all: true },
          _sum: { grandTotal: true },
        });
        return { reportType, items: groups.map((g) => ({ externalPartnerId: g.externalPartnerId, orderCount: g._count._all, totalValue: formatMoney(g._sum.grandTotal ?? 0) })) };
      }
      case 'payment-collection':
      case 'outstanding-payments':
      case 'cancellation-refund': {
        const invoices = await prisma.billingInvoice.findMany({
          where: {
            organizationId: auth.organizationId,
            ...(q.branchId ? { branchId: q.branchId } : {}),
            labOrders: { some: {} },
            createdAt: { gte: from, lt: to },
            ...(reportType === 'outstanding-payments' ? { outstandingBalance: { gt: 0 }, status: { notIn: ['VOID', 'CANCELLED'] } } : {}),
          },
          select: { invoiceNumber: true, status: true, grandTotal: true, paidAmountProjection: true, outstandingBalance: true, createdAt: true },
          take: 500,
        });
        return {
          reportType,
          count: invoices.length,
          items: invoices.map((i) => ({
            invoiceNumber: i.invoiceNumber,
            status: i.status,
            grandTotal: formatMoney(i.grandTotal),
            paidAmount: formatMoney(i.paidAmountProjection),
            outstandingBalance: formatMoney(i.outstandingBalance),
            createdAt: i.createdAt,
          })),
        };
      }
      case 'staff-activity': {
        const logs = await prisma.labReportAccessLog.groupBy({
          by: ['actorId', 'action'],
          where: { report: { organizationId: auth.organizationId }, actorType: 'STAFF', accessedAt: { gte: from, lt: to } },
          _count: { _all: true },
        });
        return { reportType, items: logs.map((l) => ({ actorId: l.actorId, action: l.action, count: l._count._all })) };
      }
      default: {
        const dash = await this.getDashboard(auth, q.branchId);
        return { reportType: 'summary', ...dash };
      }
    }
  }

  public async exportReport(
    auth: AdminAuthorizationContext,
    reportType: string,
    format: 'csv' | 'xlsx' | 'pdf',
    q: { fromDate?: string; toDate?: string; branchId?: string },
  ): Promise<{ buffer: Buffer; contentType: string; fileName: string }> {
    await labAccessService.assertCapability(auth, 'LAB_REPORT_EXPORT', 'WRITE', q.branchId);
    const data = await this.getReportData(auth, reportType, q);
    const rows = Array.isArray((data as { items?: unknown[] }).items)
      ? ((data as { items: Array<Record<string, unknown>> }).items)
      : [data as unknown as Record<string, unknown>];

    if (format === 'csv') {
      const headers = rows.length > 0 ? Object.keys(rows[0]!) : ['status'];
      const lines = [
        headers.map(csvCell).join(','),
        ...rows.map((r) => headers.map((h) => csvCell(r[h])).join(',')),
      ];
      return { buffer: Buffer.from(lines.join('\n'), 'utf8'), contentType: 'text/csv; charset=utf-8', fileName: `lab-${reportType}.csv` };
    }

    if (format === 'xlsx') {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Lab Report');
      const headers = rows.length > 0 ? Object.keys(rows[0]!) : ['status'];
      ws.addRow(headers);
      for (const r of rows) {
        ws.addRow(
          headers.map((h) => {
            const v = r[h];
            if (v === null || v === undefined) return '';
            if (typeof v === 'string') return v;
            if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v);
            if (v instanceof Date) return v.toISOString();
            return JSON.stringify(v);
          }),
        );
      }
      const buf = Buffer.from(await wb.xlsx.writeBuffer());
      return { buffer: buf, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', fileName: `lab-${reportType}.xlsx` };
    }

    const pdfRows = rows.slice(0, 40).map((r, i) => ({
      label: `#${i + 1}`,
      value: Object.entries(r)
        .map(([k, v]) => {
          const text =
            v === null || v === undefined
              ? ''
              : typeof v === 'string'
                ? v
                : typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint'
                  ? String(v)
                  : v instanceof Date
                    ? v.toISOString()
                    : JSON.stringify(v);
          return `${k}: ${text}`;
        })
        .join(' | '),
    }));
    const org = await prisma.organization.findUnique({ where: { id: auth.organizationId }, select: { name: true } });
    const pdfBuf = await generateLabSummaryReportPdf({
      title: `Laboratory Report: ${reportType}`,
      organizationName: org?.name ?? "Dr. Rajeev's Abhi Healthcare",
      generatedAt: new Date().toISOString(),
      rows: pdfRows.length > 0 ? pdfRows : [{ label: 'Status', value: 'No matching records' }],
    });
    return { buffer: pdfBuf, contentType: 'application/pdf', fileName: `lab-${reportType}.pdf` };
  }
}

export const labDashboardService = new LabDashboardService();
