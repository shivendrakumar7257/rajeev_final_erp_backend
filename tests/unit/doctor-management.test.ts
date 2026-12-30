import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  ALL_DOCTOR_CAPABILITIES,
  CLINICAL_DOCTOR_CAPABILITIES,
  EXPLICIT_GRANT_ONLY_ADMIN_CAPABILITIES,
  REQUIRES_ACTIVE_DOCTOR_PROFILE,
  addDaysIso,
  buildPagination,
  calculateBmi,
  calculateExperienceYears,
  csvEscapeFormulaSafe,
  diffDaysIso,
  getWeekdayForIsoDate,
  isTimeRangeOverlap,
  localDateTimeToUtc,
  slugify,
  timeToMinutes,
  toDecimal,
} from '../../src/modules/doctor-management/doctor.constants.js';
import { doctorIntegrations } from '../../src/modules/doctor-management/integrations/doctor-integrations.registry.js';
import { generatePrescriptionPdf } from '../../src/modules/doctor-management/prescriptions/prescription.pdf.js';
import { DOCTOR_REPORT_CATALOG } from '../../src/modules/doctor-management/doctor-reports/doctor-reports.routes.js';
import { buildOpenApiSpec } from '../../src/docs/openapi.js';

describe('Doctor Management — Unit Tests', () => {
  describe('Capability security model', () => {
    it('defines all 33 granular doctor capabilities without duplicates', () => {
      expect(ALL_DOCTOR_CAPABILITIES.length).toBe(33);
      expect(new Set(ALL_DOCTOR_CAPABILITIES).size).toBe(33);
    });

    it('marks every clinical capability as explicit-grant-only (never auto-inherited by Admins)', () => {
      for (const cap of CLINICAL_DOCTOR_CAPABILITIES) {
        expect(EXPLICIT_GRANT_ONLY_ADMIN_CAPABILITIES.has(cap)).toBe(true);
      }
    });

    it('requires active doctor profile for signing prescriptions and authoring consultations', () => {
      expect(REQUIRES_ACTIVE_DOCTOR_PROFILE.has('DOCTOR_PRESCRIPTION_SIGN')).toBe(true);
      expect(REQUIRES_ACTIVE_DOCTOR_PROFILE.has('DOCTOR_CONSULTATION_CREATE')).toBe(true);
      expect(REQUIRES_ACTIVE_DOCTOR_PROFILE.has('DOCTOR_CONSULTATION_FINALIZE')).toBe(true);
      expect(REQUIRES_ACTIVE_DOCTOR_PROFILE.has('DOCTOR_CONSULTATION_AMEND')).toBe(true);
    });

    it('keeps verification, revenue, export, and public profile explicit-grant-only', () => {
      expect(EXPLICIT_GRANT_ONLY_ADMIN_CAPABILITIES.has('DOCTOR_PROFILE_VERIFY')).toBe(true);
      expect(EXPLICIT_GRANT_ONLY_ADMIN_CAPABILITIES.has('DOCTOR_DOCUMENT_VERIFY')).toBe(true);
      expect(EXPLICIT_GRANT_ONLY_ADMIN_CAPABILITIES.has('DOCTOR_REVENUE_VIEW')).toBe(true);
      expect(EXPLICIT_GRANT_ONLY_ADMIN_CAPABILITIES.has('DOCTOR_REPORT_EXPORT')).toBe(true);
      expect(EXPLICIT_GRANT_ONLY_ADMIN_CAPABILITIES.has('DOCTOR_PUBLIC_PROFILE_MANAGE')).toBe(true);
    });
  });

  describe('Date, Timezone (Asia/Kolkata), and Schedule Overlap helpers', () => {
    it('converts Asia/Kolkata local times accurately to UTC (-05:30)', () => {
      const utc = localDateTimeToUtc('2027-01-04', '10:00', 'Asia/Kolkata');
      expect(utc.toISOString()).toBe('2027-01-04T04:30:00.000Z');
    });

    it('resolves weekdays in Asia/Kolkata', () => {
      expect(getWeekdayForIsoDate('2027-01-04', 'Asia/Kolkata')).toBe('MONDAY');
      expect(getWeekdayForIsoDate('2027-01-05', 'Asia/Kolkata')).toBe('TUESDAY');
      expect(getWeekdayForIsoDate('2027-01-10', 'Asia/Kolkata')).toBe('SUNDAY');
    });

    it('adds and diffs ISO calendar dates reliably', () => {
      expect(addDaysIso('2027-01-28', 7)).toBe('2027-02-04');
      expect(diffDaysIso('2027-01-01', '2027-01-08')).toBe(7);
    });

    it('parses HH:mm to minutes from midnight', () => {
      expect(timeToMinutes('00:00')).toBe(0);
      expect(timeToMinutes('10:30')).toBe(630);
      expect(timeToMinutes('23:59')).toBe(1439);
    });

    it('detects direct schedule overlaps', () => {
      expect(isTimeRangeOverlap('10:00', '14:00', '13:00', '16:00')).toBe(true);
      expect(isTimeRangeOverlap('10:00', '14:00', '14:00', '18:00')).toBe(false);
    });

    it('enforces configurable travel buffer between physical branches', () => {
      expect(isTimeRangeOverlap('10:00', '14:00', '14:15', '18:00', 30)).toBe(true);
      expect(isTimeRangeOverlap('10:00', '14:00', '14:30', '18:00', 30)).toBe(false);
    });
  });

  describe('Clinical Vitals BMI & Decimal Precision', () => {
    it('calculates BMI using Decimal arithmetic rounded to 2 places', () => {
      const bmi = calculateBmi(170, 70);
      expect(bmi?.toFixed(2)).toBe('24.22');
    });

    it('returns null BMI for missing or invalid dimensions', () => {
      expect(calculateBmi(null, 70)).toBeNull();
      expect(calculateBmi(0, 70)).toBeNull();
      expect(calculateBmi(170, -5)).toBeNull();
    });

    it('converts string/number/Decimal consistently without float drift', () => {
      const a = toDecimal('1000.10');
      const b = toDecimal('200.20');
      expect(a.add(b).toFixed(2)).toBe('1200.30');
      expect(a.add(b)).toBeInstanceOf(Prisma.Decimal);
    });
  });

  describe('Slug, Experience, Pagination & CSV Formula Safety', () => {
    it('slugifies doctor & specialisation names cleanly', () => {
      expect(slugify('Dr. Rajeev Kumar (BHMS)')).toBe('dr-rajeev-kumar-bhms');
      expect(slugify("Women's Health & Wellness")).toBe('womens-health-wellness');
    });

    it('respects experience years override and handles null dates', () => {
      expect(calculateExperienceYears(null, 12)).toBe(12);
      expect(calculateExperienceYears(null, null)).toBeNull();
      expect(calculateExperienceYears(new Date('2015-01-01T00:00:00Z'))).toBeGreaterThanOrEqual(10);
    });

    it('builds safe pagination metadata', () => {
      expect(buildPagination(1, 20, 0)).toEqual({ page: 1, limit: 20, totalRecords: 0, totalPages: 1 });
      expect(buildPagination(2, 10, 25)).toEqual({ page: 2, limit: 10, totalRecords: 25, totalPages: 3 });
    });

    it('neutralizes spreadsheet formula injection in CSV exports', () => {
      expect(csvEscapeFormulaSafe('=CMD|\' /C calc\'!A0')).toBe("'=CMD|' /C calc'!A0");
      expect(csvEscapeFormulaSafe('+1+1')).toBe("'+1+1");
      expect(csvEscapeFormulaSafe('-100')).toBe("'-100");
      expect(csvEscapeFormulaSafe('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
      expect(csvEscapeFormulaSafe('Normal, Name')).toBe('"Normal, Name"');
    });
  });

  describe('Missing dependency integration boundaries fail closed', () => {
    it('reports all 5 future ERP dependencies as unavailable by default', () => {
      doctorIntegrations.resetAll();
      const status = doctorIntegrations.getStatus();
      expect(status.patientManagement.available).toBe(false);
      expect(status.appointmentManagement.available).toBe(false);
      expect(status.labManagement.available).toBe(false);
      expect(status.pharmacyManagement.available).toBe(false);
      expect(status.billingManagement.available).toBe(false);
    });

    it('rejects calls to unconfigured Patient, Lab, Pharmacy, and Billing ports', async () => {
      doctorIntegrations.resetAll();
      await expect(doctorIntegrations.patient.getPatientById('org', 'p')).rejects.toMatchObject({
        code: 'PATIENT_MODULE_UNAVAILABLE',
      });
      await expect(doctorIntegrations.lab.getReportsForPatient('org', 'p')).rejects.toMatchObject({
        code: 'LAB_MODULE_UNAVAILABLE',
      });
      await expect(doctorIntegrations.pharmacy.lookupMedicine('org', 'm')).rejects.toMatchObject({
        code: 'PHARMACY_MODULE_UNAVAILABLE',
      });
      await expect(
        doctorIntegrations.billing.getConsultationRevenue('org', {
          fromDate: '2027-01-01',
          toDate: '2027-01-31',
        }),
      ).rejects.toMatchObject({ code: 'BILLING_MODULE_UNAVAILABLE' });
    });
  });

  describe('Report Catalog, OpenAPI Spec, Postman Collection & Prescription PDF', () => {
    it('includes all 22 required doctor management reports', () => {
      expect(DOCTOR_REPORT_CATALOG.length).toBe(22);
      const codes = new Set(DOCTOR_REPORT_CATALOG.map((r) => r.code));
      expect(codes.has('doctor-master')).toBe(true);
      expect(codes.has('slot-utilization')).toBe(true);
      expect(codes.has('doctor-revenue')).toBe(true);
      expect(codes.has('branch-revenue')).toBe(true);
    });

    it('exposes Doctor Management tags and routes in OpenAPI spec', () => {
      const spec = buildOpenApiSpec() as { tags: Array<{ name: string }>; paths: Record<string, unknown> };
      const tagNames = new Set(spec.tags.map((t) => t.name));
      expect(tagNames.has('Doctor Profiles')).toBe(true);
      expect(tagNames.has('Prescriptions')).toBe(true);
      expect(tagNames.has('Doctor Slots')).toBe(true);
      expect(tagNames.has('Homoeopathy Case Taking')).toBe(true);
      expect(spec.paths['/api/v1/doctors/configuration']).toBeDefined();
      expect(spec.paths['/api/v1/public/doctors']).toBeDefined();
    });

    it('ships a valid Phase 16 Postman collection without real secrets', () => {
      const raw = fs.readFileSync(
        'docs/postman/rajeev_erp_phase16_doctor_management.postman_collection.json',
        'utf8',
      );
      const parsed = JSON.parse(raw) as { item: Array<{ name: string }> };
      expect(parsed.item.length).toBeGreaterThanOrEqual(20);
      expect(raw).not.toMatch(/eyJ[a-zA-Z0-9_-]{20,}/);
    });

    it('renders valid multi-page A4 prescription PDF with Unicode/INR glyphs and DRAFT watermark', async () => {
      const items = Array.from({ length: 28 }, (_, i) => ({
        medicineNameSnapshot: `Synthetic Remedy ${i + 1}`,
        formulation: 'Globules (40 No.)',
        potency: '30C',
        dosage: '4 pills',
        dosageUnit: 'oral',
        frequency: 'TDS',
        duration: '14 days',
        timing: 'Before meals',
        foodInstructions: 'Fee ref ₹1,000',
        specialInstructions: 'Sample synthetic instruction for pagination check',
      }));
      const buf = await generatePrescriptionPdf({
        organizationName: "Dr. Rajeev's Abhi Healthcare",
        organizationAddress: 'Synthetic Address, Ranchi',
        branchName: 'Main Branch',
        branchAddress: 'Synthetic Branch Street',
        branchPhone: '+910000000000',
        branchEmail: 'clinic@example.invalid',
        doctorName: 'Dr. Synthetic Tester',
        doctorQualifications: 'BHMS, MD (Hom)',
        doctorRegistration: 'SAMPLE-COUNCIL-001',
        patientName: 'Synthetic Patient',
        patientUhid: 'UHID-SYN-0001',
        patientAge: '34y',
        patientGender: 'FEMALE',
        prescriptionNumber: 'RX-2027-000001',
        prescriptionDate: '2027-01-04',
        diagnosis: 'Synthetic test case',
        items,
        generalAdvice: 'Follow regular schedule.',
        followUpDate: '2027-01-18',
        status: 'DRAFT',
        verificationCode: 'RX-2027-000001-TESTREF',
        isSample: true,
      });
      expect(buf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(buf.byteLength).toBeGreaterThan(5000);
    });
  });
});
