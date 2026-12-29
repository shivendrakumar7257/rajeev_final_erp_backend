import PDFDocument from 'pdfkit';
import { resolveUnicodeFonts } from '../id-cards/id-card.pdf.js';
import { formatIndianCurrency } from '../payroll/payroll-decimal.js';

export interface AnnualTaxSummaryPdfData {
  organizationName: string;
  taxYear: string;
  taxRegime: string;
  employeeName: string;
  employeeCode: string;
  maskedPan: string;
  projectedAnnualIncome: string;
  previousEmployerIncome: string;
  standardDeduction: string;
  approvedDeclarations: string;
  taxableIncome: string;
  taxBeforeRebate: string;
  rebate: string;
  surcharge: string;
  cess: string;
  totalEstimatedTax: string;
  alreadyDeductedTax: string;
  remainingLiability: string;
  generatedDateIso: string;
  isSample?: boolean;
  slabBreakdown: Array<{ from: string; to: string; rate: string; taxableSlice: string; tax: string }>;
}

/**
 * Generates an internal Employee Annual Tax Summary PDF.
 * Explicitly states it is NOT an official Form 16.
 * Never includes unmasked PAN or Aadhaar.
 */
export async function generateAnnualTaxSummaryPdf(data: AnnualTaxSummaryPdfData): Promise<Buffer> {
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
    doc.fillColor('#e2e8f0').opacity(0.45).font('Bold').fontSize(44);
    doc.rotate(-35, { origin: [300, 420] });
    doc.text('SAMPLE TAX SUMMARY', 80, 400, { align: 'center', width: 440 });
    doc.restore();
  }

  doc.font('Bold').fontSize(16).fillColor('#0f4c81').text(data.organizationName);
  doc.font('Bold').fontSize(12).fillColor('#1e293b').text(
    data.isSample
      ? `SAMPLE — Internal Annual Tax Summary (${data.taxYear})`
      : `Internal Annual Tax Summary (${data.taxYear})`,
  );
  doc.font('Regular').fontSize(8).fillColor('#b45309').text(
    'NOTICE: Internal working summary only. Not an official statutory Form 16 certificate.',
  );
  doc.moveDown(0.7);

  doc.font('Regular').fontSize(9).fillColor('#1e293b');
  doc.text(`Employee: ${data.employeeName} (${data.employeeCode})   |   PAN (Masked): ${data.maskedPan}   |   Regime: ${data.taxRegime}`);
  doc.text(`Generated: ${data.generatedDateIso}`);
  doc.moveDown(0.6);

  const rows: Array<[string, string]> = [
    ['Projected Annual Income', formatIndianCurrency(data.projectedAnnualIncome, 'INR')],
    ['Previous Employer Income', formatIndianCurrency(data.previousEmployerIncome, 'INR')],
    ['Standard Deduction', formatIndianCurrency(data.standardDeduction, 'INR')],
    ['Approved Tax Declarations', formatIndianCurrency(data.approvedDeclarations, 'INR')],
    ['Taxable Income', formatIndianCurrency(data.taxableIncome, 'INR')],
    ['Tax Before Rebate', formatIndianCurrency(data.taxBeforeRebate, 'INR')],
    ['Rebate', formatIndianCurrency(data.rebate, 'INR')],
    ['Surcharge', formatIndianCurrency(data.surcharge, 'INR')],
    ['Health & Education Cess', formatIndianCurrency(data.cess, 'INR')],
    ['Total Estimated Tax', formatIndianCurrency(data.totalEstimatedTax, 'INR')],
    ['TDS Already Deducted', formatIndianCurrency(data.alreadyDeductedTax, 'INR')],
    ['Remaining Tax Liability', formatIndianCurrency(data.remainingLiability, 'INR')],
  ];

  for (const [label, val] of rows) {
    const y = doc.y;
    doc.font(label === 'Total Estimated Tax' || label === 'Remaining Tax Liability' ? 'Bold' : 'Regular')
      .text(label, 45, y, { width: 320 });
    doc.text(val, 370, y, { width: 170, align: 'right' });
    doc.moveDown(0.25);
  }

  if (data.slabBreakdown.length > 0) {
    doc.moveDown(0.8);
    doc.font('Bold').fontSize(10).fillColor('#0f4c81').text('Slab-wise Breakdown', 45);
    doc.moveDown(0.3);
    doc.font('Regular').fontSize(8).fillColor('#1e293b');
    for (const s of data.slabBreakdown) {
      doc.text(
        `Range ${s.from} to ${s.to} @ ${s.rate}%  |  Slice: ${formatIndianCurrency(s.taxableSlice, 'INR')}  |  Tax: ${formatIndianCurrency(s.tax, 'INR')}`,
        45,
      );
    }
  }

  doc.end();
  return done;
}
