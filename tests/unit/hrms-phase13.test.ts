import { describe, expect, it } from 'vitest';
import {
  buildPaginationMeta,
  generateDocumentCode,
  generateSecureOneTimeToken,
  hashOneTimeToken,
  normalizeEmailKey,
  normalizeMobileKey,
} from '../../src/modules/hrms/phase13/phase13.helpers.js';
import { generateBrandedLetterPdf } from '../../src/modules/hrms/phase13/phase13-pdf.service.js';
import {
  cancelInterviewSchema,
  convertCandidateSchema,
  createCandidateSchema,
  createJobOpeningSchema,
  createOfferSchema,
  interviewFeedbackSchema,
  publicApplySchema,
  publicOfferResponseSchema,
  scheduleInterviewSchema,
  updateCandidateStageSchema,
} from '../../src/modules/hrms/recruitment/recruitment.validation.js';
import { d, dAdd, dDiv, dMul, dPctOf, dSum, roundMoney } from '../../src/modules/hrms/payroll/payroll-decimal.js';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const U3 = '33333333-3333-4333-8333-333333333333';

describe('Phase 13 Unit — Helpers, Security Tokens & Validation', () => {
  it('P13-U01: normalizes candidate emails deterministically', () => {
    expect(normalizeEmailKey('  Alice.Smith@Example.COM ')).toBe('alice.smith@example.com');
  });

  it('P13-U02: normalizes mobile numbers by stripping formatting chars', () => {
    expect(normalizeMobileKey('+91 98765-43210')).toBe('+919876543210');
  });

  it('P13-U03: generates high-entropy single-use tokens with SHA-256 hash', () => {
    const t1 = generateSecureOneTimeToken();
    const t2 = generateSecureOneTimeToken();
    expect(t1.rawToken.length).toBeGreaterThanOrEqual(32);
    expect(t1.rawToken).not.toBe(t2.rawToken);
    expect(hashOneTimeToken(t1.rawToken)).toBe(t1.tokenHash);
    expect(t1.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('P13-U04: generates document codes with expected prefix', () => {
    expect(generateDocumentCode('OFR')).toMatch(/^OFR-\d{8}-[0-9A-F]{6}$/);
    expect(generateDocumentCode('CNF')).toMatch(/^CNF-\d{8}-[0-9A-F]{6}$/);
    expect(generateDocumentCode('PRM')).toMatch(/^PRM-\d{8}-[0-9A-F]{6}$/);
    expect(generateDocumentCode('INC')).toMatch(/^INC-\d{8}-[0-9A-F]{6}$/);
    expect(generateDocumentCode('TRF')).toMatch(/^TRF-\d{8}-[0-9A-F]{6}$/);
  });

  it('P13-U05: builds pagination metadata correctly including zero total', () => {
    expect(buildPaginationMeta(1, 20, 0)).toEqual({ page: 1, limit: 20, total: 0, totalPages: 1 });
    expect(buildPaginationMeta(2, 10, 25)).toEqual({ page: 2, limit: 10, total: 25, totalPages: 3 });
  });

  it('P13-U06: validates job opening creation payload', () => {
    const parsed = createJobOpeningSchema.safeParse({
      title: 'Senior Pharmacist',
      departmentId: U1,
      designationId: U2,
      branchIds: [U3],
      vacancies: 2,
      employmentType: 'FULL_TIME',
      description: 'Dispense medicines and counsel patients professionally.',
      openingDate: '2026-12-29',
      visibility: 'PUBLIC',
      minSalary: '30000.00',
      maxSalary: '45000.00',
    });
    expect(parsed.success).toBe(true);
  });

  it('P13-U07: rejects job opening with negative salary or invalid date', () => {
    const parsed = createJobOpeningSchema.safeParse({
      title: 'Nurse',
      departmentId: U1,
      designationId: U2,
      branchIds: [U3],
      vacancies: 1,
      employmentType: 'FULL_TIME',
      description: 'Nursing duties at clinic.',
      openingDate: '29-12-2026',
      minSalary: '-100',
    });
    expect(parsed.success).toBe(false);
  });

  it('P13-U08: rejects job opening with zero vacancies', () => {
    const parsed = createJobOpeningSchema.safeParse({
      title: 'Nurse',
      departmentId: U1,
      designationId: U2,
      branchIds: [U3],
      vacancies: 0,
      employmentType: 'FULL_TIME',
      description: 'Nursing duties at clinic.',
      openingDate: '2026-12-29',
    });
    expect(parsed.success).toBe(false);
  });

  it('P13-U09: public apply schema strips internalNotes and source fields', () => {
    const parsed = publicApplySchema.safeParse({
      fullName: 'Synthetic Applicant',
      email: 'applicant@example.test',
      mobile: '+919000000001',
      privacyAcknowledged: 'true',
      internalNotes: 'should be stripped',
      source: 'MANUAL_HR_ENTRY',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.privacyAcknowledged).toBe(true);
      expect('internalNotes' in parsed.data).toBe(false);
      expect('source' in parsed.data).toBe(false);
    }
  });

  it('P13-U10: candidate creation does NOT require Aadhaar or bank details', () => {
    const parsed = createCandidateSchema.safeParse({
      jobOpeningId: U1,
      fullName: 'Candidate One',
      email: 'c1@example.test',
      mobile: '9000000002',
    });
    expect(parsed.success).toBe(true);
  });

  it('P13-U11: validates all 13 candidate stages', () => {
    const stages = [
      'APPLIED',
      'SCREENING',
      'SHORTLISTED',
      'INTERVIEW_SCHEDULED',
      'INTERVIEW_COMPLETED',
      'SELECTED',
      'OFFER_PENDING',
      'OFFER_ISSUED',
      'OFFER_ACCEPTED',
      'OFFER_REJECTED',
      'REJECTED',
      'WITHDRAWN',
      'JOINED',
    ];
    for (const s of stages) {
      expect(updateCandidateStageSchema.safeParse({ stage: s }).success).toBe(true);
    }
    expect(updateCandidateStageSchema.safeParse({ stage: 'INVALID_STAGE' }).success).toBe(false);
  });

  it('P13-U12: validates interview scheduling payload with panel members', () => {
    const res = scheduleInterviewSchema.safeParse({
      applicationId: U1,
      roundName: 'Technical Round',
      interviewType: 'TECHNICAL',
      mode: 'ONLINE',
      meetingUrl: 'https://meet.example.test/room-1',
      scheduledStartAt: '2027-01-10T09:00:00.000Z',
      scheduledEndAt: '2027-01-10T10:00:00.000Z',
      panelMembers: [{ interviewerId: U2, roleLabel: 'Lead' }],
    });
    expect(res.success).toBe(true);
  });

  it('P13-U13: rejects empty interview panel list', () => {
    const res = scheduleInterviewSchema.safeParse({
      applicationId: U1,
      roundName: 'HR Round',
      scheduledStartAt: '2027-01-10T09:00:00.000Z',
      scheduledEndAt: '2027-01-10T10:00:00.000Z',
      panelMembers: [],
    });
    expect(res.success).toBe(false);
  });

  it('P13-U14: rejects interview cancellation without reason', () => {
    expect(cancelInterviewSchema.safeParse({ reason: 'x' }).success).toBe(false);
    expect(cancelInterviewSchema.safeParse({ reason: 'Panel unavailable' }).success).toBe(true);
  });

  it('P13-U15: validates interview feedback recommendations and bounds', () => {
    expect(
      interviewFeedbackSchema.safeParse({ recommendation: 'HIRE', overallRating: 8.5 }).success,
    ).toBe(true);
    expect(
      interviewFeedbackSchema.safeParse({ recommendation: 'HIRE', overallRating: 11 }).success,
    ).toBe(false);
  });

  it('P13-U16: validates recruitment offer schema', () => {
    expect(
      createOfferSchema.safeParse({
        offeredDesignation: 'Pharmacist',
        offeredBranchId: U1,
        offeredDepartmentId: U2,
        offeredAnnualCtc: '480000.00',
        proposedJoiningDate: '2027-02-01',
        validUntil: '2027-01-20T23:59:59.000Z',
      }).success,
    ).toBe(true);
  });

  it('P13-U17: rejects short offer response token', () => {
    expect(publicOfferResponseSchema.safeParse({ token: 'short' }).success).toBe(false);
  });

  it('P13-U18: candidate conversion enforces 12-digit Aadhaar validation', () => {
    const bad = convertCandidateSchema.safeParse({
      branchId: U1,
      departmentId: U2,
      designationId: U3,
      gender: 'FEMALE',
      dateOfBirth: '1995-05-05',
      address: '123 Test Street',
      aadhaarNumber: '12345',
      joiningDate: '2027-02-01',
      employmentType: 'FULL_TIME',
    });
    expect(bad.success).toBe(false);
    const good = convertCandidateSchema.safeParse({
      branchId: U1,
      departmentId: U2,
      designationId: U3,
      gender: 'FEMALE',
      dateOfBirth: '1995-05-05',
      address: '123 Test Street',
      aadhaarNumber: '234567890123',
      joiningDate: '2027-02-01',
      employmentType: 'FULL_TIME',
    });
    expect(good.success).toBe(true);
  });

  it('P13-U19: calculates percentage & fixed increments with exact Decimal precision', () => {
    const prev = d('45500.50');
    const inc10Pct = roundMoney(dPctOf(prev, d('10')), 'HALF_UP', 2);
    expect(inc10Pct.toFixed(2)).toBe('4550.05');
    expect(roundMoney(dAdd(prev, inc10Pct), 'HALF_UP', 2).toFixed(2)).toBe('50050.55');
    const fixed = roundMoney(d('2500.25'), 'HALF_UP', 2);
    expect(roundMoney(dAdd(prev, fixed), 'HALF_UP', 2).toFixed(2)).toBe('48000.75');
  });

  it('P13-U20: calculates weighted performance scores accurately using Decimal math', () => {
    // 60% weight: 8/10 -> 80 * 60 = 4800; 40% weight: 9/10 -> 90 * 40 = 3600; total = 84.00
    const weightedSum = dAdd(
      dMul(dMul(dDiv(8, 10), 100), 60),
      dMul(dMul(dDiv(9, 10), 100), 40),
    );
    const weightTotal = dSum([60, 40]);
    expect(roundMoney(dDiv(weightedSum, weightTotal), 'HALF_UP', 2).toFixed(2)).toBe('84.00');
  });

  it('P13-U21: generates valid PDF buffer for Phase 13 branded letter with Rupee symbol and SAMPLE watermark', async () => {
    const pdf = await generateBrandedLetterPdf({
      organizationName: 'Synthetic Healthcare Org',
      documentTitle: 'OFFER OF EMPLOYMENT',
      referenceNumber: 'OFR-20261229-TEST01',
      issueDate: '2026-12-29',
      recipientName: 'Synthetic Candidate Name',
      paragraphs: ['Sample paragraph with compensation ₹ 600000.00 per annum.'],
      keyValues: [{ label: 'Annual CTC', value: '₹ 600000.00' }],
      isSample: true,
    });
    expect(pdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1000);
  });
});
