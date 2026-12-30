import PDFDocument from 'pdfkit';
import { amountToIndianWords, formatMoney } from './billing.constants.js';

function toBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

export interface InvoicePdfInput {
  organizationName: string;
  branchName: string;
  branchAddress: string;
  gstNumber?: string | null;
  invoiceNumber: string;
  invoiceDate: string;
  patientName: string;
  uhid: string;
  doctorName?: string | null;
  status: string;
  currency: string;
  items: Array<{ description: string; quantity: string; unitPrice: string; discountAmount: string; taxAmount: string; lineTotal: string }>;
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  grandTotal: string;
  paidAmount: string;
  outstandingBalance: string;
  terms?: string | null;
}

/**
 * Generates clean, privacy-safe Invoice PDF (never contains confidential medical notes).
 */
export async function generateInvoicePdf(data: InvoicePdfInput): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 45, info: { Title: `Invoice ${data.invoiceNumber}` } });

  doc.font('Helvetica-Bold').fontSize(18).fillColor('#0F4C81').text(data.organizationName);
  doc.font('Helvetica').fontSize(9).fillColor('#333333').text(`${data.branchName} — ${data.branchAddress}`);
  if (data.gstNumber) doc.text(`GSTIN: ${data.gstNumber}`);
  doc.moveDown(0.5);
  doc.moveTo(45, doc.y).lineTo(550, doc.y).strokeColor('#0F4C81').stroke();
  doc.moveDown(0.8);

  doc.font('Helvetica-Bold').fontSize(14).fillColor('#000000').text('TAX / CONSULTATION INVOICE', { align: 'right' });
  doc.font('Helvetica').fontSize(9);
  doc.text(`Invoice No: ${data.invoiceNumber}`, { align: 'right' });
  doc.text(`Date: ${data.invoiceDate}`, { align: 'right' });
  doc.text(`Status: ${data.status}`, { align: 'right' });

  doc.moveUp(3);
  doc.font('Helvetica-Bold').text('Billed To:');
  doc.font('Helvetica').text(`${data.patientName}`);
  doc.text(`UHID: ${data.uhid}`);
  if (data.doctorName) doc.text(`Doctor: ${data.doctorName}`);
  doc.moveDown(1.5);

  const tableTop = doc.y;
  doc.rect(45, tableTop, 505, 22).fill('#0F4C81');
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9);
  doc.text('Service Description', 52, tableTop + 6, { width: 220 });
  doc.text('Qty', 280, tableTop + 6, { width: 40, align: 'right' });
  doc.text('Rate', 325, tableTop + 6, { width: 65, align: 'right' });
  doc.text('Discount', 395, tableTop + 6, { width: 60, align: 'right' });
  doc.text('Amount', 465, tableTop + 6, { width: 78, align: 'right' });

  let y = tableTop + 28;
  doc.fillColor('#000000').font('Helvetica').fontSize(9);
  for (const item of data.items) {
    if (y > 700) {
      doc.addPage();
      y = 50;
    }
    doc.text(item.description, 52, y, { width: 220 });
    doc.text(item.quantity, 280, y, { width: 40, align: 'right' });
    doc.text(`INR ${formatMoney(item.unitPrice)}`, 325, y, { width: 65, align: 'right' });
    doc.text(`INR ${formatMoney(item.discountAmount)}`, 395, y, { width: 60, align: 'right' });
    doc.text(`INR ${formatMoney(item.lineTotal)}`, 465, y, { width: 78, align: 'right' });
    y += 22;
    doc.moveTo(45, y - 4).lineTo(550, y - 4).strokeColor('#E5E7EB').stroke();
  }

  doc.y = y + 12;
  const rx = 340;
  doc.font('Helvetica').text('Subtotal:', rx, doc.y, { width: 110, align: 'right' });
  doc.text(`INR ${formatMoney(data.subtotal)}`, 455, doc.y - 11, { width: 90, align: 'right' });
  doc.moveDown(0.4);
  doc.text('Discount:', rx, doc.y, { width: 110, align: 'right' });
  doc.text(`INR ${formatMoney(data.discountTotal)}`, 455, doc.y - 11, { width: 90, align: 'right' });
  doc.moveDown(0.4);
  doc.text('Tax:', rx, doc.y, { width: 110, align: 'right' });
  doc.text(`INR ${formatMoney(data.taxTotal)}`, 455, doc.y - 11, { width: 90, align: 'right' });
  doc.moveDown(0.4);
  doc.font('Helvetica-Bold').fontSize(11);
  doc.text('Grand Total:', rx, doc.y, { width: 110, align: 'right' });
  doc.text(`INR ${formatMoney(data.grandTotal)}`, 455, doc.y - 13, { width: 90, align: 'right' });
  doc.moveDown(0.5);
  doc.font('Helvetica').fontSize(9);
  doc.text('Paid Amount:', rx, doc.y, { width: 110, align: 'right' });
  doc.text(`INR ${formatMoney(data.paidAmount)}`, 455, doc.y - 11, { width: 90, align: 'right' });
  doc.moveDown(0.4);
  doc.font('Helvetica-Bold').text('Outstanding:', rx, doc.y, { width: 110, align: 'right' });
  doc.text(`INR ${formatMoney(data.outstandingBalance)}`, 455, doc.y - 11, { width: 90, align: 'right' });

  doc.moveDown(1.5);
  doc.font('Helvetica-Oblique').fontSize(9).text(`Amount in Words: ${amountToIndianWords(data.grandTotal)}`, 45);
  if (data.terms) {
    doc.moveDown(1);
    doc.font('Helvetica').fontSize(8).fillColor('#555555').text(`Terms: ${data.terms}`, 45);
  }
  doc.moveDown(2);
  doc.fontSize(8).text('This is a computer-generated invoice and does not require a physical signature.', 45, doc.y, {
    align: 'center',
  });

  return toBuffer(doc);
}

export interface ReceiptPdfInput {
  organizationName: string;
  branchName: string;
  receiptNumber: string;
  paymentDate: string;
  invoiceNumber: string;
  patientName: string;
  uhid: string;
  amount: string;
  paymentMode: string;
  maskedRef?: string | null;
  outstandingBalance: string;
  footer?: string | null;
}

export async function generateReceiptPdf(
  data: ReceiptPdfInput,
  format: 'a4' | '80mm' = 'a4',
): Promise<Buffer> {
  const isThermal = format === '80mm';
  const doc = new PDFDocument({
    size: isThermal ? [227, 360] : 'A4',
    margin: isThermal ? 12 : 45,
    info: { Title: `Receipt ${data.receiptNumber}` },
  });

  doc.font('Helvetica-Bold').fontSize(isThermal ? 10 : 16).fillColor('#0F4C81').text(data.organizationName, { align: 'center' });
  doc.font('Helvetica').fontSize(isThermal ? 7 : 9).fillColor('#333333').text(data.branchName, { align: 'center' });
  doc.moveDown(0.4);
  doc.font('Helvetica-Bold').fontSize(isThermal ? 9 : 13).fillColor('#000000').text('PAYMENT RECEIPT', { align: 'center' });
  doc.moveDown(0.5);

  doc.font('Helvetica').fontSize(isThermal ? 8 : 10);
  doc.text(`Receipt No: ${data.receiptNumber}`);
  doc.text(`Date: ${data.paymentDate}`);
  doc.text(`Invoice Ref: ${data.invoiceNumber}`);
  doc.text(`Patient: ${data.patientName} (${data.uhid})`);
  doc.text(`Payment Mode: ${data.paymentMode}`);
  if (data.maskedRef) doc.text(`Reference: ${data.maskedRef}`);
  doc.moveDown(0.5);
  doc.font('Helvetica-Bold').fontSize(isThermal ? 10 : 12).text(`Amount Received: INR ${formatMoney(data.amount)}`);
  doc.font('Helvetica').fontSize(isThermal ? 7 : 9).text(`(${amountToIndianWords(data.amount)})`);
  doc.moveDown(0.4);
  doc.text(`Remaining Balance: INR ${formatMoney(data.outstandingBalance)}`);
  doc.moveDown(1);
  doc.fontSize(isThermal ? 7 : 8).fillColor('#555555').text(data.footer ?? 'Thank you for visiting Dr. Rajeev\'s Abhi Healthcare.', {
    align: 'center',
  });

  return toBuffer(doc);
}
