# GitHub Actions & AWS EC2 Production Deployment Guide

This guide documents the **zero-compile EC2 deployment architecture** for `rajeev_final_erp_backend`.

## Architecture Overview

Because the project has a large Prisma schema (~921 KB `prisma/schema.prisma`, ~99 MB generated `.d.ts`), **all TypeScript compilation, linting, typechecking, and testing run exclusively on GitHub Actions (`ubuntu-latest`)** with Node.js 24 and `NODE_OPTIONS=--max-old-space-size=8192`.

The AWS EC2 `t3.small` host (2 GB RAM, 4 GB swap, Ubuntu 26.04 LTS) performs **runtime-only** deployment:

- Downloads/receives a SHA-256-verified release tarball built for the exact commit SHA.
- Unpacks into a versioned release directory under `/var/www/rajeev-erp-backend/releases/<timestamp>-<short-sha>/`.
- Symlinks the permanent production `.env` (`/var/www/rajeev-erp-backend/.env`).
- Installs runtime dependencies via `npm ci --omit=dev` using the matching `package-lock.json`.
- Generates Prisma Client using the pinned local CLI (`./node_modules/.bin/prisma generate`, **no `tsc`**).
- Atomically switches `/var/www/rajeev-erp-backend/current`.
- Reloads PM2 in single `fork` mode and verifies `http://127.0.0.1:5000/health/ready`.
- Automatically rolls back the symlink and PM2 to the previous working release if the health check fails.

**Never executed on EC2:** `npm run build`, `npm run typecheck`, `tsc`, `prisma migrate dev`, `prisma migrate reset`, `prisma db push`, `prisma migrate deploy` (automatic), or `bootstrap:super-admin`.

### EC2 Directory Layout

```text
/var/www/rajeev-erp-backend/
├── .env                          # Permanent production secrets (NEVER overwritten)
├── current -> releases/<id>      # Atomic symlink to active working release
├── releases/
│   ├── <prev-release-id>/        # Preserved for instant rollback
│   └── <curr-release-id>/        # Active release (dist/, prisma/, deploy/, node_modules/, .env -> ../../.env)
└── shared/
    ├── .current_release          # Active release full path
    ├── .previous_release         # Previous working release full path
    └── incoming/                 # Temporary upload staging (cleaned after deploy)
```

Runtime logs live under `/var/log/rajeev-erp/` (PM2) and `/var/log/rajeev-erp/cron/` (cron jobs).

---

## 1. GitHub Production Environment & Secrets Configuration

1. Open the repository on GitHub → **Settings** → **Environments** → **New environment**.
2. Name the environment exactly: `production`.
3. Configure protection rules (recommended: **Required reviewers**, restrict deployment branches to `main`).
4. Add the following **Environment secrets** (do not put secrets in repository files or artifacts):

| Secret Name | Value | Notes |
| --- | --- | --- |
| `EC2_HOST` | Public IP or DNS hostname of the EC2 instance | Example: `ec2-xx-xx-xx-xx.ap-south-1.compute.amazonaws.com` |
| `EC2_USER` | SSH deployment user on EC2 | Example: `ubuntu` (must own `/var/www/rajeev-erp-backend` and `/var/log/rajeev-erp`) |
| `EC2_SSH_PRIVATE_KEY` | Full OpenSSH private key (including `BEGIN`/`END` lines) | Dedicated deploy key (do NOT reuse personal keys) |
| `EC2_KNOWN_HOSTS` | Verified SSH host key line(s) for `EC2_HOST` | Used with `StrictHostKeyChecking=yes` |

---

## 2. EC2 SSH Deploy Key Setup

### On your local workstation (generate a dedicated deploy key)

```bash
ssh-keygen -t ed25519 -C "github-actions-rajeev-erp-deploy" -f ~/.ssh/rajeev_erp_deploy_ed25519 -N ""
```

- Paste the contents of `~/.ssh/rajeev_erp_deploy_ed25519` into GitHub secret `EC2_SSH_PRIVATE_KEY`.
- Append `~/.ssh/rajeev_erp_deploy_ed25519.pub` to `/home/<EC2_USER>/.ssh/authorized_keys` on EC2.

### Collect verified SSH host keys for `EC2_KNOWN_HOSTS`

Verify the fingerprint against your AWS EC2 instance console output (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` inside EC2 or EC2 Serial Console), then collect:

```bash
ssh-keyscan -t ed25519,ecdsa <EC2_HOST>
```

Paste the verified output into GitHub secret `EC2_KNOWN_HOSTS`.

### Prepare EC2 directories and permissions (one-time)

```bash
sudo mkdir -p /var/www/rajeev-erp-backend/releases /var/www/rajeev-erp-backend/shared /var/log/rajeev-erp/cron
sudo chown -R "$USER:$USER" /var/www/rajeev-erp-backend /var/log/rajeev-erp
chmod 600 /var/www/rajeev-erp-backend/.env
```

> **Important:** Verify `/var/www/rajeev-erp-backend/.env` already contains your production values (`NODE_ENV=production`, `STORAGE_PROVIDER=s3`, `SWAGGER_ENABLED=false`, and **no** `TEST_DATABASE_URL`). If `/var/www/rajeev-erp-backend` currently holds a direct git checkout, keep `.env` in place at `/var/www/rajeev-erp-backend/.env` — the versioned deploy script will only manage `releases/`, `shared/`, and the `current` symlink.

---

## 3. GitHub Actions Build (`.github/workflows/backend-ci.yml`)

Triggered automatically on `push` / `pull_request` to `main` or `develop`, manually via `workflow_dispatch`, and reused by `backend-deploy.yml` via `workflow_call`.

Steps executed on `ubuntu-latest`:

1. Logs runner hardware (`free -h`, `nproc`, `df -h`, `NODE_OPTIONS`).
2. Sets up Node.js 24 with npm cache and `NODE_OPTIONS=--max-old-space-size=8192`.
3. Starts an isolated ephemeral PostgreSQL 16 service container (`rajeev_final_erp_backend_test`) — **never connects to AWS RDS**.
4. Runs `npm ci`.
5. Runs `npx --no-install prisma validate` and `npx --no-install prisma generate`.
6. Applies migrations to the isolated CI database (`npx --no-install prisma migrate deploy`).
7. Runs full `npm run typecheck` (no `--noCheck`), `npm run lint`, and `npm run build` (no `--noCheck`).
8. Verifies `dist/server.js`, `dist/app.js`, and all compiled background job entrypoints under `dist/scripts/*.js`.
9. Runs `npm run verify:test-database`, `npm run test:unit`, and `npm run test:erp-e2e`.
10. Packages `dist/`, `prisma/`, `deploy/`, `prisma.config.ts`, `package.json`, `package-lock.json`, `SHA256SUMS`, and `BUILD_META.json` into `rajeev-erp-backend-<commit-sha>.tar.gz` + `.sha256`.
11. Fails immediately if any `.env`, `.pem`, `.key`, or `node_modules` path is detected in staging.
12. Uploads the artifact `rajeev-erp-backend-build-<commit-sha>` (14-day retention).

---

## 4. Artifact Transfer & First Deployment (`.github/workflows/backend-deploy.yml`)

1. Ensure GitHub `production` environment and all 4 secrets (`EC2_HOST`, `EC2_USER`, `EC2_SSH_PRIVATE_KEY`, `EC2_KNOWN_HOSTS`) are configured.
2. Open **Actions** → **Backend Production Deploy** → **Run workflow**.
3. Select branch `main`.
4. Set `confirm_deploy` to `YES`.
5. Leave `ci_run_id` blank to build, test, and deploy in one pipeline run — **or** enter the run ID of an already-passing `Backend CI` run for the exact same commit SHA to skip rebuilding.
6. Approve the `production` environment gate when prompted.

What happens during the deploy job:

- Verifies SHA-256 checksum, `BUILD_META.json` commit SHA match, and absence of `.env` / `node_modules` / key files inside the archive.
- Uploads the verified tarball, checksum file, `BUILD_META.json`, and deploy scripts over SCP using `-i ~/.ssh/id_deploy`, `StrictHostKeyChecking=yes`, and `EC2_KNOWN_HOSTS`.
- Loads NVM in the non-interactive SSH session and invokes `deploy/scripts/deploy.sh`.
- Removes temporary SSH credentials from the GitHub runner (`if: always()`).
- Leaves production database migrations untouched.

---

## 5. PM2 Setup

The ecosystem configuration is at `deploy/ecosystem.config.cjs`:

- `rajeev-erp-api` — `dist/server.js`, **`fork` mode, `instances: 1`** (required because Socket.IO uses the in-memory adapter), `--max-old-space-size=768`, `max_memory_restart: '900M'`, graceful `kill_timeout: 15000`.
- `rajeev-erp-clinical-jobs` — `dist/scripts/clinical-run-jobs.js` (`*/5 * * * *`, `autorestart: false`, 384 MB heap cap).
- `rajeev-erp-doctor-jobs` — `dist/scripts/doctor-run-jobs.js --job=expire-holds` (`*/15 * * * *`, `autorestart: false`, 384 MB heap cap).
- `rajeev-erp-patient-jobs` — `dist/scripts/patient-run-jobs.js` (`0 * * * *`, `autorestart: false`, 384 MB heap cap).

All processes use `cwd: /var/www/rajeev-erp-backend/current` so reloads and rollbacks switch cleanly without duplicate instances.

### Configure PM2 startup on reboot (run once on EC2)

```bash
export NVM_DIR="$HOME/.nvm" && . "$NVM_DIR/nvm.sh"
pm2 status
pm2 save
pm2 startup systemd
# Run the sudo env PATH=... command printed by pm2 startup systemd
```

If an older PM2 process named `rajeev-erp-backend` exists from an earlier root `ecosystem.config.cjs`, remove it once so there are no duplicate listeners on port `5000`:

```bash
pm2 delete rajeev-erp-backend || true
pm2 startOrReload /var/www/rajeev-erp-backend/current/deploy/ecosystem.config.cjs --update-env
pm2 save
```

---

## 6. Cron Installation (Compiled JS Entrypoints)

Review `deploy/cron/rajeev-erp.crontab.example` before installing. It executes compiled JavaScript under `dist/scripts/*.js` via `deploy/cron/run-job.sh` (loads NVM, uses `flock` overlap prevention + PostgreSQL `ScheduledJobLock`, caps heap at 384 MB).

```bash
# Inspect first
cat /var/www/rajeev-erp-backend/current/deploy/cron/rajeev-erp.crontab.example

# Install (merge manually if you already have unrelated crontab entries)
crontab /var/www/rajeev-erp-backend/current/deploy/cron/rajeev-erp.crontab.example
crontab -l
```

### Audited Background Jobs Coverage (Phases 1–24)

| Module / Phase | Runner | Mechanism | Notes |
| --- | --- | --- | --- |
| Phase 1 (Auth/Session cleanup) | None in repo | — | No standalone script exists |
| Phase 8 (Employee Documents) | `process-document-reminders.js` | Cron (daily 03:30 UTC) | `hrms:process-document-reminders` |
| Phase 9 (Attendance) | `finalize-attendance.js` | Cron (daily 20:30 UTC) | `hrms:finalize-attendance` |
| Phase 10 (Leave & Approvals) | 5 auto scripts | Cron | `process-leave-year-close.js` is manual/period-end only |
| Phase 11 (Payroll) | 3 auto scripts | Cron | `validate-payroll.js`, `generate-payslips.js` are manual only |
| Phase 12 (Compliance & Financial) | 2 auto scripts | Cron | Loan, reimbursement, bonus, statutory scripts are manual only |
| Phases 13–15 (HRMS Lifecycle/Exit) | Services exist, no CLI runner | — | `phase13/14/15-jobs.service.ts` have no `src/scripts/*` entrypoint |
| Phase 16 (Doctor Management) | `doctor-run-jobs.js` | PM2 (`--job=expire-holds`) + Cron (`reg-expiry`, `doc-expiry`) | `--job=leave-sync` requires explicit `--actorId` (manual) |
| Phase 17 (Patient Management) | `patient-run-jobs.js` | PM2 (hourly) | OTP, consent, representative, minor-adult, doc expiry, intents |
| Phases 18–21 (Reception, Appointments, Billing, Comms) | `clinical-run-jobs.js` | PM2 (every 5 min) | Holds, waitlist, leave-affected, comm outbox (fail-closed without creds) |
| Phase 22 (Laboratory) | None in repo | — | No standalone script exists |
| Phase 23 (Patient Portal) | None in repo | — | No standalone script exists |
| Phase 24 (Website Hub, Store, Academy) | `website-run-jobs.js` | Cron (every 10 min) | Blogs, media cleanup, carts, reservations, batches, enrolments, outbox |

Live payment (`RAZORPAY_ENABLED=false`) and messaging (`EMAIL_ENABLED=false`, `WHATSAPP_ENABLED=false`, `SMS_ENABLED=false`) providers remain disabled unless configured with valid credentials in `.env`.

---

## 7. Health Verification

```bash
curl -fsS http://127.0.0.1:5000/health/live
curl -fsS http://127.0.0.1:5000/health/ready
pm2 status
pm2 logs rajeev-erp-api --lines 50 --nostream
ls -la /var/www/rajeev-erp-backend/current
cat /var/www/rajeev-erp-backend/current/BUILD_META.json
```

Verify active cron logs:

```bash
ls -lh /var/log/rajeev-erp/cron/
```

---

## 8. Rollback (Application Only)

Automatic rollback triggers immediately inside `deploy/scripts/deploy.sh` if the post-deploy health check fails.

For manual rollback on EC2 (never runs `tsc` or `git`, never touches DB migrations):

```bash
# List available preserved releases
bash /var/www/rajeev-erp-backend/current/deploy/scripts/rollback-app.sh --list

# Roll back to the recorded previous working release
bash /var/www/rajeev-erp-backend/current/deploy/scripts/rollback-app.sh

# Or roll back to a specific release ID
bash /var/www/rajeev-erp-backend/current/deploy/scripts/rollback-app.sh <release-id>
```

> **Database Safety:** Rollback only switches compiled application code. Never automatically reverse or reset database migrations.

---

## 9. Future Deployments & Database Migrations

- **Code-only deploys:** Run **Backend Production Deploy** (`workflow_dispatch`, `confirm_deploy=YES`). All 24 existing migrations remain untouched.
- **Future schema changes:** Execute migrations separately using a dedicated migration credential (not the runtime app account) only **after** verifying an AWS RDS snapshot/backup, confirming backward compatibility with the running release, and testing on staging.
- **Super Admin bootstrap:** Never run automatically in CI/CD. Only run manually during initial environment provisioning if no Super Admin exists.
