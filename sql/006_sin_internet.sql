-- =====================================================================
-- FB STORE PY · Sistema de gestión · Script 006 · Trabajo sin internet
-- · Lo que se carga sin internet (ventas, reservas, ventas a crédito,
--   clientes nuevos y entradas de mercadería) queda guardado en el
--   equipo y se sube solo al volver la conexión, con la hora en que se
--   hizo (así cae en la caja del día que corresponde) y sin duplicarse.
-- · Cada local elige su "caja sin internet": el único equipo que puede
--   vender mientras no hay conexión, para no vender dos veces el mismo
--   par desde dos celulares.
--
-- Se ejecuta DESPUÉS del 001 al 005. Se puede volver a ejecutar sin
-- perder datos.
-- =====================================================================

do $$
begin
  if to_regclass('public.ventas') is null then
    raise exception 'Primero corré el 005 (ventas). Este script va después: no se cambió nada.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. La hora de las cosas
--    Normalmente es la del momento. Al subir algo que se cargó sin
--    internet, es la hora en que se hizo en el equipo.
-- ---------------------------------------------------------------------
create or replace function public.ahora() returns timestamptz
language sql stable set search_path = pg_catalog, public as $$
  select coalesce(nullif(current_setting('fb.hora', true), '')::timestamptz, now())
$$;

create or replace function public.hoy_py() returns date
language sql stable set search_path = pg_catalog, public as $$ select (public.ahora() at time zone 'America/Asuncion')::date $$;

-- Las fechas que se ponen solas al guardar (venta, cobro, movimiento de stock, cliente…) usan esa hora.
do $$
declare c record;
begin
  for c in
    select col.table_name, col.column_name
    from information_schema.columns col
    join information_schema.tables t on t.table_schema = col.table_schema and t.table_name = col.table_name
    where col.table_schema = 'public' and t.table_type = 'BASE TABLE' and col.column_default = 'now()'
  loop
    execute format('alter table public.%I alter column %I set default public.ahora()', c.table_name, c.column_name);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 2. Lo que se subió después de cargarlo sin internet
-- ---------------------------------------------------------------------
create table if not exists public.subidas_sin_internet (
  id         uuid primary key,                       -- la operación (la genera el equipo)
  tipo       text not null,
  ref        uuid,                                   -- la venta, la entrada o el cliente
  hecha_en   timestamptz not null,                   -- cuándo se hizo en el equipo
  subida_en  timestamptz not null default transaction_timestamp(),
  usuario    uuid not null references public.perfiles,
  equipo     text,
  resultado  jsonb
);
alter table public.subidas_sin_internet enable row level security;
drop policy if exists "personal lee" on public.subidas_sin_internet;
create policy "personal lee" on public.subidas_sin_internet for select to authenticated using (public.es_personal());
revoke all on table public.subidas_sin_internet from anon, authenticated;
grant select on table public.subidas_sin_internet to authenticated;

-- ---------------------------------------------------------------------
-- 3. La caja sin internet de cada local
-- ---------------------------------------------------------------------
alter table public.locales add column if not exists caja_equipo text;          -- el equipo (lo identifica la app)
alter table public.locales add column if not exists caja_nombre text;          -- cómo se llama, ej. "Celular de Mamá"
alter table public.locales add column if not exists caja_desde  timestamptz;
alter table public.locales add column if not exists caja_por    uuid references public.perfiles;

create or replace function public.designar_caja(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid    uuid := public.exigir('ventas');
  v_local  smallint := nullif(p->>'local_id', '')::smallint;
  v_equipo text := nullif(trim(p->>'equipo'), '');
begin
  if v_local is null or not exists (select 1 from public.locales where id = v_local and activo) then
    raise exception 'Elegí el local.';
  end if;
  if coalesce((p->>'quitar')::boolean, false) then
    update public.locales set caja_equipo = null, caja_nombre = null, caja_desde = now(), caja_por = v_uid where id = v_local;
  else
    if v_equipo is null then raise exception 'Falta el identificador del equipo.'; end if;
    update public.locales
       set caja_equipo = v_equipo, caja_nombre = coalesce(nullif(trim(p->>'nombre'), ''), 'Equipo sin nombre'),
           caja_desde = now(), caja_por = v_uid
     where id = v_local;
  end if;
  return (select to_jsonb(l) from public.locales l where l.id = v_local);
end $$;

-- ---------------------------------------------------------------------
-- 4. Subir lo cargado sin internet
--    p = { op, tipo, datos, hecha_en, equipo }. Cada operación se sube
--    una sola vez: si se reintenta (se cortó en el medio), devuelve lo
--    que ya se guardó. Las funciones de siempre hacen las validaciones.
-- ---------------------------------------------------------------------
create or replace function public.sincronizar(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid   uuid := auth.uid();
  v_op    uuid := nullif(p->>'op', '')::uuid;
  v_tipo  text := p->>'tipo';
  v_datos jsonb := coalesce(p->'datos', '{}'::jsonb);
  v_ref   uuid := nullif(p->'datos'->>'id', '')::uuid;
  v_hora  timestamptz := nullif(p->>'hecha_en', '')::timestamptz;
  v_res   jsonb;
begin
  if v_uid is null or not public.es_personal() then
    raise exception using errcode = '42501', message = 'Tu sesión no es válida. Volvé a ingresar.';
  end if;
  if v_op is null then raise exception 'Falta el identificador de la operación.'; end if;
  select resultado into v_res from public.subidas_sin_internet where id = v_op;
  if found then return v_res; end if;                     -- ya se había subido

  -- la hora en que se hizo: nunca futura (relojes adelantados) ni de hace más de 30 días
  if v_hora is null or v_hora > now() then v_hora := now(); end if;
  if v_hora < now() - interval '30 days' then
    raise exception 'Esto se cargó hace más de 30 días y ya no se puede subir. Si hace falta, cargalo de nuevo.';
  end if;
  perform set_config('fb.hora', v_hora::text, true);

  if v_tipo = 'crear_venta' then
    v_res := public.crear_venta(v_datos);
    -- lo que la venta marca con la hora del momento pasa a la hora en que se hizo
    update public.ventas set entregada_en = v_hora where id = v_ref and entregada_en = now();
    update public.ventas set plan_definido_en = v_hora where id = v_ref and plan_definido_en = now();
  elsif v_tipo = 'guardar_cliente' then
    v_res := public.guardar_cliente(v_datos);
  elsif v_tipo = 'registrar_compra' then
    v_res := public.registrar_compra(v_datos);
  else
    raise exception 'No se reconoce la operación "%".', coalesce(v_tipo, '');
  end if;
  perform set_config('fb.hora', '', true);

  v_res := jsonb_build_object('id', v_res->'id', 'numero', v_res->'numero', 'nombre', v_res->'nombre');
  insert into public.subidas_sin_internet (id, tipo, ref, hecha_en, usuario, equipo, resultado)
  values (v_op, v_tipo, v_ref, v_hora, v_uid, nullif(trim(p->>'equipo'), ''), v_res)
  on conflict (id) do nothing;
  return v_res;
end $$;

-- ---------------------------------------------------------------------
-- 5. Permisos de las funciones
-- ---------------------------------------------------------------------
do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc
           where pronamespace = 'public'::regnamespace
             and proname in ('ahora', 'hoy_py', 'designar_caja', 'sincronizar')
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- Listo. Comprobación: las fechas automáticas usan la hora nueva.
select case when exists (
  select 1 from information_schema.columns col
  join information_schema.tables t on t.table_schema = col.table_schema and t.table_name = col.table_name
  where col.table_schema = 'public' and t.table_type = 'BASE TABLE' and col.column_default = 'now()')
  then 'Revisar: quedaron fechas con la hora vieja' else 'Trabajo sin internet listo' end as resultado;
