import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { resolveUnicodeFonts } from '../id-cards/id-card.pdf.js';
import { amountToIndianWords, formatIndianCurrency } from './payroll-decimal.js';

export interface PayslipLineItem {
  label: string;
  code?: string;
  amount: string; // Decimal string e.g. "20000.00"
  note?: string | null;
}

export interface PayslipRenderData {
  organizationName: string;
  organizationLegalName?: string | null;
  organizationAddress: string;
  officialContactNumber: string;
  officialEmail?: string | null;
  primaryColor?: string;
  payslipNumber: string;
  monthLabel: string; // e.g. "January 2027"
  isDraft?: boolean;
  isSample?: boolean;
  employeeName: string;
  employeeCode: string;
  department?: string | null;
  designation?: string | null;
  payrollBranch: string;
  joiningDate: string;
  employmentType?: string | null;
  paymentMode: string;
  maskedBankAccount?: string | null;
  bankName?: string | null;
  ifscCode?: string | null;
  attendance: {
    calendarDays: number;
    eligibleDays: string;
    scheduledDays: string;
    presentUnits: string;
    paidLeaves: string;
    unpaidLeaves: string;
    paidHolidays: string;
    weeklyOffs: string;
    overtimeHours: string;
  };
  earnings: PayslipLineItem[];
  deductions: PayslipLineItem[];
  grossEarnings: string;
  additionalEarnings: string;
  totalEarnings: string;
  totalDeductions: string;
  netPay: string;
  currency: string;
  paymentStatus?: string | null;
  generatedDateIso: string;
  signatoryName?: string | null;
  organizationNote?: string | null;
  payrollQueryContact?: string | null;
  logoBuffer?: Buffer | null;
  signatureBuffer?: Buffer | null;
}

async function normalizePng(buf: Buffer | null | undefined, maxW: number, maxH: number): Promise<Buffer | null> {
  if (!buf || buf.byteLength === 0) return null;
  try {
    return await sharp(buf, { limitInputPixels: 20_000_000, failOn: 'error' })
      .resize(maxW, maxH, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
  } catch {
    return null;
  }
}

/**
 * Generates a professional A4 portrait PDF salary slip with:
 * - Dynamic organization branding
 * - Embedded Unicode DejaVu Sans fonts (₹ supported)
 * - Dynamic row heights & multi-page support with repeated headers
 * - Indian number grouping & Indian English amount in words
 * - Strictly masked bank account details (never prints full account numbers or Aadhaar)
 */
export async function generatePayslipPdf(data: PayslipRenderData): Promise<Buffer> {
  const fonts = resolveUnicodeFonts();
  const [logoPng, sigPng] = await Promise.all([
    normalizePng(data.logoBuffer, 140, 70),
    normalizePng(data.signatureBuffer, 160, 50),
  ]);

  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    bufferPages: true,
    info: {
      Title: `Payslip ${data.payslipNumber} - ${data.monthLabel}`,
      Author: data.organizationName,
      Subject: `Salary Slip for ${data.monthLabel}`,
    },
  });

  doc.registerFont('Regular', fonts.regular);
  doc.registerFont('Bold', fonts.bold);

  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const donePromise = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const primary = data.primaryColor || '#0F4C81';
  const pageW = doc.page.width; // 595.28 pt
  const pageH = doc.page.height; // 841.89 pt
  const marginX = 40;
  const contentW = pageW - marginX * 2;
  const bottomLimit = pageH - 60;

  const drawWatermark = () => {
    if (!data.isDraft && !data.isSample) return;
    const text = data.isSample ? 'SAMPLE PAYSLIP' : 'DRAFT PREVIEW';
    doc.save();
    doc.opacity(0.08);
    doc.font('Bold').fontSize(48).fillColor('#991B1B');
    doc.rotate(-35, { origin: [pageW / 2, pageH / 2] });
    doc.text(text, pageW / 2 - 220, pageH / 2 - 20, { width: 440, align: 'center' });
    doc.restore();
  };

  const drawTopHeader = (isContinuation = false): number => {
    doc.rect(0, 0, pageW, 8).fill(primary);
    let textX = marginX;
    const headerTop = 24;
    if (logoPng && !isContinuation) {
      doc.image(logoPng, marginX, headerTop, { fit: [52, 52] });
      textX = marginX + 62;
    }

    const displayOrg = data.organizationLegalName || data.organizationName;
    const rightColW = 165;
    const orgColW = contentW - (textX - marginX) - rightColW - 10;

    doc.font('Bold').fontSize(isContinuation ? 11 : 14).fillColor(primary);
    doc.text(displayOrg, textX, headerTop, { width: orgColW });
    let orgBottomY = doc.y;

    if (!isContinuation) {
      doc.font('Regular').fontSize(7.5).fillColor('#475569');
      doc.text(data.organizationAddress, textX, orgBottomY + 2, { width: orgColW });
      orgBottomY = doc.y;
      const contactParts = [
        data.officialContactNumber ? `Tel: ${data.officialContactNumber}` : '',
        data.officialEmail ? `Email: ${data.officialEmail}` : '',
      ].filter(Boolean);
      if (contactParts.length > 0) {
        doc.text(contactParts.join(' | '), textX, orgBottomY + 1, { width: orgColW });
        orgBottomY = doc.y;
      }
    }

    const rx = pageW - marginX - rightColW;
    doc.font('Bold').fontSize(isContinuation ? 9 : 11).fillColor('#0F172A');
    doc.text(
      isContinuation ? 'PAYSLIP (CONTINUED)' : 'SALARY SLIP',
      rx,
      headerTop,
      { width: rightColW, align: 'right' },
    );
    doc.font('Bold').fontSize(9.5).fillColor(primary);
    doc.text(data.monthLabel, rx, doc.y + 1, { width: rightColW, align: 'right' });
    doc.font('Regular').fontSize(7.5).fillColor('#475569');
    doc.text(`Payslip No: ${data.payslipNumber}`, rx, doc.y + 2, { width: rightColW, align: 'right' });
    if (isContinuation) {
      doc.text(`${data.employeeName} (${data.employeeCode})`, rx, doc.y + 1, {
        width: rightColW,
        align: 'right',
      });
    }

    const dividerY = Math.max(orgBottomY, doc.y, headerTop + (isContinuation ? 32 : 52)) + 10;
    doc.moveTo(marginX, dividerY).lineTo(pageW - marginX, dividerY).strokeColor(primary).lineWidth(1.2).stroke();
    return dividerY + 12;
  };

  drawWatermark();
  let y = drawTopHeader(false);

  // Employee Information Box (dynamic height for long names/addresses)
  const infoPairs: Array<[string, string]> = [
    ['Employee Name', data.employeeName],
    ['Employee ID', data.employeeCode],
    ['Department', data.department || '—'],
    ['Designation', data.designation || '—'],
    ['Payroll Branch', data.payrollBranch],
    ['Date of Joining', data.joiningDate],
    ['Employment Type', data.employmentType || '—'],
    ['Payment Mode', data.paymentMode.replace(/_/g, ' ')],
    ['Bank Account', data.maskedBankAccount || '—'],
    ['Bank / IFSC', [data.bankName, data.ifscCode].filter(Boolean).join(' / ') || '—'],
  ];

  const colW = contentW / 2 - 12;
  const boxPadding = 10;
  const infoRows: Array<[[string, string], [string, string] | null]> = [];
  for (let i = 0; i < infoPairs.length; i += 2) {
    infoRows.push([infoPairs[i]!, infoPairs[i + 1] ?? null]);
  }

  let infoHeight = boxPadding * 2 + 16;
  const rowHeights: number[] = [];
  doc.font('Regular').fontSize(8.2);
  for (const [left, right] of infoRows) {
    const hL = doc.heightOfString(left[1], { width: colW - 88 });
    const hR = right ? doc.heightOfString(right[1], { width: colW - 88 }) : 0;
    const rh = Math.max(14, hL, hR) + 4;
    rowHeights.push(rh);
    infoHeight += rh;
  }

  doc.roundedRect(marginX, y, contentW, infoHeight, 4).fillAndStroke('#F8FAFC', '#CBD5E1');
  doc.font('Bold').fontSize(8.5).fillColor(primary).text('EMPLOYEE INFORMATION', marginX + boxPadding, y + 7);
  let ry = y + 23;
  for (let i = 0; i < infoRows.length; i += 1) {
    const [left, right] = infoRows[i]!;
    const rh = rowHeights[i]!;
    doc.font('Bold').fontSize(8).fillColor('#475569').text(`${left[0]}:`, marginX + boxPadding, ry, { width: 84 });
    doc.font('Regular').fontSize(8.2).fillColor('#0F172A').text(left[1], marginX + boxPadding + 86, ry, { width: colW - 88 });
    if (right) {
      const rx = marginX + contentW / 2 + 6;
      doc.font('Bold').fontSize(8).fillColor('#475569').text(`${right[0]}:`, rx, ry, { width: 84 });
      doc.font('Regular').fontSize(8.2).fillColor('#0F172A').text(right[1], rx + 86, ry, { width: colW - 88 });
    }
    ry += rh;
  }
  y += infoHeight + 12;

  // Attendance Summary Strip
  const attCols = [
    ['Calendar Days', String(data.attendance.calendarDays)],
    ['Eligible Days', data.attendance.eligibleDays],
    ['Scheduled', data.attendance.scheduledDays],
    ['Present', data.attendance.presentUnits],
    ['Paid Leave', data.attendance.paidLeaves],
    ['Unpaid Leave', data.attendance.unpaidLeaves],
    ['Holidays', data.attendance.paidHolidays],
    ['Weekly Offs', data.attendance.weeklyOffs],
    ['OT Hours', data.attendance.overtimeHours],
  ];
  const attBoxH = 42;
  const attCellW = contentW / attCols.length;
  doc.roundedRect(marginX, y, contentW, attBoxH, 4).fillAndStroke('#F1F5F9', '#CBD5E1');
  for (let i = 0; i < attCols.length; i += 1) {
    const cx = marginX + i * attCellW;
    if (i > 0) {
      doc.moveTo(cx, y + 6).lineTo(cx, y + attBoxH - 6).strokeColor('#CBD5E1').lineWidth(0.5).stroke();
    }
    doc.font('Regular').fontSize(6.5).fillColor('#64748B').text(attCols[i]![0] ?? '', cx + 2, y + 9, {
      width: attCellW - 4,
      align: 'center',
    });
    doc.font('Bold').fontSize(8.5).fillColor('#0F172A').text(attCols[i]![1] ?? '', cx + 2, y + 22, {
      width: attCellW - 4,
      align: 'center',
    });
  }
  y += attBoxH + 14;

  // Helper to render Earnings & Deductions side-by-side table with multi-page break support
  const halfW = contentW / 2 - 4;
  const leftX = marginX;
  const rightX = marginX + halfW + 8;

  const drawTableHeader = (topY: number): number => {
    doc.rect(leftX, topY, halfW, 20).fill(primary);
    doc.font('Bold').fontSize(8.5).fillColor('#FFFFFF');
    doc.text('EARNINGS', leftX + 8, topY + 6, { width: halfW - 92 });
    doc.text(`AMOUNT (${data.currency})`, leftX + halfW - 92, topY + 6, { width: 84, align: 'right' });

    doc.rect(rightX, topY, halfW, 20).fill(primary);
    doc.text('DEDUCTIONS', rightX + 8, topY + 6, { width: halfW - 92 });
    doc.text(`AMOUNT (${data.currency})`, rightX + halfW - 92, topY + 6, { width: 84, align: 'right' });
    return topY + 20;
  };

  y = drawTableHeader(y);
  const maxRows = Math.max(data.earnings.length, data.deductions.length, 1);

  for (let i = 0; i < maxRows; i += 1) {
    const eItem = data.earnings[i];
    const dItem = data.deductions[i];
    doc.font('Regular').fontSize(8);
    const labelW = halfW - 96;
    const hE = eItem ? doc.heightOfString(eItem.label, { width: labelW }) : 12;
    const hD = dItem ? doc.heightOfString(dItem.label, { width: labelW }) : 12;
    const rowH = Math.max(18, hE + 8, hD + 8);

    if (y + rowH > bottomLimit) {
      doc.addPage();
      drawWatermark();
      y = drawTopHeader(true);
      y = drawTableHeader(y);
    }

    const bg = i % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
    doc.rect(leftX, y, halfW, rowH).fillAndStroke(bg, '#E2E8F0');
    doc.rect(rightX, y, halfW, rowH).fillAndStroke(bg, '#E2E8F0');

    if (eItem) {
      doc.font('Regular').fontSize(8).fillColor('#0F172A').text(eItem.label, leftX + 8, y + 5, { width: labelW });
      doc.font('Regular').fontSize(8).fillColor('#0F172A').text(
        formatIndianCurrency(eItem.amount, data.currency, false),
        leftX + halfW - 90,
        y + 5,
        { width: 82, align: 'right' },
      );
    }
    if (dItem) {
      doc.font('Regular').fontSize(8).fillColor('#0F172A').text(dItem.label, rightX + 8, y + 5, { width: labelW });
      doc.font('Regular').fontSize(8).fillColor('#0F172A').text(
        formatIndianCurrency(dItem.amount, data.currency, false),
        rightX + halfW - 90,
        y + 5,
        { width: 82, align: 'right' },
      );
    }
    y += rowH;
  }

  // Totals row
  if (y + 165 > bottomLimit) {
    doc.addPage();
    drawWatermark();
    y = drawTopHeader(true);
  }

  doc.rect(leftX, y, halfW, 22).fillAndStroke('#EFF6FF', '#93C5FD');
  doc.font('Bold').fontSize(8.5).fillColor('#0F172A').text('Total Earnings', leftX + 8, y + 6, { width: halfW - 96 });
  doc.text(formatIndianCurrency(data.totalEarnings, data.currency, true), leftX + halfW - 102, y + 6, {
    width: 94,
    align: 'right',
  });

  doc.rect(rightX, y, halfW, 22).fillAndStroke('#FEF2F2', '#FCA5A5');
  doc.text('Total Deductions', rightX + 8, y + 6, { width: halfW - 96 });
  doc.text(formatIndianCurrency(data.totalDeductions, data.currency, true), rightX + halfW - 102, y + 6, {
    width: 94,
    align: 'right',
  });
  y += 32;

  // Net Payable Banner
  const netWords = amountToIndianWords(data.netPay, data.currency);
  const wordsH = doc.heightOfString(netWords, { width: contentW - 24 });
  const bannerH = 44 + wordsH;
  doc.roundedRect(marginX, y, contentW, bannerH, 5).fillAndStroke('#ECFDF5', '#10B981');
  doc.font('Bold').fontSize(9.5).fillColor('#065F46').text('NET PAYABLE SALARY', marginX + 12, y + 10);
  doc.font('Bold').fontSize(15).fillColor('#064E3B').text(
    formatIndianCurrency(data.netPay, data.currency, true),
    pageW - marginX - 200,
    y + 8,
    { width: 188, align: 'right' },
  );
  doc.font('Regular').fontSize(8.2).fillColor('#065F46').text(`In Words: ${netWords}`, marginX + 12, y + 30, {
    width: contentW - 24,
  });
  y += bannerH + 10;

  // Payment Status & Metadata Line
  const metaItems = [`Gross Earnings: ${formatIndianCurrency(data.grossEarnings, data.currency, true)}`];
  if (Number(data.additionalEarnings) > 0) {
    metaItems.push(`Additional/OT: ${formatIndianCurrency(data.additionalEarnings, data.currency, true)}`);
  }
  if (data.paymentStatus) {
    metaItems.push(`Payment Status: ${data.paymentStatus.replace(/_/g, ' ')}`);
  }
  doc.font('Regular').fontSize(7.8).fillColor('#475569').text(metaItems.join('   |   '), marginX, y);
  y += 22;

  // Footer & Visual Signatory (NOT claimed as cryptographic digital signature)
  const footerY = Math.max(y, pageH - 125);
  doc.moveTo(marginX, footerY).lineTo(pageW - marginX, footerY).strokeColor('#CBD5E1').lineWidth(0.7).stroke();

  if (sigPng) {
    doc.image(sigPng, pageW - marginX - 130, footerY + 8, { fit: [120, 36] });
  }
  doc.font('Bold').fontSize(8).fillColor('#0F172A').text(
    data.signatoryName || 'Authorized Signatory',
    pageW - marginX - 180,
    footerY + 46,
    { width: 180, align: 'right' },
  );
  doc.font('Regular').fontSize(6.8).fillColor('#64748B').text(
    'Visual signatory image (system-generated payslip)',
    pageW - marginX - 180,
    footerY + 57,
    { width: 180, align: 'right' },
  );

  doc.font('Regular').fontSize(7.5).fillColor('#475569').text(
    `Generated on: ${data.generatedDateIso}`,
    marginX,
    footerY + 12,
    { width: 320 },
  );
  if (data.organizationNote) {
    doc.text(data.organizationNote, marginX, footerY + 24, { width: 340 });
  } else {
    doc.text(
      'This is a computer-generated salary slip issued by the HR & Payroll Department.',
      marginX,
      footerY + 24,
      { width: 340 },
    );
  }
  if (data.payrollQueryContact) {
    doc.text(`Payroll Queries: ${data.payrollQueryContact}`, marginX, footerY + 42, { width: 340 });
  }

  // Stamp page numbers across all pages
  const pageCount = doc.bufferedPageRange().count;
  for (let p = 0; p < pageCount; p += 1) {
    doc.switchToPage(p);
    doc.font('Regular').fontSize(7).fillColor('#94A3B8').text(
      `Page ${p + 1} of ${pageCount}`,
      marginX,
      pageH - 28,
      { width: contentW, align: 'center' },
    );
  }

  doc.end();
  return donePromise;
}

/**
 * Generates an authorized A4 portrait PDF Payroll Summary Report.
 */
export async function generatePayrollSummaryPdf(data: {
  organizationName: string;
  payrollCode: string;
  periodLabel: string;
  currency: string;
  status: string;
  employeeCount: number;
  totalGross: string;
  totalEarnings: string;
  totalDeductions: string;
  totalNetPay: string;
  totalEmployerCost: string;
  totalPaid: string;
  totalHeld: string;
  totalOutstanding: string;
  employees: Array<{
    employeeCode: string;
    employeeName: string;
    grossEarnings: string;
    totalDeductions: string;
    netPay: string;
    paymentStatus: string;
  }>;
  generatedDateIso: string;
}): Promise<Buffer> {
  const fonts = resolveUnicodeFonts();
  const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true });
  doc.registerFont('Regular', fonts.regular);
  doc.registerFont('Bold', fonts.bold);

  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const primary = '#0F4C81';
  const pageW = doc.page.width;
  const contentW = pageW - 80;

  doc.rect(0, 0, pageW, 8).fill(primary);
  doc.font('Bold').fontSize(14).fillColor(primary).text(data.organizationName, 40, 26);
  doc.font('Bold').fontSize(11).fillColor('#0F172A').text(`Payroll Summary — ${data.periodLabel}`, 40, 46);
  doc.font('Regular').fontSize(8.5).fillColor('#475569').text(
    `Run Code: ${data.payrollCode}  |  Status: ${data.status}  |  Employees: ${data.employeeCount}  |  Generated: ${data.generatedDateIso}`,
    40,
    63,
  );

  let y = 88;
  const cards = [
    ['Total Gross', formatIndianCurrency(data.totalGross, data.currency)],
    ['Total Earnings', formatIndianCurrency(data.totalEarnings, data.currency)],
    ['Total Deductions', formatIndianCurrency(data.totalDeductions, data.currency)],
    ['Net Payable', formatIndianCurrency(data.totalNetPay, data.currency)],
    ['Employer Cost', formatIndianCurrency(data.totalEmployerCost, data.currency)],
    ['Paid Amount', formatIndianCurrency(data.totalPaid, data.currency)],
    ['Held Amount', formatIndianCurrency(data.totalHeld, data.currency)],
    ['Outstanding', formatIndianCurrency(data.totalOutstanding, data.currency)],
  ];
  const cardW = contentW / 4 - 6;
  for (let i = 0; i < cards.length; i += 1) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const cx = 40 + col * (cardW + 8);
    const cy = y + row * 44;
    doc.roundedRect(cx, cy, cardW, 38, 4).fillAndStroke('#F8FAFC', '#CBD5E1');
    doc.font('Regular').fontSize(7).fillColor('#64748B').text(cards[i]![0] ?? '', cx + 8, cy + 7);
    doc.font('Bold').fontSize(9.5).fillColor('#0F172A').text(cards[i]![1] ?? '', cx + 8, cy + 19);
  }
  y += 100;

  // Table header
  doc.rect(40, y, contentW, 20).fill(primary);
  doc.font('Bold').fontSize(7.5).fillColor('#FFFFFF');
  doc.text('Emp Code', 46, y + 6, { width: 65 });
  doc.text('Employee Name', 112, y + 6, { width: 150 });
  doc.text('Gross', 265, y + 6, { width: 68, align: 'right' });
  doc.text('Deductions', 336, y + 6, { width: 68, align: 'right' });
  doc.text('Net Pay', 407, y + 6, { width: 72, align: 'right' });
  doc.text('Status', 484, y + 6, { width: 66, align: 'center' });
  y += 20;

  for (let i = 0; i < data.employees.length; i += 1) {
    if (y + 18 > doc.page.height - 50) {
      doc.addPage();
      y = 40;
    }
    const e = data.employees[i]!;
    doc.rect(40, y, contentW, 18).fillAndStroke(i % 2 === 0 ? '#FFFFFF' : '#F8FAFC', '#E2E8F0');
    doc.font('Regular').fontSize(7.5).fillColor('#0F172A');
    doc.text(e.employeeCode, 46, y + 5, { width: 65 });
    doc.text(e.employeeName, 112, y + 5, { width: 150, ellipsis: true });
    doc.text(formatIndianCurrency(e.grossEarnings, data.currency, false), 265, y + 5, { width: 68, align: 'right' });
    doc.text(formatIndianCurrency(e.totalDeductions, data.currency, false), 336, y + 5, { width: 68, align: 'right' });
    doc.text(formatIndianCurrency(e.netPay, data.currency, false), 407, y + 5, { width: 72, align: 'right' });
    doc.text(e.paymentStatus, 484, y + 5, { width: 66, align: 'center' });
    y += 18;
  }

  doc.end();
  return done;
}
