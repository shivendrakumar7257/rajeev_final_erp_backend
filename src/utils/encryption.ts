import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { ApiError } from './apiError.js';

const ENVELOPE_MAGIC = Buffer.from('RJID1', 'ascii'); // 5 bytes
const IV_LENGTH = 12; // 96-bit GCM nonce
const AUTH_TAG_LENGTH = 16; // 128-bit GCM auth tag
const HEADER_LENGTH = ENVELOPE_MAGIC.length + IV_LENGTH + AUTH_TAG_LENGTH;
const HKDF_INFO = Buffer.from('rajeev-erp:identity-document:aes-256-gcm:v1', 'utf8');
const HKDF_SALT = Buffer.from('rajeev-erp-identity-doc-salt-v1', 'utf8');

function deriveEncryptionKey(): Buffer {
  const rawSecret =
    process.env.IDENTITY_DOCUMENT_ENCRYPTION_KEY || env.IDENTITY_DOCUMENT_ENCRYPTION_KEY;
  if (!rawSecret || rawSecret.length < 32) {
    throw ApiError.internal(
      'IDENTITY_DOCUMENT_ENCRYPTION_KEY is not configured. Please set a dedicated secret before storing identity documents.',
      'CONFIGURATION_ERROR',
    );
  }
  if (rawSecret === env.JWT_ACCESS_SECRET) {
    throw ApiError.internal(
      'IDENTITY_DOCUMENT_ENCRYPTION_KEY must be distinct from JWT_ACCESS_SECRET.',
      'CONFIGURATION_ERROR',
    );
  }

  const derived = crypto.hkdfSync(
    'sha256',
    Buffer.from(rawSecret, 'utf8'),
    HKDF_SALT,
    HKDF_INFO,
    32,
  );
  return Buffer.from(derived);
}

/**
 * Encrypt sensitive identity document bytes using AES-256-GCM.
 * Envelope layout: [5B "RJID1"][12B IV][16B AuthTag][Ciphertext]
 */
export function encryptIdentityDocument(plaintext: Buffer): Buffer {
  const key = deriveEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });

  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return Buffer.concat([ENVELOPE_MAGIC, iv, authTag, ciphertext]);
}

/**
 * Decrypt AES-256-GCM encrypted identity document envelope.
 * Fails closed if magic header, length, key, or authentication tag is invalid.
 */
export function decryptIdentityDocument(envelope: Buffer): Buffer {
  if (envelope.byteLength < HEADER_LENGTH) {
    throw ApiError.internal('Encrypted identity document is corrupted or truncated', 'DECRYPTION_FAILED');
  }

  const magic = envelope.subarray(0, ENVELOPE_MAGIC.length);
  if (!magic.equals(ENVELOPE_MAGIC)) {
    throw ApiError.internal('Encrypted identity document has an invalid format header', 'DECRYPTION_FAILED');
  }

  const ivStart = ENVELOPE_MAGIC.length;
  const tagStart = ivStart + IV_LENGTH;
  const dataStart = tagStart + AUTH_TAG_LENGTH;

  const iv = envelope.subarray(ivStart, tagStart);
  const authTag = envelope.subarray(tagStart, dataStart);
  const ciphertext = envelope.subarray(dataStart);

  const key = deriveEncryptionKey();
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, {
      authTagLength: AUTH_TAG_LENGTH,
    });
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw ApiError.internal('Failed to decrypt identity document', 'DECRYPTION_FAILED');
  }
}
