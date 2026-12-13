\set ON_ERROR_STOP 0
\pset pager off
create or replace function pg_temp.como(uid text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false) $$;
\set lolo '11111111-1111-1111-1111-111111111111'
\set tio '22222222-2222-2222-2222-222222222222'
\set mama '33333333-3333-3333-3333-333333333333'
\set v40 'dddddddd-0000-0000-0000-000000000040'
\set v41 'dddddddd-0000-0000-0000-000000000041'
\set rem 'dddddddd-0000-0000-0000-000000000201'

\echo '=== 1. Migración: todo el stock anterior quedó en Carapeguá y los totales coinciden'
select v.codigo, v.fisico as total, e.local_id, e.fisico as en_local
from variantes v left join existencias e on e.variante_id = v.id where v.fisico > 0 order by v.codigo;
select count(*) filter (where local_id = 1) as mov_carapegua, count(*) filter (where local_id is null) as mov_sin_local from movimientos;
select numero, local_id from compras order by numero;

set role authenticated;
select pg_temp.como(:'lolo');
\echo '=== 2. Lolo reactiva a Mamá y le asigna Carapeguá; el tío queda en Paraguarí'
select admin_guardar_perfil(json_build_object('id', :'mama', 'activo', true, 'local_id', 1)::jsonb)->>'local_id' as mama_local;
select admin_guardar_perfil(json_build_object('id', :'tio', 'local_id', 2)::jsonb)->>'local_id' as tio_local;
select admin_guardar_perfil(json_build_object('id', :'tio', 'local_id', 9)::jsonb);

\echo '=== 3. La app anterior (sin local_id): la entrada del tío va a SU local (Paraguarí)'
select pg_temp.como(:'tio');
select registrar_compra(json_build_object('id', 'eeeeeeee-0000-0000-0000-0000000000a1', 'items',
  json_build_array(json_build_object('variante_id', :'v40', 'cantidad', 3)))::jsonb)->>'local' as local_entrada;
\echo '--- entrada explícita a Carapeguá por Mamá'
select pg_temp.como(:'mama');
select registrar_compra(json_build_object('id', 'eeeeeeee-0000-0000-0000-0000000000a2', 'local_id', 1, 'items',
  json_build_array(json_build_object('variante_id', :'v41', 'cantidad', 4)))::jsonb)->>'local' as local_entrada;
select codigo, fisico as total, por_local from v_inventario where id in (:'v40', :'v41') order by codigo;

\echo '=== 4. Envío Carapeguá → Paraguarí (Mamá, permiso compras)'
\set envio1 '{"id":"aaaa0000-0000-0000-0000-00000000e001","origen_id":1,"destino_id":2,"nota":"Para el sábado","items":[{"variante_id":"dddddddd-0000-0000-0000-000000000041","cantidad":2},{"variante_id":"dddddddd-0000-0000-0000-000000000042","cantidad":1}]}'
select r->>'numero' as envio, r->>'estado' as estado, r->>'unidades' as unidades from (select registrar_envio(:'envio1') r) x;
\echo '--- reintento: no descuenta dos veces'
select registrar_envio(:'envio1')->>'estado' as estado_reintento;
select codigo, fisico as total, en_camino, por_local from v_inventario where id in (:'v41', 'dddddddd-0000-0000-0000-000000000042') order by codigo;
\echo '--- mismo local de origen y destino (debe fallar)'
select registrar_envio('{"id":"aaaa0000-0000-0000-0000-00000000e0ff","origen_id":1,"destino_id":1,"items":[{"variante_id":"dddddddd-0000-0000-0000-000000000041","cantidad":1}]}');
\echo '--- más de lo que hay en el origen (debe fallar y no dejar nada a medias)'
select registrar_envio('{"id":"aaaa0000-0000-0000-0000-00000000e002","origen_id":1,"destino_id":2,"items":[{"variante_id":"dddddddd-0000-0000-0000-000000000041","cantidad":99}]}');
select count(*) as envios_guardados from envios;

\echo '=== 5. El tío confirma la llegada en Paraguarí'
select pg_temp.como(:'tio');
select r->>'estado' as estado, r->>'recibido_por' as recibio from (select recibir_envio('{"id":"aaaa0000-0000-0000-0000-00000000e001"}') r) x;
select recibir_envio('{"id":"aaaa0000-0000-0000-0000-00000000e001"}')->>'estado' as reintento_recibir;
select codigo, fisico as total, en_camino, por_local from v_inventario where id in (:'v41', 'dddddddd-0000-0000-0000-000000000042') order by codigo;
\echo '--- anular un envío que ya llegó (debe fallar)'
select anular_envio('{"id":"aaaa0000-0000-0000-0000-00000000e001","motivo":"error"}');

\echo '=== 6. Envío Paraguarí → Carapeguá anulado antes de llegar: vuelve al origen'
select registrar_envio('{"id":"aaaa0000-0000-0000-0000-00000000e003","origen_id":2,"destino_id":1,"items":[{"variante_id":"dddddddd-0000-0000-0000-000000000040","cantidad":2}]}')->>'estado' as estado;
select codigo, por_local, en_camino from v_inventario where id = :'v40';
select anular_envio('{"id":"aaaa0000-0000-0000-0000-00000000e003"}');
select r->>'estado' as estado, r->>'anulado_por' as anulo, r->>'motivo_anulacion' as motivo
from (select anular_envio('{"id":"aaaa0000-0000-0000-0000-00000000e003","motivo":"Al final se queda en Paraguarí"}') r) x;
select codigo, por_local, en_camino from v_inventario where id = :'v40';
select recibir_envio('{"id":"aaaa0000-0000-0000-0000-00000000e003"}');

\echo '=== 7. Anular una entrada cuando esas unidades ya se mandaron a otro local (debe fallar)'
select pg_temp.como(:'mama');
select registrar_envio('{"id":"aaaa0000-0000-0000-0000-00000000e004","origen_id":1,"destino_id":2,"items":[{"variante_id":"dddddddd-0000-0000-0000-000000000041","cantidad":4}]}')->>'estado' as estado;
select anular_compra('{"id":"eeeeeeee-0000-0000-0000-0000000000a2","motivo":"prueba de anulación"}');

\echo '=== 8. Permisos'
reset role; update perfiles set perm_compras = false, perm_mercaderia = false where id = :'mama'; set role authenticated;
select pg_temp.como(:'mama');
select registrar_envio('{"id":"aaaa0000-0000-0000-0000-00000000e005","origen_id":1,"destino_id":2,"items":[{"variante_id":"dddddddd-0000-0000-0000-000000000040","cantidad":1}]}');
\echo '--- recibir lo puede hacer cualquiera del personal (Mamá sin permisos recibe el ENV-0004)'
select recibir_envio('{"id":"aaaa0000-0000-0000-0000-00000000e004"}')->>'estado' as estado;
\echo '--- nadie puede llamar directo a mover_stock (debe fallar)'
select mover_stock(:'v40'::uuid, 1::smallint, 100, 0, 'ajuste', :'mama'::uuid);
\echo '--- escribir directo en existencias (debe fallar)'
update existencias set fisico = 1000;

\echo '=== 9. Inicio por local y totales finales'
select pg_temp.como(:'lolo');
select r->'pares' as pares_todos, r->'unidades' as unidades_todos,
       jsonb_array_length(r->'envios_en_camino') as en_camino
from (select resumen_inicio('{}') r) x;
select r->'pares' as pares_paraguari, r->'unidades' as unidades_paraguari from (select resumen_inicio('{"local_id":2}') r) x;
select nombre, color, disponible as total, por_local->'1'->>'disponible' as carapegua,
       por_local->'2'->>'disponible' as paraguari, por_local->'2'->'talles' as talles_paraguari
from v_catalogo where fisico > 0 order by nombre, color;
select tipo, referencia, responsable, motivo from v_anulaciones order by fecha;
select codigo, tipo, local, d_fisico, fisico_resultante, envio_numero from v_movimientos where variante_id = :'v41' order by creado_en;
reset role;
select case when exists (select 1 from variantes v
  where v.fisico <> coalesce((select sum(fisico) from existencias e where e.variante_id = v.id), 0)
     or v.reservado <> coalesce((select sum(reservado) from existencias e where e.variante_id = v.id), 0))
  then 'TOTALES MAL' else 'totales = suma de locales ✔' end as control;
