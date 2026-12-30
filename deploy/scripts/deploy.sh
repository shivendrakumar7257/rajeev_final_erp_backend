#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/rajeev-erp/backend}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:5000/health/ready}"

cd "$APP_DIR"

echo "[deploy] Running preflight checks..."
bash deploy/scripts/preflight.sh

echo "[deploy] Checking pending Prisma migrations (read-only status)..."
npx prisma migrate status || true

if [ "${CONFIRM_MIGRATE_DEPLOY:-false}" != "true" ]; then
  echo "ERROR: Set CONFIRM_MIGRATE_DEPLOY=true only AFTER verifying RDS snapshot/backup exists."
  exit 1
fi

echo "[deploy] Applying non-destructive additive migrations via prisma migrate deploy..."
npx prisma migrate deploy

echo "[deploy] Reloading PM2 processes..."
pm2 startOrReload deploy/ecosystem.config.cjs --update-env
pm2 save

echo "[deploy] Running post-deploy health check..."
bash deploy/scripts/health-check.sh "$HEALTH_URL"
echo "[deploy] Deployment succeeded."
