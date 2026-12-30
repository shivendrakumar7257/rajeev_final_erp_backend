#!/usr/bin/env bash
set -euo pipefail

echo "[build] Installing dependencies (ci)..."
npm ci

echo "[build] Validating Prisma schema..."
npx prisma validate

echo "[build] Generating Prisma client..."
npx prisma generate

echo "[build] Running TypeScript typecheck..."
npm run typecheck

echo "[build] Compiling production build..."
npm run build

echo "[build] Verifying compiled entrypoint dist/server.js..."
test -f dist/server.js
echo "[build] Build complete."
