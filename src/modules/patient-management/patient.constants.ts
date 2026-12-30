import crypto from 'node:crypto';
import type { PatientCapability, PatientStatus } from '@prisma/client';
import { DateTime } from 'luxon';
import {
  formatDateOnly,
  isPgErrorCode,
  isPrismaUniqueError,
  isValidIanaTimezone,
  isValidIsoCalendarDate,
  normalizeComparisonKey,
  normalizeDisplayName,
  parseIsoDateOnly,
  sanitizeDownloadFilename,
  UUID_REGEX,
} from '../hrms/hrms.constants.js';
import {
  addDaysIso,
  buildPagination,
  csvEscapeFormulaSafe,
  getTodayIsoDateInTimezone,
  isPgCheckError,
} from '../doctor-management/doctor.constants.js';

export {
  addDaysIso,
  buildPagination,
  csvEscapeFormulaSafe,
  formatDateOnly,
  getTodayIsoDateInTimezone,
  isPgCheckError,
  isPgErrorCode,
  isPrismaUniqueError,
  isValidIanaTimezone,
  isValidIsoCalendarDate,
  normalizeComparisonKey,
  normalizeDisplayName,
  parseIsoDateOnly,
  sanitizeDownloadFilename,
  UUID_REGEX,
};

export const DEFAULT_PATIENT_TIMEZONE = 'Asia/Kolkata';
export const DEFAULT_UHID_PREFIX = 'DRW';
export const DEFAULT_UHID_PADDING = 6;
export const DEFAULT_MINOR_AGE_THRESHOLD = 18;

export const ALL_PATIENT_CAPABILITIES: readonly PatientCapability[] = [
  'PATIENT_REGISTER',
  'PATIENT_READ',
  'PATIENT_UPDATE',
  'PATIENT_ARCHIVE',
  'PATIENT_RESTORE',
  'PATIENT_SEARCH',
  'PATIENT_CONTACT_UPDATE',
  'PATIENT_CONTACT_VERIFY',
  'PATIENT_IDENTITY_VERIFY',
  'PATIENT_BRANCH_ACCESS',
  'PATIENT_FAMILY_MANAGE',
  'PATIENT_GUARDIAN_MANAGE',
  'PATIENT_DOCUMENT_UPLOAD',
  'PATIENT_DOCUMENT_READ',
  'PATIENT_DOCUMENT_VERIFY',
  'PATIENT_DOCUMENT_ARCHIVE',
  'PATIENT_MEDICAL_HISTORY_READ',
  'PATIENT_MEDICAL_HISTORY_WRITE',
  'PATIENT_ALLERGY_READ',
  'PATIENT_ALLERGY_WRITE',
  'PATIENT_CONSENT_CREATE',
  'PATIENT_CONSENT_REVOKE',
  'PATIENT_CONSENT_READ',
  'PATIENT_TIMELINE_READ',
  'PATIENT_ID_CARD_GENERATE',
  'PATIENT_ID_CARD_REISSUE',
  'PATIENT_DUPLICATE_REVIEW',
  'PATIENT_MERGE_REQUEST',
  'PATIENT_MERGE_APPROVE',
  'PATIENT_IMPORT',
  'PATIENT_EXPORT',
  'PATIENT_REPORT_VIEW',
  'PATIENT_REPORT_EXPORT',
  'PATIENT_SENSITIVE_DATA_READ',
  'PATIENT_AUDIT_READ',
] as const;

/**
 * Capabilities holding clinical/sensitive PHI.
 * Default-deny: NEVER implicitly inherited by Admins, HR, Accountants, Receptionists, or Module HEADs.
 * Even Super Admin requires explicit grant for direct clinical reads/writes.
 */
export const CLINICAL_PATIENT_CAPABILITIES: ReadonlySet<PatientCapability> = new Set([
  'PATIENT_MEDICAL_HISTORY_READ',
  'PATIENT_MEDICAL_HISTORY_WRITE',
  'PATIENT_ALLERGY_READ',
  'PATIENT_ALLERGY_WRITE',
  'PATIENT_TIMELINE_READ',
  'PATIENT_SENSITIVE_DATA_READ',
]);

/**
 * Capabilities that Admins cannot implicitly inherit (require explicit grant).
 */
export const EXPLICIT_GRANT_ONLY_PATIENT_CAPABILITIES: ReadonlySet<PatientCapability> = new Set([
  ...CLINICAL_PATIENT_CAPABILITIES,
  'PATIENT_IDENTITY_VERIFY',
  'PATIENT_DOCUMENT_VERIFY',
  'PATIENT_DOCUMENT_ARCHIVE',
  'PATIENT_MERGE_APPROVE',
  'PATIENT_IMPORT',
  'PATIENT_EXPORT',
  'PATIENT_REPORT_EXPORT',
  'PATIENT_AUDIT_READ',
  'PATIENT_ARCHIVE',
  'PATIENT_RESTORE',
]);

/**
 * Status transitions allowed for patient lifecycle.
 */
export const ALLOWED_PATIENT_STATUS_TRANSITIONS: Record<PatientStatus, ReadonlySet<PatientStatus>> = {
  PROVISIONAL: new Set(['ACTIVE', 'ARCHIVED', 'MERGED', 'DECEASED']),
  ACTIVE: new Set(['INACTIVE', 'ARCHIVED', 'MERGED', 'DECEASED']),
  INACTIVE: new Set(['ACTIVE', 'ARCHIVED', 'MERGED', 'DECEASED']),
  ARCHIVED: new Set(['ACTIVE', 'MERGED']),
  MERGED: new Set([]), // Terminal alias — never reactivated directly
  DECEASED: new Set(['ACTIVE']), // Only via controlled authorized correction with reason
};

export function normalizePhoneNumber(raw: string | null | undefined, defaultCountryCode = '+91'): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  if (trimmed.startsWith('+')) {
    return `+${digits}`;
  }
  if (digits.length === 10 && defaultCountryCode === '+91') {
    return `+91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0') && defaultCountryCode === '+91') {
    return `+91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91') && defaultCountryCode === '+91') {
    return `+${digits}`;
  }
  const ccDigits = defaultCountryCode.replace(/\D/g, '');
  return ccDigits ? `+${ccDigits}${digits}` : `+${digits}`;
}

export function normalizeEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizePersonName(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^a-z0-9\s.'-]/g, '');
}

export function composePatientDisplayName(parts: {
  title?: string | null;
  firstName: string;
  middleName?: string | null;
  lastName?: string | null;
}): string {
  return [parts.title, parts.firstName, parts.middleName, parts.lastName]
    .map((p) => (p ?? '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ');
}

export function maskPhoneNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 4) return 'XXXX';
  const last2 = digits.slice(-2);
  const first2 = digits.slice(0, 2);
  const cc = raw.trim().startsWith('+') ? `+${digits.slice(0, Math.max(2, digits.length - 10))} ` : '';
  const localFirst2 = digits.length >= 10 ? digits.slice(-10, -8) : first2;
  return `${cc}${localFirst2}XXXXXX${last2}`;
}

export function maskEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const at = trimmed.indexOf('@');
  if (at <= 0) return '***';
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

export function maskIdentifierValue(raw: string): string {
  const clean = raw.replace(/\s+/g, '');
  if (clean.length <= 4) return 'XXXX';
  return `${'X'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}

/**
 * Dynamically calculate current age from exact Date of Birth, OR return explicitly recorded
 * approximate age adjusted by elapsed whole years since ageRecordedAt.
 * Never fabricates a date of birth.
 */
export function calculatePatientAge(patient: {
  dateOfBirth?: Date | null;
  approximateAge?: number | null;
  ageRecordedAt?: Date | null;
}): { ageYears: number | null; isApproximate: boolean } {
  const nowUtc = DateTime.utc();
  if (patient.dateOfBirth) {
    const dob = DateTime.fromJSDate(patient.dateOfBirth, { zone: 'UTC' });
    const diffYears = nowUtc.diff(dob, 'years').years;
    return { ageYears: Math.max(0, Math.floor(diffYears)), isApproximate: false };
  }
  if (patient.approximateAge !== null && patient.approximateAge !== undefined) {
    if (patient.ageRecordedAt) {
      const ref = DateTime.fromJSDate(patient.ageRecordedAt, { zone: 'UTC' });
      const elapsed = Math.max(0, Math.floor(nowUtc.diff(ref, 'years').years));
      return { ageYears: patient.approximateAge + elapsed, isApproximate: true };
    }
    return { ageYears: patient.approximateAge, isApproximate: true };
  }
  return { ageYears: null, isApproximate: false };
}

export function isMinorPatient(
  patient: { dateOfBirth?: Date | null; approximateAge?: number | null; ageRecordedAt?: Date | null },
  thresholdYears = DEFAULT_MINOR_AGE_THRESHOLD,
): boolean {
  const { ageYears } = calculatePatientAge(patient);
  if (ageYears === null) return false;
  return ageYears < thresholdYears;
}

export function formatUhid(
  prefix: string,
  seq: number,
  padding: number,
  year: number | null,
): string {
  const cleanPrefix = prefix.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '') || DEFAULT_UHID_PREFIX;
  const numPart = String(seq).padStart(Math.max(4, Math.min(12, padding)), '0');
  if (year !== null) {
    return `${cleanPrefix}-${year}-${numPart}`;
  }
  return `${cleanPrefix}-${numPart}`;
}

export function hmacBlindIndex(value: string, secret: string, namespace: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${namespace}:${value}`)
    .digest('hex');
}

export function generateNumericOtp(digits = 6): string {
  const min = 10 ** (digits - 1);
  const max = 10 ** digits;
  return String(crypto.randomInt(min, max));
}

export function hashOtpValue(
  otp: string,
  challengeId: string,
  normalizedContact: string,
  purpose: string,
  secret: string,
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`patient-otp:v1:${challengeId}:${purpose}:${normalizedContact}:${otp}`)
    .digest('hex');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

export function hashOpaqueToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateOpaqueVerificationToken(): { token: string; hash: string; hint: string } {
  const token = crypto.randomBytes(24).toString('base64url');
  return {
    token,
    hash: hashOpaqueToken(token),
    hint: token.slice(-6),
  };
}

/**
 * Simple bigram Dice coefficient similarity for normalized person names (0..1).
 */
export function nameSimilarityScore(a: string, b: string): number {
  const s1 = normalizePersonName(a).replace(/\s+/g, '');
  const s2 = normalizePersonName(b).replace(/\s+/g, '');
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) return 0;

  const bigrams = new Map<string, number>();
  for (let i = 0; i < s1.length - 1; i++) {
    const bg = s1.slice(i, i + 2);
    bigrams.set(bg, (bigrams.get(bg) ?? 0) + 1);
  }
  let intersection = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const bg = s2.slice(i, i + 2);
    const count = bigrams.get(bg) ?? 0;
    if (count > 0) {
      bigrams.set(bg, count - 1);
      intersection++;
    }
  }
  return (2 * intersection) / (s1.length + s2.length - 2);
}

export function canonicalPairOrder(idA: string, idB: string): [string, string] {
  return idA < idB ? [idA, idB] : [idB, idA];
}

export function isValidPostalCode(postalCode: string, country = 'India'): boolean {
  const clean = postalCode.trim();
  if (!clean) return false;
  if (country.trim().toLowerCase() === 'india') {
    return /^[1-9]\d{5}$/.test(clean);
  }
  return /^[A-Za-z0-9\s-]{3,16}$/.test(clean);
}
