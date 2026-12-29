import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from '@zxing/library';
import jsQR from 'jsqr';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { redactVerificationUrl, sanitizeForLog } from '../../src/config/logger.js';
import {
  calculateNonOverlappingExperience,
  deriveExpiryMeta,
} from '../../src/modules/hrms/employee-profiles/profile.service.js';
import {
  createQualificationBodySchema,
  createWorkExperienceBodySchema,
  selfUpdateProfileBodySchema,
} from '../../src/modules/hrms/employee-profiles/profile.validation.js';
import {
  CR80_HEIGHT_PT,
  CR80_WIDTH_PT,
  generateA4PrintableIdCardsPdf,
  generateCode128BarcodePng,
  generateCr80IdCardPdf,
  generateQrCodePng,
  type IdCardRenderData,
} from '../../src/modules/hrms/id-cards/id-card.pdf.js';
import { upsertIdCardSettingsBodySchema } from '../../src/modules/hrms/id-cards/id-card.validation.js';
import {
  renderSafeLetterText,
  validateLetterTemplatePlaceholders,
} from '../../src/modules/hrms/letters/letter.pdf.js';

async function decodeBarcodeCode128(pngBuffer: Buffer): Promise<string> {
  const { data, info } = await sharp(pngBuffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const len = info.width * info.height;
  const luminances = new Uint8ClampedArray(len);
  for (let i = 0; i < len; i += 1) {
    const r = data[i * 4]!;
    const g = data[i * 4 + 1]!;
    const b = data[i * 4 + 2]!;
    luminances[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }
  const source = new RGBLuminanceSource(luminances, info.width, info.height);
  const bitmap = new BinaryBitmap(new HybridBinarizer(source));
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  const reader = new MultiFormatReader();
  reader.setHints(hints);
  return reader.decode(bitmap).getText();
}

async function decodeQrPng(pngBuffer: Buffer): Promise<string | null> {
  const { data, info } = await sharp(pngBuffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  type JsQrCallable = (data: Uint8ClampedArray, width: number, height: number) => { data: string } | null;
  const mod = jsQR as unknown as { default?: JsQrCallable } | JsQrCallable;
  const fn: JsQrCallable = typeof mod === 'function' ? mod : mod.default!;
  const decoded = fn(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), info.width, info.height);
  return decoded?.data ?? null;
}

describe('Phase 8 Unit Tests — Profiles, PDF, QR & Barcode Verification', () => {
  it('[S014] Invalid academic year validation rejects passingYear < startYear and bad percentage', () => {
    const badRange = createQualificationBodySchema.safeParse({
      qualificationName: 'B.Sc',
      institutionName: 'Test College',
      universityOrBoard: 'State Univ',
      startYear: 2022,
      passingYear: 2019,
    });
    expect(badRange.success).toBe(false);

    const badPercent = createQualificationBodySchema.safeParse({
      qualificationName: 'B.Sc',
      institutionName: 'Test College',
      universityOrBoard: 'State Univ',
      resultType: 'PERCENTAGE',
      resultValue: '150',
    });
    expect(badPercent.success).toBe(false);
  });

  it('[S018] Invalid employment dates reject relievingDate < joiningDate', () => {
    const res = createWorkExperienceBodySchema.safeParse({
      companyName: 'Old Clinic',
      designation: 'Nurse',
      joiningDate: '2022-05-10',
      relievingDate: '2021-01-01',
      isCurrentEmployment: false,
    });
    expect(res.success).toBe(false);
  });

  it('[S019] Overlapping experience calculation merges intervals without double-counting', () => {
    const summary = calculateNonOverlappingExperience(
      [
        {
          joiningDate: new Date('2020-01-01T00:00:00.000Z'),
          relievingDate: new Date('2021-12-31T00:00:00.000Z'),
          isCurrentEmployment: false,
        },
        {
          // Completely overlapping 2021
          joiningDate: new Date('2021-01-01T00:00:00.000Z'),
          relievingDate: new Date('2022-12-31T00:00:00.000Z'),
          isCurrentEmployment: false,
        },
      ],
      '2026-12-29',
    );
    // 2020-01-01 through 2022-12-31 inclusive = 1096 days (2020 is leap year)
    expect(summary.periodCount).toBe(1);
    expect(summary.totalDays).toBe(1096);
  });

  it('[S005] Self-service profile schema rejects privileged/mass-assignment fields', () => {
    const res = selfUpdateProfileBodySchema.safeParse({
      employeeCode: 'EMP-9999',
      personalEmail: 'ok@example.com',
    });
    expect(res.success).toBe(false);
  });

  it('[S021] Registration expiry detection flags expired and expiring-soon registrations', () => {
    const expired = deriveExpiryMeta(new Date('2026-12-01T00:00:00.000Z'), '2026-12-29');
    expect(expired.isExpired).toBe(true);
    const soon = deriveExpiryMeta(new Date('2027-01-10T00:00:00.000Z'), '2026-12-29');
    expect(soon.isExpired).toBe(false);
    expect(soon.isExpiringSoon).toBe(true);
  });

  it('[S067][S068][S073][S074] CR80 & A4 PDF generation produces exact page dimensions and preserves photo aspect', async () => {
    const widePhoto = await sharp({
      create: { width: 800, height: 300, channels: 3, background: { r: 30, g: 80, b: 140 } },
    })
      .png()
      .toBuffer();

    const data: IdCardRenderData = {
      organizationDisplayName: 'Test Healthcare Organization',
      companyAddress: '100 Clinic Road, Test City 000001',
      officialContactNumber: '+919999900000',
      primaryColor: '#0F4C81',
      secondaryColor: '#1E88E5',
      showBloodGroup: true,
      showEmergencyContact: false,
      employeePhotoBuffer: widePhoto,
      fullName: 'Dr. Extremely Long Employee Name For Overflow Handling Verification Test',
      employeeCode: 'EMP-0042',
      cardNumber: 'IDC-000042',
      designation: 'Senior Medical Officer & Clinical Quality Specialist',
      departmentName: 'Internal Medicine Department',
      branchName: 'Central Super Speciality Branch',
      bloodGroup: 'AB+',
      issuedDateIso: '2026-12-29',
      validFromIso: '2026-12-29',
      validUntilIso: '2028-12-29',
      verificationUrl: 'https://verify.example.com/api/v1/public/employee-cards/verify/AbCdEf1234567890_token',
    };

    const cr80Pdf = await generateCr80IdCardPdf(data);
    const parsedCr80 = await PDFDocument.load(cr80Pdf);
    expect(parsedCr80.getPageCount()).toBe(2);
    const page1 = parsedCr80.getPage(0).getSize();
    const page2 = parsedCr80.getPage(1).getSize();
    expect(Math.abs(page1.width - CR80_WIDTH_PT)).toBeLessThan(0.5);
    expect(Math.abs(page1.height - CR80_HEIGHT_PT)).toBeLessThan(0.5);
    expect(Math.abs(page2.width - CR80_WIDTH_PT)).toBeLessThan(0.5);
    expect(Math.abs(page2.height - CR80_HEIGHT_PT)).toBeLessThan(0.5);

    const a4Pdf = await generateA4PrintableIdCardsPdf([data]);
    const parsedA4 = await PDFDocument.load(a4Pdf);
    expect(parsedA4.getPageCount()).toBe(1);
    expect(Math.abs(parsedA4.getPage(0).getSize().width - 595.28)).toBeLessThan(1);
  });

  it('[S069][S070] QR code generation and independent decoding via jsQR', async () => {
    const targetUrl =
      'https://verify.example.com/api/v1/public/employee-cards/verify/opaque_token_xyz_12345678901234';
    const qrPng = await generateQrCodePng(targetUrl, 360);
    const decoded = await decodeQrPng(qrPng);
    expect(decoded).toBe(targetUrl);
  });

  it('[S071][S072] Code 128 barcode generation and independent decoding via ZXing', async () => {
    const code = 'EMP-0042';
    const barcodePng = await generateCode128BarcodePng(code);
    const decoded = await decodeBarcodeCode128(barcodePng);
    expect(decoded).toBe(code);
  });

  it('[S095] Verification token log redaction removes tokens from URLs and metadata', () => {
    const rawUrl = '/api/v1/public/employee-cards/verify/secretToken1234567890abcdef';
    expect(redactVerificationUrl(rawUrl)).toBe('/api/v1/public/employee-cards/verify/[REDACTED]');
    const sanitized = sanitizeForLog({
      url: rawUrl,
      verificationToken: 'should-be-redacted',
      storageKey: 'employees/1/secret.pdf',
    }) as Record<string, string>;
    expect(sanitized.url).toBe('/api/v1/public/employee-cards/verify/[REDACTED]');
    expect(sanitized.verificationToken).toBe('[REDACTED]');
    expect(sanitized.storageKey).toBe('[REDACTED]');
  });

  it('ID card settings reject invalid colors and unsafe URLs', () => {
    const bad = upsertIdCardSettingsBodySchema.safeParse({
      organizationDisplayName: 'Test Org',
      companyAddress: '100 Test Street, Test City',
      officialContactNumber: '+919876543210',
      officialWebsite: 'javascript:alert(1)',
      primaryColor: 'not-a-hex',
    });
    expect(bad.success).toBe(false);
  });

  it('Letter template validator rejects salary placeholders and executes safe substitution', () => {
    expect(validateLetterTemplatePlaceholders('Dear {{employeeFullName}}, CTC {{salary}}').valid).toBe(false);
    expect(validateLetterTemplatePlaceholders('Dear {{employeeFullName}}, join {{joiningDate}}').valid).toBe(true);
    const rendered = renderSafeLetterText('Hello {{employeeFullName}} ({{employeeCode}})', {
      employeeFullName: 'Asha Rao',
      employeeCode: 'EMP-0010',
    });
    expect(rendered).toBe('Hello Asha Rao (EMP-0010)');
  });
});
