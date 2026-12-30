#!/usr/bin/env bash
set -euo pipefail

HEALTH_URL="${1:-http://127.0.0.1:5000/health/ready}"
MAX_ATTEMPTS="${MAX_ATTEMPTS:-12}"
SLEEP_SECONDS="${SLEEP_SECONDS:-5}"

for i in $(seq 1 "$MAX_ATTEMPTS"); do
  HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" "$HEALTH_URL" || true)
  if [ "$HTTP_CODE" = "200" ]; then
    echo "[health] OK ($HTTP_CODE) at $HEALTH_URL"
    exit 0
  fi
  echo "[health] Attempt $i/$MAX_ATTEMPTS returned HTTP $HTTP_CODE; waiting ${SLEEP_SECONDS}s..."
  sleep "$SLEEP_SECONDS"
done

echo "ERROR: Health check failed at $HEALTH_URL"
exit 1
