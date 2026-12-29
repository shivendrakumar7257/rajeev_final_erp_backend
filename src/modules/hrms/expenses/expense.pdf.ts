import PDFDocument from 'pdfkit';
import { resolveUnicodeFonts } from '../id-cards/id-card.pdf.js';
import { formatIndianCurrency } from '../payroll/payroll-decimal.js';

export interface ExpenseClaimPdfData {
  organizationName: string;
  claimNumber: string;
  title: string;
  status: string;
  employeeName: string;
  employeeCode: string;
  branchName: string;
  reimbursementMethod: string;
  requestedAmount: string;
  approvedAmount: string;
  rejectedAmount: string;
  reimbursedAmount: string;
  outstandingAmount: string;
  currency: string;
  generatedDateIso: string;
  isSample?: boolean;
  items: Array<{
    date: string;
    category: string;
    vendor: string;
    invoice: string;
    requested: string;
    approved: string;
    status: string;
  }>;
}

export async function generateExpenseClaimPdf(data: ExpenseClaimPdfData): Promise<Buffer> {
  const fonts = resolveUnicodeFonts();
  const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true });
  doc.registerFont('Regular', fonts.regular);
  doc.registerFont('Bold', fonts.bold);

  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  if (data.isSample) {
    doc.save();
    doc.fillColor('#e2e8f0').opacity(0.45).font('Bold').fontSize(48);
    doc.rotate(-35, { origin: [300, 420] });
    doc.text('SAMPLE CLAIM', 90, 400, { align: 'center', width: 420 });
    doc.restore();
  }

  doc.font('Bold').fontSize(16).fillColor('#0f4c81').text(data.organizationName);
  doc.font('Bold').fontSize(12).fillColor('#1e293b').text(
    data.isSample ? `SAMPLE — Expense Claim (${data.claimNumber})` : `Expense Claim (${data.claimNumber})`,
  );
  doc.font('Regular').fontSize(9).fillColor('#64748b').text(`Title: ${data.title} | Status: ${data.status} | Generated: ${data.generatedDateIso}`);
  doc.moveDown(0.7);

  doc.font('Regular').fontSize(9).fillColor('#1e293b');
  doc.text(`Employee: ${data.employeeName} (${data.employeeCode})   |   Branch: ${data.branchName}   |   Method: ${data.reimbursementMethod}`);
  doc.text(`Requested: ${formatIndianCurrency(data.requestedAmount, data.currency)}   |   Approved: ${formatIndianCurrency(data.approvedAmount, data.currency)}   |   Rejected: ${formatIndianCurrency(data.rejectedAmount, data.currency)}`);
  doc.text(`Reimbursed: ${formatIndianCurrency(data.reimbursedAmount, data.currency)}   |   Outstanding: ${formatIndianCurrency(data.outstandingAmount, data.currency)}`);
  doc.moveDown(0.8);

  const colX: readonly [number, number, number, number, number, number, number] = [40, 105, 195, 275, 340, 410, 480];
  const headers: readonly [string, string, string, string, string, string, string] = [
    'Date', 'Category', 'Vendor', 'Invoice', 'Requested', 'Approved', 'Status',
  ];
  let y = doc.y;
  doc.font('Bold').fontSize(8).fillColor('#334155');
  headers.forEach((h, i) => doc.text(h, colX[i] ?? 40, y, { width: 70 }));
  y += 14;
  doc.moveTo(40, y - 2).lineTo(555, y - 2).strokeColor('#cbd5e1').stroke();

  doc.font('Regular').fontSize(8).fillColor('#1e293b');
  for (const item of data.items) {
    doc.text(item.date, colX[0], y, { width: 62 });
    doc.text(item.category, colX[1], y, { width: 88 });
    doc.text(item.vendor, colX[2], y, { width: 78 });
    doc.text(item.invoice, colX[3], y, { width: 62 });
    doc.text(formatIndianCurrency(item.requested, data.currency), colX[4], y, { width: 68 });
    doc.text(formatIndianCurrency(item.approved, data.currency), colX[5], y, { width: 68 });
    doc.text(item.status, colX[6], y, { width: 75 });
    y += 14;
  }

  doc.end();
  return done;
}
