-- =====================================================================
-- FB STORE PY · Sistema de gestión · Script 003 · Categorías
-- · "Remeras" pasa a llamarse "Ropa" (remeras, camisetas y shorts).
-- · Accesorios: cintas coban y kinesiológica, rodilleras, canilleras,
--   guantes y coderas.
-- · Categoría nueva "Termos y guampas": termos, vasos, guampas y bombillas.
-- · Cada categoría guarda ejemplos (ayuda al cargar) y sus talles rápidos.
-- · Talle "Único" y medidas como "1,9 L" o "40 oz" con códigos prolijos.
--
-- Se ejecuta DESPUÉS del 001 y el 002. Se puede volver a ejecutar sin
-- perder datos. No cambia ningún código que ya exista.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Categorías
-- ---------------------------------------------------------------------
alter table public.categorias add column if not exists ejemplos text;
alter table public.categorias add column if not exists talles_rapidos text[];

update public.categorias set
  ejemplos = coalesce(ejemplos, 'Botines de fútbol: campo, futsal y society')
where id = 1;
update public.categorias set
  ejemplos = coalesce(ejemplos, 'Championes y zapatillas')
where id = 2;

-- Remeras → Ropa. Si todavía no hay prendas cargadas, los códigos nuevos
-- empiezan con ROP; si ya hay, siguen con REM para no mezclar dentro de un modelo.
update public.categorias set
  nombre = 'Ropa',
  ejemplos = 'Remeras, camisetas y shorts',
  talles_rapidos = coalesce(talles_rapidos, array['XS', 'S', 'M', 'L', 'XL', 'XXL'])
where id = 3 and nombre in ('Remeras', 'Ropa');
update public.categorias set prefijo = 'ROP'
where id = 3 and prefijo = 'REM'
  and not exists (select 1 from public.categorias where prefijo = 'ROP')
  and not exists (select 1 from public.variantes v join public.modelos m on m.id = v.modelo_id where m.categoria_id = 3);

update public.categorias set
  ejemplos = 'Cinta coban, cinta kinesiológica, rodilleras, canilleras, guantes y coderas',
  talles_rapidos = coalesce(talles_rapidos, array['Único', 'S', 'M', 'L', 'XL'])
where id = 4;

insert into public.categorias (id, nombre, unidad, usa_escalas, prefijo, orden, ejemplos, talles_rapidos)
values (5, 'Termos y guampas', 'unidad', false, 'TER', 5, 'Termos, vasos, guampas y bombillas para guampa', array['Único'])
on conflict (id) do update set ejemplos = excluded.ejemplos,
  talles_rapidos = coalesce(public.categorias.talles_rapidos, excluded.talles_rapidos);

-- ---------------------------------------------------------------------
-- 2. Código del talle: "Único" → U · "1,9 L" → 1.9L · "40 oz" → 40OZ · "39,5" → 39.5
-- ---------------------------------------------------------------------
create or replace function public.codigo_talle(t text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case when x in ('', 'UNICO', 'UNI') then 'U' else x end
  from (select regexp_replace(
                 upper(translate(replace(trim(coalesce(t, '')), ',', '.'), 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN')),
                 '[^A-Z0-9.]', '', 'g') as x) s
$$;
revoke all on function public.codigo_talle(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Guardar producto (igual que antes, con el código nuevo del talle)
-- ---------------------------------------------------------------------
-- Crea o actualiza un producto con sus colores y variantes.
-- Cada variante nueva recibe un código único: PREFIJO-MODELO-COLOR-TALLE (ej. BOT-0007-02-42).
-- Los códigos no cambian nunca, aunque después se edite el producto.
-- (003: el talle del código pasa por codigo_talle, así "Único" queda U y "1,9 L" queda 1.9L)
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
                  public.codigo_talle(v_talle),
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

revoke all on function public.guardar_modelo(jsonb) from public, anon;
grant execute on function public.guardar_modelo(jsonb) to authenticated;

-- Listo
select 'Categorías listas: ' || string_agg(nombre, ', ' order by orden) as resultado from public.categorias;
