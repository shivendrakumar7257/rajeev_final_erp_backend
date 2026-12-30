import fsp from 'node:fs/promises';
import path from 'node:path';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { resolveUnicodeFonts } from '../src/modules/hrms/id-cards/id-card.pdf.js';
import { generateConsentPdfBuffer } from '../src/modules/patient-management/patient-consents/patient-consents.routes.js';
import {
  generatePatientIdCardA4Pdf,
  generatePatientIdCardBulkPdf,
  generatePatientIdCardCr80Pdf,
} from '../src/modules/patient-management/patient-id-cards/patient-id-card.pdf.js';
import { buildImportTemplateWorkbook } from '../src/modules/patient-management/patient-import/patient-import.routes.js';

const OUT_DIR = path.resolve('docs/samples/phase17');

async function generateSimpleReportPdf(title: string, lines: Array<[string, string]>): Promise<Buffer> {
  const fonts = resolveUnicodeFonts();
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.registerFont('Regular', fonts.regular);
    doc.registerFont('Bold', fonts.bold);

    doc.save().font('Bold').fontSize(40).fillColor('#E2E8F0').rotate(-30, { origin: [300, 420] })
      .text('SAMPLE — FICTIONAL', 110, 400, { align: 'center' }).restore();

    doc.font('Bold').fontSize(16).fillColor('#0F4C81').text("Dr. Rajeev's Abhi Healthcare", { align: 'center' });
    doc.font('Bold').fontSize(13).fillColor('#0F172A').text(title, { align: 'center' });
    doc.moveTo(48, doc.y + 6).lineTo(547, doc.y + 6).strokeColor('#CBD5E1').stroke();
    doc.moveDown(1);

    for (const [k, v] of lines) {
      doc.font('Bold').fontSize(10).fillColor('#334155').text(`${k}: `, { continued: true });
      doc.font('Regular').fillColor('#0F172A').text(v);
      doc.moveDown(0.35);
    }

    doc.moveDown(2);
    doc.font('Regular').fontSize(8).fillColor('#64748B').text(
      'Generated strictly with fictional sample data for layout verification. No real patient information is contained in this document.',
    );
    doc.end();
  });
}

async function main(): Promise<void> {
  await fsp.mkdir(OUT_DIR, { recursive: true });

  const sampleCard = {
    organizationName: "Dr. Rajeev's Abhi Healthcare",
    clinicAddress: '12 Example Healthcare Plaza, Connaught Place, New Delhi 110001',
    contactPhone: '+91 11 4000 0000',
    primaryColor: '#0F4C81',
    secondaryColor: '#1E88E5',
    patientName: 'Rahul Kumar',
    uhid: 'DRW-2026-000001',
    registrationDateIso: '2026-12-30',
    cardNumber: 'PID-DRW-2026-000001-S1',
    verificationUrl: 'https://example.invalid/api/v1/public/patient-cards/verify/sample_opaque_token_0001',
    emergencyContactName: 'Priya Kumar (Spouse)',
    emergencyContactPhone: '+91 98XXXXXX22',
    isSample: true,
  };

  // 1. CR80 Patient ID Card PDF
  const cr80 = await generatePatientIdCardCr80Pdf(sampleCard);
  await fsp.writeFile(path.join(OUT_DIR, 'sample-patient-id-card.pdf'), cr80);

  // 2. A4 Patient ID Card PDF
  const a4 = await generatePatientIdCardA4Pdf(sampleCard);
  await fsp.writeFile(path.join(OUT_DIR, 'sample-patient-id-card-a4.pdf'), a4);

  // 3. Bulk Patient ID Card PDF
  const bulk = await generatePatientIdCardBulkPdf([
    sampleCard,
    { ...sampleCard, patientName: 'Priya Kumar', uhid: 'DRW-2026-000002', cardNumber: 'PID-DRW-2026-000002-S1', verificationUrl: 'https://example.invalid/api/v1/public/patient-cards/verify/sample_opaque_token_0002' },
    { ...sampleCard, patientName: 'Aarav Kumar', uhid: 'DRW-2026-000003', cardNumber: 'PID-DRW-2026-000003-S1', verificationUrl: 'https://example.invalid/api/v1/public/patient-cards/verify/sample_opaque_token_0003' },
  ]);
  await fsp.writeFile(path.join(OUT_DIR, 'sample-patient-id-card-bulk.pdf'), bulk);

  // 4. Registration Summary PDF
  const regPdf = await generateSimpleReportPdf('PATIENT REGISTRATION SUMMARY', [
    ['UHID', 'DRW-2026-000001'],
    ['Patient Name', 'Rahul Kumar'],
    ['Mobile (Masked)', '+91 98XXXXXX21'],
    ['Email (Masked)', 'ra***@example.com'],
    ['Date of Birth', '1995-05-12'],
    ['Gender', 'MALE'],
    ['Blood Group', 'B_POS'],
    ['Occupation', 'Software Engineer'],
    ['Preferred Language', 'Hindi'],
    ['Registration Branch', 'Delhi Central (BR-0001)'],
    ['Registration Source', 'WEBSITE'],
    ['Registration Date', '2026-12-30'],
    ['Patient Status', 'ACTIVE'],
  ]);
  await fsp.writeFile(path.join(OUT_DIR, 'sample-patient-registration.pdf'), regPdf);

  // 5. Consent PDF
  const consentPdf = await generateConsentPdfBuffer({
    organizationName: "Dr. Rajeev's Abhi Healthcare",
    organizationAddress: '12 Example Healthcare Plaza, Connaught Place, New Delhi 110001',
    patientName: 'Rahul Kumar',
    uhid: 'DRW-2026-000001',
    consentType: 'CLINICAL_TREATMENT',
    consentPurpose: 'Consent for homoeopathic clinical consultation, case taking, and prescribed care plan.',
    consentTextSnapshot:
      'I voluntarily consent to receive consultation and treatment services from Dr. Rajeev\'s Abhi Healthcare. I understand that my marketing communication consent is completely separate and optional, and that I may withdraw consent prospectively at any time.',
    language: 'en',
    consentMethod: 'DIGITAL_SIGNATURE',
    grantedBy: 'Rahul Kumar',
    grantedAtIso: '2026-12-30T00:00:00.000Z',
    status: 'ACTIVE',
    templateVersion: 1,
    isSample: true,
  });
  await fsp.writeFile(path.join(OUT_DIR, 'sample-patient-consent.pdf'), consentPdf);

  // 6. Registration Report PDF
  const repPdf = await generateSimpleReportPdf('DAILY PATIENT REGISTRATION REPORT (SAMPLE)', [
    ['Report Date', '2026-12-30'],
    ['Total Registrations', '3 (Fictional Sample)'],
    ['Delhi Central', '2'],
    ['Noida Clinic', '1'],
    ['Source — WEBSITE', '1'],
    ['Source — WALK_IN', '1'],
    ['Source — RECEPTION', '1'],
    ['Verified Contacts', '2'],
    ['Pending Verification', '1'],
  ]);
  await fsp.writeFile(path.join(OUT_DIR, 'sample-patient-registration-report.pdf'), repPdf);

  // 7. Import Template XLSX
  const tplBuf = await buildImportTemplateWorkbook();
  await fsp.writeFile(path.join(OUT_DIR, 'sample-patient-import-template.xlsx'), tplBuf);

  // 8. Directory Export XLSX
  const dirWb = new ExcelJS.Workbook();
  dirWb.creator = "Dr. Rajeev's Abhi Healthcare ERP";
  const dws = dirWb.addWorksheet('Patient Directory');
  dws.addRow(['UHID', 'Patient Name', 'Age', 'Gender', 'Masked Mobile', 'Branch', 'Source', 'Status']);
  dws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  dws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F4C81' } };
  dws.addRow(['DRW-2026-000001', 'Rahul Kumar', 31, 'MALE', '+91 98XXXXXX21', 'Delhi Central', 'WEBSITE', 'ACTIVE']);
  dws.addRow(['DRW-2026-000002', 'Priya Kumar', 29, 'FEMALE', '+91 98XXXXXX21', 'Delhi Central', 'RECEPTION', 'ACTIVE']);
  dws.addRow(['DRW-2026-000003', 'Aarav Kumar', 5, 'MALE', '+91 98XXXXXX21', 'Noida Clinic', 'WALK_IN', 'ACTIVE']);
  dws.columns.forEach((c) => { c.width = 20; });
  await fsp.writeFile(path.join(OUT_DIR, 'sample-patient-directory.xlsx'), Buffer.from(await dirWb.xlsx.writeBuffer()));

  // 9. Import Error Report XLSX
  const errWb = new ExcelJS.Workbook();
  errWb.creator = "Dr. Rajeev's Abhi Healthcare ERP";
  const ews = errWb.addWorksheet('Import Errors');
  ews.addRow(['Row Number', 'Status', 'First Name', 'Branch Code', 'Errors / Warnings']);
  ews.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ews.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFB91C1C' } };
  ews.addRow([2, 'INVALID', '', 'BR-0001', 'First Name is required']);
  ews.addRow([5, 'INVALID', 'Demo User', 'UNKNOWN-99', 'Invalid Registration Branch Code: UNKNOWN-99']);
  ews.addRow([8, 'DUPLICATE_WARNING', 'Rahul Kumar', 'BR-0001', 'HIGH_CONFIDENCE_MATCH with DRW-2026-000001']);
  ews.columns.forEach((c) => { c.width = 26; });
  await fsp.writeFile(path.join(OUT_DIR, 'sample-patient-import-errors.xlsx'), Buffer.from(await errWb.xlsx.writeBuffer()));

  console.log('Generated 9 Phase 17 sample artifacts in', OUT_DIR);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
