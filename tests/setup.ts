import dotenv from 'dotenv';
import { assertTestDatabaseUrl } from './helpers/test-db-guard.js';

// Snapshot any pre-existing shell environment variables BEFORE dotenv loads .env
const preDotenvDevDb = process.env.DATABASE_URL;
const preDotenvTestDb = process.env.TEST_DATABASE_URL;

dotenv.config({ quiet: true });

// Ensure tests never accidentally mutate production/development env defaults
process.env.NODE_ENV = 'test';

const devDbForComparison = preDotenvDevDb ?? process.env.DATABASE_URL;
const candidateTestDb = preDotenvTestDb ?? process.env.TEST_DATABASE_URL;

if (candidateTestDb && candidateTestDb.trim().length > 0) {
  // Strictly validate TEST_DATABASE_URL — throws immediately if it points to dev/prod or lacks "test"
  assertTestDatabaseUrl(candidateTestDb, devDbForComparison);
  process.env.DATABASE_URL = candidateTestDb;
  process.env.TEST_DATABASE_URL = candidateTestDb;
} else {
  // NO fallback to DATABASE_URL! Point unit tests at an unroutable dummy test URL so they
  // can never accidentally connect to or mutate the development database.
  process.env.DATABASE_URL =
    'postgresql://test_guard:disabled@127.0.0.1:1/unit_test_no_db_access_test?schema=public';
}

// Use a deterministic test-only signing secret so automated tests never fail or leak
// based on local .env secrets. Never use this value outside tests.
process.env.JWT_ACCESS_SECRET =
  'unit_test_ephemeral_jwt_key_9f8e7d6c5b4a3210_do_not_use_in_prod';

process.env.JWT_ACCESS_EXPIRES_IN = '15m';
process.env.JWT_ISSUER = 'rajeev-erp';
process.env.JWT_AUDIENCE = 'rajeev-erp-staff';
process.env.REFRESH_TOKEN_EXPIRES_IN = '7d';
process.env.CORS_ORIGINS = process.env.CORS_ORIGINS || 'http://localhost:5173';
process.env.COOKIE_SECURE = 'false';
process.env.COOKIE_SAME_SITE = 'lax';
process.env.RATE_LIMIT_STORE = 'memory';
process.env.SWAGGER_ENABLED = 'true';
process.env.LOG_LEVEL = 'silent';

// Ephemeral test-only Phase 4 secrets (separate from JWT_ACCESS_SECRET)
process.env.AADHAAR_HMAC_SECRET =
  'unit_test_ephemeral_aadhaar_hmac_7a6b5c4d3e2f1098_do_not_use_in_prod';
process.env.IDENTITY_DOCUMENT_ENCRYPTION_KEY =
  'unit_test_ephemeral_identity_enc_4d3c2b1a09876543_do_not_use_in_prod';
process.env.ERP_LOGIN_URL = 'http://localhost:5173/login';
process.env.EMAIL_FROM_NAME = 'Dr Rajeev Healthcare ERP';
process.env.EMAIL_FROM_ADDRESS = 'noreply@test.rajeeverp.local';
process.env.SMTP_HOST = '';
process.env.SMTP_PORT = '587';
process.env.SMTP_SECURE = 'false';
process.env.SMTP_USER = '';
process.env.SMTP_PASS = '';
process.env.ADMIN_TEMP_PASSWORD_EXPIRY_HOURS = '24';
process.env.ADMIN_PASSWORD_CHANGE_TOKEN_EXPIRY_MINUTES = '10';
process.env.ADMIN_INVITATION_COOLDOWN_SECONDS = '60';
process.env.ADMIN_INVITATION_MAX_PER_HOUR = '5';
process.env.ADMIN_PHOTO_MAX_SIZE_MB = '5';
process.env.ADMIN_DOCUMENT_MAX_SIZE_MB = '10';

// Ephemeral test-only Phase 11 secrets (distinct from JWT, Aadhaar, and identity document keys)
process.env.BANK_ACCOUNT_ENCRYPTION_KEY =
  'unit_test_ephemeral_bank_enc_6e5d4c3b2a190876_do_not_use_in_prod';
process.env.BANK_ACCOUNT_HMAC_SECRET =
  'unit_test_ephemeral_bank_hmac_1a2b3c4d5e6f7890_do_not_use_in_prod';
process.env.BANK_ACCOUNT_KEY_VERSION = '1';
process.env.PAYROLL_DEFAULT_CURRENCY = 'INR';
process.env.PAYROLL_CALCULATION_BATCH_SIZE = '100';
process.env.PAYROLL_EXPORT_MAX_EMPLOYEES = '1000';
process.env.PAYROLL_BANK_PROOF_MAX_SIZE_MB = '10';
process.env.PAYROLL_PAYMENT_IMPORT_MAX_ROWS = '1000';
process.env.PAYROLL_JOB_BATCH_SIZE = '100';
process.env.PAYROLL_EXPORT_EXPIRY_MINUTES = '15';
process.env.PAYSLIP_BULK_BATCH_SIZE = '50';
process.env.PAYSLIP_NOTIFICATION_BATCH_SIZE = '100';

// Ephemeral test-only Phase 12 secrets (distinct from JWT, Aadhaar, identity doc, and bank keys)
process.env.STATUTORY_IDENTIFIER_ENCRYPTION_KEY =
  'unit_test_ephemeral_statutory_enc_8c7b6a5d4e3f2109_do_not_use_in_prod';
process.env.STATUTORY_IDENTIFIER_HMAC_SECRET =
  'unit_test_ephemeral_statutory_hmac_2b3c4d5e6f7a8901_do_not_use_in_prod';
process.env.STATUTORY_IDENTIFIER_KEY_VERSION = '1';
process.env.HRMS_LOAN_ATTACHMENT_MAX_SIZE_MB = '10';
process.env.HRMS_EXPENSE_ATTACHMENT_MAX_SIZE_MB = '10';
process.env.HRMS_EXPENSE_MAX_ATTACHMENTS = '10';
process.env.HRMS_TAX_PROOF_MAX_SIZE_MB = '10';
process.env.HRMS_FINANCIAL_JOB_BATCH_SIZE = '100';
process.env.HRMS_FINANCIAL_EXPORT_MAX_ROWS = '10000';
process.env.HRMS_COMPLIANCE_REMINDER_DAYS = '30,15,7,3,1,0';
