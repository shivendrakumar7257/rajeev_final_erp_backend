# rajeev_final_erp_backend — Phase 1 Foundation

Production-oriented backend foundation for **Dr. Rajeev's Healthcare ERP** and centralized website management platform.

> **Strict Phase 1 Scope:** This repository implements **only** the core foundation, PostgreSQL/Prisma setup, one-time Super Admin bootstrap, authentication, refresh token rotation, session management, profile management, login history, audit logging, security middlewares, rate limiting, Swagger/OpenAPI docs, health checks, and automated tests. No future business modules (branches, departments, roles, employees, patients, billing, websites, etc.) are implemented or seeded.

---

## 1. Architecture Overview

Modular monolith structured for clean separation of concerns:

```text
src/
  app.ts                # Express app assembly (security headers, CORS, logging, routes, errors)
  server.ts             # Startup DB check, HTTP server, graceful shutdown (SIGINT/SIGTERM)
  config/               # Zod-validated env, PostgreSQL/Prisma pool, CORS, Pino logger, Helmet/security
  middlewares/          # requestId, authenticate, requireSuperAdmin, csrf, rateLimiter, validate, errorHandler, notFound
  modules/
    auth/               # Login, refresh rotation/replay detection, logout, logout-all, change-password, login-history, bootstrap service
    profile/            # GET/PATCH /auth/me (strict fullName allowlist)
    sessions/           # List & revoke user-owned active sessions
    audit/              # Append-only sanitized audit logging service/repository
    health/             # /health (liveness) and /health/ready (DB readiness)
  routes/               # Centralized /api/v1 router
  docs/                 # OpenAPI 3.0.3 specification builder
  types/                # Express Request/Locals augmentations
  utils/                # Argon2id password policy, JWT & opaque token crypto, cookies, normalization, device parsing, API envelopes
scripts/
  create-super-admin.ts # Interactive one-time Super Admin + Organization bootstrap CLI
prisma/
  schema.prisma         # Phase 1 PostgreSQL schema only
  migrations/           # Version-controlled SQL migrations (incl. partial unique & CHECK constraints)
docs/
  postman/              # Importable Postman collection & local environment (no real credentials)
tests/
  unit/                 # Security, crypto, normalization, env validation, redaction tests
  integration/          # Full HTTP + PostgreSQL integration suite (isolated test DB only)
```

### Dynamic Architecture Readiness
- No business role enums, module enums, branch names, department names, or static permission matrices exist.
- Only `isSuperAdmin` (default `false`, never writable via API, DB-enforced single `true` row) exists for Phase 1.
- `authenticate` resolves live user active status, session validity, and `isSuperAdmin` fresh from PostgreSQL on every request so future dynamic RBAC/ABAC policies can plug in cleanly without rewriting authentication.

---

## 2. Database Tables (Phase 1 Only)

| Table | Purpose |
| --- | --- |
| `organizations` | Primary healthcare organization record |
| `users` | Reusable authentication identity (`LOWER(email)` unique index, partial unique index enforcing at most one `is_super_admin = true`) |
| `auth_sessions` | Active and revoked authentication sessions with 7-day absolute expiry |
| `refresh_tokens` | SHA-256 digests of opaque refresh tokens with rotation lineage (`replaced_by_token_id`) for replay detection |
| `login_history` | Masked/pseudonymized login attempts (`SUCCESS`, `FAILED`, `LOCKED`, `DISABLED`) |
| `audit_logs` | Append-only sanitized security audit log |
| `system_bootstrap` | Singleton initialization marker (`CHECK (id = 'INITIAL_BOOTSTRAP')`) preventing duplicate bootstrap |
| `rate_limit_buckets` | Shared PostgreSQL store for multi-worker PM2 / production rate limiting (no Redis required) |

### Data Retention & Cleanup Recommendations
Schedule periodic maintenance (e.g., daily cron or AWS Lambda/EventBridge job) in production:
- Purge expired rows from `rate_limit_buckets` where `expires_at < NOW()`.
- Archive/purge `refresh_tokens` and `auth_sessions` older than **90 days** after `expires_at` / `revoked_at` (keep active session chains intact for replay detection).
- Archive/retain `login_history` for **180–365 days** per compliance requirements.
- Retain `audit_logs` as immutable records (e.g., move partitions older than 1–2 years to cold S3 archive per healthcare compliance policy).

---

## 3. Prerequisites

- **Node.js** `>= 22.0.0` LTS (tested on `v24.23.0`)
- **PostgreSQL** (`>= 14`; local host uses PostgreSQL `19.0`)
- Database `Rajeev_final_erp_backend` created on `localhost:5432`
- Dedicated isolated test database (e.g., `rajeev_final_erp_backend_test`) for integration tests

---

## 4. Installation & Environment Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Create `.env` from `.env.example`:
   ```bash
   cp .env.example .env
   ```
   *(On Windows PowerShell: `Copy-Item .env.example .env`)*

3. Generate a strong JWT secret and paste it into `JWT_ACCESS_SECRET` in `.env`:
   ```bash
   npm run generate:secret
   ```

4. Set `DATABASE_URL` in `.env` (URL-encode special characters in the password, e.g., `@` → `%40`, `#` → `%23`):
   ```env
   DATABASE_URL="postgresql://postgres:YOUR_ENCODED_PASSWORD@localhost:5432/Rajeev_final_erp_backend?schema=public"
   ```

---

## 5. Prisma & Database Migrations

```bash
# Validate Prisma schema
npm run prisma:validate

# Generate Prisma Client
npm run prisma:generate

# Apply migrations in development (never uses db push)
npm run prisma:migrate

# Apply committed migrations in production
npm run prisma:deploy

# Inspect data with Prisma Studio
npm run prisma:studio
```

> **Note:** Initial migration SQL also enforces PostgreSQL-level security invariants:
> - `CREATE UNIQUE INDEX "users_email_lower_idx" ON "users" (LOWER("email"));`
> - `CREATE UNIQUE INDEX "users_single_super_admin_idx" ON "users" ("is_super_admin") WHERE "is_super_admin" = true;`
> - `ALTER TABLE "system_bootstrap" ADD CONSTRAINT "system_bootstrap_singleton_chk" CHECK ("id" = 'INITIAL_BOOTSTRAP');`

---

## 6. One-Time Super Admin Bootstrap

Super Admin is **never** created automatically during startup or migrations, and no public signup API exists. Run the interactive CLI once from a real terminal:

```bash
npm run bootstrap:super-admin
```

- Password input is hidden in the terminal (requires interactive TTY).
- Validates all fields with Zod (minimum 15-character passphrase, Unicode and spaces allowed).
- Acquires a PostgreSQL transaction-scoped advisory lock (`pg_advisory_xact_lock`) so concurrent bootstrap attempts cannot create multiple Super Admins.
- Creates `Organization`, `User` (`isSuperAdmin: true`), `SystemBootstrap`, and `AuditLog` in a single atomic transaction.
- Subsequent invocations are permanently rejected; if the transaction fails, it rolls back cleanly for safe retry.

---

## 7. Running the Server

```bash
# Development (auto-reload with tsx)
npm run dev

# Type-check & lint
npm run typecheck
npm run lint

# Production build & start (works on Ubuntu Linux & Windows)
npm run build
npm start
```

---

## 8. Authentication Workflows

Base URL: `http://localhost:5000/api/v1`

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | None | Liveness probe |
| `GET` | `/health/ready` | None | Database readiness probe (`503` if down) |
| `POST` | `/api/v1/auth/login` | None | Login with email or mobile; sets HttpOnly refresh cookie + CSRF cookie |
| `POST` | `/api/v1/auth/refresh` | Cookie + CSRF* | Rotates opaque refresh token; revokes entire session on replay |
| `POST` | `/api/v1/auth/logout` | Bearer or Cookie + CSRF* | Revokes current session; works even with expired access token |
| `POST` | `/api/v1/auth/logout-all` | Bearer | Revokes all sessions for the current user |
| `PATCH` | `/api/v1/auth/change-password` | Bearer | Changes password, revokes all sessions, forces re-login |
| `GET` | `/api/v1/auth/me` | Bearer | Current user, organization, `isSuperAdmin`, and `sessionId` |
| `PATCH` | `/api/v1/auth/me` | Bearer | Updates `fullName` only; rejects unknown/protected fields (`422`) |
| `GET` | `/api/v1/auth/sessions` | Bearer | Lists active sessions for the current user |
| `DELETE` | `/api/v1/auth/sessions/:sessionId` | Bearer | Revokes a session owned by the current user (`404` otherwise) |
| `GET` | `/api/v1/auth/login-history` | Bearer | Paginated login history (`page`, `limit`, `status`, `dateFrom`, `dateTo`) |

\*Browser requests (sending `Origin`/`Referer`) with a refresh cookie must mirror the `rajeev_erp_csrf` cookie value in the `x-csrf-token` header.

### Password Policy
- Length: **15–128 characters** (spaces and Unicode passphrases allowed, never silently trimmed).
- Hashing: **Argon2id** (64 MiB memory, 3 iterations, parallelism 1).
- Common password screening and dummy Argon2id verification on unknown accounts to reduce timing enumeration.

---

## 9. Swagger & Postman

- **Swagger UI:** `http://localhost:5000/api-docs` (automatically forbidden when `NODE_ENV=production` unless disabled; `SWAGGER_ENABLED=false` is enforced by startup validation).
- **OpenAPI JSON:** `http://localhost:5000/api-docs.json`
- **Postman:** Import both files from `docs/postman/`:
  - `rajeev_final_erp_phase1.postman_collection.json`
  - `rajeev_final_erp_local.postman_environment.json`
  - Login and Refresh scripts automatically capture `accessToken` and `sessionId`; Postman manages the HttpOnly refresh cookie automatically.

---

## 10. Automated Testing

```bash
# Unit tests (no DB required)
npm run test:unit

# Integration tests (requires dedicated TEST_DATABASE_URL whose DB name contains "test")
npm run test:integration

# Full test suite
npm test
```

> **Safety Guard:** `tests/integration/auth.integration.test.ts` refuses to execute unless `TEST_DATABASE_URL` is set and its database name contains `test`. Never point `TEST_DATABASE_URL` at development or production databases.

---

## 11. Production & Future AWS Deployment (EC2 + RDS + Nginx + PM2)

When deploying to production (`NODE_ENV=production`), startup validation **fails fast** unless:
- `JWT_ACCESS_SECRET` is strong (`>= 32` chars, high entropy)
- `COOKIE_SECURE=true`
- `SWAGGER_ENABLED=false`
- `DATABASE_SSL_REJECT_UNAUTHORIZED=true` (use `sslmode=verify-full` + AWS RDS CA bundle via `DATABASE_SSL_CA_PATH` or `sslrootcert`)
- `RATE_LIMIT_STORE=postgres` (required for multi-worker PM2 clusters without Redis)
- `TRUST_PROXY=1` (exact Nginx hop count — never blindly set `true`)
- `CORS_ORIGINS` lists exact HTTPS frontend origins (no wildcards)

### Required Pre-Production Security Milestones (Future Phases)
Before exposing Super Admin login to the public internet in production:
1. Implement **Super Admin MFA** (TOTP / WebAuthn hardware key).
2. Implement secure **account recovery** workflow with out-of-band verification.
3. Move secrets to **AWS Secrets Manager** or **SSM Parameter Store** (do not store `.env` plaintext secrets in repos or AMIs).
4. Configure **RDS automated backups**, point-in-time recovery, and VPC security group restrictions (allow port `5432` only from EC2).
5. Enforce **HTTPS/TLS 1.2+** at Nginx/ALB and add security monitoring/alerting on `ACCOUNT_TEMPORARILY_LOCKED`, `REFRESH_TOKEN_REUSE_DETECTED`, and `UNAUTHORIZED_ACCESS_ATTEMPT` audit events.
