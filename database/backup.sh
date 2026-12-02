#!/usr/bin/env bash
# Daily backup of the IAR database. Schedule with cron, e.g.:  30 1 * * * /opt/iar/database/backup.sh
# Restore (needs a second authorised officer present):  gunzip < iar_YYYY-MM-DD.sql.gz | mysql -u root -p iar_system
set -euo pipefail
DIR="${BACKUP_DIR:-/var/backups/iar}"
mkdir -p "$DIR"
mysqldump --single-transaction --routines --triggers -u "${DB_USER:-root}" -p"${DB_PASS:-}" iar_system | gzip > "$DIR/iar_$(date +%F).sql.gz"
find "$DIR" -name 'iar_*.sql.gz' -mtime +"${KEEP_DAYS:-90}" -delete
