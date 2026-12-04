#!/bin/bash
# Runs all migrations + scenario tests against a throwaway local PostgreSQL (15+).
# Usage: PGHOST=/tmp PGPORT=5433 PGUSER=postgres ./supabase/tests/run_local.sh
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
psql -q -c "drop database if exists statewide_test" -c "create database statewide_test" >/dev/null
for r in anon authenticated "service_role bypassrls"; do
  psql -q -d statewide_test -c "do \$\$ begin create role $r nologin; exception when duplicate_object then null; end \$\$;" >/dev/null
done
sed '1d' "$DIR/supabase_stub.sql" | psql -q -d statewide_test >/dev/null
run() { psql -q -v ON_ERROR_STOP=1 -d statewide_test -f "$1" 2>&1 | grep -vi notice || true; }
for f in "$DIR"/../migrations/2026120400000[1-4]*.sql; do run "$f"; done
echo "--- v2 scenario"; psql -q -d statewide_test -f "$DIR/scenario_v2.sql" > /tmp/v2.out 2>&1 || true; grep -c "|" /tmp/v2.out
echo "--- migrate to v3"; run "$DIR/../migrations/20261204000005_multitenant.sql"
echo "--- v3 scenario"; psql -q -d statewide_test -f "$DIR/scenario_v3.sql" 2>&1
