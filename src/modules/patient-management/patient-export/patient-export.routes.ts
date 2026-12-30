import ExcelJS from 'exceljs';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { auditService } from '../../audit/audit.service.js';
import { patientAccessService } from '../patient-access/patient-access.service.js';
import {
  calculatePatientAge,
  csvEscapeFormulaSafe,
  formatDateOnly,
  isValidIsoCalendarDate,
  maskEmail,
  maskPhoneNumber,
  parseIsoDateOnly,
} from '../patient.constants.js';
import { getAuditMeta, getAuth, getValidatedQuery } from '../patient.helpers.js';

const isoDate = z.string().refine((v) => isValidIsoCalendarDate(v), 'Invalid YYYY-MM-DD date');

function sanitizeExcelCell(value: unknown): string | number {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return value;
  const s =
    typeof value === 'string'
      ? value
      : typeof value === 'boolean' || typeof value === 'bigint'
        ? String(value)
        : value instanceof Date
          ? value.toISOString()
          : JSON.stringify(value);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

export const patientExportRouter = Router();
patientExportRouter.use(authenticate, requireOnboardedUser);

patientExportRouter.get(
  '/',
  validate({
    query: z.object({
      format: z.enum(['csv', 'xlsx', 'json']).default('csv'),
      branchId: z.string().uuid().optional(),
      fromDate: isoDate.optional(),
      toDate: isoDate.optional(),
      status: z.enum(['PROVISIONAL', 'ACTIVE', 'INACTIVE', 'ARCHIVED', 'MERGED', 'DECEASED']).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const q = getValidatedQuery<{
        format: 'csv' | 'xlsx' | 'json';
        branchId?: string;
        fromDate?: string;
        toDate?: string;
        status?: string;
      }>(res);
      await patientAccessService.assertCapability(auth, 'PATIENT_EXPORT', 'READ', q.branchId);

      // Standard directory export ALWAYS excludes sensitive clinical records & masks contacts!
      const rows = await prisma.patient.findMany({
        where: {
          organizationId: auth.organizationId,
          ...(q.branchId ? { registrationBranchId: q.branchId } : {}),
          ...(q.status ? { patientStatus: q.status as never } : { patientStatus: { not: 'MERGED' } }),
          ...(q.fromDate || q.toDate
            ? {
                registrationDate: {
                  ...(q.fromDate ? { gte: parseIsoDateOnly(q.fromDate) } : {}),
                  ...(q.toDate ? { lte: parseIsoDateOnly(q.toDate) } : {}),
                },
              }
            : {}),
        },
        include: { registrationBranch: { select: { branchCode: true, branchName: true } } },
        orderBy: { registeredAt: 'desc' },
        take: env.PATIENT_EXPORT_MAX_ROWS,
      });

      const exportRows = rows.map((p) => {
        const age = calculatePatientAge(p);
        return {
          uhid: p.uhid,
          displayName: p.displayName,
          age: age.ageYears ?? '',
          gender: p.gender,
          maskedMobile: maskPhoneNumber(p.mobileNumber) ?? '',
          maskedEmail: maskEmail(p.email) ?? '',
          branchCode: p.registrationBranch.branchCode,
          branchName: p.registrationBranch.branchName,
          registrationSource: p.registrationSource,
          registrationDate: formatDateOnly(p.registrationDate),
          status: p.patientStatus,
          verificationStatus: p.verificationStatus,
        };
      });

      await prisma.patientReportExportLog.create({
        data: {
          organizationId: auth.organizationId,
          reportCode: 'PATIENT_DIRECTORY_EXPORT',
          format: q.format.toUpperCase(),
          filters: q,
          rowCount: exportRows.length,
          exportedBy: auth.userId,
        },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'PATIENT_EXPORTED',
        entityType: 'PatientExport',
        entityId: auth.organizationId,
        requestId: getAuditMeta(req, res).requestId,
        metadata: { format: q.format, rowCount: exportRows.length },
      });

      if (q.format === 'json') {
        res.status(200).json({ success: true, count: exportRows.length, data: exportRows });
        return;
      }

      const headers = [
        'UHID',
        'Patient Name',
        'Age',
        'Gender',
        'Masked Mobile',
        'Masked Email',
        'Branch Code',
        'Branch Name',
        'Source',
        'Registration Date',
        'Status',
        'Verification',
      ];

      if (q.format === 'csv') {
        const lines = [
          headers.map(csvEscapeFormulaSafe).join(','),
          ...exportRows.map((r) =>
            [
              r.uhid,
              r.displayName,
              r.age,
              r.gender,
              r.maskedMobile,
              r.maskedEmail,
              r.branchCode,
              r.branchName,
              r.registrationSource,
              r.registrationDate,
              r.status,
              r.verificationStatus,
            ]
              .map(csvEscapeFormulaSafe)
              .join(','),
          ),
        ];
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="patient-directory.csv"');
        res.setHeader('Cache-Control', 'private, no-store');
        res.send(lines.join('\n'));
        return;
      }

      const wb = new ExcelJS.Workbook();
      wb.creator = "Dr. Rajeev's Abhi Healthcare ERP";
      const ws = wb.addWorksheet('Patient Directory');
      ws.addRow(headers);
      ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F4C81' } };
      for (const r of exportRows) {
        ws.addRow([
          sanitizeExcelCell(r.uhid),
          sanitizeExcelCell(r.displayName),
          sanitizeExcelCell(r.age),
          sanitizeExcelCell(r.gender),
          sanitizeExcelCell(r.maskedMobile),
          sanitizeExcelCell(r.maskedEmail),
          sanitizeExcelCell(r.branchCode),
          sanitizeExcelCell(r.branchName),
          sanitizeExcelCell(r.registrationSource),
          sanitizeExcelCell(r.registrationDate),
          sanitizeExcelCell(r.status),
          sanitizeExcelCell(r.verificationStatus),
        ]);
      }
      ws.columns.forEach((c) => {
        c.width = 18;
      });
      const buf = Buffer.from(await wb.xlsx.writeBuffer());
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="patient-directory.xlsx"');
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(buf);
    } catch (err) {
      next(err);
    }
  },
);
