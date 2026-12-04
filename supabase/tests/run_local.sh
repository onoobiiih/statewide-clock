#!/bin/bash
# Runs the migrations + scenario tests against a throwaway local PostgreSQL (15+).
# Usage: PGHOST=/tmp PGPORT=5433 PGUSER=postgres ./supabase/tests/run_local.sh
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
psql -q -c "drop database if exists statewide_test" -c "create database statewide_test" >/dev/null
psql -q -d statewide_test -c "do \$\$ begin create role anon nologin; exception when duplicate_object then null; end \$\$;" \
  -c "do \$\$ begin create role authenticated nologin; exception when duplicate_object then null; end \$\$;" \
  -c "do \$\$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end \$\$;" >/dev/null
sed '1d' "$DIR/supabase_stub.sql" | psql -q -d statewide_test >/dev/null
for f in "$DIR"/../migrations/*.sql; do psql -q -v ON_ERROR_STOP=1 -d statewide_test -f "$f" 2>&1 | grep -vi notice || true; done
psql -q -d statewide_test -f "$DIR/scenario.sql"
