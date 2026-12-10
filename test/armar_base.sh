#!/bin/bash
# Arma una base de prueba con todos los scripts y escenarios hasta el número indicado: ./armar_base.sh fb6 6
set -e
cd "$(dirname "$0")"
DB=${1:-fbt}; HASTA=${2:-5}
P="-h /tmp -p 5544 -U postgres"
psql $P -d postgres -qc "drop database if exists $DB" >/dev/null
createdb $P $DB
psql $P -d $DB -q -f supabase_mock.sql >/dev/null 2>&1 || true
psql $P -d $DB -q -v ON_ERROR_STOP=1 -f ../app/sql/001_mercaderia.sql >/dev/null 2>&1
psql $P -d $DB -q -f scenario.sql >/dev/null 2>&1
for n in 2 3 4 5 6; do
  [ $n -gt $HASTA ] && break
  f=$(ls ../app/sql/00${n}_*.sql)
  psql $P -d $DB -q -v ON_ERROR_STOP=1 -f $f 2>&1 | grep -i "error" && exit 1
  [ $n -lt $HASTA ] && psql $P -d $DB -q -f scenario_00${n}.sql >/dev/null 2>&1
done
echo "base $DB lista"
