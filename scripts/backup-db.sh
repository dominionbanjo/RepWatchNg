#!/usr/bin/env bash
# RepWatch NG database backup (Stage 13 runbook companion).
#
# Usage on the host running the production compose stack:
#   ./scripts/backup-db.sh [backup-dir] [retention-days]
# Defaults: ./backups and 14 days.
#
# Takes a custom-format pg_dump (parallel-restorable) of the app
# database via the db service, stamps it with the UTC time, prunes
# dumps older than the retention window, and prints the restore
# command. Run it from cron/systemd-timer daily, and copy ./backups
# off-box (the dump on the same host only protects against logical
# accidents, not host loss). Object storage (evidence + snapshots)
# needs its own bucket-level backup or replication; see
# docs/security-and-production-launch.md.
set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
BACKUP_DIR="${1:-./backups}"
RETENTION_DAYS="${2:-14}"
POSTGRES_USER="${POSTGRES_USER:-repwatch}"
POSTGRES_DB="${POSTGRES_DB:-repwatch}"

mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
outfile="$BACKUP_DIR/repwatch-$stamp.sqlc"

docker compose -f "$COMPOSE_FILE" exec -T db \
  pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > "$outfile"

test -s "$outfile"
echo "backup written: $outfile ($(stat -c%s "$outfile" 2>/dev/null || echo unknown) bytes)"

# Prune old dumps (local copies only; off-box copies follow their own policy).
find "$BACKUP_DIR" -name 'repwatch-*.sqlc' -type f -mtime "+$RETENTION_DAYS" -print -delete

echo "restore with:"
echo "  docker compose -f $COMPOSE_FILE exec -T db pg_restore -U $POSTGRES_USER -d $POSTGRES_DB --clean --if-exists < $outfile"
echo "verify on a scratch instance first (see runbook): restore, run prisma migrate deploy, spot-check counts."
