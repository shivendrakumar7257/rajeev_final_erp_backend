import { describe, expect, it } from 'vitest';
import { computeLeaveYearKey } from '../../src/modules/hrms/leaves/leave-ledger.service.js';
import {
  buildCsvBuffer,
  dec,
  decAdd,
  decMax,
  decMin,
  decSub,
} from '../../src/modules/hrms/phase10/phase10.helpers.js';
import { buildPhase10NotificationEmail } from '../../src/services/email/templates/hrms-phase10.template.js';

describe('Phase 10 Unit Tests — Decimal Arithmetic, Leave Year, Export Safety & Email Templates', () => {
  it('performs exact decimal leave arithmetic without IEEE-754 drift', () => {
    const a = decAdd('0.1', '0.2');
    expect(a.toString()).toBe('0.3');
    expect(decSub('10.0', '3.5').toString()).toBe('6.5');
    expect(decSub('1.0', '0.3333').toString()).toBe('0.6667');
    expect(decMin('2.5', '1.25').toString()).toBe('1.25');
    expect(decMax('2.5', '1.25').toString()).toBe('2.5');
    expect(dec(null).toString()).toBe('0');
  });

  it('computes calendar year leave boundaries accurately', () => {
    const ly = computeLeaveYearKey('2027-06-15', 'CALENDAR_YEAR', 1, 1);
    expect(ly).toEqual({
      leaveYearKey: '2027',
      startIso: '2027-01-01',
      endIso: '2027-12-31',
      nextLeaveYearKey: '2028',
    });
  });

  it('computes financial year (April–March) leave boundaries accurately', () => {
    const jan = computeLeaveYearKey('2027-01-15', 'FINANCIAL_YEAR', 4, 1);
    expect(jan.leaveYearKey).toBe('FY2026-27');
    expect(jan.startIso).toBe('2026-04-01');
    expect(jan.endIso).toBe('2027-03-31');

    const apr = computeLeaveYearKey('2027-04-01', 'FINANCIAL_YEAR', 4, 1);
    expect(apr.leaveYearKey).toBe('FY2027-28');
    expect(apr.nextLeaveYearKey).toBe('FY2028-29');
  });

  it('computes custom leave-year boundaries accurately', () => {
    const ly = computeLeaveYearKey('2027-08-01', 'CUSTOM', 7, 1);
    expect(ly.leaveYearKey).toBe('FY2027-28');
    expect(ly.startIso).toBe('2027-07-01');
    expect(ly.endIso).toBe('2028-06-30');
  });

  it('sanitizes spreadsheet formula injection in CSV exports', () => {
    const buf = buildCsvBuffer(
      [
        { key: 'name', header: 'Name' },
        { key: 'note', header: 'Note' },
      ],
      [
        { name: '=SUM(A1:A2)', note: '+cmd|\' /C calc\'!A0' },
        { name: '@risk', note: '-1+1' },
      ],
    );
    const text = buf.toString('utf8');
    expect(text).toContain("'=SUM(A1:A2)");
    expect(text).toContain("'+cmd|");
    expect(text).toContain("'@risk");
    expect(text).toContain("'-1+1");
  });

  it('escapes HTML and includes privacy notice in Phase 10 notification emails', () => {
    const email = buildPhase10NotificationEmail({
      recipientName: 'Dr. <Test>',
      eventTitle: 'Leave Approved',
      summaryLine: 'Your leave request <script>alert(1)</script> was approved.',
      referenceId: 'req-123',
    });
    expect(email.subject).toContain('Leave Approved');
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;');
    expect(email.text).toContain('sensitive details');
  });
});
