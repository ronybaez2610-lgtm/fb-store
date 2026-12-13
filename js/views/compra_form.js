// Nueva entrada de mercadería: fecha, proveedor opcional (existente o nuevo) y artículos recibidos.
import { db, fotos } from '../api.js';
import { h, icono, num, gs, uuid, hoyISO, normal, aviso, vaciar, campo, inputGs, nEntrada, destacar } from '../ui.js';
import { textoCodigo, esCodigo, esDeClave } from '../codigos.js';
import * as sr from '../sinred.js';

export default async function compraForm({ query, ir, locales, local, perfil, escaner, alSalir }) {
  const varios = locales.length > 1;
  const [variantes, provs] = await Promise.all([
    db.todos('v_inventario', { order: 'categoria_id.asc,modelo.asc,color.asc,orden.asc' }),
    db.select('v_proveedores', { order: 'nombre.asc' }),
  ]);
  const activas = variantes.filter(v => v.activo);
  const id = uuid();                  // el mismo id en cada reintento: la entrada no se duplica
  const provNuevoId = uuid();
  const items = [];                   // { v, cantidad, costo }

  const fechaEl = h('input', { class: 'input', type: 'date', value: hoyISO(), max: hoyISO() });
  // local que recibe: el que se está mirando, o el de la persona, o el central
  const porDefecto = local || perfil.local_id || locales.find(l => l.es_central)?.id;
  const localEl = varios ? h('select', { class: 'select' }, locales.map(l => h('option', { value: String(l.id), selected: l.id === porDefecto }, l.nombre + (l.es_central ? ' (central)' : '')))) : null;
  const modo = h('div', { class: 'opciones', role: 'radiogroup' });
  const zonaProv = h('div');
  const selProv = h('select', { class: 'select' }, h('option', { value: '' }, 'Elegí un proveedor'), provs.filter(p => p.activo).map(p => h('option', { value: p.id }, p.nombre)));
  const nomProv = h('input', { class: 'input', placeholder: 'Nombre del proveedor', maxlength: 120 });
  const telProv = h('input', { class: 'input', placeholder: 'Teléfono (opcional)', inputmode: 'tel' });
  let modoProv = 'sin';
  const pintarProv = () => {
    vaciar(zonaProv);
    if (modoProv === 'existente') zonaProv.appendChild(provs.length ? campo('Proveedor', selProv) : h('p', { class: 'tenue' }, 'Todavía no hay proveedores guardados: elegí "Proveedor nuevo".'));
    if (modoProv === 'nuevo') zonaProv.appendChild(h('div', { class: 'form-grid' }, campo('Nombre', nomProv), campo('Teléfono', telProv)));
  };
  [['sin', 'Sin proveedor'], ['existente', 'Elegir proveedor'], ['nuevo', 'Proveedor nuevo']].forEach(([v, t]) =>
    modo.appendChild(h('label', null, h('input', { type: 'radio', name: 'modo-prov', value: v, checked: v === modoProv, onchange: () => { modoProv = v; pintarProv(); } }), t)));
  pintarProv();

  // ---- buscador de artículos
  const buscar = h('input', { class: 'input', type: 'search', placeholder: 'Buscá por código, modelo, color o talle y tocá para agregar', autocomplete: 'off' });
  const resultados = h('div', { class: 'resultados', hidden: true });
  let encontrados = [], foco = 0;
  const mini = r => h('div', { class: 'mini' }, r ? h('img', { src: fotos.url(r, true), alt: '', loading: 'lazy' }) : icono('imagen'));
  const pintarResultados = () => {
    vaciar(resultados);
    resultados.hidden = !encontrados.length;
    encontrados.forEach((v, i) => resultados.appendChild(h('button', {
      type: 'button', class: i === foco ? 'foco' : '', onmousedown: e => e.preventDefault(), onclick: () => agregar(v),
    }, mini(v.foto), h('div', { style: { flex: 1, minWidth: 0 } }, h('strong', null, `${v.modelo} · Talle ${v.talle}`),
      h('div', { class: 'tenue' }, `${v.color} · `, h('span', { class: 'codigo' }, v.codigo))),
      h('span', { class: 'tenue num' }, `Stock ${num(v.fisico)}`))));
  };
  let ocultar;
  buscar.addEventListener('input', () => {
    clearTimeout(ocultar);
    const texto = normal(buscar.value).trim(), q = texto.split(/\s+/).filter(Boolean);
    encontrados = q.length ? activas.filter(v => q.every(w => normal(`${textoCodigo(v.codigo)} ${v.modelo} ${v.marca || ''} ${v.color} talle ${v.talle}`).includes(w))) : [];
    // un código escrito o escaneado completo va primero (BOT-0001-01-40 antes que BOT-0001-01-40.5)
    encontrados.sort((a, b) => esCodigo(b.codigo, texto) - esCodigo(a.codigo, texto));
    encontrados = encontrados.slice(0, 12);
    foco = 0; pintarResultados();
  });
  buscar.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { foco = Math.min(encontrados.length - 1, foco + 1); pintarResultados(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { foco = Math.max(0, foco - 1); pintarResultados(); e.preventDefault(); }
    if (e.key === 'Enter') { e.preventDefault(); if (encontrados[foco]) agregar(encontrados[foco]); }
    if (e.key === 'Escape') { encontrados = []; pintarResultados(); }
  });
  // se cierra al salir del buscador (con una pausa para que el toque en un resultado llegue a registrarse)
  buscar.addEventListener('blur', () => { ocultar = setTimeout(() => { if (document.activeElement !== buscar) resultados.hidden = true; }, 150); });
  buscar.addEventListener('focus', () => { clearTimeout(ocultar); if (encontrados.length) resultados.hidden = false; });

  // ---- artículos de la entrada
  const cuerpo = h('tbody');
  const totales = h('div', { class: 'tenue num', style: { fontWeight: 700 } });
  function agregar(v, cantidad = 1, escaneado = false) {
    let it = items.find(x => x.v.id === v.id);
    if (it) it.cantidad += cantidad; else items.push(it = { v, cantidad, costo: null });
    buscar.value = ''; encontrados = []; pintarResultados(); pintarItems();
    const fila = cuerpo.querySelector(`[data-id="${v.id}"]`);
    if (escaneado) { document.activeElement?.blur(); destacar(fila); }   // el próximo escaneo no cae en un campo
    else setTimeout(() => fila?.querySelector('.input-cant')?.select(), 0);
  }
  // cada caja que se escanea suma una unidad
  escaner(({ clave }) => {
    const v = activas.find(x => esDeClave(x.codigo, clave));
    if (!v) return aviso(`No hay ningún producto activo con el código ${clave}.`, 'error');
    agregar(v, 1, true);
  });
  function pintarTotales() {
    const u = items.reduce((a, i) => a + (Number(i.cantidad) || 0), 0);
    const c = items.reduce((a, i) => a + (i.costo ? i.costo * (Number(i.cantidad) || 0) : 0), 0);
    totales.textContent = `${num(items.length)} ${items.length === 1 ? 'artículo' : 'artículos'} · ${num(u)} ${u === 1 ? 'unidad' : 'unidades'}${c ? ` · Costo ${gs(c)}` : ''}`;
  }
  function pintarItems() {
    vaciar(cuerpo).append(...items.map(it => {
      const cant = h('input', { class: 'input input-cant', type: 'number', min: 1, inputmode: 'numeric', value: it.cantidad,
        oninput: e => { it.cantidad = Math.max(0, parseInt(e.target.value, 10) || 0); pintarTotales(); } });
      const costo = inputGs(it.costo, { placeholder: 'Opcional', style: { width: '150px', height: '44px' } });
      costo.addEventListener('input', () => { it.costo = costo.valorGs(); pintarTotales(); });
      return h('tr', { 'data-id': it.v.id },
        h('td', { 'data-movil': 'ancho' }, h('div', { class: 'prod' }, mini(it.v.foto),
          h('div', null, h('strong', null, it.v.modelo), h('span', null, `${it.v.color} · `, h('span', { class: 'codigo' }, it.v.codigo))))),
        h('td', { class: 'cen', 'data-etq': 'Talle' }, h('strong', null, it.v.talle)),
        h('td', { class: 'der', 'data-etq': 'Cantidad' }, cant),
        h('td', { class: 'der', 'data-etq': 'Costo unit.' }, costo),
        h('td', { class: 'der' }, h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Quitar', onclick: () => { items.splice(items.indexOf(it), 1); pintarItems(); } }, icono('borrar'))));
    }));
    tabla.hidden = !items.length; sinItems.hidden = !!items.length;
    pintarTotales();
  }
  const tabla = h('div', { class: 'tabla-env', hidden: true }, h('table', { class: 'tabla tabla-movil' },
    h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', { class: 'cen' }, 'Talle'), h('th', { class: 'der' }, 'Cantidad'), h('th', { class: 'der' }, 'Costo unitario'), h('th', null, ''))),
    cuerpo));
  const sinItems = h('div', { class: 'tarjeta-pad tenue' }, 'Agregá los artículos recibidos con el buscador.');

  // si viene desde una ficha, se ofrecen todos los talles de ese color
  const desdeColor = query.get('color');
  if (desdeColor) activas.filter(v => v.color_id === desdeColor).forEach(v => items.push({ v, cantidad: 0, costo: null }));
  pintarItems();

  const nota = h('textarea', { class: 'input', placeholder: 'Opcional: número de remito, observaciones…', maxlength: 400 });
  const guardarBtn = h('button', { class: 'btn btn-primario', type: 'submit' }, icono('check'), 'Registrar entrada');

  // sin internet la entrada queda en el equipo (desde cualquier equipo) y se sube sola después
  const notaRed = h('div', { class: 'nota', hidden: true, style: { marginBottom: '20px' } });
  alSalir(sr.alCambiar(e => {
    notaRed.hidden = e.enLinea;
    notaRed.className = `nota${sr.hay006() ? '' : ' nota-alerta'}`;
    vaciar(notaRed).append(icono(sr.hay006() ? 'info' : 'alerta'), h('div', null, sr.hay006()
      ? 'Sin internet: la entrada queda guardada en este equipo, el stock ya la tiene en cuenta y se sube sola cuando vuelva la conexión.'
      : 'Sin internet todavía no se pueden guardar entradas: falta actualizar la base de datos. Esperá a que vuelva la conexión.'));
  }));

  async function guardar(e) {
    e.preventDefault();
    const validos = items.filter(i => i.cantidad > 0);
    if (!validos.length) return aviso('Agregá al menos un artículo con cantidad mayor a cero.', 'error');
    if (modoProv === 'existente' && !selProv.value) return aviso('Elegí el proveedor o marcá "Sin proveedor".', 'error');
    if (modoProv === 'nuevo' && !nomProv.value.trim()) return aviso('Escribí el nombre del proveedor nuevo.', 'error');
    guardarBtn.disabled = true; guardarBtn.textContent = 'Registrando…';
    try {
      const r = await db.rpc('registrar_compra', {
        id, fecha: fechaEl.value || hoyISO(), nota: nota.value, local_id: localEl ? Number(localEl.value) : undefined,
        proveedor_id: modoProv === 'existente' ? selProv.value : null,
        proveedor_nuevo: modoProv === 'nuevo' ? { id: provNuevoId, nombre: nomProv.value, telefono: telProv.value } : null,
        items: validos.map(i => ({ variante_id: i.v.id, cantidad: i.cantidad, costo_unitario: i.costo })),
      }, { sinRed: {
        local_id: localEl ? Number(localEl.value) : (porDefecto ?? locales[0]?.id ?? null),
        resumen: sr.resumenEntrada(validos, modoProv === 'existente' ? selProv.selectedOptions[0]?.textContent : modoProv === 'nuevo' ? nomProv.value.trim() : null),
      } });
      if (r.pendiente) {
        aviso('Entrada guardada en este equipo: el stock ya la tiene en cuenta y se sube sola cuando vuelva internet.');
        return ir('/compras');
      }
      aviso(`Entrada ${nEntrada(r.numero)} registrada: ${num(r.unidades)} unidades sumadas al stock${r.local && varios ? ` de ${r.local}` : ''}.`);
      ir('/compras/' + id);
    } catch (ex) {
      aviso(ex.message, 'error');
      guardarBtn.disabled = false; guardarBtn.replaceChildren(icono('check'), 'Registrar entrada');
    }
  }

  return h('form', { 'data-titulo': 'Nueva entrada', onsubmit: guardar, novalidate: true },
    h('div', { class: 'miga' }, h('a', { href: '#/compras' }, 'Compras'), '/', h('span', null, 'Nueva entrada')),
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Nueva entrada'), h('div', { class: 'sub' }, 'Suma al stock la mercadería recibida.'))),
    notaRed,
    h('div', { class: 'tarjeta tarjeta-pad', style: { marginBottom: '20px' } },
      h('div', { class: 'form-grid' }, campo('Fecha de recepción', fechaEl), localEl ? campo('Local que recibe', localEl) : h('div')),
      h('div', { class: 'campo-etq', style: { marginBottom: '10px' } }, 'Proveedor (opcional)'), modo, zonaProv),
    h('div', { class: 'tarjeta', style: { marginBottom: '20px' } },
      h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Artículos recibidos'), h('div', { class: 'acciones' }, totales)),
      h('div', { class: 'tarjeta-pad', style: { paddingBottom: '8px' } }, h('div', { class: 'buscador' }, h('div', { class: 'input-ico' }, icono('buscar'), buscar), resultados)),
      tabla, sinItems),
    h('div', { class: 'tarjeta tarjeta-pad' }, campo('Nota', nota)),
    h('div', { class: 'barra-guardar' }, h('a', { class: 'btn', href: '#/compras' }, 'Cancelar'), guardarBtn));
}
