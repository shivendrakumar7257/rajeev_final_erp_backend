#!/usr/bin/env bash
set -euo pipefail

# Wrapper for Ubuntu EC2 cron execution of Rajeev ERP background npm jobs.
# Uses scheduled_job_locks inside PostgreSQL for multi-worker overlap protection.

PROJECT_DIR="${PROJECT_DIR:-/opt/rajeev_final_erp_backend}"
LOG_DIR="${LOG_DIR:-/var/log/rajeev-erp/cron}"
JOB_SCRIPT="${1:-}"
shift || true

if [[ -z "$JOB_SCRIPT" ]]; then
  echo "Usage: run-job.sh <npm-script-name> [args...]" >&2
  exit 2
fi

mkdir -p "$LOG_DIR"
export PATH="/usr/local/bin:/usr/bin:/bin:${PATH}"

TS="$(date -u +'%Y-%m-%dT%H:%M:%SZ')"
LOG_FILE="${LOG_DIR}/${JOB_SCRIPT//:/_}.log"

echo "[$TS] START $JOB_SCRIPT $*" >> "$LOG_FILE"
cd "$PROJECT_DIR"

if npm run "$JOB_SCRIPT" -- "$@" >> "$LOG_FILE" 2>&1; then
  echo "[$(date -u +'%Y-%m-%dT%H:%M:%SZ')] SUCCESS $JOB_SCRIPT" >> "$LOG_FILE"
  exit 0
else
  STATUS=$?
  echo "[$(date -u +'%Y-%m-%dT%H:%M:%SZ')] FAILED ($STATUS) $JOB_SCRIPT" >> "$LOG_FILE"
  exit "$STATUS"
fi
