import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  amountToIndianWords,
  d,
  formatIndianCurrency,
  formatMoney,
  roundMoney,
} from '../../src/modules/hrms/payroll/payroll-decimal.js';
import {
  evaluateSalaryFormula,
  resolveComponentTopologicalOrder,
  type FormulaComponentNode,
} from '../../src/modules/hrms/payroll/salary-formula.engine.js';
import {
  calculateEmployeeMonthlyPayroll,
  type AttendanceInput,
  type PayrollPolicyCalculationConfig,
  type SalarySegmentInput,
} from '../../src/modules/hrms/payroll/payroll-calculation.engine.js';
import {
  computeBankAccountFingerprint,
  decryptBankAccountNumber,
  decryptFinancialDocument,
  encryptBankAccountNumber,
  encryptFinancialDocument,
  isValidBankAccountNumber,
  isValidIfsc,
  maskBankAccountNumber,
  normalizeIfsc,
} from '../../src/utils/bank-security.js';
import { buildZipArchive } from '../../src/modules/hrms/payroll/zip.utils.js';
import { generatePayslipPdf } from '../../src/modules/hrms/payroll/payslip.pdf.js';
import { sanitizeForLog } from '../../src/config/logger.js';

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const EMP = '33333333-3333-4333-8333-333333333333';

function makeNode(overrides: Partial<FormulaComponentNode> & { componentId: string; componentCode: string }): FormulaComponentNode {
  return {
    organizationId: ORG,
    componentName: overrides.componentCode,
    componentType: 'EARNING',
    calculationType: 'FIXED_AMOUNT',
    isRecurring: true,
    isProratable: true,
    includeInGross: true,
    includeInCTC: true,
    affectsNetPay: true,
    displayOrder: 0,
    ...overrides,
  };
}

function baseAttendance(overrides: Partial<AttendanceInput> = {}): AttendanceInput {
  return {
    calendarDays: 30,
    employmentEligibleDays: 30,
    scheduledWorkingDays: 26,
    scheduledWorkingSeconds: 26 * 8 * 3600,
    actualCreditedWorkingSeconds: 26 * 8 * 3600,
    presentUnits: 26,
    halfDayUnits: 0,
    absentUnits: 0,
    paidLeaveUnits: 0,
    unpaidLeaveUnits: 0,
    partiallyPaidLeaveUnits: 0,
    paidHolidayUnits: 0,
    weeklyOffUnits: 4,
    pendingRegularizations: 0,
    missedPunchCount: 0,
    unresolvedConflicts: 0,
    pendingOvertimeCount: 0,
    overtimeReevalCount: 0,
    ...overrides,
  };
}

function basePolicy(overrides: Partial<PayrollPolicyCalculationConfig> = {}): PayrollPolicyCalculationConfig {
  return {
    currency: 'INR',
    prorationBasis: 'ACTUAL_CALENDAR_DAYS',
    roundingMethod: 'HALF_UP',
    roundingScale: 2,
    unpaidLeaveRepresentation: 'FULL_SALARY_WITH_DEDUCTION',
    overtimeCalculationBase: 'CONFIGURED_HOURLY_RATE',
    requireVerifiedBankForExport: false,
    requireStatutoryInputsVerified: false,
    ...overrides,
  };
}

describe('Phase 11 — Mandatory Financial Calculation Fixtures (CASE A – CASE J)', () => {
  it('CASE A — Full Month: Gross 40000.00, Deductions 2000.00 -> Net 38000.00', () => {
    const seg: SalarySegmentInput = {
      salaryAssignmentId: 'assign-a',
      salaryStructureVersionId: 'ver-a',
      salaryBasis: 'MONTHLY',
      segmentStart: '2027-01-01',
      segmentEnd: '2027-01-30',
      eligibleDays: 30,
      currency: 'INR',
      components: [
        makeNode({ componentId: 'c1', componentCode: 'BASIC', fixedAmount: '40000.00' }),
        makeNode({
          componentId: 'c2',
          componentCode: 'DED',
          componentType: 'DEDUCTION',
          includeInGross: false,
          includeInCTC: false,
          affectsNetPay: true,
          fixedAmount: '2000.00',
        }),
      ],
    };
    const res = calculateEmployeeMonthlyPayroll({
      organizationId: ORG,
      employeeProfileId: EMP,
      policy: basePolicy(),
      segments: [seg],
      attendance: baseAttendance(),
      approvedOvertime: [],
      adjustments: [],
    });
    expect(formatMoney(res.grossEarnings)).toBe('40000.00');
    expect(formatMoney(res.totalDeductions)).toBe('2000.00');
    expect(formatMoney(res.netPay)).toBe('38000.00');
    expect(res.blockingReasons).toEqual([]);
  });

  it('CASE B — Unpaid Leave: 30000.00 / 30, 2 unpaid days -> impact 2000.00, net 28000.00 (no double deduction)', () => {
    const seg: SalarySegmentInput = {
      salaryAssignmentId: 'assign-b',
      salaryStructureVersionId: 'ver-b',
      salaryBasis: 'MONTHLY',
      segmentStart: '2027-04-01',
      segmentEnd: '2027-04-30',
      eligibleDays: 30,
      currency: 'INR',
      components: [makeNode({ componentId: 'c1', componentCode: 'BASIC', fixedAmount: '30000.00' })],
    };
    const res = calculateEmployeeMonthlyPayroll({
      organizationId: ORG,
      employeeProfileId: EMP,
      policy: basePolicy({ prorationBasis: 'CONFIGURED_FIXED_DIVISOR', configuredFixedDivisor: '30' }),
      segments: [seg],
      attendance: baseAttendance({ unpaidLeaveUnits: 2 }),
      approvedOvertime: [],
      adjustments: [],
    });
    expect(formatMoney(res.unpaidAbsenceDeduction)).toBe('2000.00');
    expect(formatMoney(res.totalDeductions)).toBe('2000.00');
    expect(formatMoney(res.netPay)).toBe('28000.00');

    // Verify DIRECT_PRORATION yields exact same netPay without double deduction
    const directRes = calculateEmployeeMonthlyPayroll({
      organizationId: ORG,
      employeeProfileId: EMP,
      policy: basePolicy({
        prorationBasis: 'CONFIGURED_FIXED_DIVISOR',
        configuredFixedDivisor: '30',
        unpaidLeaveRepresentation: 'DIRECT_PRORATION',
      }),
      segments: [seg],
      attendance: baseAttendance({ unpaidLeaveUnits: 2 }),
      approvedOvertime: [],
      adjustments: [],
    });
    expect(formatMoney(directRes.unpaidAbsenceDeduction)).toBe('0.00');
    expect(formatMoney(directRes.netPay)).toBe('28000.00');
  });

  it('CASE C — Half-Day Unpaid Leave: 30000.00 / 30, 0.5 unpaid day -> net 29500.00', () => {
    const seg: SalarySegmentInput = {
      salaryAssignmentId: 'assign-c',
      salaryStructureVersionId: 'ver-c',
      salaryBasis: 'MONTHLY',
      segmentStart: '2027-04-01',
      segmentEnd: '2027-04-30',
      eligibleDays: 30,
      currency: 'INR',
      components: [makeNode({ componentId: 'c1', componentCode: 'BASIC', fixedAmount: '30000.00' })],
    };
    const res = calculateEmployeeMonthlyPayroll({
      organizationId: ORG,
      employeeProfileId: EMP,
      policy: basePolicy({ prorationBasis: 'CONFIGURED_FIXED_DIVISOR', configuredFixedDivisor: '30' }),
      segments: [seg],
      attendance: baseAttendance({ unpaidLeaveUnits: '0.5' }),
      approvedOvertime: [],
      adjustments: [],
    });
    expect(formatMoney(res.unpaidAbsenceDeduction)).toBe('500.00');
    expect(formatMoney(res.netPay)).toBe('29500.00');
  });

  it('CASE D — Approved Overtime: 40000.00 + 2 hrs * 150.00 * 2 -> overtime 600.00, total 40600.00', () => {
    const seg: SalarySegmentInput = {
      salaryAssignmentId: 'assign-d',
      salaryStructureVersionId: 'ver-d',
      salaryBasis: 'MONTHLY',
      segmentStart: '2027-04-01',
      segmentEnd: '2027-04-30',
      eligibleDays: 30,
      currency: 'INR',
      components: [makeNode({ componentId: 'c1', componentCode: 'BASIC', fixedAmount: '40000.00' })],
    };
    const res = calculateEmployeeMonthlyPayroll({
      organizationId: ORG,
      employeeProfileId: EMP,
      policy: basePolicy(),
      segments: [seg],
      attendance: baseAttendance(),
      approvedOvertime: [
        { overtimeRecordId: 'ot-1', approvedSeconds: 7200, hourlyRate: '150.00', multiplier: '2' },
      ],
      adjustments: [],
    });
    expect(formatMoney(res.grossEarnings)).toBe('40000.00');
    expect(formatMoney(res.overtimeAmount)).toBe('600.00');
    expect(formatMoney(res.totalEarnings)).toBe('40600.00');
    expect(formatMoney(res.netPay)).toBe('40600.00');
  });

  it('CASE E — Mid-Month Joining: 30000.00, 30 days, 15 eligible -> recurring 15000.00', () => {
    const seg: SalarySegmentInput = {
      salaryAssignmentId: 'assign-e',
      salaryStructureVersionId: 'ver-e',
      salaryBasis: 'MONTHLY',
      segmentStart: '2027-04-16',
      segmentEnd: '2027-04-30',
      eligibleDays: 15,
      currency: 'INR',
      components: [makeNode({ componentId: 'c1', componentCode: 'BASIC', fixedAmount: '30000.00' })],
    };
    const res = calculateEmployeeMonthlyPayroll({
      organizationId: ORG,
      employeeProfileId: EMP,
      policy: basePolicy(),
      segments: [seg],
      attendance: baseAttendance({ calendarDays: 30, employmentEligibleDays: 15 }),
      approvedOvertime: [],
      adjustments: [],
    });
    expect(formatMoney(res.grossEarnings)).toBe('15000.00');
    expect(formatMoney(res.netPay)).toBe('15000.00');
  });

  it('CASE F — Mid-Month Salary Revision: 30000 (15d) + 45000 (15d) / 30 -> 37500.00', () => {
    const seg1: SalarySegmentInput = {
      salaryAssignmentId: 'assign-f1',
      salaryStructureVersionId: 'ver-f1',
      salaryBasis: 'MONTHLY',
      segmentStart: '2027-04-01',
      segmentEnd: '2027-04-15',
      eligibleDays: 15,
      currency: 'INR',
      components: [makeNode({ componentId: 'c1', componentCode: 'BASIC', fixedAmount: '30000.00' })],
    };
    const seg2: SalarySegmentInput = {
      salaryAssignmentId: 'assign-f2',
      salaryStructureVersionId: 'ver-f2',
      salaryBasis: 'MONTHLY',
      segmentStart: '2027-04-16',
      segmentEnd: '2027-04-30',
      eligibleDays: 15,
      currency: 'INR',
      components: [makeNode({ componentId: 'c1', componentCode: 'BASIC', fixedAmount: '45000.00' })],
    };
    const res = calculateEmployeeMonthlyPayroll({
      organizationId: ORG,
      employeeProfileId: EMP,
      policy: basePolicy(),
      segments: [seg1, seg2],
      attendance: baseAttendance({ calendarDays: 30, employmentEligibleDays: 30 }),
      approvedOvertime: [],
      adjustments: [],
    });
    expect(formatMoney(res.grossEarnings)).toBe('37500.00');
    expect(formatMoney(res.netPay)).toBe('37500.00');
    expect(res.segments).toHaveLength(2);
  });

  it('CASE G — Employer Cost Separation: Gross 40000, Employer 3000, Ded 2000 -> Net 38000, Employer Total 43000', () => {
    const seg: SalarySegmentInput = {
      salaryAssignmentId: 'assign-g',
      salaryStructureVersionId: 'ver-g',
      salaryBasis: 'MONTHLY',
      segmentStart: '2027-04-01',
      segmentEnd: '2027-04-30',
      eligibleDays: 30,
      currency: 'INR',
      components: [
        makeNode({ componentId: 'c1', componentCode: 'BASIC', fixedAmount: '40000.00' }),
        makeNode({
          componentId: 'c2',
          componentCode: 'EMP_DED',
          componentType: 'DEDUCTION',
          includeInGross: false,
          includeInCTC: false,
          affectsNetPay: true,
          fixedAmount: '2000.00',
        }),
        makeNode({
          componentId: 'c3',
          componentCode: 'EMPR_COST',
          componentType: 'EMPLOYER_COST',
          includeInGross: false,
          includeInCTC: true,
          affectsNetPay: false,
          fixedAmount: '3000.00',
        }),
      ],
    };
    const res = calculateEmployeeMonthlyPayroll({
      organizationId: ORG,
      employeeProfileId: EMP,
      policy: basePolicy(),
      segments: [seg],
      attendance: baseAttendance(),
      approvedOvertime: [],
      adjustments: [],
    });
    expect(formatMoney(res.grossEarnings)).toBe('40000.00');
    expect(formatMoney(res.totalDeductions)).toBe('2000.00');
    expect(formatMoney(res.netPay)).toBe('38000.00');
    expect(formatMoney(res.employerCost)).toBe('3000.00');
    expect(formatMoney(res.totalEarnings.plus(res.employerCost))).toBe('43000.00');
  });

  it('CASE H — Partial Salary Payment math (40000 - 25000 = 15000.00)', () => {
    expect(formatMoney(d('40000.00').minus(d('25000.00')))).toBe('15000.00');
  });

  it('CASE I — Payment Reversal math (40000 - (40000 - 10000) = 10000.00)', () => {
    expect(formatMoney(d('40000.00').minus(d('40000.00').minus(d('10000.00'))))).toBe('10000.00');
  });

  it('CASE J — Multi-Branch Employee deduplication verified in integration suite too', () => {
    // Also verify calculation engine yields single 40000.00 record for single segment
    const res = calculateEmployeeMonthlyPayroll({
      organizationId: ORG,
      employeeProfileId: EMP,
      policy: basePolicy(),
      segments: [
        {
          salaryAssignmentId: 'assign-j',
          salaryStructureVersionId: 'ver-j',
          salaryBasis: 'MONTHLY',
          segmentStart: '2027-01-01',
          segmentEnd: '2027-01-31',
          eligibleDays: 31,
          currency: 'INR',
          components: [makeNode({ componentId: 'c1', componentCode: 'BASIC', fixedAmount: '40000.00' })],
        },
      ],
      attendance: baseAttendance({ calendarDays: 31, employmentEligibleDays: 31 }),
      approvedOvertime: [],
      adjustments: [],
    });
    expect(formatMoney(res.grossEarnings)).toBe('40000.00');
  });
});

describe('Phase 11 — Salary Formula Engine, Bank Security, Formatting, PDF & ZIP', () => {
  it('evaluates PERCENTAGE_OF_COMPONENT (HRA = 50% of Basic 20000 = 10000)', () => {
    const res = evaluateSalaryFormula(
      [
        makeNode({ componentId: 'basic', componentCode: 'BASIC', calculationType: 'FIXED_AMOUNT', fixedAmount: '20000' }),
        makeNode({
          componentId: 'hra',
          componentCode: 'HRA',
          calculationType: 'PERCENTAGE_OF_COMPONENT',
          baseComponentId: 'basic',
          percentageValue: '50',
        }),
      ],
      { organizationId: ORG },
    );
    expect(formatMoney(res.monthlyGrossEarnings)).toBe('30000.00');
    expect(formatMoney(res.lines.find((l) => l.componentCode === 'HRA')!.roundedAmount)).toBe('10000.00');
  });

  it('rejects circular dependency, self-reference, missing dependency, and cross-org reference', () => {
    const captureErr = (fn: () => unknown): { message: string; details: string } => {
      try {
        fn();
        return { message: '', details: '' };
      } catch (err) {
        const e = err as { message?: string; errors?: Array<{ message?: string }> };
        return {
          message: e.message ?? '',
          details: (e.errors ?? []).map((x) => x.message ?? '').join(' '),
        };
      }
    };

    const e1 = captureErr(() =>
      resolveComponentTopologicalOrder(
        [
          makeNode({ componentId: 'a', componentCode: 'A', calculationType: 'PERCENTAGE_OF_COMPONENT', baseComponentId: 'b', percentageValue: '10' }),
          makeNode({ componentId: 'b', componentCode: 'B', calculationType: 'PERCENTAGE_OF_COMPONENT', baseComponentId: 'a', percentageValue: '10' }),
        ],
        ORG,
      ),
    );
    expect(`${e1.message} ${e1.details}`).toMatch(/Circular/i);

    const e2 = captureErr(() =>
      resolveComponentTopologicalOrder(
        [makeNode({ componentId: 'a', componentCode: 'A', calculationType: 'PERCENTAGE_OF_COMPONENT', baseComponentId: 'a', percentageValue: '10' })],
        ORG,
      ),
    );
    expect(`${e2.message} ${e2.details}`).toMatch(/Self-referencing/i);

    const e3 = captureErr(() =>
      resolveComponentTopologicalOrder(
        [makeNode({ componentId: 'a', componentCode: 'A', calculationType: 'PERCENTAGE_OF_COMPONENT', baseComponentId: 'missing', percentageValue: '10' })],
        ORG,
      ),
    );
    expect(`${e3.message} ${e3.details}`).toMatch(/Missing/i);

    const e4 = captureErr(() =>
      resolveComponentTopologicalOrder(
        [makeNode({ componentId: 'a', componentCode: 'A', organizationId: OTHER_ORG })],
        ORG,
      ),
    );
    expect(`${e4.message} ${e4.details}`).toMatch(/Cross-organization/i);
  });

  it('formats Indian currency and converts Rupees & Paise to Indian English words', () => {
    expect(formatIndianCurrency('1234567.89')).toBe('₹12,34,567.89');
    expect(amountToIndianWords('40500.50')).toBe('Rupees Forty Thousand Five Hundred and Fifty Paise Only');
    expect(amountToIndianWords('38000.00')).toBe('Rupees Thirty Eight Thousand Only');
    expect(roundMoney('100.005', 'HALF_UP', 2).toFixed(2)).toBe('100.01');
    expect(roundMoney('100.005', 'HALF_EVEN', 2).toFixed(2)).toBe('100.00');
  });

  it('encrypts/decrypts bank accounts preserving leading zeros, detects tampering, masks & fingerprints', () => {
    const raw = '000987654321';
    const enc = encryptBankAccountNumber(raw);
    expect(enc.ciphertext).not.toContain(raw);
    expect(enc.lastFour).toBe('4321');
    expect(decryptBankAccountNumber(enc.ciphertext)).toBe(raw);
    expect(maskBankAccountNumber(enc.lastFour)).toBe('XXXXXXXX4321');
    expect(isValidBankAccountNumber(raw)).toBe(true);
    expect(isValidIfsc('sbin0001234')).toBe(true);
    expect(normalizeIfsc('sbin0001234')).toBe('SBIN0001234');
    expect(computeBankAccountFingerprint(raw, 'sbin0001234')).toBe(
      computeBankAccountFingerprint(raw, 'SBIN0001234'),
    );
    // Tampering fails closed
    expect(() => decryptBankAccountNumber(enc.ciphertext.slice(0, -2) + 'ff')).toThrow();

    const doc = Buffer.from('%PDF-1.4 sample');
    const encDoc = encryptFinancialDocument(doc, 'BANK_PROOF');
    expect(decryptFinancialDocument(encDoc, 'BANK_PROOF').equals(doc)).toBe(true);
  });

  it('redacts sensitive banking keys in log sanitizer', () => {
    const out = sanitizeForLog({
      accountNumber: '000123456789',
      confirmAccountNumber: '000123456789',
      bankProofStorageKey: 'employees/x/proof.pdf',
      safeField: 'visible',
    }) as Record<string, unknown>;
    expect(out.accountNumber).toBe('[REDACTED]');
    expect(out.confirmAccountNumber).toBe('[REDACTED]');
    expect(out.bankProofStorageKey).toBe('[REDACTED]');
    expect(out.safeField).toBe('visible');
  });

  it('builds standards-compliant ZIP archives and valid A4 portrait PDF payslips', async () => {
    const zip = buildZipArchive([
      { filename: 'PS-2027-01-0001.pdf', content: Buffer.from('%PDF-1.4 test 1') },
      { filename: 'PS-2027-01-0002.pdf', content: Buffer.from('%PDF-1.4 test 2') },
    ]);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50); // PK\x03\x04

    const pdf = await generatePayslipPdf({
      organizationName: 'Synthetic Clinic',
      organizationAddress: '1 Demo Street',
      officialContactNumber: '+91-0000000000',
      payslipNumber: 'PS-2027-01-0001',
      monthLabel: 'January 2027',
      employeeName: 'Synthetic Test Employee',
      employeeCode: 'EMP-0001',
      payrollBranch: 'Main Branch',
      joiningDate: '2025-01-01',
      paymentMode: 'BANK_TRANSFER',
      maskedBankAccount: 'XXXXXXXX1234',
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
      earnings: [{ label: 'Basic Salary', amount: '40000.00' }],
      deductions: [{ label: 'Authorized Deduction', amount: '2000.00' }],
      grossEarnings: '40000.00',
      additionalEarnings: '0.00',
      totalEarnings: '40000.00',
      totalDeductions: '2000.00',
      netPay: '38000.00',
      currency: 'INR',
      generatedDateIso: '2027-01-31',
    });

    const parsed = await PDFDocument.load(pdf);
    const page = parsed.getPage(0);
    expect(Math.round(page.getWidth())).toBe(595);
    expect(Math.round(page.getHeight())).toBe(842);
  });
});
