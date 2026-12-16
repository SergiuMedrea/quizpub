#!/bin/sh
# Runs once, when the Postgres volume is first created.
# Creates one database per service (database-per-service pattern).
set -eu

for db in gateway game questions scoring; do
  echo "Creating database $db"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
    -c "CREATE DATABASE \"$db\" OWNER \"$POSTGRES_USER\";"
done
