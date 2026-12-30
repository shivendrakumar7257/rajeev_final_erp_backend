#!/usr/bin/env bash
set -euo pipefail

# Application-only rollback using preserved versioned releases on EC2.
#
# Guarantees:
#   - NEVER runs git, npm run build, npm run typecheck, or tsc.
#   - NEVER reverses, resets, or modifies database migrations.
#   - Atomically switches /var/www/rajeev-erp-backend/current and reloads PM2.

APP_DIR="${APP_DIR:-/var/www/rajeev-erp-backend}"
RELEASES_DIR="${APP_DIR}/releases"
SHARED_DIR="${APP_DIR}/shared"
CURRENT_LINK="${APP_DIR}/current"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:5000/health/ready}"

# Load NVM cleanly in non-interactive sessions
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [[ -s "$NVM_DIR/nvm.sh" ]]; then
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh"
  nvm use --silent default >/dev/null 2>&1 || true
fi

if [[ "${1:-}" == "--list" ]]; then
  ACTIVE="$(readlink -f "$CURRENT_LINK" 2>/dev/null || true)"
  PREV="$(cat "${SHARED_DIR}/.previous_release" 2>/dev/null || true)"
  echo "Available releases in ${RELEASES_DIR}:"
  for dir in $(find "$RELEASES_DIR" -mindepth 1 -maxdepth 1 -type d | sort -r); do
    MARK=""
    [[ "$dir" == "$ACTIVE" ]] && MARK="${MARK} [CURRENT]"
    [[ "$dir" == "$PREV" ]] && MARK="${MARK} [PREVIOUS]"
    echo "  $(basename "$dir")${MARK}"
  done
  exit 0
fi

TARGET_ARG="${1:-}"
TARGET_DIR=""

if [[ -z "$TARGET_ARG" ]]; then
  if [[ -f "${SHARED_DIR}/.previous_release" ]]; then
    TARGET_DIR="$(cat "${SHARED_DIR}/.previous_release")"
  fi
  if [[ -z "$TARGET_DIR" || ! -d "$TARGET_DIR" ]]; then
    echo "Usage: bash deploy/scripts/rollback-app.sh [release-id | --list]" >&2
    echo "ERROR: No previous working release recorded at ${SHARED_DIR}/.previous_release" >&2
    exit 1
  fi
elif [[ -d "$TARGET_ARG" ]]; then
  TARGET_DIR="$(readlink -f "$TARGET_ARG")"
else
  TARGET_DIR="${RELEASES_DIR}/${TARGET_ARG}"
fi

if [[ ! -d "$TARGET_DIR" ]]; then
  echo "ERROR: Target release directory not found: $TARGET_DIR" >&2
  exit 1
fi

if [[ ! -s "${TARGET_DIR}/dist/server.js" ]]; then
  echo "ERROR: Target release is missing dist/server.js: $TARGET_DIR" >&2
  exit 1
fi

if [[ ! -e "${TARGET_DIR}/.env" && -f "${APP_DIR}/.env" ]]; then
  ln -sfn "${APP_DIR}/.env" "${TARGET_DIR}/.env"
fi

OLD_CURRENT="$(readlink -f "$CURRENT_LINK" 2>/dev/null || true)"

echo "[rollback] Rolling back application code (DB migrations untouched):"
echo "[rollback]   From: ${OLD_CURRENT:-<none>}"
echo "[rollback]   To:   ${TARGET_DIR}"

ln -sfn "$TARGET_DIR" "${CURRENT_LINK}.tmp"
mv -Tf "${CURRENT_LINK}.tmp" "$CURRENT_LINK"

APP_CURRENT_DIR="$CURRENT_LINK" pm2 startOrReload "${CURRENT_LINK}/deploy/ecosystem.config.cjs" --update-env
pm2 save

bash "${CURRENT_LINK}/deploy/scripts/health-check.sh" "$HEALTH_URL"

if [[ -n "$OLD_CURRENT" && "$OLD_CURRENT" != "$TARGET_DIR" ]]; then
  echo "$OLD_CURRENT" > "${SHARED_DIR}/.previous_release"
fi
echo "$TARGET_DIR" > "${SHARED_DIR}/.current_release"

echo "[rollback] Application rollback succeeded. Verify schema backward-compatibility."
