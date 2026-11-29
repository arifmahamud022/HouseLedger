#!/usr/bin/env bash
# Production MongoDB restore script for HouseLedger
# Usage: MONGODB_URI="mongodb+srv://..." ./scripts/restore-mongodb.sh ./backups/houseledger_YYYYMMDDTHHMMSSZ.archive.gz
# WARNING: --drop replaces existing collections in the target database. Always test in staging first.

set -euo pipefail

ARCHIVE_PATH="${1:-}"
if [[ -z "${ARCHIVE_PATH}" || ! -f "${ARCHIVE_PATH}" ]]; then
  echo "Usage: MONGODB_URI=... $0 <path-to-archive.gz>" >&2
  exit 1
fi

if [[ -z "${MONGODB_URI:-}" ]]; then
  echo "ERROR: MONGODB_URI environment variable is required." >&2
  exit 1
fi

if [[ -f "${ARCHIVE_PATH}.sha256" ]]; then
  echo "Verifying backup checksum..."
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum -c "${ARCHIVE_PATH}.sha256"
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 -c "${ARCHIVE_PATH}.sha256"
  fi
fi

echo "[$(date -u +%FT%TZ)] Restoring MongoDB archive: ${ARCHIVE_PATH}"
mongorestore --uri="${MONGODB_URI}" --gzip --archive="${ARCHIVE_PATH}" --drop
echo "[$(date -u +%FT%TZ)] Restore completed. Run 'npm run db:verify-indexes' to verify indexes."
