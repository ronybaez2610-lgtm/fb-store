// Nuevo producto / editar producto: datos, colores con fotos y talles (con escalas EUR, BR, UK y US).
import { db, fotos } from '../api.js';
import { h, icono, campo, inputGs, uuid, aviso, vaciar, prepararFoto, confirmar, num } from '../ui.js';

const ROPA = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const UNIDADES = { l: 'L', lt: 'L', lts: 'L', litro: 'L', litros: 'L', ml: 'ml', cc: 'cc', oz: 'oz', cm: 'cm' };
const sinTilde = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

function rango(texto, calzado) {
  const t = texto.trim();
  if (calzado) {
    // "38-44" → 38…44 · "39,5-42" → de medio en medio · "39, 40,5, 41" → esos
    const c = t.replace(/(\d)[.,]5(?!\d)/g, '$1½');   // los medios talles no se confunden con la coma de la lista
    const n = s => parseFloat(s.replace('½', '.5'));
    const m = c.match(/^(\d+½?)\s*(?:-|a|al)\s*(\d+½?)$/i);
    if (m) {
      const a = n(m[1]), b = n(m[2]);
      const paso = (a % 1 || b % 1) ? 0.5 : 1, r = [];
      for (let x = Math.min(a, b); x <= Math.max(a, b) + 1e-9 && r.length < 40; x += paso) r.push(String(+x.toFixed(1)).replace('.', ','));
      return r;
    }
    return c.split(/[\s,;/]+/).map(s => s.trim().toUpperCase().replace('½', ',5')).filter(Boolean);
  }
  // Ropa, accesorios, termos: "S M L" · "S-XL" · "4-12" · "Único" · "1,9 L, 40 oz, 500 ml"
  const m = t.match(/^(\w+)\s*(?:-|a|al)\s*(\w+)$/i);
  if (m) {
    const a = m[1].toUpperCase(), b = m[2].toUpperCase(), i = ROPA.indexOf(a), j = ROPA.indexOf(b);
    if (i >= 0 && j >= 0) return ROPA.slice(Math.min(i, j), Math.max(i, j) + 1);
    if (/^\d+$/.test(a) && /^\d+$/.test(b)) {
      const r = [];
      for (let x = Math.min(+a, +b); x <= Math.max(+a, +b) && r.length < 40; x++) r.push(String(x));
      return r;
    }
  }
  const r = [];
  for (const x of t.matchAll(/(\d+(?:[.,]\d+)?)\s*(litros?|lts?|ml|cc|oz|cm|l)(?![a-z])|([^\s,;/]+)/gi)) {
    if (x[1]) r.push(`${x[1].replace('.', ',')} ${UNIDADES[x[2].toLowerCase()]}`);
    else r.push(sinTilde(x[3]).toLowerCase() === 'unico' ? 'Único' : x[3].toUpperCase());
  }
  return r;
}

export default async function productoForm({ params, ir }) {
  const editando = params[0] || null;
  const [categorias, marcas, actual] = await Promise.all([
    db.select('categorias', { order: 'orden.asc' }),
    db.select('marcas', { order: 'nombre.asc' }),
    editando ? db.rpc('detalle_modelo', { id: editando }) : null,
  ]);
  if (editando && !actual) throw new Error('El producto no existe.');

  const id = actual?.id || uuid();
  const estado = {
    colores: actual ? actual.colores.map(c => ({
      id: c.id, nombre: c.nombre, activo: c.activo, existente: true,
      fotos: c.fotos.map(r => ({ ruta: r, url: fotos.url(r, true) })),
      variantes: c.variantes.map(v => ({ ...v, existente: true })),
    })) : [],
  };

  // Quitar un talle o un color solo se puede sin stock. Antes había una casilla "Activo" que lo permitía:
  // si quedó algo quitado con stock, se vuelve a poner (ese stock no se veía ni se podía vender).
  const stockDe = v => (Number(v.fisico) || 0) + (Number(v.en_camino) || 0);
  for (const c of estado.colores) {
    const repuestos = c.variantes.filter(v => v.activo === false && stockDe(v) > 0);
    repuestos.forEach(v => { v.activo = true; });
    if (c.activo === false && c.variantes.some(v => stockDe(v) > 0)) { c.activo = true; repuestos.push(null); }
    if (repuestos.length) c.repuesto = true;
  }

  const cat = h('select', { class: 'select', required: true },
    h('option', { value: '' }, 'Elegí una categoría'),
    categorias.map(c => h('option', { value: String(c.id), selected: actual?.categoria_id === c.id }, c.nombre)));
  const marca = h('input', { class: 'input', list: 'lista-marcas', value: actual?.marca || '', placeholder: 'Ej. Nike', autocomplete: 'off' });
  const listaMarcas = h('datalist', { id: 'lista-marcas' }, marcas.map(m => h('option', { value: m.nombre })));
  const nombre = h('input', { class: 'input', value: actual?.nombre || '', placeholder: 'Ej. Phantom GX Academy', maxlength: 120 });
  const precio = inputGs(actual?.precio, { placeholder: 'Ej. 280.000' });
  const descripcion = h('textarea', { class: 'input', placeholder: 'Opcional: material, tipo de suela, detalles…', maxlength: 600 }, actual?.descripcion || '');
  const activo = h('input', { type: 'checkbox', checked: actual ? actual.activo : true });
  const coloresEl = h('div');
  const ayudaCat = h('small', { class: 'campo-ayuda' });

  const categoria = () => categorias.find(c => String(c.id) === cat.value);
  const usaEscalas = () => !!categoria()?.usa_escalas;
  const unidad = () => categoria()?.unidad === 'unidad' ? 'unidades' : 'pares';
  const rapidos = () => categoria()?.talles_rapidos || [...ROPA, 'Único'];
  const pintarAyudaCat = () => { ayudaCat.textContent = categoria()?.ejemplos || ''; ayudaCat.hidden = !ayudaCat.textContent; };

  function filaTalle(c, v) {
    const inp = (k, clase, attrs = {}) => h('input', {
      class: `input ${clase}`, value: v[k] ?? '', ...attrs,
      oninput: e => { v[k] = e.target.value; },
    });
    return h('tr', null,
      h('td', null, v.existente
        ? h('div', null, h('strong', null, v.talle), h('div', { class: 'codigo tenue', style: { fontSize: '12px' } }, v.codigo))
        : inp('talle', 'w-talle', { placeholder: 'Talle' })),
      usaEscalas() ? ['talle_eur', 'talle_br', 'talle_uk', 'talle_us'].map(k => h('td', null, inp(k, 'w-escala', { placeholder: '—' }))) : null,
      h('td', null, inp('stock_minimo', 'w-min', { type: 'number', min: 0, inputmode: 'numeric' })),
      h('td', null, h('button', { class: 'btn-icono', type: 'button', 'aria-label': `Quitar el talle ${v.talle || ''}`.trim(), title: 'Quitar este talle',
        onclick: () => quitarTalle(c, v) }, icono('borrar'))));
  }

  // Un talle nuevo se borra de la lista. Uno guardado queda "quitado": no se vende ni aparece en las entradas,
  // pero su historial se conserva y se puede volver a poner. Con stock no se puede quitar.
  function quitarTalle(c, v) {
    if (!v.existente) { c.variantes.splice(c.variantes.indexOf(v), 1); return pintar(); }
    if (stockDe(v) > 0) return aviso(`Del talle ${v.talle} todavía hay ${num(stockDe(v))}: no se puede quitar mientras tenga stock.`, 'error');
    v.activo = false; pintar();
  }
  function quitarColor(c, i) {
    if (!c.existente) { estado.colores.splice(i, 1); return pintar(); }
    const n = c.variantes.reduce((a, v) => a + stockDe(v), 0);
    if (n > 0) return aviso(`Del color ${c.nombre} todavía hay ${num(n)}: no se puede quitar mientras tenga stock.`, 'error');
    c.activo = false; pintar();
  }

  function bloqueColor(c, i) {
    const nombreColor = h('input', { class: 'input', value: c.nombre, placeholder: 'Ej. Negro/Dorado', oninput: e => { c.nombre = e.target.value; } });
    const archivo = h('input', {
      type: 'file', accept: 'image/*', multiple: true, hidden: true,
      onchange: async e => {
        const lista = [...e.target.files]; e.target.value = '';
        for (const file of lista) {
          const f = { cargando: true, url: URL.createObjectURL(file) };
          c.fotos.push(f); pintar();
          try { [f.grande, f.mini] = await Promise.all([prepararFoto(file, 1600), prepararFoto(file, 480)]); }
          catch { c.fotos.splice(c.fotos.indexOf(f), 1); aviso(`No se pudo leer la foto ${file.name}.`, 'error'); }
          f.cargando = false; pintar();
        }
      },
    });
    const rapida = h('input', { class: 'input', placeholder: usaEscalas() ? 'Ej. 38-44 o 39, 40, 41' : rapidos().includes('S') ? 'Ej. S M L XL' : 'Ej. 1 L o 40 oz' });
    const minimo = h('input', { class: 'input', type: 'number', min: 0, value: 1, style: { width: '90px' }, title: 'Stock mínimo para los talles que agregues' });
    const agregar = lista => {
      let n = 0;
      for (const t of lista) {
        const ya = c.variantes.find(v => String(v.talle).trim().toLowerCase() === t.toLowerCase());
        if (ya) { if (ya.activo === false) { ya.activo = true; n++; } continue; }   // estaba quitado: vuelve
        c.variantes.push({ id: uuid(), talle: t, stock_minimo: Number(minimo.value) || 0, activo: true });
        n++;
      }
      if (!n) aviso('Esos talles ya están cargados.', 'error');
      rapida.value = ''; pintar();
    };
    const sel = (f, j) => h('div', { class: 'foto-mini' },
      h('img', { src: f.url, alt: '' }),
      f.cargando ? h('span', { class: 'principal' }, 'Preparando…') : j === 0 ? h('span', { class: 'principal' }, 'Principal') : null,
      j > 0 && !f.cargando ? h('button', { class: 'quitar', type: 'button', title: 'Usar como principal', style: { right: '36px' }, onclick: () => { c.fotos.splice(j, 1); c.fotos.unshift(f); pintar(); } }, icono('estrella')) : null,
      h('button', { class: 'quitar', type: 'button', 'aria-label': 'Quitar foto', onclick: () => { c.fotos.splice(j, 1); pintar(); } }, icono('cerrar')));

    if (c.activo === false) return h('div', { class: 'color-bloque color-quitado' },
      h('div', null, h('strong', null, `Color ${i + 1}: ${c.nombre}`),
        h('div', { class: 'tenue' }, 'Quitado: no se vende ni aparece en las entradas.')),
      h('button', { class: 'btn btn-chico', type: 'button', onclick: () => { c.activo = true; pintar(); } }, icono('mas'), 'Volver a poner'));
    const activos = c.variantes.filter(v => v.activo !== false), quitados = c.variantes.filter(v => v.activo === false);
    return h('div', { class: 'color-bloque' },
      c.repuesto ? h('div', { class: 'nota', style: { marginBottom: '14px' } }, icono('info'),
        h('div', null, 'Había talles quitados con stock en este color y se volvieron a poner. Tocá ', h('strong', null, 'Guardar producto'), ' para que quede así.')) : null,
      h('div', { class: 'color-cab' },
        campo(`Color ${i + 1}`, nombreColor),
        h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Quitar color', title: 'Quitar este color', style: { marginBottom: '6px' }, onclick: () => quitarColor(c, i) }, icono('borrar'))),
      h('div', { class: 'campo-etq', style: { marginBottom: '8px' } }, 'Fotos'),
      h('div', { class: 'fotos-tira' }, c.fotos.map(sel),
        h('button', { class: 'foto-agregar', type: 'button', onclick: () => archivo.click() }, icono('camara'), 'Agregar fotos'), archivo),
      h('div', { class: 'campo-etq', style: { marginBottom: '8px' } }, `Talles (${unidad()})`),
      activos.length ? h('div', { class: 'tabla-env' }, h('table', { class: 'tabla-talles' },
        h('thead', null, h('tr', null, h('th', null, 'Talle'),
          usaEscalas() ? ['EUR', 'BR', 'UK', 'US'].map(x => h('th', null, x)) : null,
          h('th', null, 'Mínimo'), h('th', null, ''))),
        h('tbody', null, activos.map(v => filaTalle(c, v))))) : h('p', { class: 'tenue', style: { margin: '0 0 6px' } }, 'Todavía no hay talles en este color.'),
      quitados.length ? h('div', { class: 'talles-quitados' }, h('span', { class: 'tenue' }, 'Talles quitados (tocá uno para volver a ponerlo):'),
        quitados.map(v => h('button', { class: 'btn btn-chico', type: 'button', title: 'Volver a poner este talle', onclick: () => { v.activo = true; pintar(); } }, icono('mas'), v.talle))) : null,
      h('div', { class: 'agregar-talles' }, rapida, h('span', { class: 'tenue' }, 'Mínimo'), minimo,
        h('button', { class: 'btn', type: 'button', onclick: () => { if (rapida.value.trim()) agregar(rango(rapida.value, usaEscalas())); else rapida.focus(); } }, icono('mas'), 'Agregar talles'),
        !usaEscalas() && cat.value ? rapidos().map(t => h('button', { class: 'btn btn-chico', type: 'button', onclick: () => agregar([t]) }, t)) : null),
      cat.value ? h('small', { class: 'campo-ayuda', style: { display: 'block', marginTop: '10px' } }, usaEscalas()
        ? '"Talle" es como lo venden en el local. EUR, BR, UK y US son opcionales y se copian de la etiqueta del fabricante.'
        : 'Si viene en una sola medida, tocá "Único". Para termos y vasos escribí la capacidad, por ejemplo 1 L o 40 oz.') : null);
  }

  function pintar() {
    vaciar(coloresEl);
    estado.colores.forEach((c, i) => coloresEl.appendChild(bloqueColor(c, i)));
    coloresEl.appendChild(h('button', {
      class: 'btn', type: 'button',
      onclick: () => { estado.colores.push({ id: uuid(), nombre: '', fotos: [], variantes: [], activo: true }); pintar(); },
    }, icono('mas'), estado.colores.length ? 'Agregar otro color' : 'Agregar un color'));
  }
  cat.addEventListener('change', () => { pintarAyudaCat(); pintar(); });
  pintarAyudaCat();
  if (!estado.colores.length) estado.colores.push({ id: uuid(), nombre: '', fotos: [], variantes: [], activo: true });
  pintar();

  const guardarBtn = h('button', { class: 'btn btn-primario', type: 'submit' }, icono('check'), 'Guardar producto');

  async function guardar(e) {
    e.preventDefault();
    const err = msg => { aviso(msg, 'error'); return false; };
    if (!cat.value) return err('Elegí la categoría.');
    if (!nombre.value.trim()) return err('Escribí el nombre del producto.');
    if (precio.valorGs() === null) return err('Escribí el precio de venta.');
    if (!estado.colores.length) return err('Agregá al menos un color.');
    if (!estado.colores.some(c => c.activo !== false)) return err('Dejá al menos un color sin quitar.');
    for (const c of estado.colores) {
      if (!c.nombre.trim()) return err('Cada color necesita un nombre.');
      if (c.fotos.some(f => f.cargando)) return err('Esperá a que terminen de prepararse las fotos.');
      const vistos = new Set();
      for (const v of c.variantes) {
        const t = String(v.talle ?? '').trim().toLowerCase();
        if (!t) return err(`Hay un talle vacío en el color ${c.nombre}.`);
        if (vistos.has(t)) return err(`El talle ${v.talle} está repetido en el color ${c.nombre}.`);
        vistos.add(t);
      }
    }
    if (!estado.colores.some(c => c.activo !== false && c.variantes.some(v => v.activo !== false))) return err('Agregá al menos un talle.');
    const sinFoto = estado.colores.filter(c => !c.fotos.length).map(c => c.nombre);
    if (sinFoto.length && !(await confirmar('¿Guardar sin fotos?', `El color ${sinFoto.join(', ')} no tiene fotos. Podés agregarlas después.`, 'Guardar igual'))) return;

    guardarBtn.disabled = true;
    try {
      // 1) subir las fotos nuevas (grande + miniatura)
      const pendientes = estado.colores.flatMap(c => c.fotos.filter(f => !f.ruta).map(f => ({ c, f })));
      let n = 0;
      for (const { c, f } of pendientes) {
        guardarBtn.textContent = `Subiendo fotos ${++n}/${pendientes.length}…`;
        const ext = f.grande.type === 'image/webp' ? 'webp' : 'jpg';
        const ruta = `m/${id}/${c.id}/${uuid()}.${ext}`;
        await fotos.subir(ruta, f.grande);
        await fotos.subir(ruta.replace(/\.(\w+)$/, '_t.$1'), f.mini);
        f.ruta = ruta;
      }
      // 2) guardar el producto (si se corta, se puede reintentar sin duplicar)
      guardarBtn.textContent = 'Guardando…';
      const r = await db.rpc('guardar_modelo', {
        id, categoria_id: Number(cat.value), marca: marca.value.trim(), nombre: nombre.value.trim(),
        descripcion: descripcion.value.trim(), precio: precio.valorGs(), activo: activo.checked,
        colores: estado.colores.map(c => ({
          id: c.id, nombre: c.nombre.trim(), activo: c.activo !== false, fotos: c.fotos.map(f => f.ruta),
          variantes: c.variantes.map(v => ({
            id: v.id, talle: String(v.talle).trim(), talle_eur: v.talle_eur, talle_br: v.talle_br, talle_uk: v.talle_uk, talle_us: v.talle_us,
            stock_minimo: Number(v.stock_minimo) || 0, activo: v.activo !== false, precio: v.precio ?? null,
          })),
        })),
      });
      aviso(editando ? 'Producto actualizado.' : `Producto guardado con ${r.colores.reduce((a, c) => a + c.variantes.length, 0)} códigos.`);
      ir(`/productos/${id}?color=${estado.colores[0].id}`);
    } catch (ex) {
      aviso(ex.message, 'error');
      guardarBtn.disabled = false; guardarBtn.replaceChildren(icono('check'), 'Guardar producto');
    }
  }

  return h('form', { 'data-titulo': editando ? 'Editar producto' : 'Nuevo producto', onsubmit: guardar, novalidate: true },
    h('div', { class: 'miga' }, h('a', { href: '#/productos' }, 'Productos'), '/', actual ? h('a', { href: `#/productos/${id}` }, actual.nombre) : null, actual ? '/' : null, h('span', null, editando ? 'Editar' : 'Nuevo producto')),
    h('div', { class: 'cab' }, h('h1', null, editando ? 'Editar producto' : 'Nuevo producto')),
    h('div', { class: 'tarjeta tarjeta-pad', style: { marginBottom: '20px' } },
      h('h2', { style: { marginBottom: '18px' } }, 'Datos del producto'),
      h('div', { class: 'form-grid' },
        h('label', { class: 'campo' }, h('span', { class: 'campo-etq' }, 'Categoría'), cat, ayudaCat), campo('Marca', h('div', null, marca, listaMarcas)),
        h('div', { class: 'ancho' }, campo('Nombre del modelo', nombre)),
        campo('Precio de venta', precio, 'En guaraníes. Se aplica a todos los talles y colores.'),
        editando ? campo('Estado', h('label', { class: 'casilla', style: { height: '52px' } }, activo, 'Producto activo (se muestra en el catálogo)')) : h('div'),
        h('div', { class: 'ancho' }, campo('Descripción', descripcion)))),
    h('div', { class: 'tarjeta tarjeta-pad' },
      h('h2', { style: { marginBottom: '6px' } }, 'Colores, fotos y talles'),
      h('p', { class: 'tenue', style: { margin: '0 0 18px' } }, 'Al guardar, el sistema crea un código único para cada combinación de modelo, color y talle.'),
      coloresEl),
    h('div', { class: 'barra-guardar' }, h('a', { class: 'btn', href: editando ? `#/productos/${id}` : '#/productos' }, 'Cancelar'), guardarBtn));
}
