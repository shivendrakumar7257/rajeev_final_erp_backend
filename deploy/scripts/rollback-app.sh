#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/rajeev-erp/backend}"
TARGET_REF="${1:-}"

if [ -z "$TARGET_REF" ]; then
  echo "Usage: bash deploy/scripts/rollback-app.sh <git-commit-or-tag>"
  echo "NOTE: This script rolls back ONLY application code. It NEVER reverses or resets database migrations."
  exit 1
fi

cd "$APP_DIR"
echo "[rollback] Rolling back application code to $TARGET_REF (DB migrations untouched)..."
git fetch --all --tags
git checkout --detach "$TARGET_REF"
bash deploy/scripts/build.sh
pm2 reload deploy/ecosystem.config.cjs --update-env
bash deploy/scripts/health-check.sh
echo "[rollback] Application rollback complete. Verify schema backward-compatibility."
