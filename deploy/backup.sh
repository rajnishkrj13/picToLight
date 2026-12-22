#!/bin/sh
set -eu
umask 077
while true
do
  name="/backups/warehouse-$(date -u +%Y%m%dT%H%M%SZ).dump"
  pg_dump --format=custom --no-owner --file="$name.partial"
  pg_restore --list "$name.partial" >/dev/null
  mv "$name.partial" "$name"
  echo "Backup created $name"
  sleep 86400
done
