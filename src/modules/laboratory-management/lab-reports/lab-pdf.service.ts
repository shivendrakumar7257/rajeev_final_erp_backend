import PDFDocument from 'pdfkit';

/**
 * Generates an administrative Laboratory Order Reference Label PDF.
 * Intentionally minimizes patient details (no clinical findings).
 */
export async function generateLabOrderLabelPdf(input: {
  organizationName: string;
  branchName: string;
  orderNumber: string;
  uhid: string;
  patientName: string;
  bookingSource: string;
  priority: string;
  createdAt: string;
  itemNames: string[];
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A5', margin: 36 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(14).font('Helvetica-Bold').text(input.organizationName, { align: 'center' });
    doc.fontSize(10).font('Helvetica').text(input.branchName, { align: 'center' });
    doc.moveDown(0.5);
    doc.fontSize(12).font('Helvetica-Bold').text('LABORATORY ORDER REFERENCE', { align: 'center' });
    doc.moveDown(0.8);

    doc.fontSize(10).font('Helvetica-Bold').text(`Order Number: ${input.orderNumber}`);
    doc.font('Helvetica').text(`Patient UHID: ${input.uhid}`);
    doc.text(`Patient Name: ${input.patientName}`);
    doc.text(`Priority: ${input.priority}`);
    doc.text(`Source: ${input.bookingSource}`);
    doc.text(`Registered At: ${input.createdAt}`);
    doc.moveDown(0.6);

    doc.font('Helvetica-Bold').text('Ordered Services:');
    doc.font('Helvetica');
    for (const name of input.itemNames) {
      doc.text(`• ${name}`);
    }

    doc.moveDown(1);
    doc.fontSize(8).fillColor('#555555').text(
      'Administrative reference slip only. Official reports are released through authorized clinical review.',
      { align: 'center' },
    );

    doc.end();
  });
}

export async function generateLabSummaryReportPdf(input: {
  title: string;
  organizationName: string;
  generatedAt: string;
  rows: Array<{ label: string; value: string }>;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(16).font('Helvetica-Bold').text(input.organizationName);
    doc.fontSize(12).font('Helvetica').text(input.title);
    doc.fontSize(9).fillColor('#666666').text(`Generated: ${input.generatedAt}`);
    doc.moveDown(1).fillColor('#000000');

    for (const row of input.rows) {
      doc.fontSize(10).font('Helvetica-Bold').text(`${row.label}: `, { continued: true });
      doc.font('Helvetica').text(row.value);
    }

    doc.end();
  });
}
