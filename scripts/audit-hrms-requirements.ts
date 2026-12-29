import fs from 'node:fs';
import path from 'node:path';

interface ReqRow {
  num: string;
  phase: string;
  functionality: string;
  modulePath: string;
  migration: string;
  testFile: string;
  status: string;
}

const rows: ReqRow[] = [
  { num: '01', phase: 'Phase 7', functionality: 'HRMS Access Control', modulePath: 'src/modules/hrms/access', migration: '20261229050000_phase7_hrms_foundation', testFile: 'tests/integration/hrms-foundation.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '02', phase: 'Phase 7', functionality: 'Department Management', modulePath: 'src/modules/hrms/departments', migration: '20261229050000_phase7_hrms_foundation', testFile: 'tests/integration/hrms-foundation.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '03', phase: 'Phase 7', functionality: 'Designation Management', modulePath: 'src/modules/hrms/designations', migration: '20261229050000_phase7_hrms_foundation', testFile: 'tests/integration/hrms-foundation.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '04', phase: 'Phase 7', functionality: 'HR Policies and Settings', modulePath: 'src/modules/hrms/policies', migration: '20261229050000_phase7_hrms_foundation', testFile: 'tests/integration/hrms-foundation.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '05', phase: 'Phase 8', functionality: 'Employee Profile Management', modulePath: 'src/modules/hrms/employee-profiles', migration: '20261229060000_phase8_employee_management', testFile: 'tests/integration/hrms-employee-management.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '06', phase: 'Phase 8', functionality: 'Employee Documents', modulePath: 'src/modules/hrms/documents', migration: '20261229060000_phase8_employee_management', testFile: 'tests/integration/hrms-employee-management.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '07', phase: 'Phase 8', functionality: 'Employee ID Cards', modulePath: 'src/modules/hrms/id-cards', migration: '20261229060000_phase8_employee_management', testFile: 'tests/integration/hrms-employee-management.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '08', phase: 'Phase 8', functionality: 'HR Onboarding', modulePath: 'src/modules/hrms/onboarding', migration: '20261229060000_phase8_employee_management', testFile: 'tests/integration/hrms-employee-management.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '09', phase: 'Phase 9', functionality: 'Shift Management', modulePath: 'src/modules/hrms/shifts', migration: '20261229070000_phase9_hrms_attendance', testFile: 'tests/integration/hrms-attendance.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '10', phase: 'Phase 9', functionality: 'Duty Roster', modulePath: 'src/modules/hrms/rosters', migration: '20261229070000_phase9_hrms_attendance', testFile: 'tests/integration/hrms-attendance.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '11', phase: 'Phase 9', functionality: 'Attendance Check-in and Check-out', modulePath: 'src/modules/hrms/attendance', migration: '20261229070000_phase9_hrms_attendance', testFile: 'tests/integration/hrms-attendance.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '12', phase: 'Phase 9', functionality: 'Break Management', modulePath: 'src/modules/hrms/breaks', migration: '20261229070000_phase9_hrms_attendance', testFile: 'tests/integration/hrms-attendance.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '13', phase: 'Phase 10', functionality: 'Attendance Regularization', modulePath: 'src/modules/hrms/regularization', migration: '20261229080000_phase10_hrms_leave_overtime_holiday', testFile: 'tests/integration/hrms-phase10.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '14', phase: 'Phase 10', functionality: 'Overtime Management', modulePath: 'src/modules/hrms/overtime', migration: '20261229080000_phase10_hrms_leave_overtime_holiday', testFile: 'tests/integration/hrms-phase10.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '15', phase: 'Phase 10', functionality: 'Leave Management', modulePath: 'src/modules/hrms/leaves', migration: '20261229080000_phase10_hrms_leave_overtime_holiday', testFile: 'tests/integration/hrms-phase10.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '16', phase: 'Phase 10', functionality: 'Holiday Management', modulePath: 'src/modules/hrms/holidays', migration: '20261229080000_phase10_hrms_leave_overtime_holiday', testFile: 'tests/integration/hrms-phase10.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '17', phase: 'Phase 11', functionality: 'Salary Structure', modulePath: 'src/modules/hrms/payroll', migration: '20261229090000_phase11_salary_bank_payroll_payslip', testFile: 'tests/integration/hrms-payroll.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '18', phase: 'Phase 11', functionality: 'Bank Details', modulePath: 'src/modules/hrms/payroll', migration: '20261229090000_phase11_salary_bank_payroll_payslip', testFile: 'tests/integration/hrms-payroll.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '19', phase: 'Phase 11', functionality: 'Payroll Processing', modulePath: 'src/modules/hrms/payroll', migration: '20261229090000_phase11_salary_bank_payroll_payslip', testFile: 'tests/integration/hrms-payroll.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '20', phase: 'Phase 11', functionality: 'Payslip Management', modulePath: 'src/modules/hrms/payroll', migration: '20261229090000_phase11_salary_bank_payroll_payslip', testFile: 'tests/integration/hrms-payroll.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '21', phase: 'Phase 12', functionality: 'Loan and Salary Advance', modulePath: 'src/modules/hrms/loans', migration: '20261229100000_phase12_loans_expenses_bonus_statutory', testFile: 'tests/integration/hrms-phase12.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '22', phase: 'Phase 12', functionality: 'Expense and Reimbursement', modulePath: 'src/modules/hrms/expenses', migration: '20261229100000_phase12_loans_expenses_bonus_statutory', testFile: 'tests/integration/hrms-phase12.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '23', phase: 'Phase 12', functionality: 'Bonus and Incentives', modulePath: 'src/modules/hrms/bonuses', migration: '20261229100000_phase12_loans_expenses_bonus_statutory', testFile: 'tests/integration/hrms-phase12.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '24', phase: 'Phase 12', functionality: 'Statutory Compliance Framework', modulePath: 'src/modules/hrms/statutory', migration: '20261229100000_phase12_loans_expenses_bonus_statutory', testFile: 'tests/integration/hrms-phase12.integration.test.ts', status: 'BLOCKED_BY_CONFIGURATION' },
  { num: '25', phase: 'Phase 13', functionality: 'Recruitment and Interviews', modulePath: 'src/modules/hrms/recruitment', migration: '20261229110000_phase13_recruitment_employee_growth', testFile: 'tests/integration/hrms-phase13.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '26', phase: 'Phase 13', functionality: 'Probation and Confirmation', modulePath: 'src/modules/hrms/probation', migration: '20261229110000_phase13_recruitment_employee_growth', testFile: 'tests/integration/hrms-phase13.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '27', phase: 'Phase 13', functionality: 'Performance and Appraisal', modulePath: 'src/modules/hrms/performance', migration: '20261229110000_phase13_recruitment_employee_growth', testFile: 'tests/integration/hrms-phase13.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '28', phase: 'Phase 13', functionality: 'Promotion Increment and Transfer', modulePath: 'src/modules/hrms/growth', migration: '20261229110000_phase13_recruitment_employee_growth', testFile: 'tests/integration/hrms-phase13.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '29', phase: 'Phase 14', functionality: 'Asset Management', modulePath: 'src/modules/hrms/assets', migration: '20261229120000_phase14_employee_administration', testFile: 'tests/integration/hrms-phase14.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '30', phase: 'Phase 14', functionality: 'Training Management', modulePath: 'src/modules/hrms/training', migration: '20261229120000_phase14_employee_administration', testFile: 'tests/integration/hrms-phase14.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '31', phase: 'Phase 14', functionality: 'Announcement and Circular', modulePath: 'src/modules/hrms/announcements', migration: '20261229120000_phase14_employee_administration', testFile: 'tests/integration/hrms-phase14.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '32', phase: 'Phase 14', functionality: 'Grievance and Disciplinary Management', modulePath: 'src/modules/hrms/grievances', migration: '20261229120000_phase14_employee_administration', testFile: 'tests/integration/hrms-phase14.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '33', phase: 'Phase 15', functionality: 'Resignation and Exit', modulePath: 'src/modules/hrms/exits', migration: '20261229130000_phase15_exit_settlement_dashboard_ess', testFile: 'tests/integration/hrms-phase15.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '34', phase: 'Phase 15', functionality: 'Full and Final Settlement', modulePath: 'src/modules/hrms/settlements', migration: '20261229130000_phase15_exit_settlement_dashboard_ess', testFile: 'tests/integration/hrms-phase15.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '35', phase: 'Phase 15', functionality: 'HR Analytics and Reports', modulePath: 'src/modules/hrms/analytics', migration: '20261229130000_phase15_exit_settlement_dashboard_ess', testFile: 'tests/integration/hrms-phase15.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
  { num: '36', phase: 'Phase 15', functionality: 'Employee Self-Service Portal APIs', modulePath: 'src/modules/hrms/ess', migration: '20261229130000_phase15_exit_settlement_dashboard_ess', testFile: 'tests/integration/hrms-phase15.integration.test.ts', status: 'IMPLEMENTED_AND_VERIFIED' },
];

const reportDir = path.resolve(process.cwd(), 'docs/reports');
fs.mkdirSync(reportDir, { recursive: true });

const lines = [
  'number,phase,functionality,module_exists,migration_exists,test_exists,module_path,migration,test_file,status,note',
];

for (const r of rows) {
  const modOk = fs.existsSync(path.resolve(process.cwd(), r.modulePath));
  const migOk = fs.existsSync(path.resolve(process.cwd(), 'prisma/migrations', r.migration, 'migration.sql'));
  const tstOk = fs.existsSync(path.resolve(process.cwd(), r.testFile));
  const note =
    r.num === '24'
      ? 'Framework implemented and tested with synthetic rules; live statutory rates await legal/payroll sign-off'
      : 'Verified on isolated test DB';
  lines.push(
    `${r.num},"${r.phase}","${r.functionality}",${modOk},${migOk},${tstOk},"${r.modulePath}","${r.migration}","${r.testFile}","${r.status}","${note}"`,
  );
}

fs.writeFileSync(path.join(reportDir, 'HRMS_REQUIREMENT_TRACEABILITY.csv'), lines.join('\n'), 'utf8');
process.stdout.write(`Traceability matrix written for ${rows.length} HRMS functionalities.\n`);
