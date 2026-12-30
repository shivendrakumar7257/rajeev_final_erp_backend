import ExcelJS from 'exceljs';
import { prisma } from '../../config/database.js';
import type { AdminAuthorizationContext } from '../admins/admin.types.js';
import { sanitizeSpreadsheetCell } from '../hrms/attendance/attendance-export.service.js';
import { receptionAccessService } from './reception-access.service.js';
import {
  addDaysIso,
  csvEscapeFormulaSafe,
  formatDateOnly,
  formatMoney,
  getTodayIsoDateInTimezone,
  parseIsoDateOnly,
} from './reception.constants.js';

export const RECEPTION_REPORT_TYPES = [
  'daily-activity',
  'registrations',
  'booking-sources',
  'walk-ins',
  'website-bookings',
  'check-ins',
  'waiting',
  'cancellations',
  'reschedules',
  'no-shows',
  'counter-collections',
  'shift-handover',
  'cash-discrepancy',
  'pending-payments',
  'doctor-exceptions',
] as const;

export type ReceptionReportType = (typeof RECEPTION_REPORT_TYPES)[number];

export class ReceptionReportsService {
  public async generateReport(
    auth: AdminAuthorizationContext,
    reportType: ReceptionReportType,
    filters: { fromDate?: string; toDate?: string; branchId?: string },
  ): Promise<Array<Record<string, string | number | null>>> {
    await receptionAccessService.assertCapability(auth, 'RECEPTION_REPORT_READ', 'READ', filters.branchId);
    const today = getTodayIsoDateInTimezone();
    const fromD = parseIsoDateOnly(filters.fromDate ?? addDaysIso(today, -7));
    const toD = parseIsoDateOnly(filters.toDate ?? today);
    const branchFilter = filters.branchId ? { branchId: filters.branchId } : {};

    switch (reportType) {
      case 'daily-activity':
      case 'booking-sources':
      case 'walk-ins':
      case 'website-bookings':
      case 'cancellations':
      case 'no-shows':
      case 'pending-payments': {
        const extra =
          reportType === 'walk-ins'
            ? { bookingSource: 'WALK_IN' as const }
            : reportType === 'website-bookings'
              ? { bookingSource: 'WEBSITE' as const }
              : reportType === 'cancellations'
                ? { appointmentStatus: 'CANCELLED' as const }
                : reportType === 'no-shows'
                  ? { appointmentStatus: 'NO_SHOW' as const }
                  : reportType === 'pending-payments'
                    ? { paymentStatusProjection: { in: ['UNPAID' as const, 'PENDING' as const, 'PARTIALLY_PAID' as const] } }
                    : {};
        const rows = await prisma.appointment.findMany({
          where: {
            organizationId: auth.organizationId,
            appointmentDate: { gte: fromD, lte: toD },
            ...branchFilter,
            ...extra,
          },
          include: {
            branch: { select: { branchCode: true } },
            doctor: { select: { doctorCode: true, professionalDisplayName: true } },
            patient: { select: { uhid: true, displayName: true } },
          },
          orderBy: { startAt: 'desc' },
          take: 500,
        });
        return rows.map((r) => ({
          appointmentNumber: r.appointmentNumber,
          date: formatDateOnly(r.appointmentDate),
          branch: r.branch.branchCode,
          doctor: r.doctor.professionalDisplayName,
          uhid: r.patient.uhid,
          patientName: r.patient.displayName,
          source: r.bookingSource,
          status: r.appointmentStatus,
          paymentStatus: r.paymentStatusProjection,
          amount: formatMoney(r.finalAmountSnapshot),
        }));
      }
      case 'registrations': {
        const rows = await prisma.patient.findMany({
          where: {
            organizationId: auth.organizationId,
            registrationDate: { gte: fromD, lte: toD },
            ...(filters.branchId ? { registrationBranchId: filters.branchId } : {}),
          },
          select: { uhid: true, displayName: true, registrationDate: true, registrationSource: true, registrationType: true, patientStatus: true },
          take: 500,
        });
        return rows.map((r) => ({
          uhid: r.uhid,
          patientName: r.displayName,
          registrationDate: formatDateOnly(r.registrationDate),
          source: r.registrationSource,
          type: r.registrationType,
          status: r.patientStatus,
        }));
      }
      case 'check-ins': {
        const rows = await prisma.appointmentCheckIn.findMany({
          where: { organizationId: auth.organizationId, ...branchFilter, checkedInAt: { gte: fromD, lte: new Date(toD.getTime() + 86400000) } },
          include: { appointment: { select: { appointmentNumber: true } } },
          take: 500,
        });
        return rows.map((r) => ({
          appointmentNumber: r.appointment.appointmentNumber,
          method: r.checkInMethod,
          arrivalStatus: r.arrivalStatus,
          checkedInAt: r.checkedInAt.toISOString(),
        }));
      }
      case 'waiting': {
        const rows = await prisma.appointmentQueueEntry.findMany({
          where: { organizationId: auth.organizationId, ...branchFilter, businessDate: { gte: fromD, lte: toD } },
          include: { doctor: { select: { doctorCode: true } } },
          take: 500,
        });
        return rows.map((r) => ({
          tokenNumber: r.tokenNumber,
          doctorCode: r.doctor.doctorCode,
          date: formatDateOnly(r.businessDate),
          status: r.queueStatus,
          priority: r.priorityCategory,
        }));
      }
      case 'reschedules': {
        const rows = await prisma.appointmentReschedule.findMany({
          where: { organizationId: auth.organizationId, rescheduledAt: { gte: fromD, lte: new Date(toD.getTime() + 86400000) } },
          include: { appointment: { select: { appointmentNumber: true } } },
          take: 500,
        });
        return rows.map((r) => ({
          appointmentNumber: r.appointment.appointmentNumber,
          previousStartAt: r.previousStartAt.toISOString(),
          newStartAt: r.newStartAt.toISOString(),
          feeDelta: formatMoney(r.feeDelta),
          reason: r.reason,
        }));
      }
      case 'counter-collections': {
        const rows = await prisma.receptionCounterSession.findMany({
          where: { organizationId: auth.organizationId, ...branchFilter, businessDate: { gte: fromD, lte: toD } },
          include: { counter: { select: { counterCode: true } }, receptionist: { select: { receptionistCode: true } } },
          take: 500,
        });
        return rows.map((r) => ({
          date: formatDateOnly(r.businessDate),
          counter: r.counter.counterCode,
          receptionist: r.receptionist.receptionistCode,
          status: r.status,
          openingCash: formatMoney(r.openingCash),
          cashCollected: formatMoney(r.cashCollected),
          cashRefunded: formatMoney(r.cashRefunded),
          digitalCollected: formatMoney(r.upiCollected.add(r.cardCollected).add(r.onlineCollected)),
          expectedClosing: formatMoney(r.expectedClosingCash),
          actualClosing: r.actualClosingCash ? formatMoney(r.actualClosingCash) : '',
          discrepancy: r.cashDiscrepancy ? formatMoney(r.cashDiscrepancy) : '',
        }));
      }
      case 'shift-handover': {
        const rows = await prisma.receptionHandover.findMany({
          where: { organizationId: auth.organizationId, createdAt: { gte: fromD, lte: new Date(toD.getTime() + 86400000) } },
          include: { fromReceptionist: { select: { receptionistCode: true } } },
          take: 500,
        });
        return rows.map((r) => ({
          fromReceptionist: r.fromReceptionist.receptionistCode,
          cashHandedOver: formatMoney(r.cashHandedOver),
          status: r.status,
          createdAt: r.createdAt.toISOString(),
        }));
      }
      case 'cash-discrepancy': {
        const rows = await prisma.receptionDiscrepancy.findMany({
          where: { organizationId: auth.organizationId, createdAt: { gte: fromD, lte: new Date(toD.getTime() + 86400000) } },
          take: 500,
        });
        return rows.map((r) => ({
          sessionId: r.sessionId,
          expected: formatMoney(r.expectedAmount),
          actual: formatMoney(r.actualAmount),
          discrepancy: formatMoney(r.discrepancyAmount),
          status: r.status,
          reason: r.reason,
        }));
      }
      case 'doctor-exceptions': {
        const rows = await prisma.appointmentAffectedBooking.findMany({
          where: { organizationId: auth.organizationId },
          include: { appointment: { select: { appointmentNumber: true } } },
          take: 500,
        });
        return rows.map((r) => ({
          appointmentNumber: r.appointment.appointmentNumber,
          sourceType: r.sourceType,
          reason: r.reason,
          status: r.status,
          detectedAt: r.detectedAt.toISOString(),
        }));
      }
    }
  }

  public toCsv(rows: Array<Record<string, string | number | null>>): Buffer {
    const headers = rows.length > 0 ? Object.keys(rows[0]!) : ['message'];
    const lines = [headers.map(csvEscapeFormulaSafe).join(',')];
    if (rows.length === 0) {
      lines.push('"No records found"');
    } else {
      for (const r of rows) {
        lines.push(headers.map((h) => csvEscapeFormulaSafe(r[h])).join(','));
      }
    }
    return Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
  }

  public async toXlsx(title: string, rows: Array<Record<string, string | number | null>>): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    wb.creator = "Dr. Rajeev's Abhi Healthcare ERP";
    const ws = wb.addWorksheet(title.slice(0, 31));
    if (rows.length > 0) {
      const headers = Object.keys(rows[0]!);
      ws.columns = headers.map((h) => ({ header: h, key: h, width: 22 }));
      ws.getRow(1).font = { bold: true };
      for (const r of rows) {
        const safe: Record<string, string | number> = {};
        for (const h of headers) {
          safe[h] = sanitizeSpreadsheetCell(r[h] === null || r[h] === undefined ? '' : String(r[h]));
        }
        ws.addRow(safe);
      }
    } else {
      ws.addRow(['No records found']);
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}

export const receptionReportsService = new ReceptionReportsService();
