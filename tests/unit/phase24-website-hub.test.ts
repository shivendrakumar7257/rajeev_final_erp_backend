import { describe, expect, it } from 'vitest';
import {
  ALLOWED_FEATURES_BY_TYPE,
  assertFeaturesAllowedForType,
  computeAttributeKey,
  csvEscapeFormulaSafe,
  normalizeDomain,
  normalizeWebsiteCode,
  resolveDateRange,
  sanitizeRichTextHtml,
  slugify,
  validateSafeExternalUrl,
} from '../../src/modules/website-hub/website-hub.constants.js';
import {
  calculateCourseExpiry,
  computeBoundedSignedUrlTtl,
  isEnrolmentCurrentlyActive,
} from '../../src/modules/wellness-academy/academy-validity.js';
import { generateAccessToken, verifyAccessToken } from '../../src/utils/token.js';
import { generateStoreAccessToken, verifyStoreAccessToken } from '../../src/modules/medicine-store/store-auth.service.js';
import { generateAcademyAccessToken, verifyAcademyAccessToken } from '../../src/modules/wellness-academy/academy-auth.service.js';
import { generatePortalAccessToken, verifyPortalAccessToken } from '../../src/modules/patient-portal/portal-security/portal-token.js';

describe('Phase 24 Unit — Website Hub Foundations & Security', () => {
  it('normalizes domains consistently across schemes, paths, ports, and trailing dots', () => {
    expect(normalizeDomain('https://DrRajeevClinic.com/about?ref=1#top')).toBe('drrajeevclinic.com');
    expect(normalizeDomain('http://WWW.AUTISMAWARENESS.IN:8080/')).toBe('www.autismawareness.in');
    expect(normalizeDomain('autoimmunedisorder.com.')).toBe('autoimmunedisorder.com');
    expect(() => normalizeDomain('not a domain!!')).toThrow();
  });

  it('normalizes website codes and slugs safely', () => {
    expect(normalizeWebsiteCode('drw-clinic')).toBe('DRW-CLINIC');
    expect(normalizeWebsiteCode(' drw academy! ')).toBe('DRWACADEMY');
    expect(slugify('Introduction to Homoeopathy — Part 1!')).toBe('introduction-to-homoeopathy-part-1');
  });

  it('enforces strict feature restrictions per website type', () => {
    expect(ALLOWED_FEATURES_BY_TYPE.AWARENESS).toEqual(['BLOG', 'GALLERY']);
    expect(() => assertFeaturesAllowedForType('AWARENESS', ['BLOG', 'GALLERY'])).not.toThrow();
    expect(() => assertFeaturesAllowedForType('AWARENESS', ['EVENT'])).toThrow();
    expect(() => assertFeaturesAllowedForType('AWARENESS', ['ORDER'])).toThrow();
    expect(() => assertFeaturesAllowedForType('CLINIC', ['STUDENT'])).toThrow();
    expect(() => assertFeaturesAllowedForType('MEDICINE_STORE', ['BLOG'])).toThrow();
    expect(() => assertFeaturesAllowedForType('WELLNESS_ACADEMY', ['PRODUCT'])).toThrow();
  });

  it('sanitizes rich text HTML against XSS, scripts, event handlers, and javascript URIs', () => {
    const dirty = '<p onclick="alert(1)">Hello</p><script>evil()</script><a href="javascript:steal()">Click</a><iframe src="https://evil.example"></iframe>';
    const clean = sanitizeRichTextHtml(dirty);
    expect(clean).toContain('<p>Hello</p>');
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('javascript:');
    expect(clean).not.toContain('<iframe');
  });

  it('validates external URLs and rejects unsafe schemes', () => {
    expect(validateSafeExternalUrl('https://drrajeevclinic.com/map')).toBe('https://drrajeevclinic.com/map');
    expect(validateSafeExternalUrl('')).toBeNull();
    expect(() => validateSafeExternalUrl('javascript:alert(1)')).toThrow();
    expect(() => validateSafeExternalUrl('file:///etc/passwd')).toThrow();
  });

  it('escapes CSV formula injection vectors', () => {
    expect(csvEscapeFormulaSafe('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(csvEscapeFormulaSafe('+cmd|calc')).toBe("'+cmd|calc");
    expect(csvEscapeFormulaSafe('Hello, "World"')).toBe('"Hello, ""World"""');
  });

  it('computes deterministic canonical variant attribute keys', () => {
    expect(computeAttributeKey({ Size: '100ml', Form: 'Drops' })).toBe(
      computeAttributeKey({ form: 'drops', size: '100ml' }),
    );
  });

  it('resolves dashboard date presets including Indian financial year', () => {
    const fy = resolveDateRange('CURRENT_FINANCIAL_YEAR');
    expect(fy.label).toBe('CURRENT_FINANCIAL_YEAR');
    expect(fy.end.getTime()).toBeGreaterThan(fy.start.getTime());
    const today = resolveDateRange('TODAY');
    expect(today.label).toBe('TODAY');
    expect(() => resolveDateRange('CUSTOM', '2027-05-10', '2027-05-01')).toThrow();
  });
});

describe('Phase 24 Unit — Wellness Academy Course Validity (Luxon)', () => {
  it('calculates fixed DAY validity accurately', () => {
    const start = new Date('2027-01-10T05:00:00.000Z'); // 10:30 AM IST
    const exp = calculateCourseExpiry(start, 'DAYS', 365, 'Asia/Kolkata')!;
    expect(exp.toISOString()).toBe('2028-01-10T05:00:00.000Z');
  });

  it('calculates calendar MONTH validity with month-end clamping (non-leap & leap year)', () => {
    const jan31NonLeap = new Date('2027-01-31T05:00:00.000Z'); // 10:30 AM IST
    const expNonLeap = calculateCourseExpiry(jan31NonLeap, 'MONTHS', 1, 'Asia/Kolkata')!;
    expect(expNonLeap.toISOString()).toBe('2027-02-28T05:00:00.000Z');

    const jan31Leap = new Date('2024-01-31T05:00:00.000Z');
    const expLeap = calculateCourseExpiry(jan31Leap, 'MONTHS', 1, 'Asia/Kolkata')!;
    expect(expLeap.toISOString()).toBe('2024-02-29T05:00:00.000Z');
  });

  it('calculates calendar YEAR validity across leap day', () => {
    const feb29 = new Date('2024-02-29T05:00:00.000Z');
    const exp = calculateCourseExpiry(feb29, 'YEARS', 1, 'Asia/Kolkata')!;
    expect(exp.toISOString()).toBe('2025-02-28T05:00:00.000Z');
  });

  it('returns null expiry for LIFETIME validity', () => {
    expect(calculateCourseExpiry(new Date(), 'LIFETIME', 0)).toBeNull();
  });

  it('enforces exact timestamp access cutoff & bounds signed URL TTL', () => {
    const expiresAt = new Date('2027-06-01T10:00:00.000Z');
    expect(isEnrolmentCurrentlyActive('ACTIVE', expiresAt, new Date('2027-06-01T09:59:59.999Z'))).toBe(true);
    expect(isEnrolmentCurrentlyActive('ACTIVE', expiresAt, new Date('2027-06-01T10:00:00.000Z'))).toBe(false);
    expect(isEnrolmentCurrentlyActive('REVOKED', expiresAt, new Date('2027-05-01T00:00:00.000Z'))).toBe(false);
    expect(isEnrolmentCurrentlyActive('ACTIVE', null, new Date('2099-01-01T00:00:00.000Z'))).toBe(true);

    expect(computeBoundedSignedUrlTtl(300, new Date('2027-06-01T10:01:00.000Z'), new Date('2027-06-01T10:00:00.000Z'))).toBe(60);
    expect(computeBoundedSignedUrlTtl(300, expiresAt, new Date('2027-06-01T10:00:01.000Z'))).toBe(0);
  });
});

describe('Phase 24 Unit — Cross-Realm JWT Audience & Signing Key Isolation', () => {
  it('strictly rejects ERP, Store, Academy, and Patient Portal tokens across each other', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const sid = '22222222-2222-4222-8222-222222222222';
    const org = '33333333-3333-4333-8333-333333333333';
    const wid = '44444444-4444-4444-8444-444444444444';

    const erpTok = generateAccessToken({ userId: id, sessionId: sid }).token;
    const storeTok = generateStoreAccessToken({ customerId: id, sessionId: sid, organizationId: org, websiteId: wid }).token;
    const academyTok = generateAcademyAccessToken({ studentId: id, sessionId: sid, organizationId: org, websiteId: wid }).token;
    const portalTok = generatePortalAccessToken({ accountId: id, sessionId: sid, organizationId: org }).token;

    // Self-verification succeeds
    expect(verifyAccessToken(erpTok).sub).toBe(id);
    expect(verifyStoreAccessToken(storeTok).typ).toBe('medicine_store');
    expect(verifyAcademyAccessToken(academyTok).typ).toBe('wellness_academy');
    expect(verifyPortalAccessToken(portalTok).typ).toBe('patient_portal');

    // Cross-verification MUST fail in every direction
    expect(() => verifyAccessToken(storeTok)).toThrow();
    expect(() => verifyAccessToken(academyTok)).toThrow();
    expect(() => verifyAccessToken(portalTok)).toThrow();

    expect(() => verifyStoreAccessToken(erpTok)).toThrow();
    expect(() => verifyStoreAccessToken(academyTok)).toThrow();
    expect(() => verifyStoreAccessToken(portalTok)).toThrow();

    expect(() => verifyAcademyAccessToken(erpTok)).toThrow();
    expect(() => verifyAcademyAccessToken(storeTok)).toThrow();
    expect(() => verifyAcademyAccessToken(portalTok)).toThrow();

    expect(() => verifyPortalAccessToken(storeTok)).toThrow();
    expect(() => verifyPortalAccessToken(academyTok)).toThrow();
  });
});
