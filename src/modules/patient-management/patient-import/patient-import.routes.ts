import ExcelJS from 'exceljs';
import type { PatientBloodGroup, PatientGender, PatientRegistrationSource, Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../../config/database.js';
import { env } from '../../../config/env.js';
import { authenticate } from '../../../middlewares/authenticate.js';
import { validate } from '../../../middlewares/validate.js';
import { ApiError } from '../../../utils/apiError.js';
import { sendSuccess } from '../../../utils/response.js';
import { requireOnboardedUser } from '../../access/authorization.service.js';
import { auditService } from '../../audit/audit.service.js';
import { patientAccessService } from '../patient-access/patient-access.service.js';
import {
  cleanupTempFile,
  patientSpreadsheetUploadMiddleware,
  validateWithPatientFileCleanup,
} from '../patient-documents/patient-upload.js';
import { patientDuplicatesService } from '../patient-duplicates/patient-duplicates.service.js';
import {
  csvEscapeFormulaSafe,
  isValidIsoCalendarDate,
  normalizeEmail,
  normalizePhoneNumber,
} from '../patient.constants.js';
import { getAuditMeta, getAuth, getParam, getValidatedBody } from '../patient.helpers.js';
import { patientRegistrationService } from '../patient-registration/patient-registration.service.js';

export const IMPORT_TEMPLATE_HEADERS = [
  'External Patient ID',
  'First Name',
  'Middle Name',
  'Last Name',
  'Date of Birth',
  'Approximate Age',
  'Gender',
  'Primary Mobile',
  'WhatsApp Number',
  'Email',
  'Blood Group',
  'Address',
  'City',
  'State',
  'Pincode',
  'Registration Branch Code',
  'Registration Date',
  'Registration Source',
] as const;

export async function buildImportTemplateWorkbook(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Dr. Rajeev's Abhi Healthcare ERP";
  const ws = wb.addWorksheet('Patients Template');
  ws.addRow([...IMPORT_TEMPLATE_HEADERS]);
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F4C81' } };
  ws.addRow([
    'EXT-DEMO-001',
    'Rahul',
    '',
    'Kumar',
    '1995-05-12',
    '',
    'MALE',
    '+919876543210',
    '+919876543210',
    'rahul@example.com',
    'B_POS',
    '12 Example Street',
    'Delhi',
    'Delhi',
    '110001',
    'BR-0001',
    '2026-12-30',
    'IMPORT',
  ]);
  ws.columns.forEach((c) => {
    c.width = 20;
  });
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function stripFormulaLead(val: string): string {
  const t = val.trim();
  return /^[=+\-@\t\r]/.test(t) && !/^\+\d/.test(t) ? t.replace(/^[=+\-@\t\r]+/, '') : t;
}

function parseGender(raw: string): PatientGender {
  const v = raw.trim().toUpperCase();
  if (v === 'M' || v === 'MALE') return 'MALE';
  if (v === 'F' || v === 'FEMALE') return 'FEMALE';
  if (v === 'OTHER') return 'OTHER';
  return 'UNKNOWN';
}

function parseBloodGroup(raw: string): PatientBloodGroup {
  const map: Record<string, PatientBloodGroup> = {
    'A+': 'A_POS', A_POS: 'A_POS',
    'A-': 'A_NEG', A_NEG: 'A_NEG',
    'B+': 'B_POS', B_POS: 'B_POS',
    'B-': 'B_NEG', B_NEG: 'B_NEG',
    'AB+': 'AB_POS', AB_POS: 'AB_POS',
    'AB-': 'AB_NEG', AB_NEG: 'AB_NEG',
    'O+': 'O_POS', O_POS: 'O_POS',
    'O-': 'O_NEG', O_NEG: 'O_NEG',
  };
  return map[raw.trim().toUpperCase()] ?? 'UNKNOWN';
}

export const patientImportRouter = Router();
patientImportRouter.use(authenticate, requireOnboardedUser);

patientImportRouter.get('/template', async (req, res, next) => {
  try {
    const auth = getAuth(req);
    await patientAccessService.assertCapability(auth, 'PATIENT_IMPORT', 'READ');
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    if (format === 'csv') {
      const csv = `${IMPORT_TEMPLATE_HEADERS.map(csvEscapeFormulaSafe).join(',')}\n`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="patient-import-template.csv"');
      res.send(csv);
      return;
    }
    const buf = await buildImportTemplateWorkbook();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="patient-import-template.xlsx"');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

patientImportRouter.post(
  '/preview',
  validateWithPatientFileCleanup(patientSpreadsheetUploadMiddleware),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      await patientAccessService.assertCapability(auth, 'PATIENT_IMPORT', 'WRITE');
      if (!req.file) throw ApiError.validation([{ field: 'file', message: 'CSV or XLSX file is required' }]);

      const fs = await import('node:fs/promises');
      const fileBuf = await fs.readFile(req.file.path);
      const isXlsx = req.file.originalname.toLowerCase().endsWith('.xlsx');
      const idempotencyKey = typeof req.body.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
        ? req.body.idempotencyKey.trim()
        : undefined;

      if (idempotencyKey) {
        const existingBatch = await prisma.patientImportBatch.findUnique({
          where: { organizationId_idempotencyKey: { organizationId: auth.organizationId, idempotencyKey } },
          include: { rows: { orderBy: { rowNumber: 'asc' }, take: 50 } },
        });
        if (existingBatch) {
          await cleanupTempFile(req.file);
          sendSuccess(res, 200, 'Existing import batch returned (idempotent)', existingBatch);
          return;
        }
      }

      const rawRows: Array<Record<string, string>> = [];
      if (isXlsx) {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(fileBuf as unknown as ArrayBuffer);
        const ws = wb.worksheets[0];
        if (!ws) throw ApiError.validation([{ field: 'file', message: 'Workbook contains no sheets' }]);
        const headers: string[] = [];
        ws.getRow(1).eachCell({ includeEmpty: false }, (cell, col) => {
          headers[col - 1] = String(cell.value ?? '').trim();
        });
        ws.eachRow({ includeEmpty: false }, (row, rowNum) => {
          if (rowNum === 1) return;
          const obj: Record<string, string> = {};
          headers.forEach((h, idx) => {
            if (h) obj[h] = stripFormulaLead(String(row.getCell(idx + 1).value ?? ''));
          });
          rawRows.push(obj);
        });
      } else {
        const lines = fileBuf.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim().length > 0);
        if (lines.length < 2) throw ApiError.validation([{ field: 'file', message: 'CSV must contain a header row and at least one data row' }]);
        const headers = parseCsvLine(lines[0]!);
        for (let i = 1; i < lines.length; i++) {
          const vals = parseCsvLine(lines[i]!);
          const obj: Record<string, string> = {};
          headers.forEach((h, idx) => {
            if (h) obj[h] = stripFormulaLead(vals[idx] ?? '');
          });
          rawRows.push(obj);
        }
      }

      if (rawRows.length > env.PATIENT_IMPORT_MAX_ROWS) {
        throw ApiError.validation([{ field: 'file', message: `Import exceeds max rows (${env.PATIENT_IMPORT_MAX_ROWS})` }]);
      }

      const branches = await prisma.branch.findMany({
        where: { organizationId: auth.organizationId, deletedAt: null },
        select: { id: true, branchCode: true },
      });
      const branchByCode = new Map(branches.map((b) => [b.branchCode.toUpperCase(), b.id]));

      let validCount = 0;
      let invalidCount = 0;
      let dupCount = 0;
      const preparedRows: Array<{
        rowNumber: number;
        rawData: Prisma.InputJsonValue;
        normalizedData: Prisma.InputJsonValue | undefined;
        status: 'VALID' | 'INVALID' | 'DUPLICATE_WARNING';
        errors: string[];
        duplicateMatches: unknown;
      }> = [];

      const seenInFile = new Set<string>();

      for (let i = 0; i < rawRows.length; i++) {
        const r = rawRows[i]!;
        const errors: string[] = [];
        const firstName = (r['First Name'] ?? '').trim();
        const dob = (r['Date of Birth'] ?? '').trim();
        const approxStr = (r['Approximate Age'] ?? '').trim();
        const mobile = (r['Primary Mobile'] ?? '').trim();
        const email = (r['Email'] ?? '').trim();
        const branchCode = (r['Registration Branch Code'] ?? '').trim().toUpperCase();
        const branchId = branchByCode.get(branchCode);

        if (!firstName) errors.push('First Name is required');
        if (!branchId) errors.push(`Invalid Registration Branch Code: ${branchCode || '(empty)'}`);
        if (dob && !isValidIsoCalendarDate(dob)) errors.push(`Invalid Date of Birth: ${dob}`);
        const approxAge = approxStr ? Number(approxStr) : null;
        if (approxStr && (Number.isNaN(approxAge) || approxAge! < 0 || approxAge! > 150)) {
          errors.push(`Invalid Approximate Age: ${approxStr}`);
        }
        const normMobile = mobile ? normalizePhoneNumber(mobile) : null;
        if (mobile && !normMobile) errors.push(`Invalid Primary Mobile: ${mobile}`);
        const normEmail = email ? normalizeEmail(email) : null;

        let dupMatches: unknown = null;
        let status: 'VALID' | 'INVALID' | 'DUPLICATE_WARNING' = 'VALID';

        if (errors.length > 0) {
          status = 'INVALID';
          invalidCount++;
        } else {
          const intraKey = `${firstName.toLowerCase()}:${normMobile ?? ''}:${dob}`;
          if (seenInFile.has(intraKey)) {
            status = 'DUPLICATE_WARNING';
            dupMatches = { reason: 'DUPLICATE_WITHIN_FILE' };
            dupCount++;
          } else {
            seenInFile.add(intraKey);
            const dup = await patientDuplicatesService.findDuplicateCandidates(auth.organizationId, {
              firstName,
              lastName: r['Last Name'] ?? '',
              mobileNumber: normMobile,
              email: normEmail,
              dateOfBirth: dob || null,
            });
            if (dup.classification === 'HIGH_CONFIDENCE_MATCH' || dup.classification === 'EXACT_IDENTIFIER_MATCH') {
              status = 'DUPLICATE_WARNING';
              dupMatches = dup;
              dupCount++;
            } else {
              validCount++;
            }
          }
        }

        preparedRows.push({
          rowNumber: i + 1,
          rawData: r as Prisma.InputJsonValue,
          normalizedData: errors.length === 0 ? ({
            registrationBranchId: branchId,
            firstName,
            middleName: (r['Middle Name'] ?? '').trim() || undefined,
            lastName: (r['Last Name'] ?? '').trim() || undefined,
            dateOfBirth: dob || null,
            approximateAge: dob ? null : approxAge,
            gender: parseGender(r['Gender'] ?? ''),
            bloodGroup: parseBloodGroup(r['Blood Group'] ?? ''),
            mobileNumber: mobile || null,
            whatsappNumber: (r['WhatsApp Number'] ?? '').trim() || null,
            email: normEmail,
            externalPatientId: (r['External Patient ID'] ?? '').trim() || undefined,
            registrationSource: ((r['Registration Source'] ?? '').trim().toUpperCase() || 'IMPORT') as PatientRegistrationSource,
          } as Prisma.InputJsonValue) : undefined,
          status,
          errors,
          duplicateMatches: dupMatches,
        });
      }

      const batch = await prisma.$transaction(async (tx) => {
        const b = await tx.patientImportBatch.create({
          data: {
            organizationId: auth.organizationId,
            fileName: req.file!.originalname,
            fileType: isXlsx ? 'XLSX' : 'CSV',
            idempotencyKey: idempotencyKey ?? null,
            status: 'PREVIEWED',
            totalRows: preparedRows.length,
            validRows: validCount,
            invalidRows: invalidCount,
            duplicateRows: dupCount,
            uploadedBy: auth.userId,
          },
        });
        if (preparedRows.length > 0) {
          await tx.patientImportRow.createMany({
            data: preparedRows.map((pr) => ({
              batchId: b.id,
              rowNumber: pr.rowNumber,
              rawData: pr.rawData,
              normalizedData: pr.normalizedData,
              status: pr.status,
              errors: pr.errors as Prisma.InputJsonValue,
              duplicateMatches: (pr.duplicateMatches ?? undefined) as Prisma.InputJsonValue | undefined,
            })),
          });
        }
        await auditService.record({
          organizationId: auth.organizationId,
          actorId: auth.userId,
          action: 'PATIENT_IMPORT_PREVIEWED',
          entityType: 'PatientImportBatch',
          entityId: b.id,
          requestId: getAuditMeta(req, res).requestId,
          metadata: { totalRows: preparedRows.length, validCount, invalidCount, dupCount },
        }, tx);
        return b;
      });

      await cleanupTempFile(req.file);
      sendSuccess(res, 201, 'Patient import dry-run preview ready', { batch, previewRows: preparedRows.slice(0, 50) });
    } catch (err) {
      await cleanupTempFile(req.file);
      next(err);
    }
  },
);

patientImportRouter.post(
  '/:id/confirm',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({ skipDuplicates: z.boolean().default(true) }).optional(),
  }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      const batchId = getParam(req, 'id');
      const body = getValidatedBody<{ skipDuplicates?: boolean }>(req, res);
      await patientAccessService.assertCapability(auth, 'PATIENT_IMPORT', 'WRITE');

      const batch = await prisma.patientImportBatch.findFirst({
        where: { id: batchId, organizationId: auth.organizationId },
        include: { rows: { orderBy: { rowNumber: 'asc' } } },
      });
      if (!batch) throw ApiError.notFound('Import batch not found', 'IMPORT_BATCH_NOT_FOUND');
      if (batch.status !== 'PREVIEWED') {
        throw ApiError.conflict(`Import batch already processed (status: ${batch.status})`, 'IMPORT_ALREADY_PROCESSED');
      }

      await prisma.patientImportBatch.update({
        where: { id: batchId },
        data: { status: 'CONFIRMING', confirmedBy: auth.userId, confirmedAt: new Date() },
      });

      let imported = 0;
      let skipped = 0;
      let failed = 0;

      for (const row of batch.rows) {
        if (row.status === 'INVALID' || (row.status === 'DUPLICATE_WARNING' && body?.skipDuplicates !== false)) {
          await prisma.patientImportRow.update({ where: { id: row.id }, data: { status: 'SKIPPED' } });
          skipped++;
          continue;
        }
        try {
          const data = row.normalizedData as Record<string, unknown>;
          const created = await patientRegistrationService.registerPatient(
            auth,
            {
              registrationBranchId: data.registrationBranchId as string,
              firstName: data.firstName as string,
              middleName: data.middleName as string | undefined,
              lastName: data.lastName as string | undefined,
              dateOfBirth: (data.dateOfBirth as string | null) ?? null,
              approximateAge: (data.approximateAge as number | null) ?? null,
              gender: (data.gender as PatientGender) ?? 'UNKNOWN',
              bloodGroup: (data.bloodGroup as PatientBloodGroup) ?? 'UNKNOWN',
              mobileNumber: (data.mobileNumber as string | null) ?? null,
              whatsappNumber: (data.whatsappNumber as string | null) ?? null,
              email: (data.email as string | null) ?? null,
              externalPatientId: data.externalPatientId as string | undefined,
              registrationSource: 'IMPORT',
              registrationType: 'IMPORT',
              importReference: `BATCH:${batchId}:ROW:${row.rowNumber}`,
              idempotencyKey: `imp:${batchId}:${row.rowNumber}`,
              duplicateOverrideReason: row.status === 'DUPLICATE_WARNING' ? 'Confirmed by authorized import reviewer' : undefined,
            },
            getAuditMeta(req, res),
            { skipPermissionCheck: true },
          );
          await prisma.patientImportRow.update({
            where: { id: row.id },
            data: { status: 'IMPORTED', createdPatientId: created.patient.id, createdUhid: created.patient.uhid },
          });
          imported++;
        } catch (e) {
          failed++;
          await prisma.patientImportRow.update({
            where: { id: row.id },
            data: { status: 'FAILED', errors: [e instanceof Error ? e.message : 'Import row failed'] as Prisma.InputJsonValue },
          });
        }
      }

      const finalStatus = failed > 0 ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED';
      const finished = await prisma.patientImportBatch.update({
        where: { id: batchId },
        data: { status: finalStatus, importedRows: imported, skippedRows: skipped, failedRows: failed, completedAt: new Date() },
      });
      await auditService.record({
        organizationId: auth.organizationId,
        actorId: auth.userId,
        action: 'PATIENT_IMPORT_CONFIRMED',
        entityType: 'PatientImportBatch',
        entityId: batchId,
        requestId: getAuditMeta(req, res).requestId,
        metadata: { imported, skipped, failed },
      });
      sendSuccess(res, 200, 'Patient import completed', finished);
    } catch (err) {
      next(err);
    }
  },
);

patientImportRouter.get(
  '/:id/status',
  validate({ params: z.object({ id: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      await patientAccessService.assertCapability(auth, 'PATIENT_IMPORT', 'READ');
      const batch = await prisma.patientImportBatch.findFirst({
        where: { id: getParam(req, 'id'), organizationId: auth.organizationId },
      });
      if (!batch) throw ApiError.notFound('Import batch not found', 'IMPORT_BATCH_NOT_FOUND');
      sendSuccess(res, 200, 'Import batch status fetched', batch);
    } catch (err) {
      next(err);
    }
  },
);

patientImportRouter.get(
  '/:id/errors',
  validate({ params: z.object({ id: z.string().uuid() }) }),
  async (req, res, next) => {
    try {
      const auth = getAuth(req);
      await patientAccessService.assertCapability(auth, 'PATIENT_IMPORT', 'READ');
      const batch = await prisma.patientImportBatch.findFirst({
        where: { id: getParam(req, 'id'), organizationId: auth.organizationId },
      });
      if (!batch) throw ApiError.notFound('Import batch not found', 'IMPORT_BATCH_NOT_FOUND');
      const rows = await prisma.patientImportRow.findMany({
        where: { batchId: batch.id, status: { in: ['INVALID', 'FAILED', 'DUPLICATE_WARNING'] } },
        orderBy: { rowNumber: 'asc' },
      });
      sendSuccess(res, 200, 'Import error rows fetched', { batchId: batch.id, rows });
    } catch (err) {
      next(err);
    }
  },
);
