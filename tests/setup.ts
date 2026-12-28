import dotenv from 'dotenv';

dotenv.config({ quiet: true });

// Ensure tests never accidentally mutate production/development env defaults
process.env.NODE_ENV = 'test';

if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL =
    process.env.TEST_DATABASE_URL ||
    'postgresql://postgres:placeholder@localhost:5432/rajeev_final_erp_backend_test?schema=public';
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
