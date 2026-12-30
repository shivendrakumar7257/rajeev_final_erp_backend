#!/usr/bin/env bash
set -euo pipefail

echo "[preflight] Checking required deployment prerequisites..."
command -v node >/dev/null || { echo "ERROR: node not installed"; exit 1; }
command -v npm >/dev/null || { echo "ERROR: npm not installed"; exit 1; }
command -v pm2 >/dev/null || { echo "ERROR: pm2 not installed"; exit 1; }

NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "ERROR: Node.js >=22 is required (found v$(node -v))"
  exit 1
fi

if [ ! -f ".env" ]; then
  echo "ERROR: Missing production .env file in $(pwd)"
  exit 1
fi

grep -q '^NODE_ENV=production' .env || { echo "ERROR: NODE_ENV must be production"; exit 1; }
grep -q '^STORAGE_PROVIDER=s3' .env || { echo "ERROR: STORAGE_PROVIDER must be s3 in production"; exit 1; }
grep -q '^SWAGGER_ENABLED=false' .env || { echo "ERROR: SWAGGER_ENABLED must be false in production"; exit 1; }
if grep -q '^TEST_DATABASE_URL=' .env; then
  echo "ERROR: TEST_DATABASE_URL must NOT be set on production hosts"
  exit 1
fi

echo "[preflight] Checking compiled entrypoint..."
test -f dist/server.js || { echo "ERROR: dist/server.js missing; run deploy/scripts/build.sh first"; exit 1; }

echo "[preflight] All preflight checks passed."
