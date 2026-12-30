#!/usr/bin/env bash
set -euo pipefail

# Runtime-only, versioned zero-compile deployment script for AWS EC2.
#
# Guarantees:
#   - NEVER runs npm run build, npm run typecheck, or tsc on EC2.
#   - NEVER runs prisma migrate dev, prisma migrate reset, prisma db push,
#     prisma migrate deploy, or bootstrap:super-admin.
#   - Preserves permanent production .env at ${APP_DIR}/.env.
#   - Keeps previous working release and automatically rolls back if health checks fail.
#   - Loads NVM cleanly in non-interactive SSH sessions.

APP_DIR="${APP_DIR:-/var/www/rajeev-erp-backend}"
RELEASES_DIR="${APP_DIR}/releases"
SHARED_DIR="${APP_DIR}/shared"
CURRENT_LINK="${APP_DIR}/current"
LOG_DIR="${LOG_DIR:-/var/log/rajeev-erp}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:5000/health/ready}"
KEEP_RELEASES="${KEEP_RELEASES:-5}"
PRISMA_GENERATE_HEAP_MB="${PRISMA_GENERATE_HEAP_MB:-1280}"

ARTIFACT_TARBALL="${ARTIFACT_TARBALL:-}"
ARTIFACT_CHECKSUM="${ARTIFACT_CHECKSUM:-}"
RELEASE_ID="${RELEASE_ID:-}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Load NVM cleanly when running under non-interactive SSH
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [[ -s "$NVM_DIR/nvm.sh" ]]; then
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh"
  nvm use --silent default >/dev/null 2>&1 || true
fi

if [[ -z "$ARTIFACT_TARBALL" || ! -s "$ARTIFACT_TARBALL" ]]; then
  echo "ERROR: ARTIFACT_TARBALL must point to a verified release tarball." >&2
  exit 1
fi

if [[ -z "$RELEASE_ID" ]]; then
  echo "ERROR: RELEASE_ID must be provided (e.g. 20261230120000-abc1234)." >&2
  exit 1
fi

# Verify checksum before touching any release directory
if [[ -n "$ARTIFACT_CHECKSUM" ]]; then
  if [[ ! -s "$ARTIFACT_CHECKSUM" ]]; then
    echo "ERROR: ARTIFACT_CHECKSUM file not found: $ARTIFACT_CHECKSUM" >&2
    exit 1
  fi
  echo "[deploy] Verifying artifact SHA-256 checksum..."
  (cd "$(dirname "$ARTIFACT_TARBALL")" && sha256sum -c "$(basename "$ARTIFACT_CHECKSUM")")
fi

# Reject any tarball containing forbidden sensitive or prebuilt node_modules files
echo "[deploy] Checking release archive safety..."
if tar -tzf "$ARTIFACT_TARBALL" | grep -E '(^|/)\.env($|\.)|(^|/)node_modules(/|$)|\.pem$|\.key$'; then
  echo "ERROR: Forbidden file detected in release archive (.env, node_modules, or key file)." >&2
  exit 1
fi

# Permanent production .env MUST already exist on EC2 (never created or overwritten)
if [[ ! -f "${APP_DIR}/.env" ]]; then
  echo "ERROR: Missing permanent production env file at ${APP_DIR}/.env" >&2
  exit 1
fi

# Ensure required runtime directories exist
mkdir -p "$RELEASES_DIR" "$SHARED_DIR" "$LOG_DIR" "${LOG_DIR}/cron"

# Protect against deploying directly over a non-symlink directory named 'current'
if [[ -e "$CURRENT_LINK" && ! -L "$CURRENT_LINK" ]]; then
  echo "ERROR: ${CURRENT_LINK} exists and is not a symlink. Resolve manually before deploying." >&2
  exit 1
fi

RELEASE_DIR="${RELEASES_DIR}/${RELEASE_ID}"
if [[ -e "$RELEASE_DIR" ]]; then
  echo "ERROR: Release directory already exists: $RELEASE_DIR" >&2
  exit 1
fi

PREV_RELEASE=""
if [[ -L "$CURRENT_LINK" ]]; then
  PREV_RELEASE="$(readlink -f "$CURRENT_LINK" || true)"
fi

echo "[deploy] Node: $(node -v) | npm: $(npm -v) | PM2: $(pm2 -v)"
echo "[deploy] Previous active release: ${PREV_RELEASE:-<none - initial versioned deploy>}"
echo "[deploy] Unpacking release ${RELEASE_ID} -> ${RELEASE_DIR}"

mkdir -p "$RELEASE_DIR"
cleanup_failed_unpack() {
  local exit_code=$?
  if [[ "$exit_code" -ne 0 ]]; then
    local active_target=""
    if [[ -L "$CURRENT_LINK" ]]; then
      active_target="$(readlink -f "$CURRENT_LINK" || true)"
    fi
    if [[ "$active_target" != "$RELEASE_DIR" ]]; then
      echo "[deploy] Cleaning up inactive failed release directory: $RELEASE_DIR" >&2
      rm -rf "$RELEASE_DIR"
    fi
  fi
  exit "$exit_code"
}
trap cleanup_failed_unpack EXIT

tar -xzf "$ARTIFACT_TARBALL" -C "$RELEASE_DIR"

# Verify internal per-file manifest if present
if [[ -s "${RELEASE_DIR}/SHA256SUMS" ]]; then
  echo "[deploy] Verifying per-file SHA256SUMS manifest..."
  (cd "$RELEASE_DIR" && sha256sum -c --quiet SHA256SUMS)
fi

# Symlink permanent production .env (never copy or overwrite secrets)
ln -sfn "${APP_DIR}/.env" "${RELEASE_DIR}/.env"

# Ensure shell scripts in release are executable
chmod +x "${RELEASE_DIR}"/deploy/scripts/*.sh "${RELEASE_DIR}"/deploy/cron/*.sh

# Install runtime dependencies strictly from matching package-lock.json (no dev tooling executed)
echo "[deploy] Installing runtime dependencies via npm ci --omit=dev..."
(cd "$RELEASE_DIR" && npm ci --omit=dev --no-audit --no-fund)

# Generate Prisma Client on target EC2 using pinned local CLI (NO npx download, NO tsc compilation)
if [[ ! -x "${RELEASE_DIR}/node_modules/.bin/prisma" ]]; then
  echo "ERROR: Local pinned Prisma CLI missing at ${RELEASE_DIR}/node_modules/.bin/prisma" >&2
  exit 1
fi

PRISMA_VER="$("${RELEASE_DIR}/node_modules/.bin/prisma" --version | awk '/^prisma[[:space:]]*:/ {print $3; exit}' || true)"
if [[ -n "$PRISMA_VER" && "$PRISMA_VER" != 7.* ]]; then
  echo "ERROR: Unexpected Prisma CLI version (${PRISMA_VER}). Expected Prisma 7.x." >&2
  exit 1
fi

echo "[deploy] Generating Prisma Client on EC2 (prisma ${PRISMA_VER:-7.x}, heap=${PRISMA_GENERATE_HEAP_MB}MB, no tsc)..."
(cd "$RELEASE_DIR" && NODE_OPTIONS="--max-old-space-size=${PRISMA_GENERATE_HEAP_MB}" ./node_modules/.bin/prisma generate)

# Run preflight checks against the new release directory
echo "[deploy] Running preflight checks on ${RELEASE_DIR}..."
APP_DIR="$RELEASE_DIR" bash "${SCRIPT_DIR}/preflight.sh"

# Atomically switch 'current' symlink to the new release
echo "[deploy] Switching symlink ${CURRENT_LINK} -> ${RELEASE_DIR}"
ln -sfn "$RELEASE_DIR" "${CURRENT_LINK}.tmp"
mv -Tf "${CURRENT_LINK}.tmp" "$CURRENT_LINK"

# Reload PM2 from the active symlink using single fork mode (avoids duplicate instances)
echo "[deploy] Reloading PM2 processes from ${CURRENT_LINK}/deploy/ecosystem.config.cjs..."
APP_CURRENT_DIR="$CURRENT_LINK" pm2 startOrReload "${CURRENT_LINK}/deploy/ecosystem.config.cjs" --update-env

echo "[deploy] Running post-deploy health check at ${HEALTH_URL}..."
if APP_DIR="$CURRENT_LINK" bash "${SCRIPT_DIR}/health-check.sh" "$HEALTH_URL"; then
  pm2 save
  if [[ -n "$PREV_RELEASE" && "$PREV_RELEASE" != "$RELEASE_DIR" ]]; then
    echo "$PREV_RELEASE" > "${SHARED_DIR}/.previous_release"
  fi
  echo "$RELEASE_DIR" > "${SHARED_DIR}/.current_release"

  # Prune old releases while ALWAYS preserving current and previous working release
  echo "[deploy] Pruning old releases (keeping latest ${KEEP_RELEASES}, preserving previous)..."
  mapfile -t ALL_RELEASES < <(find "$RELEASES_DIR" -mindepth 1 -maxdepth 1 -type d | sort -r)
  KEPT=0
  for dir in "${ALL_RELEASES[@]}"; do
    if [[ "$dir" == "$RELEASE_DIR" || ( -n "$PREV_RELEASE" && "$dir" == "$PREV_RELEASE" ) ]]; then
      KEPT=$((KEPT + 1))
      continue
    fi
    if [[ "$KEPT" -lt "$KEEP_RELEASES" ]]; then
      KEPT=$((KEPT + 1))
    else
      echo "[deploy] Removing old release: $dir"
      rm -rf "$dir"
    fi
  done

  trap - EXIT
  echo "[deploy] Deployment of release ${RELEASE_ID} succeeded (DB migrations untouched)."
  exit 0
fi

# Automatic application-only rollback on health check failure (NEVER reverses DB migrations)
echo "ERROR: Health check failed for release ${RELEASE_ID}!" >&2
pm2 logs rajeev-erp-api --nostream --lines 40 >&2 || true

if [[ -n "$PREV_RELEASE" && -d "$PREV_RELEASE" && "$PREV_RELEASE" != "$RELEASE_DIR" ]]; then
  echo "[deploy] Initiating automatic application rollback to ${PREV_RELEASE} (DB untouched)..." >&2
  ln -sfn "$PREV_RELEASE" "${CURRENT_LINK}.tmp"
  mv -Tf "${CURRENT_LINK}.tmp" "$CURRENT_LINK"
  APP_CURRENT_DIR="$CURRENT_LINK" pm2 startOrReload "${CURRENT_LINK}/deploy/ecosystem.config.cjs" --update-env
  pm2 save

  if bash "${SCRIPT_DIR}/health-check.sh" "$HEALTH_URL"; then
    echo "[deploy] Automatic rollback to ${PREV_RELEASE} restored healthy service." >&2
  else
    echo "CRITICAL: Automatic rollback health check FAILED! Manual intervention required." >&2
  fi
else
  echo "WARNING: No previous working release available for automatic rollback." >&2
fi

trap - EXIT
echo "[deploy] Removing failed release directory ${RELEASE_DIR}." >&2
rm -rf "$RELEASE_DIR"
exit 1
