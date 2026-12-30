import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

export interface TokenPdfData {
  organizationName: string;
  branchName: string;
  branchCode: string;
  tokenNumber: string;
  doctorName: string;
  appointmentNumber: string;
  patientName: string;
  uhid: string;
  businessDate: string;
  issuedAt: string;
  priorityCategory: string;
  cabinLabel?: string | null;
}

function bufferFromDoc(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

/**
 * Generates privacy-safe Token PDF for 58mm thermal, 80mm thermal, or A4.
 * NEVER includes diagnosis or confidential medical information on token slips.
 */
export async function generateTokenPdf(
  data: TokenPdfData,
  format: '58mm' | '80mm' | 'a4' = '80mm',
): Promise<Buffer> {
  // 1mm = 2.83465pt
  const pageSize: [number, number] | 'A4' =
    format === '58mm' ? [164, 280] : format === '80mm' ? [227, 320] : 'A4';
  const margin = format === 'a4' ? 40 : 12;

  const doc = new PDFDocument({ size: pageSize, margin, info: { Title: `Token ${data.tokenNumber}` } });
  const qrPng = await QRCode.toBuffer(`TOKEN:${data.tokenNumber}|APT:${data.appointmentNumber}`, {
    width: format === '58mm' ? 70 : 90,
    margin: 1,
  });

  doc.font('Helvetica-Bold').fontSize(format === '58mm' ? 9 : 11).text(data.organizationName, { align: 'center' });
  doc.font('Helvetica').fontSize(format === '58mm' ? 7 : 9).text(`${data.branchName} (${data.branchCode})`, { align: 'center' });
  doc.moveDown(0.5);
  doc.moveTo(margin, doc.y).lineTo(doc.page.width - margin, doc.y).stroke();
  doc.moveDown(0.5);

  doc.font('Helvetica').fontSize(8).text('OPD TOKEN', { align: 'center' });
  doc.font('Helvetica-Bold').fontSize(format === '58mm' ? 16 : format === '80mm' ? 20 : 28).text(data.tokenNumber, { align: 'center' });
  doc.moveDown(0.4);

  doc.font('Helvetica').fontSize(format === '58mm' ? 7 : 9);
  doc.text(`Date: ${data.businessDate}`);
  doc.text(`Appointment: ${data.appointmentNumber}`);
  doc.text(`Doctor: ${data.doctorName}`);
  doc.text(`Patient: ${data.patientName}`);
  doc.text(`UHID: ${data.uhid}`);
  if (data.priorityCategory !== 'NORMAL') {
    doc.font('Helvetica-Bold').text(`Priority: ${data.priorityCategory}`).font('Helvetica');
  }
  if (data.cabinLabel) {
    doc.text(`Cabin / Counter: ${data.cabinLabel}`);
  }
  doc.moveDown(0.5);

  const qrSize = format === '58mm' ? 62 : format === '80mm' ? 76 : 100;
  doc.image(qrPng, (doc.page.width - qrSize) / 2, doc.y, { width: qrSize });
  doc.moveDown(format === '58mm' ? 5 : 6);
  doc.fontSize(7).text('Please wait for your token to be called.', { align: 'center' });
  doc.text(`Issued: ${data.issuedAt}`, { align: 'center' });

  return bufferFromDoc(doc);
}
