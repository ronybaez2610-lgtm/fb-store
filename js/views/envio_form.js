// Nuevo envío de un local a otro: se elige desde dónde y hacia dónde, y los artículos con su cantidad.
// Solo se puede mandar lo que está disponible en el local de origen.
import { db, fotos } from '../api.js';
import { h, icono, num, uuid, normal, aviso, vaciar, campo, nEnvio } from '../ui.js';

export default async function envioForm({ query, ir, locales, local, perfil }) {
  if (locales.length < 2) throw new Error('Para hacer envíos tiene que haber al menos dos locales.');
  const variantes = (await db.todos('v_inventario', { order: 'categoria_id.asc,modelo.asc,color.asc,orden.asc' })).filter(v => v.activo);
  const id = uuid();                  // el mismo id en cada reintento: el envío no se duplica
  const items = [];                   // { v, cantidad }
  const hay = (v, l) => v.por_local?.find(x => x.local_id === l)?.disponible || 0;

  const central = locales.find(l => l.es_central)?.id ?? locales[0].id;
  const inicial = local || perfil.local_id || central;
  const opciones = sel => locales.map(l => h('option', { value: String(l.id), selected: l.id === sel }, l.nombre));
  const desde = h('select', { class: 'select' }, opciones(inicial));
  const hacia = h('select', { class: 'select' }, opciones(locales.find(l => l.id !== inicial).id));
  const origen = () => Number(desde.value), destino = () => Number(hacia.value);
  const nombre = l => locales.find(x => x.id === l)?.nombre;

  // ---- buscador (solo lo que hay en el local de origen)
  const buscar = h('input', { class: 'input', type: 'search', placeholder: 'Buscá por código, modelo, color o talle y tocá para agregar', autocomplete: 'off' });
  const resultados = h('div', { class: 'resultados', hidden: true });
  let encontrados = [], foco = 0, ocultar;
  const mini = r => h('div', { class: 'mini' }, r ? h('img', { src: fotos.url(r, true), alt: '', loading: 'lazy' }) : icono('imagen'));
  const pintarResultados = () => {
    vaciar(resultados);
    resultados.hidden = !encontrados.length;
    encontrados.forEach((v, i) => resultados.appendChild(h('button', {
      type: 'button', class: i === foco ? 'foco' : '', onmousedown: e => e.preventDefault(), onclick: () => agregar(v),
    }, mini(v.foto), h('div', { style: { flex: 1, minWidth: 0 } }, h('strong', null, `${v.modelo} · Talle ${v.talle}`),
      h('div', { class: 'tenue' }, `${v.color} · `, h('span', { class: 'codigo' }, v.codigo))),
      h('span', { class: 'tenue num' }, `Hay ${num(hay(v, origen()))}`))));
  };
  const filtrar = () => {
    const texto = normal(buscar.value).trim(), q = texto.split(/\s+/).filter(Boolean);
    encontrados = q.length ? variantes.filter(v => hay(v, origen()) > 0 &&
      q.every(w => normal(`${v.codigo} ${v.modelo} ${v.marca || ''} ${v.color} talle ${v.talle}`).includes(w))) : [];
    encontrados.sort((a, b) => (normal(b.codigo) === texto) - (normal(a.codigo) === texto));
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
  const totales = h('div', { class: 'tenue num', style: { fontWeight: 700 } });
  function agregar(v, cantidad = 1) {
    let it = items.find(x => x.v.id === v.id);
    if (it) it.cantidad = Math.min(hay(v, origen()), it.cantidad + cantidad); else items.push(it = { v, cantidad: Math.min(cantidad, hay(v, origen())) });
    buscar.value = ''; encontrados = []; pintarResultados(); pintarItems();
    setTimeout(() => cuerpo.querySelector(`[data-id="${v.id}"] .input-cant`)?.select(), 0);
  }
  const pintarTotales = () => {
    const u = items.reduce((a, i) => a + (Number(i.cantidad) || 0), 0);
    totales.textContent = `${num(items.length)} ${items.length === 1 ? 'artículo' : 'artículos'} · ${num(u)} ${u === 1 ? 'unidad' : 'unidades'}`;
  };
  function pintarItems() {
    vaciar(cuerpo).append(...items.map(it => {
      const max = hay(it.v, origen());
      const cant = h('input', { class: 'input input-cant', type: 'number', min: 0, max, inputmode: 'numeric', value: it.cantidad,
        oninput: e => { it.cantidad = Math.max(0, parseInt(e.target.value, 10) || 0); fila.classList.toggle('excede', it.cantidad > max); pintarTotales(); } });
      const fila = h('tr', { 'data-id': it.v.id, class: it.cantidad > max ? 'excede' : '' },
        h('td', { 'data-movil': 'ancho' }, h('div', { class: 'prod' }, mini(it.v.foto),
          h('div', null, h('strong', null, it.v.modelo), h('span', null, `${it.v.color} · `, h('span', { class: 'codigo' }, it.v.codigo))))),
        h('td', { class: 'cen', 'data-etq': 'Talle' }, h('strong', null, it.v.talle)),
        h('td', { class: 'der num', 'data-etq': `Hay en ${nombre(origen())}` }, num(max)),
        h('td', { class: 'der', 'data-etq': 'Enviar' }, cant),
        h('td', { class: 'der' }, h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Quitar', onclick: () => { items.splice(items.indexOf(it), 1); pintarItems(); } }, icono('borrar'))));
      return fila;
    }));
    tabla.hidden = !items.length; sinItems.hidden = !!items.length;
    colHay.textContent = `Hay en ${nombre(origen())}`;
    pintarTotales();
  }
  const colHay = h('th', { class: 'der' });
  const tabla = h('div', { class: 'tabla-env', hidden: true }, h('table', { class: 'tabla tabla-movil' },
    h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', { class: 'cen' }, 'Talle'), colHay, h('th', { class: 'der' }, 'Enviar'), h('th', null, ''))),
    cuerpo));
  const sinItems = h('div', { class: 'tarjeta-pad tenue' }, 'Agregá los artículos que salen con el buscador.');

  // si viene desde una ficha: todos los talles de ese color que hay en el origen
  const desdeColor = query.get('color');
  if (desdeColor) variantes.filter(v => v.color_id === desdeColor && hay(v, origen()) > 0).forEach(v => items.push({ v, cantidad: 0 }));
  pintarItems();

  // al cambiar el origen: los artículos que no están en ese local se quitan; el destino no puede ser el mismo
  desde.addEventListener('change', () => {
    if (destino() === origen()) hacia.value = String(locales.find(l => l.id !== origen()).id);
    for (let i = items.length - 1; i >= 0; i--) if (hay(items[i].v, origen()) <= 0) items.splice(i, 1);
    filtrar(); pintarItems();
  });
  hacia.addEventListener('change', () => {
    if (destino() !== origen()) return;
    desde.value = String(locales.find(l => l.id !== destino()).id);
    desde.dispatchEvent(new Event('change'));
  });

  const nota = h('textarea', { class: 'input', placeholder: 'Opcional: quién lo lleva, para qué cliente…', maxlength: 400 });
  const enviarBtn = h('button', { class: 'btn btn-primario', type: 'submit' }, icono('envio'), 'Registrar envío');

  async function guardar(e) {
    e.preventDefault();
    const validos = items.filter(i => i.cantidad > 0);
    if (origen() === destino()) return aviso('El local de origen y el de destino tienen que ser distintos.', 'error');
    if (!validos.length) return aviso('Agregá al menos un artículo con cantidad mayor a cero.', 'error');
    const excede = validos.find(i => i.cantidad > hay(i.v, origen()));
    if (excede) return aviso(`De ${excede.v.codigo} hay ${num(hay(excede.v, origen()))} en ${nombre(origen())}.`, 'error');
    enviarBtn.disabled = true; enviarBtn.textContent = 'Registrando…';
    try {
      const r = await db.rpc('registrar_envio', {
        id, origen_id: origen(), destino_id: destino(), nota: nota.value,
        items: validos.map(i => ({ variante_id: i.v.id, cantidad: i.cantidad })),
      });
      aviso(`${nEnvio(r.numero)} en camino a ${r.destino}: ${num(r.unidades)} ${r.unidades === 1 ? 'unidad' : 'unidades'} salieron de ${r.origen}.`);
      ir('/envios/' + id);
    } catch (ex) {
      aviso(ex.message, 'error');
      enviarBtn.disabled = false; enviarBtn.replaceChildren(icono('envio'), 'Registrar envío');
    }
  }

  return h('form', { 'data-titulo': 'Nuevo envío', onsubmit: guardar, novalidate: true },
    h('div', { class: 'miga' }, h('a', { href: '#/envios' }, 'Envíos'), '/', h('span', null, 'Nuevo envío')),
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Nuevo envío'),
      h('div', { class: 'sub' }, 'Sale del stock de un local ahora y se suma al otro cuando confirmen que llegó.'))),
    h('div', { class: 'tarjeta tarjeta-pad', style: { marginBottom: '20px' } },
      h('div', { class: 'form-grid recorrido' }, campo('Desde', desde), campo('Hacia', hacia))),
    h('div', { class: 'tarjeta', style: { marginBottom: '20px' } },
      h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Artículos que salen'), h('div', { class: 'acciones' }, totales)),
      h('div', { class: 'tarjeta-pad', style: { paddingBottom: '8px' } }, h('div', { class: 'buscador' }, h('div', { class: 'input-ico' }, icono('buscar'), buscar), resultados)),
      tabla, sinItems),
    h('div', { class: 'tarjeta tarjeta-pad' }, campo('Nota', nota)),
    h('div', { class: 'barra-guardar' }, h('a', { class: 'btn', href: '#/envios' }, 'Cancelar'), enviarBtn));
}
