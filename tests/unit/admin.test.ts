import { describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { REDACT_PATHS, sanitizeForLog } from '../../src/config/logger.js';
import {
  createAdminBodySchema,
  updateAdminBodySchema,
} from '../../src/modules/admins/admin.validation.js';
import { sanitizeSmtpErrorReason } from '../../src/services/email/email.service.js';
import {
  ADMIN_WELCOME_EMAIL_SUBJECT,
  buildAdminWelcomeEmail,
  buildPasswordChangedEmail,
  escapeHtml,
} from '../../src/services/email/templates/admin-onboarding.template.js';
import {
  computeAadhaarFingerprint,
  maskAadhaarLastFour,
  validateAadhaarNumber,
  verifyVerhoeffChecksum,
} from '../../src/utils/aadhaar.js';
import {
  decryptIdentityDocument,
  encryptIdentityDocument,
} from '../../src/utils/encryption.js';
import { normalizeFullName, normalizeIndianMobile } from '../../src/utils/normalize.js';
import {
  generateTemporaryPassword,
  validatePasswordStrength,
} from '../../src/utils/password.js';

// Verhoeff helper strictly for generating synthetic test numbers
const V_D = [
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
const V_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];
const V_INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

function makeSyntheticAadhaar(elevenDigits: string): string {
  let c = 0;
  for (let i = 0; i < elevenDigits.length; i += 1) {
    const digit = elevenDigits.charCodeAt(elevenDigits.length - 1 - i) - 48;
    c = V_D[c]![V_P[(i + 1) % 8]![digit]!]!;
  }
  return `${elevenDigits}${V_INV[c]!}`;
}

describe('Phase 4 Admin Management & Security Unit Tests', () => {
  describe('Aadhaar validation, masking, and HMAC fingerprinting', () => {
    it('validates synthetic 12-digit numbers with Verhoeff checksum and permitted separators', () => {
      const valid = makeSyntheticAadhaar('23456789012');
      const spaced = `${valid.slice(0, 4)} ${valid.slice(4, 8)} ${valid.slice(8, 12)}`;
      const hyphenated = `${valid.slice(0, 4)}-${valid.slice(4, 8)}-${valid.slice(8, 12)}`;

      expect(verifyVerhoeffChecksum(valid)).toBe(true);
      expect(validateAadhaarNumber(valid)).toBe(valid);
      expect(validateAadhaarNumber(spaced)).toBe(valid);
      expect(validateAadhaarNumber(hyphenated)).toBe(valid);
    });

    it('rejects invalid formats, leading 0/1, wrong length, bad checksum, and alpha chars', () => {
      const valid = makeSyntheticAadhaar('34567890123');
      const badChecksum = `${valid.slice(0, 11)}${(Number(valid[11]) + 1) % 10}`;

      expect(validateAadhaarNumber(badChecksum)).toBeNull();
      expect(validateAadhaarNumber('012345678901')).toBeNull();
      expect(validateAadhaarNumber('112345678901')).toBeNull();
      expect(validateAadhaarNumber('23456789012')).toBeNull();
      expect(validateAadhaarNumber('2345678901234')).toBeNull();
      expect(validateAadhaarNumber('2345abcd8901')).toBeNull();
    });

    it('masks last four digits and computes deterministic keyed HMAC fingerprints', () => {
      const a1 = makeSyntheticAadhaar('45678901234');
      const a2 = makeSyntheticAadhaar('56789012345');

      expect(maskAadhaarLastFour(a1.slice(-4))).toBe(`XXXX XXXX ${a1.slice(-4)}`);
      expect(maskAadhaarLastFour('12')).toBe('XXXX XXXX XXXX');

      const fp1 = computeAadhaarFingerprint(a1);
      const fp1Again = computeAadhaarFingerprint(a1);
      const fp2 = computeAadhaarFingerprint(a2);

      expect(fp1).toMatch(/^[a-f0-9]{64}$/);
      expect(fp1).toBe(fp1Again);
      expect(fp1).not.toBe(fp2);
      expect(fp1).not.toContain(a1);
    });
  });

  describe('Identity document AES-256-GCM encryption', () => {
    it('encrypts and decrypts binary payloads faithfully', () => {
      const plaintext = Buffer.from('%PDF-1.4\nsynthetic masked identity document\n%%EOF', 'utf8');
      const encrypted = encryptIdentityDocument(plaintext);

      expect(encrypted.equals(plaintext)).toBe(false);
      expect(encrypted.subarray(0, 5).toString('ascii')).toBe('RJID1');
      expect(encrypted.toString('utf8')).not.toContain('synthetic masked identity');

      const decrypted = decryptIdentityDocument(encrypted);
      expect(decrypted.equals(plaintext)).toBe(true);
    });

    it('fails closed when ciphertext or auth tag is tampered or truncated', () => {
      const encrypted = encryptIdentityDocument(Buffer.from('sensitive-content', 'utf8'));
      const tampered = Buffer.from(encrypted);
      tampered[tampered.length - 1] = tampered[tampered.length - 1]! ^ 0xff;

      expect(() => decryptIdentityDocument(tampered)).toThrow();
      expect(() => decryptIdentityDocument(encrypted.subarray(0, 10))).toThrow();
      expect(() => decryptIdentityDocument(Buffer.from('PLAIN_DATA_NOT_ENCRYPTED_AT_ALL'))).toThrow();
    });
  });

  describe('Temporary password generation', () => {
    it('generates cryptographically random passwords >= 20 chars meeting policy', () => {
      const seen = new Set<string>();
      for (let i = 0; i < 20; i += 1) {
        const pw = generateTemporaryPassword(24);
        expect(pw.length).toBe(24);
        expect(pw).toMatch(/[A-Z]/);
        expect(pw).toMatch(/[a-z]/);
        expect(pw).toMatch(/[0-9]/);
        expect(pw).toMatch(/[^A-Za-z0-9]/);
        expect(validatePasswordStrength(pw)).toBeNull();
        expect(seen.has(pw)).toBe(false);
        seen.add(pw);
      }
    });
  });

  describe('Normalization & strict Zod validation', () => {
    it('normalizes Indian mobile numbers and Unicode full names', () => {
      expect(normalizeIndianMobile('9876543210')).toBe('+919876543210');
      expect(normalizeIndianMobile('+91 98765-43210')).toBe('+919876543210');
      expect(normalizeIndianMobile('00919876543210')).toBe('+919876543210');
      expect(normalizeIndianMobile('12345')).toBeNull();
      expect(normalizeIndianMobile('+14155550100')).toBeNull();

      expect(normalizeFullName('  डॉ.   राजीव   शर्मा  ')).toBe('डॉ. राजीव शर्मा');
    });

    it('rejects forbidden unexpected fields and invalid dates on create', () => {
      const validAadhaar = makeSyntheticAadhaar('67890123456');
      const base = {
        fullName: 'Amit Kumar',
        email: 'AMIT@EXAMPLE.COM',
        mobile: '9876543210',
        secondaryMobile: '+919876543211',
        address: '123 Main Road\nRanchi, Jharkhand 834001',
        aadhaarNumber: validAadhaar,
        joiningDate: '2026-12-29',
      };

      const ok = createAdminBodySchema.safeParse(base);
      expect(ok.success).toBe(true);
      if (ok.success) {
        expect(ok.data.email).toBe('amit@example.com');
        expect(ok.data.mobile).toBe('+919876543210');
      }

      const forbiddenKeys = [
        'password',
        'organizationId',
        'isSuperAdmin',
        'isActive',
        'passwordHash',
        'mustChangePassword',
        'adminCode',
        'createdBy',
        'permissions',
        'branchIds',
        'moduleIds',
      ];
      for (const key of forbiddenKeys) {
        const res = createAdminBodySchema.safeParse({ ...base, [key]: 'injected' });
        expect(res.success).toBe(false);
      }

      expect(
        createAdminBodySchema.safeParse({ ...base, joiningDate: '2026-02-30' }).success,
      ).toBe(false);
      expect(
        createAdminBodySchema.safeParse({ ...base, secondaryMobile: '+919876543210' }).success,
      ).toBe(false);

      // Update schema rejects email & mobile modification
      expect(updateAdminBodySchema.safeParse({ email: 'new@example.com' }).success).toBe(false);
      expect(updateAdminBodySchema.safeParse({ mobile: '+919999999999' }).success).toBe(false);
      expect(updateAdminBodySchema.safeParse({ adminCode: 'ADM-9999' }).success).toBe(false);
    });
  });

  describe('Email templates & error sanitization', () => {
    it('escapes HTML values and excludes password from login URL', () => {
      expect(escapeHtml('<script>alert("x")</script>')).toBe(
        '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
      );

      const tempPw = 'Tmp#Pass!9876543210AbCd';
      const email = buildAdminWelcomeEmail({
        fullName: '<img src=x onerror=alert(1)> Admin',
        adminCode: 'ADM-0001',
        email: 'admin@example.com',
        temporaryPassword: tempPw,
        loginUrl: 'https://erp.example.com/login?secret=shouldstrip',
        validityHours: 24,
      });

      expect(email.subject).toBe(ADMIN_WELCOME_EMAIL_SUBJECT);
      expect(email.html).not.toContain('<img src=x');
      expect(email.html).toContain('&lt;img src=x');
      expect(email.html).toContain('href="https://erp.example.com/login"');
      expect(email.html).not.toContain('shouldstrip');
      expect(email.text).toContain(tempPw);
      expect(email.text).not.toContain('?secret=');

      const changed = buildPasswordChangedEmail({
        fullName: 'Amit Kumar',
        email: 'amit@example.com',
        changedAtIso: '2026-12-29T00:00:00.000Z',
        loginUrl: 'https://erp.example.com/login',
      });
      expect(changed.text).not.toContain(tempPw);
    });

    it('sanitizes SMTP error reasons without leaking credentials', () => {
      expect(
        sanitizeSmtpErrorReason({
          code: 'EAUTH',
          message: '535 Invalid login user:password@smtp.example.com',
        }),
      ).toBe('SMTP_AUTHENTICATION_FAILED');
      expect(sanitizeSmtpErrorReason({ code: 'ETIMEDOUT', message: 'timeout secret' })).toBe(
        'SMTP_CONNECTION_TIMEOUT',
      );
      expect(
        sanitizeSmtpErrorReason(new Error('smtp://admin:supersecret@mail.local failed')),
      ).toBe('SMTP_DELIVERY_FAILED');
    });
  });

  describe('Sensitive log redaction', () => {
    it('redacts Aadhaar numbers, temporary passwords, challenge tokens, and secrets', () => {
      expect(REDACT_PATHS).toContain('aadhaarNumber');
      expect(REDACT_PATHS).toContain('temporaryPassword');
      expect(REDACT_PATHS).toContain('passwordChangeToken');
      expect(REDACT_PATHS).toContain('SMTP_PASS');
      expect(REDACT_PATHS).toContain('AADHAAR_HMAC_SECRET');
      expect(REDACT_PATHS).toContain('IDENTITY_DOCUMENT_ENCRYPTION_KEY');

      const sanitized = sanitizeForLog({
        aadhaarNumber: '234567890123',
        temporaryPassword: 'TempPassword!123456789',
        passwordChangeToken: 'flc_super_secret_token',
        aadhaarFingerprint: 'deadbeef',
        note: 'User entered 2345 6789 0123 in form',
      }) as Record<string, unknown>;

      expect(sanitized.aadhaarNumber).toBe('[REDACTED]');
      expect(sanitized.temporaryPassword).toBe('[REDACTED]');
      expect(sanitized.passwordChangeToken).toBe('[REDACTED]');
      expect(sanitized.aadhaarFingerprint).toBe('[REDACTED]');
      expect(sanitized.note).toBe('User entered [REDACTED_AADHAAR] in form');
    });
  });

  describe('Environment validation for production', () => {
    it('enforces dedicated secrets, HTTPS login URL, and SMTP config in production', () => {
      const baseProdEnv: NodeJS.ProcessEnv = {
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@db.internal:5432/erp?sslmode=verify-full',
        DATABASE_SSL_REJECT_UNAUTHORIZED: 'true',
        JWT_ACCESS_SECRET: 'prod_jwt_unique_secret_key_alpha_9182736455_xyz',
        COOKIE_SECURE: 'true',
        RATE_LIMIT_STORE: 'postgres',
        SWAGGER_ENABLED: 'false',
        STORAGE_PROVIDER: 's3',
        AWS_S3_BUCKET: 'rajeev-erp-prod-private',
        SMTP_HOST: 'smtp.example.com',
        SMTP_PORT: '587',
        SMTP_SECURE: 'false',
        SMTP_USER: 'smtp-user',
        SMTP_PASS: 'smtp-pass-value',
        EMAIL_FROM_ADDRESS: 'noreply@erp.example.com',
        ERP_LOGIN_URL: 'https://erp.example.com/login',
        ID_CARD_VERIFICATION_BASE_URL: 'https://api.example.com/api/v1/public/employee-cards/verify',
        AADHAAR_HMAC_SECRET: 'prod_aadhaar_hmac_unique_secret_beta_5647382910_abc',
        IDENTITY_DOCUMENT_ENCRYPTION_KEY: 'prod_identity_enc_unique_secret_gamma_1029384756_def',
        BANK_ACCOUNT_ENCRYPTION_KEY: 'prod_bank_enc_unique_secret_delta_2468135790_ghi',
        BANK_ACCOUNT_HMAC_SECRET: 'prod_bank_hmac_unique_secret_epsilon_1357924680_jkl',
        STATUTORY_IDENTIFIER_ENCRYPTION_KEY: 'prod_stat_enc_unique_secret_zeta_9753186420_mno',
        STATUTORY_IDENTIFIER_HMAC_SECRET: 'prod_stat_hmac_unique_secret_eta_8642097531_pqr',
      };

      expect(() => loadEnv(baseProdEnv)).not.toThrow();

      // Reusing JWT secret for Aadhaar HMAC must fail
      expect(() =>
        loadEnv({ ...baseProdEnv, AADHAAR_HMAC_SECRET: baseProdEnv.JWT_ACCESS_SECRET }),
      ).toThrow();

      // HTTP ERP_LOGIN_URL in production must fail
      expect(() =>
        loadEnv({ ...baseProdEnv, ERP_LOGIN_URL: 'http://erp.example.com/login' }),
      ).toThrow();

      // Missing SMTP_HOST in production must fail
      expect(() => loadEnv({ ...baseProdEnv, SMTP_HOST: '' })).toThrow();
    });
  });
});
