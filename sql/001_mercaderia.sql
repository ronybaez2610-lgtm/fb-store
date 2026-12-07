-- =====================================================================
-- FB STORE PY · Sistema de gestión · Script 001 · Mercadería
-- Usuarios y permisos, catálogo con variantes, stock, proveedores,
-- entradas de mercadería, anulaciones y registro de errores.
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Se puede volver a ejecutar sin perder datos.
-- =====================================================================

-- pgcrypto ya viene activada en Supabase (esquema extensions); se usa para cambiar contraseñas.
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 1. Usuarios y permisos
-- ---------------------------------------------------------------------
create table if not exists public.perfiles (
  id              uuid primary key references auth.users(id),
  usuario         text not null unique,
  nombre          text not null,
  es_admin        boolean not null default false,  -- administración técnica (Lolo)
  perm_mercaderia boolean not null default false,  -- productos, variantes y fotos
  perm_compras    boolean not null default false,  -- proveedores y entradas de mercadería
  perm_ventas     boolean not null default false,  -- reservas, ventas y entregas (etapa 3)
  perm_cobros     boolean not null default false,  -- señas, cuotas y devoluciones (etapa 4)
  perm_anular     boolean not null default false,  -- anular operaciones (con motivo)
  activo          boolean not null default true,
  creado_en       timestamptz not null default now()
);

-- Cada usuario creado en Supabase → Authentication recibe su perfil.
-- El primer usuario del sistema queda como administrador con todos los permisos.
create or replace function public.al_crear_usuario() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_usuario text := lower(coalesce(nullif(split_part(new.email, '@', 1), ''), 'usuario_' || left(new.id::text, 8)));
  v_primero boolean := not exists (select 1 from public.perfiles);
begin
  if exists (select 1 from public.perfiles where usuario = v_usuario) then
    v_usuario := v_usuario || '_' || left(new.id::text, 4);
  end if;
  insert into public.perfiles (id, usuario, nombre, es_admin, perm_mercaderia, perm_compras,
                               perm_ventas, perm_cobros, perm_anular)
  values (new.id, v_usuario,
          coalesce(nullif(trim(new.raw_user_meta_data->>'nombre'), ''), initcap(v_usuario)),
          v_primero, v_primero, v_primero, v_primero, v_primero, v_primero)
  on conflict (id) do nothing;
  return new;
exception when others then
  -- nunca impedir que se cree el usuario: si falla el perfil, volver a ejecutar este script lo crea
  raise warning 'No se pudo crear el perfil de %: %', new.email, sqlerrm;
  return new;
end $$;

drop trigger if exists al_crear_usuario on auth.users;
create trigger al_crear_usuario after insert on auth.users
  for each row execute function public.al_crear_usuario();

-- Usuarios que ya existían antes de ejecutar este script (el más antiguo queda como admin).
do $$
declare r record;
begin
  for r in select u.* from auth.users u
           where not exists (select 1 from public.perfiles p where p.id = u.id)
           order by u.created_at
  loop
    insert into public.perfiles (id, usuario, nombre, es_admin, perm_mercaderia, perm_compras,
                                 perm_ventas, perm_cobros, perm_anular)
    select r.id, u, coalesce(nullif(trim(r.raw_user_meta_data->>'nombre'), ''), initcap(u)),
           a, a, a, a, a, a
    from (select case when exists (select 1 from public.perfiles where usuario = b.base)
                      then b.base || '_' || left(r.id::text, 4) else b.base end as u,
                 not exists (select 1 from public.perfiles) as a
          from (select lower(coalesce(nullif(split_part(r.email, '@', 1), ''), 'usuario_' || left(r.id::text, 8))) as base) b) x;
  end loop;
end $$;

create or replace function public.es_personal() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and activo)
$$;

create or replace function public.tiene_permiso(p text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select activo and (es_admin or case p
      when 'mercaderia' then perm_mercaderia
      when 'compras'    then perm_compras
      when 'ventas'     then perm_ventas
      when 'cobros'     then perm_cobros
      when 'anular'     then perm_anular
      else false end)
    from public.perfiles where id = auth.uid()), false)
$$;

create or replace function public.exigir(p text) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_nombres constant jsonb := '{"mercaderia":"cargar mercadería","compras":"registrar compras",
    "ventas":"registrar ventas","cobros":"registrar cobros","anular":"anular operaciones",
    "admin":"administrar usuarios"}';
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

-- ---------------------------------------------------------------------
-- 2. Catálogo: categorías, marcas, modelos, colores y variantes
-- ---------------------------------------------------------------------
create table if not exists public.categorias (
  id          smallint primary key,
  nombre      text not null unique,
  unidad      text not null check (unidad in ('par', 'unidad')),  -- calzado por par, remeras por unidad
  usa_escalas boolean not null default false,                     -- talles EUR / BR / UK / US
  prefijo     text not null unique check (prefijo ~ '^[A-Z]{3}$'),
  orden       smallint not null default 0
);
insert into public.categorias (id, nombre, unidad, usa_escalas, prefijo, orden) values
  (1, 'Botines',    'par',    true,  'BOT', 1),
  (2, 'Championes', 'par',    true,  'CHA', 2),
  (3, 'Remeras',    'unidad', false, 'REM', 3),
  (4, 'Accesorios', 'unidad', false, 'ACC', 4)
on conflict (id) do nothing;

create table if not exists public.marcas (
  id        int generated always as identity primary key,
  nombre    text not null check (length(trim(nombre)) > 0),
  creado_en timestamptz not null default now()
);
create unique index if not exists marcas_nombre_unico on public.marcas (lower(nombre));
insert into public.marcas (nombre)
select n from unnest(array['Nike', 'Adidas', 'Puma', 'Lotto', 'Joma', 'Munich', 'Umbro']) n
where not exists (select 1 from public.marcas m where lower(m.nombre) = lower(n));

create sequence if not exists public.modelo_numero_seq;
create table if not exists public.modelos (
  id              uuid primary key,
  numero          int not null unique default nextval('public.modelo_numero_seq'),
  categoria_id    smallint not null references public.categorias,
  marca_id        int references public.marcas,
  nombre          text not null check (length(trim(nombre)) > 0),
  descripcion     text,
  precio          bigint not null check (precio >= 0),             -- guaraníes
  activo          boolean not null default true,
  creado_por      uuid not null references public.perfiles,
  creado_en       timestamptz not null default now(),
  actualizado_por uuid references public.perfiles,
  actualizado_en  timestamptz
);

create table if not exists public.colores (
  id        uuid primary key,
  modelo_id uuid not null references public.modelos,
  numero    smallint not null,                 -- 1, 2, 3… dentro del modelo (parte del código)
  nombre    text not null check (length(trim(nombre)) > 0),
  fotos     text[] not null default '{}',      -- rutas en el bucket "productos"; la primera es la principal
  activo    boolean not null default true,
  unique (modelo_id, numero)
);
create unique index if not exists colores_nombre_unico on public.colores (modelo_id, lower(nombre));

create table if not exists public.variantes (
  id           uuid primary key,
  modelo_id    uuid not null references public.modelos,
  color_id     uuid not null references public.colores,
  talle        text not null check (length(trim(talle)) > 0),   -- talle con el que se vende en el local
  talle_eur    text, talle_br text, talle_uk text, talle_us text, -- según la etiqueta del fabricante
  codigo       text not null unique,                             -- generado: BOT-0001-01-42
  precio       bigint check (precio >= 0),                       -- solo si difiere del precio del modelo
  stock_minimo int not null default 0 check (stock_minimo >= 0),
  fisico       int not null default 0 check (fisico >= 0),       -- unidades en el local
  reservado    int not null default 0 check (reservado >= 0),    -- comprometidas en reservas (etapa 3)
  activo       boolean not null default true,
  creado_en    timestamptz not null default now(),
  constraint reservado_no_supera_fisico check (reservado <= fisico)
);
create unique index if not exists variantes_talle_unico on public.variantes (color_id, lower(trim(talle)));
create index if not exists variantes_modelo on public.variantes (modelo_id);

-- Orden natural de talles: 38 < 39 < 40.5 < 41 … y XS < S < M < L < XL
create or replace function public.orden_talle(t text) returns numeric
language sql immutable as $$
  select case
    when t ~ '^\s*[0-9]+([.,][0-9]+)?\s*$' then replace(trim(t), ',', '.')::numeric
    else 1000 + coalesce(array_position(array['XXS','XS','S','M','L','XL','XXL','XXXL'], upper(trim(t))), 50)
  end
$$;

-- ---------------------------------------------------------------------
-- 3. Proveedores, compras (entradas) y movimientos de stock
-- ---------------------------------------------------------------------
create table if not exists public.proveedores (
  id         uuid primary key,
  nombre     text not null check (length(trim(nombre)) > 0),
  telefono   text,
  notas      text,
  activo     boolean not null default true,
  creado_por uuid not null references public.perfiles,
  creado_en  timestamptz not null default now()
);
create unique index if not exists proveedores_nombre_unico on public.proveedores (lower(trim(nombre)));

create sequence if not exists public.compra_numero_seq;
create table if not exists public.compras (
  id               uuid primary key,                    -- lo genera el equipo (evita duplicados al reintentar)
  numero           int not null unique default nextval('public.compra_numero_seq'),
  fecha            date not null,                       -- fecha de recepción
  proveedor_id     uuid references public.proveedores,  -- opcional
  nota             text,
  creado_por       uuid not null references public.perfiles,
  creado_en        timestamptz not null default now(),
  anulada_en       timestamptz,
  anulada_por      uuid references public.perfiles,
  motivo_anulacion text,
  constraint anulacion_completa check (
    (anulada_en is null and anulada_por is null and motivo_anulacion is null) or
    (anulada_en is not null and anulada_por is not null and length(trim(motivo_anulacion)) > 0))
);

create table if not exists public.compra_items (
  compra_id      uuid not null references public.compras,
  variante_id    uuid not null references public.variantes,
  cantidad       int not null check (cantidad > 0),
  costo_unitario bigint check (costo_unitario >= 0),
  primary key (compra_id, variante_id)
);

-- Historial: cada cambio de stock queda registrado con quién, cuándo y el resultado.
create table if not exists public.movimientos (
  id                   uuid primary key default gen_random_uuid(),
  variante_id          uuid not null references public.variantes,
  tipo                 text not null check (tipo in ('entrada', 'anulacion_entrada', 'ajuste', 'reserva',
                         'liberacion', 'entrega', 'venta_mostrador', 'anulacion_venta')),
  d_fisico             int not null default 0,
  d_reservado          int not null default 0,
  fisico_resultante    int not null,
  reservado_resultante int not null,
  compra_id            uuid references public.compras,
  nota                 text,
  creado_por           uuid not null references public.perfiles,
  creado_en            timestamptz not null default now()
);
create index if not exists movimientos_variante on public.movimientos (variante_id, creado_en desc);

-- ---------------------------------------------------------------------
-- 4. Seguridad: el personal activo puede leer; nadie escribe directo en las tablas.
--    Todo cambio pasa por las funciones de abajo, que revisan permisos y reglas.
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['perfiles', 'categorias', 'marcas', 'modelos', 'colores', 'variantes',
                           'proveedores', 'compras', 'compra_items', 'movimientos']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "personal lee" on public.%I', t);
    execute format('create policy "personal lee" on public.%I for select to authenticated using (public.es_personal())', t);
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', t);
    execute format('revoke all on public.%I from anon', t);
    -- lectura explícita: funciona aunque el proyecto no exponga solas las tablas nuevas a la API
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 5. Vistas para la app (respetan los permisos de quien consulta)
-- ---------------------------------------------------------------------
drop view if exists public.v_inventario cascade;
create view public.v_inventario with (security_invoker = true) as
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
       public.orden_talle(v.talle) as orden
from public.variantes v
join public.colores c on c.id = v.color_id
join public.modelos m on m.id = v.modelo_id
join public.categorias cat on cat.id = m.categoria_id
left join public.marcas ma on ma.id = m.marca_id;

drop view if exists public.v_catalogo cascade;
create view public.v_catalogo with (security_invoker = true) as
select c.id as color_id, m.id as modelo_id, m.numero, m.nombre, ma.nombre as marca,
       cat.id as categoria_id, cat.nombre as categoria, cat.unidad,
       c.nombre as color, c.fotos, c.fotos[1] as foto, m.precio,
       coalesce(sum(v.fisico) filter (where v.activo), 0)::int as fisico,
       coalesce(sum(v.fisico - v.reservado) filter (where v.activo), 0)::int as disponible,
       count(v.id) filter (where v.activo)::int as variantes,
       coalesce(array_agg(v.talle order by public.orden_talle(v.talle))
                filter (where v.activo and v.fisico - v.reservado > 0), '{}') as talles_disponibles,
       (m.activo and c.activo) as activo, m.creado_en
from public.colores c
join public.modelos m on m.id = c.modelo_id
join public.categorias cat on cat.id = m.categoria_id
left join public.marcas ma on ma.id = m.marca_id
left join public.variantes v on v.color_id = c.id
group by c.id, m.id, ma.nombre, cat.id;

drop view if exists public.v_compras cascade;
create view public.v_compras with (security_invoker = true) as
select co.id, co.numero, co.fecha, co.proveedor_id, pr.nombre as proveedor, co.nota, co.creado_en,
       pe.nombre as registrado_por, co.anulada_en, pa.nombre as anulada_por, co.motivo_anulacion,
       coalesce(i.unidades, 0)::int as unidades, coalesce(i.items, 0)::int as items, i.costo_total
from public.compras co
left join public.proveedores pr on pr.id = co.proveedor_id
join public.perfiles pe on pe.id = co.creado_por
left join public.perfiles pa on pa.id = co.anulada_por
left join lateral (select sum(cantidad) as unidades, count(*) as items,
                          sum(cantidad * costo_unitario) as costo_total
                   from public.compra_items where compra_id = co.id) i on true;

drop view if exists public.v_movimientos cascade;
create view public.v_movimientos with (security_invoker = true) as
select mo.id, mo.variante_id, v.codigo, mo.tipo, mo.d_fisico, mo.d_reservado,
       mo.fisico_resultante, mo.reservado_resultante, mo.nota, mo.creado_en,
       pe.nombre as usuario, mo.compra_id, co.numero as compra_numero
from public.movimientos mo
join public.variantes v on v.id = mo.variante_id
join public.perfiles pe on pe.id = mo.creado_por
left join public.compras co on co.id = mo.compra_id;

drop view if exists public.v_proveedores cascade;
create view public.v_proveedores with (security_invoker = true) as
select pr.id, pr.nombre, pr.telefono, pr.notas, pr.activo, pr.creado_en,
       count(co.id) filter (where co.anulada_en is null)::int as compras,
       max(co.fecha) filter (where co.anulada_en is null) as ultima_compra
from public.proveedores pr
left join public.compras co on co.proveedor_id = pr.id
group by pr.id;

-- Todas las anulaciones con responsable, fecha y motivo (en la etapa 3 se suman ventas y cobros).
drop view if exists public.v_anulaciones cascade;
create view public.v_anulaciones with (security_invoker = true) as
select 'entrada'::text as tipo, co.id,
       'Entrada E-' || lpad(co.numero::text, 4, '0') as referencia,
       co.anulada_en as fecha, pa.nombre as responsable, co.motivo_anulacion as motivo
from public.compras co
join public.perfiles pa on pa.id = co.anulada_por
where co.anulada_en is not null;

grant usage on schema public to authenticated;
do $$
declare v text;
begin
  foreach v in array array['v_inventario', 'v_catalogo', 'v_compras', 'v_movimientos', 'v_proveedores', 'v_anulaciones']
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
            'con_historial', exists (select 1 from public.movimientos mo where mo.variante_id = v.id))
            order by public.orden_talle(v.talle), v.talle)
          from public.variantes v where v.color_id = c.id), '[]'::jsonb))
        order by c.numero)
      from public.colores c where c.modelo_id = m.id), '[]'::jsonb))
  from public.modelos m
  join public.categorias cat on cat.id = m.categoria_id
  left join public.marcas ma on ma.id = m.marca_id
  join public.perfiles pe on pe.id = m.creado_por
  where m.id = (p->>'id')::uuid
$$;

create or replace function public.detalle_compra(p jsonb) returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  select to_jsonb(vc) || jsonb_build_object('items', coalesce((
    select jsonb_agg(jsonb_build_object(
      'variante_id', i.variante_id, 'cantidad', i.cantidad, 'costo_unitario', i.costo_unitario,
      'codigo', iv.codigo, 'modelo', iv.modelo, 'marca', iv.marca, 'color', iv.color,
      'talle', iv.talle, 'unidad', iv.unidad, 'foto', iv.foto, 'disponible', iv.disponible)
      order by iv.modelo, iv.color, iv.orden)
    from public.compra_items i join public.v_inventario iv on iv.id = i.variante_id
    where i.compra_id = vc.id), '[]'::jsonb))
  from public.v_compras vc where vc.id = (p->>'id')::uuid
$$;

create or replace function public.resumen_inicio(p jsonb default '{}') returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  with hoy as (select (now() at time zone 'America/Asuncion')::date as d)
  select jsonb_build_object(
    'pares',       (select coalesce(sum(fisico), 0) from public.v_inventario where activo and unidad = 'par'),
    'unidades',    (select coalesce(sum(fisico), 0) from public.v_inventario where activo and unidad = 'unidad'),
    'reservados',  (select coalesce(sum(reservado), 0) from public.v_inventario where activo),
    'modelos',     (select count(*) from public.modelos where activo),
    'alertas_total', (select count(*) from public.v_inventario
                      where activo and stock_minimo > 0 and disponible < stock_minimo),
    'alertas', coalesce((select jsonb_agg(x) from (
        select id, codigo, modelo, marca, color, talle, unidad, foto, disponible, stock_minimo, estado
        from public.v_inventario
        where activo and stock_minimo > 0 and disponible < stock_minimo
        order by disponible - stock_minimo, modelo, orden limit 8) x), '[]'::jsonb),
    'entradas_hoy', (select count(*) from public.compras, hoy where fecha = hoy.d and anulada_en is null),
    'unidades_hoy', (select coalesce(sum(i.cantidad), 0) from public.compras c
                     join public.compra_items i on i.compra_id = c.id, hoy
                     where c.fecha = hoy.d and c.anulada_en is null),
    'ultimas_entradas', coalesce((select jsonb_agg(x) from (
        select id, numero, fecha, proveedor, unidades, registrado_por, creado_en
        from public.v_compras where anulada_en is null order by creado_en desc limit 5) x), '[]'::jsonb),
    'anulaciones', coalesce((select jsonb_agg(x) from (
        select * from public.v_anulaciones order by fecha desc limit 5) x), '[]'::jsonb)
  )
$$;

-- ---------------------------------------------------------------------
-- 7. Funciones de escritura (revisan permisos; se pueden reintentar sin duplicar)
-- ---------------------------------------------------------------------

-- Crea o actualiza un producto con sus colores y variantes.
-- Cada variante nueva recibe un código único: PREFIJO-MODELO-COLOR-TALLE (ej. BOT-0007-02-42).
-- Los códigos no cambian nunca, aunque después se edite el producto.
create or replace function public.guardar_modelo(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid    uuid := public.exigir('mercaderia');
  v_id     uuid := nullif(p->>'id', '')::uuid;
  v_cat    public.categorias;
  v_marca  int;
  v_modelo public.modelos;
  c jsonb; v jsonb;
  v_color  public.colores;
  v_cid    uuid; v_vid uuid; v_num smallint; v_talle text; v_ex public.variantes;
begin
  if v_id is null then raise exception 'Falta el identificador del producto.'; end if;
  if nullif(trim(p->>'nombre'), '') is null then raise exception 'Escribí el nombre del producto.'; end if;
  if coalesce((p->>'precio')::bigint, -1) < 0 then raise exception 'Escribí un precio válido en guaraníes.'; end if;
  select * into v_cat from public.categorias where id = (p->>'categoria_id')::smallint;
  if not found then raise exception 'Elegí una categoría.'; end if;
  if jsonb_array_length(coalesce(p->'colores', '[]')) = 0 then raise exception 'Agregá al menos un color.'; end if;

  if nullif(trim(p->>'marca'), '') is not null then
    select id into v_marca from public.marcas where lower(nombre) = lower(trim(p->>'marca'));
    if v_marca is null then
      insert into public.marcas (nombre) values (trim(p->>'marca')) returning id into v_marca;
    end if;
  end if;

  select * into v_modelo from public.modelos where id = v_id for update;
  if not found then
    insert into public.modelos (id, categoria_id, marca_id, nombre, descripcion, precio, activo, creado_por)
    values (v_id, v_cat.id, v_marca, trim(p->>'nombre'), nullif(trim(p->>'descripcion'), ''),
            (p->>'precio')::bigint, coalesce((p->>'activo')::boolean, true), v_uid)
    returning * into v_modelo;
  else
    update public.modelos set categoria_id = v_cat.id, marca_id = v_marca, nombre = trim(p->>'nombre'),
      descripcion = nullif(trim(p->>'descripcion'), ''), precio = (p->>'precio')::bigint,
      activo = coalesce((p->>'activo')::boolean, activo), actualizado_por = v_uid, actualizado_en = now()
    where id = v_id returning * into v_modelo;
  end if;

  for c in select * from jsonb_array_elements(p->'colores') loop
    v_cid := nullif(c->>'id', '')::uuid;
    if v_cid is null then raise exception 'Falta el identificador de un color.'; end if;
    if nullif(trim(c->>'nombre'), '') is null then raise exception 'Cada color necesita un nombre.'; end if;
    select * into v_color from public.colores where id = v_cid;
    if not found then
      select coalesce(max(numero), 0) + 1 into v_num from public.colores where modelo_id = v_id;
      insert into public.colores (id, modelo_id, numero, nombre, fotos, activo)
      values (v_cid, v_id, v_num, trim(c->>'nombre'),
              coalesce(array(select jsonb_array_elements_text(c->'fotos')), '{}'),
              coalesce((c->>'activo')::boolean, true))
      returning * into v_color;
    else
      if v_color.modelo_id <> v_id then raise exception 'El color no pertenece a este producto.'; end if;
      update public.colores set nombre = trim(c->>'nombre'),
        fotos = coalesce(array(select jsonb_array_elements_text(c->'fotos')), '{}'),
        activo = coalesce((c->>'activo')::boolean, activo)
      where id = v_cid returning * into v_color;
    end if;

    for v in select * from jsonb_array_elements(coalesce(c->'variantes', '[]')) loop
      v_vid := nullif(v->>'id', '')::uuid;
      v_talle := trim(coalesce(v->>'talle', ''));
      if v_vid is null then raise exception 'Falta el identificador de una variante.'; end if;
      select * into v_ex from public.variantes where id = v_vid;
      if not found then
        if v_talle = '' then raise exception 'Cada talle necesita un valor.'; end if;
        if exists (select 1 from public.variantes where color_id = v_cid and lower(trim(talle)) = lower(v_talle)) then
          raise exception 'El talle % ya existe en el color %.', v_talle, v_color.nombre;
        end if;
        insert into public.variantes (id, modelo_id, color_id, talle, talle_eur, talle_br, talle_uk, talle_us,
                                      codigo, precio, stock_minimo, activo)
        values (v_vid, v_id, v_cid, v_talle,
                case when v_cat.usa_escalas then nullif(trim(v->>'talle_eur'), '') end,
                case when v_cat.usa_escalas then nullif(trim(v->>'talle_br'), '') end,
                case when v_cat.usa_escalas then nullif(trim(v->>'talle_uk'), '') end,
                case when v_cat.usa_escalas then nullif(trim(v->>'talle_us'), '') end,
                v_cat.prefijo || '-' || lpad(v_modelo.numero::text, 4, '0') || '-' ||
                  lpad(v_color.numero::text, 2, '0') || '-' ||
                  coalesce(nullif(regexp_replace(upper(replace(v_talle, ',', '.')), '[^A-Z0-9.]', '', 'g'), ''), 'U'),
                nullif(v->>'precio', '')::bigint, greatest(coalesce((v->>'stock_minimo')::int, 0), 0),
                coalesce((v->>'activo')::boolean, true));
      else
        if v_ex.color_id <> v_cid then raise exception 'La variante % no pertenece a este color.', v_ex.codigo; end if;
        -- el talle de una variante existente no cambia (el código ya está impreso/usado)
        update public.variantes set
          talle_eur = case when v_cat.usa_escalas then nullif(trim(v->>'talle_eur'), '') end,
          talle_br  = case when v_cat.usa_escalas then nullif(trim(v->>'talle_br'), '') end,
          talle_uk  = case when v_cat.usa_escalas then nullif(trim(v->>'talle_uk'), '') end,
          talle_us  = case when v_cat.usa_escalas then nullif(trim(v->>'talle_us'), '') end,
          precio = nullif(v->>'precio', '')::bigint,
          stock_minimo = greatest(coalesce((v->>'stock_minimo')::int, stock_minimo), 0),
          activo = coalesce((v->>'activo')::boolean, activo)
        where id = v_vid;
      end if;
    end loop;
  end loop;

  return public.detalle_modelo(jsonb_build_object('id', v_id));
end $$;

-- Crea o actualiza un proveedor. Si ya existe uno con el mismo nombre, devuelve ese (no se duplica).
create or replace function public.guardar_proveedor(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.exigir('compras');
  v_id  uuid := nullif(p->>'id', '')::uuid;
  v_otro uuid;
begin
  if v_id is null then raise exception 'Falta el identificador del proveedor.'; end if;
  if nullif(trim(p->>'nombre'), '') is null then raise exception 'Escribí el nombre del proveedor.'; end if;
  select id into v_otro from public.proveedores where lower(trim(nombre)) = lower(trim(p->>'nombre')) and id <> v_id;
  if exists (select 1 from public.proveedores where id = v_id) then
    if v_otro is not null then raise exception 'Ya existe otro proveedor llamado %.', trim(p->>'nombre'); end if;
    update public.proveedores set nombre = trim(p->>'nombre'), telefono = nullif(trim(p->>'telefono'), ''),
      notas = nullif(trim(p->>'notas'), ''), activo = coalesce((p->>'activo')::boolean, activo)
    where id = v_id;
  elsif v_otro is not null then
    v_id := v_otro;
  else
    insert into public.proveedores (id, nombre, telefono, notas, creado_por)
    values (v_id, trim(p->>'nombre'), nullif(trim(p->>'telefono'), ''), nullif(trim(p->>'notas'), ''), v_uid);
  end if;
  return (select to_jsonb(x) from public.v_proveedores x where x.id = v_id);
end $$;

-- Registra una entrada de mercadería. El proveedor es opcional: se puede elegir uno existente
-- o crearlo en el momento. Suma el stock físico de cada variante y deja el movimiento en el historial.
create or replace function public.registrar_compra(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid  uuid := public.exigir('compras');
  v_id   uuid := nullif(p->>'id', '')::uuid;
  v_prov uuid := nullif(p->>'proveedor_id', '')::uuid;
  v_fecha date := coalesce(nullif(p->>'fecha', '')::date, (now() at time zone 'America/Asuncion')::date);
  it record; v_var public.variantes;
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

  insert into public.compras (id, fecha, proveedor_id, nota, creado_por)
  values (v_id, v_fecha, v_prov, nullif(trim(p->>'nota'), ''), v_uid);

  for it in
    select (x->>'variante_id')::uuid as variante_id, sum((x->>'cantidad')::int) as cantidad,
           max(nullif(x->>'costo_unitario', '')::bigint) as costo
    from jsonb_array_elements(p->'items') x group by 1
  loop
    if it.cantidad is null or it.cantidad <= 0 then raise exception 'Las cantidades deben ser mayores a cero.'; end if;
    select * into v_var from public.variantes where id = it.variante_id for update;
    if not found then raise exception 'Un artículo de la entrada no existe.'; end if;
    insert into public.compra_items (compra_id, variante_id, cantidad, costo_unitario)
    values (v_id, it.variante_id, it.cantidad, it.costo);
    update public.variantes set fisico = fisico + it.cantidad where id = it.variante_id returning * into v_var;
    insert into public.movimientos (variante_id, tipo, d_fisico, fisico_resultante, reservado_resultante,
                                    compra_id, creado_por)
    values (it.variante_id, 'entrada', it.cantidad, v_var.fisico, v_var.reservado, v_id, v_uid);
  end loop;

  return public.detalle_compra(jsonb_build_object('id', v_id));
end $$;

-- Anula una entrada: exige motivo, deja registrado quién y cuándo, y descuenta el stock que había sumado.
-- No se puede si esas unidades ya se vendieron o están reservadas.
create or replace function public.anular_compra(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.exigir('anular');
  v_id  uuid := nullif(p->>'id', '')::uuid;
  v_motivo text := nullif(trim(p->>'motivo'), '');
  v_co public.compras; it record; v_var public.variantes;
begin
  select * into v_co from public.compras where id = v_id for update;
  if not found then raise exception 'La entrada no existe.'; end if;
  if v_co.anulada_en is not null then
    return public.detalle_compra(jsonb_build_object('id', v_id));   -- ya estaba anulada (reintento)
  end if;
  if v_motivo is null or length(v_motivo) < 4 then raise exception 'Escribí el motivo de la anulación.'; end if;

  for it in select * from public.compra_items where compra_id = v_id loop
    select * into v_var from public.variantes where id = it.variante_id for update;
    if v_var.fisico - v_var.reservado < it.cantidad then
      raise exception 'No se puede anular: de % solo quedan % disponibles y la entrada sumó %.',
        v_var.codigo, v_var.fisico - v_var.reservado, it.cantidad;
    end if;
    update public.variantes set fisico = fisico - it.cantidad where id = it.variante_id returning * into v_var;
    insert into public.movimientos (variante_id, tipo, d_fisico, fisico_resultante, reservado_resultante,
                                    compra_id, nota, creado_por)
    values (it.variante_id, 'anulacion_entrada', -it.cantidad, v_var.fisico, v_var.reservado, v_id, v_motivo, v_uid);
  end loop;

  update public.compras set anulada_en = now(), anulada_por = v_uid, motivo_anulacion = v_motivo where id = v_id;
  return public.detalle_compra(jsonb_build_object('id', v_id));
end $$;

-- Administración: cambia nombre, permisos o estado de un usuario (solo administradores).
create or replace function public.admin_guardar_perfil(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := public.exigir('admin');
  v_id  uuid := nullif(p->>'id', '')::uuid;
begin
  if not exists (select 1 from public.perfiles where id = v_id) then raise exception 'El usuario no existe.'; end if;
  if v_id = v_uid and (coalesce((p->>'es_admin')::boolean, true) = false or coalesce((p->>'activo')::boolean, true) = false) then
    raise exception 'No podés quitarte el acceso de administrador a vos mismo.';
  end if;
  update public.perfiles set
    nombre          = coalesce(nullif(trim(p->>'nombre'), ''), nombre),
    es_admin        = coalesce((p->>'es_admin')::boolean, es_admin),
    perm_mercaderia = coalesce((p->>'perm_mercaderia')::boolean, perm_mercaderia),
    perm_compras    = coalesce((p->>'perm_compras')::boolean, perm_compras),
    perm_ventas     = coalesce((p->>'perm_ventas')::boolean, perm_ventas),
    perm_cobros     = coalesce((p->>'perm_cobros')::boolean, perm_cobros),
    perm_anular     = coalesce((p->>'perm_anular')::boolean, perm_anular),
    activo          = coalesce((p->>'activo')::boolean, activo)
  where id = v_id;
  return (select to_jsonb(x) from public.perfiles x where x.id = v_id);
end $$;

-- Contraseñas: los usuarios usan correos internos (@fbstore.local) que no reciben mails,
-- así que el cambio y el blanqueo se hacen desde la app.
create or replace function public.cambiar_mi_clave(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid   uuid := auth.uid();
  v_nueva text := coalesce(p->>'nueva', '');
begin
  if not public.es_personal() then
    raise exception 'Tu usuario no tiene acceso al sistema.' using errcode = '42501';
  end if;
  if length(v_nueva) < 6 then raise exception 'La contraseña nueva debe tener al menos 6 caracteres.'; end if;
  if not exists (select 1 from auth.users
                 where id = v_uid
                   and encrypted_password = extensions.crypt(coalesce(p->>'actual', ''), encrypted_password)) then
    raise exception 'La contraseña actual no es correcta.';
  end if;
  update auth.users set encrypted_password = extensions.crypt(v_nueva, extensions.gen_salt('bf', 10)), updated_at = now()
  where id = v_uid;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_cambiar_clave(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid   uuid := public.exigir('admin');
  v_id    uuid := nullif(p->>'id', '')::uuid;
  v_clave text := coalesce(p->>'clave', '');
begin
  if length(v_clave) < 6 then raise exception 'La contraseña debe tener al menos 6 caracteres.'; end if;
  if not exists (select 1 from public.perfiles where id = v_id) then raise exception 'El usuario no existe.'; end if;
  update auth.users set encrypted_password = extensions.crypt(v_clave, extensions.gen_salt('bf', 10)), updated_at = now()
  where id = v_id;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------
-- Registro de errores: la app anota acá lo que falla (pantalla, equipo, versión),
-- sin datos de clientes. Solo el administrador lo ve, desde Soporte.
-- ---------------------------------------------------------------------
create table if not exists public.errores (
  id         bigint generated always as identity primary key,
  creado_en  timestamptz not null default now(),
  usuario_id uuid references public.perfiles(id),
  pantalla   text,
  mensaje    text not null,
  detalle    text,
  equipo     text,
  version    text
);
alter table public.errores enable row level security;
drop policy if exists "admin lee errores" on public.errores;
create policy "admin lee errores" on public.errores for select to authenticated
  using (exists (select 1 from public.perfiles where id = auth.uid() and activo and es_admin));
revoke all on public.errores from anon, authenticated;
grant select on public.errores to authenticated;

create or replace function public.registrar_error(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.es_personal() then return jsonb_build_object('ok', false); end if;
  -- si algo falla en bucle, no se llena la base: hasta 30 por persona por hora
  if (select count(*) from public.errores where usuario_id = v_uid and creado_en > now() - interval '1 hour') >= 30 then
    return jsonb_build_object('ok', false);
  end if;
  insert into public.errores (usuario_id, pantalla, mensaje, detalle, equipo, version)
  values (v_uid, left(p->>'pantalla', 200), left(coalesce(nullif(p->>'mensaje', ''), '(sin mensaje)'), 500),
          left(p->>'detalle', 3000), left(p->>'equipo', 300), left(p->>'version', 20));
  delete from public.errores where creado_en < now() - interval '90 days';
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_vaciar_errores(p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := public.exigir('admin'); n int;
begin
  -- Supabase no deja borrar sin WHERE ("DELETE requires a WHERE clause"), aunque sea a propósito
  delete from public.errores where true; get diagnostics n = row_count;
  return jsonb_build_object('borrados', n);
end $$;

-- ---------------------------------------------------------------------
-- Prueba de fluidez (catálogo e inventario): se recorre la pantalla 30 segundos
-- y se anota el equipo, la frecuencia de la pantalla y los cuadros perdidos (objetivo: 5 % o menos).
-- ---------------------------------------------------------------------
create table if not exists public.pruebas_fluidez (
  id           bigint generated always as identity primary key,
  creado_en    timestamptz not null default now(),
  usuario_id   uuid references public.perfiles(id),
  pantalla     text not null,
  equipo       text,
  hz           int,
  hz_medida    numeric(6, 1),
  segundos     numeric(6, 1),
  esperados    int,
  perdidos     int,
  porcentaje   numeric(5, 1),
  pausas       int,
  pausa_max_ms int,
  aprobado     boolean
);
alter table public.pruebas_fluidez enable row level security;
drop policy if exists "admin lee pruebas" on public.pruebas_fluidez;
create policy "admin lee pruebas" on public.pruebas_fluidez for select to authenticated
  using (exists (select 1 from public.perfiles where id = auth.uid() and activo and es_admin));
revoke all on public.pruebas_fluidez from anon, authenticated;
grant select on public.pruebas_fluidez to authenticated;

create or replace function public.registrar_prueba_fluidez(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); r public.pruebas_fluidez;
begin
  if v_uid is null or not public.es_personal() then
    raise exception using errcode = '42501', message = 'Tu sesión no es válida. Volvé a ingresar.';
  end if;
  insert into public.pruebas_fluidez (usuario_id, pantalla, equipo, hz, hz_medida, segundos, esperados, perdidos,
                                      porcentaje, pausas, pausa_max_ms, aprobado)
  values (v_uid, left(coalesce(p->>'pantalla', '?'), 40), left(p->>'equipo', 300), (p->>'hz')::int, (p->>'hz_medida')::numeric,
          (p->>'segundos')::numeric, (p->>'esperados')::int, (p->>'perdidos')::int, (p->>'porcentaje')::numeric,
          (p->>'pausas')::int, (p->>'pausa_max_ms')::int, (p->>'aprobado')::boolean)
  returning * into r;
  return to_jsonb(r);
end $$;

-- Solo el personal con sesión puede llamar a las funciones.
do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc
           where pronamespace = 'public'::regnamespace
             and proname in ('al_crear_usuario', 'es_personal', 'tiene_permiso', 'exigir', 'orden_talle',
                             'detalle_modelo', 'detalle_compra', 'resumen_inicio', 'guardar_modelo',
                             'guardar_proveedor', 'registrar_compra', 'anular_compra', 'admin_guardar_perfil',
                             'cambiar_mi_clave', 'admin_cambiar_clave', 'registrar_error', 'admin_vaciar_errores',
                             'registrar_prueba_fluidez')
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  revoke all on function public.al_crear_usuario() from authenticated;
end $$;

-- ---------------------------------------------------------------------
-- 8. Fotos de productos (bucket "productos")
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('productos', 'productos', true, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "fotos de productos: subir" on storage.objects;
create policy "fotos de productos: subir" on storage.objects for insert to authenticated
  with check (bucket_id = 'productos' and public.tiene_permiso('mercaderia'));
drop policy if exists "fotos de productos: ver" on storage.objects;
create policy "fotos de productos: ver" on storage.objects for select to authenticated
  using (bucket_id = 'productos' and public.es_personal());
drop policy if exists "fotos de productos: borrar" on storage.objects;
create policy "fotos de productos: borrar" on storage.objects for delete to authenticated
  using (bucket_id = 'productos' and public.tiene_permiso('mercaderia'));

-- Listo. Ver el resultado en Table Editor: perfiles, modelos, variantes, compras…
