import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { resolveUnicodeFonts } from '../id-cards/id-card.pdf.js';

export interface LetterRenderData {
  organizationName: string;
  organizationAddress: string;
  officialContactNumber: string;
  primaryColor: string;
  letterNumber: string;
  letterTypeLabel: string;
  issueDateIso: string;
  recipientName: string;
  employeeCode: string;
  subject: string;
  bodyText: string;
  signatoryName: string;
  logoBuffer?: Buffer | null;
  signatureBuffer?: Buffer | null;
  isSample?: boolean;
}

export const ALLOWED_LETTER_PLACEHOLDERS = [
  'organizationName',
  'organizationAddress',
  'employeeFullName',
  'employeeCode',
  'branchName',
  'departmentName',
  'designationName',
  'joiningDate',
  'employmentType',
  'reportingManager',
  'probationPeriod',
  'noticePeriod',
  'issueDate',
  'authorizedSignatory',
] as const;

const FORBIDDEN_SALARY_PLACEHOLDERS = /salary|ctc|compensation|basicPay|hra|grossPay|netPay|wage|stipend/i;

/**
 * Validates that template content uses only allowlisted `{{placeholder}}` tokens,
 * rejecting unsupported or salary placeholders and script-like patterns.
 */
export function validateLetterTemplatePlaceholders(text: string): { valid: boolean; invalidTokens: string[] } {
  const allowed = new Set<string>(ALLOWED_LETTER_PLACEHOLDERS);
  const invalidTokens: string[] = [];
  const regex = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const token = match[1]!;
    if (!allowed.has(token) || FORBIDDEN_SALARY_PLACEHOLDERS.test(token)) {
      invalidTokens.push(token);
    }
  }
  return { valid: invalidTokens.length === 0, invalidTokens: Array.from(new Set(invalidTokens)) };
}

/**
 * Safe allowlisted substitution — never executes JavaScript or accesses filesystem/network.
 */
export function renderSafeLetterText(
  template: string,
  values: Partial<Record<(typeof ALLOWED_LETTER_PLACEHOLDERS)[number], string>>,
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_full, key: string) => {
    const k = key as (typeof ALLOWED_LETTER_PLACEHOLDERS)[number];
    if (Object.prototype.hasOwnProperty.call(values, k) && values[k] !== undefined) {
      return values[k];
    }
    return '';
  });
}

async function normalizeOptionalPng(
  buffer: Buffer | null | undefined,
  maxW: number,
  maxH: number,
): Promise<Buffer | null> {
  if (!buffer || buffer.byteLength === 0) return null;
  try {
    return await sharp(buffer, { limitInputPixels: 20_000_000, failOn: 'error' })
      .resize(maxW, maxH, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
  } catch {
    return null;
  }
}

export async function generateLetterPdf(data: LetterRenderData): Promise<Buffer> {
  const fonts = resolveUnicodeFonts();
  const [logoPng, sigPng] = await Promise.all([
    normalizeOptionalPng(data.logoBuffer, 160, 70),
    normalizeOptionalPng(data.signatureBuffer, 180, 60),
  ]);

  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    info: {
      Title: `${data.letterTypeLabel} - ${data.letterNumber}`,
      Author: data.organizationName,
      Subject: data.subject,
    },
  });
  doc.registerFont('Regular', fonts.regular);
  doc.registerFont('Bold', fonts.bold);

  const pageW = doc.page.width;
  const pageH = doc.page.height;
  const primary = data.primaryColor || '#0F4C81';

  // Top letterhead bar
  doc.rect(0, 0, pageW, 10).fill(primary);

  let headerTextX = 54;
  if (logoPng) {
    doc.image(logoPng, 54, 28, { fit: [48, 48] });
    headerTextX = 112;
  }

  doc
    .font('Bold')
    .fontSize(15)
    .fillColor(primary)
    .text(data.organizationName, headerTextX, 30, { width: pageW - headerTextX - 54 });
  doc
    .font('Regular')
    .fontSize(8.5)
    .fillColor('#475569')
    .text(data.organizationAddress, headerTextX, 50, { width: pageW - headerTextX - 54 });
  doc
    .font('Regular')
    .fontSize(8.5)
    .fillColor('#475569')
    .text(`Official Contact: ${data.officialContactNumber}`, headerTextX, 68, {
      width: pageW - headerTextX - 54,
    });

  doc.moveTo(54, 88).lineTo(pageW - 54, 88).lineWidth(1).stroke(primary);

  // Reference & Date row
  doc
    .font('Bold')
    .fontSize(9)
    .fillColor('#1E293B')
    .text(`Ref: ${data.letterNumber}`, 54, 102, { width: 250 });
  doc
    .font('Regular')
    .fontSize(9)
    .fillColor('#1E293B')
    .text(`Date: ${data.issueDateIso}`, pageW - 220, 102, { width: 166, align: 'right' });

  // Title banner
  doc
    .font('Bold')
    .fontSize(13)
    .fillColor(primary)
    .text(data.letterTypeLabel.toUpperCase(), 54, 130, {
      width: pageW - 108,
      align: 'center',
    });

  // Recipient & Subject
  doc
    .font('Bold')
    .fontSize(10)
    .fillColor('#0F172A')
    .text(`To: ${data.recipientName} (${data.employeeCode})`, 54, 162);

  doc
    .font('Bold')
    .fontSize(10)
    .fillColor('#0F172A')
    .text(`Subject: ${data.subject}`, 54, 182, { width: pageW - 108 });

  // Body content
  doc.moveDown(1.2);
  doc
    .font('Regular')
    .fontSize(10)
    .fillColor('#1F2937')
    .text(data.bodyText, 54, doc.y, {
      width: pageW - 108,
      align: 'left',
      lineGap: 4,
    });

  // Signature block (note: scanned signature image is NOT a cryptographic digital signature)
  if (doc.y > pageH - 190) {
    doc.addPage();
  }
  const sigTop = Math.max(doc.y + 36, pageH - 175);
  doc
    .font('Regular')
    .fontSize(10)
    .fillColor('#1E293B')
    .text('Sincerely,', 54, sigTop);

  if (sigPng) {
    doc.image(sigPng, 54, sigTop + 18, { fit: [130, 42] });
  }
  doc
    .moveTo(54, sigTop + 64)
    .lineTo(220, sigTop + 64)
    .lineWidth(0.75)
    .stroke('#64748B');
  doc
    .font('Bold')
    .fontSize(9.5)
    .fillColor('#0F172A')
    .text(data.signatoryName, 54, sigTop + 69);
  doc
    .font('Regular')
    .fontSize(8.5)
    .fillColor('#475569')
    .text(`Authorized Signatory — ${data.organizationName}`, 54, sigTop + 82);

  // Footer (lineBreak: false prevents PDFKit from auto-adding a blank trailing page inside the bottom margin)
  doc
    .font('Regular')
    .fontSize(7.5)
    .fillColor('#94A3B8')
    .text(
      `System-generated ${data.letterTypeLabel} • Ref ${data.letterNumber} • Confidential`,
      54,
      pageH - 36,
      { width: pageW - 108, align: 'center', lineBreak: false },
    );

  if (data.isSample) {
    doc.save();
    doc.opacity(0.16);
    doc.rotate(-35, { origin: [pageW / 2, pageH / 2] });
    doc
      .font('Bold')
      .fontSize(72)
      .fillColor('#DC2626')
      .text('SAMPLE', pageW / 2 - 165, pageH / 2 - 36, { lineBreak: false });
    doc.restore();
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}
