import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { ApiError } from './apiError.js';

const BANK_FIELD_MAGIC = 'RJBA1';
const BANK_FILE_MAGIC = Buffer.from('RJBP1', 'ascii');
const PAYSLIP_FILE_MAGIC = Buffer.from('RJPS1', 'ascii');
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

function getBankEncryptionSecret(): string {
  const raw = process.env.BANK_ACCOUNT_ENCRYPTION_KEY || env.BANK_ACCOUNT_ENCRYPTION_KEY;
  if (!raw || raw.length < 32) {
    throw ApiError.internal(
      'BANK_ACCOUNT_ENCRYPTION_KEY is not configured. Set a dedicated secret (min 32 chars) before handling bank account data.',
      'CONFIGURATION_ERROR',
    );
  }
  if (
    raw === env.JWT_ACCESS_SECRET ||
    (env.AADHAAR_HMAC_SECRET && raw === env.AADHAAR_HMAC_SECRET) ||
    (env.IDENTITY_DOCUMENT_ENCRYPTION_KEY && raw === env.IDENTITY_DOCUMENT_ENCRYPTION_KEY)
  ) {
    throw ApiError.internal(
      'BANK_ACCOUNT_ENCRYPTION_KEY must be distinct from JWT, Aadhaar, and identity document secrets.',
      'CONFIGURATION_ERROR',
    );
  }
  return raw;
}

function getBankHmacSecret(): string {
  const raw = process.env.BANK_ACCOUNT_HMAC_SECRET || env.BANK_ACCOUNT_HMAC_SECRET;
  if (!raw || raw.length < 32) {
    throw ApiError.internal(
      'BANK_ACCOUNT_HMAC_SECRET is not configured. Set a dedicated secret (min 32 chars) before processing bank account numbers.',
      'CONFIGURATION_ERROR',
    );
  }
  const encRaw = process.env.BANK_ACCOUNT_ENCRYPTION_KEY || env.BANK_ACCOUNT_ENCRYPTION_KEY;
  if (
    raw === env.JWT_ACCESS_SECRET ||
    (env.AADHAAR_HMAC_SECRET && raw === env.AADHAAR_HMAC_SECRET) ||
    (env.IDENTITY_DOCUMENT_ENCRYPTION_KEY && raw === env.IDENTITY_DOCUMENT_ENCRYPTION_KEY) ||
    (encRaw && raw === encRaw)
  ) {
    throw ApiError.internal(
      'BANK_ACCOUNT_HMAC_SECRET must be distinct from JWT, Aadhaar, identity document, and bank encryption secrets.',
      'CONFIGURATION_ERROR',
    );
  }
  return raw;
}

function deriveKey(secret: string, salt: string, info: string): Buffer {
  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(secret, 'utf8'),
      Buffer.from(salt, 'utf8'),
      Buffer.from(info, 'utf8'),
      32,
    ),
  );
}

/**
 * Encrypt bank account number string using AES-256-GCM.
 * Preserves leading zeros exactly. Never stores plaintext.
 * Format: "RJBA1:v<ver>:<ivHex>:<tagHex>:<ciphertextHex>"
 */
export function encryptBankAccountNumber(
  accountNumber: string,
  keyVersion = env.BANK_ACCOUNT_KEY_VERSION,
): { ciphertext: string; keyVersion: number; lastFour: string } {
  const trimmed = accountNumber.trim();
  const key = deriveKey(
    getBankEncryptionSecret(),
    `rajeev-erp-bank-acct-salt-v${keyVersion}`,
    `rajeev-erp:bank-account:aes-256-gcm:v${keyVersion}`,
  );
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, { authTagLength: AUTH_TAG_LENGTH });
  const encrypted = Buffer.concat([cipher.update(Buffer.from(trimmed, 'utf8')), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: `${BANK_FIELD_MAGIC}:v${keyVersion}:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`,
    keyVersion,
    lastFour: trimmed.slice(-4),
  };
}

/**
 * Decrypt AES-256-GCM bank account number envelope.
 * Fails closed on invalid format, version mismatch, key mismatch, or tampered tag.
 */
export function decryptBankAccountNumber(envelope: string): string {
  const parts = envelope.split(':');
  if (parts.length !== 5 || parts[0] !== BANK_FIELD_MAGIC || !parts[1]?.startsWith('v')) {
    throw ApiError.internal('Encrypted bank account envelope is invalid', 'DECRYPTION_FAILED');
  }
  const keyVersion = Number.parseInt(parts[1].slice(1), 10);
  if (!Number.isInteger(keyVersion) || keyVersion < 1) {
    throw ApiError.internal('Invalid bank encryption key version', 'DECRYPTION_FAILED');
  }
  const iv = Buffer.from(parts[2]!, 'hex');
  const authTag = Buffer.from(parts[3]!, 'hex');
  const ciphertext = Buffer.from(parts[4]!, 'hex');
  if (iv.length !== IV_LENGTH || authTag.length !== AUTH_TAG_LENGTH) {
    throw ApiError.internal('Corrupted bank account encryption metadata', 'DECRYPTION_FAILED');
  }
  const key = deriveKey(
    getBankEncryptionSecret(),
    `rajeev-erp-bank-acct-salt-v${keyVersion}`,
    `rajeev-erp:bank-account:aes-256-gcm:v${keyVersion}`,
  );
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, {
      authTagLength: AUTH_TAG_LENGTH,
    });
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw ApiError.internal('Failed to decrypt bank account number', 'DECRYPTION_FAILED');
  }
}

/**
 * HMAC-SHA256 fingerprint for org-scoped duplicate/shared bank account detection.
 * Includes normalized IFSC + exact account number (preserving leading zeros).
 */
export function computeBankAccountFingerprint(accountNumber: string, ifscCode: string): string {
  const secret = getBankHmacSecret();
  const normalizedAcc = accountNumber.trim();
  const normalizedIfsc = ifscCode.trim().toUpperCase();
  return crypto
    .createHmac('sha256', secret)
    .update(`bank-account:v1:${normalizedIfsc}:${normalizedAcc}`, 'utf8')
    .digest('hex');
}

/**
 * Mask bank account number showing only last 4 characters: XXXXXXXX1234.
 */
export function maskBankAccountNumber(lastFour: string | null | undefined): string {
  if (!lastFour || lastFour.length < 4) return 'XXXXXXXXXXXX';
  return `XXXXXXXX${lastFour.slice(-4)}`;
}

export function normalizeIfsc(ifscCode: string): string {
  return ifscCode.trim().toUpperCase();
}

export function isValidIfsc(ifscCode: string): boolean {
  return /^[A-Z]{4}0[A-Z0-9]{6}$/.test(normalizeIfsc(ifscCode));
}

export function isValidBankAccountNumber(accountNumber: string): boolean {
  // Indian bank account numbers: 6 to 20 digits (preserving leading zeros)
  return /^\d{6,20}$/.test(accountNumber.trim());
}

/**
 * Encrypt binary bank proof documents with AES-256-GCM using BANK_ACCOUNT_ENCRYPTION_KEY.
 */
export function encryptFinancialDocument(plaintext: Buffer, kind: 'BANK_PROOF' | 'PAYSLIP' = 'BANK_PROOF'): Buffer {
  const magic = kind === 'PAYSLIP' ? PAYSLIP_FILE_MAGIC : BANK_FILE_MAGIC;
  const info =
    kind === 'PAYSLIP'
      ? 'rajeev-erp:payslip-pdf:aes-256-gcm:v1'
      : 'rajeev-erp:bank-proof:aes-256-gcm:v1';
  const salt = kind === 'PAYSLIP' ? 'rajeev-erp-payslip-salt-v1' : 'rajeev-erp-bank-proof-salt-v1';
  const key = deriveKey(getBankEncryptionSecret(), salt, info);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, { authTagLength: AUTH_TAG_LENGTH });
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([magic, iv, cipher.getAuthTag(), ciphertext]);
}

export function decryptFinancialDocument(envelope: Buffer, kind: 'BANK_PROOF' | 'PAYSLIP' = 'BANK_PROOF'): Buffer {
  const magic = kind === 'PAYSLIP' ? PAYSLIP_FILE_MAGIC : BANK_FILE_MAGIC;
  const headerLen = magic.length + IV_LENGTH + AUTH_TAG_LENGTH;
  if (envelope.byteLength < headerLen || !envelope.subarray(0, magic.length).equals(magic)) {
    throw ApiError.internal('Encrypted financial document is invalid or corrupted', 'DECRYPTION_FAILED');
  }
  const ivStart = magic.length;
  const tagStart = ivStart + IV_LENGTH;
  const dataStart = tagStart + AUTH_TAG_LENGTH;
  const iv = envelope.subarray(ivStart, tagStart);
  const authTag = envelope.subarray(tagStart, dataStart);
  const ciphertext = envelope.subarray(dataStart);
  const info =
    kind === 'PAYSLIP'
      ? 'rajeev-erp:payslip-pdf:aes-256-gcm:v1'
      : 'rajeev-erp:bank-proof:aes-256-gcm:v1';
  const salt = kind === 'PAYSLIP' ? 'rajeev-erp-payslip-salt-v1' : 'rajeev-erp-bank-proof-salt-v1';
  const key = deriveKey(getBankEncryptionSecret(), salt, info);
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, {
      authTagLength: AUTH_TAG_LENGTH,
    });
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw ApiError.internal('Failed to decrypt financial document', 'DECRYPTION_FAILED');
  }
}
