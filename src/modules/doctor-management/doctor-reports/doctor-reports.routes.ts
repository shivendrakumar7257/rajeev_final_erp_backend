import ExcelJS from 'exceljs';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../../config/database.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { ApiError } from '../../../utils/apiError.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { auditService } from '../../audit/audit.service.js';
import { sanitizeSpreadsheetCell } from '../../hrms/attendance/attendance-export.service.js';
import { doctorAccessService } from '../doctor-access/doctor-access.service.js';
import {
  addDaysIso,
  csvEscapeFormulaSafe,
  formatDateOnly,
  getTodayIsoDateInTimezone,
  isValidIsoCalendarDate,
  parseIsoDateOnly,
} from '../doctor.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedQuery } from '../doctor.helpers.js';
import { doctorIntegrations } from '../integrations/doctor-integrations.registry.js';

export const DOCTOR_REPORT_CATALOG = [
  { code: 'doctor-master', name: 'Doctor Master Report', requiresRevenue: false },
  { code: 'doctor-branch-assignments', name: 'Doctor Branch Assignment Report', requiresRevenue: false },
  { code: 'doctor-qualifications', name: 'Doctor Qualification Report', requiresRevenue: false },
  { code: 'registration-expiry', name: 'Registration Expiry Report', requiresRevenue: false },
  { code: 'document-expiry', name: 'Doctor Document Expiry Report', requiresRevenue: false },
  { code: 'doctor-availability', name: 'Doctor Availability Report', requiresRevenue: false },
  { code: 'doctor-schedules', name: 'Doctor Schedule Report', requiresRevenue: false },
  { code: 'slot-utilization', name: 'Slot Utilization Report', requiresRevenue: false },
  { code: 'daily-appointments', name: 'Daily Appointment Report', requiresRevenue: false, dependency: 'APPOINTMENT' },
  { code: 'monthly-appointments', name: 'Monthly Appointment Report', requiresRevenue: false, dependency: 'APPOINTMENT' },
  { code: 'consultations', name: 'Consultation Report', requiresRevenue: false },
  { code: 'new-vs-followup', name: 'New vs Follow-up Patient Report', requiresRevenue: false },
  { code: 'avg-consultation-duration', name: 'Average Consultation Duration Report', requiresRevenue: false },
  { code: 'cancelled-appointments', name: 'Cancelled Appointment Report', requiresRevenue: false, dependency: 'APPOINTMENT' },
  { code: 'no-shows', name: 'No-show Report', requiresRevenue: false, dependency: 'APPOINTMENT' },
  { code: 'waiting-time', name: 'Waiting Time Report', requiresRevenue: false },
  { code: 'prescriptions', name: 'Prescription Report', requiresRevenue: false },
  { code: 'investigation-requests', name: 'Investigation Request Report', requiresRevenue: false },
  { code: 'pending-lab-review', name: 'Pending Lab Review Report', requiresRevenue: false },
  { code: 'follow-up-due', name: 'Follow-up Due Report', requiresRevenue: false },
  { code: 'doctor-revenue', name: 'Doctor-wise Revenue Report', requiresRevenue: true, dependency: 'BILLING' },
  { code: 'branch-revenue', name: 'Branch-wise Consultation Revenue Report', requiresRevenue: true, dependency: 'BILLING' },
] as const;

type ReportRow = Record<string, string | number | boolean | null>;

async function runDoctorReport(
  organizationId: string,
  code: string,
  filters: { fromDate: string; toDate: string; branchId?: string; doctorId?: string },
): Promise<{ status: 'OK' | 'INTEGRATION_UNAVAILABLE'; message?: string; rows: ReportRow[] }> {
  const fromD = parseIsoDateOnly(filters.fromDate);
  const toD = parseIsoDateOnly(filters.toDate);
  const docFilter = filters.doctorId ? { doctorId: filters.doctorId } : {};
  const branchFilter = filters.branchId ? { branchId: filters.branchId } : {};

  switch (code) {
    case 'doctor-master': {
      const docs = await prisma.doctorProfile.findMany({
        where: { organizationId, ...(filters.doctorId ? { id: filters.doctorId } : {}), archivedAt: null },
        include: {
          primaryBranch: { select: { branchCode: true, branchName: true } },
          primarySpecialisation: { select: { name: true } },
          employee: { select: { employeeCode: true, user: { select: { isActive: true } } } },
        },
        orderBy: { doctorCode: 'asc' },
      });
      return {
        status: 'OK',
        rows: docs.map((d) => ({
          doctorCode: d.doctorCode,
          displayName: d.professionalDisplayName,
          employeeCode: d.employee.employeeCode,
          status: d.profileStatus,
          verification: d.verificationStatus,
          primaryBranch: d.primaryBranch?.branchName ?? '',
          specialisation: d.primarySpecialisation?.name ?? '',
          employeeActive: d.employee.user.isActive,
        })),
      };
    }
    case 'doctor-branch-assignments': {
      const rows = await prisma.doctorBranchAssignment.findMany({
        where: { organizationId, ...docFilter, ...branchFilter },
        include: {
          doctor: { select: { doctorCode: true, professionalDisplayName: true } },
          branch: { select: { branchCode: true, branchName: true } },
        },
      });
      return {
        status: 'OK',
        rows: rows.map((r) => ({
          doctorCode: r.doctor.doctorCode,
          doctorName: r.doctor.professionalDisplayName,
          branchCode: r.branch.branchCode,
          branchName: r.branch.branchName,
          assignmentType: r.assignmentType,
          isPrimary: r.isPrimaryBranch,
          status: r.status,
          startDate: formatDateOnly(r.assignmentStartDate),
          endDate: r.assignmentEndDate ? formatDateOnly(r.assignmentEndDate) : '',
        })),
      };
    }
    case 'doctor-qualifications': {
      const rows = await prisma.doctorQualification.findMany({
        where: { organizationId, ...docFilter, archivedAt: null },
        include: { doctor: { select: { doctorCode: true, professionalDisplayName: true } } },
      });
      return {
        status: 'OK',
        rows: rows.map((r) => ({
          doctorCode: r.doctor.doctorCode,
          doctorName: r.doctor.professionalDisplayName,
          qualification: r.qualificationName,
          degreeType: r.degreeType,
          university: r.university ?? '',
          passingYear: r.passingYear ?? '',
          verificationStatus: r.verificationStatus,
        })),
      };
    }
    case 'registration-expiry': {
      const cutoff = parseIsoDateOnly(addDaysIso(getTodayIsoDateInTimezone(), 60));
      const rows = await prisma.doctorProfile.findMany({
        where: {
          organizationId,
          archivedAt: null,
          registrationExpiryDate: { lte: cutoff },
        },
        orderBy: { registrationExpiryDate: 'asc' },
      });
      return {
        status: 'OK',
        rows: rows.map((r) => ({
          doctorCode: r.doctorCode,
          doctorName: r.professionalDisplayName,
          council: r.registrationCouncil ?? '',
          registrationNumber: r.registrationNumber ?? '',
          expiryDate: r.registrationExpiryDate ? formatDateOnly(r.registrationExpiryDate) : '',
          verificationStatus: r.registrationVerificationStatus,
        })),
      };
    }
    case 'document-expiry': {
      const cutoff = parseIsoDateOnly(addDaysIso(getTodayIsoDateInTimezone(), 60));
      const rows = await prisma.doctorProfessionalDocument.findMany({
        where: { organizationId, isLatestVersion: true, archivedAt: null, expiryDate: { lte: cutoff } },
        include: { doctor: { select: { doctorCode: true, professionalDisplayName: true } } },
        orderBy: { expiryDate: 'asc' },
      });
      return {
        status: 'OK',
        rows: rows.map((r) => ({
          doctorCode: r.doctor.doctorCode,
          doctorName: r.doctor.professionalDisplayName,
          category: r.documentCategory,
          documentNumber: r.documentNumber ?? '',
          expiryDate: r.expiryDate ? formatDateOnly(r.expiryDate) : '',
          verificationStatus: r.verificationStatus,
        })),
      };
    }
    case 'doctor-schedules':
    case 'doctor-availability': {
      const rows = await prisma.doctorSchedule.findMany({
        where: { organizationId, ...docFilter, ...branchFilter, archivedAt: null },
        include: {
          doctor: { select: { doctorCode: true, professionalDisplayName: true } },
          branch: { select: { branchCode: true, branchName: true } },
        },
      });
      return {
        status: 'OK',
        rows: rows.map((r) => ({
          doctorCode: r.doctor.doctorCode,
          branchCode: r.branch.branchCode,
          dayOfWeek: r.dayOfWeek ?? '',
          scheduleDate: r.scheduleDate ? formatDateOnly(r.scheduleDate) : '',
          startTime: r.startTime,
          endTime: r.endTime,
          slotDurationMinutes: r.slotDurationMinutes,
          status: r.status,
        })),
      };
    }
    case 'slot-utilization': {
      const rows = await prisma.doctorSlot.findMany({
        where: { organizationId, ...docFilter, ...branchFilter, businessDate: { gte: fromD, lte: toD } },
        include: { doctor: { select: { doctorCode: true } }, branch: { select: { branchCode: true } } },
      });
      return {
        status: 'OK',
        rows: rows.map((r) => ({
          doctorCode: r.doctor.doctorCode,
          branchCode: r.branch.branchCode,
          date: formatDateOnly(r.businessDate),
          startAt: r.startAt.toISOString(),
          capacity: r.capacity,
          booked: r.bookedCount,
          held: r.heldCount,
          status: r.status,
        })),
      };
    }
    case 'consultations':
    case 'avg-consultation-duration':
    case 'new-vs-followup': {
      const rows = await prisma.clinicalEncounter.findMany({
        where: { organizationId, ...docFilter, ...branchFilter, consultationDate: { gte: fromD, lte: toD } },
        select: {
          encounterNumber: true,
          consultationDate: true,
          consultationMode: true,
          status: true,
          startedAt: true,
          completedAt: true,
          doctor: { select: { doctorCode: true } },
          branch: { select: { branchCode: true } },
        },
      });
      return {
        status: 'OK',
        rows: rows.map((r) => ({
          encounterNumber: r.encounterNumber,
          doctorCode: r.doctor.doctorCode,
          branchCode: r.branch.branchCode,
          consultationDate: formatDateOnly(r.consultationDate),
          mode: r.consultationMode,
          status: r.status,
          durationMinutes: r.completedAt
            ? Math.max(0, Math.round((r.completedAt.getTime() - r.startedAt.getTime()) / 60000))
            : null,
        })),
      };
    }
    case 'waiting-time': {
      const rows = await prisma.doctorQueueEntry.findMany({
        where: { organizationId, ...docFilter, ...branchFilter, queueDate: { gte: fromD, lte: toD } },
        select: {
          queueDate: true,
          status: true,
          checkedInAt: true,
          consultationStartAt: true,
          doctor: { select: { doctorCode: true } },
        },
      });
      return {
        status: 'OK',
        rows: rows.map((r) => ({
          doctorCode: r.doctor.doctorCode,
          date: formatDateOnly(r.queueDate),
          status: r.status,
          waitMinutes: r.consultationStartAt
            ? Math.max(0, Math.round((r.consultationStartAt.getTime() - r.checkedInAt.getTime()) / 60000))
            : null,
        })),
      };
    }
    case 'prescriptions': {
      const rows = await prisma.doctorPrescription.findMany({
        where: { organizationId, ...docFilter, ...branchFilter, prescriptionDate: { gte: fromD, lte: toD } },
        select: {
          prescriptionNumber: true,
          prescriptionDate: true,
          status: true,
          doctor: { select: { doctorCode: true } },
          branch: { select: { branchCode: true } },
          _count: { select: { items: true } },
        },
      });
      return {
        status: 'OK',
        rows: rows.map((r) => ({
          prescriptionNumber: r.prescriptionNumber,
          doctorCode: r.doctor.doctorCode,
          branchCode: r.branch.branchCode,
          date: formatDateOnly(r.prescriptionDate),
          itemCount: r._count.items,
          status: r.status,
        })),
      };
    }
    case 'investigation-requests':
    case 'pending-lab-review': {
      const rows = await prisma.doctorInvestigationRequest.findMany({
        where: { organizationId, ...docFilter, ...branchFilter },
        include: { items: true, doctor: { select: { doctorCode: true } } },
        orderBy: { requestedAt: 'desc' },
        take: 500,
      });
      return {
        status: 'OK',
        rows: rows.map((r) => ({
          requestNumber: r.investigationRequestNumber,
          doctorCode: r.doctor.doctorCode,
          type: r.investigationType,
          priority: r.priority,
          status: r.status,
          pendingItems: r.items.filter((i) => !i.reviewedAt).length,
        })),
      };
    }
    case 'follow-up-due': {
      const rows = await prisma.doctorFollowUp.findMany({
        where: { organizationId, ...docFilter, ...branchFilter, recommendedDate: { gte: fromD, lte: toD } },
        include: { doctor: { select: { doctorCode: true } } },
      });
      return {
        status: 'OK',
        rows: rows.map((r) => ({
          followUpNumber: r.followUpNumber,
          doctorCode: r.doctor.doctorCode,
          recommendedDate: formatDateOnly(r.recommendedDate),
          eligibilityStatus: r.eligibilityStatus,
          status: r.status,
        })),
      };
    }
    case 'doctor-revenue':
    case 'branch-revenue': {
      if (!doctorIntegrations.billing.isAvailable) {
        return {
          status: 'INTEGRATION_UNAVAILABLE',
          message:
            'Collected consultation revenue requires verified Billing & Payment module records. Revenue is never fabricated from consultation fees alone.',
          rows: [],
        };
      }
      const summary = await doctorIntegrations.billing.getConsultationRevenue(organizationId, filters);
      const list = code === 'doctor-revenue' ? summary.byDoctor : summary.byBranch;
      return {
        status: 'OK',
        rows: list.map((x) => ({
          ...x,
          currency: summary.currency,
        })),
      };
    }
    case 'daily-appointments':
    case 'monthly-appointments':
    case 'cancelled-appointments':
    case 'no-shows': {
      if (!doctorIntegrations.appointment.isAvailable) {
        return {
          status: 'INTEGRATION_UNAVAILABLE',
          message: 'Appointment reports require the central Appointment & Receptionist module.',
          rows: [],
        };
      }
      return { status: 'OK', rows: [] };
    }
    default:
      throw ApiError.notFound(`Unknown report code: ${code}`, 'REPORT_NOT_FOUND');
  }
}

export const doctorReportsRouter = Router();
doctorReportsRouter.use(authenticate, requireOnboardedUser);

doctorReportsRouter.get('/catalog', async (_req, res) => {
  sendSuccess(res, 200, 'Doctor report catalog fetched', { reports: DOCTOR_REPORT_CATALOG });
});

doctorReportsRouter.get(
  '/:reportCode',
  validate({
    params: z.object({ reportCode: z.string().min(2).max(80) }),
    query: z.object({
      fromDate: z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid date').optional(),
      toDate: z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid date').optional(),
      branchId: z.string().uuid().optional(),
      doctorId: z.string().uuid().optional(),
      format: z.enum(['json', 'csv', 'xlsx']).default('json'),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const code = getParam(req, 'reportCode');
      const q = getValidatedQuery<{
        fromDate?: string;
        toDate?: string;
        branchId?: string;
        doctorId?: string;
        format: 'json' | 'csv' | 'xlsx';
      }>(res);

      const metaDef = DOCTOR_REPORT_CATALOG.find((r) => r.code === code);
      if (!metaDef) throw ApiError.notFound('Report not found', 'REPORT_NOT_FOUND');

      await doctorAccessService.assertCapability(
        auth,
        metaDef.requiresRevenue
          ? 'DOCTOR_REVENUE_VIEW'
          : q.format === 'json'
            ? 'DOCTOR_REPORT_VIEW'
            : 'DOCTOR_REPORT_EXPORT',
        'READ',
        q.branchId,
      );

      const today = getTodayIsoDateInTimezone();
      const filters = {
        fromDate: q.fromDate ?? addDaysIso(today, -30),
        toDate: q.toDate ?? today,
        branchId: q.branchId,
        doctorId: q.doctorId,
      };

      const result = await runDoctorReport(auth.organizationId, code, filters);

      if (q.format === 'csv' || q.format === 'xlsx') {
        await prisma.doctorReportExportLog.create({
          data: {
            organizationId: auth.organizationId,
            reportCode: code,
            format: q.format.toUpperCase(),
            filters,
            rowCount: result.rows.length,
            exportedBy: auth.userId,
          },
        });
        await auditService.record({
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'DOCTOR_REPORT_EXPORTED',
          entityType: 'DoctorReport',
          entityId: code,
          requestId: getAuditMeta(req, res).requestId,
          metadata: { format: q.format, rowCount: result.rows.length },
        });
      }

      if (q.format === 'csv') {
        const headers = result.rows.length > 0 ? Object.keys(result.rows[0]!) : ['status'];
        const lines = [headers.map(csvEscapeFormulaSafe).join(',')];
        for (const r of result.rows) {
          lines.push(headers.map((h) => csvEscapeFormulaSafe(r[h])).join(','));
        }
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${code}.csv"`);
        res.status(200).send(Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8'));
        return;
      }

      if (q.format === 'xlsx') {
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet(code.slice(0, 31));
        if (result.rows.length > 0) {
          const headers = Object.keys(result.rows[0]!);
          ws.columns = headers.map((h) => ({ header: h, key: h, width: 22 }));
          for (const r of result.rows) {
            const safe: Record<string, string | number> = {};
            for (const h of headers) {
              safe[h] = sanitizeSpreadsheetCell(r[h] === null ? '' : String(r[h]));
            }
            ws.addRow(safe);
          }
        }
        const buf = Buffer.from(await wb.xlsx.writeBuffer());
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="${code}.xlsx"`);
        res.status(200).send(buf);
        return;
      }

      sendSuccess(res, 200, `Doctor report ${code} fetched`, {
        reportCode: code,
        reportName: metaDef.name,
        filters,
        ...result,
        totalRows: result.rows.length,
      });
    } catch (err) {
      next(err);
    }
  },
);
