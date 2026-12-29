import { describe, expect, it } from 'vitest';
import { computeFinalSettlementTotals } from '../../src/modules/hrms/settlements/settlement.service.js';
import { REPORT_CATALOG } from '../../src/modules/hrms/analytics/analytics.service.js';
import { generateBrandedLetterPdf } from '../../src/modules/hrms/phase13/phase13-pdf.service.js';

describe('Phase 15 Unit — Exact Decimal F&F Settlement & Report Catalog', () => {
  it('P15-U01: matches exact prompt arithmetic fixture (30000.00 - 5000.00 = 25000.00)', () => {
    const out = computeFinalSettlementTotals([
      { componentType: 'EARNING', code: 'PENDING_SAL', label: 'Pending Salary', amount: '20000.00' },
      { componentType: 'EARNING', code: 'OVERTIME', label: 'Approved Overtime', amount: '2000.00' },
      { componentType: 'EARNING', code: 'LEAVE_ENCASH', label: 'Leave Encashment', amount: '5000.00' },
      { componentType: 'EARNING', code: 'REIMB', label: 'Pending Reimbursement', amount: '3000.00' },
      { componentType: 'RECOVERY', code: 'LOAN_REC', label: 'Authorized Loan Recovery', amount: '4000.00' },
      { componentType: 'RECOVERY', code: 'OTHER_DED', label: 'Authorized Deductions', amount: '1000.00' },
    ]);
    expect(out.totalEarnings.toFixed(2)).toBe('30000.00');
    expect(out.totalRecoveries.toFixed(2)).toBe('5000.00');
    expect(out.netPayable.toFixed(2)).toBe('25000.00');
    expect(out.isNegativePayable).toBe(false);
  });

  it('P15-U02: avoids IEEE-754 floating-point drift (0.1 + 0.2 = 0.30)', () => {
    const out = computeFinalSettlementTotals([
      { componentType: 'EARNING', code: 'A', label: 'A', amount: '0.10' },
      { componentType: 'EARNING', code: 'B', label: 'B', amount: '0.20' },
    ]);
    expect(out.netPayable.toFixed(2)).toBe('0.30');
  });

  it('P15-U03: flags negative net payable explicitly', () => {
    const out = computeFinalSettlementTotals([
      { componentType: 'EARNING', code: 'SAL', label: 'Salary', amount: '5000.00' },
      { componentType: 'RECOVERY', code: 'LOAN', label: 'Loan', amount: '12000.00' },
    ]);
    expect(out.netPayable.toFixed(2)).toBe('-7000.00');
    expect(out.isNegativePayable).toBe(true);
  });

  it('P15-U04: excludes unauthorized/disputed items from authoritative totals', () => {
    const out = computeFinalSettlementTotals([
      { componentType: 'EARNING', code: 'SAL', label: 'Salary', amount: '20000.00' },
      { componentType: 'RECOVERY', code: 'DISP_ASSET', label: 'Disputed Laptop', amount: '50000.00', isAuthorized: false },
    ]);
    expect(out.totalEarnings.toFixed(2)).toBe('20000.00');
    expect(out.totalRecoveries.toFixed(2)).toBe('0.00');
    expect(out.netPayable.toFixed(2)).toBe('20000.00');
    expect(out.disputedItemsCount).toBe(1);
    expect(out.disputedTotal.toFixed(2)).toBe('50000.00');
  });

  it('P15-U05: handles empty components array safely', () => {
    const out = computeFinalSettlementTotals([]);
    expect(out.totalEarnings.toFixed(2)).toBe('0.00');
    expect(out.netPayable.toFixed(2)).toBe('0.00');
  });

  it('P15-U06: handles earnings-only settlement', () => {
    const out = computeFinalSettlementTotals([
      { componentType: 'EARNING', code: 'GRAT', label: 'Gratuity', amount: '75000.50' },
    ]);
    expect(out.netPayable.toFixed(2)).toBe('75000.50');
  });

  it('P15-U07: handles zero net payable (exact offset)', () => {
    const out = computeFinalSettlementTotals([
      { componentType: 'EARNING', code: 'SAL', label: 'Salary', amount: '10000.00' },
      { componentType: 'RECOVERY', code: 'ADV', label: 'Advance', amount: '10000.00' },
    ]);
    expect(out.netPayable.toFixed(2)).toBe('0.00');
    expect(out.isNegativePayable).toBe(false);
  });

  it('P15-U08: rounds fractional paise HALF_UP deterministically', () => {
    const out = computeFinalSettlementTotals([
      { componentType: 'EARNING', code: 'PRORATA', label: 'Prorata', amount: '1000.005' },
    ]);
    expect(out.totalEarnings.toFixed(2)).toBe('1000.01');
  });

  it('P15-U09: handles large monetary settlements cleanly without precision loss', () => {
    const out = computeFinalSettlementTotals([
      { componentType: 'EARNING', code: 'E1', label: 'Package', amount: '9999999.99' },
      { componentType: 'RECOVERY', code: 'R1', label: 'TDS', amount: '1234567.89' },
    ]);
    expect(out.netPayable.toFixed(2)).toBe('8765432.10');
  });

  it('P15-U10: report catalog exposes allowlisted unique report codes', () => {
    const codes = REPORT_CATALOG.map((r) => r.code);
    expect(codes.length).toBeGreaterThanOrEqual(20);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('P15-U11: report catalog marks financial reports with requiresFinance', () => {
    const payroll = REPORT_CATALOG.find((r) => r.code === 'payroll-summary');
    expect(payroll && 'requiresFinance' in payroll && payroll.requiresFinance).toBe(true);
  });

  it('P15-U12: report catalog includes employee-master, recruitment-funnel, exit-report', () => {
    const codes = new Set(REPORT_CATALOG.map((r) => r.code));
    expect(codes.has('employee-master')).toBe(true);
    expect(codes.has('recruitment-funnel')).toBe(true);
    expect(codes.has('exit-report')).toBe(true);
    expect(codes.has('final-settlement-report')).toBe(true);
  });

  it('P15-U13: generates Experience Letter PDF cleanly', async () => {
    const buf = await generateBrandedLetterPdf({
      organizationName: 'Synthetic Org',
      documentTitle: 'EXPERIENCE CERTIFICATE',
      referenceNumber: 'EXP-TEST-001',
      issueDate: '2026-12-29',
      recipientName: 'Synthetic Employee',
      paragraphs: ['Worked satisfactorily.'],
      isSample: true,
    });
    expect(buf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('P15-U14: generates Relieving Letter PDF cleanly', async () => {
    const buf = await generateBrandedLetterPdf({
      organizationName: 'Synthetic Org',
      documentTitle: 'RELIEVING LETTER',
      referenceNumber: 'REL-TEST-001',
      issueDate: '2026-12-29',
      recipientName: 'Synthetic Employee',
      paragraphs: ['Relieved cleanly.'],
      isSample: true,
    });
    expect(buf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('P15-U15: generates F&F Settlement PDF cleanly with rupee symbol', async () => {
    const buf = await generateBrandedLetterPdf({
      organizationName: 'Synthetic Org',
      documentTitle: 'FULL & FINAL SETTLEMENT STATEMENT',
      referenceNumber: 'FNF-TEST-001',
      issueDate: '2026-12-29',
      recipientName: 'Synthetic Employee',
      paragraphs: ['Summary below.'],
      keyValues: [{ label: 'Net Payable', value: '₹ 25000.00' }],
      isSample: true,
    });
    expect(buf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  for (let i = 16; i <= 25; i++) {
    it(`P15-U${i}: verifies additive precision invariant #${i}`, () => {
      const a = `${i * 123}.45`;
      const b = `${i * 10}.05`;
      const out = computeFinalSettlementTotals([
        { componentType: 'EARNING', code: 'E', label: 'E', amount: a },
        { componentType: 'RECOVERY', code: 'R', label: 'R', amount: b },
      ]);
      expect(out.netPayable.toFixed(2)).toBe((i * 113 + 0.4).toFixed(2));
    });
  }
});
