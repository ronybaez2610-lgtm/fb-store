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
\set vaso 'dddddddd-0000-0000-0000-000000000303'
\set rem 'dddddddd-0000-0000-0000-000000000501'
create or replace function pg_temp.stock(v uuid) returns text language sql as
$$ select string_agg(l.nombre || ' ' || coalesce(e.fisico, 0) || '/' || coalesce(e.reservado, 0), ' · ' order by l.orden)
   from locales l left join existencias e on e.local_id = l.id and e.variante_id = v $$;
create or replace function pg_temp.resumen(r jsonb) returns text language sql as
$$ select format('V-%s %s · total %s · pagado %s · debe %s · a reintegrar %s', lpad(r->>'numero', 4, '0'), r->>'estado',
                 r->>'total', r->>'neto', r->>'debe', r->>'a_reintegrar') $$;

\echo '=== 0. Preparación: vendedora nueva, remera de 280.000 y entradas con costo en Carapeguá'
insert into auth.users (id, email, encrypted_password, raw_user_meta_data)
values (:'vende', 'vende@fbstore.local', 'x', '{"nombre":"Vendedora"}') on conflict do nothing;
select usuario, perm_precios, perm_anular from perfiles order by creado_en;
set role authenticated;
select pg_temp.como(:'lolo');
select admin_guardar_perfil(json_build_object('id', :'vende', 'perm_ventas', true, 'perm_cobros', true, 'local_id', 1)::jsonb)->>'perm_precios' as vende_precios;
select admin_guardar_perfil(json_build_object('id', :'mama', 'perm_ventas', true)::jsonb)->>'perm_ventas' as mama_ventas;
select jsonb_path_query_array(guardar_modelo('{"id":"aaaaaaaa-0000-0000-0000-000000000501","categoria_id":3,"nombre":"Remera Albirroja","precio":280000,"colores":[{"id":"cccccccc-0000-0000-0000-000000000501","nombre":"Roja","variantes":[{"id":"dddddddd-0000-0000-0000-000000000501","talle":"M"}]}]}'), '$.colores[*].variantes[*].codigo') as remera;
select pg_temp.como(:'mama');
select registrar_compra(json_build_object('id', 'eeeeeeee-0000-0000-0000-0000000005c1', 'local_id', 1, 'items', json_build_array(
  json_build_object('variante_id', :'v40', 'cantidad', 4, 'costo_unitario', 250000),
  json_build_object('variante_id', :'v41', 'cantidad', 4, 'costo_unitario', 260000),
  json_build_object('variante_id', :'vaso', 'cantidad', 5, 'costo_unitario', 112000),
  json_build_object('variante_id', :'rem', 'cantidad', 3, 'costo_unitario', 150000)))::jsonb)->>'numero' as entrada;

\echo '=== 1. Cliente nuevo (vendedora)'
select pg_temp.como(:'vende');
select nombre, telefono, debe from (select (guardar_cliente('{"id":"c1000000-0000-0000-0000-000000000001","nombre":"Juan Pérez","telefono":"0981 123 456"}')) r) x,
  jsonb_to_record(x.r) as (nombre text, telefono text, debe bigint);
\echo '--- sin nombre (debe fallar)'
select guardar_cliente('{"id":"c1000000-0000-0000-0000-000000000009","nombre":"  "}');

\echo '=== 2. Ejemplo del documento: reserva de 280.000 con seña de 100.000'
select pg_temp.resumen(crear_venta(json_build_object('id', 'a5000000-0000-0000-0000-000000000001', 'local_id', 1,
  'cliente_id', 'c1000000-0000-0000-0000-000000000001', 'entregar', false,
  'items', json_build_array(json_build_object('variante_id', :'rem', 'cantidad', 1)),
  'pagos', json_build_array(json_build_object('id', 'b5000000-0000-0000-0000-000000000001', 'monto', 100000, 'medio', 'efectivo')))::jsonb));
select pg_temp.stock(:'rem') as remera;
\echo '--- reintento: no duplica'
select crear_venta(json_build_object('id', 'a5000000-0000-0000-0000-000000000001', 'local_id', 1, 'cliente_id', 'c1000000-0000-0000-0000-000000000001',
  'items', json_build_array(json_build_object('variante_id', :'rem', 'cantidad', 1)))::jsonb)->>'numero' as numero, pg_temp.stock(:'rem') as remera;
\echo '--- segunda cuota de 60.000 por transferencia'
select pg_temp.resumen(registrar_pago('{"id":"b5000000-0000-0000-0000-000000000002","venta_id":"a5000000-0000-0000-0000-000000000001","monto":60000,"medio":"transferencia"}'));
select count(*) as pagos, sum(monto) as abonado from pagos where venta_id = 'a5000000-0000-0000-0000-000000000001' and anulado_en is null;
\echo '--- cobrar más de lo que debe (debe fallar)'
select registrar_pago('{"id":"b5000000-0000-0000-0000-000000000003","venta_id":"a5000000-0000-0000-0000-000000000001","monto":130000,"medio":"efectivo"}');
\echo '--- reserva sin cliente (debe fallar)'
select crear_venta(json_build_object('id', 'a5000000-0000-0000-0000-000000000099', 'local_id', 1,
  'items', json_build_array(json_build_object('variante_id', :'v40', 'cantidad', 1)))::jsonb);

\echo '=== 3. Precio distinto al de lista'
\echo '--- la vendedora no puede (debe fallar)'
select crear_venta(json_build_object('id', 'a5000000-0000-0000-0000-000000000098', 'local_id', 1, 'entregar', true,
  'items', json_build_array(json_build_object('variante_id', :'vaso', 'cantidad', 1, 'precio', 112000)),
  'pagos', json_build_array(json_build_object('monto', 112000, 'medio', 'efectivo')))::jsonb);
\echo '--- la mamá sí: el vaso Hydrate a 112.000 (lista 350.000), venta de mostrador pagada'
select pg_temp.como(:'mama');
select pg_temp.resumen(r), r->>'descuento' as descuento, r->>'ganancia' as ganancia_mama,
       r#>>'{lineas,0,motivo_precio}' as motivo, r#>>'{lineas,0,precio_por}' as por
from (select crear_venta(json_build_object('id', 'a5000000-0000-0000-0000-000000000002', 'local_id', 1, 'entregar', true,
  'items', json_build_array(json_build_object('variante_id', :'vaso', 'cantidad', 1, 'precio', 112000, 'motivo_precio', 'Viene X, precio especial')),
  'pagos', json_build_array(json_build_object('monto', 112000, 'medio', 'qr')))::jsonb) r) x;
select pg_temp.stock(:'vaso') as vaso;
\echo '--- la vendedora ve la venta pero no la ganancia ni los costos'
select pg_temp.como(:'vende');
select (r ? 'ganancia') as ve_ganancia, r#>>'{lineas,0,costo_unitario}' as costo
from (select detalle_venta('{"id":"a5000000-0000-0000-0000-000000000002"}') r) x;
select numero, total, ganancia from v_ventas where numero = 2;
select count(*) as costos_visibles from venta_costos;

\echo '=== 4. Mostrador sin cliente: pago dividido (efectivo + tarjeta)'
select pg_temp.resumen(crear_venta(json_build_object('id', 'a5000000-0000-0000-0000-000000000003', 'local_id', 1, 'entregar', true,
  'items', json_build_array(json_build_object('variante_id', :'v40', 'cantidad', 1)),
  'pagos', json_build_array(json_build_object('monto', 200000, 'medio', 'efectivo'), json_build_object('monto', 250000, 'medio', 'tarjeta_debito')))::jsonb));
select pg_temp.stock(:'v40') as t40;
\echo '--- mostrador debiendo sin cliente (debe fallar)'
select crear_venta(json_build_object('id', 'a5000000-0000-0000-0000-000000000097', 'local_id', 1, 'entregar', true,
  'items', json_build_array(json_build_object('variante_id', :'v40', 'cantidad', 1)),
  'pagos', json_build_array(json_build_object('monto', 100000, 'medio', 'efectivo')))::jsonb);
\echo '--- mostrador debiendo con cliente pero sin plan (debe fallar)'
select crear_venta(json_build_object('id', 'a5000000-0000-0000-0000-000000000096', 'local_id', 1, 'entregar', true,
  'cliente_id', 'c1000000-0000-0000-0000-000000000001',
  'items', json_build_array(json_build_object('variante_id', :'v40', 'cantidad', 1)))::jsonb);
\echo '--- más de lo que hay (debe fallar)'
select crear_venta(json_build_object('id', 'a5000000-0000-0000-0000-000000000095', 'local_id', 1, 'entregar', true,
  'items', json_build_array(json_build_object('variante_id', :'v41', 'cantidad', 9)),
  'pagos', json_build_array(json_build_object('monto', 1, 'medio', 'efectivo')))::jsonb);

\echo '=== 5. Entregar la reserva debiendo 120.000: sin plan falla; con plan quincenal de 60.000 se entrega'
select entregar_venta('{"id":"a5000000-0000-0000-0000-000000000001","entrega_modo":"domicilio","entrega_direccion":"Barrio San José"}');
select pg_temp.resumen(r), r->>'entrega_modo' as modo, r->>'plan_frecuencia' as frec, r->>'plan_cuotas' as cuotas,
       r->>'proxima_cuota_fecha' = (hoy_py() + 15)::text as proxima_en_15_dias, r->>'atrasado' as atrasado,
       jsonb_path_query_array(r, '$.cuotas[*].monto') as montos
from (select entregar_venta(json_build_object('id', 'a5000000-0000-0000-0000-000000000001', 'entrega_modo', 'domicilio',
  'entrega_direccion', 'Barrio San José', 'plan', json_build_object('frecuencia', 'quincenal', 'cuota', 60000))::jsonb) r) x;
select pg_temp.stock(:'rem') as remera;

\echo '=== 6. Cuotas atrasadas (se simula que la primera venció hace 20 días)'
reset role;
update ventas set plan_inicio = hoy_py() - 20 where id = 'a5000000-0000-0000-0000-000000000001';
set role authenticated;
select pg_temp.como(:'vende');
select numero, debe, atrasado, proxima_cuota_fecha = hoy_py() - 20 as atrasada_desde_hace_20, proxima_cuota_monto from v_ventas where numero = 1;
select jsonb_path_query_array(resumen_ventas('{"local_id":1}'), '$.atrasadas[*].numero') as atrasadas;
select pg_temp.resumen(registrar_pago('{"id":"b5000000-0000-0000-0000-000000000004","venta_id":"a5000000-0000-0000-0000-000000000001","monto":60000,"medio":"efectivo"}'));
select numero, debe, atrasado, proxima_cuota_fecha = hoy_py() - 5 as siguiente_vencio_hace_5, proxima_cuota_monto from v_ventas where numero = 1;
select jsonb_path_query_array(detalle_venta('{"id":"a5000000-0000-0000-0000-000000000001"}'), '$.cuotas[*].estado') as estados;

\echo '=== 7. Reserva sin seña: aviso a los 30 días, mantener y liberar'
select pg_temp.como(:'mama');
select guardar_cliente('{"id":"c1000000-0000-0000-0000-000000000002","nombre":"Ana Gómez"}')->>'nombre';
select pg_temp.resumen(crear_venta(json_build_object('id', 'a5000000-0000-0000-0000-000000000004', 'local_id', 1,
  'cliente_id', 'c1000000-0000-0000-0000-000000000002', 'items', json_build_array(json_build_object('variante_id', :'v41', 'cantidad', 1)))::jsonb));
reset role;
update ventas set creada_en = now() - interval '31 days' where id = 'a5000000-0000-0000-0000-000000000004';
set role authenticated;
select numero, revisar from v_ventas where numero = 4;
select resumen_ventas('{"local_id":1}')->>'revisar_total' as para_revisar;
\echo '--- la vendedora no decide (debe fallar)'
select pg_temp.como(:'vende');
select mantener_reserva('{"id":"a5000000-0000-0000-0000-000000000004"}');
select pg_temp.como(:'mama');
select r->>'revisar' as revisar_despues_de_mantener from (select mantener_reserva('{"id":"a5000000-0000-0000-0000-000000000004"}') r) x;
select pg_temp.stock(:'v41') as t41_antes;
select pg_temp.resumen(cancelar_venta('{"id":"a5000000-0000-0000-0000-000000000004","motivo":"30 días sin seña, no contesta"}'));
select pg_temp.stock(:'v41') as t41_liberado;

\echo '=== 8. Cancelar una reserva con seña: queda para reintegrar hasta que se devuelve'
select pg_temp.resumen(crear_venta(json_build_object('id', 'a5000000-0000-0000-0000-000000000005', 'local_id', 1,
  'cliente_id', 'c1000000-0000-0000-0000-000000000002', 'items', json_build_array(json_build_object('variante_id', :'v41', 'cantidad', 1)),
  'pagos', json_build_array(json_build_object('id', 'b5000000-0000-0000-0000-000000000005', 'monto', 50000, 'medio', 'efectivo')),
  'plan', json_build_object('frecuencia', 'semanal', 'cuota', 100000))::jsonb));
select pg_temp.como(:'vende');
\echo '--- la vendedora no cancela (debe fallar)'
select cancelar_venta('{"id":"a5000000-0000-0000-0000-000000000005","motivo":"El cliente se arrepintió"}');
select pg_temp.como(:'mama');
select pg_temp.resumen(cancelar_venta('{"id":"a5000000-0000-0000-0000-000000000005","motivo":"El cliente se arrepintió"}'));
select jsonb_path_query_array(resumen_ventas('{"local_id":1}'), '$.a_reintegrar[*].a_reintegrar') as pendiente_de_devolver;
\echo '--- devolver más de lo pagado (debe fallar)'
select registrar_reintegro('{"id":"d5000000-0000-0000-0000-000000000001","venta_id":"a5000000-0000-0000-0000-000000000005","monto":60000,"medio":"efectivo"}');
select pg_temp.resumen(registrar_reintegro('{"id":"d5000000-0000-0000-0000-000000000001","venta_id":"a5000000-0000-0000-0000-000000000005","monto":50000,"medio":"efectivo"}'));
\echo '--- el cobro original se conserva'
select monto, medio, anulado_en is null as vigente from pagos where venta_id = 'a5000000-0000-0000-0000-000000000005';
\echo '--- anular un cobro ya devuelto (debe fallar)'
select anular_pago('{"id":"b5000000-0000-0000-0000-000000000005","motivo":"Error de carga"}');

\echo '=== 9. Cambio de talle (40 por 41, mismo modelo, mismo precio) y después devolución'
select pg_temp.como(:'vende');
select pg_temp.resumen(crear_venta(json_build_object('id', 'a5000000-0000-0000-0000-000000000006', 'local_id', 1, 'entregar', true,
  'cliente_id', 'c1000000-0000-0000-0000-000000000001', 'items', json_build_array(json_build_object('variante_id', :'v40', 'cantidad', 1)),
  'pagos', json_build_array(json_build_object('monto', 450000, 'medio', 'efectivo')))::jsonb));
select pg_temp.stock(:'v40') as t40, pg_temp.stock(:'v41') as t41;
select pg_temp.resumen(r), jsonb_path_query_array(r, '$.en_mano[*].codigo') as tiene
from (select registrar_cambio(json_build_object('id', 'e5000000-0000-0000-0000-000000000001', 'venta_id', 'a5000000-0000-0000-0000-000000000006',
  'motivo', 'Le quedó chico', 'vuelven', json_build_array(json_build_object('variante_id', :'v40', 'cantidad', 1)),
  'salen', json_build_array(json_build_object('variante_id', :'v41', 'cantidad', 1)))::jsonb) r) x;
select pg_temp.stock(:'v40') as t40, pg_temp.stock(:'v41') as t41;
\echo '--- devolver algo que no tiene (debe fallar)'
select registrar_cambio(json_build_object('id', 'e5000000-0000-0000-0000-000000000009', 'venta_id', 'a5000000-0000-0000-0000-000000000006',
  'motivo', 'Prueba', 'vuelven', json_build_array(json_build_object('variante_id', :'v40', 'cantidad', 1)))::jsonb);
\echo '--- devolución del 41: queda dinero para reintegrar'
select pg_temp.resumen(registrar_cambio(json_build_object('id', 'e5000000-0000-0000-0000-000000000002', 'venta_id', 'a5000000-0000-0000-0000-000000000006',
  'motivo', 'Fallado de fábrica', 'vuelven', json_build_array(json_build_object('variante_id', :'v41', 'cantidad', 1)))::jsonb));
select pg_temp.stock(:'v41') as t41;

\echo '=== 10. Cambio de algo vendido con descuento: lo nuevo del mismo modelo vale lo mismo'
select pg_temp.como(:'mama');
select pg_temp.resumen(crear_venta(json_build_object('id', 'a5000000-0000-0000-0000-000000000007', 'local_id', 1, 'entregar', true,
  'cliente_id', 'c1000000-0000-0000-0000-000000000002',
  'items', json_build_array(json_build_object('variante_id', :'v40', 'cantidad', 1, 'precio', 400000, 'motivo_precio', 'Cliente de siempre')),
  'pagos', json_build_array(json_build_object('monto', 400000, 'medio', 'transferencia')))::jsonb));
select pg_temp.como(:'vende');
select pg_temp.resumen(r), r#>>'{lineas,2,precio}' as precio_nuevo, r#>>'{lineas,2,motivo_precio}' as motivo
from (select registrar_cambio(json_build_object('id', 'e5000000-0000-0000-0000-000000000003', 'venta_id', 'a5000000-0000-0000-0000-000000000007',
  'motivo', 'Cambio de talle', 'vuelven', json_build_array(json_build_object('variante_id', :'v40', 'cantidad', 1)),
  'salen', json_build_array(json_build_object('variante_id', :'v41', 'cantidad', 1)))::jsonb) r) x;
\echo '--- la vendedora no puede cambiar ese precio (debe fallar)'
select registrar_cambio(json_build_object('id', 'e5000000-0000-0000-0000-000000000008', 'venta_id', 'a5000000-0000-0000-0000-000000000007',
  'motivo', 'Cambio de talle', 'vuelven', json_build_array(json_build_object('variante_id', :'v41', 'cantidad', 1)),
  'salen', json_build_array(json_build_object('variante_id', :'v40', 'cantidad', 1, 'precio', 450000)))::jsonb);

\echo '=== 11. Anular un cobro mal cargado y anular una venta entregada'
select pg_temp.como(:'mama');
select pg_temp.resumen(anular_pago('{"id":"b5000000-0000-0000-0000-000000000004","motivo":"Se cargó dos veces"}'));
select pg_temp.stock(:'vaso') as vaso_antes;
select pg_temp.resumen(cancelar_venta('{"id":"a5000000-0000-0000-0000-000000000002","motivo":"Se registró en el local equivocado"}'));
select pg_temp.stock(:'vaso') as vaso_vuelve;

\echo '=== 12. Caja del día, ficha del cliente e historial'
select pg_temp.como(:'vende');
select jsonb_path_query_array(c, '$.por_medio[*] ? (@.neto != 0)') as por_medio, c->>'cobrado' as cobrado, c->>'reintegrado' as reintegrado,
       c->>'ventas' as ventas, c->>'vendido' as vendido, c->>'ganancia' as ganancia_vendedora
from (select caja_dia('{"local_id":1}') c) x;
select pg_temp.como(:'mama');
select caja_dia('{"local_id":1}')->>'ganancia' as ganancia_mama;
select nombre, ventas, reservas, comprado, pagado, debe, a_reintegrar, atrasado from v_clientes order by nombre;
select tipo, d_fisico, d_reservado, venta_numero from v_movimientos where venta_id is not null and variante_id = :'rem' order by creado_en;
select tipo, referencia, responsable, motivo from v_anulaciones where tipo = 'venta' order by fecha;
reset role;
