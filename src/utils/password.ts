import crypto from 'node:crypto';
import argon2 from 'argon2';
import { ARGON2_OPTIONS, PASSWORD_POLICY } from '../config/security.js';

/**
 * Local screening list of commonly breached / weak passwords and substrings.
 * Checked without trimming the original password so passphrases with spaces remain valid.
 */
const COMMON_PASSWORDS = new Set([
  'password1234567',
  'password12345678',
  '123456789012345',
  '1234567890123456',
  'qwertyuiopasdfg',
  'qwerty123456789',
  'admin1234567890',
  'welcome12345678',
  'letmein12345678',
  'changeme1234567',
  'superadmin12345',
  'healthcare12345',
  'rajeeverp123456',
  'aaaaaaaaaaaaaaa',
  '000000000000000',
  '111111111111111',
  'iloveyou1234567',
  'passwordpassword',
  'abcdefghijklmnop',
  'trustno1trustno1',
  'masterpassword1',
  'p@ssw0rd1234567',
  'qwertyuiop12345',
  'asdfghjkl123456',
  'zxcvbnm12345678',
]);

const WEAK_SEQUENCES = ['0123456789', '1234567890', 'abcdefghij', 'qwertyuiop', 'asdfghjkl'];

// Lazy-initialized dummy Argon2id hash to keep response timing uniform for unknown accounts.
let dummyHashPromise: Promise<string> | null = null;

function getDummyHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = argon2.hash(
      'dummy-timing-equalization-placeholder-never-matches-real-password',
      {
        type: argon2.argon2id,
        memoryCost: ARGON2_OPTIONS.memoryCost,
        timeCost: ARGON2_OPTIONS.timeCost,
        parallelism: ARGON2_OPTIONS.parallelism,
      },
    );
  }
  return dummyHashPromise;
}

export function validatePasswordStrength(password: string): string | null {
  // Never trim passwords: spaces and Unicode characters are allowed in passphrases.
  if (password.length < PASSWORD_POLICY.MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_POLICY.MIN_LENGTH} characters long`;
  }
  if (password.length > PASSWORD_POLICY.MAX_LENGTH) {
    return `Password must not exceed ${PASSWORD_POLICY.MAX_LENGTH} characters`;
  }

  const normalized = password.toLowerCase();
  const compact = normalized.replace(/\s+/g, '');

  if (COMMON_PASSWORDS.has(normalized) || COMMON_PASSWORDS.has(compact)) {
    return 'Password is too common. Please choose a stronger passphrase';
  }

  // Reject passwords consisting of only a single repeated character (e.g., "aaaaaaaaaaaaaaa")
  if (new Set(compact).size < 4) {
    return 'Password does not have sufficient character variety';
  }

  // Reject passwords containing long well-known keyboard/numeric sequences
  // unless surrounded by substantial additional entropy
  if (
    compact.length <= 20 &&
    WEAK_SEQUENCES.some((seq) => compact.includes(seq))
  ) {
    return 'Password contains an easily guessed sequence';
  }

  return null;
}

export async function hashPassword(plainPassword: string): Promise<string> {
  return argon2.hash(plainPassword, {
    type: argon2.argon2id,
    memoryCost: ARGON2_OPTIONS.memoryCost,
    timeCost: ARGON2_OPTIONS.timeCost,
    parallelism: ARGON2_OPTIONS.parallelism,
  });
}

export async function verifyPassword(hash: string, plainPassword: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plainPassword);
  } catch {
    return false;
  }
}

export async function verifyDummyPassword(plainPassword: string): Promise<void> {
  try {
    const dummyHash = await getDummyHash();
    await argon2.verify(dummyHash, plainPassword);
  } catch {
    // Intentionally swallow error; always returns false semantically
  }
}

const TEMP_PW_UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const TEMP_PW_LOWER = 'abcdefghijkmnopqrstuvwxyz';
const TEMP_PW_DIGITS = '23456789';
const TEMP_PW_SYMBOLS = '!@#$%^&*()-_=+[]{}';
const TEMP_PW_ALL = `${TEMP_PW_UPPER}${TEMP_PW_LOWER}${TEMP_PW_DIGITS}${TEMP_PW_SYMBOLS}`;

function pickRandomChar(alphabet: string): string {
  const index = crypto.randomInt(0, alphabet.length);
  return alphabet.charAt(index);
}

/**
 * Generate a cryptographically secure random temporary password using Node.js crypto.
 * Minimum 20 characters, includes uppercase, lowercase, digits, and symbols,
 * and satisfies the centralized password strength policy.
 */
export function generateTemporaryPassword(length = 24): string {
  const effectiveLength = Math.max(20, Math.min(length, PASSWORD_POLICY.MAX_LENGTH));

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const chars: string[] = [
      pickRandomChar(TEMP_PW_UPPER),
      pickRandomChar(TEMP_PW_LOWER),
      pickRandomChar(TEMP_PW_DIGITS),
      pickRandomChar(TEMP_PW_SYMBOLS),
    ];

    for (let i = chars.length; i < effectiveLength; i += 1) {
      chars.push(pickRandomChar(TEMP_PW_ALL));
    }

    // Cryptographically secure Fisher-Yates shuffle
    for (let i = chars.length - 1; i > 0; i -= 1) {
      const j = crypto.randomInt(0, i + 1);
      const tmp = chars[i];
      chars[i] = chars[j]!;
      chars[j] = tmp!;
    }

    const candidate = chars.join('');
    if (validatePasswordStrength(candidate) === null) {
      return candidate;
    }
  }

  throw new Error('Failed to generate a compliant temporary password');
}
