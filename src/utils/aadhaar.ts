import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { ApiError } from './apiError.js';

/**
 * Verhoeff dihedral group D5 multiplication table (used by UIDAI Aadhaar checksum).
 */
const VERHOEFF_MULTIPLY: ReadonlyArray<ReadonlyArray<number>> = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];

/**
 * Verhoeff permutation table.
 */
const VERHOEFF_PERMUTATION: ReadonlyArray<ReadonlyArray<number>> = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

/**
 * Verify a Verhoeff checksum on a string of ASCII digits.
 * Note: Local format and checksum validation does NOT perform official UIDAI verification.
 */
export function verifyVerhoeffChecksum(digits: string): boolean {
  if (!/^\d+$/.test(digits)) {
    return false;
  }

  let check = 0;
  for (let i = 0; i < digits.length; i += 1) {
    const digit = digits.charCodeAt(digits.length - 1 - i) - 48;
    const permRow = VERHOEFF_PERMUTATION[i % 8];
    const permDigit = permRow?.[digit];
    const multRow = VERHOEFF_MULTIPLY[check];
    const nextCheck = permDigit !== undefined ? multRow?.[permDigit] : undefined;
    if (nextCheck === undefined) {
      return false;
    }
    check = nextCheck;
  }

  return check === 0;
}

/**
 * Remove permitted separators (spaces and hyphens) from raw Aadhaar input.
 * Rejects any unexpected characters.
 */
export function cleanAadhaarInput(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^[0-9\s-]+$/.test(trimmed)) {
    return null;
  }
  const digits = trimmed.replace(/[\s-]/g, '');
  if (digits.length !== 12) {
    return null;
  }
  return digits;
}

/**
 * Validate Aadhaar number format (12 digits, first digit 2-9) and Verhoeff checksum.
 * Returns normalized 12-digit string transiently, or null if invalid.
 * Never claims official UIDAI identity verification.
 */
export function validateAadhaarNumber(raw: string): string | null {
  const digits = cleanAadhaarInput(raw);
  if (!digits) {
    return null;
  }
  if (!/^[2-9]\d{11}$/.test(digits)) {
    return null;
  }
  if (!verifyVerhoeffChecksum(digits)) {
    return null;
  }
  return digits;
}

/**
 * Format only the stored last 4 digits as "XXXX XXXX 1234".
 */
export function maskAadhaarLastFour(lastFour: string): string {
  if (!/^\d{4}$/.test(lastFour)) {
    return 'XXXX XXXX XXXX';
  }
  return `XXXX XXXX ${lastFour}`;
}

/**
 * Generate a keyed HMAC-SHA256 fingerprint for organization-scoped duplicate detection.
 * Uses the dedicated AADHAAR_HMAC_SECRET (never JWT_ACCESS_SECRET or an unkeyed hash).
 */
export function computeAadhaarFingerprint(cleanedDigits: string): string {
  const secret = process.env.AADHAAR_HMAC_SECRET || env.AADHAAR_HMAC_SECRET;
  if (!secret || secret.length < 32) {
    throw ApiError.internal(
      'AADHAAR_HMAC_SECRET is not configured. Please set a dedicated secret before processing Aadhaar numbers.',
      'CONFIGURATION_ERROR',
    );
  }
  if (secret === env.JWT_ACCESS_SECRET) {
    throw ApiError.internal(
      'AADHAAR_HMAC_SECRET must be distinct from JWT_ACCESS_SECRET.',
      'CONFIGURATION_ERROR',
    );
  }
  if (!/^\d{12}$/.test(cleanedDigits)) {
    throw ApiError.validation([
      { field: 'aadhaarNumber', message: 'Invalid Aadhaar number format' },
    ]);
  }

  return crypto
    .createHmac('sha256', secret)
    .update(`aadhaar:v1:${cleanedDigits}`, 'utf8')
    .digest('hex');
}
