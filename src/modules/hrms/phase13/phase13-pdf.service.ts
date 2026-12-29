import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';

const DEJAVU_REGULAR = path.resolve(
  process.cwd(),
  'node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf',
);
const DEJAVU_BOLD = path.resolve(
  process.cwd(),
  'node_modules/dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf',
);

export interface BrandedLetterOptions {
  organizationName: string;
  documentTitle: string;
  referenceNumber: string;
  issueDate: string;
  recipientName: string;
  recipientMeta?: string[];
  paragraphs: string[];
  keyValues?: Array<{ label: string; value: string }>;
  signatoryName?: string;
  signatoryTitle?: string;
  isSample?: boolean;
  footerNote?: string;
}

export async function generateBrandedLetterPdf(options: BrandedLetterOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const hasRegular = fs.existsSync(DEJAVU_REGULAR);
    const hasBold = fs.existsSync(DEJAVU_BOLD);
    if (hasRegular) doc.registerFont('AppRegular', DEJAVU_REGULAR);
    if (hasBold) doc.registerFont('AppBold', DEJAVU_BOLD);
    const fontRegular = hasRegular ? 'AppRegular' : 'Helvetica';
    const fontBold = hasBold ? 'AppBold' : 'Helvetica-Bold';

    const pageWidth = doc.page.width;
    const contentWidth = pageWidth - 100;

    // Header band
    doc.rect(0, 0, pageWidth, 80).fill('#0f3d5e');
    doc.fillColor('#ffffff').font(fontBold).fontSize(16).text(options.organizationName, 50, 24, {
      width: contentWidth,
    });
    doc.font(fontRegular).fontSize(10).fillColor('#d8e9f5').text(options.documentTitle, 50, 48, {
      width: contentWidth,
    });

    if (options.isSample) {
      doc.save();
      doc.rotate(-35, { origin: [pageWidth / 2, doc.page.height / 2] });
      doc
        .font(fontBold)
        .fontSize(60)
        .fillColor('#cc0000')
        .fillOpacity(0.12)
        .text('SAMPLE', 100, 380, { width: 500, align: 'center' });
      doc.restore();
      doc.fillOpacity(1);
    }

    // Reference bar
    let y = 100;
    doc.fillColor('#333333').font(fontRegular).fontSize(9.5);
    doc.text(`Reference: ${options.referenceNumber}`, 50, y);
    doc.text(`Date: ${options.issueDate}`, 50, y, { width: contentWidth, align: 'right' });
    y += 18;
    doc.moveTo(50, y).lineTo(pageWidth - 50, y).strokeColor('#cbd5e1').lineWidth(0.75).stroke();
    y += 18;

    // Recipient
    doc.font(fontBold).fontSize(11).fillColor('#111827').text(`To: ${options.recipientName}`, 50, y);
    y += 16;
    if (options.recipientMeta && options.recipientMeta.length > 0) {
      doc.font(fontRegular).fontSize(9.5).fillColor('#4b5563');
      for (const line of options.recipientMeta) {
        doc.text(line, 50, y, { width: contentWidth });
        y += 13;
      }
    }
    y += 10;

    // Subject/title
    doc.font(fontBold).fontSize(12).fillColor('#0f3d5e').text(options.documentTitle, 50, y, {
      width: contentWidth,
      underline: true,
    });
    y += 22;

    // Body paragraphs
    doc.font(fontRegular).fontSize(10).fillColor('#1f2937');
    for (const para of options.paragraphs) {
      if (y > 700) {
        doc.addPage();
        y = 50;
      }
      doc.text(para, 50, y, { width: contentWidth, lineGap: 3 });
      y = doc.y + 12;
    }

    // Key-value summary table
    if (options.keyValues && options.keyValues.length > 0) {
      if (y + options.keyValues.length * 22 + 30 > 740) {
        doc.addPage();
        y = 50;
      }
      y += 6;
      const col1Width = Math.round(contentWidth * 0.42);
      const col2Width = contentWidth - col1Width;
      for (let i = 0; i < options.keyValues.length; i++) {
        const row = options.keyValues[i]!;
        const bg = i % 2 === 0 ? '#f1f5f9' : '#ffffff';
        doc.rect(50, y, contentWidth, 22).fill(bg);
        doc.rect(50, y, contentWidth, 22).strokeColor('#cbd5e1').lineWidth(0.5).stroke();
        doc.fillColor('#334155').font(fontBold).fontSize(9).text(row.label, 58, y + 6, {
          width: col1Width - 16,
        });
        doc.fillColor('#0f172a').font(fontRegular).fontSize(9).text(row.value, 58 + col1Width, y + 6, {
          width: col2Width - 16,
        });
        y += 22;
      }
      y += 18;
    }

    // Signature block
    if (y > 680) {
      doc.addPage();
      y = 50;
    }
    doc.font(fontRegular).fontSize(10).fillColor('#1f2937').text('Sincerely,', 50, y);
    y += 38;
    doc.moveTo(50, y).lineTo(220, y).strokeColor('#64748b').lineWidth(0.75).stroke();
    y += 6;
    doc
      .font(fontBold)
      .fontSize(10)
      .fillColor('#0f172a')
      .text(options.signatoryName ?? 'Authorized Signatory', 50, y);
    y += 14;
    doc
      .font(fontRegular)
      .fontSize(9)
      .fillColor('#475569')
      .text(options.signatoryTitle ?? 'Human Resources Department', 50, y);

    // Footer
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      const footerY = doc.page.height - 36;
      doc
        .font(fontRegular)
        .fontSize(8)
        .fillColor('#64748b')
        .text(
          options.footerNote ??
            `${options.organizationName} • System-generated confidential HR document • Page ${i + 1} of ${range.count}`,
          50,
          footerY,
          { width: contentWidth, align: 'center' },
        );
    }

    doc.end();
  });
}
