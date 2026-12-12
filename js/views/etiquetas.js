// Etiquetas con código de barras para pegar en cada caja o prenda: hoja A4 de etiquetas adhesivas
// o rollo de impresora térmica. Al escanear una etiqueta con el lector se abre la venta con ese artículo.
// Llega con ?color= (todos los talles de un color), ?compra= (lo de una entrada), ?op= (una entrada hecha sin internet) o ?v= (un talle).
import { db, fotos } from '../api.js';
import { h, icono, gs, num, normal, aviso, vaciar, campo, nEntrada, destacar } from '../ui.js';
import { svgCode128, modulos } from '../code128.js';
import { barrasDe, textoCodigo, esCodigo, esDeClave } from '../codigos.js';
import { TIENDA } from '../config.js';
import * as sr from '../sinred.js';

// Medidas en milímetros. hoja: columnas, filas, margen izquierdo y de arriba, y paso entre etiquetas.
// anchoBarras: lo que puede ocupar el código de barras con sus márgenes en blanco (que pueden pisar el
// relleno de la etiqueta, que también es blanco). relleno (arriba, costados, abajo) y barras (alto) solo
// donde cambian respecto del estilo: la hoja de 24 no tiene margen y muchas impresoras no llegan al borde.
// En los rollos se puede imprimir girada (rollo angosto: la etiqueta corre a lo largo) con el mismo diseño.
export const FORMATOS = {
  r40x20: { nombre: 'Rollo de etiquetas de 4 × 2 cm', ancho: 40, alto: 20, estilo: 'mini', anchoBarras: 39.5 },
  r50x25: { nombre: 'Rollo de etiquetas de 5 × 2,5 cm', ancho: 50, alto: 25, estilo: 'chica', anchoBarras: 49.5 },
  r60x40: { nombre: 'Rollo de etiquetas de 6 × 4 cm', ancho: 60, alto: 40, estilo: 'grande', anchoBarras: 59 },
  a4_21: { nombre: 'Hoja A4 · 21 etiquetas', detalle: 'Etiquetas de 63,5 × 38,1 mm: 3 columnas y 7 filas. En la impresora, papel A4.',
           ancho: 63.5, alto: 38.1, estilo: 'grande', anchoBarras: 62.5, hoja: { cols: 3, filas: 7, izq: 7.25, arriba: 15.15, pasoX: 66, pasoY: 38.1 } },
  a4_24: { nombre: 'Hoja A4 · 24 etiquetas', detalle: 'Etiquetas de 70 × 37 mm: 3 columnas y 8 filas. En la impresora, papel A4.',
           ancho: 70, alto: 37, estilo: 'grande', anchoBarras: 60, relleno: [3.4, 5, 1.6], barras: 9, hoja: { cols: 3, filas: 8, izq: 0, arriba: 0.5, pasoX: 70, pasoY: 37 } },
};
const FORMATO_INICIAL = 'r40x20';
// relleno a los costados (mm, el mismo del CSS), alto de las barras (mm) y ancho máximo de cada módulo (mm)
const ESTILOS = {
  mini: { costado: 1.5, barras: 6.2, modulo: 0.375 },
  chica: { costado: 2, barras: 7.5, modulo: 0.375 },
  grande: { costado: 3, barras: 10, modulo: 0.5 },
};
const MAX_POR_ARTICULO = 999;

const CLAVE = 'fbstore.etiquetas';
const leerPrefs = () => { try { return JSON.parse(localStorage.getItem(CLAVE)) || {}; } catch { return {}; } };
const guardarPrefs = p => { try { localStorage.setItem(CLAVE, JSON.stringify(p)); } catch { /* nada */ } };

// Ancho de cada barra fina: lo más grande que entre. En el rollo, en múltiplos de 0,125 mm (un punto de una
// térmica de 203 ppp, 8 puntos por mm) para que todas las barras salgan parejas; solo un código muy largo baja
// de 0,25 mm. En la hoja (láser o tinta, 300 a 1200 ppp) no hace falta redondear.
function moduloPara(texto, fmt) {
  let m = Math.min(ESTILOS[fmt.estilo].modulo, fmt.anchoBarras / modulos(texto));
  if (!fmt.hoja && m >= 0.25) m = Math.floor(m / 0.125 + 1e-9) * 0.125;
  return m;
}

export function etiqueta(v, fmt, conPrecio) {
  const texto = barrasDe(v.codigo);
  const talle = String(v.talle ?? '');
  const r = fmt.relleno, costado = r ? r[1] : ESTILOS[fmt.estilo].costado;
  return h('div', { class: `etq etq-${fmt.estilo}`, style: { width: `${fmt.ancho}mm`, height: `${fmt.alto}mm`, padding: r ? `${r[0]}mm ${r[1]}mm ${r[2]}mm` : null } },
    fmt.estilo === 'grande' ? h('div', { class: 'etq-tienda' }, TIENDA.nombre) : null,
    h('div', { class: 'etq-cab' },
      h('div', { class: 'etq-info' },
        h('div', { class: 'etq-nombre' }, v.modelo),
        h('div', { class: 'etq-detalle' }, [v.color, v.marca].filter(Boolean).join(' · ')),
        conPrecio ? h('div', { class: 'etq-precio' }, gs(v.precio)) : null),
      h('div', { class: `etq-talle${talle.length > 3 ? ' largo' : ''}` }, h('small', null, 'Talle'), h('b', null, talle))),
    // la fila del código ocupa todo el ancho de la etiqueta: sus márgenes en blanco pueden pisar el relleno
    h('div', { class: 'etq-barras', style: { marginLeft: `-${costado}mm`, marginRight: `-${costado}mm` } },
      svgCode128(texto, { modulo: moduloPara(texto, fmt), alto: fmt.barras ?? ESTILOS[fmt.estilo].barras })),
    h('div', { class: 'etq-codigo' }, v.codigo));
}

// Páginas para imprimir: una hoja A4 con varias etiquetas o, en el rollo, una etiqueta por página.
// lista: un elemento por etiqueta; null deja ese lugar vacío (la hoja ya usada en parte).
function paginas(fmt, lista, { precio, ajusteX = 0, ajusteY = 0, borde = false, girar = false }) {
  if (!fmt.hoja && girar) return lista.map(v => {
    // la página es angosta (alto × ancho); la etiqueta se gira 90° desde su esquina de arriba a la izquierda
    const e = etiqueta(v, fmt, precio);
    Object.assign(e.style, { position: 'absolute', left: '0', top: '0', transformOrigin: '0 0', transform: `translateX(${fmt.alto}mm) rotate(90deg)` });
    return h('div', { class: 'pagina-rollo', style: { position: 'relative', width: `${fmt.alto}mm`, height: `${fmt.ancho - 0.3}mm` } }, e);
  });
  if (!fmt.hoja) return lista.map(v => h('div', { class: 'pagina-rollo', style: { width: `${fmt.ancho}mm`, height: `${fmt.alto - 0.3}mm` } }, etiqueta(v, fmt, precio)));
  const { cols, filas, izq, arriba, pasoX, pasoY } = fmt.hoja;
  const porHoja = cols * filas, res = [];
  for (let i = 0; i < lista.length; i += porHoja) {
    res.push(h('div', { class: `pagina-hoja${borde ? ' con-borde' : ''}` }, lista.slice(i, i + porHoja).map((v, k) => {
      const lugar = { left: `${izq + (k % cols) * pasoX + ajusteX}mm`, top: `${arriba + Math.floor(k / cols) * pasoY + ajusteY}mm` };
      if (!v) return h('div', { class: 'etq-vacia', style: { ...lugar, width: `${fmt.ancho}mm`, height: `${fmt.alto}mm` } });
      const e = etiqueta(v, fmt, precio);
      Object.assign(e.style, lugar);
      return e;
    })));
  }
  return res;
}

export default async function etiquetas({ query, local, locales, nombreLocal, escaner, alSalir }) {
  const [todas, compra, op] = await Promise.all([
    db.todos('v_inventario', { order: 'categoria_id.asc,modelo.asc,color.asc,orden.asc' }),
    query.get('compra') ? db.rpc('detalle_compra', { id: query.get('compra') }) : null,
    query.get('op') ? sr.operacion(query.get('op')) : null,   // una entrada hecha sin internet que todavía no se subió
  ]);
  const porId = new Map(todas.map(v => [v.id, v]));
  const activas = todas.filter(v => v.activo);
  const items = [];                                    // { v, cantidad }
  const fisicoAca = v => local ? (v.por_local?.find(x => x.local_id === local)?.fisico || 0)
    : (v.por_local?.length ? v.por_local.reduce((a, x) => a + x.fisico, 0) : v.fisico);
  const mini = r => h('div', { class: 'mini' }, r ? h('img', { src: fotos.url(r, true), alt: '', loading: 'lazy' }) : icono('imagen'));

  // ---- de dónde vienen
  let origen = 'Elegí los artículos con el buscador o escaneá una etiqueta.';
  if (compra) {
    for (const i of compra.items || []) { const v = porId.get(i.variante_id); if (v && i.cantidad > 0) items.push({ v, cantidad: i.cantidad }); }
    origen = `Lo recibido en la entrada ${nEntrada(compra.numero)}: una etiqueta por unidad.`;
  } else if (op?.tipo === 'registrar_compra') {
    for (const i of op.datos.items || []) { const v = porId.get(i.variante_id); if (v && i.cantidad > 0) items.push({ v, cantidad: i.cantidad }); }
    origen = 'Lo recibido en la entrada hecha sin internet (todavía sin número): una etiqueta por unidad.';
  } else if (query.get('op')) {
    origen = 'Esa entrada ya se subió: buscala en Compras para imprimir sus etiquetas, o elegí los artículos con el buscador.';
  } else if (query.get('color')) {
    const vs = activas.filter(v => v.color_id === query.get('color'));
    const conStock = vs.some(v => fisicoAca(v) > 0);
    vs.forEach(v => items.push({ v, cantidad: conStock ? fisicoAca(v) : 1 }));
    const donde = local && locales.length > 1 ? ` en ${nombreLocal(local)}` : '';
    origen = conStock ? `Una etiqueta por cada unidad que hay${donde}.` : `No hay stock de este color${donde}: se puso una etiqueta por talle.`;
  } else if (query.get('v') && porId.get(query.get('v'))) {
    items.push({ v: porId.get(query.get('v')), cantidad: 1 });
  }

  // ---- opciones (quedan guardadas en este equipo)
  const prefs = { formato: FORMATO_INICIAL, precio: true, ajusteX: 0, ajusteY: 0, borde: false, girar: false, ...leerPrefs() };
  if (!FORMATOS[prefs.formato]) prefs.formato = FORMATO_INICIAL;
  const fmt = () => FORMATOS[prefs.formato];
  const selFormato = h('select', { class: 'select', 'aria-label': 'Formato' },
    Object.entries(FORMATOS).map(([k, f]) => h('option', { value: k, selected: k === prefs.formato }, f.nombre)));
  const conPrecio = h('input', { type: 'checkbox', checked: prefs.precio });
  const conBorde = h('input', { type: 'checkbox', checked: prefs.borde });
  const conGiro = h('input', { type: 'checkbox', checked: prefs.girar });
  const soloRollo = h('label', { class: 'casilla' }, conGiro, 'Imprimir girada (si el rollo es angosto y la etiqueta va a lo largo)');
  const desde = h('input', { class: 'input', type: 'number', min: 1, value: 1, inputmode: 'numeric', 'aria-label': 'Empezar en la etiqueta' });
  const ajX = h('input', { class: 'input', type: 'number', step: 0.5, min: -10, max: 10, value: prefs.ajusteX, inputmode: 'decimal', 'aria-label': 'Mover a la derecha (mm)' });
  const ajY = h('input', { class: 'input', type: 'number', step: 0.5, min: -10, max: 10, value: prefs.ajusteY, inputmode: 'decimal', 'aria-label': 'Mover hacia abajo (mm)' });
  const ajuste = n => Math.max(-10, Math.min(10, Number(String(n).replace(',', '.')) || 0));
  const soloHoja = h('div', { class: 'opciones-etq' },
    campo('Empezar en la etiqueta', desde, 'Si la hoja ya está usada en parte: el número de la primera etiqueta libre (se cuentan de izquierda a derecha).'),
    h('label', { class: 'casilla' }, conBorde, 'Marcar el borde de cada etiqueta (para recortar en papel común)'),
    h('details', { class: 'ajuste-fino' }, h('summary', null, 'Ajuste fino si la impresión sale corrida'),
      h('div', { class: 'form-grid' }, campo('Mover a la derecha (mm)', ajX), campo('Mover hacia abajo (mm)', ajY)),
      h('small', { class: 'campo-ayuda' }, 'Con números negativos se mueve a la izquierda o hacia arriba.')));
  const ayudaFormato = h('p', { class: 'campo-ayuda', style: { margin: '-8px 0 14px' } });
  const cambiar = () => {
    Object.assign(prefs, { formato: selFormato.value, precio: conPrecio.checked, borde: conBorde.checked, girar: conGiro.checked,
                           ajusteX: ajuste(ajX.value), ajusteY: ajuste(ajY.value) });
    guardarPrefs(prefs);
    pintar();
  };
  [selFormato, conPrecio, conBorde, conGiro].forEach(el => el.addEventListener('change', cambiar));
  [desde, ajX, ajY].forEach(el => el.addEventListener('input', cambiar));

  // ---- buscador
  const buscar = h('input', { class: 'input', type: 'search', placeholder: 'Buscá por código, modelo, color o talle para agregar', autocomplete: 'off' });
  const resultados = h('div', { class: 'resultados', hidden: true });
  let encontrados = [], foco = 0, ocultar;
  const pintarResultados = () => {
    vaciar(resultados);
    resultados.hidden = !encontrados.length;
    encontrados.forEach((v, i) => resultados.appendChild(h('button', {
      type: 'button', class: i === foco ? 'foco' : '', onmousedown: e => e.preventDefault(), onclick: () => agregar(v),
    }, mini(v.foto), h('div', { style: { flex: 1, minWidth: 0 } }, h('strong', null, `${v.modelo} · Talle ${v.talle}`),
      h('div', { class: 'tenue' }, `${v.color} · `, h('span', { class: 'codigo' }, v.codigo))),
      h('span', { class: 'tenue num' }, `Stock ${num(fisicoAca(v))}`))));
  };
  const filtrar = () => {
    const texto = normal(buscar.value).trim(), q = texto.split(/\s+/).filter(Boolean);
    encontrados = q.length ? activas.filter(v => q.every(w => normal(`${textoCodigo(v.codigo)} ${v.modelo} ${v.marca || ''} ${v.color} talle ${v.talle}`).includes(w))) : [];
    encontrados.sort((a, b) => esCodigo(b.codigo, texto) - esCodigo(a.codigo, texto));
    encontrados = encontrados.slice(0, 12);
    foco = 0; pintarResultados();
  };
  buscar.addEventListener('input', () => { clearTimeout(ocultar); filtrar(); });
  buscar.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { foco = Math.min(encontrados.length - 1, foco + 1); pintarResultados(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { foco = Math.max(0, foco - 1); pintarResultados(); e.preventDefault(); }
    if (e.key === 'Enter') { e.preventDefault(); if (encontrados[foco]) agregar(encontrados[foco]); }
    if (e.key === 'Escape') { encontrados = []; pintarResultados(); }
  });
  buscar.addEventListener('blur', () => { ocultar = setTimeout(() => { if (document.activeElement !== buscar) resultados.hidden = true; }, 150); });
  buscar.addEventListener('focus', () => { clearTimeout(ocultar); if (encontrados.length) resultados.hidden = false; });

  // ---- artículos
  const cuerpo = h('tbody');
  function agregar(v, escaneado = false) {
    let it = items.find(x => x.v.id === v.id);
    if (it) it.cantidad = Math.min(MAX_POR_ARTICULO, it.cantidad + 1); else items.push(it = { v, cantidad: 1 });
    buscar.value = ''; encontrados = []; pintarResultados(); pintarItems(); pintar();
    const fila = cuerpo.querySelector(`[data-id="${v.id}"]`);
    if (escaneado) { document.activeElement?.blur(); destacar(fila); }
    else setTimeout(() => fila?.querySelector('.input-cant')?.select(), 0);
  }
  escaner(({ clave }) => {
    const v = todas.find(x => esDeClave(x.codigo, clave));
    if (!v) return aviso(`No hay ningún producto con el código ${clave}.`, 'error');
    agregar(v, true);
  });
  function pintarItems() {
    vaciar(cuerpo).append(...items.map(it => {
      const cant = h('input', { class: 'input input-cant', type: 'number', min: 0, max: MAX_POR_ARTICULO, inputmode: 'numeric', value: it.cantidad,
        'aria-label': `Etiquetas de ${it.v.codigo}`,
        oninput: e => { it.cantidad = Math.min(MAX_POR_ARTICULO, Math.max(0, parseInt(e.target.value, 10) || 0)); pintar(); } });
      return h('tr', { 'data-id': it.v.id },
        h('td', { 'data-movil': 'ancho' }, h('div', { class: 'prod' }, mini(it.v.foto),
          h('div', null, h('strong', null, it.v.modelo), h('span', null, `${it.v.color} · `, h('span', { class: 'codigo' }, it.v.codigo))))),
        h('td', { class: 'cen', 'data-etq': 'Talle' }, h('strong', null, it.v.talle)),
        h('td', { class: 'der', 'data-etq': 'Etiquetas' }, cant),
        h('td', { class: 'der' }, h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Quitar', onclick: () => { items.splice(items.indexOf(it), 1); pintarItems(); pintar(); } }, icono('borrar'))));
    }));
    tabla.hidden = !items.length; sinItems.hidden = !!items.length;
  }
  const tabla = h('div', { class: 'tabla-env', hidden: true }, h('table', { class: 'tabla tabla-movil' },
    h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', { class: 'cen' }, 'Talle'), h('th', { class: 'der' }, 'Etiquetas'), h('th', null, ''))),
    cuerpo));
  const sinItems = h('div', { class: 'tarjeta-pad tenue' }, 'Todavía no hay artículos. Buscalos arriba o escaneá una etiqueta.');

  // ---- vista previa e impresión
  const total = () => items.reduce((a, i) => a + i.cantidad, 0);
  const lista = () => {
    const f = fmt(), l = [];
    if (f.hoja) {
      const porHoja = f.hoja.cols * f.hoja.filas;
      desde.max = porHoja;
      const libre = Math.min(porHoja, Math.max(1, parseInt(desde.value, 10) || 1));
      for (let i = 1; i < libre; i++) l.push(null);
    }
    items.forEach(it => { for (let i = 0; i < it.cantidad; i++) l.push(it.v); });
    return l;
  };
  const opciones = () => ({ precio: prefs.precio, ajusteX: prefs.ajusteX, ajusteY: prefs.ajusteY, borde: prefs.borde, girar: prefs.girar });
  const resumen = h('div', { class: 'tenue num', style: { fontWeight: 700 } });
  const muestra = h('div', { class: 'previa previa-etq' });
  const hoja = h('div', { class: 'previa' });
  const tituloHoja = h('h3', { class: 'previa-titulo' }, 'Cómo queda la hoja');
  const pie = h('div', { class: 'campo-ayuda', style: { marginTop: '10px' } });
  const imprimirBtn = h('button', { class: 'btn btn-primario', type: 'button', onclick: imprimir });
  const PX_MM = 96 / 25.4;
  // la etiqueta de muestra se agranda para que se lea; la hoja se achica para que entre
  const zoom = () => {
    const e = muestra.querySelector('.etq'), p = hoja.querySelector('.pagina-hoja');
    if (e && muestra.clientWidth > 50) e.style.zoom = Math.min(2.4, (muestra.clientWidth - 2) / (fmt().ancho * PX_MM));
    if (p && hoja.clientWidth > 50) p.style.zoom = Math.min(1, (hoja.clientWidth - 2) / (210 * PX_MM));
  };
  const alCambiarTamano = () => requestAnimationFrame(zoom);
  new ResizeObserver(alCambiarTamano).observe(muestra);
  new ResizeObserver(alCambiarTamano).observe(hoja);

  function pintar() {
    const f = fmt(), n = total(), l = lista();
    const girada = !f.hoja && prefs.girar;
    soloHoja.hidden = !f.hoja; soloRollo.hidden = !!f.hoja;
    ayudaFormato.textContent = f.hoja ? f.detalle
      : `En la impresora, elegí el papel de ${girada ? `${f.alto} × ${f.ancho}` : `${f.ancho} × ${f.alto}`} mm.`;
    const hojas = f.hoja ? Math.ceil(l.length / (f.hoja.cols * f.hoja.filas)) : 0;
    resumen.textContent = `${num(n)} ${n === 1 ? 'etiqueta' : 'etiquetas'}${f.hoja && n ? ` · ${num(hojas)} ${hojas === 1 ? 'hoja' : 'hojas'}` : ''}`;
    imprimirBtn.disabled = !n;
    imprimirBtn.replaceChildren(icono('imprimir'), n ? `Imprimir ${num(n)} ${n === 1 ? 'etiqueta' : 'etiquetas'}` : 'Imprimir');
    // en pantalla: la primera etiqueta agrandada y, en las hojas, la primera hoja
    const primera = l.find(Boolean);
    vaciar(muestra).append(primera ? etiqueta(primera, f, prefs.precio) : h('div', { class: 'tenue', style: { padding: '20px 0' } }, 'Acá vas a ver cómo quedan.'));
    vaciar(hoja).append(...(f.hoja && n ? paginas(f, l.slice(0, f.hoja.cols * f.hoja.filas), opciones()) : []));
    hoja.hidden = tituloHoja.hidden = !(f.hoja && n);
    pie.textContent = !n ? '' : f.hoja ? (hojas > 1 ? `Se ve la primera hoja de ${num(hojas)}.` : '')
      : `${num(n)} ${n === 1 ? 'etiqueta' : 'etiquetas'}, una detrás de la otra en el rollo${girada ? ', giradas a lo largo' : ''}.`;
    zoom();
  }

  // lo que sale en el papel se arma justo antes de imprimir (también con Ctrl+P)
  function preparar() {
    document.querySelector('.impresion')?.remove();
    if (!total()) return;
    const f = fmt();
    const tam = f.hoja ? '210mm 297mm' : prefs.girar ? `${f.alto}mm ${f.ancho}mm` : `${f.ancho}mm ${f.alto}mm`;
    document.body.appendChild(h('div', { class: 'impresion' },
      h('style', null, `@page { size: ${tam}; margin: 0; }`), paginas(f, lista(), opciones())));
  }
  function imprimir() {
    if (!total()) return aviso('Agregá al menos una etiqueta.', 'error');
    preparar();
    window.print();
  }
  window.addEventListener('beforeprint', preparar);
  alSalir(() => { window.removeEventListener('beforeprint', preparar); document.querySelector('.impresion')?.remove(); });

  const raiz = h('div', { 'data-titulo': 'Etiquetas' },
    h('div', { class: 'miga' }, h('a', { href: '#/inventario' }, 'Inventario'), '/', h('span', null, 'Etiquetas')),
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Etiquetas'),
      h('div', { class: 'sub' }, 'Para pegar en cada caja o prenda. Al escanear una con el lector se abre la venta con ese artículo.'))),
    h('div', { class: 'venta-grid' },
      h('div', { class: 'tarjeta' },
        h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Qué imprimir'), h('div', { class: 'acciones' }, resumen)),
        h('div', { class: 'tarjeta-pad', style: { paddingBottom: '8px' } },
          h('p', { class: 'tenue', style: { margin: '0 0 12px' } }, origen),
          h('div', { class: 'buscador' }, h('div', { class: 'input-ico' }, icono('buscar'), buscar), resultados)),
        tabla, sinItems),
      h('div', { class: 'venta-lado' },
        h('div', { class: 'tarjeta tarjeta-pad' }, h('h2', { class: 'sub-titulo' }, 'Papel'),
          campo('Formato', selFormato), ayudaFormato,
          h('div', { class: 'opciones-etq' }, h('label', { class: 'casilla' }, conPrecio, 'Mostrar el precio'), soloRollo, soloHoja)),
        h('div', { class: 'tarjeta tarjeta-pad' }, h('h2', { class: 'sub-titulo' }, 'Vista previa'), muestra, tituloHoja, hoja, pie),
        h('div', { class: 'nota' }, icono('info'), h('div', null,
          h('strong', null, 'Al imprimir: '), 'márgenes "Ninguno", escala 100 % (o "Tamaño real") y sin encabezados ni pies de página.')))),
    h('div', { class: 'barra-guardar' }, h('a', { class: 'btn', href: '#/inventario' }, 'Volver'), imprimirBtn));

  pintarItems();
  pintar();
  return raiz;
}
