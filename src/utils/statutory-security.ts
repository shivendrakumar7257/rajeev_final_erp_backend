import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { ApiError } from './apiError.js';

const STAT_FIELD_MAGIC = 'RJST1';
const LOAN_FILE_MAGIC = Buffer.from('RJLN1', 'ascii');
const EXPENSE_FILE_MAGIC = Buffer.from('RJEX1', 'ascii');
const TAX_FILE_MAGIC = Buffer.from('RJTX1', 'ascii');
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

export type Phase12DocumentKind = 'LOAN_DOC' | 'EXPENSE_RECEIPT' | 'TAX_PROOF';

function getStatutoryEncryptionSecret(): string {
  const raw =
    process.env.STATUTORY_IDENTIFIER_ENCRYPTION_KEY || env.STATUTORY_IDENTIFIER_ENCRYPTION_KEY;
  if (!raw || raw.length < 32) {
    throw ApiError.internal(
      'STATUTORY_IDENTIFIER_ENCRYPTION_KEY is not configured. Set a dedicated secret (min 32 chars).',
      'CONFIGURATION_ERROR',
    );
  }
  const others = [
    env.JWT_ACCESS_SECRET,
    env.AADHAAR_HMAC_SECRET,
    env.IDENTITY_DOCUMENT_ENCRYPTION_KEY,
    env.BANK_ACCOUNT_ENCRYPTION_KEY,
    env.BANK_ACCOUNT_HMAC_SECRET,
  ].filter(Boolean);
  if (others.includes(raw)) {
    throw ApiError.internal(
      'STATUTORY_IDENTIFIER_ENCRYPTION_KEY must be distinct from JWT, Aadhaar, identity doc, and bank secrets.',
      'CONFIGURATION_ERROR',
    );
  }
  return raw;
}

function getStatutoryHmacSecret(): string {
  const raw = process.env.STATUTORY_IDENTIFIER_HMAC_SECRET || env.STATUTORY_IDENTIFIER_HMAC_SECRET;
  if (!raw || raw.length < 32) {
    throw ApiError.internal(
      'STATUTORY_IDENTIFIER_HMAC_SECRET is not configured. Set a dedicated secret (min 32 chars).',
      'CONFIGURATION_ERROR',
    );
  }
  const encRaw =
    process.env.STATUTORY_IDENTIFIER_ENCRYPTION_KEY || env.STATUTORY_IDENTIFIER_ENCRYPTION_KEY;
  const others = [
    env.JWT_ACCESS_SECRET,
    env.AADHAAR_HMAC_SECRET,
    env.IDENTITY_DOCUMENT_ENCRYPTION_KEY,
    env.BANK_ACCOUNT_ENCRYPTION_KEY,
    env.BANK_ACCOUNT_HMAC_SECRET,
    encRaw,
  ].filter(Boolean);
  if (others.includes(raw)) {
    throw ApiError.internal(
      'STATUTORY_IDENTIFIER_HMAC_SECRET must be distinct from all other secrets.',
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

export function normalizePan(value: string): string {
  return value.trim().toUpperCase();
}

export function isValidPanFormat(value: string): boolean {
  return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(normalizePan(value));
}

export function maskPan(value: string): string {
  const norm = normalizePan(value);
  if (norm.length < 4) return 'XXXXXXXXXX';
  return `XXXXXX${norm.slice(-4)}`;
}

export function normalizeUan(value: string): string {
  return value.replace(/\s+/g, '').trim();
}

export function isValidUanFormat(value: string): boolean {
  return /^\d{12}$/.test(normalizeUan(value));
}

export function maskUan(value: string): string {
  const norm = normalizeUan(value);
  if (norm.length < 4) return 'XXXXXXXXXXXX';
  return `XXXXXXXX${norm.slice(-4)}`;
}

export function normalizeEsicNumber(value: string): string {
  return value.replace(/[\s-]+/g, '').trim();
}

export function isValidEsicFormat(value: string): boolean {
  return /^\d{10,17}$/.test(normalizeEsicNumber(value));
}

export function maskEsicNumber(value: string): string {
  const norm = normalizeEsicNumber(value);
  if (norm.length < 4) return 'XXXXXXXXXX';
  return `${'X'.repeat(Math.max(4, norm.length - 4))}${norm.slice(-4)}`;
}

export function maskTan(value: string): string {
  const norm = value.trim().toUpperCase();
  if (norm.length < 4) return 'XXXXXXXXXX';
  return `XXXXXX${norm.slice(-4)}`;
}

/**
 * Encrypt sensitive statutory identifier (PAN, UAN, ESIC, TAN) with AES-256-GCM.
 * Never stores plaintext.
 */
export function encryptStatutoryIdentifier(
  plaintext: string,
  label: 'PAN' | 'UAN' | 'ESIC' | 'TAN',
  keyVersion = env.STATUTORY_IDENTIFIER_KEY_VERSION,
): { ciphertext: string; keyVersion: number } {
  const key = deriveKey(
    getStatutoryEncryptionSecret(),
    `rajeev-erp-stat-id-salt-v${keyVersion}`,
    `rajeev-erp:statutory-id:${label}:aes-256-gcm:v${keyVersion}`,
  );
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, { authTagLength: AUTH_TAG_LENGTH });
  const encrypted = Buffer.concat([
    cipher.update(Buffer.from(plaintext.trim(), 'utf8')),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertext: `${STAT_FIELD_MAGIC}:${label}:v${keyVersion}:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`,
    keyVersion,
  };
}

export function decryptStatutoryIdentifier(envelope: string): string {
  const parts = envelope.split(':');
  if (parts.length !== 6 || parts[0] !== STAT_FIELD_MAGIC || !parts[2]?.startsWith('v')) {
    throw ApiError.internal('Invalid statutory identifier envelope', 'DECRYPTION_FAILED');
  }
  const label = parts[1]!;
  const keyVersion = Number.parseInt(parts[2].slice(1), 10);
  if (!Number.isInteger(keyVersion) || keyVersion < 1) {
    throw ApiError.internal('Invalid statutory key version', 'DECRYPTION_FAILED');
  }
  const iv = Buffer.from(parts[3]!, 'hex');
  const authTag = Buffer.from(parts[4]!, 'hex');
  const ciphertext = Buffer.from(parts[5]!, 'hex');
  if (iv.length !== IV_LENGTH || authTag.length !== AUTH_TAG_LENGTH) {
    throw ApiError.internal('Corrupted statutory identifier metadata', 'DECRYPTION_FAILED');
  }
  const key = deriveKey(
    getStatutoryEncryptionSecret(),
    `rajeev-erp-stat-id-salt-v${keyVersion}`,
    `rajeev-erp:statutory-id:${label}:aes-256-gcm:v${keyVersion}`,
  );
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, {
      authTagLength: AUTH_TAG_LENGTH,
    });
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw ApiError.internal('Failed to decrypt statutory identifier', 'DECRYPTION_FAILED');
  }
}

export function computeStatutoryFingerprint(
  value: string,
  label: 'PAN' | 'UAN' | 'ESIC' | 'TAN',
): string {
  const secret = getStatutoryHmacSecret();
  return crypto
    .createHmac('sha256', secret)
    .update(`stat-id:v1:${label}:${value.trim().toUpperCase()}`, 'utf8')
    .digest('hex');
}

export function computeContentSha256(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function magicForKind(kind: Phase12DocumentKind): { magic: Buffer; salt: string; info: string } {
  switch (kind) {
    case 'LOAN_DOC':
      return {
        magic: LOAN_FILE_MAGIC,
        salt: 'rajeev-erp-loan-doc-salt-v1',
        info: 'rajeev-erp:loan-doc:aes-256-gcm:v1',
      };
    case 'EXPENSE_RECEIPT':
      return {
        magic: EXPENSE_FILE_MAGIC,
        salt: 'rajeev-erp-expense-rcpt-salt-v1',
        info: 'rajeev-erp:expense-receipt:aes-256-gcm:v1',
      };
    case 'TAX_PROOF':
      return {
        magic: TAX_FILE_MAGIC,
        salt: 'rajeev-erp-tax-proof-salt-v1',
        info: 'rajeev-erp:tax-proof:aes-256-gcm:v1',
      };
  }
}

export function encryptPhase12Document(plaintext: Buffer, kind: Phase12DocumentKind): Buffer {
  const { magic, salt, info } = magicForKind(kind);
  const key = deriveKey(getStatutoryEncryptionSecret(), salt, info);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, { authTagLength: AUTH_TAG_LENGTH });
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([magic, iv, cipher.getAuthTag(), ciphertext]);
}

export function decryptPhase12Document(envelope: Buffer, kind: Phase12DocumentKind): Buffer {
  const { magic, salt, info } = magicForKind(kind);
  const headerLen = magic.length + IV_LENGTH + AUTH_TAG_LENGTH;
  if (envelope.byteLength < headerLen || !envelope.subarray(0, magic.length).equals(magic)) {
    throw ApiError.internal('Encrypted document envelope is invalid or corrupted', 'DECRYPTION_FAILED');
  }
  const ivStart = magic.length;
  const tagStart = ivStart + IV_LENGTH;
  const dataStart = tagStart + AUTH_TAG_LENGTH;
  const iv = envelope.subarray(ivStart, tagStart);
  const authTag = envelope.subarray(tagStart, dataStart);
  const ciphertext = envelope.subarray(dataStart);
  const key = deriveKey(getStatutoryEncryptionSecret(), salt, info);
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, {
      authTagLength: AUTH_TAG_LENGTH,
    });
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw ApiError.internal('Failed to decrypt document', 'DECRYPTION_FAILED');
  }
}
