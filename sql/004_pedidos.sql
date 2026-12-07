-- =====================================================================
-- FB STORE PY · Sistema de gestión · Script 004 · Pedidos entre locales
-- Un local le pide mercadería al otro (ej. Carapeguá le pide botines a
-- Paraguarí):
--   1. Se hace el pedido: los artículos quedan APARTADOS en el local que
--      los tiene, para que no se vendan ni se manden a otro lado.
--   2. Ese local lo manda con un toque (se crea el envío y sale del stock)
--      o avisa que no puede, con el motivo (se libera lo apartado).
--   3. Cuando llega, el local que pidió toca "Llegó", como cualquier envío.
--
-- Se ejecuta DESPUÉS del 001, 002 y 003. Se puede volver a ejecutar sin
-- perder datos (si alguna vez se vuelve a correr el 002, correr después
-- el 003 y este 004).
-- =====================================================================

-- Si ya se corrió el 005, este ya está aplicado: se avisa y no se cambia nada.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'v_movimientos' and column_name = 'venta_id') then
    raise exception 'El 004 ya está aplicado (y también el 005). No hace falta volver a correrlo: no se cambió nada.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Tablas
-- ---------------------------------------------------------------------
create table if not exists public.pedidos (
  id                 uuid primary key,              -- lo genera el equipo (evita duplicados al reintentar)
  numero             int not null unique,
  origen_id          smallint not null references public.locales,   -- el local que tiene la mercadería
  destino_id         smallint not null references public.locales,   -- el local que la pide
  nota               text,
  pedido_por         uuid not null references public.perfiles,
  pedido_en          timestamptz not null default now(),
  envio_id           uuid unique references public.envios,          -- el envío con el que se mandó
  cancelado_por      uuid references public.perfiles,
  cancelado_en       timestamptz,
  motivo_cancelacion text,
  constraint pedido_locales_distintos check (origen_id <> destino_id),
  constraint pedido_cancelacion_completa check (
    (cancelado_en is null and cancelado_por is null and motivo_cancelacion is null) or
    (cancelado_en is not null and cancelado_por is not null and length(trim(motivo_cancelacion)) > 0)),
  constraint pedido_enviado_o_cancelado check (envio_id is null or cancelado_en is null)
);
create table if not exists public.pedido_items (
  pedido_id   uuid not null references public.pedidos on delete cascade,
  variante_id uuid not null references public.variantes,
  cantidad    int not null check (cantidad > 0),
  primary key (pedido_id, variante_id)
);
create index if not exists pedidos_pendientes on public.pedidos (origen_id, pedido_en)
  where envio_id is null and cancelado_en is null;

-- Historial: lo que se aparta o se libera por un pedido queda con su número.
alter table public.movimientos add column if not exists pedido_id uuid references public.pedidos;

do $$
declare t text;
begin
  foreach t in array array['pedidos', 'pedido_items']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "personal lee" on public.%I', t);
    execute format('create policy "personal lee" on public.%I for select to authenticated using (public.es_personal())', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 2. Único camino para cambiar el stock: igual que antes, y además anota el pedido.
--    (Se reemplaza la versión del 002; los que la llaman no cambian.)
-- ---------------------------------------------------------------------
drop function if exists public.mover_stock(uuid, smallint, int, int, text, uuid, uuid, uuid, text);
-- Si ya se corrió el 005, su versión más nueva se deja como está.
do $do$
begin
  if not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace
                 and proname = 'mover_stock' and pronargs > 10) then
    execute $f$
create or replace function public.mover_stock(
  p_variante uuid, p_local smallint, p_d_fisico int, p_d_reservado int, p_tipo text, p_uid uuid,
  p_compra uuid default null, p_envio uuid default null, p_nota text default null, p_pedido uuid default null)
returns public.existencias
language plpgsql security definer set search_path = public, pg_temp as $$
declare e public.existencias; v public.variantes;
begin
  select * into v from public.variantes where id = p_variante for update;
  if not found then raise exception 'Un artículo no existe.'; end if;
  insert into public.existencias (variante_id, local_id) values (p_variante, p_local) on conflict do nothing;
  select * into e from public.existencias where variante_id = p_variante and local_id = p_local for update;
  if e.fisico + p_d_fisico < 0 or e.reservado + p_d_reservado < 0
     or e.fisico + p_d_fisico < e.reservado + p_d_reservado then
    raise exception 'No alcanza el stock de % en %: hay % disponibles.',
      v.codigo, (select nombre from public.locales where id = p_local), e.fisico - e.reservado;
  end if;
  update public.existencias set fisico = fisico + p_d_fisico, reservado = reservado + p_d_reservado
  where variante_id = p_variante and local_id = p_local returning * into e;
  update public.variantes set fisico = fisico + p_d_fisico, reservado = reservado + p_d_reservado
  where id = p_variante;
  insert into public.movimientos (variante_id, local_id, tipo, d_fisico, d_reservado, fisico_resultante,
                                  reservado_resultante, compra_id, envio_id, nota, creado_por, pedido_id)
  values (p_variante, p_local, p_tipo, p_d_fisico, p_d_reservado, e.fisico, e.reservado,
          p_compra, p_envio, p_nota, p_uid, p_pedido);
  return e;
end $$;
$f$;
    revoke all on function public.mover_stock(uuid, smallint, int, int, text, uuid, uuid, uuid, text, uuid) from public, anon, authenticated;
  end if;
end $do$;

-- ---------------------------------------------------------------------
-- 3. Vistas
-- ---------------------------------------------------------------------
create or replace view public.v_pedidos with (security_invoker = true) as
select pe.id, pe.numero, pe.origen_id, lo.nombre as origen, pe.destino_id, ld.nombre as destino, pe.nota,
       pe.pedido_por as pedido_por_id, pp.nombre as pedido_por, pe.pedido_en,
       pe.envio_id, en.numero as envio_numero, pen.nombre as enviado_por, en.enviado_en,
       pr.nombre as recibido_por, en.recibido_en,
       pc.nombre as cancelado_por, pe.cancelado_en, pe.motivo_cancelacion,
       case when pe.cancelado_en is not null then 'cancelado'
            when pe.envio_id is null then 'pendiente'
            when en.anulado_en is not null then 'envio_anulado'
            when en.recibido_en is not null then 'recibido'
            else 'en_camino' end as estado,
       coalesce(i.unidades, 0)::int as unidades, coalesce(i.items, 0)::int as items,
       coalesce(s.unidades, 0)::int as unidades_enviadas
from public.pedidos pe
join public.locales lo on lo.id = pe.origen_id
join public.locales ld on ld.id = pe.destino_id
join public.perfiles pp on pp.id = pe.pedido_por
left join public.envios en on en.id = pe.envio_id
left join public.perfiles pen on pen.id = en.enviado_por
left join public.perfiles pr on pr.id = en.recibido_por
left join public.perfiles pc on pc.id = pe.cancelado_por
left join lateral (select sum(cantidad) as unidades, count(*) as items
                   from public.pedido_items where pedido_id = pe.id) i on true
left join lateral (select sum(cantidad) as unidades
                   from public.envio_items where envio_id = pe.envio_id) s on true;

-- Los envíos que salieron de un pedido muestran su número (columnas al final).
create or replace view public.v_envios with (security_invoker = true) as
select en.id, en.numero, en.origen_id, lo.nombre as origen, en.destino_id, ld.nombre as destino, en.nota,
       pe.nombre as enviado_por, en.enviado_en, pr.nombre as recibido_por, en.recibido_en,
       pa.nombre as anulado_por, en.anulado_en, en.motivo_anulacion,
       case when en.anulado_en is not null then 'anulado'
            when en.recibido_en is not null then 'recibido' else 'en_camino' end as estado,
       coalesce(i.unidades, 0)::int as unidades, coalesce(i.items, 0)::int as items,
       pd.id as pedido_id, pd.numero as pedido_numero
from public.envios en
join public.locales lo on lo.id = en.origen_id
join public.locales ld on ld.id = en.destino_id
join public.perfiles pe on pe.id = en.enviado_por
left join public.perfiles pr on pr.id = en.recibido_por
left join public.perfiles pa on pa.id = en.anulado_por
left join public.pedidos pd on pd.envio_id = en.id
left join lateral (select sum(cantidad) as unidades, count(*) as items
                   from public.envio_items where envio_id = en.id) i on true;

create or replace view public.v_movimientos with (security_invoker = true) as
select mo.id, mo.variante_id, v.codigo, mo.tipo, mo.d_fisico, mo.d_reservado,
       mo.fisico_resultante, mo.reservado_resultante, mo.nota, mo.creado_en,
       pe.nombre as usuario, mo.compra_id, co.numero as compra_numero,
       mo.local_id, lo.nombre as local, mo.envio_id, en.numero as envio_numero,
       mo.pedido_id, pd.numero as pedido_numero
from public.movimientos mo
join public.variantes v on v.id = mo.variante_id
join public.perfiles pe on pe.id = mo.creado_por
left join public.compras co on co.id = mo.compra_id
left join public.locales lo on lo.id = mo.local_id
left join public.envios en on en.id = mo.envio_id
left join public.pedidos pd on pd.id = mo.pedido_id;

create or replace view public.v_anulaciones with (security_invoker = true) as
select 'entrada'::text as tipo, co.id,
       'Entrada E-' || lpad(co.numero::text, 4, '0') as referencia,
       co.anulada_en as fecha, pa.nombre as responsable, co.motivo_anulacion as motivo
from public.compras co
join public.perfiles pa on pa.id = co.anulada_por
where co.anulada_en is not null
union all
select 'envio'::text, en.id, 'Envío ENV-' || lpad(en.numero::text, 4, '0'),
       en.anulado_en, pa.nombre, en.motivo_anulacion
from public.envios en
join public.perfiles pa on pa.id = en.anulado_por
where en.anulado_en is not null
union all
select 'pedido'::text, pe.id, 'Pedido PED-' || lpad(pe.numero::text, 4, '0') || ' cancelado',
       pe.cancelado_en, pc.nombre, pe.motivo_cancelacion
from public.pedidos pe
join public.perfiles pc on pc.id = pe.cancelado_por
where pe.cancelado_en is not null;

do $$
declare v text;
begin
  foreach v in array array['v_pedidos', 'v_envios', 'v_movimientos', 'v_anulaciones']
  loop
    execute format('revoke all on public.%I from anon', v);
    execute format('grant select on public.%I to authenticated', v);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 4. Funciones de lectura
-- ---------------------------------------------------------------------
create or replace function public.detalle_pedido(p jsonb) returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  select to_jsonb(vp) || jsonb_build_object('items', coalesce((
    select jsonb_agg(jsonb_build_object(
      'variante_id', i.variante_id, 'cantidad', i.cantidad,
      'enviado', (select ei.cantidad from public.envio_items ei where ei.envio_id = vp.envio_id and ei.variante_id = i.variante_id),
      'codigo', iv.codigo, 'modelo', iv.modelo, 'modelo_id', iv.modelo_id, 'marca', iv.marca,
      'color', iv.color, 'color_id', iv.color_id, 'talle', iv.talle, 'unidad', iv.unidad, 'foto', iv.foto)
      order by iv.modelo, iv.color, iv.orden)
    from public.pedido_items i join public.v_inventario iv on iv.id = i.variante_id
    where i.pedido_id = vp.id), '[]'::jsonb))
  from public.v_pedidos vp where vp.id = (p->>'id')::uuid
$$;

-- Inicio: igual que en el 002, más los pedidos pendientes del local elegido (los que le hacen y los que hizo).
create or replace function public.resumen_inicio(p jsonb default '{}') returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  with hoy as (select (now() at time zone 'America/Asuncion')::date as d),
  sel as (select nullif(p->>'local_id', '')::smallint as l),
  stock as (
    select iv.unidad, iv.activo,
           case when sel.l is null then iv.fisico else coalesce(e.fisico, 0) end as fisico,
           case when sel.l is null then iv.reservado else coalesce(e.reservado, 0) end as reservado
    from public.v_inventario iv cross join sel
    left join public.existencias e on e.variante_id = iv.id and e.local_id = sel.l)
  select jsonb_build_object(
    'local_id',    (select l from sel),
    'pares',       (select coalesce(sum(fisico), 0) from stock where activo and unidad = 'par'),
    'unidades',    (select coalesce(sum(fisico), 0) from stock where activo and unidad = 'unidad'),
    'reservados',  (select coalesce(sum(reservado), 0) from stock where activo),
    'modelos',     (select count(*) from public.modelos where activo),
    'alertas_total', (select count(*) from public.v_inventario
                      where activo and stock_minimo > 0 and disponible < stock_minimo),
    'alertas', coalesce((select jsonb_agg(x) from (
        select id, codigo, modelo, marca, color, talle, unidad, foto, disponible, stock_minimo, estado, por_local
        from public.v_inventario
        where activo and stock_minimo > 0 and disponible < stock_minimo
        order by disponible - stock_minimo, modelo, orden limit 8) x), '[]'::jsonb),
    'entradas_hoy', (select count(*) from public.compras c, hoy, sel
                     where c.fecha = hoy.d and c.anulada_en is null and (sel.l is null or c.local_id = sel.l)),
    'unidades_hoy', (select coalesce(sum(i.cantidad), 0) from public.compras c
                     join public.compra_items i on i.compra_id = c.id, hoy, sel
                     where c.fecha = hoy.d and c.anulada_en is null and (sel.l is null or c.local_id = sel.l)),
    'ultimas_entradas', coalesce((select jsonb_agg(x) from (
        select vc.id, vc.numero, vc.fecha, vc.proveedor, vc.unidades, vc.registrado_por, vc.creado_en, vc.local
        from public.v_compras vc, sel
        where vc.anulada_en is null and (sel.l is null or vc.local_id = sel.l)
        order by vc.creado_en desc limit 5) x), '[]'::jsonb),
    'envios_en_camino', coalesce((select jsonb_agg(x) from (
        select ve.id, ve.numero, ve.origen_id, ve.origen, ve.destino_id, ve.destino, ve.unidades, ve.enviado_por, ve.enviado_en
        from public.v_envios ve, sel
        where ve.estado = 'en_camino' and (sel.l is null or sel.l in (ve.origen_id, ve.destino_id))
        order by ve.enviado_en) x), '[]'::jsonb),
    'pedidos_pendientes', coalesce((select jsonb_agg(x) from (
        select vp.id, vp.numero, vp.origen_id, vp.origen, vp.destino_id, vp.destino, vp.unidades, vp.items,
               vp.pedido_por, vp.pedido_en, vp.nota
        from public.v_pedidos vp, sel
        where vp.estado = 'pendiente' and (sel.l is null or sel.l in (vp.origen_id, vp.destino_id))
        order by vp.pedido_en) x), '[]'::jsonb),
    'anulaciones', coalesce((select jsonb_agg(x) from (
        select * from public.v_anulaciones order by fecha desc limit 5) x), '[]'::jsonb)
  )
$$;

-- ---------------------------------------------------------------------
-- 5. Funciones de escritura
-- ---------------------------------------------------------------------
-- Hacer un pedido: aparta los artículos en el local que los tiene.
-- Pueden pedir quienes cargan mercadería, registran compras o venden.
create or replace function public.crear_pedido(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid  uuid := auth.uid();
  v_id   uuid := nullif(p->>'id', '')::uuid;
  v_orig smallint := nullif(p->>'origen_id', '')::smallint;
  v_dest smallint := nullif(p->>'destino_id', '')::smallint;
  v_num  int;
  it record;
begin
  if v_uid is null or not public.es_personal() then
    raise exception using errcode = '42501', message = 'Tu sesión no es válida. Volvé a ingresar.';
  end if;
  if not (public.tiene_permiso('mercaderia') or public.tiene_permiso('compras') or public.tiene_permiso('ventas')) then
    raise exception using errcode = '42501', message = 'Tu usuario no tiene permiso para pedir mercadería a otro local.';
  end if;
  if v_id is null then raise exception 'Falta el identificador del pedido.'; end if;
  if exists (select 1 from public.pedidos where id = v_id) then          -- reintento
    return public.detalle_pedido(jsonb_build_object('id', v_id));
  end if;
  if v_orig is null or v_dest is null or v_orig = v_dest then
    raise exception 'Elegí a qué local le pedís y para qué local es.';
  end if;
  if not exists (select 1 from public.locales where id = v_orig and activo)
     or not exists (select 1 from public.locales where id = v_dest and activo) then
    raise exception 'El local elegido no existe.';
  end if;
  if jsonb_array_length(coalesce(p->'items', '[]')) = 0 then raise exception 'Agregá al menos un artículo.'; end if;

  perform pg_advisory_xact_lock(hashtext('fbstore.numero_pedido'));
  select coalesce(max(numero), 0) + 1 into v_num from public.pedidos;
  insert into public.pedidos (id, numero, origen_id, destino_id, nota, pedido_por)
  values (v_id, v_num, v_orig, v_dest, nullif(trim(p->>'nota'), ''), v_uid);

  for it in
    select (x->>'variante_id')::uuid as variante_id, sum((x->>'cantidad')::int)::int as cantidad
    from jsonb_array_elements(p->'items') x group by 1 order by 1
  loop
    if it.cantidad is null or it.cantidad <= 0 then raise exception 'Las cantidades deben ser mayores a cero.'; end if;
    insert into public.pedido_items (pedido_id, variante_id, cantidad) values (v_id, it.variante_id, it.cantidad);
    perform public.mover_stock(it.variante_id, v_orig, 0, it.cantidad, 'reserva', v_uid, null, null,
      'Apartado para ' || (select nombre from public.locales where id = v_dest), v_id);
  end loop;

  return public.detalle_pedido(jsonb_build_object('id', v_id));
end $$;

-- Mandar un pedido: crea el envío (sale del stock del local, queda en camino) y libera lo apartado.
-- Se puede mandar menos de lo pedido (p.items), nunca más. Lo que no se manda se libera.
create or replace function public.enviar_pedido(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid   uuid := auth.uid();
  v_id    uuid := nullif(p->>'id', '')::uuid;
  v_envio uuid := coalesce(nullif(p->>'envio_id', '')::uuid, gen_random_uuid());
  v_pe    public.pedidos;
  v_cant  int; v_total int := 0;
  it record;
begin
  if v_uid is null or not public.es_personal() then
    raise exception using errcode = '42501', message = 'Tu sesión no es válida. Volvé a ingresar.';
  end if;
  if not (public.tiene_permiso('mercaderia') or public.tiene_permiso('compras')) then
    raise exception using errcode = '42501', message = 'Tu usuario no tiene permiso para enviar mercadería.';
  end if;
  select * into v_pe from public.pedidos where id = v_id for update;
  if not found then raise exception 'El pedido no existe.'; end if;
  if v_pe.envio_id is not null then return public.detalle_pedido(jsonb_build_object('id', v_id)); end if;  -- reintento
  if v_pe.cancelado_en is not null then raise exception 'Este pedido fue cancelado: %.', v_pe.motivo_cancelacion; end if;

  perform pg_advisory_xact_lock(hashtext('fbstore.numero_envio'));
  insert into public.envios (id, numero, origen_id, destino_id, nota, enviado_por)
  values (v_envio, (select coalesce(max(numero), 0) + 1 from public.envios), v_pe.origen_id, v_pe.destino_id,
          coalesce(nullif(trim(p->>'nota'), ''), v_pe.nota), v_uid);

  for it in select i.*, v.codigo from public.pedido_items i join public.variantes v on v.id = i.variante_id
            where i.pedido_id = v_id order by i.variante_id loop
    v_cant := case when p ? 'items'
      then coalesce((select sum((x->>'cantidad')::int) from jsonb_array_elements(p->'items') x
                     where (x->>'variante_id')::uuid = it.variante_id), 0)::int
      else it.cantidad end;
    if v_cant < 0 then raise exception 'Las cantidades no pueden ser negativas.'; end if;
    if v_cant > it.cantidad then
      raise exception 'De % se pidieron %: no se puede mandar más. Para mandar más, hacé un envío aparte.', it.codigo, it.cantidad;
    end if;
    if v_cant > 0 then
      insert into public.envio_items (envio_id, variante_id, cantidad) values (v_envio, it.variante_id, v_cant);
      perform public.mover_stock(it.variante_id, v_pe.origen_id, -v_cant, -it.cantidad, 'envio', v_uid, null, v_envio, null, v_id);
    else
      perform public.mover_stock(it.variante_id, v_pe.origen_id, 0, -it.cantidad, 'liberacion', v_uid, null, null, 'No se mandó', v_id);
    end if;
    v_total := v_total + v_cant;
  end loop;
  if v_total = 0 then
    raise exception 'No hay nada para mandar. Si no se puede enviar, tocá "No se puede enviar" y escribí el motivo.';
  end if;

  update public.pedidos set envio_id = v_envio where id = v_id;
  return public.detalle_pedido(jsonb_build_object('id', v_id));
end $$;

-- Cancelar un pedido que todavía no se mandó (lo cancela quien pidió, o el local que no puede mandarlo).
-- Libera lo apartado y exige motivo.
create or replace function public.cancelar_pedido(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid    uuid := auth.uid();
  v_id     uuid := nullif(p->>'id', '')::uuid;
  v_motivo text := nullif(trim(p->>'motivo'), '');
  v_pe     public.pedidos;
  it record;
begin
  if v_uid is null or not public.es_personal() then
    raise exception using errcode = '42501', message = 'Tu sesión no es válida. Volvé a ingresar.';
  end if;
  select * into v_pe from public.pedidos where id = v_id for update;
  if not found then raise exception 'El pedido no existe.'; end if;
  if v_pe.cancelado_en is not null then return public.detalle_pedido(jsonb_build_object('id', v_id)); end if;
  if v_pe.envio_id is not null then
    raise exception 'Este pedido ya se mandó con el envío ENV-%. Si no salió, anulá ese envío.',
      (select lpad(numero::text, 4, '0') from public.envios where id = v_pe.envio_id);
  end if;
  if not (v_pe.pedido_por = v_uid or public.tiene_permiso('mercaderia') or public.tiene_permiso('compras')
          or public.tiene_permiso('anular')) then
    raise exception using errcode = '42501', message = 'Solo quien hizo el pedido o el encargado del local pueden cancelarlo.';
  end if;
  if v_motivo is null or length(v_motivo) < 4 then raise exception 'Escribí el motivo.'; end if;

  for it in select * from public.pedido_items where pedido_id = v_id order by variante_id loop
    perform public.mover_stock(it.variante_id, v_pe.origen_id, 0, -it.cantidad, 'liberacion', v_uid, null, null, v_motivo, v_id);
  end loop;
  update public.pedidos set cancelado_en = now(), cancelado_por = v_uid, motivo_cancelacion = v_motivo where id = v_id;
  return public.detalle_pedido(jsonb_build_object('id', v_id));
end $$;

-- Permisos de las funciones nuevas o cambiadas
do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc
           where pronamespace = 'public'::regnamespace
             and proname in ('detalle_pedido', 'resumen_inicio', 'crear_pedido', 'enviar_pedido', 'cancelar_pedido')
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- Listo. Comprobación: lo apartado en cada local coincide con los pedidos pendientes.
select case when exists (
  select 1 from public.existencias e
  where e.reservado < coalesce((select sum(i.cantidad) from public.pedido_items i join public.pedidos pe on pe.id = i.pedido_id
                                where pe.envio_id is null and pe.cancelado_en is null
                                  and pe.origen_id = e.local_id and i.variante_id = e.variante_id), 0))
  then 'Revisar: hay apartados que no coinciden' else 'Pedidos listos' end as resultado;
