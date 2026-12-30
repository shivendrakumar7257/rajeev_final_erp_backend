import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

const booleanSchema = z
  .union([z.boolean(), z.string()])
  .transform((val, ctx) => {
    if (typeof val === 'boolean') return val;
    const normalized = val.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
    if (normalized === 'false' || normalized === '0' || normalized === 'no' || normalized === '') {
      return false;
    }
    ctx.addIssue({
      code: 'custom',
      message: `Invalid boolean value: "${val}". Expected true or false.`,
    });
    return z.NEVER;
  });

const trustProxySchema = z.string().transform((val, ctx) => {
  const normalized = val.trim().toLowerCase();
  if (normalized === '' || normalized === 'false' || normalized === '0') {
    return false as const;
  }
  if (/^\d+$/.test(normalized)) {
    const hops = Number.parseInt(normalized, 10);
    if (hops >= 1 && hops <= 10) {
      return hops;
    }
    ctx.addIssue({
      code: 'custom',
      message: 'TRUST_PROXY hop count must be between 1 and 10.',
    });
    return z.NEVER;
  }
  if (normalized === 'true') {
    ctx.addIssue({
      code: 'custom',
      message:
        'TRUST_PROXY=true is unsafe because it blindly trusts X-Forwarded-For. Specify an exact hop count (e.g. 1) or false.',
    });
    return z.NEVER;
  }
  // Allow explicit subnet/IP list (e.g. "loopback" or "10.0.0.0/8")
  return val.trim();
});

const durationRegex = /^(\d+)(s|m|h|d)$/;

const durationSchema = z.string().regex(durationRegex, {
  message: 'Duration must use format like 15m, 1h, 7d, or 900s.',
});

export function parseDurationToMs(duration: string): number {
  const match = durationRegex.exec(duration);
  if (!match) {
    throw new Error(`Invalid duration format: ${duration}`);
  }
  const amount = Number.parseInt(match[1] ?? '0', 10);
  const unit = match[2];
  switch (unit) {
    case 's':
      return amount * 1000;
    case 'm':
      return amount * 60 * 1000;
    case 'h':
      return amount * 60 * 60 * 1000;
    case 'd':
      return amount * 24 * 60 * 60 * 1000;
    default:
      throw new Error(`Unsupported duration unit: ${unit}`);
  }
}

function isWeakSecret(secret: string): boolean {
  const lower = secret.toLowerCase();
  const weakPatterns = [
    'secret',
    'changeme',
    'change-me',
    'change_me',
    'password',
    'default',
    'example',
    'jwt',
    '123456',
    'qwerty',
    'test',
  ];
  if (secret.length < 32) return true;
  const uniqueChars = new Set(secret).size;
  if (uniqueChars < 10) return true;
  // Reject secrets composed mostly of a single weak keyword
  if (weakPatterns.some((p) => lower === p || lower.replace(/[-_]/g, '') === p)) return true;
  // Reject repeated pattern like "abcabcabc..."
  if (/^(.{1,8})\1+$/.test(secret)) return true;
  return false;
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    APP_NAME: z.string().trim().min(1).default('Rajeev Healthcare ERP'),
    APP_VERSION: z.string().trim().min(1).default('1.0.0'),
    API_PREFIX: z
      .string()
      .trim()
      .regex(/^\/[a-zA-Z0-9/_-]*$/, 'API_PREFIX must start with /')
      .default('/api/v1'),

    DATABASE_URL: z
      .string()
      .trim()
      .min(1, 'DATABASE_URL is required')
      .refine(
        (v) => v.startsWith('postgresql://') || v.startsWith('postgres://'),
        'DATABASE_URL must be a valid PostgreSQL connection string',
      ),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    DATABASE_SSL_REJECT_UNAUTHORIZED: booleanSchema.default(true),
    DATABASE_SSL_CA_PATH: z.string().trim().optional(),

    JWT_ACCESS_SECRET: z
      .string()
      .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters long')
      .refine(
        (v) => !isWeakSecret(v),
        'JWT_ACCESS_SECRET is too weak. Generate one with: npm run generate:secret',
      ),
    JWT_ACCESS_EXPIRES_IN: durationSchema.default('15m'),
    JWT_ISSUER: z.string().trim().min(1).default('rajeev-erp'),
    JWT_AUDIENCE: z.string().trim().min(1).default('rajeev-erp-staff'),

    REFRESH_TOKEN_EXPIRES_IN: durationSchema.default('7d'),

    CORS_ORIGINS: z.string().trim().default('http://localhost:5173'),

    COOKIE_NAME: z.string().trim().min(1).default('rajeev_erp_refresh'),
    COOKIE_SECURE: booleanSchema.default(false),
    COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('lax'),
    COOKIE_DOMAIN: z.string().trim().optional().default(''),
    COOKIE_PATH: z.string().trim().min(1).default('/api/v1/auth'),
    CSRF_COOKIE_NAME: z.string().trim().min(1).default('rajeev_erp_csrf'),
    CSRF_HEADER_NAME: z.string().trim().min(1).toLowerCase().default('x-csrf-token'),

    RATE_LIMIT_STORE: z.enum(['memory', 'postgres']).default('memory'),
    ALLOW_IN_MEMORY_RATE_LIMIT_IN_PROD: booleanSchema.default(false),

    GLOBAL_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900000),
    GLOBAL_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(300),

    LOGIN_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900000),
    LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(10),

    REFRESH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900000),
    REFRESH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(30),

    CHANGE_PASSWORD_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900000),
    CHANGE_PASSWORD_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(5),

    MAX_FAILED_LOGIN_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
    ACCOUNT_LOCK_DURATION_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),

    TRUST_PROXY: trustProxySchema.default(false),

    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    SWAGGER_ENABLED: booleanSchema.default(true),

    STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
    UPLOAD_DIR: z.string().trim().min(1, 'UPLOAD_DIR must not be empty').default('uploads'),

    BRANCH_IMAGE_MAX_SIZE_MB: z.coerce.number().int().min(1).max(50).default(10),
    BRANCH_CERTIFICATION_MAX_SIZE_MB: z.coerce.number().int().min(1).max(50).default(10),
    BRANCH_CERTIFICATION_MAX_COUNT: z.coerce.number().int().min(1).max(50).default(10),

    AWS_REGION: z.string().trim().min(1).default('ap-south-1'),
    AWS_S3_BUCKET: z.string().trim().optional().default(''),
    AWS_ACCESS_KEY_ID: z.string().trim().optional().default(''),
    AWS_SECRET_ACCESS_KEY: z.string().trim().optional().default(''),
    AWS_SIGNED_URL_EXPIRES_IN: z.coerce.number().int().min(30).max(3600).default(300),

    // Phase 4 — SMTP Onboarding & Admin Management
    SMTP_HOST: z.string().trim().optional().default(''),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_SECURE: booleanSchema.default(false),
    SMTP_USER: z.string().trim().optional().default(''),
    SMTP_PASS: z.string().optional().default(''),

    EMAIL_FROM_NAME: z.string().trim().min(1).default('Dr Rajeev Healthcare ERP'),
    EMAIL_FROM_ADDRESS: z.string().trim().optional().default(''),

    ERP_LOGIN_URL: z.string().trim().min(1).default('http://localhost:5173/login'),

    ADMIN_TEMP_PASSWORD_EXPIRY_HOURS: z.coerce.number().int().min(1).max(168).default(24),
    ADMIN_PASSWORD_CHANGE_TOKEN_EXPIRY_MINUTES: z.coerce.number().int().min(1).max(60).default(10),

    ADMIN_INVITATION_COOLDOWN_SECONDS: z.coerce.number().int().min(1).max(3600).default(60),
    ADMIN_INVITATION_MAX_PER_HOUR: z.coerce.number().int().min(1).max(20).default(5),

    AADHAAR_HMAC_SECRET: z.string().optional().default(''),
    IDENTITY_DOCUMENT_ENCRYPTION_KEY: z.string().optional().default(''),

    ADMIN_PHOTO_MAX_SIZE_MB: z.coerce.number().int().min(1).max(20).default(5),
    ADMIN_DOCUMENT_MAX_SIZE_MB: z.coerce.number().int().min(1).max(20).default(10),

    // Phase 8 — Employee Profiles, Documents, ID Cards & HR Onboarding
    HRMS_DOCUMENT_MAX_SIZE_MB: z.coerce.number().int().min(1).max(25).default(10),
    HRMS_DOCUMENT_REMINDER_DAYS: z
      .string()
      .trim()
      .default('30,15,7,1,0')
      .refine((v) => {
        const parts = v.split(',').map((p) => p.trim()).filter(Boolean);
        return parts.length > 0 && parts.every((p) => /^\d+$/.test(p) && Number(p) >= 0 && Number(p) <= 365);
      }, 'HRMS_DOCUMENT_REMINDER_DAYS must be a comma-separated list of integers between 0 and 365'),
    ID_CARD_PUBLIC_VERIFICATION_ENABLED: booleanSchema.default(false),
    ID_CARD_VERIFICATION_BASE_URL: z
      .string()
      .trim()
      .default('http://localhost:5000/api/v1/public/employee-cards/verify'),
    ID_CARD_BULK_MAX_EMPLOYEES: z.coerce.number().int().min(1).max(500).default(100),
    HRMS_REMINDER_TIMEZONE: z
      .string()
      .trim()
      .default('Asia/Kolkata')
      .refine((tz) => {
        try {
          Intl.DateTimeFormat(undefined, { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      }, 'HRMS_REMINDER_TIMEZONE must be a valid IANA timezone'),

    // Phase 9 — Shift Management, Duty Roster, Attendance & Break Management
    ATTENDANCE_SELFIE_MAX_SIZE_MB: z.coerce.number().int().min(1).max(20).default(5),
    ATTENDANCE_LOCATION_MAX_AGE_SECONDS: z.coerce.number().int().min(10).max(3600).default(120),
    ATTENDANCE_FINALIZATION_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(100),
    ATTENDANCE_EXPORT_MAX_DAYS: z.coerce.number().int().min(1).max(366).default(93),
    ATTENDANCE_IDEMPOTENCY_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
    ATTENDANCE_EVIDENCE_RETENTION_DAYS: z
      .union([z.string(), z.number(), z.undefined()])
      .optional()
      .transform((v, ctx) => {
        if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) {
          return null;
        }
        const n = typeof v === 'number' ? v : Number(v.trim());
        if (!Number.isInteger(n) || n < 1 || n > 3650) {
          ctx.addIssue({
            code: 'custom',
            message: 'ATTENDANCE_EVIDENCE_RETENTION_DAYS must be an integer between 1 and 3650',
          });
          return z.NEVER;
        }
        return n;
      }),

    // Phase 10 — Regularization, Overtime, Leave & Holiday Management
    HRMS_LEAVE_ATTACHMENT_MAX_SIZE_MB: z.coerce.number().int().min(1).max(25).default(10),
    HRMS_REGULARIZATION_ATTACHMENT_MAX_SIZE_MB: z.coerce.number().int().min(1).max(25).default(10),
    HRMS_LEAVE_IMPORT_MAX_ROWS: z.coerce.number().int().min(1).max(10000).default(1000),
    HRMS_HOLIDAY_IMPORT_MAX_ROWS: z.coerce.number().int().min(1).max(10000).default(1000),
    HRMS_LEAVE_JOB_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(100),
    HRMS_APPROVAL_REMINDER_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(100),
    HRMS_PHASE10_EXPORT_MAX_DAYS: z.coerce.number().int().min(1).max(366).default(366),
    HRMS_RECONCILIATION_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(100),

    // Phase 11 — Salary Structure, Bank Details, Payroll Processing & Payslips
    PAYROLL_DEFAULT_CURRENCY: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'PAYROLL_DEFAULT_CURRENCY must be a 3-letter ISO currency code')
      .default('INR'),
    PAYROLL_CALCULATION_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(100),
    PAYROLL_EXPORT_MAX_EMPLOYEES: z.coerce.number().int().min(1).max(10000).default(1000),
    PAYROLL_BANK_PROOF_MAX_SIZE_MB: z.coerce.number().int().min(1).max(25).default(10),
    PAYROLL_PAYMENT_IMPORT_MAX_ROWS: z.coerce.number().int().min(1).max(10000).default(1000),
    PAYROLL_JOB_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(100),
    PAYROLL_EXPORT_EXPIRY_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
    PAYSLIP_BULK_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(50),
    PAYSLIP_NOTIFICATION_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(100),
    BANK_ACCOUNT_ENCRYPTION_KEY: z.string().optional().default(''),
    BANK_ACCOUNT_HMAC_SECRET: z.string().optional().default(''),
    BANK_ACCOUNT_KEY_VERSION: z.coerce.number().int().min(1).max(1000).default(1),

    // Phase 12 — Loans, Expenses, Bonus/Incentives & Statutory Compliance
    HRMS_LOAN_ATTACHMENT_MAX_SIZE_MB: z.coerce.number().int().min(1).max(25).default(10),
    HRMS_EXPENSE_ATTACHMENT_MAX_SIZE_MB: z.coerce.number().int().min(1).max(25).default(10),
    HRMS_EXPENSE_MAX_ATTACHMENTS: z.coerce.number().int().min(1).max(50).default(10),
    HRMS_TAX_PROOF_MAX_SIZE_MB: z.coerce.number().int().min(1).max(25).default(10),
    HRMS_FINANCIAL_JOB_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(100),
    HRMS_FINANCIAL_EXPORT_MAX_ROWS: z.coerce.number().int().min(1).max(100000).default(10000),
    HRMS_COMPLIANCE_REMINDER_DAYS: z
      .string()
      .trim()
      .default('30,15,7,3,1,0')
      .refine((v) => {
        const parts = v.split(',').map((p) => p.trim()).filter(Boolean);
        return parts.length > 0 && parts.every((p) => /^\d+$/.test(p) && Number(p) >= 0 && Number(p) <= 365);
      }, 'HRMS_COMPLIANCE_REMINDER_DAYS must be a comma-separated list of integers between 0 and 365'),
    STATUTORY_IDENTIFIER_ENCRYPTION_KEY: z.string().optional().default(''),
    STATUTORY_IDENTIFIER_HMAC_SECRET: z.string().optional().default(''),
    STATUTORY_IDENTIFIER_KEY_VERSION: z.coerce.number().int().min(1).max(1000).default(1),

    // Phase 17 — Centralized Patient Management Module
    PATIENT_DOCUMENT_MAX_SIZE_MB: z.coerce.number().int().min(1).max(25).default(10),
    PATIENT_ID_CARD_PUBLIC_VERIFICATION_ENABLED: booleanSchema.default(false),
    PATIENT_ID_CARD_VERIFICATION_BASE_URL: z
      .string()
      .trim()
      .default('http://localhost:5000/api/v1/public/patient-cards/verify'),
    PATIENT_OTP_EXPIRY_SECONDS: z.coerce.number().int().min(60).max(1800).default(300),
    PATIENT_OTP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
    PATIENT_OTP_COOLDOWN_SECONDS: z.coerce.number().int().min(10).max(600).default(60),
    PATIENT_OTP_HMAC_SECRET: z.string().optional().default(''),
    PATIENT_IMPORT_MAX_ROWS: z.coerce.number().int().min(1).max(10000).default(2000),
    PATIENT_EXPORT_MAX_ROWS: z.coerce.number().int().min(1).max(50000).default(10000),
    PATIENT_JOB_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(100),
    PATIENT_MINOR_AGE_THRESHOLD: z.coerce.number().int().min(1).max(25).default(18),
    PATIENT_DOCUMENT_REMINDER_DAYS: z
      .string()
      .trim()
      .default('30,15,7,1,0')
      .refine((v) => {
        const parts = v.split(',').map((p) => p.trim()).filter(Boolean);
        return parts.length > 0 && parts.every((p) => /^\d+$/.test(p) && Number(p) >= 0 && Number(p) <= 365);
      }, 'PATIENT_DOCUMENT_REMINDER_DAYS must be a comma-separated list of integers between 0 and 365'),

    // Phase 19 — Appointment Management & Public Booking Hub Preparation
    APPOINTMENT_DEFAULT_HOLD_MINUTES: z.coerce.number().int().min(1).max(60).default(10),
    APPOINTMENT_JOB_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(100),
    PUBLIC_BOOKING_ENABLED: booleanSchema.default(false),
    PUBLIC_BOOKING_DEFAULT_WEBSITE_ID: z.string().trim().default('drrajeevclinic.com'),
    PUBLIC_BOOKING_WEBSITE_KEY: z.string().trim().optional().default(''),
    PUBLIC_BOOKING_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(60),

    // Phase 20 — Billing, Invoice, Payment & Razorpay Management
    BILLING_DEFAULT_CURRENCY: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'BILLING_DEFAULT_CURRENCY must be a 3-letter ISO currency code')
      .default('INR'),
    RAZORPAY_ENABLED: booleanSchema.default(false),
    RAZORPAY_KEY_ID: z.string().trim().optional().default(''),
    RAZORPAY_KEY_SECRET: z.string().optional().default(''),
    RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),
    BILLING_JOB_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(100),

    // Phase 21 — WhatsApp, SMS, Email & Notification Management
    EMAIL_ENABLED: booleanSchema.default(false),
    WHATSAPP_ENABLED: booleanSchema.default(false),
    SMS_ENABLED: booleanSchema.default(false),
    REALTIME_ENABLED: booleanSchema.default(true),
    WHATSAPP_PROVIDER: z.enum(['meta', 'interakt', 'disabled']).default('meta'),
    WHATSAPP_PHONE_NUMBER_ID: z.string().trim().optional().default(''),
    WHATSAPP_BUSINESS_ACCOUNT_ID: z.string().trim().optional().default(''),
    WHATSAPP_ACCESS_TOKEN: z.string().optional().default(''),
    WHATSAPP_APP_SECRET: z.string().optional().default(''),
    WHATSAPP_WEBHOOK_VERIFY_TOKEN: z.string().optional().default(''),
    WHATSAPP_API_VERSION: z.string().trim().default('v21.0'),
    SMS_PROVIDER: z.string().trim().optional().default(''),
    SMS_API_KEY: z.string().optional().default(''),
    SMS_SENDER_ID: z.string().trim().optional().default(''),
    COMMUNICATION_MAX_RETRIES: z.coerce.number().int().min(1).max(15).default(5),
    COMMUNICATION_JOB_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(100),

    // Phase 23 — Patient Portal Authentication (strictly separate audience & session context)
    PORTAL_JWT_ACCESS_SECRET: z.string().optional().default(''),
    PORTAL_JWT_AUDIENCE: z.string().trim().min(1).default('rajeev-erp-patient-portal'),
    PORTAL_JWT_ACCESS_EXPIRES_IN: durationSchema.default('15m'),
    PORTAL_REFRESH_TOKEN_EXPIRES_IN: durationSchema.default('14d'),
    PORTAL_COOKIE_NAME: z.string().trim().min(1).default('rajeev_portal_refresh'),
    PORTAL_COOKIE_PATH: z.string().trim().min(1).default('/api/v1/patient-portal/auth'),
    PORTAL_LOGIN_URL: z.string().trim().default('http://localhost:5173/patient/login'),

    // Phase 24 — Multi-Website Hub, Medicine Store & Wellness Academy
    STORE_JWT_ACCESS_SECRET: z.string().optional().default(''),
    STORE_JWT_AUDIENCE: z.string().trim().min(1).default('rajeev-erp-medicine-store'),
    STORE_JWT_ACCESS_EXPIRES_IN: durationSchema.default('15m'),
    STORE_REFRESH_TOKEN_EXPIRES_IN: durationSchema.default('14d'),
    STORE_CART_EXPIRY_HOURS: z.coerce.number().int().min(1).max(720).default(72),
    STORE_RESERVATION_EXPIRY_MINUTES: z.coerce.number().int().min(1).max(120).default(15),
    STORE_GUEST_SESSION_EXPIRY_DAYS: z.coerce.number().int().min(1).max(90).default(14),
    STORE_ONLINE_PRESCRIPTION_SALE_ENABLED: booleanSchema.default(false),
    STORE_COD_ENABLED: booleanSchema.default(true),
    STORE_DEFAULT_SHIPPING_CHARGE: z.coerce.number().min(0).default(0),
    STORE_FREE_SHIPPING_THRESHOLD: z.coerce.number().min(0).default(499),
    STORE_BULK_IMPORT_MAX_ROWS: z.coerce.number().int().min(1).max(5000).default(1000),

    ACADEMY_JWT_ACCESS_SECRET: z.string().optional().default(''),
    ACADEMY_JWT_AUDIENCE: z.string().trim().min(1).default('rajeev-erp-wellness-academy'),
    ACADEMY_JWT_ACCESS_EXPIRES_IN: durationSchema.default('15m'),
    ACADEMY_REFRESH_TOKEN_EXPIRES_IN: durationSchema.default('14d'),
    COURSE_VIDEO_MAX_SIZE_MB: z.coerce.number().int().min(1).max(5120).default(500),
    COURSE_PDF_MAX_SIZE_MB: z.coerce.number().int().min(1).max(200).default(50),
    COURSE_SIGNED_URL_EXPIRES_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
    COURSE_CONCURRENT_SESSION_LIMIT: z.coerce.number().int().min(1).max(10).default(3),

    WEBSITE_MEDIA_MAX_SIZE_MB: z.coerce.number().int().min(1).max(50).default(10),
    CLOUDFRONT_PUBLIC_MEDIA_DOMAIN: z.string().trim().optional().default(''),
    CLOUDFRONT_PRIVATE_DOMAIN: z.string().trim().optional().default(''),
    WEBSITE_ALLOWED_DEV_ORIGINS: z.string().trim().optional().default(''),
  })
  .superRefine((data, ctx) => {
    const origins = data.CORS_ORIGINS.split(',')
      .map((o) => o.trim())
      .filter(Boolean);

    if (origins.includes('*')) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ORIGINS'],
        message: 'Wildcard "*" is not allowed in CORS_ORIGINS when credentials are enabled.',
      });
    }

    for (const origin of origins) {
      try {
        const parsed = new URL(origin);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          ctx.addIssue({
            code: 'custom',
            path: ['CORS_ORIGINS'],
            message: `Invalid CORS origin protocol: ${origin}`,
          });
        }
        if (parsed.origin !== origin) {
          ctx.addIssue({
            code: 'custom',
            path: ['CORS_ORIGINS'],
            message: `CORS origin must not include path or trailing slash: ${origin}`,
          });
        }
      } catch {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGINS'],
          message: `Invalid CORS origin URL: ${origin}`,
        });
      }
    }

    if (data.COOKIE_SAME_SITE === 'none' && !data.COOKIE_SECURE) {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: 'COOKIE_SECURE must be true when COOKIE_SAME_SITE is "none".',
      });
    }

    if (data.NODE_ENV === 'production') {
      if (!data.COOKIE_SECURE) {
        ctx.addIssue({
          code: 'custom',
          path: ['COOKIE_SECURE'],
          message: 'COOKIE_SECURE must be true in production.',
        });
      }
      if (!data.DATABASE_SSL_REJECT_UNAUTHORIZED) {
        ctx.addIssue({
          code: 'custom',
          path: ['DATABASE_SSL_REJECT_UNAUTHORIZED'],
          message: 'DATABASE_SSL_REJECT_UNAUTHORIZED must be true in production.',
        });
      }
      if (data.RATE_LIMIT_STORE === 'memory' && !data.ALLOW_IN_MEMORY_RATE_LIMIT_IN_PROD) {
        ctx.addIssue({
          code: 'custom',
          path: ['RATE_LIMIT_STORE'],
          message:
            'In production, set RATE_LIMIT_STORE=postgres for shared multi-worker rate limiting (or explicitly opt in via ALLOW_IN_MEMORY_RATE_LIMIT_IN_PROD=true for single-process only).',
        });
      }
      if (data.SWAGGER_ENABLED) {
        ctx.addIssue({
          code: 'custom',
          path: ['SWAGGER_ENABLED'],
          message: 'SWAGGER_ENABLED must be false in production.',
        });
      }
      if (data.STORAGE_PROVIDER !== 's3') {
        ctx.addIssue({
          code: 'custom',
          path: ['STORAGE_PROVIDER'],
          message: 'STORAGE_PROVIDER must be "s3" in production. Local storage is forbidden.',
        });
      }
    }

    const hasAccessKey = Boolean(data.AWS_ACCESS_KEY_ID);
    const hasSecretKey = Boolean(data.AWS_SECRET_ACCESS_KEY);
    if (hasAccessKey !== hasSecretKey) {
      ctx.addIssue({
        code: 'custom',
        path: ['AWS_ACCESS_KEY_ID'],
        message:
          'Both AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY must be set together, or leave both empty to use IAM roles.',
      });
    }

    if (data.STORAGE_PROVIDER === 's3') {
      if (!data.AWS_S3_BUCKET) {
        ctx.addIssue({
          code: 'custom',
          path: ['AWS_S3_BUCKET'],
          message: 'AWS_S3_BUCKET is required when STORAGE_PROVIDER is "s3".',
        });
      } else if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(data.AWS_S3_BUCKET)) {
        ctx.addIssue({
          code: 'custom',
          path: ['AWS_S3_BUCKET'],
          message: 'AWS_S3_BUCKET must be a valid S3 bucket name.',
        });
      }
    }

    // Validate ERP_LOGIN_URL
    try {
      const loginUrl = new URL(data.ERP_LOGIN_URL);
      if (loginUrl.protocol !== 'http:' && loginUrl.protocol !== 'https:') {
        ctx.addIssue({
          code: 'custom',
          path: ['ERP_LOGIN_URL'],
          message: 'ERP_LOGIN_URL must use http:// or https:// protocol.',
        });
      }
      if (loginUrl.username || loginUrl.password) {
        ctx.addIssue({
          code: 'custom',
          path: ['ERP_LOGIN_URL'],
          message: 'ERP_LOGIN_URL must not contain embedded credentials.',
        });
      }
      if (data.NODE_ENV === 'production' && loginUrl.protocol !== 'https:') {
        ctx.addIssue({
          code: 'custom',
          path: ['ERP_LOGIN_URL'],
          message: 'ERP_LOGIN_URL must use https:// in production.',
        });
      }
    } catch {
      ctx.addIssue({
        code: 'custom',
        path: ['ERP_LOGIN_URL'],
        message: 'ERP_LOGIN_URL must be a valid absolute URL.',
      });
    }

    // Validate ID_CARD_VERIFICATION_BASE_URL
    try {
      const verifyUrl = new URL(data.ID_CARD_VERIFICATION_BASE_URL);
      if (verifyUrl.protocol !== 'http:' && verifyUrl.protocol !== 'https:') {
        ctx.addIssue({
          code: 'custom',
          path: ['ID_CARD_VERIFICATION_BASE_URL'],
          message: 'ID_CARD_VERIFICATION_BASE_URL must use http:// or https:// protocol.',
        });
      }
      if (verifyUrl.username || verifyUrl.password) {
        ctx.addIssue({
          code: 'custom',
          path: ['ID_CARD_VERIFICATION_BASE_URL'],
          message: 'ID_CARD_VERIFICATION_BASE_URL must not contain embedded credentials.',
        });
      }
      if (data.NODE_ENV === 'production' && verifyUrl.protocol !== 'https:') {
        ctx.addIssue({
          code: 'custom',
          path: ['ID_CARD_VERIFICATION_BASE_URL'],
          message: 'ID_CARD_VERIFICATION_BASE_URL must use https:// in production.',
        });
      }
    } catch {
      ctx.addIssue({
        code: 'custom',
        path: ['ID_CARD_VERIFICATION_BASE_URL'],
        message: 'ID_CARD_VERIFICATION_BASE_URL must be a valid absolute URL.',
      });
    }

    if (data.EMAIL_FROM_ADDRESS && !z.email().safeParse(data.EMAIL_FROM_ADDRESS).success) {
      ctx.addIssue({
        code: 'custom',
        path: ['EMAIL_FROM_ADDRESS'],
        message: 'EMAIL_FROM_ADDRESS must be a valid email address.',
      });
    }

    // Validate dedicated Phase 4 cryptographic secrets whenever provided (mandatory in production)
    if (data.AADHAAR_HMAC_SECRET) {
      if (isWeakSecret(data.AADHAAR_HMAC_SECRET)) {
        ctx.addIssue({
          code: 'custom',
          path: ['AADHAAR_HMAC_SECRET'],
          message:
            'AADHAAR_HMAC_SECRET must be at least 32 strong characters. Generate with: npm run generate:secret',
        });
      }
      if (data.AADHAAR_HMAC_SECRET === data.JWT_ACCESS_SECRET) {
        ctx.addIssue({
          code: 'custom',
          path: ['AADHAAR_HMAC_SECRET'],
          message: 'AADHAAR_HMAC_SECRET must be separate from JWT_ACCESS_SECRET.',
        });
      }
    } else if (data.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['AADHAAR_HMAC_SECRET'],
        message: 'AADHAAR_HMAC_SECRET is required in production.',
      });
    }

    if (data.IDENTITY_DOCUMENT_ENCRYPTION_KEY) {
      if (isWeakSecret(data.IDENTITY_DOCUMENT_ENCRYPTION_KEY)) {
        ctx.addIssue({
          code: 'custom',
          path: ['IDENTITY_DOCUMENT_ENCRYPTION_KEY'],
          message:
            'IDENTITY_DOCUMENT_ENCRYPTION_KEY must be at least 32 strong characters. Generate with: npm run generate:secret',
        });
      }
      if (data.IDENTITY_DOCUMENT_ENCRYPTION_KEY === data.JWT_ACCESS_SECRET) {
        ctx.addIssue({
          code: 'custom',
          path: ['IDENTITY_DOCUMENT_ENCRYPTION_KEY'],
          message: 'IDENTITY_DOCUMENT_ENCRYPTION_KEY must be separate from JWT_ACCESS_SECRET.',
        });
      }
      if (
        data.AADHAAR_HMAC_SECRET &&
        data.IDENTITY_DOCUMENT_ENCRYPTION_KEY === data.AADHAAR_HMAC_SECRET
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['IDENTITY_DOCUMENT_ENCRYPTION_KEY'],
          message:
            'IDENTITY_DOCUMENT_ENCRYPTION_KEY must be separate from AADHAAR_HMAC_SECRET.',
        });
      }
    } else if (data.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['IDENTITY_DOCUMENT_ENCRYPTION_KEY'],
        message: 'IDENTITY_DOCUMENT_ENCRYPTION_KEY is required in production.',
      });
    }

    // Validate dedicated Phase 11 bank account cryptographic secrets
    if (data.BANK_ACCOUNT_ENCRYPTION_KEY) {
      if (isWeakSecret(data.BANK_ACCOUNT_ENCRYPTION_KEY)) {
        ctx.addIssue({
          code: 'custom',
          path: ['BANK_ACCOUNT_ENCRYPTION_KEY'],
          message:
            'BANK_ACCOUNT_ENCRYPTION_KEY must be at least 32 strong characters. Generate with: npm run generate:secret',
        });
      }
      if (data.BANK_ACCOUNT_ENCRYPTION_KEY === data.JWT_ACCESS_SECRET) {
        ctx.addIssue({
          code: 'custom',
          path: ['BANK_ACCOUNT_ENCRYPTION_KEY'],
          message: 'BANK_ACCOUNT_ENCRYPTION_KEY must be separate from JWT_ACCESS_SECRET.',
        });
      }
      if (
        data.AADHAAR_HMAC_SECRET &&
        data.BANK_ACCOUNT_ENCRYPTION_KEY === data.AADHAAR_HMAC_SECRET
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['BANK_ACCOUNT_ENCRYPTION_KEY'],
          message: 'BANK_ACCOUNT_ENCRYPTION_KEY must be separate from AADHAAR_HMAC_SECRET.',
        });
      }
      if (
        data.IDENTITY_DOCUMENT_ENCRYPTION_KEY &&
        data.BANK_ACCOUNT_ENCRYPTION_KEY === data.IDENTITY_DOCUMENT_ENCRYPTION_KEY
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['BANK_ACCOUNT_ENCRYPTION_KEY'],
          message:
            'BANK_ACCOUNT_ENCRYPTION_KEY must be separate from IDENTITY_DOCUMENT_ENCRYPTION_KEY.',
        });
      }
    } else if (data.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['BANK_ACCOUNT_ENCRYPTION_KEY'],
        message: 'BANK_ACCOUNT_ENCRYPTION_KEY is required in production.',
      });
    }

    if (data.BANK_ACCOUNT_HMAC_SECRET) {
      if (isWeakSecret(data.BANK_ACCOUNT_HMAC_SECRET)) {
        ctx.addIssue({
          code: 'custom',
          path: ['BANK_ACCOUNT_HMAC_SECRET'],
          message:
            'BANK_ACCOUNT_HMAC_SECRET must be at least 32 strong characters. Generate with: npm run generate:secret',
        });
      }
      if (data.BANK_ACCOUNT_HMAC_SECRET === data.JWT_ACCESS_SECRET) {
        ctx.addIssue({
          code: 'custom',
          path: ['BANK_ACCOUNT_HMAC_SECRET'],
          message: 'BANK_ACCOUNT_HMAC_SECRET must be separate from JWT_ACCESS_SECRET.',
        });
      }
      if (data.AADHAAR_HMAC_SECRET && data.BANK_ACCOUNT_HMAC_SECRET === data.AADHAAR_HMAC_SECRET) {
        ctx.addIssue({
          code: 'custom',
          path: ['BANK_ACCOUNT_HMAC_SECRET'],
          message: 'BANK_ACCOUNT_HMAC_SECRET must be separate from AADHAAR_HMAC_SECRET.',
        });
      }
      if (
        data.IDENTITY_DOCUMENT_ENCRYPTION_KEY &&
        data.BANK_ACCOUNT_HMAC_SECRET === data.IDENTITY_DOCUMENT_ENCRYPTION_KEY
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['BANK_ACCOUNT_HMAC_SECRET'],
          message:
            'BANK_ACCOUNT_HMAC_SECRET must be separate from IDENTITY_DOCUMENT_ENCRYPTION_KEY.',
        });
      }
      if (
        data.BANK_ACCOUNT_ENCRYPTION_KEY &&
        data.BANK_ACCOUNT_HMAC_SECRET === data.BANK_ACCOUNT_ENCRYPTION_KEY
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['BANK_ACCOUNT_HMAC_SECRET'],
          message:
            'BANK_ACCOUNT_HMAC_SECRET must be separate from BANK_ACCOUNT_ENCRYPTION_KEY.',
        });
      }
    } else if (data.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['BANK_ACCOUNT_HMAC_SECRET'],
        message: 'BANK_ACCOUNT_HMAC_SECRET is required in production.',
      });
    }

    // Validate dedicated Phase 12 statutory identifier cryptographic secrets
    const existingSecrets = [
      data.JWT_ACCESS_SECRET,
      data.AADHAAR_HMAC_SECRET,
      data.IDENTITY_DOCUMENT_ENCRYPTION_KEY,
      data.BANK_ACCOUNT_ENCRYPTION_KEY,
      data.BANK_ACCOUNT_HMAC_SECRET,
    ].filter(Boolean);

    if (data.STATUTORY_IDENTIFIER_ENCRYPTION_KEY) {
      if (isWeakSecret(data.STATUTORY_IDENTIFIER_ENCRYPTION_KEY)) {
        ctx.addIssue({
          code: 'custom',
          path: ['STATUTORY_IDENTIFIER_ENCRYPTION_KEY'],
          message:
            'STATUTORY_IDENTIFIER_ENCRYPTION_KEY must be at least 32 strong characters. Generate with: npm run generate:secret',
        });
      }
      if (existingSecrets.includes(data.STATUTORY_IDENTIFIER_ENCRYPTION_KEY)) {
        ctx.addIssue({
          code: 'custom',
          path: ['STATUTORY_IDENTIFIER_ENCRYPTION_KEY'],
          message:
            'STATUTORY_IDENTIFIER_ENCRYPTION_KEY must be separate from JWT, Aadhaar, identity document, and bank secrets.',
        });
      }
    } else if (data.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['STATUTORY_IDENTIFIER_ENCRYPTION_KEY'],
        message: 'STATUTORY_IDENTIFIER_ENCRYPTION_KEY is required in production.',
      });
    }

    if (data.STATUTORY_IDENTIFIER_HMAC_SECRET) {
      if (isWeakSecret(data.STATUTORY_IDENTIFIER_HMAC_SECRET)) {
        ctx.addIssue({
          code: 'custom',
          path: ['STATUTORY_IDENTIFIER_HMAC_SECRET'],
          message:
            'STATUTORY_IDENTIFIER_HMAC_SECRET must be at least 32 strong characters. Generate with: npm run generate:secret',
        });
      }
      if (
        existingSecrets.includes(data.STATUTORY_IDENTIFIER_HMAC_SECRET) ||
        (data.STATUTORY_IDENTIFIER_ENCRYPTION_KEY &&
          data.STATUTORY_IDENTIFIER_HMAC_SECRET === data.STATUTORY_IDENTIFIER_ENCRYPTION_KEY)
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['STATUTORY_IDENTIFIER_HMAC_SECRET'],
          message:
            'STATUTORY_IDENTIFIER_HMAC_SECRET must be separate from all other cryptographic secrets.',
        });
      }
    } else if (data.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['STATUTORY_IDENTIFIER_HMAC_SECRET'],
        message: 'STATUTORY_IDENTIFIER_HMAC_SECRET is required in production.',
      });
    }

    if (data.NODE_ENV === 'production') {
      if (!data.SMTP_HOST) {
        ctx.addIssue({
          code: 'custom',
          path: ['SMTP_HOST'],
          message: 'SMTP_HOST is required in production.',
        });
      }
      if (!data.SMTP_USER) {
        ctx.addIssue({
          code: 'custom',
          path: ['SMTP_USER'],
          message: 'SMTP_USER is required in production.',
        });
      }
      if (!data.SMTP_PASS) {
        ctx.addIssue({
          code: 'custom',
          path: ['SMTP_PASS'],
          message: 'SMTP_PASS is required in production.',
        });
      }
      if (!data.EMAIL_FROM_ADDRESS) {
        ctx.addIssue({
          code: 'custom',
          path: ['EMAIL_FROM_ADDRESS'],
          message: 'EMAIL_FROM_ADDRESS is required in production.',
        });
      }
    }
  });

export type EnvConfig = Omit<z.infer<typeof envSchema>, 'CORS_ORIGINS'> & {
  CORS_ORIGINS: string[];
  JWT_ACCESS_EXPIRES_MS: number;
  REFRESH_TOKEN_EXPIRES_MS: number;
  ACCOUNT_LOCK_DURATION_MS: number;
  BRANCH_IMAGE_MAX_SIZE_BYTES: number;
  BRANCH_CERTIFICATION_MAX_SIZE_BYTES: number;
  ADMIN_TEMP_PASSWORD_EXPIRY_MS: number;
  ADMIN_PASSWORD_CHANGE_TOKEN_EXPIRY_MS: number;
  ADMIN_INVITATION_COOLDOWN_MS: number;
  ADMIN_PHOTO_MAX_SIZE_BYTES: number;
  ADMIN_DOCUMENT_MAX_SIZE_BYTES: number;
  HRMS_DOCUMENT_MAX_SIZE_BYTES: number;
  HRMS_DOCUMENT_REMINDER_DAYS_LIST: number[];
  ATTENDANCE_SELFIE_MAX_SIZE_BYTES: number;
  HRMS_LEAVE_ATTACHMENT_MAX_SIZE_BYTES: number;
  HRMS_REGULARIZATION_ATTACHMENT_MAX_SIZE_BYTES: number;
  PAYROLL_BANK_PROOF_MAX_SIZE_BYTES: number;
  HRMS_LOAN_ATTACHMENT_MAX_SIZE_BYTES: number;
  HRMS_EXPENSE_ATTACHMENT_MAX_SIZE_BYTES: number;
  HRMS_TAX_PROOF_MAX_SIZE_BYTES: number;
  HRMS_COMPLIANCE_REMINDER_DAYS_LIST: number[];
  PATIENT_DOCUMENT_MAX_SIZE_BYTES: number;
  PATIENT_DOCUMENT_REMINDER_DAYS_LIST: number[];
  IS_PRODUCTION: boolean;
  IS_TEST: boolean;
  IS_DEVELOPMENT: boolean;
};

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): EnvConfig {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'ENV'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${formatted}`);
  }

  const parsed = result.data;
  return {
    ...parsed,
    CORS_ORIGINS: parsed.CORS_ORIGINS.split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    JWT_ACCESS_EXPIRES_MS: parseDurationToMs(parsed.JWT_ACCESS_EXPIRES_IN),
    REFRESH_TOKEN_EXPIRES_MS: parseDurationToMs(parsed.REFRESH_TOKEN_EXPIRES_IN),
    ACCOUNT_LOCK_DURATION_MS: parsed.ACCOUNT_LOCK_DURATION_MINUTES * 60 * 1000,
    BRANCH_IMAGE_MAX_SIZE_BYTES: parsed.BRANCH_IMAGE_MAX_SIZE_MB * 1024 * 1024,
    BRANCH_CERTIFICATION_MAX_SIZE_BYTES: parsed.BRANCH_CERTIFICATION_MAX_SIZE_MB * 1024 * 1024,
    ADMIN_TEMP_PASSWORD_EXPIRY_MS: parsed.ADMIN_TEMP_PASSWORD_EXPIRY_HOURS * 60 * 60 * 1000,
    ADMIN_PASSWORD_CHANGE_TOKEN_EXPIRY_MS:
      parsed.ADMIN_PASSWORD_CHANGE_TOKEN_EXPIRY_MINUTES * 60 * 1000,
    ADMIN_INVITATION_COOLDOWN_MS: parsed.ADMIN_INVITATION_COOLDOWN_SECONDS * 1000,
    ADMIN_PHOTO_MAX_SIZE_BYTES: parsed.ADMIN_PHOTO_MAX_SIZE_MB * 1024 * 1024,
    ADMIN_DOCUMENT_MAX_SIZE_BYTES: parsed.ADMIN_DOCUMENT_MAX_SIZE_MB * 1024 * 1024,
    HRMS_DOCUMENT_MAX_SIZE_BYTES: parsed.HRMS_DOCUMENT_MAX_SIZE_MB * 1024 * 1024,
    ATTENDANCE_SELFIE_MAX_SIZE_BYTES: parsed.ATTENDANCE_SELFIE_MAX_SIZE_MB * 1024 * 1024,
    HRMS_LEAVE_ATTACHMENT_MAX_SIZE_BYTES: parsed.HRMS_LEAVE_ATTACHMENT_MAX_SIZE_MB * 1024 * 1024,
    HRMS_REGULARIZATION_ATTACHMENT_MAX_SIZE_BYTES:
      parsed.HRMS_REGULARIZATION_ATTACHMENT_MAX_SIZE_MB * 1024 * 1024,
    PAYROLL_BANK_PROOF_MAX_SIZE_BYTES: parsed.PAYROLL_BANK_PROOF_MAX_SIZE_MB * 1024 * 1024,
    HRMS_LOAN_ATTACHMENT_MAX_SIZE_BYTES: parsed.HRMS_LOAN_ATTACHMENT_MAX_SIZE_MB * 1024 * 1024,
    HRMS_EXPENSE_ATTACHMENT_MAX_SIZE_BYTES: parsed.HRMS_EXPENSE_ATTACHMENT_MAX_SIZE_MB * 1024 * 1024,
    HRMS_TAX_PROOF_MAX_SIZE_BYTES: parsed.HRMS_TAX_PROOF_MAX_SIZE_MB * 1024 * 1024,
    HRMS_COMPLIANCE_REMINDER_DAYS_LIST: Array.from(
      new Set(
        parsed.HRMS_COMPLIANCE_REMINDER_DAYS.split(',')
          .map((d) => Number.parseInt(d.trim(), 10))
          .filter((n) => Number.isInteger(n) && n >= 0),
      ),
    ).sort((a, b) => b - a),
    HRMS_DOCUMENT_REMINDER_DAYS_LIST: Array.from(
      new Set(
        parsed.HRMS_DOCUMENT_REMINDER_DAYS.split(',')
          .map((d) => Number.parseInt(d.trim(), 10))
          .filter((n) => Number.isInteger(n) && n >= 0),
      ),
    ).sort((a, b) => b - a),
    PATIENT_DOCUMENT_MAX_SIZE_BYTES: parsed.PATIENT_DOCUMENT_MAX_SIZE_MB * 1024 * 1024,
    PATIENT_DOCUMENT_REMINDER_DAYS_LIST: Array.from(
      new Set(
        parsed.PATIENT_DOCUMENT_REMINDER_DAYS.split(',')
          .map((d) => Number.parseInt(d.trim(), 10))
          .filter((n) => Number.isInteger(n) && n >= 0),
      ),
    ).sort((a, b) => b - a),
    IS_PRODUCTION: parsed.NODE_ENV === 'production',
    IS_TEST: parsed.NODE_ENV === 'test',
    IS_DEVELOPMENT: parsed.NODE_ENV === 'development',
  };
}

export const env = loadEnv();
