import { describe, expect, it } from 'vitest';
import {
  ALL_PATIENT_CAPABILITIES,
  ALLOWED_PATIENT_STATUS_TRANSITIONS,
  calculatePatientAge,
  canonicalPairOrder,
  CLINICAL_PATIENT_CAPABILITIES,
  composePatientDisplayName,
  csvEscapeFormulaSafe,
  EXPLICIT_GRANT_ONLY_PATIENT_CAPABILITIES,
  formatUhid,
  generateNumericOtp,
  generateOpaqueVerificationToken,
  hashOpaqueToken,
  hashOtpValue,
  hmacBlindIndex,
  isMinorPatient,
  isValidPostalCode,
  maskEmail,
  maskIdentifierValue,
  maskPhoneNumber,
  nameSimilarityScore,
  normalizeEmail,
  normalizePersonName,
  normalizePhoneNumber,
  timingSafeEqualHex,
} from '../../src/modules/patient-management/patient.constants.js';
import { patientMessaging } from '../../src/modules/patient-management/patient-notifications/patient-events.service.js';
import { patientPortalOwnershipContract } from '../../src/modules/patient-management/patient-integrations/website-portal.contracts.js';

describe('Phase 17 Patient Management — Unit Tests', () => {
  it('defines all 35 granular patient capabilities without duplicates', () => {
    expect(ALL_PATIENT_CAPABILITIES.length).toBe(35);
    expect(new Set(ALL_PATIENT_CAPABILITIES).size).toBe(35);
  });

  it('classifies all clinical/PHI capabilities as explicit-grant-only', () => {
    for (const cap of CLINICAL_PATIENT_CAPABILITIES) {
      expect(EXPLICIT_GRANT_ONLY_PATIENT_CAPABILITIES.has(cap)).toBe(true);
    }
    expect(CLINICAL_PATIENT_CAPABILITIES.has('PATIENT_MEDICAL_HISTORY_READ')).toBe(true);
    expect(CLINICAL_PATIENT_CAPABILITIES.has('PATIENT_ALLERGY_READ')).toBe(true);
    expect(CLINICAL_PATIENT_CAPABILITIES.has('PATIENT_TIMELINE_READ')).toBe(true);
    expect(CLINICAL_PATIENT_CAPABILITIES.has('PATIENT_SENSITIVE_DATA_READ')).toBe(true);
  });

  it('enforces valid lifecycle status transitions and keeps MERGED terminal', () => {
    expect(ALLOWED_PATIENT_STATUS_TRANSITIONS.PROVISIONAL.has('ACTIVE')).toBe(true);
    expect(ALLOWED_PATIENT_STATUS_TRANSITIONS.ACTIVE.has('ARCHIVED')).toBe(true);
    expect(ALLOWED_PATIENT_STATUS_TRANSITIONS.ARCHIVED.has('ACTIVE')).toBe(true);
    expect(ALLOWED_PATIENT_STATUS_TRANSITIONS.MERGED.size).toBe(0);
  });

  describe('Phone, email, and name normalization', () => {
    it('normalizes 10-digit Indian mobiles, +91 formats, leading 0, and rejects invalid', () => {
      expect(normalizePhoneNumber('9876543210')).toBe('+919876543210');
      expect(normalizePhoneNumber('+91 98765-43210')).toBe('+919876543210');
      expect(normalizePhoneNumber('09876543210')).toBe('+919876543210');
      expect(normalizePhoneNumber('919876543210')).toBe('+919876543210');
      expect(normalizePhoneNumber('+1 (415) 555-2671')).toBe('+14155552671');
      expect(normalizePhoneNumber('123')).toBeNull();
      expect(normalizePhoneNumber('')).toBeNull();
    });

    it('normalizes emails and person names', () => {
      expect(normalizeEmail('  Rahul@Example.COM ')).toBe('rahul@example.com');
      expect(normalizeEmail('')).toBeNull();
      expect(normalizePersonName('  Rahul   Kumar  ')).toBe('rahul kumar');
      expect(composePatientDisplayName({ title: 'Mr.', firstName: 'Rahul', lastName: 'Kumar' })).toBe('Mr. Rahul Kumar');
    });
  });

  describe('Privacy masking helpers', () => {
    it('masks phones, emails, and identity numbers safely', () => {
      expect(maskPhoneNumber('+919876543221')).toContain('XXXXXX21');
      expect(maskPhoneNumber(null)).toBeNull();
      expect(maskEmail('rahul@example.com')).toBe('ra***@example.com');
      expect(maskIdentifierValue('123456789012')).toBe('XXXXXXXX9012');
    });
  });

  describe('Dynamic age calculation & minor detection', () => {
    it('calculates exact age from DOB and never invents DOB for approximate age', () => {
      const dob = new Date(Date.UTC(new Date().getUTCFullYear() - 30, 0, 1));
      const res = calculatePatientAge({ dateOfBirth: dob });
      expect(res.isApproximate).toBe(false);
      expect(res.ageYears).toBeGreaterThanOrEqual(29);
      expect(res.ageYears).toBeLessThanOrEqual(30);

      const approx = calculatePatientAge({
        approximateAge: 10,
        ageRecordedAt: new Date(),
      });
      expect(approx.isApproximate).toBe(true);
      expect(approx.ageYears).toBe(10);
      expect(isMinorPatient({ approximateAge: 10, ageRecordedAt: new Date() }, 18)).toBe(true);
      expect(isMinorPatient({ approximateAge: 25, ageRecordedAt: new Date() }, 18)).toBe(false);
      expect(isMinorPatient({ dateOfBirth: null, approximateAge: null })).toBe(false);
    });
  });

  describe('UHID formatting & similarity scoring', () => {
    it('formats yearly and continuous UHIDs cleanly', () => {
      expect(formatUhid('drw', 1, 6, 2026)).toBe('DRW-2026-000001');
      expect(formatUhid('DRW', 42, 6, 2026)).toBe('DRW-2026-000042');
      expect(formatUhid('PAT', 7, 5, null)).toBe('PAT-00007');
    });

    it('computes bigram Dice similarity for duplicate detection', () => {
      expect(nameSimilarityScore('Rahul Kumar', 'rahul  kumar')).toBe(1);
      expect(nameSimilarityScore('Rahul Kumar', 'Rahul Kumr')).toBeGreaterThan(0.8);
      expect(nameSimilarityScore('Rahul Kumar', 'Aarav Kumar')).toBeLessThan(0.75);
      expect(nameSimilarityScore('Rahul Kumar', 'Priya Sharma')).toBeLessThan(0.4);
    });

    it('orders duplicate pairs deterministically', () => {
      expect(canonicalPairOrder('b', 'a')).toEqual(['a', 'b']);
      expect(canonicalPairOrder('a', 'b')).toEqual(['a', 'b']);
    });
  });

  describe('OTP hashing, blind index & opaque token verification', () => {
    it('generates 6-digit OTPs and verifies HMAC hashes in constant time bound to purpose/contact', () => {
      const otp = generateNumericOtp(6);
      expect(otp).toMatch(/^\d{6}$/);
      const secret = 'test_hmac_secret_1234567890_abcdef_ghijkl';
      const h1 = hashOtpValue('123456', 'ch-1', '+919876543210', 'MOBILE_VERIFY', secret);
      const h2 = hashOtpValue('123456', 'ch-1', '+919876543210', 'MOBILE_VERIFY', secret);
      const hWrongPurpose = hashOtpValue('123456', 'ch-1', '+919876543210', 'CONTACT_CHANGE', secret);
      const hWrongOtp = hashOtpValue('654321', 'ch-1', '+919876543210', 'MOBILE_VERIFY', secret);
      expect(timingSafeEqualHex(h1, h2)).toBe(true);
      expect(timingSafeEqualHex(h1, hWrongPurpose)).toBe(false);
      expect(timingSafeEqualHex(h1, hWrongOtp)).toBe(false);
      expect(hmacBlindIndex('ABC', secret, 'id:PAN')).not.toBe(hmacBlindIndex('ABC', secret, 'id:PASSPORT'));
    });

    it('generates unique opaque verification tokens without exposing plaintext in hash', () => {
      const t1 = generateOpaqueVerificationToken();
      const t2 = generateOpaqueVerificationToken();
      expect(t1.token).not.toBe(t2.token);
      expect(hashOpaqueToken(t1.token)).toBe(t1.hash);
      expect(t1.hash).not.toContain(t1.token);
    });
  });

  describe('Postal validation, CSV formula injection & fail-closed external providers', () => {
    it('validates Indian 6-digit pincodes and international postal codes', () => {
      expect(isValidPostalCode('110001', 'India')).toBe(true);
      expect(isValidPostalCode('012345', 'India')).toBe(false);
      expect(isValidPostalCode('SW1A 1AA', 'UK')).toBe(true);
    });

    it('neutralizes spreadsheet formula injection in CSV exports', () => {
      expect(csvEscapeFormulaSafe('=CMD|calc')).toBe("'=CMD|calc");
      expect(csvEscapeFormulaSafe('+1+1')).toBe("'+1+1");
      expect(csvEscapeFormulaSafe('@SUM(A1)')).toBe("'@SUM(A1)");
      expect(csvEscapeFormulaSafe('Normal, Name')).toBe('"Normal, Name"');
    });

    it('keeps unconfigured SMS/WhatsApp providers honestly fail-closed', async () => {
      patientMessaging.reset();
      const sms = await patientMessaging.sms.sendMessage({ recipient: '+919876543210', templateCode: 'T', bodyText: 'hi' });
      const wa = await patientMessaging.whatsapp.sendMessage({ recipient: '+919876543210', templateCode: 'T', bodyText: 'hi' });
      expect(sms.delivered).toBe(false);
      expect(sms.providerStatus).toBe('PROVIDER_UNAVAILABLE');
      expect(wa.delivered).toBe(false);
      expect(wa.providerStatus).toBe('PROVIDER_UNAVAILABLE');
    });

    it('declares future patient portal auth boundary honestly', () => {
      expect(patientPortalOwnershipContract.isPortalAuthImplemented).toBe(false);
      expect(patientPortalOwnershipContract.ownershipBoundary).toBe('PATIENT_IDENTITY_SEPARATED_FROM_CREDENTIALS');
    });
  });
});
