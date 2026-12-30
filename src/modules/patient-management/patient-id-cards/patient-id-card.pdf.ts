import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import {
  A4_HEIGHT_PT,
  A4_WIDTH_PT,
  CR80_HEIGHT_PT,
  CR80_WIDTH_PT,
  generateCode128BarcodePng,
  generateQrCodePng,
  resolveUnicodeFonts,
} from '../../hrms/id-cards/id-card.pdf.js';

export interface PatientIdCardRenderData {
  organizationName: string;
  clinicAddress: string;
  contactPhone: string;
  primaryColor?: string;
  secondaryColor?: string;
  patientName: string;
  uhid: string;
  registrationDateIso: string;
  cardNumber: string;
  verificationUrl: string; // Opaque token URL ONLY — NO PHI / medical history / docs!
  instructions?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  photoBuffer?: Buffer | null;
  logoBuffer?: Buffer | null;
  isSample?: boolean;
}

function fit(value: string, maxChars: number): string {
  const clean = value.trim().replace(/\s+/g, ' ');
  return clean.length <= maxChars ? clean : `${clean.slice(0, maxChars - 1)}…`;
}

async function normalizePng(buf?: Buffer | null, w?: number, h?: number): Promise<Buffer | null> {
  if (!buf || buf.byteLength === 0) return null;
  try {
    let img = sharp(buf, { limitInputPixels: 40_000_000, failOn: 'error' }).rotate();
    if (w && h) img = img.resize(w, h, { fit: 'cover' });
    return await img.png().toBuffer();
  } catch {
    return null;
  }
}

async function prepareCardAssets(data: PatientIdCardRenderData) {
  const [logoPng, photoPng, qrPng, barcodePng] = await Promise.all([
    normalizePng(data.logoBuffer, 96, 96),
    normalizePng(data.photoBuffer, 200, 250),
    generateQrCodePng(data.verificationUrl, 280),
    generateCode128BarcodePng(data.uhid),
  ]);
  return { logoPng, photoPng, qrPng, barcodePng };
}

function drawPatientFront(
  doc: PDFKit.PDFDocument,
  data: PatientIdCardRenderData,
  assets: Awaited<ReturnType<typeof prepareCardAssets>>,
  ox: number,
  oy: number,
) {
  const W = CR80_WIDTH_PT;
  const H = CR80_HEIGHT_PT;
  const primary = data.primaryColor || '#0F4C81';
  const secondary = data.secondaryColor || '#1E88E5';

  doc.save();
  doc.roundedRect(ox, oy, W, H, 6).fillAndStroke('#FFFFFF', '#CBD5E1');
  doc.save();
  doc.roundedRect(ox, oy, W, H, 6).clip();
  doc.rect(ox, oy, W, 30).fill(primary);
  doc.rect(ox, oy + 30, W, 2.5).fill(secondary);
  doc.rect(ox, oy + H - 11, W, 11).fill(primary);
  doc.restore();

  let titleX = ox + 10;
  if (assets.logoPng) {
    doc.image(assets.logoPng, ox + 8, oy + 4, { fit: [22, 22] });
    titleX = ox + 34;
  }
  doc.font('Bold').fontSize(8).fillColor('#FFFFFF').text(fit(data.organizationName, 34), titleX, oy + 7, { width: W - (titleX - ox) - 8 });
  doc.font('Regular').fontSize(5.2).fillColor('#E2E8F0').text('PATIENT IDENTITY CARD', titleX, oy + 19, { width: W - (titleX - ox) - 8 });

  // Photo box
  const px = ox + 10;
  const py = oy + 40;
  const pw = 48;
  const ph = 58;
  doc.roundedRect(px - 1, py - 1, pw + 2, ph + 2, 3).lineWidth(0.7).stroke('#CBD5E1');
  if (assets.photoPng) {
    doc.image(assets.photoPng, px, py, { fit: [pw, ph] });
  } else {
    doc.rect(px, py, pw, ph).fill('#F1F5F9');
    doc.font('Regular').fontSize(5.5).fillColor('#64748B').text('PHOTO', px, py + 25, { width: pw, align: 'center' });
  }

  // Details
  const tx = ox + 66;
  const tw = W - 76 - 46;
  doc.font('Bold').fontSize(9).fillColor('#0F172A').text(fit(data.patientName, 26), tx, oy + 40, { width: tw + 40 });
  doc.font('Bold').fontSize(6.2).fillColor(primary).text('UHID', tx, oy + 56);
  doc.font('Bold').fontSize(8.8).fillColor('#0F172A').text(data.uhid, tx, oy + 64, { width: tw + 40 });
  doc.font('Regular').fontSize(6).fillColor('#475569').text(`Reg Date: ${data.registrationDateIso}`, tx, oy + 79);
  doc.font('Regular').fontSize(5.5).fillColor('#64748B').text(`Card: ${data.cardNumber}`, tx, oy + 90);

  // QR (opaque verification reference only)
  doc.image(assets.qrPng, ox + W - 48, oy + H - 11 - 44, { fit: [40, 40] });

  // Barcode (UHID)
  doc.image(assets.barcodePng, ox + 10, oy + 106, { fit: [W - 70, 30] });

  // Footer
  doc.font('Regular').fontSize(5).fillColor('#FFFFFF').text(
    data.isSample ? 'SAMPLE — FICTIONAL DATA • PRESENT ON EVERY VISIT' : 'PRESENT THIS CARD AT RECEPTION ON EVERY VISIT',
    ox + 6,
    oy + H - 8.5,
    { width: W - 12, align: 'center' },
  );
  doc.restore();
}

function drawPatientBack(doc: PDFKit.PDFDocument, data: PatientIdCardRenderData, ox: number, oy: number) {
  const W = CR80_WIDTH_PT;
  const H = CR80_HEIGHT_PT;
  const primary = data.primaryColor || '#0F4C81';

  doc.save();
  doc.roundedRect(ox, oy, W, H, 6).fillAndStroke('#FFFFFF', '#CBD5E1');
  doc.save();
  doc.roundedRect(ox, oy, W, H, 6).clip();
  doc.rect(ox, oy, W, 18).fill(primary);
  doc.rect(ox, oy + H - 10, W, 10).fill(primary);
  doc.restore();

  doc.font('Bold').fontSize(6.5).fillColor('#FFFFFF').text('CLINIC INFORMATION & INSTRUCTIONS', ox + 10, oy + 5.5, { width: W - 20 });

  let y = oy + 26;
  doc.font('Bold').fontSize(6).fillColor('#334155').text('Address:', ox + 10, y);
  y += 8;
  doc.font('Regular').fontSize(6).fillColor('#0F172A').text(fit(data.clinicAddress, 130), ox + 10, y, { width: W - 20, lineGap: 1.5 });
  y += 22;

  doc.font('Bold').fontSize(6).fillColor('#334155').text(`Contact: `, ox + 10, y, { continued: true });
  doc.font('Regular').fillColor('#0F172A').text(data.contactPhone);
  y += 12;

  if (data.emergencyContactName && data.emergencyContactPhone) {
    doc.font('Bold').fontSize(6).fillColor('#B91C1C').text('Emergency Contact:', ox + 10, y);
    y += 8;
    doc.font('Regular').fontSize(6).fillColor('#0F172A').text(
      fit(`${data.emergencyContactName} — ${data.emergencyContactPhone}`, 52),
      ox + 10,
      y,
      { width: W - 20 },
    );
    y += 12;
  }

  doc.font('Bold').fontSize(5.8).fillColor('#334155').text('Important Instructions:', ox + 10, y);
  y += 8;
  const instr =
    data.instructions ??
    'This card verifies clinic patient registration only and does not grant medical record access. Report lost cards to reception immediately.';
  doc.font('Regular').fontSize(5.2).fillColor('#475569').text(fit(instr, 190), ox + 10, y, { width: W - 20, lineGap: 1.2 });

  doc.font('Regular').fontSize(4.6).fillColor('#E2E8F0').text(
    `Ref: ${data.cardNumber} • No medical data is stored on this card`,
    ox + 6,
    oy + H - 7.5,
    { width: W - 12, align: 'center' },
  );
  doc.restore();
}

function collectBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

export async function generatePatientIdCardCr80Pdf(data: PatientIdCardRenderData): Promise<Buffer> {
  const fonts = resolveUnicodeFonts();
  const assets = await prepareCardAssets(data);
  const doc = new PDFDocument({ size: [CR80_WIDTH_PT, CR80_HEIGHT_PT], margin: 0 });
  doc.registerFont('Regular', fonts.regular);
  doc.registerFont('Bold', fonts.bold);
  drawPatientFront(doc, data, assets, 0, 0);
  doc.addPage({ size: [CR80_WIDTH_PT, CR80_HEIGHT_PT], margin: 0 });
  drawPatientBack(doc, data, 0, 0);
  return collectBuffer(doc);
}

export async function generatePatientIdCardA4Pdf(data: PatientIdCardRenderData): Promise<Buffer> {
  const fonts = resolveUnicodeFonts();
  const assets = await prepareCardAssets(data);
  const doc = new PDFDocument({ size: [A4_WIDTH_PT, A4_HEIGHT_PT], margin: 36 });
  doc.registerFont('Regular', fonts.regular);
  doc.registerFont('Bold', fonts.bold);

  doc.font('Bold').fontSize(14).fillColor('#0F4C81').text(`${data.organizationName} — Patient ID Card (Print Sheet)`, 36, 36);
  doc.font('Regular').fontSize(8.5).fillColor('#64748B').text(
    `CR80 Standard Size (85.60 mm × 53.98 mm) • UHID: ${data.uhid} • Cut along outer borders`,
    36,
    56,
  );
  drawPatientFront(doc, data, assets, 36, 90);
  drawPatientBack(doc, data, 36 + CR80_WIDTH_PT + 24, 90);
  doc.font('Regular').fontSize(7).fillColor('#64748B').text('Front', 36, 90 + CR80_HEIGHT_PT + 6, { width: CR80_WIDTH_PT, align: 'center' });
  doc.font('Regular').fontSize(7).fillColor('#64748B').text('Back', 36 + CR80_WIDTH_PT + 24, 90 + CR80_HEIGHT_PT + 6, { width: CR80_WIDTH_PT, align: 'center' });

  return collectBuffer(doc);
}

export async function generatePatientIdCardBulkPdf(cards: PatientIdCardRenderData[]): Promise<Buffer> {
  const fonts = resolveUnicodeFonts();
  const doc = new PDFDocument({ size: [A4_WIDTH_PT, A4_HEIGHT_PT], margin: 36 });
  doc.registerFont('Regular', fonts.regular);
  doc.registerFont('Bold', fonts.bold);

  const perPage = 4;
  for (let i = 0; i < cards.length; i++) {
    const slot = i % perPage;
    if (i > 0 && slot === 0) doc.addPage({ size: [A4_WIDTH_PT, A4_HEIGHT_PT], margin: 36 });
    if (slot === 0) {
      doc.font('Bold').fontSize(11).fillColor('#0F4C81').text('Bulk Patient ID Cards — A4 Print Layout', 36, 26);
    }
    const item = cards[i]!;
    const assets = await prepareCardAssets(item);
    const y = 52 + slot * (CR80_HEIGHT_PT + 28);
    drawPatientFront(doc, item, assets, 36, y);
    drawPatientBack(doc, item, 36 + CR80_WIDTH_PT + 24, y);
  }
  return collectBuffer(doc);
}
