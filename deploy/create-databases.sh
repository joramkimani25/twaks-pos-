#!/usr/bin/env bash
# Creates PostgreSQL databases for T-WAKAS (run as root; uses peer auth as postgres).
set -eu

for DB in twakas_auth twakas_kabucho_gee twakas_t_wakas twakas_t_two twakas_hardwood_junior; do
  exists="$(sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='${DB}'" postgres)"
  if [[ "$exists" != "1" ]]; then
    sudo -u postgres psql -v ON_ERROR_STOP=1 -c "CREATE DATABASE ${DB};" postgres
    echo "Created database: ${DB}"
  else
    echo "Already exists: ${DB}"
  fi
done
