#!/usr/bin/env bash
set -euo pipefail

# Build script strictly for CI runners or high-memory development machines.
# NEVER run TypeScript compilation on the 2 GB t3.small production EC2 host.

PROD_PATH="/var/www/rajeev-erp-backend"
CURRENT_DIR="$(pwd -P)"
if [[ "$CURRENT_DIR" == "$PROD_PATH"* ]]; then
  echo "ERROR: Refusing to compile TypeScript inside production path ($PROD_PATH)." >&2
  echo "Builds MUST run in GitHub Actions (ubuntu-latest, NODE_OPTIONS=--max-old-space-size=8192)." >&2
  exit 1
fi

export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=8192}"
echo "[build] NODE_OPTIONS=${NODE_OPTIONS}"

echo "[build] Installing dependencies (npm ci)..."
npm ci

echo "[build] Validating Prisma schema..."
npx --no-install prisma validate

echo "[build] Generating Prisma client..."
npx --no-install prisma generate

echo "[build] Running full TypeScript typecheck (no --noCheck)..."
npm run typecheck

echo "[build] Running ESLint..."
npm run lint

echo "[build] Compiling production build..."
npm run build

echo "[build] Verifying compiled API server and background job entrypoints..."
REQUIRED_FILES=(
  "dist/server.js"
  "dist/app.js"
  "dist/scripts/process-document-reminders.js"
  "dist/scripts/finalize-attendance.js"
  "dist/scripts/process-approval-reminders.js"
  "dist/scripts/process-leave-accruals.js"
  "dist/scripts/process-leave-year-close.js"
  "dist/scripts/expire-leave-credits.js"
  "dist/scripts/process-overtime.js"
  "dist/scripts/reconcile-attendance.js"
  "dist/scripts/process-payroll-jobs.js"
  "dist/scripts/generate-payslips.js"
  "dist/scripts/process-payroll-notifications.js"
  "dist/scripts/reconcile-payroll-payments.js"
  "dist/scripts/validate-payroll.js"
  "dist/scripts/prepare-loan-recoveries.js"
  "dist/scripts/prepare-reimbursements.js"
  "dist/scripts/process-bonus-eligibility.js"
  "dist/scripts/prepare-statutory-inputs.js"
  "dist/scripts/process-compliance-reminders.js"
  "dist/scripts/reconcile-financial-inputs.js"
  "dist/scripts/doctor-run-jobs.js"
  "dist/scripts/patient-run-jobs.js"
  "dist/scripts/clinical-run-jobs.js"
  "dist/scripts/website-run-jobs.js"
)

for f in "${REQUIRED_FILES[@]}"; do
  if [[ ! -s "$f" ]]; then
    echo "ERROR: Missing or empty compiled entrypoint: $f" >&2
    exit 1
  fi
done

echo "[build] Build complete. All ${#REQUIRED_FILES[@]} runtime entrypoints verified."
