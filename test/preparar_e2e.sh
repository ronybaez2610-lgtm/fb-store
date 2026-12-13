#!/bin/bash
# Base limpia para la prueba de punta a punta: simulador de Supabase + scripts 001 al 006 + tres usuarios.
set -e
cd "$(dirname "$0")"
P="-h /tmp -p 5544 -U postgres"
psql $P -d postgres -qc "drop database if exists fbe2e" >/dev/null
createdb $P fbe2e
psql $P -d fbe2e -q -f supabase_mock.sql >/dev/null 2>&1 || true
# Caso más estricto de Supabase: el proyecto NO expone solas las tablas nuevas a la API.
# El script tiene que dar los permisos de lectura por su cuenta.
psql $P -d fbe2e -q -c "alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
  alter default privileges in schema public revoke all on functions from anon, authenticated, service_role;
  alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;"
psql $P -d fbe2e -q -v ON_ERROR_STOP=1 -f ../app/sql/001_mercaderia.sql 2>&1 | grep -v NOTICE || true
psql $P -d fbe2e -q -v ON_ERROR_STOP=1 -f ../app/sql/002_locales.sql 2>&1 | grep -v "NOTICE\|resultado\|Locales listos\|^-*$\|row" || true
psql $P -d fbe2e -q -v ON_ERROR_STOP=1 -f ../app/sql/003_categorias.sql 2>&1 | grep -v "NOTICE\|resultado\|Categorías listas\|^-*$\|row" || true
psql $P -d fbe2e -q -v ON_ERROR_STOP=1 -f ../app/sql/004_pedidos.sql 2>&1 | grep -v "NOTICE\|resultado\|Pedidos listos\|^-*$\|row" || true
psql $P -d fbe2e -q -v ON_ERROR_STOP=1 -f ../app/sql/005_ventas.sql 2>&1 | grep -v "NOTICE\|resultado\|Ventas listas\|^-*$\|row" || true
psql $P -d fbe2e -q -v ON_ERROR_STOP=1 -f ../app/sql/006_sin_internet.sql 2>&1 | grep -v "NOTICE\|resultado\|Trabajo sin internet listo\|^-*$\|row" || true
# Lolo primero (queda como administrador), después el tío y la mamá, como se haría en Supabase.
psql $P -d fbe2e -q -v ON_ERROR_STOP=1 <<'SQL'
insert into auth.users (email, encrypted_password, raw_user_meta_data, created_at) values
  ('lolo@fbstore.local', extensions.crypt('lolo123', extensions.gen_salt('bf', 10)), '{"nombre":"Lolo"}', now() - interval '2 minutes');
insert into auth.users (email, encrypted_password, raw_user_meta_data, created_at) values
  ('tio@fbstore.local', extensions.crypt('tio123', extensions.gen_salt('bf', 10)), '{}', now() - interval '1 minute');
insert into auth.users (email, encrypted_password, raw_user_meta_data) values
  ('mama@fbstore.local', extensions.crypt('mama123', extensions.gen_salt('bf', 10)), '{}');
-- una vendedora (sin permiso de precios), para probar que no puede cambiar el precio
insert into auth.users (email, encrypted_password, raw_user_meta_data, created_at) values
  ('vende@fbstore.local', extensions.crypt('vende123', extensions.gen_salt('bf', 10)), '{"nombre":"Vero"}', now() + interval '1 minute');
update public.perfiles set perm_ventas = true, perm_cobros = true, local_id = 1 where usuario = 'vende';
SQL
rm -rf /tmp/mock_storage && mkdir -p /tmp/mock_storage
psql $P -d fbe2e -Atc "select usuario || ' · ' || nombre || case when es_admin then ' · admin' else '' end from perfiles order by creado_en"
