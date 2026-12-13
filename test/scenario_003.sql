\set ON_ERROR_STOP 0
\pset pager off
create or replace function pg_temp.como(uid text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false) $$;

\echo '=== 1. Categorías después del 003'
select id, nombre, prefijo, unidad, ejemplos, talles_rapidos from categorias order by orden;

\echo '=== 2. Códigos de talle'
select t, codigo_talle(t) from unnest(array['Único', 'unico', 'U', '', '1,9 L', '40 oz', '500 ml', '39,5', '42.5', 'XL', 'Ñandutí']) t;

set role authenticated;
select pg_temp.como('11111111-1111-1111-1111-111111111111');
\echo '=== 3. Termo en la categoría nueva, con Único y capacidades'
select jsonb_path_query_array(guardar_modelo('{"id":"aaaaaaaa-0000-0000-0000-000000000301","categoria_id":5,"marca":"Stanley","nombre":"Termo Classic","precio":350000,"colores":[{"id":"cccccccc-0000-0000-0000-000000000301","nombre":"Verde","variantes":[{"id":"dddddddd-0000-0000-0000-000000000301","talle":"1,9 L"},{"id":"dddddddd-0000-0000-0000-000000000302","talle":"40 oz"},{"id":"dddddddd-0000-0000-0000-000000000303","talle":"Único"}]}]}'), '$.colores[*].variantes[*].codigo') as codigos_termo;
\echo '--- cinta en Accesorios'
select jsonb_path_query_array(guardar_modelo('{"id":"aaaaaaaa-0000-0000-0000-000000000302","categoria_id":4,"nombre":"Cinta coban","precio":15000,"colores":[{"id":"cccccccc-0000-0000-0000-000000000302","nombre":"Azul","variantes":[{"id":"dddddddd-0000-0000-0000-000000000311","talle":"Único"}]}]}'), '$.colores[*].variantes[*].codigo') as codigos_cinta;
\echo '--- short en Ropa'
select jsonb_path_query_array(guardar_modelo('{"id":"aaaaaaaa-0000-0000-0000-000000000303","categoria_id":3,"nombre":"Short Albirroja","precio":120000,"colores":[{"id":"cccccccc-0000-0000-0000-000000000303","nombre":"Blanco","variantes":[{"id":"dddddddd-0000-0000-0000-000000000321","talle":"M"}]}]}'), '$.colores[*].variantes[*].codigo') as codigos_short;
\echo '--- el catálogo y el inventario muestran la categoría nueva'
select distinct categoria, unidad from v_inventario where modelo_id in ('aaaaaaaa-0000-0000-0000-000000000301', 'aaaaaaaa-0000-0000-0000-000000000302') order by 1;
select distinct categoria from v_catalogo where categoria_id = 5;
\echo '--- los códigos que ya existían no cambiaron'
select codigo from variantes where modelo_id in ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002') order by codigo;
reset role;
