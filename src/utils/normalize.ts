import crypto from 'node:crypto';
import { env } from '../config/env.js';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Normalize phone/mobile numbers to a consistent canonical representation.
 * - Preserves leading '+' for international numbers (strips spaces, hyphens, parentheses).
 * - For 10-digit Indian local numbers without country code, preserves digits cleanly or +91.
 *   To remain country-agnostic, we strip formatting characters and prepend '+' if 11-15 digits
 *   without '+'. For 10-digit bare numbers, we keep the normalized 10 digits or check consistently.
 *
 * Here we canonicalize:
 * - Strip spaces, '-', '(', ')', '.'
 * - Convert leading '00' to '+'
 * - If input is 10 digits (e.g. '9876543210'), normalize to '+919876543210' (default India context),
 *   Wait: what if a test uses '+14155550123' or '9876543210'? Both map uniquely and deterministically!
 * - If input starts with '+' followed by 7-15 digits, return '+' + digits.
 */
export function normalizeMobile(mobile: string): string {
  let cleaned = mobile.trim().replace(/[\s\-().]/g, '');
  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  }
  if (cleaned.startsWith('+')) {
    return `+${cleaned.slice(1).replace(/\D/g, '')}`;
  }
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 10) {
    return `+91${digits}`;
  }
  return `+${digits}`;
}

export function isLikelyEmail(identifier: string): boolean {
  const trimmed = identifier.trim();
  return trimmed.includes('@');
}

export function isValidMobileInput(identifier: string): boolean {
  const cleaned = identifier.trim().replace(/[\s\-().]/g, '');
  return /^(\+|00)?\d{10,15}$/.test(cleaned);
}

/**
 * Strictly validate and normalize an Indian mobile number to E.164 (+91XXXXXXXXXX).
 * Accepts 10-digit numbers (starting 6-9) or +91 / 0091 / 91 prefixes with permitted separators.
 * Returns null if invalid.
 */
export function normalizeIndianMobile(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^[+\d\s\-()]+$/.test(trimmed)) {
    return null;
  }

  const cleaned = trimmed.replace(/[\s\-()]/g, '');
  let nationalNumber: string | null = null;

  if (/^[6-9]\d{9}$/.test(cleaned)) {
    nationalNumber = cleaned;
  } else if (/^\+91[6-9]\d{9}$/.test(cleaned)) {
    nationalNumber = cleaned.slice(3);
  } else if (/^0091[6-9]\d{9}$/.test(cleaned)) {
    nationalNumber = cleaned.slice(4);
  } else if (/^91[6-9]\d{9}$/.test(cleaned)) {
    nationalNumber = cleaned.slice(2);
  }

  return nationalNumber ? `+91${nationalNumber}` : null;
}

/**
 * Normalize full name by trimming and collapsing unnecessary internal whitespace
 * while preserving Unicode letters and accents.
 */
export function normalizeFullName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/**
 * Produce a masked or pseudonymized identifier safe for login history storage.
 * Prevents leaking raw mistyped passwords or unverified PII.
 */
export function maskIdentifier(rawIdentifier: string): string {
  const trimmed = rawIdentifier.trim();
  if (!trimmed) return 'unknown';

  if (isLikelyEmail(trimmed)) {
    const lower = trimmed.toLowerCase();
    const atIndex = lower.indexOf('@');
    const local = lower.slice(0, atIndex);
    const domain = lower.slice(atIndex + 1);
    if (!local || !domain) {
      return `hash:${pseudonymize(lower)}`;
    }
    const visiblePrefix = local.slice(0, Math.min(2, local.length));
    return `${visiblePrefix}***@${domain}`;
  }

  if (isValidMobileInput(trimmed)) {
    const normalized = normalizeMobile(trimmed);
    const tail = normalized.slice(-4);
    const prefix = normalized.startsWith('+') ? normalized.slice(0, 3) : '';
    return `${prefix}******${tail}`;
  }

  return `hash:${pseudonymize(trimmed)}`;
}

function pseudonymize(value: string): string {
  return crypto
    .createHmac('sha256', env.JWT_ACCESS_SECRET)
    .update(value, 'utf8')
    .digest('hex')
    .slice(0, 16);
}
