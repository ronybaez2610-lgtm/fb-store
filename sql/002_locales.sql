-- =====================================================================
-- FB STORE PY · Sistema de gestión · Script 002 · Dos locales
-- Carapeguá (central) y Paraguarí: stock por local, entradas con el local
-- que recibe y envíos de mercadería entre locales (enviado → recibido).
--
-- Se ejecuta DESPUÉS del 001. Se puede volver a ejecutar sin perder datos
-- (si alguna vez se vuelve a correr el 001, correr después este 002).
-- Todo el stock cargado antes de este script queda en Carapeguá.
-- =====================================================================

-- Si ya se corrieron scripts más nuevos (004 o 005), este ya está aplicado:
-- se avisa y no se cambia nada (volver a correrlo achicaría las vistas nuevas).
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'v_movimientos' and column_name = 'pedido_id') then
    raise exception 'El 002 ya está aplicado (y también uno más nuevo). No hace falta volver a correrlo: no se cambió nada.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Locales
-- ---------------------------------------------------------------------
create table if not exists public.locales (
  id         smallint primary key,
  nombre     text not null unique,
  es_central boolean not null default false,
  activo     boolean not null default true,
  orden      smallint not null default 0
);
insert into public.locales (id, nombre, es_central, orden) values
  (1, 'Carapeguá', true, 1),
  (2, 'Paraguarí', false, 2)
on conflict (id) do nothing;

-- Local habitual de cada persona (la app arranca mostrando ese local)
alter table public.perfiles add column if not exists local_id smallint references public.locales;

-- Cada entrada de mercadería entra a un local (las anteriores, a Carapeguá)
alter table public.compras add column if not exists local_id smallint references public.locales;
update public.compras set local_id = 1 where local_id is null;
alter table public.compras alter column local_id set default 1;
alter table public.compras alter column local_id set not null;

-- ---------------------------------------------------------------------
-- 2. Stock por local. variantes.fisico / variantes.reservado quedan como el total de los locales.
-- ---------------------------------------------------------------------
create table if not exists public.existencias (
  variante_id uuid not null references public.variantes,
  local_id    smallint not null references public.locales,
  fisico      int not null default 0 check (fisico >= 0),
  reservado   int not null default 0 check (reservado >= 0),
  constraint existencia_reservado_no_supera check (reservado <= fisico),
  primary key (variante_id, local_id)
);
create index if not exists existencias_local on public.existencias (local_id);

-- Migración: el stock que había (un solo local) pasa a Carapeguá. Solo para variantes sin filas todavía.
insert into public.existencias (variante_id, local_id, fisico, reservado)
select v.id, 1, v.fisico, v.reservado
from public.variantes v
where (v.fisico > 0 or v.reservado > 0)
  and not exists (select 1 from public.existencias e where e.variante_id = v.id);

-- ---------------------------------------------------------------------
-- 3. Envíos entre locales: se descuenta del origen al enviar y se suma al destino al confirmar la llegada.
-- ---------------------------------------------------------------------
create sequence if not exists public.envio_numero_seq;
create table if not exists public.envios (
  id               uuid primary key,                -- lo genera el equipo (evita duplicados al reintentar)
  numero           int not null unique default nextval('public.envio_numero_seq'),
  origen_id        smallint not null references public.locales,
  destino_id       smallint not null references public.locales,
  nota             text,
  enviado_por      uuid not null references public.perfiles,
  enviado_en       timestamptz not null default now(),
  recibido_por     uuid references public.perfiles,
  recibido_en      timestamptz,
  anulado_por      uuid references public.perfiles,
  anulado_en       timestamptz,
  motivo_anulacion text,
  constraint envio_locales_distintos check (origen_id <> destino_id),
  constraint envio_recepcion_completa check ((recibido_en is null) = (recibido_por is null)),
  constraint envio_anulacion_completa check (
    (anulado_en is null and anulado_por is null and motivo_anulacion is null) or
    (anulado_en is not null and anulado_por is not null and length(trim(motivo_anulacion)) > 0)),
  constraint envio_recibido_o_anulado check (recibido_en is null or anulado_en is null)
);
create table if not exists public.envio_items (
  envio_id    uuid not null references public.envios on delete cascade,
  variante_id uuid not null references public.variantes,
  cantidad    int not null check (cantidad > 0),
  primary key (envio_id, variante_id)
);

-- Historial: cada movimiento indica el local; los resultados pasan a ser los de ese local.
alter table public.movimientos add column if not exists local_id smallint references public.locales;
alter table public.movimientos add column if not exists envio_id uuid references public.envios;
update public.movimientos set local_id = 1 where local_id is null;
alter table public.movimientos drop constraint if exists movimientos_tipo_check;
-- (incluye los tipos de las etapas siguientes, para poder volver a correr este script después de ellas)
alter table public.movimientos add constraint movimientos_tipo_check check (tipo in (
  'entrada', 'anulacion_entrada', 'ajuste', 'reserva', 'liberacion', 'entrega', 'venta_mostrador',
  'anulacion_venta', 'envio', 'recepcion', 'anulacion_envio', 'devolucion', 'cambio'));
create index if not exists movimientos_local on public.movimientos (local_id, creado_en desc);

-- Seguridad: igual que el resto (el personal lee; nadie escribe directo)
do $$
declare t text;
begin
  foreach t in array array['locales', 'existencias', 'envios', 'envio_items']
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
-- 4. Único camino para cambiar el stock: bloquea el artículo, revisa que alcance en ese local,
--    actualiza el local y el total, y deja el movimiento. No se puede llamar desde la app.
-- ---------------------------------------------------------------------
-- Si ya se corrieron los scripts siguientes (004 o 005), su versión más nueva se deja como está.
do $do$
begin
  if not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace
                 and proname = 'mover_stock' and pronargs > 9) then
    execute $f$
create or replace function public.mover_stock(
  p_variante uuid, p_local smallint, p_d_fisico int, p_d_reservado int, p_tipo text, p_uid uuid,
  p_compra uuid default null, p_envio uuid default null, p_nota text default null)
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
                                  reservado_resultante, compra_id, envio_id, nota, creado_por)
  values (p_variante, p_local, p_tipo, p_d_fisico, p_d_reservado, e.fisico, e.reservado,
          p_compra, p_envio, p_nota, p_uid);
  return e;
end $$;
$f$;
    revoke all on function public.mover_stock(uuid, smallint, int, int, text, uuid, uuid, uuid, text) from public, anon, authenticated;
  end if;
end $do$;

-- Local con el que trabaja quien llama (el suyo, o el central)
create or replace function public.local_de_trabajo(p jsonb) returns smallint
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v smallint := coalesce(nullif(p->>'local_id', '')::smallint,
                               (select local_id from public.perfiles where id = auth.uid()),
                               (select id from public.locales where es_central order by orden limit 1));
begin
  if not exists (select 1 from public.locales where id = v and activo) then
    raise exception 'El local elegido no existe.';
  end if;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 5. Vistas (se agregan columnas al final: la app anterior sigue funcionando)
-- ---------------------------------------------------------------------
create or replace view public.v_inventario with (security_invoker = true) as
select v.id, v.codigo, v.talle, v.talle_eur, v.talle_br, v.talle_uk, v.talle_us,
       v.fisico, v.reservado, v.fisico - v.reservado as disponible, v.stock_minimo,
       case when v.fisico - v.reservado <= 0 then 'sin_stock'
            when v.fisico - v.reservado < v.stock_minimo then 'bajo'
            else 'ok' end as estado,
       coalesce(v.precio, m.precio) as precio,
       (v.activo and c.activo and m.activo) as activo,
       m.id as modelo_id, m.numero as modelo_numero, m.nombre as modelo, ma.nombre as marca,
       cat.id as categoria_id, cat.nombre as categoria, cat.unidad,
       c.id as color_id, c.nombre as color, c.fotos[1] as foto,
       public.orden_talle(v.talle) as orden,
       coalesce((select jsonb_agg(jsonb_build_object(
                   'local_id', l.id, 'fisico', coalesce(e.fisico, 0), 'reservado', coalesce(e.reservado, 0),
                   'disponible', coalesce(e.fisico - e.reservado, 0)) order by l.orden)
                 from public.locales l
                 left join public.existencias e on e.local_id = l.id and e.variante_id = v.id
                 where l.activo), '[]'::jsonb) as por_local,
       coalesce((select sum(ei.cantidad) from public.envio_items ei
                 join public.envios en on en.id = ei.envio_id
                 where ei.variante_id = v.id and en.recibido_en is null and en.anulado_en is null), 0)::int as en_camino
from public.variantes v
join public.colores c on c.id = v.color_id
join public.modelos m on m.id = v.modelo_id
join public.categorias cat on cat.id = m.categoria_id
left join public.marcas ma on ma.id = m.marca_id;

create or replace view public.v_catalogo with (security_invoker = true) as
select c.id as color_id, m.id as modelo_id, m.numero, m.nombre, ma.nombre as marca,
       cat.id as categoria_id, cat.nombre as categoria, cat.unidad,
       c.nombre as color, c.fotos, c.fotos[1] as foto, m.precio,
       coalesce(sum(v.fisico) filter (where v.activo), 0)::int as fisico,
       coalesce(sum(v.fisico - v.reservado) filter (where v.activo), 0)::int as disponible,
       count(v.id) filter (where v.activo)::int as variantes,
       coalesce(array_agg(v.talle order by public.orden_talle(v.talle))
                filter (where v.activo and v.fisico - v.reservado > 0), '{}') as talles_disponibles,
       (m.activo and c.activo) as activo, m.creado_en,
       -- por local: {"1": {"disponible": 6, "talles": ["39","40"]}, "2": {...}}
       coalesce((select jsonb_object_agg(l.id::text, jsonb_build_object(
                   'disponible', coalesce(x.disponible, 0), 'talles', coalesce(x.talles, '[]'::jsonb)))
                 from public.locales l
                 left join (select e.local_id, sum(e.fisico - e.reservado)::int as disponible,
                                   jsonb_agg(vv.talle order by public.orden_talle(vv.talle))
                                     filter (where e.fisico - e.reservado > 0) as talles
                            from public.existencias e join public.variantes vv on vv.id = e.variante_id
                            where vv.color_id = c.id and vv.activo group by e.local_id) x on x.local_id = l.id
                 where l.activo), '{}'::jsonb) as por_local
from public.colores c
join public.modelos m on m.id = c.modelo_id
join public.categorias cat on cat.id = m.categoria_id
left join public.marcas ma on ma.id = m.marca_id
left join public.variantes v on v.color_id = c.id
group by c.id, m.id, ma.nombre, cat.id;

create or replace view public.v_compras with (security_invoker = true) as
select co.id, co.numero, co.fecha, co.proveedor_id, pr.nombre as proveedor, co.nota, co.creado_en,
       pe.nombre as registrado_por, co.anulada_en, pa.nombre as anulada_por, co.motivo_anulacion,
       coalesce(i.unidades, 0)::int as unidades, coalesce(i.items, 0)::int as items, i.costo_total,
       co.local_id, lo.nombre as local
from public.compras co
left join public.proveedores pr on pr.id = co.proveedor_id
join public.perfiles pe on pe.id = co.creado_por
left join public.perfiles pa on pa.id = co.anulada_por
join public.locales lo on lo.id = co.local_id
left join lateral (select sum(cantidad) as unidades, count(*) as items,
                          sum(cantidad * costo_unitario) as costo_total
                   from public.compra_items where compra_id = co.id) i on true;

create or replace view public.v_movimientos with (security_invoker = true) as
select mo.id, mo.variante_id, v.codigo, mo.tipo, mo.d_fisico, mo.d_reservado,
       mo.fisico_resultante, mo.reservado_resultante, mo.nota, mo.creado_en,
       pe.nombre as usuario, mo.compra_id, co.numero as compra_numero,
       mo.local_id, lo.nombre as local, mo.envio_id, en.numero as envio_numero
from public.movimientos mo
join public.variantes v on v.id = mo.variante_id
join public.perfiles pe on pe.id = mo.creado_por
left join public.compras co on co.id = mo.compra_id
left join public.locales lo on lo.id = mo.local_id
left join public.envios en on en.id = mo.envio_id;

drop view if exists public.v_envios;
create view public.v_envios with (security_invoker = true) as
select en.id, en.numero, en.origen_id, lo.nombre as origen, en.destino_id, ld.nombre as destino, en.nota,
       pe.nombre as enviado_por, en.enviado_en, pr.nombre as recibido_por, en.recibido_en,
       pa.nombre as anulado_por, en.anulado_en, en.motivo_anulacion,
       case when en.anulado_en is not null then 'anulado'
            when en.recibido_en is not null then 'recibido' else 'en_camino' end as estado,
       coalesce(i.unidades, 0)::int as unidades, coalesce(i.items, 0)::int as items
from public.envios en
join public.locales lo on lo.id = en.origen_id
join public.locales ld on ld.id = en.destino_id
join public.perfiles pe on pe.id = en.enviado_por
left join public.perfiles pr on pr.id = en.recibido_por
left join public.perfiles pa on pa.id = en.anulado_por
left join lateral (select sum(cantidad) as unidades, count(*) as items
                   from public.envio_items where envio_id = en.id) i on true;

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
where en.anulado_en is not null;

do $$
declare v text;
begin
  foreach v in array array['v_inventario', 'v_catalogo', 'v_compras', 'v_movimientos', 'v_envios', 'v_anulaciones']
  loop
    execute format('revoke all on public.%I from anon', v);
    execute format('grant select on public.%I to authenticated', v);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 6. Funciones de lectura
-- ---------------------------------------------------------------------
create or replace function public.detalle_modelo(p jsonb) returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', m.id, 'numero', m.numero, 'categoria_id', m.categoria_id, 'categoria', cat.nombre,
    'unidad', cat.unidad, 'usa_escalas', cat.usa_escalas, 'prefijo', cat.prefijo,
    'marca', ma.nombre, 'nombre', m.nombre, 'descripcion', m.descripcion, 'precio', m.precio,
    'activo', m.activo, 'creado_en', m.creado_en, 'creado_por', pe.nombre,
    'colores', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'numero', c.numero, 'nombre', c.nombre, 'fotos', to_jsonb(c.fotos), 'activo', c.activo,
        'variantes', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', v.id, 'codigo', v.codigo, 'talle', v.talle, 'talle_eur', v.talle_eur,
            'talle_br', v.talle_br, 'talle_uk', v.talle_uk, 'talle_us', v.talle_us,
            'precio', v.precio, 'precio_final', coalesce(v.precio, m.precio),
            'stock_minimo', v.stock_minimo, 'fisico', v.fisico, 'reservado', v.reservado,
            'disponible', v.fisico - v.reservado, 'activo', v.activo,
            'estado', case when v.fisico - v.reservado <= 0 then 'sin_stock'
                           when v.fisico - v.reservado < v.stock_minimo then 'bajo' else 'ok' end,
            'con_historial', exists (select 1 from public.movimientos mo where mo.variante_id = v.id),
            'por_local', iv.por_local, 'en_camino', iv.en_camino)
            order by public.orden_talle(v.talle), v.talle)
          from public.variantes v join public.v_inventario iv on iv.id = v.id
          where v.color_id = c.id), '[]'::jsonb))
        order by c.numero)
      from public.colores c where c.modelo_id = m.id), '[]'::jsonb))
  from public.modelos m
  join public.categorias cat on cat.id = m.categoria_id
  left join public.marcas ma on ma.id = m.marca_id
  join public.perfiles pe on pe.id = m.creado_por
  where m.id = (p->>'id')::uuid
$$;

create or replace function public.detalle_envio(p jsonb) returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  select to_jsonb(ve) || jsonb_build_object('items', coalesce((
    select jsonb_agg(jsonb_build_object(
      'variante_id', i.variante_id, 'cantidad', i.cantidad,
      'codigo', iv.codigo, 'modelo', iv.modelo, 'marca', iv.marca, 'color', iv.color,
      'talle', iv.talle, 'unidad', iv.unidad, 'foto', iv.foto)
      order by iv.modelo, iv.color, iv.orden)
    from public.envio_items i join public.v_inventario iv on iv.id = i.variante_id
    where i.envio_id = ve.id), '[]'::jsonb))
  from public.v_envios ve where ve.id = (p->>'id')::uuid
$$;

-- Inicio: con local_id muestra ese local; sin local_id, todos. Las alertas de reposición miran el total.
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
    'anulaciones', coalesce((select jsonb_agg(x) from (
        select * from public.v_anulaciones order by fecha desc limit 5) x), '[]'::jsonb)
  )
$$;

-- ---------------------------------------------------------------------
-- 7. Funciones de escritura
-- ---------------------------------------------------------------------

-- Entrada de mercadería: igual que antes, más el local que la recibe (si no se indica, el de la persona o el central).
create or replace function public.registrar_compra(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid   uuid := public.exigir('compras');
  v_id    uuid := nullif(p->>'id', '')::uuid;
  v_prov  uuid := nullif(p->>'proveedor_id', '')::uuid;
  v_fecha date := coalesce(nullif(p->>'fecha', '')::date, (now() at time zone 'America/Asuncion')::date);
  v_local smallint := public.local_de_trabajo(p);
  it record;
begin
  if v_id is null then raise exception 'Falta el identificador de la entrada.'; end if;
  -- reintento de la misma entrada: devolverla sin volver a sumar stock
  if exists (select 1 from public.compras where id = v_id) then
    return public.detalle_compra(jsonb_build_object('id', v_id));
  end if;
  if jsonb_array_length(coalesce(p->'items', '[]')) = 0 then raise exception 'Agregá al menos un artículo.'; end if;
  if v_fecha > (now() at time zone 'America/Asuncion')::date + 1 then raise exception 'La fecha no puede ser futura.'; end if;

  if v_prov is null and nullif(trim(p->'proveedor_nuevo'->>'nombre'), '') is not null then
    v_prov := (public.guardar_proveedor(p->'proveedor_nuevo')->>'id')::uuid;
  elsif v_prov is not null and not exists (select 1 from public.proveedores where id = v_prov) then
    raise exception 'El proveedor elegido no existe.';
  end if;

  -- número correlativo sin saltos (aunque un intento falle): se toma dentro de la misma transacción
  perform pg_advisory_xact_lock(hashtext('fbstore.numero_compra'));
  insert into public.compras (id, numero, fecha, proveedor_id, nota, creado_por, local_id)
  values (v_id, (select coalesce(max(numero), 0) + 1 from public.compras), v_fecha, v_prov,
          nullif(trim(p->>'nota'), ''), v_uid, v_local);

  for it in
    select (x->>'variante_id')::uuid as variante_id, sum((x->>'cantidad')::int)::int as cantidad,
           max(nullif(x->>'costo_unitario', '')::bigint) as costo
    from jsonb_array_elements(p->'items') x group by 1 order by 1
  loop
    if it.cantidad is null or it.cantidad <= 0 then raise exception 'Las cantidades deben ser mayores a cero.'; end if;
    if not exists (select 1 from public.variantes where id = it.variante_id) then
      raise exception 'Un artículo de la entrada no existe.';
    end if;
    insert into public.compra_items (compra_id, variante_id, cantidad, costo_unitario)
    values (v_id, it.variante_id, it.cantidad, it.costo);
    perform public.mover_stock(it.variante_id, v_local, it.cantidad, 0, 'entrada', v_uid, v_id);
  end loop;

  return public.detalle_compra(jsonb_build_object('id', v_id));
end $$;

-- Anular una entrada: descuenta del local que la recibió. No se puede si esas unidades ya no están ahí.
create or replace function public.anular_compra(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.exigir('anular');
  v_id  uuid := nullif(p->>'id', '')::uuid;
  v_motivo text := nullif(trim(p->>'motivo'), '');
  v_co public.compras; it record; v_disp int; v_cod text;
begin
  select * into v_co from public.compras where id = v_id for update;
  if not found then raise exception 'La entrada no existe.'; end if;
  if v_co.anulada_en is not null then
    return public.detalle_compra(jsonb_build_object('id', v_id));   -- ya estaba anulada (reintento)
  end if;
  if v_motivo is null or length(v_motivo) < 4 then raise exception 'Escribí el motivo de la anulación.'; end if;

  for it in select * from public.compra_items where compra_id = v_id order by variante_id loop
    select codigo into v_cod from public.variantes where id = it.variante_id for update;
    select coalesce(fisico - reservado, 0) into v_disp from public.existencias
    where variante_id = it.variante_id and local_id = v_co.local_id;
    if coalesce(v_disp, 0) < it.cantidad then
      raise exception 'No se puede anular: de % solo quedan % disponibles en % y la entrada sumó %.',
        v_cod, coalesce(v_disp, 0), (select nombre from public.locales where id = v_co.local_id), it.cantidad;
    end if;
    perform public.mover_stock(it.variante_id, v_co.local_id, -it.cantidad, 0, 'anulacion_entrada', v_uid, v_id, null, v_motivo);
  end loop;

  update public.compras set anulada_en = now(), anulada_por = v_uid, motivo_anulacion = v_motivo where id = v_id;
  return public.detalle_compra(jsonb_build_object('id', v_id));
end $$;

-- Envío de un local a otro: sale del origen ahora y queda "en camino" hasta que alguien confirme la llegada.
create or replace function public.registrar_envio(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid  uuid := auth.uid();
  v_id   uuid := nullif(p->>'id', '')::uuid;
  v_orig smallint := nullif(p->>'origen_id', '')::smallint;
  v_dest smallint := nullif(p->>'destino_id', '')::smallint;
  it record;
begin
  if v_uid is null or not public.es_personal() then
    raise exception using errcode = '42501', message = 'Tu sesión no es válida. Volvé a ingresar.';
  end if;
  if not (public.tiene_permiso('mercaderia') or public.tiene_permiso('compras')) then
    raise exception using errcode = '42501', message = 'Tu usuario no tiene permiso para enviar mercadería.';
  end if;
  if v_id is null then raise exception 'Falta el identificador del envío.'; end if;
  if exists (select 1 from public.envios where id = v_id) then        -- reintento
    return public.detalle_envio(jsonb_build_object('id', v_id));
  end if;
  if v_orig is null or v_dest is null or v_orig = v_dest then raise exception 'Elegí un local de origen y otro de destino.'; end if;
  if not exists (select 1 from public.locales where id = v_orig and activo)
     or not exists (select 1 from public.locales where id = v_dest and activo) then
    raise exception 'El local elegido no existe.';
  end if;
  if jsonb_array_length(coalesce(p->'items', '[]')) = 0 then raise exception 'Agregá al menos un artículo.'; end if;

  perform pg_advisory_xact_lock(hashtext('fbstore.numero_envio'));
  insert into public.envios (id, numero, origen_id, destino_id, nota, enviado_por)
  values (v_id, (select coalesce(max(numero), 0) + 1 from public.envios), v_orig, v_dest,
          nullif(trim(p->>'nota'), ''), v_uid);

  for it in
    select (x->>'variante_id')::uuid as variante_id, sum((x->>'cantidad')::int)::int as cantidad
    from jsonb_array_elements(p->'items') x group by 1 order by 1
  loop
    if it.cantidad is null or it.cantidad <= 0 then raise exception 'Las cantidades deben ser mayores a cero.'; end if;
    insert into public.envio_items (envio_id, variante_id, cantidad) values (v_id, it.variante_id, it.cantidad);
    perform public.mover_stock(it.variante_id, v_orig, -it.cantidad, 0, 'envio', v_uid, null, v_id);
  end loop;

  return public.detalle_envio(jsonb_build_object('id', v_id));
end $$;

-- Confirmar la llegada: suma al local de destino. Lo puede hacer cualquier persona del personal.
create or replace function public.recibir_envio(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid := nullif(p->>'id', '')::uuid;
  v_en public.envios; it record;
begin
  if v_uid is null or not public.es_personal() then
    raise exception using errcode = '42501', message = 'Tu sesión no es válida. Volvé a ingresar.';
  end if;
  select * into v_en from public.envios where id = v_id for update;
  if not found then raise exception 'El envío no existe.'; end if;
  if v_en.recibido_en is not null then return public.detalle_envio(jsonb_build_object('id', v_id)); end if;
  if v_en.anulado_en is not null then raise exception 'Este envío fue anulado: la mercadería volvió a %.',
    (select nombre from public.locales where id = v_en.origen_id); end if;

  for it in select * from public.envio_items where envio_id = v_id order by variante_id loop
    perform public.mover_stock(it.variante_id, v_en.destino_id, it.cantidad, 0, 'recepcion', v_uid, null, v_id);
  end loop;
  update public.envios set recibido_en = now(), recibido_por = v_uid where id = v_id;
  return public.detalle_envio(jsonb_build_object('id', v_id));
end $$;

-- Anular un envío que todavía no llegó: la mercadería vuelve al origen. Exige motivo.
create or replace function public.anular_envio(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.exigir('anular');
  v_id  uuid := nullif(p->>'id', '')::uuid;
  v_motivo text := nullif(trim(p->>'motivo'), '');
  v_en public.envios; it record;
begin
  select * into v_en from public.envios where id = v_id for update;
  if not found then raise exception 'El envío no existe.'; end if;
  if v_en.anulado_en is not null then return public.detalle_envio(jsonb_build_object('id', v_id)); end if;
  if v_en.recibido_en is not null then
    raise exception 'Este envío ya llegó a %. Para devolver la mercadería, hacé un envío de vuelta.',
      (select nombre from public.locales where id = v_en.destino_id);
  end if;
  if v_motivo is null or length(v_motivo) < 4 then raise exception 'Escribí el motivo de la anulación.'; end if;

  for it in select * from public.envio_items where envio_id = v_id order by variante_id loop
    perform public.mover_stock(it.variante_id, v_en.origen_id, it.cantidad, 0, 'anulacion_envio', v_uid, null, v_id, v_motivo);
  end loop;
  update public.envios set anulado_en = now(), anulado_por = v_uid, motivo_anulacion = v_motivo where id = v_id;
  return public.detalle_envio(jsonb_build_object('id', v_id));
end $$;

-- Usuarios: se suma el local habitual de cada persona.
create or replace function public.admin_guardar_perfil(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.exigir('admin');
  v_id  uuid := nullif(p->>'id', '')::uuid;
  v_local smallint := nullif(p->>'local_id', '')::smallint;
begin
  if not exists (select 1 from public.perfiles where id = v_id) then raise exception 'El usuario no existe.'; end if;
  if v_id = v_uid and (coalesce((p->>'es_admin')::boolean, true) = false or coalesce((p->>'activo')::boolean, true) = false) then
    raise exception 'No podés quitarte el acceso de administrador a vos mismo.';
  end if;
  if v_local is not null and not exists (select 1 from public.locales where id = v_local) then
    raise exception 'El local elegido no existe.';
  end if;
  update public.perfiles set
    nombre          = coalesce(nullif(trim(p->>'nombre'), ''), nombre),
    es_admin        = coalesce((p->>'es_admin')::boolean, es_admin),
    perm_mercaderia = coalesce((p->>'perm_mercaderia')::boolean, perm_mercaderia),
    perm_compras    = coalesce((p->>'perm_compras')::boolean, perm_compras),
    perm_ventas     = coalesce((p->>'perm_ventas')::boolean, perm_ventas),
    perm_cobros     = coalesce((p->>'perm_cobros')::boolean, perm_cobros),
    perm_anular     = coalesce((p->>'perm_anular')::boolean, perm_anular),
    activo          = coalesce((p->>'activo')::boolean, activo),
    local_id        = case when p ? 'local_id' then v_local else local_id end
  where id = v_id;
  return (select to_jsonb(x) from public.perfiles x where x.id = v_id);
end $$;

-- Permisos de las funciones nuevas o cambiadas
do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc
           where pronamespace = 'public'::regnamespace
             and proname in ('local_de_trabajo', 'detalle_modelo', 'detalle_envio', 'resumen_inicio',
                             'registrar_compra', 'anular_compra', 'registrar_envio', 'recibir_envio',
                             'anular_envio', 'admin_guardar_perfil')
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- Listo. Comprobación rápida: el total de cada artículo es la suma de sus locales.
select case when exists (
  select 1 from public.variantes v
  where v.fisico <> coalesce((select sum(fisico) from public.existencias e where e.variante_id = v.id), 0))
  then 'Revisar: hay totales que no coinciden' else 'Locales listos' end as resultado;
