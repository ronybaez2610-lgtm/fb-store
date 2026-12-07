-- =====================================================================
-- FB STORE PY · Sistema de gestión · Script 005 · Ventas
-- · Clientes con su ficha: lo que compró, lo que pagó y lo que debe.
-- · Ventas de mostrador (se entregan en el acto) y reservas (quedan
--   apartadas hasta que el cliente las retira o se le llevan).
-- · Cobros (seña y cuotas) con fecha, monto, medio y quién cobró.
-- · Se puede entregar debiendo, con plan de pago semanal, quincenal o
--   mensual. Las cuotas atrasadas aparecen en Inicio.
-- · Aviso de reservas con 30 días sin seña.
-- · Cancelar una reserva (o anular una venta) devuelve la mercadería al
--   stock; lo cobrado queda para reintegrar hasta que se devuelve el dinero.
-- · Cambios de talle y devoluciones de ventas entregadas.
-- · Precio distinto al de lista y ganancia: solo con el permiso nuevo
--   "Precios y ganancias".
-- · Caja del día por local y medio de pago.
--
-- Se ejecuta DESPUÉS del 001, 002, 003 y 004. Se puede volver a ejecutar
-- sin perder datos (si alguna vez se vuelve a correr uno anterior, correr
-- después todos los que le siguen).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Permiso nuevo: Precios y ganancias
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'perfiles' and column_name = 'perm_precios') then
    alter table public.perfiles add column perm_precios boolean not null default false;
    -- Arrancan con este permiso quienes ya podían anular (la mamá y el tío). Se cambia en Usuarios.
    update public.perfiles set perm_precios = true where perm_anular;
  end if;
end $$;

create or replace function public.tiene_permiso(p text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select activo and (es_admin or case p
      when 'mercaderia' then perm_mercaderia
      when 'compras'    then perm_compras
      when 'ventas'     then perm_ventas
      when 'cobros'     then perm_cobros
      when 'anular'     then perm_anular
      when 'precios'    then perm_precios
      else false end)
    from public.perfiles where id = auth.uid()), false)
$$;

create or replace function public.exigir(p text) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_nombres constant jsonb := '{"mercaderia":"cargar mercadería","compras":"registrar compras",
    "ventas":"registrar ventas","cobros":"registrar cobros","anular":"anular operaciones",
    "precios":"cambiar precios al vender","admin":"administrar usuarios"}';
begin
  if auth.uid() is null or not public.es_personal() then
    raise exception using errcode = '42501', message = 'Tu sesión no es válida. Volvé a ingresar.';
  end if;
  if (p = 'admin' and not exists (select 1 from public.perfiles where id = auth.uid() and es_admin))
     or (p <> 'admin' and not public.tiene_permiso(p)) then
    raise exception using errcode = '42501',
      message = 'Tu usuario no tiene permiso para ' || coalesce(v_nombres->>p, p) || '.';
  end if;
  return auth.uid();
end $$;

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
    perm_precios    = coalesce((p->>'perm_precios')::boolean, perm_precios),
    activo          = coalesce((p->>'activo')::boolean, activo),
    local_id        = case when p ? 'local_id' then v_local else local_id end
  where id = v_id;
  return (select to_jsonb(x) from public.perfiles x where x.id = v_id);
end $$;

-- ---------------------------------------------------------------------
-- 2. Tablas
-- ---------------------------------------------------------------------
create table if not exists public.clientes (
  id              uuid primary key,                -- lo genera el equipo (evita duplicados al reintentar)
  nombre          text not null check (length(trim(nombre)) > 0),
  telefono        text,
  direccion       text,
  nota            text,
  activo          boolean not null default true,
  creado_por      uuid not null references public.perfiles,
  creado_en       timestamptz not null default now(),
  actualizado_por uuid references public.perfiles,
  actualizado_en  timestamptz
);
create index if not exists clientes_nombre on public.clientes (lower(nombre));

create table if not exists public.ventas (
  id                 uuid primary key,
  numero             int not null unique,
  local_id           smallint not null references public.locales,
  cliente_id         uuid references public.clientes,     -- vacío: venta de mostrador pagada y entregada
  nota               text,
  creada_por         uuid not null references public.perfiles,
  creada_en          timestamptz not null default now(),
  entregada_en       timestamptz,
  entregada_por      uuid references public.perfiles,
  entrega_modo       text check (entrega_modo in ('local', 'domicilio')),
  entrega_direccion  text,
  cancelada_en       timestamptz,
  cancelada_por      uuid references public.perfiles,
  motivo_cancelacion text,
  revisada_en        timestamptz,                         -- "mantener" una reserva sin seña
  revisada_por       uuid references public.perfiles,
  plan_frecuencia    text check (plan_frecuencia in ('semanal', 'quincenal', 'mensual')),
  plan_cuota         bigint check (plan_cuota > 0),
  plan_inicio        date,                                -- fecha de la primera cuota
  plan_base          bigint,                              -- lo que ya estaba pagado al armar el plan
  plan_definido_por  uuid references public.perfiles,
  plan_definido_en   timestamptz,
  constraint venta_entrega_completa check (
    (entregada_en is null and entregada_por is null and entrega_modo is null) or
    (entregada_en is not null and entregada_por is not null and entrega_modo is not null)),
  constraint venta_cancelacion_completa check (
    (cancelada_en is null and cancelada_por is null and motivo_cancelacion is null) or
    (cancelada_en is not null and cancelada_por is not null and length(trim(motivo_cancelacion)) > 0)),
  constraint venta_plan_completo check (
    (plan_frecuencia is null and plan_cuota is null and plan_inicio is null and plan_base is null) or
    (plan_frecuencia is not null and plan_cuota is not null and plan_inicio is not null and plan_base is not null))
);
create index if not exists ventas_cliente on public.ventas (cliente_id);
create index if not exists ventas_creada on public.ventas (creada_en desc);

-- Cambios de talle y devoluciones de una venta entregada.
create table if not exists public.cambios (
  id         uuid primary key,
  venta_id   uuid not null references public.ventas,
  local_id   smallint not null references public.locales,
  motivo     text not null check (length(trim(motivo)) > 0),
  creado_por uuid not null references public.perfiles,
  creado_en  timestamptz not null default now()
);
create index if not exists cambios_venta on public.cambios (venta_id);

-- Lo vendido. Las líneas de un cambio o devolución van con cantidad negativa (vuelve al local)
-- o positiva (lo nuevo que se lleva). El total de la venta es la suma de cantidad × precio.
create table if not exists public.venta_lineas (
  id            uuid primary key default gen_random_uuid(),
  venta_id      uuid not null references public.ventas,
  cambio_id     uuid references public.cambios,
  variante_id   uuid not null references public.variantes,
  cantidad      int not null check (cantidad <> 0),
  precio_lista  bigint not null check (precio_lista >= 0),
  precio        bigint not null check (precio >= 0),       -- lo que se cobra por unidad
  motivo_precio text,
  precio_por    uuid references public.perfiles,          -- quién puso un precio distinto al de lista
  orden         int not null default 0
);
create index if not exists venta_lineas_venta on public.venta_lineas (venta_id);
create index if not exists venta_lineas_variante on public.venta_lineas (variante_id);

-- Costo de cada línea (promedio de lo que costó en las entradas), para la ganancia.
-- Solo lo puede leer quien tiene el permiso Precios y ganancias.
create table if not exists public.venta_costos (
  linea_id       uuid primary key references public.venta_lineas on delete cascade,
  costo_unitario bigint check (costo_unitario >= 0)
);

create table if not exists public.pagos (
  id               uuid primary key,
  venta_id         uuid not null references public.ventas,
  local_id         smallint not null references public.locales,
  monto            bigint not null check (monto > 0),
  medio            text not null check (medio in ('efectivo', 'transferencia', 'qr', 'tarjeta_debito', 'tarjeta_credito')),
  nota             text,
  cobrado_por      uuid not null references public.perfiles,
  cobrado_en       timestamptz not null default now(),
  anulado_por      uuid references public.perfiles,
  anulado_en       timestamptz,
  motivo_anulacion text,
  constraint pago_anulacion_completa check (
    (anulado_en is null and anulado_por is null and motivo_anulacion is null) or
    (anulado_en is not null and anulado_por is not null and length(trim(motivo_anulacion)) > 0))
);
create index if not exists pagos_venta on public.pagos (venta_id);
create index if not exists pagos_fecha on public.pagos (cobrado_en desc);

-- Dinero que se le devuelve al cliente (por una cancelación o una devolución).
create table if not exists public.reintegros (
  id               uuid primary key,
  venta_id         uuid not null references public.ventas,
  local_id         smallint not null references public.locales,
  monto            bigint not null check (monto > 0),
  medio            text not null check (medio in ('efectivo', 'transferencia', 'qr', 'tarjeta_debito', 'tarjeta_credito')),
  nota             text,
  entregado_por    uuid not null references public.perfiles,
  entregado_en     timestamptz not null default now(),
  anulado_por      uuid references public.perfiles,
  anulado_en       timestamptz,
  motivo_anulacion text,
  constraint reintegro_anulacion_completa check (
    (anulado_en is null and anulado_por is null and motivo_anulacion is null) or
    (anulado_en is not null and anulado_por is not null and length(trim(motivo_anulacion)) > 0))
);
create index if not exists reintegros_venta on public.reintegros (venta_id);

-- Historial de stock: las ventas, cambios y devoluciones quedan con su número.
alter table public.movimientos add column if not exists venta_id uuid references public.ventas;
alter table public.movimientos drop constraint if exists movimientos_tipo_check;
alter table public.movimientos add constraint movimientos_tipo_check check (tipo in (
  'entrada', 'anulacion_entrada', 'ajuste', 'reserva', 'liberacion', 'entrega', 'venta_mostrador',
  'anulacion_venta', 'envio', 'recepcion', 'anulacion_envio', 'devolucion', 'cambio'));

do $$
declare t text;
begin
  foreach t in array array['clientes', 'ventas', 'cambios', 'venta_lineas', 'venta_costos', 'pagos', 'reintegros']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "personal lee" on public.%I', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
  foreach t in array array['clientes', 'ventas', 'cambios', 'venta_lineas', 'pagos', 'reintegros']
  loop
    execute format('create policy "personal lee" on public.%I for select to authenticated using (public.es_personal())', t);
  end loop;
end $$;
drop policy if exists "precios y ganancias" on public.venta_costos;
create policy "precios y ganancias" on public.venta_costos for select to authenticated using (public.tiene_permiso('precios'));

-- ---------------------------------------------------------------------
-- 3. Único camino para cambiar el stock: igual que antes, y además anota la venta.
--    (Se reemplaza la versión del 004; los que la llaman no cambian.)
-- ---------------------------------------------------------------------
drop function if exists public.mover_stock(uuid, smallint, int, int, text, uuid, uuid, uuid, text, uuid);
create or replace function public.mover_stock(
  p_variante uuid, p_local smallint, p_d_fisico int, p_d_reservado int, p_tipo text, p_uid uuid,
  p_compra uuid default null, p_envio uuid default null, p_nota text default null, p_pedido uuid default null,
  p_venta uuid default null)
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
                                  reservado_resultante, compra_id, envio_id, nota, creado_por, pedido_id, venta_id)
  values (p_variante, p_local, p_tipo, p_d_fisico, p_d_reservado, e.fisico, e.reservado,
          p_compra, p_envio, p_nota, p_uid, p_pedido, p_venta);
  return e;
end $$;
revoke all on function public.mover_stock(uuid, smallint, int, int, text, uuid, uuid, uuid, text, uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Ayudas
-- ---------------------------------------------------------------------
create or replace function public.hoy_py() returns date
language sql stable as $$ select (now() at time zone 'America/Asuncion')::date $$;

create or replace function public.gs(n bigint) returns text
language sql immutable as $$ select 'Gs. ' || replace(to_char(coalesce(n, 0), 'FM999,999,999,990'), ',', '.') $$;

-- Fecha de la cuota número k (la primera es la fecha de inicio).
create or replace function public.fecha_cuota(p_inicio date, p_frec text, p_k int) returns date
language sql immutable as $$
  select case p_frec when 'semanal'   then p_inicio + (p_k - 1) * 7
                     when 'quincenal' then p_inicio + (p_k - 1) * 15
                     else (p_inicio + make_interval(months => p_k - 1))::date end
$$;

-- Cuántas cuotas vencieron hasta una fecha (incluida).
create or replace function public.cuotas_vencidas(p_inicio date, p_frec text, p_hoy date) returns int
language sql immutable as $$
  select case when p_inicio is null or p_hoy < p_inicio then 0
              when p_frec = 'semanal'   then (p_hoy - p_inicio) / 7 + 1
              when p_frec = 'quincenal' then (p_hoy - p_inicio) / 15 + 1
              else (select count(*)::int from generate_series(0, (p_hoy - p_inicio) / 28 + 1) g
                    where (p_inicio + make_interval(months => g))::date <= p_hoy) end
$$;

create or replace function public.precio_lista(p_var uuid) returns bigint
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(v.precio, m.precio) from public.variantes v join public.modelos m on m.id = v.modelo_id where v.id = p_var
$$;

-- Costo promedio de un artículo según las entradas con costo (si no tiene, el del modelo).
create or replace function public.costo_promedio(p_var uuid) returns bigint
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select round(sum(ci.cantidad * ci.costo_unitario)::numeric / nullif(sum(ci.cantidad), 0))::bigint
       from public.compra_items ci join public.compras c on c.id = ci.compra_id
      where ci.variante_id = p_var and c.anulada_en is null and ci.costo_unitario is not null),
    (select round(sum(ci.cantidad * ci.costo_unitario)::numeric / nullif(sum(ci.cantidad), 0))::bigint
       from public.compra_items ci join public.compras c on c.id = ci.compra_id
       join public.variantes v on v.id = ci.variante_id
      where v.modelo_id = (select modelo_id from public.variantes where id = p_var)
        and c.anulada_en is null and ci.costo_unitario is not null))
$$;

-- Lo que pagó el cliente por unidad de un artículo en una venta (promedio de lo que se llevó).
create or replace function public.precio_pagado(p_venta uuid, p_var uuid) returns bigint
language sql stable security definer set search_path = public, pg_temp as $$
  select round(sum(cantidad * precio)::numeric / nullif(sum(cantidad), 0))::bigint
  from public.venta_lineas where venta_id = p_venta and variante_id = p_var and cantidad > 0
$$;

create or replace function public.costo_pagado(p_venta uuid, p_var uuid) returns bigint
language sql stable security definer set search_path = public, pg_temp as $$
  select round(sum(vl.cantidad * vc.costo_unitario)::numeric / nullif(sum(vl.cantidad), 0))::bigint
  from public.venta_lineas vl join public.venta_costos vc on vc.linea_id = vl.id
  where vl.venta_id = p_venta and vl.variante_id = p_var and vl.cantidad > 0 and vc.costo_unitario is not null
$$;

-- ---------------------------------------------------------------------
-- 5. Vistas
-- ---------------------------------------------------------------------
create or replace view public.v_ventas with (security_invoker = true) as
select m.*,
       -- plan de pagos: lo atrasado, la próxima cuota y cuántas cuotas son
       case when m.plan_frecuencia is not null and m.debe > 0 then
         greatest(0, least(m.total, m.plan_base + public.cuotas_vencidas(m.plan_inicio, m.plan_frecuencia, public.hoy_py()) * m.plan_cuota) - m.neto)
       else 0 end::bigint as atrasado,
       case when m.plan_frecuencia is not null and m.debe > 0 then
         public.fecha_cuota(m.plan_inicio, m.plan_frecuencia, greatest(1, floor((m.neto - m.plan_base)::numeric / m.plan_cuota)::int + 1))
       end as proxima_cuota_fecha,
       case when m.plan_frecuencia is not null and m.debe > 0 then
         least(m.total, m.plan_base + greatest(1, floor((m.neto - m.plan_base)::numeric / m.plan_cuota)::int + 1) * m.plan_cuota) - m.neto
       end::bigint as proxima_cuota_monto,
       case when m.plan_frecuencia is not null then ceil(greatest(0, m.total - m.plan_base)::numeric / m.plan_cuota)::int end as plan_cuotas
from (
  select b.*,
         (b.total - b.neto)::bigint as saldo,
         greatest(0, b.total - b.neto)::bigint as debe,
         greatest(0, b.neto - b.total)::bigint as a_reintegrar,
         (b.estado = 'reservada' and b.pagado = 0
            and coalesce(b.revisada_en, b.creada_en) < now() - interval '30 days') as revisar
  from (
    select ve.id, ve.numero, ve.local_id, lo.nombre as local, ve.cliente_id, cl.nombre as cliente,
           cl.telefono as cliente_telefono, ve.nota, ve.creada_por as creada_por_id, pc.nombre as creada_por, ve.creada_en,
           case when ve.cancelada_en is not null then 'cancelada'
                when ve.entregada_en is not null then 'entregada' else 'reservada' end as estado,
           ve.entregada_en, pe.nombre as entregada_por, ve.entrega_modo, ve.entrega_direccion,
           ve.cancelada_en, pk.nombre as cancelada_por, ve.motivo_cancelacion,
           ve.revisada_en, pr.nombre as revisada_por,
           ve.plan_frecuencia, ve.plan_cuota, ve.plan_inicio, ve.plan_base, ve.plan_definido_en,
           coalesce(l.total, 0)::bigint as total_vendido,
           (case when ve.cancelada_en is null then coalesce(l.total, 0) else 0 end)::bigint as total,
           coalesce(l.total_lista, 0)::bigint as total_lista,
           greatest(0, coalesce(l.total_lista, 0) - coalesce(l.total, 0))::bigint as descuento,
           coalesce(l.unidades, 0)::int as unidades, coalesce(l.articulos, 0)::int as articulos,
           coalesce(l.cambios, 0)::int as cambios,
           coalesce(pg.pagado, 0)::bigint as pagado, coalesce(pg.cobros, 0)::int as cobros,
           coalesce(rg.reintegrado, 0)::bigint as reintegrado,
           (coalesce(pg.pagado, 0) - coalesce(rg.reintegrado, 0))::bigint as neto,
           -- ganancia: solo con el permiso Precios y ganancias (sin permiso, los costos no se ven y queda vacía)
           (case when ve.cancelada_en is not null and l.ganancia is not null then 0 else l.ganancia end)::bigint as ganancia,
           coalesce(l.costo_completo, false) as costo_completo
    from public.ventas ve
    join public.locales lo on lo.id = ve.local_id
    join public.perfiles pc on pc.id = ve.creada_por
    left join public.clientes cl on cl.id = ve.cliente_id
    left join public.perfiles pe on pe.id = ve.entregada_por
    left join public.perfiles pk on pk.id = ve.cancelada_por
    left join public.perfiles pr on pr.id = ve.revisada_por
    left join lateral (
      select sum(vl.cantidad * vl.precio) as total, sum(vl.cantidad * vl.precio_lista) as total_lista,
             sum(vl.cantidad) as unidades, count(distinct vl.variante_id) filter (where vl.cantidad > 0) as articulos,
             count(distinct vl.cambio_id) as cambios,
             sum((vl.precio - vc.costo_unitario) * vl.cantidad) as ganancia,
             bool_and(vc.costo_unitario is not null) as costo_completo
      from public.venta_lineas vl left join public.venta_costos vc on vc.linea_id = vl.id
      where vl.venta_id = ve.id) l on true
    left join lateral (select sum(monto) as pagado, count(*) as cobros from public.pagos
                       where venta_id = ve.id and anulado_en is null) pg on true
    left join lateral (select sum(monto) as reintegrado from public.reintegros
                       where venta_id = ve.id and anulado_en is null) rg on true
  ) b
) m;

create or replace view public.v_pagos with (security_invoker = true) as
select pg.id, pg.venta_id, ve.numero as venta_numero, ve.cliente_id, cl.nombre as cliente,
       pg.local_id, lo.nombre as local, pg.monto, pg.medio, pg.nota,
       pg.cobrado_por as cobrado_por_id, pc.nombre as cobrado_por, pg.cobrado_en,
       pa.nombre as anulado_por, pg.anulado_en, pg.motivo_anulacion
from public.pagos pg
join public.ventas ve on ve.id = pg.venta_id
join public.locales lo on lo.id = pg.local_id
join public.perfiles pc on pc.id = pg.cobrado_por
left join public.clientes cl on cl.id = ve.cliente_id
left join public.perfiles pa on pa.id = pg.anulado_por;

create or replace view public.v_reintegros with (security_invoker = true) as
select re.id, re.venta_id, ve.numero as venta_numero, ve.cliente_id, cl.nombre as cliente,
       re.local_id, lo.nombre as local, re.monto, re.medio, re.nota,
       pe.nombre as entregado_por, re.entregado_en,
       pa.nombre as anulado_por, re.anulado_en, re.motivo_anulacion
from public.reintegros re
join public.ventas ve on ve.id = re.venta_id
join public.locales lo on lo.id = re.local_id
join public.perfiles pe on pe.id = re.entregado_por
left join public.clientes cl on cl.id = ve.cliente_id
left join public.perfiles pa on pa.id = re.anulado_por;

create or replace view public.v_clientes with (security_invoker = true) as
select cl.id, cl.nombre, cl.telefono, cl.direccion, cl.nota, cl.activo, cl.creado_en, pc.nombre as creado_por,
       coalesce(s.ventas, 0)::int as ventas, coalesce(s.reservas, 0)::int as reservas,
       coalesce(s.comprado, 0)::bigint as comprado, coalesce(s.pagado, 0)::bigint as pagado,
       coalesce(s.debe, 0)::bigint as debe, coalesce(s.a_reintegrar, 0)::bigint as a_reintegrar,
       coalesce(s.atrasado, 0)::bigint as atrasado, s.ultima_compra
from public.clientes cl
join public.perfiles pc on pc.id = cl.creado_por
left join lateral (
  select count(*) filter (where vv.estado <> 'cancelada') as ventas,
         count(*) filter (where vv.estado = 'reservada') as reservas,
         sum(vv.total) as comprado, sum(vv.neto) as pagado, sum(vv.debe) as debe,
         sum(vv.a_reintegrar) as a_reintegrar, sum(vv.atrasado) as atrasado,
         max(vv.creada_en) filter (where vv.estado <> 'cancelada') as ultima_compra
  from public.v_ventas vv where vv.cliente_id = cl.id) s on true;

-- Historial de stock con el número de venta (columnas nuevas al final).
create or replace view public.v_movimientos with (security_invoker = true) as
select mo.id, mo.variante_id, v.codigo, mo.tipo, mo.d_fisico, mo.d_reservado,
       mo.fisico_resultante, mo.reservado_resultante, mo.nota, mo.creado_en,
       pe.nombre as usuario, mo.compra_id, co.numero as compra_numero,
       mo.local_id, lo.nombre as local, mo.envio_id, en.numero as envio_numero,
       mo.pedido_id, pd.numero as pedido_numero,
       mo.venta_id, ve.numero as venta_numero
from public.movimientos mo
join public.variantes v on v.id = mo.variante_id
join public.perfiles pe on pe.id = mo.creado_por
left join public.compras co on co.id = mo.compra_id
left join public.locales lo on lo.id = mo.local_id
left join public.envios en on en.id = mo.envio_id
left join public.pedidos pd on pd.id = mo.pedido_id
left join public.ventas ve on ve.id = mo.venta_id;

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
where pe.cancelado_en is not null
union all
select 'venta'::text, ve.id,
       case when ve.entregada_en is null then 'Reserva V-' else 'Venta V-' end || lpad(ve.numero::text, 4, '0')
         || case when ve.entregada_en is null then ' cancelada' else ' anulada' end,
       ve.cancelada_en, pc.nombre, ve.motivo_cancelacion
from public.ventas ve
join public.perfiles pc on pc.id = ve.cancelada_por
where ve.cancelada_en is not null
union all
select 'venta'::text, pg.venta_id, 'Cobro de ' || public.gs(pg.monto) || ' de V-' || lpad(ve.numero::text, 4, '0'),
       pg.anulado_en, pa.nombre, pg.motivo_anulacion
from public.pagos pg
join public.ventas ve on ve.id = pg.venta_id
join public.perfiles pa on pa.id = pg.anulado_por
where pg.anulado_en is not null
union all
select 'venta'::text, re.venta_id, 'Reintegro de ' || public.gs(re.monto) || ' de V-' || lpad(ve.numero::text, 4, '0'),
       re.anulado_en, pa.nombre, re.motivo_anulacion
from public.reintegros re
join public.ventas ve on ve.id = re.venta_id
join public.perfiles pa on pa.id = re.anulado_por
where re.anulado_en is not null;

do $$
declare v text;
begin
  foreach v in array array['v_ventas', 'v_pagos', 'v_reintegros', 'v_clientes', 'v_movimientos', 'v_anulaciones']
  loop
    execute format('revoke all on public.%I from anon', v);
    execute format('grant select on public.%I to authenticated', v);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 6. Funciones de lectura
-- ---------------------------------------------------------------------
-- Una venta completa: líneas, lo que el cliente tiene en mano, cobros, reintegros, cambios y cuotas.
-- Los costos y la ganancia solo salen para quien tiene el permiso Precios y ganancias.
create or replace function public.detalle_venta(p jsonb) returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  with ve as (select * from public.v_ventas where id = (p->>'id')::uuid),
  ver as (select public.tiene_permiso('precios') as ok)
  select (to_jsonb(ve) - case when ver.ok then array[]::text[] else array['ganancia', 'costo_completo'] end)
    || jsonb_build_object(
    'lineas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', vl.id, 'cambio_id', vl.cambio_id, 'variante_id', vl.variante_id, 'cantidad', vl.cantidad,
        'precio_lista', vl.precio_lista, 'precio', vl.precio, 'motivo_precio', vl.motivo_precio, 'precio_por', pp.nombre,
        'costo_unitario', case when ver.ok then vc.costo_unitario end,
        'codigo', iv.codigo, 'modelo', iv.modelo, 'modelo_id', iv.modelo_id, 'marca', iv.marca, 'color', iv.color,
        'color_id', iv.color_id, 'talle', iv.talle, 'unidad', iv.unidad, 'foto', iv.foto)
        order by vl.cambio_id nulls first, vl.orden, iv.modelo, iv.orden)
      from public.venta_lineas vl
      join public.v_inventario iv on iv.id = vl.variante_id
      left join public.venta_costos vc on vc.linea_id = vl.id
      left join public.perfiles pp on pp.id = vl.precio_por
      where vl.venta_id = ve.id), '[]'::jsonb),
    'en_mano', case when ve.estado = 'entregada' then coalesce((
      select jsonb_agg(jsonb_build_object(
        'variante_id', x.variante_id, 'cantidad', x.cantidad, 'precio', public.precio_pagado(ve.id, x.variante_id),
        'codigo', iv.codigo, 'modelo', iv.modelo, 'modelo_id', iv.modelo_id, 'marca', iv.marca, 'color', iv.color,
        'color_id', iv.color_id, 'talle', iv.talle, 'unidad', iv.unidad, 'foto', iv.foto) order by iv.modelo, iv.orden)
      from (select variante_id, sum(cantidad)::int as cantidad from public.venta_lineas
            where venta_id = ve.id group by variante_id having sum(cantidad) > 0) x
      join public.v_inventario iv on iv.id = x.variante_id), '[]'::jsonb) else '[]'::jsonb end,
    'pagos', coalesce((select jsonb_agg(to_jsonb(vp) order by vp.cobrado_en) from public.v_pagos vp where vp.venta_id = ve.id), '[]'::jsonb),
    'reintegros', coalesce((select jsonb_agg(to_jsonb(vr) order by vr.entregado_en) from public.v_reintegros vr where vr.venta_id = ve.id), '[]'::jsonb),
    'lista_cambios', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'motivo', c.motivo, 'creado_por', pe.nombre,
                                          'creado_en', c.creado_en, 'local', lo.nombre) order by c.creado_en)
      from public.cambios c join public.perfiles pe on pe.id = c.creado_por join public.locales lo on lo.id = c.local_id
      where c.venta_id = ve.id), '[]'::jsonb),
    'cuotas', case when ve.plan_frecuencia is not null and ve.estado <> 'cancelada' then coalesce((
      select jsonb_agg(jsonb_build_object(
        'n', k, 'fecha', public.fecha_cuota(ve.plan_inicio, ve.plan_frecuencia, k),
        'monto', least(ve.total, ve.plan_base + k * ve.plan_cuota) - least(ve.total, ve.plan_base + (k - 1) * ve.plan_cuota),
        'estado', case when ve.neto >= least(ve.total, ve.plan_base + k * ve.plan_cuota) then 'pagada'
                       when public.fecha_cuota(ve.plan_inicio, ve.plan_frecuencia, k) <= public.hoy_py() then 'vencida'
                       else 'pendiente' end) order by k)
      from generate_series(1, least(coalesce(ve.plan_cuotas, 0), 120)) k), '[]'::jsonb) else '[]'::jsonb end)
  from ve, ver
$$;

-- Ventas para Inicio: lo de hoy, reservas para revisar, cuotas atrasadas y reintegros pendientes.
create or replace function public.resumen_ventas(p jsonb default '{}') returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  with sel as (select nullif(p->>'local_id', '')::smallint as l, public.hoy_py() as d),
  vv as (select v.* from public.v_ventas v, sel where sel.l is null or v.local_id = sel.l),
  hoy as (select vv.* from vv, sel where (vv.creada_en at time zone 'America/Asuncion')::date = sel.d and vv.estado <> 'cancelada')
  select jsonb_build_object(
    'ventas_hoy',   (select count(*) from hoy),
    'vendido_hoy',  (select coalesce(sum(total), 0) from hoy),
    'ganancia_hoy', (select sum(ganancia) from hoy),
    'cobrado_hoy',  (select coalesce(sum(vp.monto), 0) from public.v_pagos vp, sel
                     where vp.anulado_en is null and (vp.cobrado_en at time zone 'America/Asuncion')::date = sel.d
                       and (sel.l is null or vp.local_id = sel.l)),
    'reservas',     (select count(*) from vv where estado = 'reservada'),
    'por_cobrar',   (select coalesce(sum(debe), 0) from vv),
    'revisar_total', (select count(*) from vv where revisar),
    'revisar', coalesce((select jsonb_agg(x) from (
        select id, numero, cliente, cliente_telefono, creada_en, unidades, total, local
        from vv where revisar order by creada_en limit 8) x), '[]'::jsonb),
    'atrasadas_total', (select count(*) from vv where atrasado > 0),
    'atrasadas', coalesce((select jsonb_agg(x) from (
        select id, numero, cliente, cliente_telefono, atrasado, debe, proxima_cuota_fecha, plan_frecuencia, local
        from vv where atrasado > 0 order by proxima_cuota_fecha, numero limit 8) x), '[]'::jsonb),
    'a_reintegrar', coalesce((select jsonb_agg(x) from (
        select id, numero, cliente, cliente_telefono, a_reintegrar, estado, local
        from vv where a_reintegrar > 0 order by creada_en limit 8) x), '[]'::jsonb)
  )
$$;

-- Caja de un día: cobros y reintegros por medio de pago, por persona y uno por uno.
create or replace function public.caja_dia(p jsonb default '{}') returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  with par as (select coalesce(nullif(p->>'fecha', '')::date, public.hoy_py()) as d,
                      nullif(p->>'local_id', '')::smallint as l),
  mov as (
    select 'cobro'::text as tipo, vp.id, vp.venta_id, vp.venta_numero, vp.cliente, vp.local_id, vp.local,
           vp.monto, vp.medio, vp.nota, vp.cobrado_por as por, vp.cobrado_en as en, vp.anulado_en, vp.motivo_anulacion
    from public.v_pagos vp, par
    where (vp.cobrado_en at time zone 'America/Asuncion')::date = par.d and (par.l is null or vp.local_id = par.l)
    union all
    select 'reintegro', vr.id, vr.venta_id, vr.venta_numero, vr.cliente, vr.local_id, vr.local,
           vr.monto, vr.medio, vr.nota, vr.entregado_por, vr.entregado_en, vr.anulado_en, vr.motivo_anulacion
    from public.v_reintegros vr, par
    where (vr.entregado_en at time zone 'America/Asuncion')::date = par.d and (par.l is null or vr.local_id = par.l)
  ),
  vend as (select vv.* from public.v_ventas vv, par
           where (vv.creada_en at time zone 'America/Asuncion')::date = par.d and vv.estado <> 'cancelada'
             and (par.l is null or vv.local_id = par.l))
  select jsonb_build_object(
    'fecha', (select d from par), 'local_id', (select l from par),
    'por_medio', (select jsonb_agg(jsonb_build_object('medio', x.medio, 'cobrado', x.c, 'reintegrado', x.r, 'neto', x.c - x.r) order by x.ord)
                  from (select m.medio, m.ord,
                               coalesce(sum(mov.monto) filter (where mov.tipo = 'cobro' and mov.anulado_en is null), 0) as c,
                               coalesce(sum(mov.monto) filter (where mov.tipo = 'reintegro' and mov.anulado_en is null), 0) as r
                        from (values ('efectivo', 1), ('transferencia', 2), ('qr', 3), ('tarjeta_debito', 4), ('tarjeta_credito', 5)) m(medio, ord)
                        left join mov on mov.medio = m.medio group by m.medio, m.ord) x),
    'cobrado',     (select coalesce(sum(monto), 0) from mov where tipo = 'cobro' and anulado_en is null),
    'reintegrado', (select coalesce(sum(monto), 0) from mov where tipo = 'reintegro' and anulado_en is null),
    'ventas',      (select count(*) from vend),
    'vendido',     (select coalesce(sum(total), 0) from vend),
    'ganancia',    (select sum(ganancia) from vend),
    'por_persona', coalesce((select jsonb_agg(jsonb_build_object('nombre', x.por, 'cobrado', x.c, 'reintegrado', x.r) order by x.c desc)
                  from (select por, coalesce(sum(monto) filter (where tipo = 'cobro'), 0) as c,
                               coalesce(sum(monto) filter (where tipo = 'reintegro'), 0) as r
                        from mov where anulado_en is null group by por) x), '[]'::jsonb),
    'movimientos', coalesce((select jsonb_agg(to_jsonb(mov) order by mov.en desc) from mov), '[]'::jsonb)
  )
$$;

-- ---------------------------------------------------------------------
-- 7. Funciones de escritura
-- ---------------------------------------------------------------------
-- Cliente nuevo o cambios en sus datos (quien vende o cobra).
create or replace function public.guardar_cliente(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid := nullif(p->>'id', '')::uuid;
  v_nombre text := nullif(trim(p->>'nombre'), '');
begin
  if v_uid is null or not public.es_personal() then
    raise exception using errcode = '42501', message = 'Tu sesión no es válida. Volvé a ingresar.';
  end if;
  if not (public.tiene_permiso('ventas') or public.tiene_permiso('cobros')) then
    raise exception using errcode = '42501', message = 'Tu usuario no tiene permiso para cargar clientes.';
  end if;
  if v_id is null then raise exception 'Falta el identificador del cliente.'; end if;
  if v_nombre is null then raise exception 'Escribí el nombre del cliente.'; end if;
  insert into public.clientes (id, nombre, telefono, direccion, nota, creado_por)
  values (v_id, v_nombre, nullif(trim(p->>'telefono'), ''), nullif(trim(p->>'direccion'), ''), nullif(trim(p->>'nota'), ''), v_uid)
  on conflict (id) do update set
    nombre = excluded.nombre, telefono = excluded.telefono, direccion = excluded.direccion, nota = excluded.nota,
    activo = coalesce((p->>'activo')::boolean, public.clientes.activo),
    actualizado_por = v_uid, actualizado_en = now();
  return (select to_jsonb(x) from public.v_clientes x where x.id = v_id);
end $$;

-- Plan de pago del saldo (uso interno). La base es lo que ya está pagado.
create or replace function public.aplicar_plan(p_venta uuid, p_plan jsonb, p_uid uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_frec   text := nullif(p_plan->>'frecuencia', '');
  v_cuota  bigint := nullif(p_plan->>'cuota', '')::bigint;
  v_inicio date := nullif(p_plan->>'inicio', '')::date;
  vv record;
begin
  if v_frec is null or v_frec not in ('semanal', 'quincenal', 'mensual') then
    raise exception 'Elegí si el saldo se paga semanal, quincenal o mensual.';
  end if;
  if v_cuota is null or v_cuota <= 0 then raise exception 'Poné el monto de cada cuota.'; end if;
  select total, neto, debe into vv from public.v_ventas where id = p_venta;
  if vv.debe <= 0 then raise exception 'No queda saldo para armar un plan de pago.'; end if;
  v_inicio := coalesce(v_inicio, public.hoy_py() + case v_frec when 'semanal' then 7 when 'quincenal' then 15 else 30 end);
  if v_inicio < public.hoy_py() then raise exception 'La primera cuota no puede ser antes de hoy.'; end if;
  update public.ventas set plan_frecuencia = v_frec, plan_cuota = least(v_cuota, vv.debe), plan_inicio = v_inicio,
         plan_base = vv.neto, plan_definido_por = p_uid, plan_definido_en = now()
  where id = p_venta;
end $$;
revoke all on function public.aplicar_plan(uuid, jsonb, uuid) from public, anon, authenticated;

-- Venta nueva. entregar = true: venta de mostrador (sale del stock ahora). Si no, reserva (queda apartada).
create or replace function public.crear_venta(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid      uuid := public.exigir('ventas');
  v_id       uuid := nullif(p->>'id', '')::uuid;
  v_local    smallint := public.local_de_trabajo(p);
  v_cliente  uuid := nullif(p->>'cliente_id', '')::uuid;
  v_entregar boolean := coalesce((p->>'entregar')::boolean, false);
  v_num int; v_total bigint := 0; v_pagado bigint := 0; v_lista bigint; v_precio bigint;
  v_linea uuid; v_orden int := 0; v_cobros boolean := false;
  it record; pg jsonb;
begin
  if v_id is null then raise exception 'Falta el identificador de la venta.'; end if;
  if exists (select 1 from public.ventas where id = v_id) then          -- reintento
    return public.detalle_venta(jsonb_build_object('id', v_id));
  end if;
  if jsonb_array_length(coalesce(p->'items', '[]')) = 0 then raise exception 'Agregá al menos un artículo.'; end if;
  if v_cliente is not null and not exists (select 1 from public.clientes where id = v_cliente) then
    raise exception 'El cliente no existe.';
  end if;
  if not v_entregar and v_cliente is null then raise exception 'Para reservar, elegí o cargá el cliente.'; end if;

  perform pg_advisory_xact_lock(hashtext('fbstore.numero_venta'));
  select coalesce(max(numero), 0) + 1 into v_num from public.ventas;
  insert into public.ventas (id, numero, local_id, cliente_id, nota, creada_por)
  values (v_id, v_num, v_local, v_cliente, nullif(trim(p->>'nota'), ''), v_uid);

  for it in
    select (x->>'variante_id')::uuid as variante_id, sum((x->>'cantidad')::int)::int as cantidad,
           max(nullif(x->>'precio', '')::bigint) as precio, max(nullif(trim(x->>'motivo_precio'), '')) as motivo,
           min(ord) as ord
    from jsonb_array_elements(p->'items') with ordinality as t(x, ord) group by 1 order by min(ord)
  loop
    if it.cantidad is null or it.cantidad <= 0 then raise exception 'Las cantidades deben ser mayores a cero.'; end if;
    v_lista := public.precio_lista(it.variante_id);
    if v_lista is null then raise exception 'Un artículo no existe.'; end if;
    v_precio := coalesce(it.precio, v_lista);
    if v_precio < 0 then raise exception 'El precio no puede ser negativo.'; end if;
    if v_precio <> v_lista and not public.tiene_permiso('precios') then
      raise exception using errcode = '42501',
        message = 'Solo quien tiene el permiso Precios y ganancias puede cobrar un precio distinto al de lista.';
    end if;
    v_orden := v_orden + 1;
    insert into public.venta_lineas (venta_id, variante_id, cantidad, precio_lista, precio, motivo_precio, precio_por, orden)
    values (v_id, it.variante_id, it.cantidad, v_lista, v_precio,
            case when v_precio <> v_lista then it.motivo end, case when v_precio <> v_lista then v_uid end, v_orden)
    returning id into v_linea;
    insert into public.venta_costos (linea_id, costo_unitario) values (v_linea, public.costo_promedio(it.variante_id));
    if v_entregar then
      perform public.mover_stock(it.variante_id, v_local, -it.cantidad, 0, 'venta_mostrador', v_uid,
                                 null, null, null, null, v_id);
    else
      perform public.mover_stock(it.variante_id, v_local, 0, it.cantidad, 'reserva', v_uid,
                                 null, null, null, null, v_id);
    end if;
    v_total := v_total + it.cantidad * v_precio;
  end loop;

  for pg in select * from jsonb_array_elements(coalesce(p->'pagos', '[]'))
  loop
    if coalesce(nullif(pg->>'monto', '')::bigint, 0) = 0 then continue; end if;
    if not v_cobros then perform public.exigir('cobros'); v_cobros := true; end if;
    if (pg->>'monto')::bigint < 0 then raise exception 'El monto cobrado no puede ser negativo.'; end if;
    if coalesce(nullif(pg->>'medio', ''), 'efectivo') not in ('efectivo', 'transferencia', 'qr', 'tarjeta_debito', 'tarjeta_credito') then
      raise exception 'Elegí el medio de pago.';
    end if;
    insert into public.pagos (id, venta_id, local_id, monto, medio, nota, cobrado_por)
    values (coalesce(nullif(pg->>'id', '')::uuid, gen_random_uuid()), v_id, v_local, (pg->>'monto')::bigint,
            coalesce(nullif(pg->>'medio', ''), 'efectivo'), nullif(trim(pg->>'nota'), ''), v_uid);
    v_pagado := v_pagado + (pg->>'monto')::bigint;
  end loop;
  if v_pagado > v_total then
    raise exception 'Lo cobrado (%) supera el total de la venta (%).', public.gs(v_pagado), public.gs(v_total);
  end if;

  if v_entregar then
    update public.ventas set entregada_en = now(), entregada_por = v_uid,
           entrega_modo = coalesce(nullif(p->>'entrega_modo', ''), 'local'),
           entrega_direccion = nullif(trim(p->>'entrega_direccion'), '')
    where id = v_id;
    if v_total > v_pagado then
      if v_cliente is null then
        raise exception 'Queda debiendo %: elegí o cargá el cliente para anotarle la deuda.', public.gs(v_total - v_pagado);
      end if;
      if jsonb_typeof(p->'plan') is distinct from 'object' then
        raise exception 'Queda debiendo %: elegí cómo va a pagar el saldo (semanal, quincenal o mensual).', public.gs(v_total - v_pagado);
      end if;
    end if;
  end if;
  if jsonb_typeof(p->'plan') = 'object' and v_total > v_pagado then
    perform public.aplicar_plan(v_id, p->'plan', v_uid);
  end if;

  return public.detalle_venta(jsonb_build_object('id', v_id));
end $$;

-- Entregar una reserva (la retira en el local o se le lleva). Baja el stock físico y lo reservado por igual.
create or replace function public.entregar_venta(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.exigir('ventas');
  v_id  uuid := nullif(p->>'id', '')::uuid;
  v_ve  public.ventas;
  vv record; it record;
begin
  select * into v_ve from public.ventas where id = v_id for update;
  if not found then raise exception 'La venta no existe.'; end if;
  if v_ve.entregada_en is not null then return public.detalle_venta(jsonb_build_object('id', v_id)); end if;  -- reintento
  if v_ve.cancelada_en is not null then raise exception 'Esta reserva fue cancelada: %.', v_ve.motivo_cancelacion; end if;
  select debe into vv from public.v_ventas where id = v_id;
  if vv.debe > 0 and v_ve.plan_frecuencia is null and jsonb_typeof(p->'plan') is distinct from 'object' then
    raise exception 'Queda debiendo %: elegí cómo va a pagar el saldo (semanal, quincenal o mensual).', public.gs(vv.debe);
  end if;

  for it in select variante_id, sum(cantidad)::int as cantidad from public.venta_lineas
            where venta_id = v_id group by variante_id having sum(cantidad) > 0 order by variante_id
  loop
    perform public.mover_stock(it.variante_id, v_ve.local_id, -it.cantidad, -it.cantidad, 'entrega', v_uid,
                               null, null, null, null, v_id);
  end loop;
  update public.ventas set entregada_en = now(), entregada_por = v_uid,
         entrega_modo = coalesce(nullif(p->>'entrega_modo', ''), 'local'),
         entrega_direccion = nullif(trim(p->>'entrega_direccion'), '')
  where id = v_id;
  if jsonb_typeof(p->'plan') = 'object' then perform public.aplicar_plan(v_id, p->'plan', v_uid); end if;
  return public.detalle_venta(jsonb_build_object('id', v_id));
end $$;

-- Armar, cambiar o quitar el plan de pago del saldo.
create or replace function public.guardar_plan(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid := nullif(p->>'venta_id', '')::uuid;
  v_ve  public.ventas;
begin
  if v_uid is null or not public.es_personal() then
    raise exception using errcode = '42501', message = 'Tu sesión no es válida. Volvé a ingresar.';
  end if;
  if not (public.tiene_permiso('ventas') or public.tiene_permiso('cobros')) then
    raise exception using errcode = '42501', message = 'Tu usuario no tiene permiso para cambiar planes de pago.';
  end if;
  select * into v_ve from public.ventas where id = v_id for update;
  if not found then raise exception 'La venta no existe.'; end if;
  if v_ve.cancelada_en is not null then raise exception 'La venta está cancelada.'; end if;
  if coalesce((p->>'quitar')::boolean, false) then
    if v_ve.entregada_en is not null and (select debe from public.v_ventas where id = v_id) > 0 then
      raise exception 'La venta ya se entregó y tiene saldo: el plan de pago no se puede quitar, solo cambiar.';
    end if;
    update public.ventas set plan_frecuencia = null, plan_cuota = null, plan_inicio = null, plan_base = null,
           plan_definido_por = v_uid, plan_definido_en = now()
    where id = v_id;
  else
    perform public.aplicar_plan(v_id, p, v_uid);
  end if;
  return public.detalle_venta(jsonb_build_object('id', v_id));
end $$;

-- Cobro (seña, cuota o pago completo). No se puede cobrar más de lo que se debe.
create or replace function public.registrar_pago(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid   uuid := public.exigir('cobros');
  v_id    uuid := nullif(p->>'id', '')::uuid;
  v_venta uuid := nullif(p->>'venta_id', '')::uuid;
  v_monto bigint := nullif(p->>'monto', '')::bigint;
  v_ve    public.ventas;
  v_local smallint;
  vv record;
begin
  if v_id is null then raise exception 'Falta el identificador del cobro.'; end if;
  if exists (select 1 from public.pagos where id = v_id) then          -- reintento
    return public.detalle_venta(jsonb_build_object('id', (select venta_id from public.pagos where id = v_id)));
  end if;
  select * into v_ve from public.ventas where id = v_venta for update;
  if not found then raise exception 'La venta no existe.'; end if;
  if v_ve.cancelada_en is not null then raise exception 'La venta está cancelada: no se le pueden cargar cobros.'; end if;
  if v_monto is null or v_monto <= 0 then raise exception 'Poné el monto cobrado.'; end if;
  if coalesce(p->>'medio', '') not in ('efectivo', 'transferencia', 'qr', 'tarjeta_debito', 'tarjeta_credito') then
    raise exception 'Elegí el medio de pago.';
  end if;
  select debe into vv from public.v_ventas where id = v_venta;
  if vv.debe <= 0 then raise exception 'Esta venta ya está pagada.'; end if;
  if v_monto > vv.debe then
    raise exception 'El cliente debe %: no se puede cobrar más que eso.', public.gs(vv.debe);
  end if;
  v_local := coalesce(nullif(p->>'local_id', '')::smallint, v_ve.local_id);
  if not exists (select 1 from public.locales where id = v_local and activo) then raise exception 'El local elegido no existe.'; end if;
  insert into public.pagos (id, venta_id, local_id, monto, medio, nota, cobrado_por)
  values (v_id, v_venta, v_local, v_monto, p->>'medio', nullif(trim(p->>'nota'), ''), v_uid);
  return public.detalle_venta(jsonb_build_object('id', v_venta));
end $$;

create or replace function public.anular_pago(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid    uuid := public.exigir('anular');
  v_id     uuid := nullif(p->>'id', '')::uuid;
  v_motivo text := nullif(trim(p->>'motivo'), '');
  v_pg     public.pagos;
begin
  select * into v_pg from public.pagos where id = v_id;
  if not found then raise exception 'El cobro no existe.'; end if;
  perform 1 from public.ventas where id = v_pg.venta_id for update;
  if v_pg.anulado_en is not null then return public.detalle_venta(jsonb_build_object('id', v_pg.venta_id)); end if;
  if v_motivo is null or length(v_motivo) < 4 then raise exception 'Escribí el motivo.'; end if;
  if (select neto from public.v_ventas where id = v_pg.venta_id) - v_pg.monto < 0 then
    raise exception 'No se puede anular: ya se devolvió dinero de este cobro. Anulá primero el reintegro.';
  end if;
  update public.pagos set anulado_en = now(), anulado_por = v_uid, motivo_anulacion = v_motivo where id = v_id;
  return public.detalle_venta(jsonb_build_object('id', v_pg.venta_id));
end $$;

-- Devolver dinero al cliente (después de cancelar o de una devolución). Hasta lo que corresponde.
create or replace function public.registrar_reintegro(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid   uuid := public.exigir('cobros');
  v_id    uuid := nullif(p->>'id', '')::uuid;
  v_venta uuid := nullif(p->>'venta_id', '')::uuid;
  v_monto bigint := nullif(p->>'monto', '')::bigint;
  v_ve    public.ventas;
  v_local smallint;
  vv record;
begin
  if v_id is null then raise exception 'Falta el identificador del reintegro.'; end if;
  if exists (select 1 from public.reintegros where id = v_id) then
    return public.detalle_venta(jsonb_build_object('id', (select venta_id from public.reintegros where id = v_id)));
  end if;
  select * into v_ve from public.ventas where id = v_venta for update;
  if not found then raise exception 'La venta no existe.'; end if;
  if v_monto is null or v_monto <= 0 then raise exception 'Poné el monto que se devuelve.'; end if;
  if coalesce(p->>'medio', '') not in ('efectivo', 'transferencia', 'qr', 'tarjeta_debito', 'tarjeta_credito') then
    raise exception 'Elegí el medio con que se devuelve.';
  end if;
  select a_reintegrar into vv from public.v_ventas where id = v_venta;
  if vv.a_reintegrar <= 0 then raise exception 'No hay dinero para devolver en esta venta.'; end if;
  if v_monto > vv.a_reintegrar then
    raise exception 'Hay que devolver %: no se puede devolver más que eso.', public.gs(vv.a_reintegrar);
  end if;
  v_local := coalesce(nullif(p->>'local_id', '')::smallint, v_ve.local_id);
  if not exists (select 1 from public.locales where id = v_local and activo) then raise exception 'El local elegido no existe.'; end if;
  insert into public.reintegros (id, venta_id, local_id, monto, medio, nota, entregado_por)
  values (v_id, v_venta, v_local, v_monto, p->>'medio', nullif(trim(p->>'nota'), ''), v_uid);
  return public.detalle_venta(jsonb_build_object('id', v_venta));
end $$;

create or replace function public.anular_reintegro(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid    uuid := public.exigir('anular');
  v_id     uuid := nullif(p->>'id', '')::uuid;
  v_motivo text := nullif(trim(p->>'motivo'), '');
  v_re     public.reintegros;
begin
  select * into v_re from public.reintegros where id = v_id;
  if not found then raise exception 'El reintegro no existe.'; end if;
  perform 1 from public.ventas where id = v_re.venta_id for update;
  if v_re.anulado_en is not null then return public.detalle_venta(jsonb_build_object('id', v_re.venta_id)); end if;
  if v_motivo is null or length(v_motivo) < 4 then raise exception 'Escribí el motivo.'; end if;
  update public.reintegros set anulado_en = now(), anulado_por = v_uid, motivo_anulacion = v_motivo where id = v_id;
  return public.detalle_venta(jsonb_build_object('id', v_re.venta_id));
end $$;

-- Cancelar una reserva (libera lo apartado) o anular una venta entregada (la mercadería vuelve al local).
-- Lo cobrado no se borra: queda para reintegrar hasta que se devuelve el dinero.
create or replace function public.cancelar_venta(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid    uuid := public.exigir('anular');
  v_id     uuid := nullif(p->>'id', '')::uuid;
  v_motivo text := nullif(trim(p->>'motivo'), '');
  v_ve     public.ventas;
  it record;
begin
  select * into v_ve from public.ventas where id = v_id for update;
  if not found then raise exception 'La venta no existe.'; end if;
  if v_ve.cancelada_en is not null then return public.detalle_venta(jsonb_build_object('id', v_id)); end if;
  if v_motivo is null or length(v_motivo) < 4 then raise exception 'Escribí el motivo.'; end if;
  for it in select variante_id, sum(cantidad)::int as cantidad from public.venta_lineas
            where venta_id = v_id group by variante_id having sum(cantidad) > 0 order by variante_id
  loop
    if v_ve.entregada_en is null then
      perform public.mover_stock(it.variante_id, v_ve.local_id, 0, -it.cantidad, 'liberacion', v_uid,
                                 null, null, v_motivo, null, v_id);
    else
      perform public.mover_stock(it.variante_id, v_ve.local_id, it.cantidad, 0, 'anulacion_venta', v_uid,
                                 null, null, v_motivo, null, v_id);
    end if;
  end loop;
  update public.ventas set cancelada_en = now(), cancelada_por = v_uid, motivo_cancelacion = v_motivo where id = v_id;
  return public.detalle_venta(jsonb_build_object('id', v_id));
end $$;

-- Mantener una reserva sin seña: el aviso de 30 días vuelve a contar desde hoy.
create or replace function public.mantener_reserva(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.exigir('anular');
  v_id  uuid := nullif(p->>'id', '')::uuid;
  v_ve  public.ventas;
begin
  select * into v_ve from public.ventas where id = v_id for update;
  if not found then raise exception 'La venta no existe.'; end if;
  if v_ve.cancelada_en is not null or v_ve.entregada_en is not null then
    raise exception 'Solo se mantienen reservas que todavía no se entregaron.';
  end if;
  update public.ventas set revisada_en = now(), revisada_por = v_uid where id = v_id;
  return public.detalle_venta(jsonb_build_object('id', v_id));
end $$;

-- Cambio de talle o devolución de una venta entregada.
--   vuelven: lo que el cliente trae (vuelve al stock del local).
--   salen:   lo que se lleva a cambio (sale del stock ahora).
-- Lo que vuelve se valora a lo que pagó; lo nuevo, a lo mismo si es del mismo modelo, si no al precio de lista.
-- La diferencia queda como saldo a cobrar o como dinero a reintegrar.
create or replace function public.registrar_cambio(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid    uuid := public.exigir('ventas');
  v_id     uuid := nullif(p->>'id', '')::uuid;
  v_venta  uuid := nullif(p->>'venta_id', '')::uuid;
  v_motivo text := nullif(trim(p->>'motivo'), '');
  v_ve     public.ventas;
  v_local  smallint;
  v_tiene int; v_precio bigint; v_lista bigint; v_def bigint; v_linea uuid; v_orden int;
  it record;
begin
  if v_id is null then raise exception 'Falta el identificador del cambio.'; end if;
  if exists (select 1 from public.cambios where id = v_id) then
    return public.detalle_venta(jsonb_build_object('id', (select venta_id from public.cambios where id = v_id)));
  end if;
  select * into v_ve from public.ventas where id = v_venta for update;
  if not found then raise exception 'La venta no existe.'; end if;
  if v_ve.cancelada_en is not null or v_ve.entregada_en is null then
    raise exception 'Solo se pueden hacer cambios o devoluciones de ventas entregadas.';
  end if;
  if v_motivo is null or length(v_motivo) < 4 then raise exception 'Escribí el motivo del cambio o la devolución.'; end if;
  if jsonb_array_length(coalesce(p->'vuelven', '[]')) = 0 then
    raise exception 'Elegí lo que trae el cliente.';
  end if;
  v_local := coalesce(nullif(p->>'local_id', '')::smallint, v_ve.local_id);
  if not exists (select 1 from public.locales where id = v_local and activo) then raise exception 'El local elegido no existe.'; end if;
  insert into public.cambios (id, venta_id, local_id, motivo, creado_por) values (v_id, v_venta, v_local, v_motivo, v_uid);
  select coalesce(max(orden), 0) into v_orden from public.venta_lineas where venta_id = v_venta;

  -- lo que vuelve
  for it in
    select (x->>'variante_id')::uuid as variante_id, sum((x->>'cantidad')::int)::int as cantidad
    from jsonb_array_elements(p->'vuelven') x group by 1 order by 1
  loop
    if it.cantidad is null or it.cantidad <= 0 then raise exception 'Las cantidades deben ser mayores a cero.'; end if;
    select coalesce(sum(cantidad), 0)::int into v_tiene from public.venta_lineas where venta_id = v_venta and variante_id = it.variante_id;
    if it.cantidad > v_tiene then
      raise exception 'De % el cliente tiene %: no puede devolver más.',
        coalesce((select codigo from public.variantes where id = it.variante_id), 'ese artículo'), v_tiene;
    end if;
    v_precio := public.precio_pagado(v_venta, it.variante_id);
    v_orden := v_orden + 1;
    insert into public.venta_lineas (venta_id, cambio_id, variante_id, cantidad, precio_lista, precio, orden)
    values (v_venta, v_id, it.variante_id, -it.cantidad, public.precio_lista(it.variante_id), v_precio, v_orden)
    returning id into v_linea;
    insert into public.venta_costos (linea_id, costo_unitario) values (v_linea, public.costo_pagado(v_venta, it.variante_id));
    perform public.mover_stock(it.variante_id, v_local, it.cantidad, 0, 'devolucion', v_uid,
                               null, null, v_motivo, null, v_venta);
  end loop;

  -- lo que se lleva a cambio
  for it in
    select (x->>'variante_id')::uuid as variante_id, sum((x->>'cantidad')::int)::int as cantidad,
           max(nullif(x->>'precio', '')::bigint) as precio, max(nullif(trim(x->>'motivo_precio'), '')) as motivo
    from jsonb_array_elements(coalesce(p->'salen', '[]')) x group by 1 order by 1
  loop
    if it.cantidad is null or it.cantidad <= 0 then raise exception 'Las cantidades deben ser mayores a cero.'; end if;
    v_lista := public.precio_lista(it.variante_id);
    if v_lista is null then raise exception 'Un artículo no existe.'; end if;
    -- si es del mismo modelo que algo que devolvió, vale lo mismo que pagó por eso
    v_def := coalesce((select max(vl.precio) from public.venta_lineas vl join public.variantes v on v.id = vl.variante_id
                       where vl.cambio_id = v_id and vl.cantidad < 0
                         and v.modelo_id = (select modelo_id from public.variantes where id = it.variante_id)), v_lista);
    v_precio := coalesce(it.precio, v_def);
    if v_precio <> v_def and not public.tiene_permiso('precios') then
      raise exception using errcode = '42501',
        message = 'Solo quien tiene el permiso Precios y ganancias puede cambiar el precio.';
    end if;
    v_orden := v_orden + 1;
    insert into public.venta_lineas (venta_id, cambio_id, variante_id, cantidad, precio_lista, precio, motivo_precio, precio_por, orden)
    values (v_venta, v_id, it.variante_id, it.cantidad, v_lista, v_precio,
            case when v_precio <> v_lista then coalesce(it.motivo, case when v_precio = v_def then 'Cambio: mismo precio que lo que devolvió' end) end,
            case when v_precio <> v_def then v_uid end, v_orden)
    returning id into v_linea;
    insert into public.venta_costos (linea_id, costo_unitario) values (v_linea, public.costo_promedio(it.variante_id));
    perform public.mover_stock(it.variante_id, v_local, -it.cantidad, 0, 'cambio', v_uid,
                               null, null, v_motivo, null, v_venta);
  end loop;

  return public.detalle_venta(jsonb_build_object('id', v_venta));
end $$;

-- ---------------------------------------------------------------------
-- 8. Permisos de las funciones
-- ---------------------------------------------------------------------
do $$
declare f regprocedure;
begin
  -- las que llama la app
  for f in select oid::regprocedure from pg_proc
           where pronamespace = 'public'::regnamespace
             and proname in ('tiene_permiso', 'exigir', 'admin_guardar_perfil', 'detalle_venta', 'resumen_ventas',
                             'caja_dia', 'guardar_cliente', 'crear_venta', 'entregar_venta', 'guardar_plan',
                             'registrar_pago', 'anular_pago', 'registrar_reintegro', 'anular_reintegro',
                             'cancelar_venta', 'mantener_reserva', 'registrar_cambio',
                             -- las usan las vistas y detalle_venta
                             'hoy_py', 'gs', 'fecha_cuota', 'cuotas_vencidas', 'precio_pagado')
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  -- de uso interno
  for f in select oid::regprocedure from pg_proc
           where pronamespace = 'public'::regnamespace
             and proname in ('precio_lista', 'costo_promedio', 'costo_pagado', 'aplicar_plan')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- Listo. Comprobación: lo apartado en cada local alcanza para las reservas y los pedidos pendientes.
select case when exists (
  select 1 from public.existencias e
  where e.reservado <
        coalesce((select sum(vl.cantidad) from public.venta_lineas vl join public.ventas ve on ve.id = vl.venta_id
                  where ve.entregada_en is null and ve.cancelada_en is null
                    and ve.local_id = e.local_id and vl.variante_id = e.variante_id), 0)
      + coalesce((select sum(i.cantidad) from public.pedido_items i join public.pedidos pe on pe.id = i.pedido_id
                  where pe.envio_id is null and pe.cancelado_en is null
                    and pe.origen_id = e.local_id and i.variante_id = e.variante_id), 0))
  then 'Revisar: hay apartados que no coinciden' else 'Ventas listas' end as resultado;
