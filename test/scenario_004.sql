\set ON_ERROR_STOP 0
\pset pager off
create or replace function pg_temp.como(uid text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false) $$;
\set lolo '11111111-1111-1111-1111-111111111111'
\set tio '22222222-2222-2222-2222-222222222222'
\set mama '33333333-3333-3333-3333-333333333333'
\set v40 'dddddddd-0000-0000-0000-000000000040'
\set v41 'dddddddd-0000-0000-0000-000000000041'
\set v42 'dddddddd-0000-0000-0000-000000000042'
create or replace function pg_temp.stock(v uuid) returns text language sql as
$$ select string_agg(l.nombre || ' ' || coalesce(e.fisico, 0) || '/' || coalesce(e.reservado, 0), ' · ' order by l.orden)
   from locales l left join existencias e on e.local_id = l.id and e.variante_id = v $$;

set role authenticated;
select pg_temp.como(:'lolo');
select admin_guardar_perfil(json_build_object('id', :'mama', 'perm_compras', true)::jsonb)->>'perm_compras' as mama_compras;

\echo '=== 1. Mamá (Carapeguá) le pide a Paraguarí: 2 del talle 40 y 1 del 41'
select pg_temp.como(:'mama');
\set ped1 '{"id":"bbbb0000-0000-0000-0000-0000000000a1","origen_id":2,"destino_id":1,"nota":"Cliente viene el sábado","items":[{"variante_id":"dddddddd-0000-0000-0000-000000000040","cantidad":2},{"variante_id":"dddddddd-0000-0000-0000-000000000041","cantidad":1}]}'
select r->>'numero' as pedido, r->>'estado' as estado, r->>'origen' as a, r->>'destino' as para, r->>'unidades' as unidades
from (select crear_pedido(:'ped1') r) x;
\echo '--- reintento: no aparta dos veces'
select crear_pedido(:'ped1')->>'numero' as numero_reintento;
\echo '--- stock (físico/apartado): en Paraguarí quedan apartados'
select pg_temp.stock(:'v40') as t40, pg_temp.stock(:'v41') as t41;
select codigo, disponible, por_local from v_inventario where id = :'v40';
\echo '--- pedir más de lo que hay (debe fallar)'
select crear_pedido(json_build_object('id', 'bbbb0000-0000-0000-0000-0000000000a9', 'origen_id', 2, 'destino_id', 1, 'items',
  json_build_array(json_build_object('variante_id', :'v42', 'cantidad', 5)))::jsonb);
\echo '--- a sí mismo (debe fallar)'
select crear_pedido(json_build_object('id', 'bbbb0000-0000-0000-0000-0000000000a8', 'origen_id', 1, 'destino_id', 1, 'items',
  json_build_array(json_build_object('variante_id', :'v42', 'cantidad', 1)))::jsonb);

\echo '=== 2. Lo apartado no se puede mandar en otro envío (debe fallar: hay 1 libre del 40)'
select pg_temp.como(:'tio');
select registrar_envio(json_build_object('id', 'aaaa0000-0000-0000-0000-0000000000f1', 'origen_id', 2, 'destino_id', 1, 'items',
  json_build_array(json_build_object('variante_id', :'v40', 'cantidad', 2)))::jsonb);
\echo '--- el inicio de Paraguarí muestra el pedido'
select jsonb_path_query_array(resumen_inicio('{"local_id":2}'), '$.pedidos_pendientes[*].numero') as pedidos_paraguari,
       jsonb_path_query_array(resumen_inicio('{"local_id":1}'), '$.pedidos_pendientes[*].destino') as pedidos_carapegua;

\echo '=== 3. El tío lo manda, pero solo 1 del 40 (el 41 no lo encontró)'
\set env1 '{"id":"bbbb0000-0000-0000-0000-0000000000a1","envio_id":"aaaa0000-0000-0000-0000-0000000000f2","items":[{"variante_id":"dddddddd-0000-0000-0000-000000000040","cantidad":1},{"variante_id":"dddddddd-0000-0000-0000-000000000041","cantidad":0}]}'
select r->>'estado' as estado, r->>'envio_numero' as envio, r->>'unidades_enviadas' as enviadas,
       jsonb_path_query_array(r, '$.items[*].enviado') as enviado_por_item
from (select enviar_pedido(:'env1') r) x;
\echo '--- reintento: no descuenta dos veces'
select enviar_pedido(:'env1')->>'estado' as estado_reintento;
select pg_temp.stock(:'v40') as t40, pg_temp.stock(:'v41') as t41;
select numero, origen, destino, estado, unidades, pedido_numero, nota from v_envios where id = 'aaaa0000-0000-0000-0000-0000000000f2';
\echo '--- mandar más de lo pedido (debe fallar)'
\set ped2 '{"id":"bbbb0000-0000-0000-0000-0000000000a2","origen_id":2,"destino_id":1,"items":[{"variante_id":"dddddddd-0000-0000-0000-000000000041","cantidad":2}]}'
select pg_temp.como(:'mama');
select crear_pedido(:'ped2')->>'numero' as pedido2;
select pg_temp.como(:'tio');
select enviar_pedido('{"id":"bbbb0000-0000-0000-0000-0000000000a2","items":[{"variante_id":"dddddddd-0000-0000-0000-000000000041","cantidad":3}]}');
\echo '--- mandar cero de todo (debe fallar)'
select enviar_pedido('{"id":"bbbb0000-0000-0000-0000-0000000000a2","items":[]}');

\echo '=== 4. Llega a Carapeguá: el pedido queda recibido'
select pg_temp.como(:'mama');
select recibir_envio('{"id":"aaaa0000-0000-0000-0000-0000000000f2"}')->>'estado' as envio;
select numero, estado, unidades, unidades_enviadas, recibido_por from v_pedidos where id = 'bbbb0000-0000-0000-0000-0000000000a1';
select pg_temp.stock(:'v40') as t40;

\echo '=== 5. El tío no puede mandar el PED-0002: sin motivo falla, con motivo se libera'
select pg_temp.como(:'tio');
select cancelar_pedido('{"id":"bbbb0000-0000-0000-0000-0000000000a2"}');
select r->>'estado' as estado, r->>'cancelado_por' as por, r->>'motivo_cancelacion' as motivo
from (select cancelar_pedido('{"id":"bbbb0000-0000-0000-0000-0000000000a2","motivo":"Se vendió ayer"}') r) x;
select pg_temp.stock(:'v41') as t41;
\echo '--- un pedido cancelado no se puede mandar (debe fallar)'
select enviar_pedido('{"id":"bbbb0000-0000-0000-0000-0000000000a2"}');
select tipo, referencia, responsable, motivo from v_anulaciones where tipo = 'pedido';

\echo '=== 6. PED-0003: se manda todo con un toque; después ya no se puede cancelar'
select pg_temp.como(:'mama');
select crear_pedido('{"id":"bbbb0000-0000-0000-0000-0000000000a3","origen_id":2,"destino_id":1,"items":[{"variante_id":"dddddddd-0000-0000-0000-000000000041","cantidad":2}]}')->>'numero' as pedido3;
select pg_temp.como(:'tio');
select r->>'estado' as estado, r->>'unidades_enviadas' as enviadas from (select enviar_pedido('{"id":"bbbb0000-0000-0000-0000-0000000000a3"}') r) x;
select pg_temp.como(:'mama');
select cancelar_pedido('{"id":"bbbb0000-0000-0000-0000-0000000000a3","motivo":"Ya no hace falta"}');
\echo '--- si el envío se anula, el pedido lo muestra y la mercadería vuelve a Paraguarí'
select pg_temp.como(:'tio');
select anular_envio(json_build_object('id', (select envio_id from pedidos where numero = 3), 'motivo', 'No salió el colectivo')::jsonb)->>'estado' as envio;
select numero, estado from v_pedidos where numero = 3;
select pg_temp.stock(:'v41') as t41;

\echo '=== 7. Sin permiso no se pide (debe fallar)'
select pg_temp.como(:'lolo');
select admin_guardar_perfil(json_build_object('id', :'mama', 'perm_compras', false, 'perm_mercaderia', false, 'perm_ventas', false, 'perm_anular', false)::jsonb)->>'usuario';
select pg_temp.como(:'mama');
select crear_pedido('{"id":"bbbb0000-0000-0000-0000-0000000000a4","origen_id":2,"destino_id":1,"items":[{"variante_id":"dddddddd-0000-0000-0000-000000000041","cantidad":1}]}');
\echo '--- y quien no hizo el pedido ni maneja mercadería no lo cancela'
select pg_temp.como(:'tio');
select crear_pedido('{"id":"bbbb0000-0000-0000-0000-0000000000a5","origen_id":2,"destino_id":1,"items":[{"variante_id":"dddddddd-0000-0000-0000-000000000041","cantidad":1}]}')->>'numero' as pedido_tio;
select pg_temp.como(:'mama');
select cancelar_pedido('{"id":"bbbb0000-0000-0000-0000-0000000000a5","motivo":"Probando"}');
\echo '--- el tío (quien lo pidió) sí lo cancela'
select pg_temp.como(:'tio');
select cancelar_pedido('{"id":"bbbb0000-0000-0000-0000-0000000000a5","motivo":"Me equivoqué de local"}')->>'estado' as estado;
select pg_temp.como(:'lolo');
select admin_guardar_perfil(json_build_object('id', :'mama', 'perm_compras', true, 'perm_anular', true)::jsonb)->>'perm_compras' as mama_compras;

\echo '=== 8. Lo de antes sigue andando (entrada y envío común con el nuevo mover_stock)'
select pg_temp.como(:'tio');
select registrar_compra(json_build_object('id', 'eeeeeeee-0000-0000-0000-0000000000b1', 'local_id', 2, 'items',
  json_build_array(json_build_object('variante_id', :'v42', 'cantidad', 2)))::jsonb)->>'numero' as entrada;
select registrar_envio(json_build_object('id', 'aaaa0000-0000-0000-0000-0000000000f3', 'origen_id', 2, 'destino_id', 1, 'items',
  json_build_array(json_build_object('variante_id', :'v42', 'cantidad', 1)))::jsonb)->>'numero' as envio_comun;

\echo '=== 9. Historial del talle 40 con el número de pedido'
select tipo, local, d_fisico, d_reservado, fisico_resultante, reservado_resultante, pedido_numero, envio_numero, nota
from v_movimientos where variante_id = :'v40' and pedido_id is not null order by creado_en, tipo;
\echo '--- lista de pedidos'
select numero, origen, destino, estado, unidades, unidades_enviadas, pedido_por, cancelado_por from v_pedidos order by numero;
reset role;
