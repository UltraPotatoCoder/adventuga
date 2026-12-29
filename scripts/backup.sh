#!/bin/sh
# Runs inside the backup container. Looks every hour whether the newest backup is about a day old,
# so a machine that was switched off catches up by itself.
set -u
# Backups hold everyone's data, so only the owner of the machine may read them.
umask 077
KEEP_DAYS=${KEEP_DAYS:-14}

backup() {
  file="/backups/adventuga-$(date -u +%Y-%m-%d-%H%M).dump"
  # Written under another name first, so an interrupted backup never looks like a complete one.
  if pg_dump -Fc -f "$file.partial" && mv "$file.partial" "$file"; then
    echo "Saved $file"
    find /backups -name 'adventuga-*.dump' -mtime "+$KEEP_DAYS" -delete
  else
    rm -f "$file.partial"
    echo "Backup failed. Trying again in an hour." >&2
    return 1
  fi
}

if [ "${1:-}" = now ]; then
  backup
  exit
fi

trap 'exit 0' TERM INT
while true; do
  [ -n "$(find /backups -name 'adventuga-*.dump' -mmin -1410)" ] || backup
  sleep 3600 &
  wait $!
done
