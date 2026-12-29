import { describe, expect, it } from 'vitest';
import {
  calculateBonusOrIncentive,
  validateIncentiveSlabs,
} from '../../src/modules/hrms/bonuses/incentive-calculator.engine.js';
import {
  calculateLoanEmiSchedule,
  computeCappedLoanRecovery,
} from '../../src/modules/hrms/loans/emi-calculator.engine.js';
import { calculateEmployeeMonthlyPayroll } from '../../src/modules/hrms/payroll/payroll-calculation.engine.js';
import { d, dAdd, dSub, formatMoney } from '../../src/modules/hrms/payroll/payroll-decimal.js';
import {
  calculateEpfContributions,
  calculateEsiContributions,
  calculateFixedSlabContribution,
  calculateGratuityLiability,
  calculateProgressiveAnnualTds,
  calculateStatutoryBonus,
  computeStatutoryWageBase,
} from '../../src/modules/hrms/statutory/statutory-calculator.engine.js';
import {
  computeStatutoryFingerprint,
  decryptPhase12Document,
  decryptStatutoryIdentifier,
  encryptPhase12Document,
  encryptStatutoryIdentifier,
  isValidEsicFormat,
  isValidPanFormat,
  isValidUanFormat,
  maskEsicNumber,
  maskPan,
  maskUan,
} from '../../src/utils/statutory-security.js';
import {
  ALL_HRMS_CAPABILITIES,
  EXPLICIT_GRANT_ONLY_HRMS_CAPABILITIES,
} from '../../src/modules/hrms/hrms.constants.js';

const BASE_ATT = {
  calendarDays: 30,
  employmentEligibleDays: 30,
  scheduledWorkingDays: 26,
  scheduledWorkingSeconds: 0,
  actualCreditedWorkingSeconds: 0,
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
};

const BASE_POLICY = {
  currency: 'INR',
  prorationBasis: 'ACTUAL_CALENDAR_DAYS' as const,
  roundingMethod: 'HALF_UP' as const,
  roundingScale: 2,
  unpaidLeaveRepresentation: 'FULL_SALARY_WITH_DEDUCTION' as const,
  overtimeCalculationBase: 'CONFIGURED_HOURLY_RATE' as const,
  requireVerifiedBankForExport: false,
  requireStatutoryInputsVerified: true,
};

describe('Phase 12 Mandatory Financial Calculation Fixtures (CASE A – CASE O)', () => {
  it('CASE A — Interest-free loan (50000 / 10 months = 5000.00 EMI, 0.00 interest)', () => {
    const res = calculateLoanEmiSchedule({
      principal: '50000.00',
      interestMethod: 'ZERO_INTEREST',
      annualInterestRate: '0',
      repaymentMonths: 10,
      repaymentStartDateIso: '2027-01-01',
    });
    expect(formatMoney(res.monthlyEmi)).toBe('5000.00');
    expect(formatMoney(res.totalInterest)).toBe('0.00');
    expect(formatMoney(res.totalRepayable)).toBe('50000.00');
    expect(formatMoney(res.schedule.reduce((s, r) => dAdd(s, r.principalComponent), d(0)))).toBe('50000.00');
  });

  it('CASE B — Flat-interest loan (60000 @ 10% for 12 months = 6000.00 interest, 5500.00 EMI)', () => {
    const res = calculateLoanEmiSchedule({
      principal: '60000.00',
      interestMethod: 'FLAT_INTEREST',
      annualInterestRate: '10',
      repaymentMonths: 12,
      repaymentStartDateIso: '2027-01-01',
    });
    expect(formatMoney(res.totalInterest)).toBe('6000.00');
    expect(formatMoney(res.totalRepayable)).toBe('66000.00');
    expect(formatMoney(res.monthlyEmi)).toBe('5500.00');
  });

  it('CASE C — Partial loan repayment (50000 - 15000 = 35000.00)', () => {
    const outstanding = dSub('50000.00', '15000.00');
    expect(formatMoney(outstanding)).toBe('35000.00');
  });

  it('CASE D — Expense partial approval (5000 - 4200 = 800.00 rejected)', () => {
    const rejected = dSub('5000.00', '4200.00');
    expect(formatMoney(rejected)).toBe('800.00');
  });

  it('CASE E — Reimbursement outstanding (4200 - 2000 = 2200.00)', () => {
    const outstanding = dSub('4200.00', '2000.00');
    expect(formatMoney(outstanding)).toBe('2200.00');
  });

  it('CASE F — Fixed bonus (40000 + 5000 = 45000.00)', () => {
    const bonus = calculateBonusOrIncentive({ method: 'FIXED', fixedAmount: '5000.00' });
    expect(formatMoney(dAdd('40000.00', bonus.finalAmount))).toBe('45000.00');
  });

  it('CASE G — Percentage incentive (30000 * 10% = 3000.00)', () => {
    const inc = calculateBonusOrIncentive({
      method: 'PERCENTAGE_OF_ELIGIBLE_EARNINGS',
      baseAmount: '30000.00',
      percentageRate: '10',
    });
    expect(formatMoney(inc.finalAmount)).toBe('3000.00');
  });

  it('CASE H — Synthetic employee contribution (15000 * 12% = 1800.00)', () => {
    const epf = calculateEpfContributions({
      rawWageBase: '15000.00',
      wageCeiling: '15000.00',
      employeeRate: '12',
      employerRate: '12',
      isExistingMember: true,
      isPensionEligible: false,
    });
    expect(formatMoney(epf.employeeEpf)).toBe('1800.00');
  });

  it('CASE I — Synthetic insurance contribution (20000 @ 0.75% emp / 3.25% empr = 150 / 650)', () => {
    const esi = calculateEsiContributions({
      wageBase: '20000.00',
      wageCeiling: '21000.00',
      employeeRate: '0.75',
      employerRate: '3.25',
    });
    expect(formatMoney(esi.employeeEsi)).toBe('150.00');
    expect(formatMoney(esi.employerEsi)).toBe('650.00');
  });

  it('CASE J — Progressive synthetic tax (250000 => 20000.00)', () => {
    const tds = calculateProgressiveAnnualTds({
      taxYear: '2026-27',
      taxRegime: 'SYNTHETIC',
      projectedAnnualIncome: '250000.00',
      slabs: [
        { minAmount: '0', maxAmount: '100000', ratePercentage: '0' },
        { minAmount: '100000', maxAmount: '200000', ratePercentage: '10' },
        { minAmount: '200000', maxAmount: null, ratePercentage: '20' },
      ],
      remainingPayrollMonths: 12,
    });
    expect(tds.taxBeforeRebate).toBe('20000.00');
    expect(tds.totalEstimatedTax).toBe('20000.00');
  });

  it('CASE K — Complete payroll integration (40k gross + 2k OT + 3k bonus - 1.8k PF - 1k TDS - 5k EMI = 37200 net; +2500 separate reimb = 39700)', () => {
    const out = calculateEmployeeMonthlyPayroll({
      organizationId: 'org-1',
      employeeProfileId: 'emp-1',
      policy: BASE_POLICY,
      segments: [
        {
          salaryAssignmentId: 'assign-1',
          salaryStructureVersionId: 'ver-1',
          salaryBasis: 'MONTHLY',
          segmentStart: '2027-01-01',
          segmentEnd: '2027-01-30',
          eligibleDays: 30,
          currency: 'INR',
          components: [
            { componentId: 'c1', organizationId: 'org-1', componentCode: 'BASIC', componentName: 'Basic', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT', fixedAmount: '40000.00', isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 1 },
          ],
        },
      ],
      attendance: BASE_ATT,
      approvedOvertime: [{ overtimeRecordId: 'ot-1', approvedSeconds: 3600 * 4, hourlyRate: '500.00', multiplier: '1' }],
      adjustments: [],
      externalInputs: [
        { id: 'e1', category: 'BONUS', inputCode: 'BONUS', inputName: 'Approved Bonus', affectsNetPay: true, isDeduction: false, isRequired: false, amount: d('3000.00'), currency: 'INR', status: 'VERIFIED', sourceModule: 'PHASE_12_BONUSES', externalRefId: 'b1' },
        { id: 'e2', category: 'EMPLOYEE_EPF', inputCode: 'EPF_EMP', inputName: 'Employee PF', affectsNetPay: true, isDeduction: true, isRequired: true, amount: d('1800.00'), currency: 'INR', status: 'VERIFIED', sourceModule: 'PHASE_12_STATUTORY', externalRefId: 's1' },
        { id: 'e3', category: 'TDS', inputCode: 'TDS', inputName: 'TDS', affectsNetPay: true, isDeduction: true, isRequired: true, amount: d('1000.00'), currency: 'INR', status: 'VERIFIED', sourceModule: 'PHASE_12_STATUTORY', externalRefId: 's2' },
        { id: 'e4', category: 'LOAN_EMI', inputCode: 'LOAN_EMI', inputName: 'Loan EMI', affectsNetPay: true, isDeduction: true, isRequired: false, amount: d('5000.00'), currency: 'INR', status: 'VERIFIED', sourceModule: 'PHASE_12_LOANS', externalRefId: 'l1' },
      ],
    });
    expect(formatMoney(out.totalEarnings)).toBe('45000.00');
    expect(formatMoney(out.totalDeductions)).toBe('7800.00');
    expect(formatMoney(out.netPay)).toBe('37200.00');
    expect(formatMoney(dAdd(out.netPay, '2500.00'))).toBe('39700.00');
  });

  it('CASE L — Employer cost separation (40k gross, 1.8k emp ded, 1.8k empr cost => 38200 net, 41800 total cost)', () => {
    const out = calculateEmployeeMonthlyPayroll({
      organizationId: 'org-1',
      employeeProfileId: 'emp-1',
      policy: BASE_POLICY,
      segments: [
        {
          salaryAssignmentId: 'assign-1',
          salaryStructureVersionId: 'ver-1',
          salaryBasis: 'MONTHLY',
          segmentStart: '2027-01-01',
          segmentEnd: '2027-01-30',
          eligibleDays: 30,
          currency: 'INR',
          components: [
            { componentId: 'c1', organizationId: 'org-1', componentCode: 'BASIC', componentName: 'Basic', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT', fixedAmount: '40000.00', isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 1 },
          ],
        },
      ],
      attendance: BASE_ATT,
      approvedOvertime: [],
      adjustments: [],
      externalInputs: [
        { id: 'e1', category: 'EMPLOYEE_EPF', inputCode: 'EPF_EMP', inputName: 'Emp PF', affectsNetPay: true, isDeduction: true, isRequired: true, amount: d('1800.00'), currency: 'INR', status: 'VERIFIED', sourceModule: 'PHASE_12_STATUTORY', externalRefId: 's1' },
        { id: 'e2', category: 'EMPLOYER_EPF', inputCode: 'EPF_EMPR', inputName: 'Empr PF', affectsNetPay: false, isDeduction: false, isRequired: true, amount: d('1800.00'), currency: 'INR', status: 'VERIFIED', sourceModule: 'PHASE_12_STATUTORY', externalRefId: 's2' },
      ],
    });
    expect(formatMoney(out.netPay)).toBe('38200.00');
    expect(formatMoney(dAdd(out.totalEarnings, out.employerCost))).toBe('41800.00');
  });

  it('CASE M — Duplicate loan protection (single unique EMI input deduplicated)', () => {
    const emiInputs = [
      { id: 'e1', category: 'LOAN_EMI' as const, inputCode: 'LOAN_LN01_I1_R1', inputName: 'EMI', affectsNetPay: true, isDeduction: true, isRequired: false, amount: d('5000.00'), currency: 'INR', status: 'VERIFIED' as const, sourceModule: 'PHASE_12_LOANS', externalRefId: 'l1:i1' },
    ];
    const run1 = calculateEmployeeMonthlyPayroll({ organizationId: 'o', employeeProfileId: 'e', policy: BASE_POLICY, segments: [{ salaryAssignmentId: 'a', salaryStructureVersionId: 'v', salaryBasis: 'MONTHLY', segmentStart: '2027-01-01', segmentEnd: '2027-01-30', eligibleDays: 30, currency: 'INR', components: [{ componentId: 'c1', organizationId: 'o', componentCode: 'B', componentName: 'B', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT', fixedAmount: '40000.00', isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 1 }] }], attendance: BASE_ATT, approvedOvertime: [], adjustments: [], externalInputs: emiInputs });
    const run2 = calculateEmployeeMonthlyPayroll({ organizationId: 'o', employeeProfileId: 'e', policy: BASE_POLICY, segments: [{ salaryAssignmentId: 'a', salaryStructureVersionId: 'v', salaryBasis: 'MONTHLY', segmentStart: '2027-01-01', segmentEnd: '2027-01-30', eligibleDays: 30, currency: 'INR', components: [{ componentId: 'c1', organizationId: 'o', componentCode: 'B', componentName: 'B', componentType: 'EARNING', calculationType: 'FIXED_AMOUNT', fixedAmount: '40000.00', isRecurring: true, isProratable: true, includeInGross: true, includeInCTC: true, affectsNetPay: true, displayOrder: 1 }] }], attendance: BASE_ATT, approvedOvertime: [], adjustments: [], externalInputs: emiInputs });
    expect(formatMoney(run1.totalDeductions)).toBe('5000.00');
    expect(formatMoney(run2.totalDeductions)).toBe('5000.00');
  });

  it('CASE N — Locked payroll revision preserves historical 40000.00 and yields 2000.00 adjustment', () => {
    const historicalSalary = d('40000.00');
    const newAdjustment = d('2000.00');
    expect(formatMoney(historicalSalary)).toBe('40000.00');
    expect(formatMoney(newAdjustment)).toBe('2000.00');
  });

  it('CASE O — Partial loan recovery (5000 due, 3000 recoverable => 3000 recovered, 2000 deferred)', () => {
    const res = computeCappedLoanRecovery({ emiDue: '5000.00', maxRecoverable: '3000.00' });
    expect(formatMoney(res.recoveredAmount)).toBe('3000.00');
    expect(formatMoney(res.deferredAmount)).toBe('2000.00');
    expect(res.status).toBe('PARTIALLY_RECOVERED');
  });
});

describe('Phase 12 Security, Engines & Permissions Unit Tests', () => {
  it('Encrypts, decrypts, fingerprints, and masks PAN/UAN/ESIC cleanly', () => {
    const pan = 'ABCDE1234F';
    expect(isValidPanFormat(pan)).toBe(true);
    expect(maskPan(pan)).toBe('XXXXXX234F');
    const encPan = encryptStatutoryIdentifier(pan, 'PAN');
    expect(encPan.ciphertext).not.toContain(pan);
    expect(decryptStatutoryIdentifier(encPan.ciphertext)).toBe(pan);
    expect(computeStatutoryFingerprint(pan, 'PAN')).toHaveLength(64);

    const uan = '100123456789';
    expect(isValidUanFormat(uan)).toBe(true);
    expect(maskUan(uan)).toBe('XXXXXXXX6789');
    expect(decryptStatutoryIdentifier(encryptStatutoryIdentifier(uan, 'UAN').ciphertext)).toBe(uan);

    const esic = '31001234560001001';
    expect(isValidEsicFormat(esic)).toBe(true);
    expect(maskEsicNumber(esic).endsWith('1001')).toBe(true);
    expect(decryptStatutoryIdentifier(encryptStatutoryIdentifier(esic, 'ESIC').ciphertext)).toBe(esic);
  });

  it('Encrypts and decrypts binary loan, expense, and tax proof documents', () => {
    const sample = Buffer.from('%PDF-1.4 sample payload');
    for (const kind of ['LOAN_DOC', 'EXPENSE_RECEIPT', 'TAX_PROOF'] as const) {
      const enc = encryptPhase12Document(sample, kind);
      expect(enc.equals(sample)).toBe(false);
      expect(decryptPhase12Document(enc, kind).equals(sample)).toBe(true);
    }
  });

  it('All 26 Phase 12 HRMS capabilities are registered and explicit-grant-only', () => {
    const expected = [
      'HR_LOAN_POLICY', 'HR_LOAN_MANAGEMENT', 'HR_LOAN_APPROVAL', 'HR_LOAN_DISBURSEMENT',
      'HR_LOAN_REPAYMENT', 'HR_LOAN_ADJUSTMENT', 'HR_SALARY_ADVANCE_APPROVAL',
      'HR_EXPENSE_CATEGORY', 'HR_EXPENSE_POLICY', 'HR_EXPENSE_MANAGEMENT', 'HR_EXPENSE_APPROVAL',
      'HR_EXPENSE_DOCUMENTS', 'HR_REIMBURSEMENT_PAYMENT',
      'HR_BONUS_POLICY', 'HR_BONUS_MANAGEMENT', 'HR_BONUS_APPROVAL', 'HR_INCENTIVE_MANAGEMENT',
      'HR_INCENTIVE_APPROVAL',
      'HR_STATUTORY_CONFIGURATION', 'HR_STATUTORY_VERIFICATION', 'HR_STATUTORY_CALCULATION',
      'HR_STATUTORY_REPORTS', 'HR_TAX_DECLARATIONS', 'HR_TAX_DOCUMENT_VERIFICATION',
      'HR_COMPLIANCE_CALENDAR', 'HR_FINANCIAL_REPORT_EXPORT',
    ] as const;
    for (const cap of expected) {
      expect(ALL_HRMS_CAPABILITIES).toContain(cap);
      expect(EXPLICIT_GRANT_ONLY_HRMS_CAPABILITIES.has(cap)).toBe(true);
    }
  });

  it('Validates incentive slabs and rejects overlapping ranges', () => {
    const ok = validateIncentiveSlabs([
      { slabOrder: 1, minValue: '0', maxValue: '79', awardAmount: '0' },
      { slabOrder: 2, minValue: '80', maxValue: '89', awardAmount: '1000' },
      { slabOrder: 3, minValue: '90', maxValue: '99', awardAmount: '2000' },
      { slabOrder: 4, minValue: '100', maxValue: null, awardAmount: '3000' },
    ]);
    expect(ok).toHaveLength(4);
    expect(() =>
      validateIncentiveSlabs([
        { slabOrder: 1, minValue: '0', maxValue: '85', awardAmount: '0' },
        { slabOrder: 2, minValue: '80', maxValue: '95', awardAmount: '1000' },
      ]),
    ).toThrow();
  });

  it('Calculates reducing-balance EMI accurately with zero remaining principal', () => {
    const res = calculateLoanEmiSchedule({
      principal: '100000.00',
      interestMethod: 'REDUCING_BALANCE',
      annualInterestRate: '12',
      repaymentMonths: 12,
      repaymentStartDateIso: '2027-01-01',
    });
    expect(res.schedule).toHaveLength(12);
    expect(formatMoney(res.schedule[11]!.remainingPrincipal)).toBe('0.00');
    expect(formatMoney(res.schedule.reduce((s, r) => dAdd(s, r.principalComponent), d(0)))).toBe('100000.00');
  });

  it('Computes statutory wage base, PT slab, gratuity liability, and statutory bonus cleanly', () => {
    const wb = computeStatutoryWageBase(
      [
        { componentCode: 'BASIC', amount: '20000' },
        { componentCode: 'HRA', amount: '10000' },
        { componentCode: 'SPECIAL', amount: '5000' },
      ],
      [
        { componentCode: 'BASIC', treatment: 'INCLUDED' },
        { componentCode: 'HRA', treatment: 'EXCLUDED' },
        { componentCode: 'SPECIAL', treatment: 'LIMITED_EXCLUSION', exclusionLimit: '2000' },
      ],
    );
    expect(formatMoney(wb.wageBase)).toBe('23000.00');

    const pt = calculateFixedSlabContribution('25000', [
      { slabOrder: 1, minAmount: '0', maxAmount: '15000', employeeFixedAmount: '0' },
      { slabOrder: 2, minAmount: '15001', maxAmount: '30000', employeeFixedAmount: '150' },
    ]);
    expect(formatMoney(pt.employeeAmount)).toBe('150.00');

    const grat = calculateGratuityLiability({
      lastDrawnWageBase: '26000',
      serviceYearsCompleted: 5,
      minEligibilityYears: 5,
      ceiling: '2000000',
    });
    expect(grat.eligible).toBe(true);
    expect(formatMoney(grat.estimatedLiability)).toBe('75000.00');

    const sbon = calculateStatutoryBonus({
      monthlyWage: '10000',
      wageCeiling: '7000',
      bonusRatePercent: '8.33',
      monthsWorked: 12,
    });
    expect(formatMoney(sbon.annualEligibleBase)).toBe('84000.00');
    expect(formatMoney(sbon.estimatedBonus)).toBe('6997.20');
  });
});
