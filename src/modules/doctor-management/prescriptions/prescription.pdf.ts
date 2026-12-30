import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import sharp from 'sharp';
import { A4_HEIGHT_PT, A4_WIDTH_PT, resolveUnicodeFonts } from '../../hrms/id-cards/id-card.pdf.js';

export interface PrescriptionPdfItem {
  medicineNameSnapshot: string;
  formulation?: string | null;
  potency?: string | null;
  dosage?: string | null;
  dosageUnit?: string | null;
  frequency?: string | null;
  duration?: string | null;
  timing?: string | null;
  foodInstructions?: string | null;
  specialInstructions?: string | null;
}

export interface PrescriptionPdfData {
  organizationName: string;
  organizationAddress: string;
  branchName: string;
  branchAddress: string;
  branchPhone: string;
  branchEmail: string;
  doctorName: string;
  doctorQualifications?: string | null;
  doctorRegistration?: string | null;
  patientName: string;
  patientUhid: string;
  patientAge?: string | null;
  patientGender?: string | null;
  prescriptionNumber: string;
  prescriptionDate: string;
  diagnosis?: string | null;
  items: PrescriptionPdfItem[];
  generalAdvice?: string | null;
  dietAdvice?: string | null;
  lifestyleAdvice?: string | null;
  precautions?: string | null;
  followUpDate?: string | null;
  status: 'DRAFT' | 'SIGNED' | 'AMENDED' | 'CANCELLED';
  verificationCode: string;
  signatureBuffer?: Buffer | null;
  stampBuffer?: Buffer | null;
  logoBuffer?: Buffer | null;
  isSample?: boolean;
}

async function normalizeImage(buf: Buffer | null | undefined, maxW: number, maxH: number): Promise<Buffer | null> {
  if (!buf || buf.byteLength === 0) return null;
  try {
    return await sharp(buf, { limitInputPixels: 15_000_000, failOn: 'error' })
      .resize(maxW, maxH, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
  } catch {
    return null;
  }
}

/**
 * Generates a professional A4 multi-page prescription PDF:
 * - Embedded Unicode DejaVu Sans fonts (₹ and Indic/Latin glyphs safe)
 * - Repeated medicine table headers on page breaks
 * - DRAFT / CANCELLED / SAMPLE diagonal watermark when unsigned
 * - Never prints confidential clinical notes or private registration documents
 * - QR code embeds only opaque verification reference (zero PHI/clinical data)
 */
export async function generatePrescriptionPdf(data: PrescriptionPdfData): Promise<Buffer> {
  const fonts = resolveUnicodeFonts();
  const [logoPng, sigPng, stampPng, qrPng] = await Promise.all([
    normalizeImage(data.logoBuffer, 100, 50),
    normalizeImage(data.signatureBuffer, 140, 44),
    normalizeImage(data.stampBuffer, 90, 50),
    QRCode.toBuffer(`RX:${data.verificationCode}`, { width: 84, margin: 1 }),
  ]);

  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    bufferPages: true,
    info: {
      Title: `Prescription ${data.prescriptionNumber}`,
      Author: data.organizationName,
      Subject: `Prescription ${data.prescriptionNumber}`,
    },
  });

  doc.registerFont('Sans', fonts.regular);
  doc.registerFont('SansBold', fonts.bold);

  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const donePromise = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const MARGIN = 36;
  const CONTENT_W = A4_WIDTH_PT - MARGIN * 2;
  const PRIMARY = '#0F4C81';
  const BORDER = '#CBD5E1';
  const MUTED = '#475569';
  const TEXT = '#0F172A';
  const FOOTER_RESERVE = 64;

  const drawWatermark = () => {
    const label = data.isSample
      ? 'SAMPLE — SYNTHETIC DATA'
      : data.status === 'DRAFT'
        ? 'DRAFT — UNSIGNED'
        : data.status === 'CANCELLED'
          ? 'CANCELLED'
          : null;
    if (!label) return;
    doc.save();
    doc.rotate(-35, { origin: [A4_WIDTH_PT / 2, A4_HEIGHT_PT / 2] });
    doc.font('SansBold').fontSize(38).fillColor('#DC2626').fillOpacity(0.11);
    doc.text(label, 60, A4_HEIGHT_PT / 2 - 20, { align: 'center', width: A4_WIDTH_PT - 120 });
    doc.restore();
    doc.fillOpacity(1);
  };

  const drawHeader = (): number => {
    doc.rect(0, 0, A4_WIDTH_PT, 6).fill(PRIMARY);
    let leftX = MARGIN;
    if (logoPng) {
      doc.image(logoPng, MARGIN, 18, { fit: [64, 44] });
      leftX = MARGIN + 72;
    }

    doc.font('SansBold').fontSize(14).fillColor(PRIMARY).text(data.organizationName, leftX, 18, {
      width: 280,
    });
    doc.font('Sans').fontSize(8.2).fillColor(MUTED).text(`${data.branchName} — ${data.branchAddress}`, leftX, 37, {
      width: 290,
    });
    doc.text(`Tel: ${data.branchPhone} | ${data.branchEmail}`, leftX, 58, { width: 290 });

    // Doctor info right block
    doc.font('SansBold').fontSize(11).fillColor(TEXT).text(data.doctorName, A4_WIDTH_PT - MARGIN - 195, 18, {
      width: 195,
      align: 'right',
    });
    if (data.doctorQualifications) {
      doc.font('Sans').fontSize(8.2).fillColor(MUTED).text(data.doctorQualifications, A4_WIDTH_PT - MARGIN - 195, 34, {
        width: 195,
        align: 'right',
      });
    }
    if (data.doctorRegistration) {
      doc.font('Sans').fontSize(7.8).fillColor(MUTED).text(`Reg: ${data.doctorRegistration}`, A4_WIDTH_PT - MARGIN - 195, 50, {
        width: 195,
        align: 'right',
      });
    }

    doc.moveTo(MARGIN, 78).lineTo(A4_WIDTH_PT - MARGIN, 78).lineWidth(1).strokeColor(PRIMARY).stroke();
    return 88;
  };

  const colDefs = [
    { label: '#', width: 22 },
    { label: 'Medicine / Formulation', width: 148 },
    { label: 'Potency', width: 46 },
    { label: 'Dosage', width: 56 },
    { label: 'Freq', width: 44 },
    { label: 'Duration', width: 48 },
    { label: 'Instructions', width: CONTENT_W - (22 + 148 + 46 + 56 + 44 + 48) },
  ];

  const drawTableHeader = (y: number): number => {
    doc.rect(MARGIN, y, CONTENT_W, 20).fill('#F1F5F9');
    doc.rect(MARGIN, y, CONTENT_W, 20).lineWidth(0.5).strokeColor(BORDER).stroke();
    let x = MARGIN;
    doc.font('SansBold').fontSize(7.8).fillColor(PRIMARY);
    for (const col of colDefs) {
      doc.text(col.label, x + 4, y + 6, { width: col.width - 8, ellipsis: true });
      x += col.width;
    }
    return y + 20;
  };

  drawWatermark();
  let y = drawHeader();

  // Patient & Prescription metadata strip
  doc.rect(MARGIN, y, CONTENT_W, 44).fill('#F8FAFC');
  doc.rect(MARGIN, y, CONTENT_W, 44).lineWidth(0.5).strokeColor(BORDER).stroke();
  doc.font('SansBold').fontSize(8.8).fillColor(TEXT).text(`Patient: ${data.patientName}`, MARGIN + 8, y + 7, { width: 240 });
  doc.font('Sans').fontSize(8).fillColor(MUTED).text(
    `UHID: ${data.patientUhid}${data.patientAge ? ` | Age: ${data.patientAge}` : ''}${data.patientGender ? ` | ${data.patientGender}` : ''}`,
    MARGIN + 8,
    y + 23,
    { width: 260 },
  );
  doc.font('SansBold').fontSize(8.8).fillColor(PRIMARY).text(
    `Rx No: ${data.prescriptionNumber}`,
    A4_WIDTH_PT - MARGIN - 210,
    y + 7,
    { width: 202, align: 'right' },
  );
  doc.font('Sans').fontSize(8).fillColor(MUTED).text(
    `Date: ${data.prescriptionDate} | Status: ${data.status}`,
    A4_WIDTH_PT - MARGIN - 210,
    y + 23,
    { width: 202, align: 'right' },
  );
  y += 54;

  if (data.diagnosis) {
    doc.font('SansBold').fontSize(8.5).fillColor(PRIMARY).text('Clinical Diagnosis:', MARGIN, y);
    const diagH = doc.heightOfString(data.diagnosis, { width: CONTENT_W - 105 });
    doc.font('Sans').fontSize(8.5).fillColor(TEXT).text(data.diagnosis, MARGIN + 100, y, {
      width: CONTENT_W - 105,
    });
    y += Math.max(16, diagH + 6);
  }

  doc.font('SansBold').fontSize(12).fillColor(PRIMARY).text('Rx', MARGIN, y);
  y += 18;
  y = drawTableHeader(y);

  for (let i = 0; i < data.items.length; i++) {
    const item = data.items[i]!;
    const medText = [item.medicineNameSnapshot, item.formulation].filter(Boolean).join('\n');
    const dosageText = [item.dosage, item.dosageUnit].filter(Boolean).join(' ') || '-';
    const instrText =
      [item.timing, item.foodInstructions, item.specialInstructions].filter(Boolean).join('; ') || '-';

    doc.font('Sans').fontSize(7.8);
    const heights = [
      doc.heightOfString(medText, { width: colDefs[1]!.width - 8 }),
      doc.heightOfString(item.potency ?? '-', { width: colDefs[2]!.width - 8 }),
      doc.heightOfString(dosageText, { width: colDefs[3]!.width - 8 }),
      doc.heightOfString(item.frequency ?? '-', { width: colDefs[4]!.width - 8 }),
      doc.heightOfString(item.duration ?? '-', { width: colDefs[5]!.width - 8 }),
      doc.heightOfString(instrText, { width: colDefs[6]!.width - 8 }),
    ];
    const rowH = Math.max(22, Math.max(...heights) + 10);

    if (y + rowH > A4_HEIGHT_PT - FOOTER_RESERVE && i < data.items.length) {
      doc.addPage();
      drawWatermark();
      y = drawHeader();
      y = drawTableHeader(y);
    }

    if (i % 2 === 1) {
      doc.rect(MARGIN, y, CONTENT_W, rowH).fill('#F8FAFC');
    }
    doc.rect(MARGIN, y, CONTENT_W, rowH).lineWidth(0.4).strokeColor(BORDER).stroke();

    const vals = [
      String(i + 1),
      medText,
      item.potency ?? '-',
      dosageText,
      item.frequency ?? '-',
      item.duration ?? '-',
      instrText,
    ];
    let x = MARGIN;
    for (let c = 0; c < colDefs.length; c++) {
      doc.font(c === 1 ? 'SansBold' : 'Sans').fontSize(7.8).fillColor(TEXT).text(vals[c]!, x + 4, y + 5, {
        width: colDefs[c]!.width - 8,
      });
      x += colDefs[c]!.width;
    }
    y += rowH;
  }

  y += 14;

  // Advice blocks
  const adviceBlocks: Array<[string, string | null | undefined]> = [
    ['General Advice', data.generalAdvice],
    ['Diet Advice', data.dietAdvice],
    ['Lifestyle Advice', data.lifestyleAdvice],
    ['Precautions', data.precautions],
    ['Follow-up Date', data.followUpDate],
  ].filter(([, v]) => Boolean(v && v.trim())) as Array<[string, string]>;

  for (const [label, value] of adviceBlocks) {
    if (!value) continue;
    doc.font('Sans').fontSize(8.2);
    const h = doc.heightOfString(value, { width: CONTENT_W - 105 }) + 8;
    if (y + h > A4_HEIGHT_PT - FOOTER_RESERVE - 85) {
      doc.addPage();
      drawWatermark();
      y = drawHeader();
    }
    doc.font('SansBold').fontSize(8.2).fillColor(PRIMARY).text(`${label}:`, MARGIN, y, { width: 98 });
    doc.font('Sans').fontSize(8.2).fillColor(TEXT).text(value, MARGIN + 102, y, { width: CONTENT_W - 105 });
    y += Math.max(16, h);
  }

  // Signature & verification block near bottom
  const sigBlockY = Math.max(y + 18, A4_HEIGHT_PT - FOOTER_RESERVE - 82);
  if (sigBlockY + 75 > A4_HEIGHT_PT - FOOTER_RESERVE) {
    doc.addPage();
    drawWatermark();
  }
  const finalSigY = Math.min(sigBlockY, A4_HEIGHT_PT - FOOTER_RESERVE - 78);

  // Left: opaque QR verification reference
  doc.image(qrPng, MARGIN, finalSigY, { fit: [54, 54] });
  doc.font('Sans').fontSize(6.8).fillColor(MUTED).text(
    `Verification Ref:\n${data.verificationCode}\n(Authenticated lookup only)`,
    MARGIN + 60,
    finalSigY + 10,
    { width: 170 },
  );

  // Right: Doctor stamp & signature
  const rightStart = A4_WIDTH_PT - MARGIN - 200;
  if (stampPng) {
    doc.image(stampPng, rightStart, finalSigY + 2, { fit: [64, 42] });
  }
  if (sigPng && data.status !== 'DRAFT') {
    doc.image(sigPng, rightStart + 72, finalSigY + 2, { fit: [120, 40] });
  }
  doc.moveTo(rightStart + 68, finalSigY + 46).lineTo(A4_WIDTH_PT - MARGIN, finalSigY + 46).lineWidth(0.5).strokeColor(MUTED).stroke();
  doc.font('SansBold').fontSize(8).fillColor(TEXT).text(data.doctorName, rightStart + 68, finalSigY + 50, {
    width: 132,
    align: 'center',
  });
  doc.font('Sans').fontSize(6.8).fillColor(MUTED).text(
    data.status === 'DRAFT' ? 'Unsigned Draft' : 'Authorized Clinician Signature',
    rightStart + 68,
    finalSigY + 62,
    { width: 132, align: 'center' },
  );

  // Add page numbers & footer on every page
  const pageRange = doc.bufferedPageRange();
  for (let p = 0; p < pageRange.count; p++) {
    doc.switchToPage(p);
    const fy = A4_HEIGHT_PT - 34;
    doc.moveTo(MARGIN, fy - 6).lineTo(A4_WIDTH_PT - MARGIN, fy - 6).lineWidth(0.4).strokeColor(BORDER).stroke();
    doc.font('Sans').fontSize(6.8).fillColor(MUTED).text(
      `Generated by ${data.organizationName} ERP | Confidential patient document — do not share publicly`,
      MARGIN,
      fy,
      { width: CONTENT_W - 80, lineBreak: false },
    );
    doc.text(`Page ${p + 1} of ${pageRange.count}`, A4_WIDTH_PT - MARGIN - 80, fy, {
      width: 80,
      align: 'right',
      lineBreak: false,
    });
  }

  doc.end();
  return donePromise;
}
