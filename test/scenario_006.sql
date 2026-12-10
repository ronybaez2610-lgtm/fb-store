\set ON_ERROR_STOP 0
\pset pager off
create or replace function pg_temp.como(uid text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false) $$;
\set lolo '11111111-1111-1111-1111-111111111111'
\set tio '22222222-2222-2222-2222-222222222222'
\set mama '33333333-3333-3333-3333-333333333333'
\set vende '44444444-4444-4444-4444-444444444444'
\set v40 'dddddddd-0000-0000-0000-000000000040'
\set v41 'dddddddd-0000-0000-0000-000000000041'
\set rem 'dddddddd-0000-0000-0000-000000000501'
create or replace function pg_temp.stock(v uuid) returns text language sql as
$$ select string_agg(l.nombre || ' ' || coalesce(e.fisico, 0) || '/' || coalesce(e.reservado, 0), ' · ' order by l.orden)
   from locales l left join existencias e on e.local_id = l.id and e.variante_id = v $$;
-- ayer a las 15:30 en Paraguay
create or replace function pg_temp.ayer() returns timestamptz language sql as
$$ select ((now() at time zone 'America/Asuncion')::date - 1 + time '15:30') at time zone 'America/Asuncion' $$;
set role authenticated;

\echo '=== 1. Venta de mostrador cargada ayer 15:30 sin internet, subida hoy'
select pg_temp.como(:'vende');
select pg_temp.stock(:'v40') as antes;
select sincronizar(jsonb_build_object('op', 'f6000000-0000-0000-0000-000000000001', 'tipo', 'crear_venta', 'equipo', 'eq-caja-1',
  'hecha_en', pg_temp.ayer(), 'datos', json_build_object('id', 'a6000000-0000-0000-0000-000000000001', 'local_id', 1, 'entregar', true,
    'items', json_build_array(json_build_object('variante_id', :'v40', 'cantidad', 1)),
    'pagos', json_build_array(json_build_object('id', 'b6000000-0000-0000-0000-000000000001', 'monto', 450000, 'medio', 'efectivo'))))) ? 'numero' as subida;
select pg_temp.stock(:'v40') as despues;
select v.creada_en = pg_temp.ayer() as venta_ayer, v.entregada_en = v.creada_en as mostrador,
       (select bool_and(cobrado_en = pg_temp.ayer()) from pagos where venta_id = v.id) as cobro_ayer,
       (select bool_and(creado_en = pg_temp.ayer()) from movimientos where venta_id = v.id) as movimiento_ayer
from ventas v where v.id = 'a6000000-0000-0000-0000-000000000001';
select jsonb_pretty(caja_dia(jsonb_build_object('fecha', ((now() at time zone 'America/Asuncion')::date - 1)::text, 'local_id', 1))) as caja_de_ayer;
select ahora() = now() as fuera_de_la_subida_es_la_hora_de_siempre;
\echo '--- se reintenta la misma operación: devuelve lo mismo y no duplica'
select sincronizar(jsonb_build_object('op', 'f6000000-0000-0000-0000-000000000001', 'tipo', 'crear_venta', 'hecha_en', pg_temp.ayer(),
  'datos', json_build_object('id', 'a6000000-0000-0000-0000-000000000001'))) ? 'numero' as mismo_resultado;
\echo '--- otra operación con la misma venta (se cortó antes de anotar la subida): tampoco duplica ni cambia la hora'
select sincronizar(jsonb_build_object('op', 'f6000000-0000-0000-0000-000000000002', 'tipo', 'crear_venta', 'hecha_en', now(),
  'datos', json_build_object('id', 'a6000000-0000-0000-0000-000000000001', 'local_id', 1, 'entregar', true,
    'items', json_build_array(json_build_object('variante_id', :'v40', 'cantidad', 1))))) ? 'numero' as reintento;
select count(*) as ventas, bool_and(entregada_en = pg_temp.ayer()) as sigue_ayer from ventas where id = 'a6000000-0000-0000-0000-000000000001';
select pg_temp.stock(:'v40') as sin_cambios;

\echo '=== 2. Cliente nuevo y venta a crédito, cargados hace 2 horas'
select sincronizar(jsonb_build_object('op', 'f6000000-0000-0000-0000-000000000003', 'tipo', 'guardar_cliente', 'hecha_en', now() - interval '2 hours',
  'datos', json_build_object('id', 'c6000000-0000-0000-0000-000000000001', 'nombre', 'Ana Sin Señal', 'telefono', '0981 000 111'))) ->> 'nombre' as cliente;
select sincronizar(jsonb_build_object('op', 'f6000000-0000-0000-0000-000000000004', 'tipo', 'crear_venta', 'hecha_en', now() - interval '2 hours',
  'datos', json_build_object('id', 'a6000000-0000-0000-0000-000000000002', 'local_id', 1, 'entregar', true,
    'cliente_id', 'c6000000-0000-0000-0000-000000000001',
    'items', json_build_array(json_build_object('variante_id', :'v41', 'cantidad', 1)),
    'pagos', json_build_array(json_build_object('monto', 100000, 'medio', 'efectivo')),
    'plan', json_build_object('frecuencia', 'mensual', 'cuota', 175000, 'inicio', ((now() at time zone 'America/Asuncion')::date + 30)::text)))) ? 'numero' as credito;
select c.creado_en between now() - interval '121 minutes' and now() - interval '119 minutes' as cliente_hace_2_horas, v.creada_en between now() - interval '121 minutes' and now() - interval '119 minutes' as venta_hace_2_horas, v.plan_definido_en = v.creada_en as plan_misma_hora
from ventas v join clientes c on c.id = v.cliente_id where v.id = 'a6000000-0000-0000-0000-000000000002';
select debe, atrasado from v_clientes where id = 'c6000000-0000-0000-0000-000000000001';

\echo '=== 3. Entrada de mercadería cargada ayer'
select pg_temp.como(:'mama');
select sincronizar(jsonb_build_object('op', 'f6000000-0000-0000-0000-000000000005', 'tipo', 'registrar_compra', 'hecha_en', pg_temp.ayer(),
  'datos', json_build_object('id', 'e6000000-0000-0000-0000-000000000001', 'local_id', 1,
    'fecha', ((now() at time zone 'America/Asuncion')::date - 1)::text,
    'items', json_build_array(json_build_object('variante_id', :'rem', 'cantidad', 2))))) ? 'numero' as entrada;
select creado_en = pg_temp.ayer() as entrada_ayer from compras where id = 'e6000000-0000-0000-0000-000000000001';
select pg_temp.stock(:'rem') as remera;
select tipo, hecha_en = pg_temp.ayer() as ayer, equipo, resultado ? 'numero' as con_numero from subidas_sin_internet order by subida_en, tipo;

\echo '=== 4. Lo que no se acepta (deben fallar)'
\echo '--- hace más de 30 días'
select sincronizar(jsonb_build_object('op', 'f6000000-0000-0000-0000-000000000006', 'tipo', 'guardar_cliente', 'hecha_en', now() - interval '40 days',
  'datos', json_build_object('id', 'c6000000-0000-0000-0000-000000000002', 'nombre', 'Muy viejo')));
\echo '--- operación desconocida'
select sincronizar(jsonb_build_object('op', 'f6000000-0000-0000-0000-000000000007', 'tipo', 'borrar_todo', 'datos', '{}'::jsonb));
\echo '--- venta sin stock suficiente: no queda nada a medias'
select sincronizar(jsonb_build_object('op', 'f6000000-0000-0000-0000-000000000008', 'tipo', 'crear_venta', 'hecha_en', now(),
  'datos', json_build_object('id', 'a6000000-0000-0000-0000-000000000003', 'local_id', 1, 'entregar', true,
    'items', json_build_array(json_build_object('variante_id', :'v40', 'cantidad', 99)))));
select count(*) as ventas_a_medias from ventas where id = 'a6000000-0000-0000-0000-000000000003';
select count(*) as subidas_fallidas from subidas_sin_internet where id = 'f6000000-0000-0000-0000-000000000008';
\echo '--- una hora futura (reloj adelantado) se toma como ahora'
select sincronizar(jsonb_build_object('op', 'f6000000-0000-0000-0000-000000000009', 'tipo', 'guardar_cliente', 'hecha_en', now() + interval '3 days',
  'datos', json_build_object('id', 'c6000000-0000-0000-0000-000000000003', 'nombre', 'Reloj adelantado'))) ->> 'nombre' as cliente;
select creado_en <= now() as no_quedo_en_el_futuro from clientes where id = 'c6000000-0000-0000-0000-000000000003';

\echo '=== 5. Caja sin internet de cada local'
select pg_temp.como(:'vende');
select caja_nombre, caja_equipo from (select designar_caja('{"local_id":1,"equipo":"eq-caja-1","nombre":"Celular de la caja"}') r) x,
  jsonb_to_record(x.r) as (caja_nombre text, caja_equipo text);
select pg_temp.como(:'mama');
select designar_caja('{"local_id":1,"equipo":"eq-mama","nombre":"Celular de Mamá"}') ->> 'caja_nombre' as cambia_a;
select designar_caja('{"local_id":1,"quitar":true}') ->> 'caja_equipo' as sin_caja;
\echo '--- sin permiso de ventas (debe fallar)'
select pg_temp.como(:'tio');
select designar_caja('{"local_id":1,"equipo":"eq-tio","nombre":"Tío"}');
\echo '--- local que no existe (debe fallar)'
select pg_temp.como(:'vende');
select designar_caja('{"local_id":99,"equipo":"x"}');
select id, caja_equipo, caja_nombre from locales order by id;
reset role;
