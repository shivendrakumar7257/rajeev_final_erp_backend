import { describe, expect, it } from 'vitest';
import {
  ALL_LAB_CAPABILITIES,
  ALLOWED_LAB_ORDER_TRANSITIONS,
  ALLOWED_LAB_REPORT_TRANSITIONS,
  csvCell,
  formatMoney,
  isValidIsoCalendarDate,
} from '../../src/modules/laboratory-management/lab.constants.js';
import { ROLE_DEFAULT_READ_WRITE } from '../../src/modules/laboratory-management/lab-access/lab-access.service.js';
import { validateLabReportBuffer } from '../../src/modules/laboratory-management/lab-reports/lab-report-upload.js';
import {
  generateLabOrderLabelPdf,
  generateLabSummaryReportPdf,
} from '../../src/modules/laboratory-management/lab-reports/lab-pdf.service.js';

describe('Phase 22 — Laboratory Management Unit Tests', () => {
  it('defines all 23 granular laboratory capabilities', () => {
    expect(ALL_LAB_CAPABILITIES).toHaveLength(23);
    expect(ALL_LAB_CAPABILITIES).toContain('LAB_REPORT_APPROVE');
    expect(ALL_LAB_CAPABILITIES).toContain('LAB_REPORT_RELEASE');
    expect(ALL_LAB_CAPABILITIES).toContain('LAB_REPORT_CORRECT');
    expect(ALL_LAB_CAPABILITIES).toContain('LAB_EXTERNAL_PARTNER_MANAGE');
  });

  it('enforces separation of duties: LAB_ADMIN & LAB_TECHNICIAN lack clinical signing rights by default', () => {
    expect(ROLE_DEFAULT_READ_WRITE.LAB_ADMIN.LAB_REPORT_APPROVE).toBeUndefined();
    expect(ROLE_DEFAULT_READ_WRITE.LAB_TECHNICIAN.LAB_REPORT_APPROVE).toBeUndefined();
    expect(ROLE_DEFAULT_READ_WRITE.LAB_COORDINATOR.LAB_REPORT_APPROVE).toBeUndefined();
    expect(ROLE_DEFAULT_READ_WRITE.PATHOLOGIST.LAB_REPORT_APPROVE).toEqual({ read: true, write: true });
    expect(ROLE_DEFAULT_READ_WRITE.AUTHORIZED_REVIEWER.LAB_REPORT_APPROVE).toEqual({ read: true, write: true });
  });

  it('enforces strict lab order and report state machine transitions', () => {
    expect(ALLOWED_LAB_ORDER_TRANSITIONS.REGISTERED.has('CONFIRMED')).toBe(true);
    expect(ALLOWED_LAB_ORDER_TRANSITIONS.REGISTERED.has('RELEASED')).toBe(false);
    expect(ALLOWED_LAB_ORDER_TRANSITIONS.CANCELLED.size).toBe(0);

    expect(ALLOWED_LAB_REPORT_TRANSITIONS.DRAFT.has('SUBMITTED')).toBe(true);
    expect(ALLOWED_LAB_REPORT_TRANSITIONS.DRAFT.has('RELEASED')).toBe(false);
    expect(ALLOWED_LAB_REPORT_TRANSITIONS.REJECTED.has('RELEASED')).toBe(false);
    expect(ALLOWED_LAB_REPORT_TRANSITIONS.APPROVED.has('RELEASED')).toBe(true);
    expect(ALLOWED_LAB_REPORT_TRANSITIONS.RELEASED.has('SUPERSEDED')).toBe(true);
    expect(ALLOWED_LAB_REPORT_TRANSITIONS.RELEASED.has('WITHDRAWN')).toBe(true);
    expect(ALLOWED_LAB_REPORT_TRANSITIONS.SUPERSEDED.size).toBe(0);
    expect(ALLOWED_LAB_REPORT_TRANSITIONS.WITHDRAWN.size).toBe(0);
  });

  it('validates dates, money precision, and formula-injection-safe CSV escaping', () => {
    expect(isValidIsoCalendarDate('2026-12-30')).toBe(true);
    expect(isValidIsoCalendarDate('2026-02-30')).toBe(false);
    expect(formatMoney('400')).toBe('400.00');
    expect(formatMoney(1800.456)).toBe('1800.46');
    expect(csvCell('=SUM(A1:A2)')).toBe('"\'=SUM(A1:A2)"');
    expect(csvCell('CBC "Full"')).toBe('"CBC ""Full"""');
  });

  it('validates PDF magic bytes and rejects unsupported/empty files', async () => {
    const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
    const res = await validateLabReportBuffer(validPdf, 1024 * 1024);
    expect(res.mimeType).toBe('application/pdf');
    await expect(validateLabReportBuffer(Buffer.alloc(0), 1024)).rejects.toThrow();
    await expect(validateLabReportBuffer(Buffer.from('<html>not a pdf</html>'), 1024)).rejects.toThrow();
  });

  it('generates administrative order label PDF and summary report PDF buffers', async () => {
    const labelPdf = await generateLabOrderLabelPdf({
      organizationName: "Dr. Rajeev's Abhi Healthcare",
      branchName: 'Delhi Central',
      orderNumber: 'LAB-2026-000001',
      uhid: 'UHID-2026-000001',
      patientName: 'Test Patient',
      bookingSource: 'WALK_IN',
      priority: 'ROUTINE',
      createdAt: '2026-12-30T10:00:00.000Z',
      itemNames: ['CBC', 'Thyroid Profile'],
    });
    expect(labelPdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const summaryPdf = await generateLabSummaryReportPdf({
      title: 'Daily Order Report',
      organizationName: "Dr. Rajeev's Abhi Healthcare",
      generatedAt: '2026-12-30T10:00:00.000Z',
      rows: [{ label: 'Total Orders', value: '5' }],
    });
    expect(summaryPdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });
});
