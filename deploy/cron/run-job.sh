#!/usr/bin/env bash
set -euo pipefail

# Wrapper for Ubuntu EC2 cron execution of compiled Rajeev ERP background jobs.
#
# Key guarantees:
#   - Executes compiled JavaScript under dist/scripts/*.js (never tsx/npm run in prod).
#   - Loads NVM cleanly in non-interactive cron sessions.
#   - Uses flock to prevent overlapping local executions on top of PostgreSQL ScheduledJobLock.
#   - Caps Node heap to protect the 2 GB t3.small EC2 instance.

PROJECT_DIR="${PROJECT_DIR:-/var/www/rajeev-erp-backend/current}"
LOG_DIR="${LOG_DIR:-/var/log/rajeev-erp/cron}"
LOCK_DIR="${LOCK_DIR:-/tmp/rajeev-erp-job-locks}"
JOB_NAME="${1:-}"
shift || true

if [[ -z "$JOB_NAME" ]]; then
  echo "Usage: run-job.sh <job-name-or-compiled-script.js> [args...]" >&2
  exit 2
fi

# Map known package.json script names to compiled dist/scripts/*.js entrypoints.
# Only real, existing scripts are listed (no invented jobs).
case "$JOB_NAME" in
  hrms:process-document-reminders)   SCRIPT_REL="dist/scripts/process-document-reminders.js" ;;
  hrms:finalize-attendance)          SCRIPT_REL="dist/scripts/finalize-attendance.js" ;;
  hrms:process-approval-reminders)   SCRIPT_REL="dist/scripts/process-approval-reminders.js" ;;
  hrms:process-leave-accruals)       SCRIPT_REL="dist/scripts/process-leave-accruals.js" ;;
  hrms:expire-leave-credits)         SCRIPT_REL="dist/scripts/expire-leave-credits.js" ;;
  hrms:process-overtime)             SCRIPT_REL="dist/scripts/process-overtime.js" ;;
  hrms:reconcile-attendance)         SCRIPT_REL="dist/scripts/reconcile-attendance.js" ;;
  hrms:process-payroll-jobs)         SCRIPT_REL="dist/scripts/process-payroll-jobs.js" ;;
  hrms:process-payroll-notifications) SCRIPT_REL="dist/scripts/process-payroll-notifications.js" ;;
  hrms:reconcile-payroll-payments)   SCRIPT_REL="dist/scripts/reconcile-payroll-payments.js" ;;
  hrms:process-compliance-reminders) SCRIPT_REL="dist/scripts/process-compliance-reminders.js" ;;
  hrms:reconcile-financial-inputs)   SCRIPT_REL="dist/scripts/reconcile-financial-inputs.js" ;;
  doctor:run-jobs)                   SCRIPT_REL="dist/scripts/doctor-run-jobs.js" ;;
  patient:run-jobs)                  SCRIPT_REL="dist/scripts/patient-run-jobs.js" ;;
  clinical:run-jobs)                 SCRIPT_REL="dist/scripts/clinical-run-jobs.js" ;;
  website:run-jobs)                  SCRIPT_REL="dist/scripts/website-run-jobs.js" ;;
  # Direct allow-listed compiled JS filename under dist/scripts/
  *.js)
    SAFE_BASENAME="$(basename "$JOB_NAME")"
    if [[ "$JOB_NAME" != "$SAFE_BASENAME" && "$JOB_NAME" != "dist/scripts/${SAFE_BASENAME}" ]]; then
      echo "ERROR: Disallowed script path: $JOB_NAME" >&2
      exit 2
    fi
    SCRIPT_REL="dist/scripts/${SAFE_BASENAME}"
    ;;
  *)
    echo "ERROR: Unknown or unscheduled job name: $JOB_NAME" >&2
    exit 2
    ;;
esac

mkdir -p "$LOG_DIR" "$LOCK_DIR"

# Load NVM cleanly in non-interactive cron environment
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [[ -s "$NVM_DIR/nvm.sh" ]]; then
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh"
  nvm use --silent default >/dev/null 2>&1 || true
fi
export PATH="/usr/local/bin:/usr/bin:/bin:${PATH}"

SAFE_KEY="$(printf '%s' "${JOB_NAME}_$*" | tr -c 'a-zA-Z0-9_.-' '_')"
LOCK_FILE="${LOCK_DIR}/${SAFE_KEY}.lock"
LOG_FILE="${LOG_DIR}/$(printf '%s' "${JOB_NAME}" | tr -c 'a-zA-Z0-9_.-' '_').log"
TS="$(date -u +'%Y-%m-%dT%H:%M:%SZ')"

if [[ ! -s "${PROJECT_DIR}/${SCRIPT_REL}" ]]; then
  echo "[$TS] ERROR missing compiled script ${PROJECT_DIR}/${SCRIPT_REL}" >> "$LOG_FILE"
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "[$TS] ERROR node binary not found in PATH (check NVM_DIR=${NVM_DIR})" >> "$LOG_FILE"
  exit 1
fi

# Prevent overlapping local runs with flock (non-blocking)
if command -v flock >/dev/null 2>&1; then
  exec 9>"$LOCK_FILE"
  if ! flock -n 9; then
    echo "[$TS] SKIPPED_LOCK_HELD $JOB_NAME $*" >> "$LOG_FILE"
    exit 0
  fi
fi

echo "[$TS] START $JOB_NAME ($SCRIPT_REL) $*" >> "$LOG_FILE"
cd "$PROJECT_DIR"

if NODE_ENV=production NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=384}" node "$SCRIPT_REL" "$@" >> "$LOG_FILE" 2>&1; then
  echo "[$(date -u +'%Y-%m-%dT%H:%M:%SZ')] SUCCESS $JOB_NAME" >> "$LOG_FILE"
  exit 0
else
  STATUS=$?
  echo "[$(date -u +'%Y-%m-%dT%H:%M:%SZ')] FAILED ($STATUS) $JOB_NAME" >> "$LOG_FILE"
  exit "$STATUS"
fi
