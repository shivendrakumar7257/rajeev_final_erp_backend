import PDFDocument from 'pdfkit';
import { resolveUnicodeFonts } from '../id-cards/id-card.pdf.js';
import { formatIndianCurrency } from '../payroll/payroll-decimal.js';

export interface LoanStatementPdfData {
  organizationName: string;
  loanNumber: string;
  loanTypeName: string;
  category: string;
  status: string;
  employeeName: string;
  employeeCode: string;
  branchName: string;
  approvedPrincipal: string;
  disbursedAmount: string;
  interestMethod: string;
  annualInterestRate: string;
  repaymentMonths: number;
  monthlyEmi: string;
  totalInterest: string;
  totalRepayable: string;
  outstandingAmount: string;
  currency: string;
  generatedDateIso: string;
  isSample?: boolean;
  schedule: Array<{
    installmentNumber: number;
    dueDate: string;
    principalComponent: string;
    interestComponent: string;
    installmentAmount: string;
    amountPaid: string;
    remainingBalance: string;
    status: string;
  }>;
  ledger?: Array<{
    date: string;
    entryType: string;
    debit: string;
    credit: string;
    balanceAfter: string;
    notes: string;
  }>;
}

export async function generateLoanStatementPdf(data: LoanStatementPdfData): Promise<Buffer> {
  const fonts = resolveUnicodeFonts();
  const doc = new PDFDocument({
    size: 'A4',
    margin: 40,
    bufferPages: true,
    info: {
      Title: `Loan Statement ${data.loanNumber}`,
      Author: data.organizationName,
    },
  });
  doc.registerFont('Regular', fonts.regular);
  doc.registerFont('Bold', fonts.bold);

  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const drawWatermark = () => {
    if (!data.isSample) return;
    doc.save();
    doc.fillColor('#e2e8f0').opacity(0.45).font('Bold').fontSize(48);
    doc.rotate(-35, { origin: [300, 420] });
    doc.text('SAMPLE STATEMENT', 90, 400, { align: 'center', width: 420 });
    doc.restore();
  };

  drawWatermark();
  doc.font('Bold').fontSize(16).fillColor('#0f4c81').text(data.organizationName);
  doc.font('Bold').fontSize(12).fillColor('#1e293b').text(
    data.isSample ? `SAMPLE — Employee Loan Statement (${data.loanNumber})` : `Employee Loan Statement (${data.loanNumber})`,
  );
  doc.font('Regular').fontSize(9).fillColor('#64748b').text(`Generated: ${data.generatedDateIso} | Status: ${data.status}`);
  doc.moveDown(0.8);

  // Summary box
  doc.font('Bold').fontSize(10).fillColor('#0f4c81').text('Loan Summary');
  doc.font('Regular').fontSize(9).fillColor('#1e293b');
  const lines = [
    `Employee: ${data.employeeName} (${data.employeeCode})   |   Branch: ${data.branchName}`,
    `Loan Type: ${data.loanTypeName} (${data.category})   |   Interest: ${data.interestMethod} @ ${data.annualInterestRate}% p.a.`,
    `Approved Principal: ${formatIndianCurrency(data.approvedPrincipal, data.currency)}   |   Disbursed: ${formatIndianCurrency(data.disbursedAmount, data.currency)}`,
    `Tenure: ${data.repaymentMonths} months   |   EMI: ${formatIndianCurrency(data.monthlyEmi, data.currency)}   |   Total Interest: ${formatIndianCurrency(data.totalInterest, data.currency)}`,
    `Total Repayable: ${formatIndianCurrency(data.totalRepayable, data.currency)}   |   Outstanding: ${formatIndianCurrency(data.outstandingAmount, data.currency)}`,
  ];
  for (const l of lines) doc.text(l);
  doc.moveDown(0.8);

  // Schedule table
  doc.font('Bold').fontSize(10).fillColor('#0f4c81').text('Repayment Schedule');
  doc.moveDown(0.3);
  const colX: readonly [number, number, number, number, number, number, number, number] = [40, 68, 130, 200, 265, 330, 395, 470];
  const headers = ['#', 'Due Date', 'Principal', 'Interest', 'EMI', 'Paid', 'Balance', 'Status'];
  let y = doc.y;
  doc.font('Bold').fontSize(8).fillColor('#334155');
  headers.forEach((h, i) => doc.text(h, colX[i] ?? 40, y, { width: 65 }));
  y += 14;
  doc.moveTo(40, y - 2).lineTo(555, y - 2).strokeColor('#cbd5e1').stroke();

  doc.font('Regular').fontSize(8).fillColor('#1e293b');
  for (const row of data.schedule) {
    if (y > 760) {
      doc.addPage();
      drawWatermark();
      y = 45;
      doc.font('Bold').fontSize(8).fillColor('#334155');
      headers.forEach((h, i) => doc.text(h, colX[i] ?? 40, y, { width: 65 }));
      y += 14;
      doc.font('Regular').fontSize(8).fillColor('#1e293b');
    }
    doc.text(String(row.installmentNumber), colX[0], y, { width: 25 });
    doc.text(row.dueDate, colX[1], y, { width: 60 });
    doc.text(formatIndianCurrency(row.principalComponent, data.currency), colX[2], y, { width: 68 });
    doc.text(formatIndianCurrency(row.interestComponent, data.currency), colX[3], y, { width: 62 });
    doc.text(formatIndianCurrency(row.installmentAmount, data.currency), colX[4], y, { width: 62 });
    doc.text(formatIndianCurrency(row.amountPaid, data.currency), colX[5], y, { width: 62 });
    doc.text(formatIndianCurrency(row.remainingBalance, data.currency), colX[6], y, { width: 72 });
    doc.text(row.status, colX[7], y, { width: 85 });
    y += 13;
  }

  if (data.ledger && data.ledger.length > 0) {
    y += 12;
    if (y > 730) {
      doc.addPage();
      drawWatermark();
      y = 45;
    }
    doc.font('Bold').fontSize(10).fillColor('#0f4c81').text('Financial Ledger', 40, y);
    y += 16;
    doc.font('Regular').fontSize(8).fillColor('#1e293b');
    for (const entry of data.ledger) {
      if (y > 760) {
        doc.addPage();
        drawWatermark();
        y = 45;
      }
      doc.text(
        `${entry.date} | ${entry.entryType} | Dr: ${formatIndianCurrency(entry.debit, data.currency)} | Cr: ${formatIndianCurrency(entry.credit, data.currency)} | Bal: ${formatIndianCurrency(entry.balanceAfter, data.currency)} | ${entry.notes}`,
        40,
        y,
        { width: 515 },
      );
      y = doc.y + 4;
    }
  }

  doc.end();
  return done;
}
