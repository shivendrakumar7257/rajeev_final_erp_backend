import pino from 'pino';
import { env } from './env.js';

export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  'password',
  'currentPassword',
  'newPassword',
  'confirmPassword',
  'temporaryPassword',
  'tempPassword',
  'passwordHash',
  'passwordChangeToken',
  'accessToken',
  'refreshToken',
  'tokenHash',
  'tokenDigest',
  'token',
  'secret',
  'authorization',
  'cookie',
  'aadhaar',
  'aadhaarNumber',
  'aadhaarFingerprint',
  'aadhaarDocument',
  'databaseUrl',
  'DATABASE_URL',
  'JWT_ACCESS_SECRET',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'SMTP_PASS',
  'AADHAAR_HMAC_SECRET',
  'IDENTITY_DOCUMENT_ENCRYPTION_KEY',
  '*.password',
  '*.currentPassword',
  '*.newPassword',
  '*.confirmPassword',
  '*.temporaryPassword',
  '*.tempPassword',
  '*.passwordHash',
  '*.passwordChangeToken',
  '*.accessToken',
  '*.refreshToken',
  '*.tokenHash',
  '*.tokenDigest',
  '*.authorization',
  '*.cookie',
  '*.aadhaar',
  '*.aadhaarNumber',
  '*.aadhaarFingerprint',
  '*.aadhaarDocument',
  '*.SMTP_PASS',
  '*.AADHAAR_HMAC_SECRET',
  '*.IDENTITY_DOCUMENT_ENCRYPTION_KEY',
  '*.DATABASE_URL',
  '*.JWT_ACCESS_SECRET',
];

export const logger = pino({
  level: env.IS_TEST ? 'silent' : env.LOG_LEVEL,
  base: {
    service: env.APP_NAME,
    version: env.APP_VERSION,
    env: env.NODE_ENV,
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: REDACT_PATHS,
    censor: '[REDACTED]',
  },
  ...(env.IS_DEVELOPMENT
    ? {
        transport: {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:standard',
            ignore: 'pid,hostname',
          },
        },
      }
    : {}),
});

const SENSITIVE_KEY_PATTERN =
  /password|secret|token|authorization|cookie|credential|database_url|apikey|api_key|access_key_id|secret_access_key|signedurl|signed_url|aadhaar|smtp_pass|email_pass|encryption_key|hmac_secret/i;

const AADHAAR_INLINE_PATTERN = /\b\d{4}[\s-]\d{4}[\s-]\d{4}\b/g;

export function sanitizeForLog(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[MAX_DEPTH]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    // Redact postgres connection strings accidentally passed as values
    if (/^postgres(ql)?:\/\//i.test(value)) {
      return '[REDACTED_DATABASE_URL]';
    }
    return value.replace(AADHAAR_INLINE_PATTERN, '[REDACTED_AADHAAR]');
  }
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForLog(item, depth + 1));
  }
  const output: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) {
      output[k] = '[REDACTED]';
    } else {
      output[k] = sanitizeForLog(v, depth + 1);
    }
  }
  return output;
}
