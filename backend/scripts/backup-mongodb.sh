#!/usr/bin/env bash
# Production MongoDB backup script for HouseLedger
# Requires: mongodump (MongoDB Database Tools) and MONGODB_URI environment variable.
# Never hardcode database credentials in this script.

set -euo pipefail

if [[ -z "${MONGODB_URI:-}" ]]; then
  echo "ERROR: MONGODB_URI environment variable is required." >&2
  exit 1
fi

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ARCHIVE_PATH="${BACKUP_DIR}/houseledger_${TIMESTAMP}.archive.gz"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

echo "[$(date -u +%FT%TZ)] Starting compressed MongoDB backup -> ${ARCHIVE_PATH}"
mongodump --uri="${MONGODB_URI}" --gzip --archive="${ARCHIVE_PATH}"
chmod 600 "${ARCHIVE_PATH}"

# Compute SHA-256 checksum for integrity verification
if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "${ARCHIVE_PATH}" > "${ARCHIVE_PATH}.sha256"
elif command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "${ARCHIVE_PATH}" > "${ARCHIVE_PATH}.sha256"
fi

# Prune local backups older than retention window
find "${BACKUP_DIR}" -type f \( -name "houseledger_*.archive.gz" -o -name "houseledger_*.archive.gz.sha256" \) -mtime "+${RETENTION_DAYS}" -delete

echo "[$(date -u +%FT%TZ)] Backup completed successfully: ${ARCHIVE_PATH}"
