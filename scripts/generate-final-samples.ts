import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { generateBrandedLetterPdf } from '../src/modules/hrms/phase13/phase13-pdf.service.js';

const OUT_DIR = path.resolve(process.cwd(), 'docs/samples/final-hrms');

async function writePdf(filename: string, title: string, ref: string, paragraphs: string[], keyValues: Array<{ label: string; value: string }>) {
  const buf = await generateBrandedLetterPdf({
    organizationName: 'SYNTHETIC HEALTHCARE ERP (SAMPLE)',
    documentTitle: title,
    referenceNumber: ref,
    issueDate: '2026-12-29',
    recipientName: 'Sample Employee Name',
    recipientMeta: ['Employee Code: EMP-SAMPLE-001', 'Branch: Sample Branch A'],
    paragraphs,
    keyValues,
    isSample: true,
    footerNote: 'SAMPLE ARTIFACT — SYNTHETIC DATA ONLY — NOT A REAL EMPLOYMENT OR FINANCIAL DOCUMENT',
  });
  fs.writeFileSync(path.join(OUT_DIR, filename), buf);
}

async function writeXlsx(filename: string, sheetName: string, headers: string[], rows: Array<Array<string | number>>) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  ws.addRow(['SAMPLE ARTIFACT — SYNTHETIC DATA ONLY']);
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  ws.columns.forEach((col) => { col.width = 22; });
  await wb.xlsx.writeFile(path.join(OUT_DIR, filename));
}

async function main(): Promise<void> {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  await writePdf('sample-recruitment-offer.pdf', 'OFFER OF EMPLOYMENT (SAMPLE)', 'OFR-SAMPLE-0001',
    ['We are pleased to extend this sample offer of employment for the role of Senior Pharmacist.'],
    [{ label: 'Annual CTC', value: '₹ 6,00,000.00' }, { label: 'Proposed Joining', value: '2027-02-01' }]);

  await writePdf('sample-probation-confirmation.pdf', 'CONFIRMATION LETTER (SAMPLE)', 'CNF-SAMPLE-0001',
    ['Your employment is confirmed following successful completion of probation.'],
    [{ label: 'Confirmation Date', value: '2027-05-01' }, { label: 'Status', value: 'CONFIRMED' }]);

  await writePdf('sample-increment-letter.pdf', 'SALARY INCREMENT LETTER (SAMPLE)', 'INC-SAMPLE-0001',
    ['Your monthly gross salary has been revised as detailed below.'],
    [{ label: 'Previous Gross', value: '₹ 50,000.00' }, { label: 'Increment (10%)', value: '₹ 5,000.00' }, { label: 'New Gross', value: '₹ 55,000.00' }]);

  await writePdf('sample-promotion-letter.pdf', 'PROMOTION LETTER (SAMPLE)', 'PRM-SAMPLE-0001',
    ['Congratulations on your promotion to Senior Pharmacist.'],
    [{ label: 'Previous Role', value: 'Pharmacist' }, { label: 'New Role', value: 'Senior Pharmacist' }]);

  await writePdf('sample-transfer-letter.pdf', 'TRANSFER ORDER (SAMPLE)', 'TRF-SAMPLE-0001',
    ['This confirms your scheduled permanent transfer to Sample Branch B.'],
    [{ label: 'From Branch', value: 'Sample Branch A' }, { label: 'To Branch', value: 'Sample Branch B' }]);

  await writePdf('sample-training-certificate.pdf', 'CERTIFICATE OF COMPLETION (SAMPLE)', 'CERT-SAMPLE-0001',
    ['Successfully completed the Clinical Safety & Fire Drill training program.'],
    [{ label: 'Score', value: '92.00 / 100' }, { label: 'Valid Until', value: '2027-12-29' }]);

  await writePdf('sample-asset-handover.pdf', 'ASSET HANDOVER RECORD (SAMPLE)', 'AST-SAMPLE-0001',
    ['Receipt and acknowledgment of assigned company equipment.'],
    [{ label: 'Asset Code', value: 'AST-000001' }, { label: 'Condition', value: 'NEW' }]);

  await writePdf('sample-disciplinary-notice.pdf', 'WRITTEN WARNING NOTICE (SAMPLE)', 'NTC-SAMPLE-0001',
    ['This sample notice documents a formal explanation request per HR policy.'],
    [{ label: 'Case Number', value: 'DSC-SAMPLE-0001' }, { label: 'Response Due', value: '2027-01-10' }]);

  await writePdf('sample-experience-letter.pdf', 'EXPERIENCE CERTIFICATE (SAMPLE)', 'EXP-SAMPLE-0001',
    ['This certifies employment from 2023-06-01 to 2026-12-31.'],
    [{ label: 'Designation', value: 'Pharmacist' }, { label: 'Period', value: '2023-06-01 to 2026-12-31' }]);

  await writePdf('sample-relieving-letter.pdf', 'RELIEVING LETTER (SAMPLE)', 'REL-SAMPLE-0001',
    ['Relieved cleanly from duties effective close of business on 2026-12-31.'],
    [{ label: 'Last Working Date', value: '2026-12-31' }, { label: 'Clearance', value: 'COMPLETED' }]);

  await writePdf('sample-final-settlement.pdf', 'FULL & FINAL SETTLEMENT (SAMPLE)', 'FNF-SAMPLE-0001',
    ['Exact Decimal settlement arithmetic sample fixture.'],
    [
      { label: '[+] Pending Salary', value: '₹ 20,000.00' },
      { label: '[+] Approved Overtime', value: '₹ 2,000.00' },
      { label: '[+] Leave Encashment', value: '₹ 5,000.00' },
      { label: '[+] Pending Reimbursement', value: '₹ 3,000.00' },
      { label: '[-] Authorized Loan Recovery', value: '₹ 4,000.00' },
      { label: '[-] Authorized Deductions', value: '₹ 1,000.00' },
      { label: 'Total Earnings', value: '₹ 30,000.00' },
      { label: 'Total Recoveries', value: '₹ 5,000.00' },
      { label: 'Net Payable', value: '₹ 25,000.00' },
    ]);

  await writePdf('sample-employee-lifecycle-report.pdf', 'EMPLOYEE LIFECYCLE REPORT (SAMPLE)', 'RPT-LC-0001',
    ['Synthetic lifecycle timeline: Joined -> Confirmed -> Promoted -> Incremented -> Transferred -> Exited.'],
    [{ label: 'Total Events', value: '6' }]);

  await writePdf('sample-hr-dashboard-report.pdf', 'HR DASHBOARD SUMMARY (SAMPLE)', 'RPT-DB-0001',
    ['Synthetic overview snapshot of headcount, recruitment, training, assets, and exits.'],
    [{ label: 'Active Employees', value: '100' }, { label: 'Open Vacancies', value: '5' }]);

  await writeXlsx('sample-employee-master.xlsx', 'Employees', ['Code', 'Name', 'Branch', 'Department', 'Status'],
    [['EMP-0001', 'Sample Employee A', 'Branch A', 'Pharmacy', 'ACTIVE'], ['EMP-0002', 'Sample Employee B', 'Branch B', 'Clinical', 'ACTIVE']]);

  await writeXlsx('sample-asset-register.xlsx', 'Assets', ['Asset Code', 'Name', 'Category', 'Status', 'Value INR'],
    [['AST-000001', 'Sample Laptop', 'Laptop', 'ASSIGNED', 75000], ['AST-000002', 'Sample Tablet', 'Tablet', 'AVAILABLE', 25000]]);

  await writeXlsx('sample-training-report.xlsx', 'Training', ['Code', 'Program', 'Enrolled', 'Passed', 'Completion %'],
    [['TRN-0001', 'Fire Safety Drill', 20, 19, 95]]);

  await writeXlsx('sample-recruitment-report.xlsx', 'Recruitment', ['Job Code', 'Title', 'Vacancies', 'Filled', 'Status'],
    [['JOB-000001', 'Pharmacist', 2, 1, 'OPEN']]);

  await writeXlsx('sample-employee-exit-report.xlsx', 'Exits', ['Code', 'LWD', 'Clearance', 'Net Payable INR'],
    [['EMP-0099', '2026-12-31', 'COMPLETED', 25000]]);

  await writeXlsx('sample-full-hrms-report.xlsx', 'Overview', ['Metric', 'Sample Value'],
    [['Total Employees', 100], ['Open Vacancies', 5], ['Active Assets', 40], ['Completed Trainings', 19], ['Pending Settlements', 1]]);

  const files = fs.readdirSync(OUT_DIR);
  process.stdout.write(`Generated ${files.length} SAMPLE artifacts in docs/samples/final-hrms/\n`);
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
