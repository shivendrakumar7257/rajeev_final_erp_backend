#!/usr/bin/env bash
set -euo pipefail

HEALTH_URL="${1:-http://127.0.0.1:5000/health/ready}"
MAX_ATTEMPTS="${MAX_ATTEMPTS:-12}"
SLEEP_SECONDS="${SLEEP_SECONDS:-5}"

for i in $(seq 1 "$MAX_ATTEMPTS"); do
  BODY_AND_CODE="$(curl -sS --max-time 5 -w "\n%{http_code}" "$HEALTH_URL" 2>/dev/null || printf '\n000')"
  HTTP_CODE="$(printf '%s' "$BODY_AND_CODE" | tail -n1)"
  if [[ "$HTTP_CODE" == "200" ]]; then
    echo "[health] OK (HTTP 200) at ${HEALTH_URL}"
    exit 0
  fi
  echo "[health] Attempt ${i}/${MAX_ATTEMPTS} returned HTTP ${HTTP_CODE}; waiting ${SLEEP_SECONDS}s..."
  sleep "$SLEEP_SECONDS"
done

echo "ERROR: Health check failed at ${HEALTH_URL} after ${MAX_ATTEMPTS} attempts." >&2
exit 1
