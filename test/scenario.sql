\set ON_ERROR_STOP 0
\pset pager off
insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values
 ('11111111-1111-1111-1111-111111111111','lolo@fbstore.local',extensions.crypt('lolo123', extensions.gen_salt('bf')),'{"nombre":"Lolo"}'),
 ('22222222-2222-2222-2222-222222222222','tio@fbstore.local',extensions.crypt('tio123', extensions.gen_salt('bf')),'{"nombre":"Tío"}'),
 ('33333333-3333-3333-3333-333333333333','mama@fbstore.local',extensions.crypt('mama123', extensions.gen_salt('bf')),'{"nombre":"Mamá"}');
\echo '--- perfiles tras crear usuarios (Lolo primero = admin)'
select usuario, nombre, es_admin, perm_mercaderia, perm_compras, perm_cobros, perm_anular from perfiles order by creado_en, usuario;

create or replace function pg_temp.como(uid text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false) $$;

\echo '--- Lolo asigna permisos'
set role authenticated; select pg_temp.como('11111111-1111-1111-1111-111111111111');
select admin_guardar_perfil('{"id":"22222222-2222-2222-2222-222222222222","perm_mercaderia":true,"perm_compras":true,"perm_cobros":true,"perm_anular":true}')->>'usuario' as tio_ok;
select admin_guardar_perfil('{"id":"33333333-3333-3333-3333-333333333333","perm_compras":true,"perm_cobros":true,"perm_anular":true}')->>'usuario' as mama_ok;
\echo '--- Lolo no puede quitarse admin (debe fallar)'
select admin_guardar_perfil('{"id":"11111111-1111-1111-1111-111111111111","es_admin":false}');

\echo '--- Mamá intenta cargar un producto (debe fallar: sin permiso de mercadería)'
select pg_temp.como('33333333-3333-3333-3333-333333333333');
select guardar_modelo('{"id":"aaaaaaaa-0000-0000-0000-000000000001","categoria_id":1,"marca":"Nike","nombre":"X","precio":1,"colores":[{"id":"cccccccc-0000-0000-0000-000000000001","nombre":"Negro","variantes":[]}]}');

\echo '--- Tío carga Nike Phantom (2 colores) con escalas EUR/BR/UK/US'
select pg_temp.como('22222222-2222-2222-2222-222222222222');
\set modelo '{"id":"aaaaaaaa-0000-0000-0000-000000000001","categoria_id":1,"marca":"nike","nombre":"Phantom GX Academy","precio":450000,"colores":[{"id":"cccccccc-0000-0000-0000-000000000001","nombre":"Negro/Dorado","fotos":["modelos/a/1.webp"],"variantes":[{"id":"dddddddd-0000-0000-0000-000000000040","talle":"40","talle_eur":"40","talle_br":"38","talle_uk":"6","talle_us":"7","stock_minimo":1},{"id":"dddddddd-0000-0000-0000-000000000041","talle":"41","talle_eur":"41","talle_br":"39","talle_uk":"7","talle_us":"8","stock_minimo":2},{"id":"dddddddd-0000-0000-0000-000000000042","talle":"42,5","talle_eur":"42.5","stock_minimo":1}]},{"id":"cccccccc-0000-0000-0000-000000000002","nombre":"Blanco","variantes":[{"id":"dddddddd-0000-0000-0000-000000000141","talle":"41"}]}]}'
select jsonb_path_query_array(guardar_modelo(:'modelo'), '$.colores[*].variantes[*].codigo') as codigos;
\echo '--- reintento idéntico: no duplica'
select jsonb_path_query_array(guardar_modelo(:'modelo'), '$.colores[*].variantes[*].codigo') as codigos_reintento;
select count(*) as variantes_total, (select count(*) from marcas where lower(nombre)='nike') as marcas_nike from variantes;
\echo '--- talle repetido en el mismo color (debe fallar)'
select guardar_modelo(jsonb_set(:'modelo'::jsonb, '{colores,1,variantes}', '[{"id":"dddddddd-0000-0000-0000-000000000999","talle":"41"}]'));
\echo '--- remera: los talles EUR/BR se ignoran'
select jsonb_path_query_array(guardar_modelo('{"id":"aaaaaaaa-0000-0000-0000-000000000002","categoria_id":3,"marca":"Adidas","nombre":"Camiseta Paraguay","precio":250000,"colores":[{"id":"cccccccc-0000-0000-0000-000000000003","nombre":"Roja","variantes":[{"id":"dddddddd-0000-0000-0000-000000000201","talle":"M","talle_eur":"99"},{"id":"dddddddd-0000-0000-0000-000000000202","talle":"S"},{"id":"dddddddd-0000-0000-0000-000000000203","talle":"XL"}]}]}'), '$.colores[*].variantes[*] ? (@.talle_eur == null).codigo') as codigos_remera;

\echo '--- Mamá registra entrada con proveedor nuevo'
select pg_temp.como('33333333-3333-3333-3333-333333333333');
\set compra1 '{"id":"eeeeeeee-0000-0000-0000-000000000001","fecha":"2026-12-05","proveedor_nuevo":{"id":"ffffffff-0000-0000-0000-000000000001","nombre":"Distribuidora Asunción","telefono":"0981 123 456"},"items":[{"variante_id":"dddddddd-0000-0000-0000-000000000040","cantidad":2,"costo_unitario":300000},{"variante_id":"dddddddd-0000-0000-0000-000000000041","cantidad":3},{"variante_id":"dddddddd-0000-0000-0000-000000000201","cantidad":5}]}'
select (registrar_compra(:'compra1'))->>'numero' as entrada_numero;
\echo '--- reintento de la misma entrada: no vuelve a sumar'
select (registrar_compra(:'compra1'))->>'unidades' as unidades;
select codigo, fisico, reservado, disponible, estado from v_inventario order by modelo, color, orden;
\echo '--- segunda compra del mismo artículo con OTRO proveedor (existente por nombre, sin importar mayúsculas) y una sin proveedor'
select registrar_compra('{"id":"eeeeeeee-0000-0000-0000-000000000002","proveedor_nuevo":{"id":"ffffffff-0000-0000-0000-000000000002","nombre":"importadora sur"},"items":[{"variante_id":"dddddddd-0000-0000-0000-000000000041","cantidad":1}]}')->>'proveedor' as prov2;
select registrar_compra('{"id":"eeeeeeee-0000-0000-0000-000000000003","proveedor_nuevo":{"id":"ffffffff-0000-0000-0000-000000000009","nombre":"DISTRIBUIDORA ASUNCIÓN"},"items":[{"variante_id":"dddddddd-0000-0000-0000-000000000041","cantidad":1}]}')->>'proveedor' as prov3_mismo;
select registrar_compra('{"id":"eeeeeeee-0000-0000-0000-000000000004","items":[{"variante_id":"dddddddd-0000-0000-0000-000000000042","cantidad":1}]}')->>'proveedor' as prov4_sin;
select numero, fecha, proveedor, unidades, registrado_por from v_compras order by numero;
select nombre, compras from v_proveedores order by nombre;

\echo '--- anular sin motivo (debe fallar)'
select anular_compra('{"id":"eeeeeeee-0000-0000-0000-000000000001","motivo":""}');
\echo '--- anular con motivo'
select anular_compra('{"id":"eeeeeeee-0000-0000-0000-000000000001","motivo":"Se cargó dos veces por error"}')->>'anulada_por' as anulada_por;
select referencia, responsable, motivo, fecha is not null as con_fecha from v_anulaciones;
select codigo, fisico from v_inventario where codigo like 'BOT-0001-01-%' order by orden;
select codigo, tipo, d_fisico, fisico_resultante, usuario, compra_numero from v_movimientos where codigo = 'BOT-0001-01-41' order by creado_en;

\echo '--- escritura directa en tabla (debe fallar)'
update variantes set fisico = 999;
insert into marcas (nombre) values ('Hackeo');
\echo '--- anónimo no ve nada'
reset role; set role anon; select set_config('request.jwt.claims', '', false);
select count(*) as anon_ve_variantes from variantes;
\echo '--- usuario desactivado no ve nada'
reset role; set role authenticated; select pg_temp.como('11111111-1111-1111-1111-111111111111');
select admin_guardar_perfil('{"id":"33333333-3333-3333-3333-333333333333","activo":false}')->>'activo' as mama_activa;
select pg_temp.como('33333333-3333-3333-3333-333333333333');
select count(*) as mama_desactivada_ve from variantes;
select registrar_compra('{"id":"eeeeeeee-0000-0000-0000-000000000005","items":[{"variante_id":"dddddddd-0000-0000-0000-000000000040","cantidad":1}]}');
\echo '--- resumen de inicio (como tío)'
select pg_temp.como('22222222-2222-2222-2222-222222222222');
select jsonb_pretty(resumen_inicio('{}') - 'alertas' - 'ultimas_entradas') ;
select jsonb_array_length(resumen_inicio('{}')->'alertas') as alertas;

\echo '--- contraseñas: Tío cambia la suya (actual incorrecta falla, correcta funciona)'
select pg_temp.como('22222222-2222-2222-2222-222222222222');
select cambiar_mi_clave('{"actual":"mal","nueva":"nueva123"}');
select cambiar_mi_clave('{"actual":"tio123","nueva":"123"}');
select cambiar_mi_clave('{"actual":"tio123","nueva":"tioNuevo1"}') as tio_cambio;
\echo '--- Tío (sin admin) no puede blanquear la de otro (debe fallar); Lolo sí'
select pg_temp.como('22222222-2222-2222-2222-222222222222');
select admin_cambiar_clave('{"id":"22222222-2222-2222-2222-222222222222","clave":"hackeo1"}');
select pg_temp.como('11111111-1111-1111-1111-111111111111');
select admin_cambiar_clave('{"id":"33333333-3333-3333-3333-333333333333","clave":"mamaNueva1"}') as blanqueo;
reset role;
select email, encrypted_password = extensions.crypt(case email when 'tio@fbstore.local' then 'tioNuevo1' when 'mama@fbstore.local' then 'mamaNueva1' else 'lolo123' end, encrypted_password) as clave_ok,
       left(encrypted_password, 7) as formato
from auth.users order by email;
