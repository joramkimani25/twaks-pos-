#!/bin/bash
set -e

# Create all T-WAKAS databases
for DB in twakas_auth twakas_kabucho_gee twakas_t_wakas twakas_t_two twakas_hardwood_junior; do
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "postgres" <<-EOSQL
    SELECT 'CREATE DATABASE $DB' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '$DB') \gexec
EOSQL
  echo "Database '$DB' ready."
done
