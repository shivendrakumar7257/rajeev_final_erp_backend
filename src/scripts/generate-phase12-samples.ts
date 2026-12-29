import fsp from 'node:fs/promises';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { PDFDocument } from 'pdf-lib';
import { calculateLoanEmiSchedule } from '../modules/hrms/loans/emi-calculator.engine.js';
import { generateLoanStatementPdf } from '../modules/hrms/loans/loan.pdf.js';
import { generateExpenseClaimPdf } from '../modules/hrms/expenses/expense.pdf.js';
import { generateAnnualTaxSummaryPdf } from '../modules/hrms/statutory/statutory.pdf.js';
import { generatePayslipPdf } from '../modules/hrms/payroll/payslip.pdf.js';
import { buildXlsxBuffer } from '../modules/hrms/phase10/phase10.helpers.js';
import { formatMoney } from '../modules/hrms/payroll/payroll-decimal.js';

const OUT_DIR = path.resolve('docs/samples/phase12');

async function verifyPdf(filePath: string) {
  const buf = await fsp.readFile(filePath);
  const doc = await PDFDocument.load(buf);
  const pages = doc.getPages();
  const first = pages[0]!.getSize();
  return {
    file: path.basename(filePath),
    bytes: buf.byteLength,
    pages: pages.length,
    widthPt: Math.round(first.width),
    heightPt: Math.round(first.height),
    startsWithPdf: buf.subarray(0, 5).toString('ascii') === '%PDF-',
  };
}

async function verifyXlsx(filePath: string) {
  const buf = await fsp.readFile(filePath);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.worksheets[0]!;
  let formulaCells = 0;
  ws.eachRow((row) => {
    row.eachCell((cell) => {
      if (cell.value && typeof cell.value === 'object' && 'formula' in cell.value) {
        formulaCells += 1;
      }
    });
  });
  return {
    file: path.basename(filePath),
    sheet: ws.name,
    rows: ws.rowCount,
    columns: ws.columnCount,
    formulaCells,
  };
}

async function main() {
  await fsp.mkdir(OUT_DIR, { recursive: true });

  const flatEmi = calculateLoanEmiSchedule({
    principal: '60000.00',
    interestMethod: 'FLAT_INTEREST',
    annualInterestRate: '10',
    repaymentMonths: 12,
    repaymentStartDateIso: '2027-01-01',
  });

  // 1. sample-employee-loan-statement.pdf
  const loanStmt = await generateLoanStatementPdf({
    organizationName: 'Sample Healthcare ERP Organization',
    loanNumber: 'LN-000001',
    loanTypeName: 'Employee Personal Loan (SAMPLE)',
    category: 'EMPLOYEE_LOAN',
    status: 'ACTIVE',
    employeeName: 'Dr. Synthetic Sample Long-Name Employee Verification Test',
    employeeCode: 'EMP-SAMPLE-001',
    branchName: 'Sample Main Branch',
    approvedPrincipal: '60000.00',
    disbursedAmount: '60000.00',
    interestMethod: 'FLAT_INTEREST',
    annualInterestRate: '10.00',
    repaymentMonths: 12,
    monthlyEmi: formatMoney(flatEmi.monthlyEmi),
    totalInterest: formatMoney(flatEmi.totalInterest),
    totalRepayable: formatMoney(flatEmi.totalRepayable),
    outstandingAmount: '54500.00',
    currency: 'INR',
    generatedDateIso: '2027-01-15',
    isSample: true,
    schedule: flatEmi.schedule.map((s) => ({
      installmentNumber: s.installmentNumber,
      dueDate: s.dueDate,
      principalComponent: formatMoney(s.principalComponent),
      interestComponent: formatMoney(s.interestComponent),
      installmentAmount: formatMoney(s.installmentAmount),
      amountPaid: s.installmentNumber === 1 ? '5500.00' : '0.00',
      remainingBalance: formatMoney(s.remainingBalance),
      status: s.installmentNumber === 1 ? 'RECOVERED' : 'DUE',
    })),
    ledger: [
      { date: '2027-01-01', entryType: 'DISBURSEMENT', debit: '66000.00', credit: '0.00', balanceAfter: '66000.00', notes: 'SAMPLE disbursement recorded' },
      { date: '2027-01-31', entryType: 'REPAYMENT_PAYROLL', debit: '0.00', credit: '5500.00', balanceAfter: '60500.00', notes: 'SAMPLE EMI #1' },
    ],
  });
  await fsp.writeFile(path.join(OUT_DIR, 'sample-employee-loan-statement.pdf'), loanStmt);

  // 2. sample-emi-schedule.pdf
  const emiSchedPdf = await generateLoanStatementPdf({
    organizationName: 'Sample Healthcare ERP Organization',
    loanNumber: 'LN-000002',
    loanTypeName: 'Zero-Interest Advance (SAMPLE)',
    category: 'EMPLOYEE_LOAN',
    status: 'ACTIVE',
    employeeName: 'Sample Staff Member',
    employeeCode: 'EMP-SAMPLE-002',
    branchName: 'Sample Main Branch',
    approvedPrincipal: '50000.00',
    disbursedAmount: '50000.00',
    interestMethod: 'ZERO_INTEREST',
    annualInterestRate: '0.00',
    repaymentMonths: 10,
    monthlyEmi: '5000.00',
    totalInterest: '0.00',
    totalRepayable: '50000.00',
    outstandingAmount: '50000.00',
    currency: 'INR',
    generatedDateIso: '2027-01-15',
    isSample: true,
    schedule: calculateLoanEmiSchedule({
      principal: '50000.00',
      interestMethod: 'ZERO_INTEREST',
      annualInterestRate: '0',
      repaymentMonths: 10,
      repaymentStartDateIso: '2027-02-01',
    }).schedule.map((s) => ({
      installmentNumber: s.installmentNumber,
      dueDate: s.dueDate,
      principalComponent: formatMoney(s.principalComponent),
      interestComponent: formatMoney(s.interestComponent),
      installmentAmount: formatMoney(s.installmentAmount),
      amountPaid: '0.00',
      remainingBalance: formatMoney(s.remainingBalance),
      status: 'DUE',
    })),
  });
  await fsp.writeFile(path.join(OUT_DIR, 'sample-emi-schedule.pdf'), emiSchedPdf);

  // 3. sample-expense-claim.pdf
  const expPdf = await generateExpenseClaimPdf({
    organizationName: 'Sample Healthcare ERP Organization',
    claimNumber: 'EXP-000001',
    title: 'SAMPLE Official Travel Claim',
    status: 'PARTIALLY_APPROVED',
    employeeName: 'Sample Staff Member',
    employeeCode: 'EMP-SAMPLE-001',
    branchName: 'Sample Main Branch',
    reimbursementMethod: 'SEPARATE_PAYMENT',
    requestedAmount: '5000.00',
    approvedAmount: '4200.00',
    rejectedAmount: '800.00',
    reimbursedAmount: '2000.00',
    outstandingAmount: '2200.00',
    currency: 'INR',
    generatedDateIso: '2027-01-15',
    isSample: true,
    items: [
      { date: '2027-01-05', category: 'Travel', vendor: 'Sample Railways', invoice: 'INV-S01', requested: '3000.00', approved: '3000.00', status: 'APPROVED' },
      { date: '2027-01-06', category: 'Meals', vendor: 'Sample Hotel', invoice: 'INV-S02', requested: '2000.00', approved: '1200.00', status: 'PARTIALLY_APPROVED' },
    ],
  });
  await fsp.writeFile(path.join(OUT_DIR, 'sample-expense-claim.pdf'), expPdf);

  // 4. sample-employee-tax-summary.pdf
  const taxPdf = await generateAnnualTaxSummaryPdf({
    organizationName: 'Sample Healthcare ERP Organization',
    taxYear: '2026-27',
    taxRegime: 'NEW_REGIME',
    employeeName: 'Sample Staff Member',
    employeeCode: 'EMP-SAMPLE-001',
    maskedPan: 'XXXXXX123A',
    projectedAnnualIncome: '250000.00',
    previousEmployerIncome: '0.00',
    standardDeduction: '0.00',
    approvedDeclarations: '0.00',
    taxableIncome: '250000.00',
    taxBeforeRebate: '20000.00',
    rebate: '0.00',
    surcharge: '0.00',
    cess: '0.00',
    totalEstimatedTax: '20000.00',
    alreadyDeductedTax: '0.00',
    remainingLiability: '20000.00',
    generatedDateIso: '2027-01-15',
    isSample: true,
    slabBreakdown: [
      { from: '0.00', to: '100000.00', rate: '0.00', taxableSlice: '100000.00', tax: '0.00' },
      { from: '100000.00', to: '200000.00', rate: '10.00', taxableSlice: '100000.00', tax: '10000.00' },
      { from: '200000.00', to: 'ABOVE', rate: '20.00', taxableSlice: '50000.00', tax: '10000.00' },
    ],
  });
  await fsp.writeFile(path.join(OUT_DIR, 'sample-employee-tax-summary.pdf'), taxPdf);

  // 5. sample-integrated-payslip.pdf (CASE K fixture!)
  const payslipPdf = await generatePayslipPdf({
    organizationName: 'Sample Healthcare ERP Organization',
    organizationAddress: '123 Sample Avenue, City 000001',
    officialContactNumber: '+91-00000-00000',
    payslipNumber: 'PSL-SAMPLE-001',
    monthLabel: 'January 2027',
    isSample: true,
    employeeName: 'Sample Integrated Employee',
    employeeCode: 'EMP-SAMPLE-001',
    payrollBranch: 'Sample Main Branch',
    joiningDate: '2025-01-01',
    paymentMode: 'BANK_TRANSFER',
    maskedBankAccount: 'XXXXXXXX1234',
    bankName: 'Sample Bank',
    ifscCode: 'SAMP0000001',
    attendance: { calendarDays: 31, eligibleDays: '31.00', scheduledDays: '26.00', presentUnits: '26.00', paidLeaves: '0.00', unpaidLeaves: '0.00', paidHolidays: '0.00', weeklyOffs: '5.00', overtimeHours: '4.00' },
    earnings: [
      { label: 'Gross Recurring Salary', code: 'GROSS', amount: '40000.00' },
      { label: 'Approved Overtime', code: 'OT_PAY', amount: '2000.00' },
      { label: 'Approved Bonus', code: 'BONUS', amount: '3000.00' },
    ],
    deductions: [
      { label: 'Employee PF (Synthetic)', code: 'EPF_EMP', amount: '1800.00' },
      { label: 'TDS (Synthetic)', code: 'TDS', amount: '1000.00' },
      { label: 'Loan EMI Recovery', code: 'LOAN_EMI', amount: '5000.00' },
    ],
    grossEarnings: '40000.00',
    additionalEarnings: '5000.00',
    totalEarnings: '45000.00',
    totalDeductions: '7800.00',
    netPay: '37200.00',
    currency: 'INR',
    generatedDateIso: '2027-01-31',
    organizationNote: 'SAMPLE ONLY. Separate authorized non-salary reimbursement: ₹2,500.00 (combined payment: ₹39,700.00).',
  });
  await fsp.writeFile(path.join(OUT_DIR, 'sample-integrated-payslip.pdf'), payslipPdf);

  // 6-12. Excel Sample Artifacts
  const xlsxSpecs: Array<{ file: string; sheet: string; cols: Array<{ key: string; header: string; width: number }>; rows: Array<Record<string, unknown>> }> = [
    {
      file: 'sample-reimbursement-report.xlsx',
      sheet: 'Reimbursements SAMPLE',
      cols: [
        { key: 'claimNumber', header: 'Claim Number', width: 16 },
        { key: 'employeeCode', header: 'Employee Code', width: 18 },
        { key: 'requested', header: 'Requested (INR)', width: 16 },
        { key: 'approved', header: 'Approved (INR)', width: 16 },
        { key: 'reimbursed', header: 'Reimbursed (INR)', width: 16 },
        { key: 'outstanding', header: 'Outstanding (INR)', width: 16 },
        { key: 'status', header: 'Status', width: 20 },
      ],
      rows: [
        { claimNumber: 'EXP-000001', employeeCode: 'EMP-SAMPLE-001', requested: '5000.00', approved: '4200.00', reimbursed: '2000.00', outstanding: '2200.00', status: 'PARTIALLY_REIMBURSED' },
      ],
    },
    {
      file: 'sample-bonus-register.xlsx',
      sheet: 'Bonus Register SAMPLE',
      cols: [
        { key: 'awardCode', header: 'Award Code', width: 16 },
        { key: 'employeeCode', header: 'Employee Code', width: 18 },
        { key: 'category', header: 'Category', width: 22 },
        { key: 'amount', header: 'Approved Amount (INR)', width: 20 },
        { key: 'period', header: 'Earning Period', width: 16 },
        { key: 'status', header: 'Status', width: 16 },
      ],
      rows: [
        { awardCode: 'BON-000001', employeeCode: 'EMP-SAMPLE-001', category: 'DISCRETIONARY_BONUS', amount: '5000.00', period: '2027-01', status: 'APPROVED' },
      ],
    },
    {
      file: 'sample-incentive-report.xlsx',
      sheet: 'Incentives SAMPLE',
      cols: [
        { key: 'awardCode', header: 'Award Code', width: 16 },
        { key: 'employeeCode', header: 'Employee Code', width: 18 },
        { key: 'points', header: 'Verified Points', width: 14 },
        { key: 'amount', header: 'Incentive (INR)', width: 16 },
        { key: 'status', header: 'Status', width: 16 },
      ],
      rows: [
        { awardCode: 'INC-000001', employeeCode: 'EMP-SAMPLE-001', points: '92', amount: '2000.00', status: 'APPROVED' },
      ],
    },
    {
      file: 'sample-statutory-contributions.xlsx',
      sheet: 'Statutory SAMPLE',
      cols: [
        { key: 'scheme', header: 'Scheme (SYNTHETIC)', width: 20 },
        { key: 'employeeCode', header: 'Employee Code', width: 18 },
        { key: 'wageBase', header: 'Wage Base (INR)', width: 16 },
        { key: 'employeeShare', header: 'Employee Share (INR)', width: 20 },
        { key: 'employerShare', header: 'Employer Share (INR)', width: 20 },
      ],
      rows: [
        { scheme: 'EPF_SYNTHETIC', employeeCode: 'EMP-SAMPLE-001', wageBase: '15000.00', employeeShare: '1800.00', employerShare: '1800.00' },
        { scheme: 'ESI_SYNTHETIC', employeeCode: 'EMP-SAMPLE-001', wageBase: '20000.00', employeeShare: '150.00', employerShare: '650.00' },
      ],
    },
    {
      file: 'sample-professional-tax-report.xlsx',
      sheet: 'Prof Tax SAMPLE',
      cols: [
        { key: 'stateCode', header: 'State Code', width: 12 },
        { key: 'employeeCode', header: 'Employee Code', width: 18 },
        { key: 'period', header: 'Period', width: 12 },
        { key: 'ptAmount', header: 'PT Amount (INR)', width: 16 },
        { key: 'note', header: 'Note', width: 30 },
      ],
      rows: [
        { stateCode: 'JH', employeeCode: 'EMP-SAMPLE-001', period: '2027-01', ptAmount: '0.00', note: 'SAMPLE WORKING REPORT ONLY' },
      ],
    },
    {
      file: 'sample-compliance-calendar.xlsx',
      sheet: 'Compliance SAMPLE',
      cols: [
        { key: 'obligation', header: 'Obligation Type', width: 22 },
        { key: 'period', header: 'Period', width: 12 },
        { key: 'dueDate', header: 'Due Date (SAMPLE)', width: 18 },
        { key: 'liability', header: 'Liability (INR)', width: 16 },
        { key: 'status', header: 'Status', width: 18 },
      ],
      rows: [
        { obligation: 'EPF_CONTRIBUTION', period: '2027-01', dueDate: '2027-02-15', liability: '3600.00', status: 'UPCOMING' },
      ],
    },
    {
      file: 'sample-financial-reconciliation.xlsx',
      sheet: 'Reconciliation SAMPLE',
      cols: [
        { key: 'category', header: 'Category', width: 26 },
        { key: 'expected', header: 'Expected (INR)', width: 16 },
        { key: 'processed', header: 'Processed (INR)', width: 16 },
        { key: 'variance', header: 'Variance (INR)', width: 16 },
      ],
      rows: [
        { category: 'LOAN_EMI', expected: '5000.00', processed: '5000.00', variance: '0.00' },
        { category: 'REIMBURSEMENT', expected: '2500.00', processed: '2500.00', variance: '0.00' },
        { category: 'BONUS', expected: '3000.00', processed: '3000.00', variance: '0.00' },
      ],
    },
  ];

  for (const spec of xlsxSpecs) {
    const buf = await buildXlsxBuffer(spec.sheet, spec.cols, spec.rows);
    await fsp.writeFile(path.join(OUT_DIR, spec.file), buf);
  }

  // Verify every generated artifact!
  const pdfChecks = [];
  for (const f of [
    'sample-employee-loan-statement.pdf',
    'sample-emi-schedule.pdf',
    'sample-expense-claim.pdf',
    'sample-employee-tax-summary.pdf',
    'sample-integrated-payslip.pdf',
  ]) {
    pdfChecks.push(await verifyPdf(path.join(OUT_DIR, f)));
  }

  const xlsxChecks = [];
  for (const spec of xlsxSpecs) {
    xlsxChecks.push(await verifyXlsx(path.join(OUT_DIR, spec.file)));
  }

  process.stdout.write(`${JSON.stringify({ outDir: OUT_DIR, pdfChecks, xlsxChecks }, null, 2)}\n`);
}

void main();
