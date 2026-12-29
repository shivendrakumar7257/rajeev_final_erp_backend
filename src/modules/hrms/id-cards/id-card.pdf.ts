import path from 'node:path';
import { createRequire } from 'node:module';
import bwipjs from 'bwip-js';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import sharp from 'sharp';

const require = createRequire(import.meta.url);

// CR80 exact ISO/IEC 7810 ID-1 dimensions: 85.60 mm x 53.98 mm (1 mm = 72 / 25.4 pt)
export const MM_TO_PT = 72 / 25.4;
export const CR80_WIDTH_MM = 85.6;
export const CR80_HEIGHT_MM = 53.98;
export const CR80_WIDTH_PT = Math.round(CR80_WIDTH_MM * MM_TO_PT * 100) / 100; // 242.65 pt
export const CR80_HEIGHT_PT = Math.round(CR80_HEIGHT_MM * MM_TO_PT * 100) / 100; // 153.01 pt
export const A4_WIDTH_PT = 595.28;
export const A4_HEIGHT_PT = 841.89;

let cachedFontPaths: { regular: string; bold: string } | null = null;

export function resolveUnicodeFonts(): { regular: string; bold: string } {
  if (cachedFontPaths) return cachedFontPaths;
  const dejavuPkgDir = path.dirname(require.resolve('dejavu-fonts-ttf/package.json'));
  cachedFontPaths = {
    regular: path.join(dejavuPkgDir, 'ttf', 'DejaVuSans.ttf'),
    bold: path.join(dejavuPkgDir, 'ttf', 'DejaVuSans-Bold.ttf'),
  };
  return cachedFontPaths;
}

export interface IdCardRenderData {
  organizationDisplayName: string;
  companyAddress: string;
  officialContactNumber: string;
  officialWebsite?: string | null;
  primaryColor: string;
  secondaryColor: string;
  termsAndInstructions?: string | null;
  showBloodGroup: boolean;
  showEmergencyContact: boolean;
  logoBuffer?: Buffer | null;
  signatureBuffer?: Buffer | null;
  employeePhotoBuffer?: Buffer | null;
  fullName: string;
  employeeCode: string;
  cardNumber: string;
  designation: string;
  departmentName?: string | null;
  branchName: string;
  bloodGroup?: string | null;
  emergencyContactName?: string | null;
  emergencyContactMobile?: string | null;
  issuedDateIso: string;
  validFromIso: string;
  validUntilIso: string;
  verificationUrl: string;
  isSample?: boolean;
}

function fitText(value: string, maxChars: number): string {
  const clean = value.trim().replace(/\s+/g, ' ');
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(1, maxChars - 1))}…`;
}

async function normalizeImageToPng(
  buffer: Buffer | null | undefined,
  options?: { width?: number; height?: number; fit?: 'contain' | 'cover' },
): Promise<Buffer | null> {
  if (!buffer || buffer.byteLength === 0) return null;
  try {
    let img = sharp(buffer, { limitInputPixels: 40_000_000, failOn: 'error' }).rotate();
    if (options?.width && options?.height) {
      img = img.resize(options.width, options.height, {
        fit: options.fit ?? 'contain',
        background: { r: 255, g: 255, b: 255, alpha: 0 },
      });
    }
    return await img.png().toBuffer();
  } catch {
    return null;
  }
}

export async function generateQrCodePng(url: string, widthPx = 320): Promise<Buffer> {
  return QRCode.toBuffer(url, {
    type: 'png',
    errorCorrectionLevel: 'M',
    margin: 2,
    width: widthPx,
    color: { dark: '#000000', light: '#FFFFFF' },
  });
}

export async function generateCode128BarcodePng(code: string): Promise<Buffer> {
  return bwipjs.toBuffer({
    bcid: 'code128',
    text: code,
    scale: 3,
    height: 11,
    includetext: true,
    textxalign: 'center',
    textsize: 9,
    backgroundcolor: 'FFFFFF',
    barcolor: '000000',
    paddingwidth: 4,
    paddingheight: 2,
  });
}

function collectPdfBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

async function prepareAssets(data: IdCardRenderData) {
  const [logoPng, signaturePng, photoPng, qrPng, barcodePng] = await Promise.all([
    normalizeImageToPng(data.logoBuffer, { width: 120, height: 120, fit: 'contain' }),
    normalizeImageToPng(data.signatureBuffer, { width: 240, height: 80, fit: 'contain' }),
    normalizeImageToPng(data.employeePhotoBuffer, { width: 240, height: 300, fit: 'cover' }),
    generateQrCodePng(data.verificationUrl, 320),
    generateCode128BarcodePng(data.employeeCode),
  ]);
  return { logoPng, signaturePng, photoPng, qrPng, barcodePng };
}

function drawFrontCard(
  doc: PDFKit.PDFDocument,
  data: IdCardRenderData,
  assets: Awaited<ReturnType<typeof prepareAssets>>,
  originX: number,
  originY: number,
) {
  const W = CR80_WIDTH_PT;
  const H = CR80_HEIGHT_PT;
  const primary = data.primaryColor || '#0F4C81';
  const secondary = data.secondaryColor || '#1E88E5';

  doc.save();
  // Card outer white background and subtle border
  doc.roundedRect(originX, originY, W, H, 6).fillAndStroke('#FFFFFF', '#CBD5E1');

  // Header band
  doc.save();
  doc.roundedRect(originX, originY, W, H, 6).clip();
  doc.rect(originX, originY, W, 34).fill(primary);
  doc.rect(originX, originY + 34, W, 2.5).fill(secondary);
  doc.rect(originX, originY + H - 12, W, 12).fill(primary);
  doc.restore();

  // Logo + Org name in header
  let nameStartX = originX + 10;
  if (assets.logoPng) {
    doc.image(assets.logoPng, originX + 8, originY + 5, { fit: [24, 24] });
    nameStartX = originX + 36;
  }
  doc
    .font('Bold')
    .fontSize(8.2)
    .fillColor('#FFFFFF')
    .text(fitText(data.organizationDisplayName, 36), nameStartX, originY + 8, {
      width: W - (nameStartX - originX) - 8,
      height: 20,
      ellipsis: true,
    });
  doc
    .font('Regular')
    .fontSize(5.2)
    .fillColor('#E2E8F0')
    .text('EMPLOYEE IDENTITY CARD', nameStartX, originY + 23, {
      width: W - (nameStartX - originX) - 8,
      ellipsis: true,
    });

  // Employee photo box (never stretched — cover-cropped 4:5 portrait)
  const photoX = originX + 10;
  const photoY = originY + 44;
  const photoW = 54;
  const photoH = 66;
  doc.roundedRect(photoX - 1, photoY - 1, photoW + 2, photoH + 2, 3).lineWidth(0.75).stroke('#CBD5E1');
  if (assets.photoPng) {
    doc.image(assets.photoPng, photoX, photoY, { fit: [photoW, photoH] });
  } else {
    doc.rect(photoX, photoY, photoW, photoH).fill('#F1F5F9');
    doc
      .font('Regular')
      .fontSize(6)
      .fillColor('#64748B')
      .text('NO PHOTO', photoX, photoY + 28, { width: photoW, align: 'center' });
  }

  // QR Code (bottom-right area above footer for print readability)
  const qrSize = 44;
  const qrX = originX + W - qrSize - 8;
  const qrY = originY + H - 12 - qrSize - 4;
  doc.rect(qrX - 1, qrY - 1, qrSize + 2, qrSize + 2).fill('#FFFFFF');
  doc.image(assets.qrPng, qrX, qrY, { width: qrSize, height: qrSize });

  // Employee details column
  const infoX = photoX + photoW + 9;
  const infoW = W - (infoX - originX) - 10;
  doc
    .font('Bold')
    .fontSize(8.5)
    .fillColor('#0F172A')
    .text(fitText(data.fullName, 44), infoX, originY + 44, {
      width: infoW,
      height: 22,
      lineGap: 1,
      ellipsis: true,
    });

  doc
    .font('Bold')
    .fontSize(6.6)
    .fillColor(primary)
    .text(fitText(data.designation, 42), infoX, originY + 67, {
      width: infoW,
      ellipsis: true,
    });

  const detailW = qrX - infoX - 4;
  let cursorY = originY + 80;
  const drawField = (label: string, val: string) => {
    doc
      .font('Regular')
      .fontSize(4.9)
      .fillColor('#64748B')
      .text(label, infoX, cursorY, { width: detailW });
    doc
      .font('Bold')
      .fontSize(6.0)
      .fillColor('#1E293B')
      .text(fitText(val, 28), infoX, cursorY + 6, { width: detailW, ellipsis: true });
    cursorY += 15;
  };

  drawField('EMP CODE', data.employeeCode);
  if (data.departmentName) {
    drawField('DEPARTMENT', data.departmentName);
  }
  drawField('BRANCH', data.branchName);

  // Card number caption under photo
  doc
    .font('Bold')
    .fontSize(5.4)
    .fillColor('#475569')
    .text(data.cardNumber, photoX, photoY + photoH + 5, {
      width: photoW,
      align: 'center',
    });

  // Footer band
  doc
    .font('Regular')
    .fontSize(5.2)
    .fillColor('#FFFFFF')
    .text(`Valid Thru: ${data.validUntilIso}`, originX + 10, originY + H - 9.5, {
      width: W - 20,
      align: 'left',
    });
  if (data.officialWebsite) {
    doc
      .font('Regular')
      .fontSize(4.9)
      .fillColor('#E2E8F0')
      .text(fitText(data.officialWebsite, 32), originX + 10, originY + H - 9.5, {
        width: W - 20,
        align: 'right',
      });
  }

  // Optional SAMPLE watermark
  if (data.isSample) {
    doc.save();
    doc.opacity(0.22);
    doc.rotate(-22, { origin: [originX + W / 2, originY + H / 2] });
    doc
      .font('Bold')
      .fontSize(26)
      .fillColor('#DC2626')
      .text('SAMPLE', originX + W / 2 - 62, originY + H / 2 - 14);
    doc.restore();
  }

  doc.restore();
}

function drawBackCard(
  doc: PDFKit.PDFDocument,
  data: IdCardRenderData,
  assets: Awaited<ReturnType<typeof prepareAssets>>,
  originX: number,
  originY: number,
) {
  const W = CR80_WIDTH_PT;
  const H = CR80_HEIGHT_PT;
  const primary = data.primaryColor || '#0F4C81';

  doc.save();
  doc.roundedRect(originX, originY, W, H, 6).fillAndStroke('#FFFFFF', '#CBD5E1');
  doc.save();
  doc.roundedRect(originX, originY, W, H, 6).clip();
  doc.rect(originX, originY, W, 14).fill(primary);
  doc.rect(originX, originY + H - 8, W, 8).fill(primary);
  doc.restore();

  doc
    .font('Bold')
    .fontSize(5.8)
    .fillColor('#FFFFFF')
    .text(fitText(data.organizationDisplayName, 48), originX + 8, originY + 4, {
      width: W - 16,
      align: 'center',
      ellipsis: true,
    });

  // Barcode (Code 128) centered
  doc.image(assets.barcodePng, originX + 34, originY + 20, { fit: [W - 68, 30] });

  // Details box (respecting privacy flags!)
  let y = originY + 56;
  const leftX = originX + 10;
  const colW = W - 20;

  const metaParts: string[] = [];
  metaParts.push(`Issued: ${data.issuedDateIso}`);
  metaParts.push(`Valid Until: ${data.validUntilIso}`);
  doc.font('Regular').fontSize(5.2).fillColor('#334155').text(metaParts.join('   |   '), leftX, y, {
    width: colW,
  });
  y += 10;

  if (data.showBloodGroup && data.bloodGroup) {
    doc
      .font('Bold')
      .fontSize(5.4)
      .fillColor('#B91C1C')
      .text(`Blood Group: ${data.bloodGroup}`, leftX, y, { width: colW });
    y += 9;
  }

  if (
    data.showEmergencyContact &&
    data.emergencyContactName &&
    data.emergencyContactMobile
  ) {
    doc
      .font('Regular')
      .fontSize(5.0)
      .fillColor('#1E293B')
      .text(
        `Emergency: ${fitText(data.emergencyContactName, 24)} (${data.emergencyContactMobile})`,
        leftX,
        y,
        { width: colW, ellipsis: true },
      );
    y += 9;
  }

  doc
    .font('Bold')
    .fontSize(4.9)
    .fillColor('#475569')
    .text('RETURN IF FOUND TO:', leftX, y + 1, { width: colW });
  y += 8;
  doc
    .font('Regular')
    .fontSize(4.8)
    .fillColor('#334155')
    .text(fitText(data.companyAddress, 110), leftX, y, {
      width: colW - 68,
      height: 20,
      ellipsis: true,
    });
  y += 20;
  doc
    .font('Regular')
    .fontSize(4.8)
    .fillColor('#334155')
    .text(`Contact: ${data.officialContactNumber}`, leftX, y, { width: colW - 68 });

  // Terms (bottom left)
  const terms =
    data.termsAndInstructions ??
    'This card is non-transferable and property of the organization. Report loss immediately to HR.';
  doc
    .font('Regular')
    .fontSize(4.3)
    .fillColor('#64748B')
    .text(fitText(terms, 130), leftX, originY + H - 24, {
      width: colW - 72,
      height: 15,
      ellipsis: true,
    });

  // Authorized signature (bottom right)
  const sigX = originX + W - 70;
  const sigY = originY + H - 36;
  if (assets.signaturePng) {
    doc.image(assets.signaturePng, sigX, sigY, { fit: [60, 18] });
  }
  doc
    .moveTo(sigX, originY + H - 17)
    .lineTo(sigX + 60, originY + H - 17)
    .lineWidth(0.5)
    .stroke('#64748B');
  doc
    .font('Regular')
    .fontSize(4.5)
    .fillColor('#475569')
    .text('Authorized Signatory', sigX, originY + H - 15.5, {
      width: 60,
      align: 'center',
    });

  if (data.isSample) {
    doc.save();
    doc.opacity(0.22);
    doc.rotate(-22, { origin: [originX + W / 2, originY + H / 2] });
    doc
      .font('Bold')
      .fontSize(26)
      .fillColor('#DC2626')
      .text('SAMPLE', originX + W / 2 - 62, originY + H / 2 - 14);
    doc.restore();
  }

  doc.restore();
}

/**
 * Generates a print-ready 2-page CR80 PDF (Page 1 = Front, Page 2 = Back).
 */
export async function generateCr80IdCardPdf(data: IdCardRenderData): Promise<Buffer> {
  const fonts = resolveUnicodeFonts();
  const assets = await prepareAssets(data);

  const doc = new PDFDocument({
    size: [CR80_WIDTH_PT, CR80_HEIGHT_PT],
    margin: 0,
    info: {
      Title: `Employee ID Card - ${data.cardNumber}`,
      Author: data.organizationDisplayName,
      Subject: 'Employee Identity Card (CR80)',
    },
  });
  doc.registerFont('Regular', fonts.regular);
  doc.registerFont('Bold', fonts.bold);

  drawFrontCard(doc, data, assets, 0, 0);
  doc.addPage({ size: [CR80_WIDTH_PT, CR80_HEIGHT_PT], margin: 0 });
  drawBackCard(doc, data, assets, 0, 0);

  return collectPdfBuffer(doc);
}

/**
 * Generates an A4 print-ready sheet placing front & back side-by-side with crop guides.
 * Supports 1 or many employee ID cards (4 rows per A4 page = 4 double-sided cards per page).
 */
export async function generateA4PrintableIdCardsPdf(
  cards: IdCardRenderData[],
  title = 'Printable Employee ID Cards (A4)',
): Promise<Buffer> {
  const fonts = resolveUnicodeFonts();
  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    info: {
      Title: title,
      Subject: 'Print-Ready A4 Employee ID Cards Sheet',
    },
  });
  doc.registerFont('Regular', fonts.regular);
  doc.registerFont('Bold', fonts.bold);

  const cardsPerPage = 4;
  const startXLeft = 40;
  const gapX = 30;
  const startXRight = startXLeft + CR80_WIDTH_PT + gapX;
  const startY = 58;
  const rowGap = 32;

  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i]!;
    const idxOnPage = i % cardsPerPage;
    if (i > 0 && idxOnPage === 0) {
      doc.addPage({ size: 'A4', margin: 0 });
    }
    if (idxOnPage === 0) {
      doc
        .font('Bold')
        .fontSize(11)
        .fillColor('#0F4C81')
        .text(title, startXLeft, 24);
      doc
        .font('Regular')
        .fontSize(7.5)
        .fillColor('#64748B')
        .text('FRONT SIDE (CR80 85.60 × 53.98 mm)', startXLeft, 43);
      doc
        .font('Regular')
        .fontSize(7.5)
        .fillColor('#64748B')
        .text('BACK SIDE (CR80 85.60 × 53.98 mm)', startXRight, 43);
    }

    const rowY = startY + idxOnPage * (CR80_HEIGHT_PT + rowGap);
    const assets = await prepareAssets(card);
    drawFrontCard(doc, card, assets, startXLeft, rowY);
    drawBackCard(doc, card, assets, startXRight, rowY);

    doc
      .font('Regular')
      .fontSize(6.5)
      .fillColor('#94A3B8')
      .text(
        `${card.employeeCode} • ${card.cardNumber} • Cut along border`,
        startXLeft,
        rowY + CR80_HEIGHT_PT + 5,
      );
  }

  return collectPdfBuffer(doc);
}
