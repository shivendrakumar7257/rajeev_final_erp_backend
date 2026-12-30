import fs from 'node:fs/promises';
import path from 'node:path';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { generateTokenPdf } from '../src/modules/appointment-management/appointment-pdf.service.js';
import { generateInvoicePdf, generateReceiptPdf } from '../src/modules/billing-management/billing-pdf.service.js';
import {
  DEFAULT_APPOINTMENT_CONFIRMATION_EN,
  DEFAULT_APPOINTMENT_CONFIRMATION_HI,
  renderTemplateString,
} from '../src/modules/communication-management/communication-templates.service.js';

function simplePdf(title: string, lines: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 45, info: { Title: title } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.font('Helvetica-Bold').fontSize(16).fillColor('#0F4C81').text("Dr. Rajeev's Abhi Healthcare");
    doc.font('Helvetica-Bold').fontSize(13).fillColor('#000000').text(title);
    doc.moveDown(0.5);
    doc.moveTo(45, doc.y).lineTo(550, doc.y).stroke();
    doc.moveDown(0.8);
    doc.font('Helvetica').fontSize(10);
    for (const line of lines) doc.text(line).moveDown(0.25);
    doc.end();
  });
}

async function simpleXlsx(sheetName: string, headers: string[], rows: Array<Array<string | number>>): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  ws.addRow(headers);
  ws.getRow(1).font = { bold: true };
  for (const r of rows) ws.addRow(r);
  ws.columns.forEach((c) => { c.width = 22; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function main() {
  for (const dir of ['docs/samples/phase18', 'docs/samples/phase19', 'docs/samples/phase20', 'docs/samples/phase21']) {
    await fs.mkdir(dir, { recursive: true });
  }

  // Phase 18 samples
  await fs.writeFile('docs/samples/phase18/sample-reception-handover.pdf', await simplePdf('Reception Shift Handover Report', [
    'Branch: Delhi Central (DEL) | Counter: Front Desk 01 (FD-01)',
    'From: Riya Sharma (REC-0001) | To: Neha Verma (REC-0002)',
    'Opening Cash: INR 2,000.00 | Cash Collected: INR 15,000.00 | Cash Refunded: INR 1,000.00',
    'Expected Closing Cash: INR 16,000.00 | Actual Closing Cash: INR 15,800.00 | Discrepancy: INR -200.00',
    'Digital Collections (Separate): UPI INR 5,000.00 | Razorpay INR 9,000.00',
    'Status: DISCREPANCY_REVIEW — Pending Supervisor Approval',
  ]));
  await fs.writeFile('docs/samples/phase18/sample-counter-closing-report.pdf', await simplePdf('Counter Closing Report', [
    'Date: 2026-12-30 | Timezone: Asia/Kolkata',
    'Counter: Front Desk 01 | Receptionist: Riya Sharma (REC-0001)',
    'Physical Drawer Expected: INR 16,000.00 | Declared: INR 15,800.00',
    'Variance: INR -200.00 (Reason: Short change during peak hour)',
  ]));
  await fs.writeFile('docs/samples/phase18/sample-reception-daily-report.xlsx', await simpleXlsx(
    'Daily Reception Activity',
    ['Appointment No', 'Date', 'Branch', 'Source', 'Status', 'Payment Status', 'Amount (INR)'],
    [
      ['APT-2026-000001', '2026-12-30', 'DEL', 'WEBSITE', 'CONFIRMED', 'PAID', 1000],
      ['APT-2026-000002', '2026-12-30', 'DEL', 'WALK_IN', 'COMPLETED', 'PAID', 1000],
      ['APT-2026-000003', '2026-12-30', 'NOI', 'PHONE_CALL', 'PENDING_PAYMENT', 'UNPAID', 1000],
    ],
  ));

  // Phase 19 samples
  const tokenSample = {
    organizationName: "Dr. Rajeev's Abhi Healthcare",
    branchName: 'Delhi Central',
    branchCode: 'DEL',
    tokenNumber: 'DEL-DOC01-001',
    doctorName: 'Dr. Rajeev Kumar',
    appointmentNumber: 'APT-2026-000001',
    patientName: 'Rahul Kumar',
    uhid: 'DRW-2026-000001',
    businessDate: '2026-12-30',
    issuedAt: '2026-12-30T04:30:00Z',
    priorityCategory: 'NORMAL',
    cabinLabel: 'Cabin 01',
  };
  await fs.writeFile('docs/samples/phase19/sample-appointment-token-58mm.pdf', await generateTokenPdf(tokenSample, '58mm'));
  await fs.writeFile('docs/samples/phase19/sample-appointment-token-80mm.pdf', await generateTokenPdf(tokenSample, '80mm'));
  await fs.writeFile('docs/samples/phase19/sample-appointment-confirmation.pdf', await simplePdf('Appointment Confirmation Slip', [
    'Appointment Number: APT-2026-000001 | Booking Ref: BK-FICTIONAL01',
    'Patient: Rahul Kumar (UHID: DRW-2026-000001)',
    'Doctor: Dr. Rajeev Kumar | Branch: Delhi Central',
    'Date: 2026-12-30 | Time: 10:30 AM (Asia/Kolkata)',
    'Status: CONFIRMED | Payment Status: PAID (INR 1,000.00)',
  ]));
  await fs.writeFile('docs/samples/phase19/sample-daily-appointment-report.pdf', await simplePdf('Daily Appointment Report', [
    'Date: 2026-12-30 | Total Appointments: 24',
    'Website: 10 | Walk-in: 8 | Phone: 4 | Follow-up: 2',
    'Completed: 18 | Cancelled: 2 | No-Show: 1 | Waiting: 3',
  ]));
  await fs.writeFile('docs/samples/phase19/sample-waiting-queue-report.pdf', await simplePdf('Waiting Queue Report (Privacy Safe)', [
    'DEL-DOC01-001 | IN_CONSULTATION | Cabin 01',
    'DEL-DOC01-002 | CALLED | Cabin 01',
    'DEL-DOC01-003 | WAITING | —',
  ]));
  await fs.writeFile('docs/samples/phase19/sample-appointment-calendar.xlsx', await simpleXlsx(
    'Appointment Calendar',
    ['Date', 'Time', 'Doctor', 'Branch', 'Patient UHID', 'Source', 'Status'],
    [
      ['2026-12-30', '10:30', 'Dr. Rajeev Kumar', 'DEL', 'DRW-2026-000001', 'WEBSITE', 'CONFIRMED'],
      ['2026-12-30', '11:00', 'Dr. Rajeev Kumar', 'DEL', 'DRW-2026-000002', 'WALK_IN', 'WAITING'],
    ],
  ));

  // Phase 20 samples
  await fs.writeFile('docs/samples/phase20/sample-consultation-invoice.pdf', await generateInvoicePdf({
    organizationName: "Dr. Rajeev's Abhi Healthcare",
    branchName: 'Delhi Central',
    branchAddress: 'Connaught Place, New Delhi 110001',
    gstNumber: '07AAAAA0000A1Z5 (SAMPLE)',
    invoiceNumber: 'INV-2026-000001',
    invoiceDate: '2026-12-30',
    patientName: 'Rahul Kumar',
    uhid: 'DRW-2026-000001',
    doctorName: 'Dr. Rajeev Kumar',
    status: 'PAID',
    currency: 'INR',
    items: [{ description: 'In-Clinic Consultation (APT-2026-000001)', quantity: '1', unitPrice: '1000.00', discountAmount: '100.00', taxAmount: '0.00', lineTotal: '900.00' }],
    subtotal: '1000.00', discountTotal: '100.00', taxTotal: '0.00', grandTotal: '900.00', paidAmount: '900.00', outstandingBalance: '0.00',
    terms: 'Fictional sample invoice. Subject to clinic billing policy.',
  }));
  await fs.writeFile('docs/samples/phase20/sample-partial-payment-invoice.pdf', await generateInvoicePdf({
    organizationName: "Dr. Rajeev's Abhi Healthcare",
    branchName: 'Delhi Central',
    branchAddress: 'Connaught Place, New Delhi 110001',
    invoiceNumber: 'INV-2026-000002',
    invoiceDate: '2026-12-30',
    patientName: 'Priya Sharma',
    uhid: 'DRW-2026-000002',
    doctorName: 'Dr. Rajeev Kumar',
    status: 'PARTIALLY_PAID',
    currency: 'INR',
    items: [{ description: 'Advance Consultation Booking', quantity: '1', unitPrice: '1000.00', discountAmount: '0.00', taxAmount: '0.00', lineTotal: '1000.00' }],
    subtotal: '1000.00', discountTotal: '0.00', taxTotal: '0.00', grandTotal: '1000.00', paidAmount: '300.00', outstandingBalance: '700.00',
  }));
  await fs.writeFile('docs/samples/phase20/sample-payment-receipt.pdf', await generateReceiptPdf({
    organizationName: "Dr. Rajeev's Abhi Healthcare",
    branchName: 'Delhi Central',
    receiptNumber: 'RCP-2026-000001',
    paymentDate: '2026-12-30T05:00:00Z',
    invoiceNumber: 'INV-2026-000001',
    patientName: 'Rahul Kumar',
    uhid: 'DRW-2026-000001',
    amount: '900.00',
    paymentMode: 'RAZORPAY',
    maskedRef: 'XXXXXXXX7890',
    outstandingBalance: '0.00',
  }, 'a4'));
  await fs.writeFile('docs/samples/phase20/sample-thermal-receipt-80mm.pdf', await generateReceiptPdf({
    organizationName: "Dr. Rajeev's Abhi Healthcare",
    branchName: 'Delhi Central',
    receiptNumber: 'RCP-2026-000002',
    paymentDate: '2026-12-30T05:30:00Z',
    invoiceNumber: 'INV-2026-000002',
    patientName: 'Priya Sharma',
    uhid: 'DRW-2026-000002',
    amount: '300.00',
    paymentMode: 'CASH',
    outstandingBalance: '700.00',
  }, '80mm'));
  await fs.writeFile('docs/samples/phase20/sample-refund-receipt.pdf', await simplePdf('Refund Receipt (SAMPLE)', [
    'Refund Number: RFD-2026-000001 | Original Payment: pay_XXXX7890',
    'Patient: Rahul Kumar (UHID: DRW-2026-000001)',
    'Approved Refund Amount: INR 600.00 (Rupees Six Hundred Only)',
    'Method: RAZORPAY | Status: PROCESSED',
    'Remaining Refundable Balance: INR 400.00',
  ]));
  await fs.writeFile('docs/samples/phase20/sample-credit-note.pdf', await simplePdf('Credit Note (SAMPLE)', [
    'Credit Note No: CN-2026-000001 | Invoice Ref: INV-2026-000001',
    'Amount: INR 600.00 | Reason: Partial cancellation refund',
  ]));
  await fs.writeFile('docs/samples/phase20/sample-daily-collection-report.xlsx', await simpleXlsx(
    'Daily Collections',
    ['Date', 'Cash (INR)', 'UPI (INR)', 'Razorpay (INR)', 'Refunds (INR)', 'Net Collections (INR)'],
    [['2026-12-30', 15000, 5000, 9000, 1000, 28000]],
  ));
  await fs.writeFile('docs/samples/phase20/sample-payment-reconciliation.xlsx', await simpleXlsx(
    'Reconciliation',
    ['Order ID', 'Invoice No', 'Expected (INR)', 'Provider Status', 'Internal Status', 'Action'],
    [['order_test_001', 'INV-2026-000001', 900, 'captured', 'VERIFIED', 'MATCHED']],
  ));

  // Phase 21 samples
  const vars = {
    patientName: 'Rahul Kumar',
    doctorName: 'Dr. Rajeev Kumar',
    appointmentNumber: 'APT-2026-000001',
    appointmentDate: '2026-12-30',
    appointmentTime: '10:30 AM',
    branchName: 'Delhi Central',
    supportNumber: '+91-11-4000-0000',
  };
  await fs.writeFile('docs/samples/phase21/appointment-confirmation.html', renderTemplateString(DEFAULT_APPOINTMENT_CONFIRMATION_EN.html, vars, { htmlEscape: true }));
  await fs.writeFile('docs/samples/phase21/appointment-reminder.html', renderTemplateString(DEFAULT_APPOINTMENT_CONFIRMATION_EN.html.replace('Appointment Confirmation', 'Appointment Reminder'), vars, { htmlEscape: true }));
  await fs.writeFile('docs/samples/phase21/appointment-cancellation.html', renderTemplateString(DEFAULT_APPOINTMENT_CONFIRMATION_EN.html.replace('confirmed successfully', 'cancelled'), vars, { htmlEscape: true }));
  await fs.writeFile('docs/samples/phase21/payment-confirmation.html', renderTemplateString(DEFAULT_APPOINTMENT_CONFIRMATION_EN.html.replace('Appointment Confirmation', 'Payment Receipt Confirmation — INR 900.00'), vars, { htmlEscape: true }));
  await fs.writeFile('docs/samples/phase21/refund-confirmation.html', renderTemplateString(DEFAULT_APPOINTMENT_CONFIRMATION_EN.html.replace('Appointment Confirmation', 'Refund Processed — INR 600.00'), vars, { htmlEscape: true }));
  await fs.writeFile('docs/samples/phase21/whatsapp-template-examples.json', JSON.stringify({
    english: DEFAULT_APPOINTMENT_CONFIRMATION_EN,
    hindi: DEFAULT_APPOINTMENT_CONFIRMATION_HI,
  }, null, 2));
  await fs.writeFile('docs/samples/phase21/sample-communication-report.xlsx', await simpleXlsx(
    'Communication Report',
    ['Channel', 'Queued', 'Sent', 'Delivered', 'Failed', 'Dead Letter'],
    [
      ['WHATSAPP', 4, 12, 10, 1, 0],
      ['EMAIL', 2, 15, 15, 0, 0],
      ['SMS', 0, 0, 0, 0, 0],
    ],
  ));

  console.log('Generated all Phase 18–21 sample documents successfully in', path.resolve('docs/samples'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
