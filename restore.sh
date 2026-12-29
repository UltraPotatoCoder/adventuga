#!/bin/sh
# Puts a backup back: sudo ./restore.sh backups/adventuga-2027-01-01-0300.dump
set -eu
cd "$(dirname "$0")"

file=${1:-}
if [ ! -f "$file" ]; then
  echo "Usage: sudo ./restore.sh backups/<file>.dump"
  echo "Available backups:"
  ls -1 backups/*.dump 2>/dev/null || echo "  none yet"
  exit 1
fi

printf 'Replace everything in Adventuga with %s? Type yes: ' "$file"
read -r answer
[ "$answer" = yes ] || { echo "Nothing was changed."; exit 1; }

sql() { docker compose exec -T db psql -q -v ON_ERROR_STOP=1 -U adventuga -d postgres -c "$1"; }

# The backup is unpacked beside the live data, which is only swapped out once that has worked.
docker compose up -d --wait db
sql 'DROP DATABASE IF EXISTS adventuga_restoring'
sql 'CREATE DATABASE adventuga_restoring'
docker compose exec -T db pg_restore -U adventuga -d adventuga_restoring --exit-on-error < "$file"

docker compose stop app backup
sql 'DROP DATABASE IF EXISTS adventuga_previous'
sql 'ALTER DATABASE adventuga RENAME TO adventuga_previous'
sql 'ALTER DATABASE adventuga_restoring RENAME TO adventuga'
docker compose up -d
echo "Restored. What was there before is kept in the database adventuga_previous until the next restore."
