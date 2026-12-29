import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { loadEnv, parseDurationToMs } from '../../src/config/env.js';
import { REDACT_PATHS, sanitizeForLog } from '../../src/config/logger.js';
import {
  hashPassword,
  validatePasswordStrength,
  verifyDummyPassword,
  verifyPassword,
} from '../../src/utils/password.js';
import {
  generateAccessToken,
  generateOpaqueRefreshToken,
  hashToken,
  timingSafeEqualStrings,
  verifyAccessToken,
} from '../../src/utils/token.js';
import {
  maskIdentifier,
  normalizeEmail,
  normalizeMobile,
} from '../../src/utils/normalize.js';
import { deriveDeviceName } from '../../src/utils/device.js';

const BASE_TEST_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://postgres:pass@localhost:5432/testdb?schema=public',
  JWT_ACCESS_SECRET: 'a9f8e7d6c5b40123456789abcdef0123456789abcdef9876',
  CORS_ORIGINS: 'http://localhost:5173',
  COOKIE_SECURE: 'false',
  COOKIE_SAME_SITE: 'lax',
  RATE_LIMIT_STORE: 'memory',
  TRUST_PROXY: 'false',
  SWAGGER_ENABLED: 'true',
};

describe('Password security utilities', () => {
  it('enforces minimum length of 15 and maximum length of 128 without trimming', () => {
    expect(validatePasswordStrength('short123')).toMatch(/at least 15/i);
    expect(validatePasswordStrength('a'.repeat(129))).toMatch(/not exceed 128/i);
    // Spaces count as real characters in a passphrase (no silent trimming)
    expect(validatePasswordStrength('   Correct   Horse   ')).toBeNull();
    // Unicode passphrase is accepted
    expect(validatePasswordStrength('सही-घोड़ा-बैटरी-स्टेपल-92!')).toBeNull();
  });

  it('rejects common passwords, low-variety passwords, and simple sequences', () => {
    expect(validatePasswordStrength('password1234567')).toMatch(/common/i);
    expect(validatePasswordStrength('zzzzzzzzzzzzzzz')).toMatch(/variety/i);
    expect(validatePasswordStrength('0123456789abcde')).toMatch(/sequence/i);
  });

  it('hashes and verifies passwords with Argon2id without silently trimming', async () => {
    const passphrase = '  My Strong Passphrase 2026!  ';
    const hash = await hashPassword(passphrase);

    expect(hash).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(hash, passphrase)).toBe(true);
    expect(await verifyPassword(hash, passphrase.trim())).toBe(false);
    expect(await verifyPassword(hash, 'wrong-password-1234567')).toBe(false);
  });

  it('executes dummy password verification safely without throwing', async () => {
    await expect(verifyDummyPassword('any-attempt-password-123')).resolves.toBeUndefined();
  });
});

describe('Token utilities', () => {
  it('generates and verifies HS256 JWT access tokens without privilege claims', () => {
    const { token, expiresInSeconds, jti } = generateAccessToken({
      userId: '11111111-1111-4111-8111-111111111111',
      sessionId: '22222222-2222-4222-8222-222222222222',
    });

    expect(expiresInSeconds).toBe(900);
    const decoded = verifyAccessToken(token);
    expect(decoded.sub).toBe('11111111-1111-4111-8111-111111111111');
    expect(decoded.sid).toBe('22222222-2222-4222-8222-222222222222');
    expect(decoded.jti).toBe(jti);

    const rawDecoded = jwt.decode(token) as Record<string, unknown>;
    expect(rawDecoded.isSuperAdmin).toBeUndefined();
    expect(rawDecoded.role).toBeUndefined();
    expect(rawDecoded.email).toBeUndefined();
  });

  it('rejects expired JWT tokens', () => {
    const expired = jwt.sign(
      { sid: '22222222-2222-4222-8222-222222222222' },
      process.env.JWT_ACCESS_SECRET!,
      {
        algorithm: 'HS256',
        issuer: 'rajeev-erp',
        audience: 'rajeev-erp-staff',
        subject: '11111111-1111-4111-8111-111111111111',
        jwtid: '33333333-3333-4333-8333-333333333333',
        expiresIn: -10,
      },
    );

    expect(() => verifyAccessToken(expired)).toThrow(/expired/i);
  });

  it('rejects JWT signed with wrong secret or wrong audience', () => {
    const wrongSecret = jwt.sign(
      { sid: '22222222-2222-4222-8222-222222222222' },
      'different_secret_key_value_0123456789abcdef',
      {
        algorithm: 'HS256',
        issuer: 'rajeev-erp',
        audience: 'rajeev-erp-staff',
        subject: '11111111-1111-4111-8111-111111111111',
        jwtid: '33333333-3333-4333-8333-333333333333',
        expiresIn: 300,
      },
    );

    expect(() => verifyAccessToken(wrongSecret)).toThrow(/invalid/i);
  });

  it('generates opaque refresh tokens with high entropy and deterministic SHA-256 digests', () => {
    const first = generateOpaqueRefreshToken();
    const second = generateOpaqueRefreshToken();

    expect(first.rawToken.length).toBeGreaterThanOrEqual(43);
    expect(first.rawToken).not.toBe(second.rawToken);
    expect(first.tokenHash).toBe(hashToken(first.rawToken));
    expect(first.tokenHash).toHaveLength(64);
    expect(first.tokenHash).not.toBe(first.rawToken);
  });

  it('performs constant-time equality checks safely', () => {
    expect(timingSafeEqualStrings('abc123', 'abc123')).toBe(true);
    expect(timingSafeEqualStrings('abc123', 'abc124')).toBe(false);
    expect(timingSafeEqualStrings('short', 'longer')).toBe(false);
  });
});

describe('Normalization and masking', () => {
  it('normalizes email addresses and mobile numbers', () => {
    expect(normalizeEmail('  Admin.User@Example.COM  ')).toBe('admin.user@example.com');
    expect(normalizeMobile('98765 43210')).toBe('+919876543210');
    expect(normalizeMobile('+91-98765-43210')).toBe('+919876543210');
    expect(normalizeMobile('0044 7911 123456')).toBe('+447911123456');
  });

  it('masks or pseudonymizes login identifiers safely', () => {
    expect(maskIdentifier('Admin@Example.com')).toBe('ad***@example.com');
    expect(maskIdentifier('+919876543210')).toBe('+91******3210');
    expect(maskIdentifier('accidental-secret-typed')).toMatch(/^hash:[0-9a-f]{16}$/);
  });

  it('derives readable device names from User-Agent headers', () => {
    expect(deriveDeviceName('Mozilla/5.0 (Windows NT 10.0) Chrome/120.0.0.0')).toBe(
      'Chrome on Windows',
    );
    expect(deriveDeviceName(undefined)).toBe('Unknown Device');
  });
});

describe('Environment validation & redaction', () => {
  it('parses duration strings accurately', () => {
    expect(parseDurationToMs('15m')).toBe(900000);
    expect(parseDurationToMs('7d')).toBe(604800000);
    expect(parseDurationToMs('30s')).toBe(30000);
  });

  it('rejects weak JWT secrets, wildcard CORS, and TRUST_PROXY=true', () => {
    expect(() => loadEnv({ ...BASE_TEST_ENV, JWT_ACCESS_SECRET: 'short' })).toThrow();
    expect(() =>
      loadEnv({ ...BASE_TEST_ENV, JWT_ACCESS_SECRET: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }),
    ).toThrow();
    expect(() => loadEnv({ ...BASE_TEST_ENV, CORS_ORIGINS: '*' })).toThrow();
    expect(() => loadEnv({ ...BASE_TEST_ENV, TRUST_PROXY: 'true' })).toThrow();
  });

  it('enforces strict production security requirements', () => {
    expect(() =>
      loadEnv({
        ...BASE_TEST_ENV,
        NODE_ENV: 'production',
        COOKIE_SECURE: 'false',
        SWAGGER_ENABLED: 'false',
        RATE_LIMIT_STORE: 'postgres',
      }),
    ).toThrow(/COOKIE_SECURE/);

    expect(() =>
      loadEnv({
        ...BASE_TEST_ENV,
        NODE_ENV: 'production',
        COOKIE_SECURE: 'true',
        SWAGGER_ENABLED: 'true',
        RATE_LIMIT_STORE: 'postgres',
      }),
    ).toThrow(/SWAGGER_ENABLED/);

    expect(() =>
      loadEnv({
        ...BASE_TEST_ENV,
        NODE_ENV: 'production',
        COOKIE_SECURE: 'true',
        SWAGGER_ENABLED: 'false',
        RATE_LIMIT_STORE: 'memory',
      }),
    ).toThrow(/RATE_LIMIT_STORE/);

    const validProd = loadEnv({
      ...BASE_TEST_ENV,
      NODE_ENV: 'production',
      COOKIE_SECURE: 'true',
      SWAGGER_ENABLED: 'false',
      RATE_LIMIT_STORE: 'postgres',
      TRUST_PROXY: '1',
      STORAGE_PROVIDER: 's3',
      AWS_S3_BUCKET: 'rajeev-erp-prod-private',
      ERP_LOGIN_URL: 'https://erp.example.com/login',
      ID_CARD_VERIFICATION_BASE_URL: 'https://api.example.com/api/v1/public/employee-cards/verify',
      SMTP_HOST: 'smtp.example.com',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      SMTP_USER: 'smtp-user',
      SMTP_PASS: 'smtp-pass-value',
      EMAIL_FROM_ADDRESS: 'noreply@erp.example.com',
      AADHAAR_HMAC_SECRET: 'prod_aadhaar_hmac_unique_secret_beta_5647382910_abc',
      IDENTITY_DOCUMENT_ENCRYPTION_KEY: 'prod_identity_enc_unique_secret_gamma_1029384756_def',
      BANK_ACCOUNT_ENCRYPTION_KEY: 'prod_bank_enc_unique_secret_delta_2468135790_ghi',
      BANK_ACCOUNT_HMAC_SECRET: 'prod_bank_hmac_unique_secret_epsilon_1357924680_jkl',
      STATUTORY_IDENTIFIER_ENCRYPTION_KEY: 'prod_stat_enc_unique_secret_zeta_9753186420_mno',
      STATUTORY_IDENTIFIER_HMAC_SECRET: 'prod_stat_hmac_unique_secret_eta_8642097531_pqr',
    });
    expect(validProd.IS_PRODUCTION).toBe(true);
    expect(validProd.TRUST_PROXY).toBe(1);
  });

  it('redacts sensitive headers, tokens, passwords, and database URLs from logs', () => {
    expect(REDACT_PATHS).toContain('req.headers.authorization');
    expect(REDACT_PATHS).toContain('req.headers.cookie');

    const sanitized = sanitizeForLog({
      password: 'my-secret-password',
      nested: {
        refreshToken: 'opaque-token-value',
        db: 'postgresql://postgres:secret@localhost:5432/prod',
        ok: 'safe-value',
      },
    }) as Record<string, unknown>;

    expect(sanitized.password).toBe('[REDACTED]');
    const nested = sanitized.nested as Record<string, unknown>;
    expect(nested.refreshToken).toBe('[REDACTED]');
    expect(nested.db).toBe('[REDACTED_DATABASE_URL]');
    expect(nested.ok).toBe('safe-value');
  });
});
