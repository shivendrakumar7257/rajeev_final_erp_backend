import fsp from 'node:fs/promises';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { generatePayrollSummaryPdf, generatePayslipPdf } from '../modules/hrms/payroll/payslip.pdf.js';

const OUT_DIR = path.resolve(process.cwd(), 'docs/samples/phase11');

async function buildSampleWorkbook(
  filename: string,
  sheetName: string,
  columns: Array<{ header: string; key: string; width: number }>,
  rows: Array<Record<string, string | number>>,
  textKeys: string[] = [],
) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Rajeev Healthcare ERP — Synthetic Sample';
  wb.created = new Date('2027-01-31T00:00:00Z');
  const ws = wb.addWorksheet(sheetName);
  ws.columns = columns;
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F4C81' } };

  for (const r of rows) {
    const added = ws.addRow(r);
    for (const tk of textKeys) {
      const colIdx = columns.findIndex((c) => c.key === tk) + 1;
      if (colIdx > 0) {
        const cell = added.getCell(colIdx);
        cell.numFmt = '@'; // Preserve leading zeros & prevent scientific notation
        cell.value = String(r[tk] ?? '');
      }
    }
  }

  const buf = await wb.xlsx.writeBuffer();
  await fsp.writeFile(path.join(OUT_DIR, filename), Buffer.from(buf));
}

async function main() {
  await fsp.mkdir(OUT_DIR, { recursive: true });

  const baseOrg = {
    organizationName: 'Dr. Rajeev Healthcare Organization (Synthetic Sample)',
    organizationLegalName: 'Dr. Rajeev Healthcare Pvt. Ltd. — Synthetic Demo',
    organizationAddress: '100 Health Plaza, Demo Road, Ranchi, Jharkhand 834001',
    officialContactNumber: '+91-651-0000000',
    officialEmail: 'payroll-demo@example.invalid',
    primaryColor: '#0F4C81',
    isSample: true,
    generatedDateIso: '2027-01-31',
    signatoryName: 'HR & Payroll Controller (Sample)',
    payrollQueryContact: 'payroll-demo@example.invalid',
  };

  // 1. sample-monthly-payslip.pdf
  await fsp.writeFile(
    path.join(OUT_DIR, 'sample-monthly-payslip.pdf'),
    await generatePayslipPdf({
      ...baseOrg,
      payslipNumber: 'PS-2027-01-0001',
      monthLabel: 'January 2027',
      employeeName: 'Ananya Verma (Synthetic)',
      employeeCode: 'EMP-DEMO-0001',
      department: 'General Medicine',
      designation: 'Consultant Physician',
      payrollBranch: 'Main Campus Branch',
      joiningDate: '2025-04-01',
      employmentType: 'FULL_TIME',
      paymentMode: 'BANK_TRANSFER',
      maskedBankAccount: 'XXXXXXXX7890',
      bankName: 'Sample Bank of India',
      ifscCode: 'SBIN0000001',
      attendance: {
        calendarDays: 31,
        eligibleDays: '31.0',
        scheduledDays: '26.0',
        presentUnits: '26.0',
        paidLeaves: '0.0',
        unpaidLeaves: '0.0',
        paidHolidays: '1.0',
        weeklyOffs: '4.0',
        overtimeHours: '0.00',
      },
      earnings: [
        { label: 'Basic Salary', amount: '20000.00' },
        { label: 'House Rent Allowance (HRA)', amount: '10000.00' },
        { label: 'Conveyance Allowance', amount: '4000.00' },
        { label: 'Medical Allowance', amount: '3000.00' },
        { label: 'Special Allowance', amount: '3000.00' },
      ],
      deductions: [{ label: 'Authorized Deduction', amount: '2000.00' }],
      grossEarnings: '40000.00',
      additionalEarnings: '0.00',
      totalEarnings: '40000.00',
      totalDeductions: '2000.00',
      netPay: '38000.00',
      currency: 'INR',
      paymentStatus: 'PAID',
    }),
  );

  // 2. sample-overtime-payslip.pdf
  await fsp.writeFile(
    path.join(OUT_DIR, 'sample-overtime-payslip.pdf'),
    await generatePayslipPdf({
      ...baseOrg,
      payslipNumber: 'PS-2027-01-0002',
      monthLabel: 'January 2027',
      employeeName: 'Rohan Sharma (Synthetic)',
      employeeCode: 'EMP-DEMO-0002',
      department: 'Emergency Care',
      designation: 'Nursing Officer',
      payrollBranch: 'Main Campus Branch',
      joiningDate: '2024-06-15',
      employmentType: 'FULL_TIME',
      paymentMode: 'BANK_TRANSFER',
      maskedBankAccount: 'XXXXXXXX4321',
      bankName: 'Sample Bank of India',
      ifscCode: 'SBIN0000001',
      attendance: {
        calendarDays: 31,
        eligibleDays: '31.0',
        scheduledDays: '26.0',
        presentUnits: '26.0',
        paidLeaves: '0.0',
        unpaidLeaves: '0.0',
        paidHolidays: '1.0',
        weeklyOffs: '4.0',
        overtimeHours: '2.00',
      },
      earnings: [
        { label: 'Basic Salary', amount: '25000.00' },
        { label: 'HRA', amount: '10000.00' },
        { label: 'Special Allowance', amount: '5000.00' },
        { label: 'Approved Overtime Pay (2.00 hrs x 150.00 x 2.0)', amount: '600.00' },
      ],
      deductions: [],
      grossEarnings: '40000.00',
      additionalEarnings: '600.00',
      totalEarnings: '40600.00',
      totalDeductions: '0.00',
      netPay: '40600.00',
      currency: 'INR',
      paymentStatus: 'UNPAID',
    }),
  );

  // 3. sample-unpaid-leave-payslip.pdf
  await fsp.writeFile(
    path.join(OUT_DIR, 'sample-unpaid-leave-payslip.pdf'),
    await generatePayslipPdf({
      ...baseOrg,
      payslipNumber: 'PS-2027-01-0003',
      monthLabel: 'January 2027',
      employeeName: 'Priya Singh (Synthetic)',
      employeeCode: 'EMP-DEMO-0003',
      department: 'Front Desk',
      designation: 'Receptionist',
      payrollBranch: 'East Wing Branch',
      joiningDate: '2025-01-10',
      employmentType: 'FULL_TIME',
      paymentMode: 'BANK_TRANSFER',
      maskedBankAccount: 'XXXXXXXX1111',
      bankName: 'Sample Bank of India',
      ifscCode: 'SBIN0000002',
      attendance: {
        calendarDays: 30,
        eligibleDays: '30.0',
        scheduledDays: '26.0',
        presentUnits: '24.0',
        paidLeaves: '0.0',
        unpaidLeaves: '2.0',
        paidHolidays: '0.0',
        weeklyOffs: '4.0',
        overtimeHours: '0.00',
      },
      earnings: [
        { label: 'Basic Salary', amount: '18000.00' },
        { label: 'HRA', amount: '9000.00' },
        { label: 'Conveyance Allowance', amount: '3000.00' },
      ],
      deductions: [{ label: 'Unpaid Leave / Absence Deduction (2.00 days)', amount: '2000.00' }],
      grossEarnings: '30000.00',
      additionalEarnings: '0.00',
      totalEarnings: '30000.00',
      totalDeductions: '2000.00',
      netPay: '28000.00',
      currency: 'INR',
      paymentStatus: 'UNPAID',
    }),
  );

  // 4. sample-long-name-payslip.pdf (multi-component + long name wrapping check)
  const manyEarnings = Array.from({ length: 18 }, (_, i) => ({
    label: `Dynamic Earning Component ${i + 1} — Healthcare Allowance`,
    amount: i === 0 ? '20000.00' : '1250.50',
  }));
  await fsp.writeFile(
    path.join(OUT_DIR, 'sample-long-name-payslip.pdf'),
    await generatePayslipPdf({
      ...baseOrg,
      organizationLegalName:
        'Dr. Rajeev Comprehensive Multi-Speciality Healthcare & Diagnostic Research Institute Private Limited (Synthetic)',
      payslipNumber: 'PS-2027-01-0004',
      monthLabel: 'January 2027',
      employeeName:
        'Dr. Venkatanarasimharajuvaripeta Subramanian Krishnamoorthy (Synthetic Long Name)',
      employeeCode: 'EMP-DEMO-0004',
      department: 'Cardiothoracic & Vascular Surgery Department',
      designation: 'Senior Chief Interventional Consultant Physician',
      payrollBranch: 'Multi-Speciality Main Campus Branch — Block A',
      joiningDate: '2022-02-01',
      employmentType: 'FULL_TIME',
      paymentMode: 'BANK_TRANSFER',
      maskedBankAccount: 'XXXXXXXX9999',
      bankName: 'Sample National Bank of India',
      ifscCode: 'SBIN0000009',
      attendance: {
        calendarDays: 31,
        eligibleDays: '31.0',
        scheduledDays: '26.0',
        presentUnits: '26.0',
        paidLeaves: '0.0',
        unpaidLeaves: '0.0',
        paidHolidays: '1.0',
        weeklyOffs: '4.0',
        overtimeHours: '0.00',
      },
      earnings: manyEarnings,
      deductions: [
        { label: 'Authorized Recovery Component 1', amount: '1200.25' },
        { label: 'Authorized Recovery Component 2', amount: '800.25' },
      ],
      grossEarnings: '41258.50',
      additionalEarnings: '0.00',
      totalEarnings: '41258.50',
      totalDeductions: '2000.50',
      netPay: '39258.00',
      currency: 'INR',
      paymentStatus: 'PAID',
    }),
  );

  // 5. sample-payroll-summary.pdf
  await fsp.writeFile(
    path.join(OUT_DIR, 'sample-payroll-summary.pdf'),
    await generatePayrollSummaryPdf({
      organizationName: baseOrg.organizationName,
      payrollCode: 'PAY-2027-01-0001',
      periodLabel: 'January 2027',
      currency: 'INR',
      status: 'LOCKED',
      employeeCount: 3,
      totalGross: '110000.00',
      totalEarnings: '110600.00',
      totalDeductions: '4000.00',
      totalNetPay: '106600.00',
      totalEmployerCost: '3000.00',
      totalPaid: '38000.00',
      totalHeld: '0.00',
      totalOutstanding: '68600.00',
      employees: [
        { employeeCode: 'EMP-DEMO-0001', employeeName: 'Ananya Verma (Synthetic)', grossEarnings: '40000.00', totalDeductions: '2000.00', netPay: '38000.00', paymentStatus: 'PAID' },
        { employeeCode: 'EMP-DEMO-0002', employeeName: 'Rohan Sharma (Synthetic)', grossEarnings: '40000.00', totalDeductions: '0.00', netPay: '40600.00', paymentStatus: 'UNPAID' },
        { employeeCode: 'EMP-DEMO-0003', employeeName: 'Priya Singh (Synthetic)', grossEarnings: '30000.00', totalDeductions: '2000.00', netPay: '28000.00', paymentStatus: 'UNPAID' },
      ],
      generatedDateIso: '2027-01-31',
    }),
  );

  // 6. sample-salary-register.xlsx
  await buildSampleWorkbook(
    'sample-salary-register.xlsx',
    'Salary Register',
    [
      { header: 'Payroll Code', key: 'payrollCode', width: 18 },
      { header: 'Period', key: 'periodCode', width: 14 },
      { header: 'Employee Code', key: 'employeeCode', width: 16 },
      { header: 'Employee Name', key: 'employeeName', width: 26 },
      { header: 'Branch', key: 'branchName', width: 20 },
      { header: 'Gross Earnings', key: 'grossEarnings', width: 16 },
      { header: 'Overtime Amount', key: 'overtimeAmount', width: 16 },
      { header: 'Total Earnings', key: 'totalEarnings', width: 16 },
      { header: 'Total Deductions', key: 'totalDeductions', width: 16 },
      { header: 'Net Pay', key: 'netPay', width: 16 },
      { header: 'Payment Status', key: 'paymentStatus', width: 16 },
    ],
    [
      { payrollCode: 'PAY-2027-01-0001', periodCode: 'PRD-2027-01', employeeCode: 'EMP-DEMO-0001', employeeName: 'Ananya Verma (Synthetic)', branchName: 'Main Campus Branch', grossEarnings: 40000, overtimeAmount: 0, totalEarnings: 40000, totalDeductions: 2000, netPay: 38000, paymentStatus: 'PAID' },
      { payrollCode: 'PAY-2027-01-0001', periodCode: 'PRD-2027-01', employeeCode: 'EMP-DEMO-0002', employeeName: 'Rohan Sharma (Synthetic)', branchName: 'Main Campus Branch', grossEarnings: 40000, overtimeAmount: 600, totalEarnings: 40600, totalDeductions: 0, netPay: 40600, paymentStatus: 'UNPAID' },
      { payrollCode: 'PAY-2027-01-0001', periodCode: 'PRD-2027-01', employeeCode: 'EMP-DEMO-0003', employeeName: 'Priya Singh (Synthetic)', branchName: 'East Wing Branch', grossEarnings: 30000, overtimeAmount: 0, totalEarnings: 30000, totalDeductions: 2000, netPay: 28000, paymentStatus: 'UNPAID' },
    ],
    ['employeeCode', 'payrollCode', 'periodCode'],
  );

  // 7. sample-bank-transfer.xlsx (synthetic leading-zero account numbers stored as text '@')
  await buildSampleWorkbook(
    'sample-bank-transfer.xlsx',
    'Bank Transfer',
    [
      { header: 'Employee Code', key: 'employeeCode', width: 16 },
      { header: 'Beneficiary Name', key: 'beneficiaryName', width: 28 },
      { header: 'Account Number', key: 'accountNumber', width: 24 },
      { header: 'IFSC Code', key: 'ifscCode', width: 16 },
      { header: 'Payment Amount', key: 'paymentAmount', width: 18 },
      { header: 'Currency', key: 'currency', width: 10 },
      { header: 'Payment Reference', key: 'paymentReference', width: 28 },
      { header: 'Payment Narration', key: 'paymentNarration', width: 28 },
    ],
    [
      { employeeCode: 'EMP-DEMO-0002', beneficiaryName: 'Rohan Sharma SYNTHETIC', accountNumber: '00098765432101', ifscCode: 'SBIN0000001', paymentAmount: 40600, currency: 'INR', paymentReference: 'SYNTH-BATCH-EMP-DEMO-0002', paymentNarration: 'Salary PRD-2027-01' },
      { employeeCode: 'EMP-DEMO-0003', beneficiaryName: 'Priya Singh SYNTHETIC', accountNumber: '00123456789002', ifscCode: 'SBIN0000002', paymentAmount: 28000, currency: 'INR', paymentReference: 'SYNTH-BATCH-EMP-DEMO-0003', paymentNarration: 'Salary PRD-2027-01' },
    ],
    ['employeeCode', 'accountNumber', 'ifscCode', 'paymentReference'],
  );

  // 8. sample-payment-import-template.xlsx
  await buildSampleWorkbook(
    'sample-payment-import-template.xlsx',
    'Payment Import',
    [
      { header: 'payrollRunEmployeeId', key: 'payrollRunEmployeeId', width: 38 },
      { header: 'amount', key: 'amount', width: 14 },
      { header: 'paymentDate', key: 'paymentDate', width: 14 },
      { header: 'paymentMode', key: 'paymentMode', width: 16 },
      { header: 'transactionReference', key: 'transactionReference', width: 24 },
      { header: 'status', key: 'status', width: 12 },
      { header: 'remarks', key: 'remarks', width: 26 },
    ],
    [
      { payrollRunEmployeeId: '00000000-0000-4000-8000-000000000001', amount: '40600.00', paymentDate: '2027-01-31', paymentMode: 'BANK_TRANSFER', transactionReference: 'SYNTH-UTR-00001', status: 'PAID', remarks: 'Synthetic example row' },
    ],
    ['payrollRunEmployeeId', 'amount', 'paymentDate', 'transactionReference'],
  );

  process.stdout.write('Generated all 8 Phase 11 sample artifacts in docs/samples/phase11/\n');
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
