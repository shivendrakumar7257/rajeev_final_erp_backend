#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/var/www/rajeev-erp-backend/current}"

# Load NVM cleanly in non-interactive sessions
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [[ -s "$NVM_DIR/nvm.sh" ]]; then
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh"
  nvm use --silent default >/dev/null 2>&1 || true
fi

echo "[preflight] Checking required runtime prerequisites in ${APP_DIR}..."
command -v node >/dev/null || { echo "ERROR: node not installed" >&2; exit 1; }
command -v npm >/dev/null || { echo "ERROR: npm not installed" >&2; exit 1; }
command -v pm2 >/dev/null || { echo "ERROR: pm2 not installed" >&2; exit 1; }
command -v curl >/dev/null || { echo "ERROR: curl not installed" >&2; exit 1; }

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [[ "$NODE_MAJOR" -lt 22 ]]; then
  echo "ERROR: Node.js >=22 is required (found $(node -v))" >&2
  exit 1
fi
if [[ "$NODE_MAJOR" -lt 24 ]]; then
  echo "[preflight] WARNING: Node.js 24 is recommended to match CI/EC2 target (found $(node -v))"
fi

ENV_FILE="${APP_DIR}/.env"
if [[ ! -f "$ENV_FILE" ]]; then
  echo "ERROR: Missing production .env file at ${ENV_FILE}" >&2
  exit 1
fi

grep -q '^NODE_ENV=production' "$ENV_FILE" || { echo "ERROR: NODE_ENV must be production" >&2; exit 1; }
grep -q '^STORAGE_PROVIDER=s3' "$ENV_FILE" || { echo "ERROR: STORAGE_PROVIDER must be s3 in production" >&2; exit 1; }
grep -q '^SWAGGER_ENABLED=false' "$ENV_FILE" || { echo "ERROR: SWAGGER_ENABLED must be false in production" >&2; exit 1; }
if grep -q '^TEST_DATABASE_URL=' "$ENV_FILE"; then
  echo "ERROR: TEST_DATABASE_URL must NOT be set on production hosts" >&2
  exit 1
fi

echo "[preflight] Verifying compiled API entrypoint and Prisma client..."
test -s "${APP_DIR}/dist/server.js" || { echo "ERROR: dist/server.js missing in ${APP_DIR}" >&2; exit 1; }
test -s "${APP_DIR}/node_modules/.prisma/client/index.js" || { echo "ERROR: Generated Prisma client missing in ${APP_DIR}" >&2; exit 1; }

echo "[preflight] Verifying scheduled job entrypoints..."
for job in \
  dist/scripts/clinical-run-jobs.js \
  dist/scripts/doctor-run-jobs.js \
  dist/scripts/patient-run-jobs.js \
  dist/scripts/website-run-jobs.js \
  dist/scripts/process-document-reminders.js \
  dist/scripts/finalize-attendance.js \
  dist/scripts/process-approval-reminders.js \
  dist/scripts/process-leave-accruals.js \
  dist/scripts/expire-leave-credits.js \
  dist/scripts/process-overtime.js \
  dist/scripts/reconcile-attendance.js \
  dist/scripts/process-payroll-jobs.js \
  dist/scripts/process-payroll-notifications.js \
  dist/scripts/reconcile-payroll-payments.js \
  dist/scripts/process-compliance-reminders.js \
  dist/scripts/reconcile-financial-inputs.js; do
  test -s "${APP_DIR}/${job}" || { echo "ERROR: Missing compiled job entrypoint: ${job}" >&2; exit 1; }
done

echo "[preflight] All preflight checks passed (Node $(node -v), PM2 $(pm2 -v))."
