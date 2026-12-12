// Compras: entradas de mercadería (lista y detalle con anulación) y proveedores.
import { db, fotos } from '../api.js';
import { h, icono, num, gs, unidades, fecha, fechaHora, nEntrada, normal, vaciar, vacio, aviso, ventana, campo, uuid } from '../ui.js';
import * as sr from '../sinred.js';

const pestanas = activa => h('div', { class: 'pestanas' },
  h('a', { href: '#/compras', class: activa === 'entradas' ? 'activo' : '' }, 'Entradas de mercadería'),
  h('a', { href: '#/compras/proveedores', class: activa === 'proveedores' ? 'activo' : '' }, 'Proveedores'));

export default async function compras(ctx) {
  if (ctx.extra === 'proveedores') return proveedores(ctx);
  if (ctx.extra === 'detalle') return detalle(ctx);
  return lista(ctx);
}

async function lista({ puede, ir, locales, local, nombreLocal }) {
  const varios = locales.length > 1;
  let todas, sinLista = false;
  try { todas = await db.todos('v_compras', { order: 'creado_en.desc' }); }
  catch (e) { if (e.code !== 'offline') throw e; todas = []; sinLista = true; }
  // lo cargado sin internet: ya suma al stock de este equipo y se pueden imprimir sus etiquetas
  const pendientes = [
    await sr.bloquePendientes(['registrar_compra'], { local: varios ? local : null, titulo: 'Entradas hechas sin internet',
      accion: o => h('a', { class: 'btn btn-chico', href: `#/etiquetas?op=${o.id}` }, icono('barras'), 'Etiquetas') }),
    sinLista ? h('div', { class: 'nota nota-alerta', style: { marginBottom: '20px' } }, icono('sinRed'),
      h('div', null, 'Sin internet: la lista de entradas se ve cuando vuelva la conexión (en este equipo no quedó guardada).')) : null,
  ];
  // con un local elegido se ven las entradas de ese local
  const filas = varios && local ? todas.filter(c => c.local_id === local) : todas;
  const buscar = h('input', { class: 'input', type: 'search', placeholder: 'Buscar por número o proveedor…', 'aria-label': 'Buscar' });
  const est = h('select', { class: 'select', 'aria-label': 'Estado' },
    [['', 'Todas'], ['vigentes', 'Vigentes'], ['anuladas', 'Anuladas']].map(([v, t]) => h('option', { value: v }, t)));
  const cuerpo = h('tbody');
  const aplicar = () => {
    const q = normal(buscar.value).split(/\s+/).filter(Boolean);
    const l = filas.filter(c => (est.value !== 'vigentes' || !c.anulada_en) && (est.value !== 'anuladas' || c.anulada_en) &&
      q.every(w => normal(`${nEntrada(c.numero)} ${c.numero} ${c.proveedor || 'sin proveedor'} ${c.registrado_por}`).includes(w)));
    vaciar(cuerpo).append(...l.map(c => h('tr', { class: `clic ${c.anulada_en ? 'anulada' : ''}`, onclick: () => ir('/compras/' + c.id) },
      h('td', null, h('strong', { class: 'codigo' }, nEntrada(c.numero))),
      h('td', { class: 'num', 'data-etq': 'Fecha' }, fecha(c.fecha)),
      h('td', { 'data-movil': 'ancho' }, c.proveedor || h('span', { class: 'tenue' }, 'Sin proveedor')),
      varios && !local ? h('td', { 'data-etq': 'Local' }, c.local) : null,
      h('td', { class: 'der num', 'data-etq': 'Unidades' }, num(c.unidades)),
      h('td', { class: 'der num', 'data-etq': 'Costo', 'data-movil': c.costo_total ? null : 'ocultar' }, c.costo_total ? gs(c.costo_total) : h('span', { class: 'tenue' }, '—')),
      h('td', { 'data-etq': 'Registró' }, c.registrado_por),
      h('td', null, c.anulada_en ? h('span', { class: 'chip chip-peligro' }, 'Anulada') : h('span', { class: 'chip chip-ok' }, 'Registrada')))));
  };
  buscar.addEventListener('input', aplicar); est.addEventListener('change', aplicar);
  aplicar();
  const nueva = puede('compras') ? h('a', { class: 'btn btn-primario', href: '#/compras/nueva' }, icono('mas'), 'Nueva entrada') : null;
  return h('div', { 'data-titulo': 'Compras' },
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Compras'), h('div', { class: 'sub' },
      varios ? (local ? `Entradas de mercadería en ${nombreLocal(local)}.` : 'Entradas de mercadería de todos los locales.')
        : 'Cada entrada guarda la fecha, el proveedor (si hay) y las cantidades recibidas.')),
      h('div', { class: 'acciones' }, nueva)),
    pestanas('entradas'),
    pendientes,
    sinLista ? null : filas.length ? [
      h('div', { class: 'filtros' }, h('div', { class: 'input-ico' }, icono('buscar'), buscar), est),
      h('div', { class: 'tarjeta' }, h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' },
        h('thead', null, h('tr', null, h('th', null, 'Entrada'), h('th', null, 'Fecha'), h('th', null, 'Proveedor'),
          varios && !local ? h('th', null, 'Local') : null, h('th', { class: 'der' }, 'Unidades'), h('th', { class: 'der' }, 'Costo'), h('th', null, 'Registró'), h('th', null, 'Estado'))),
        cuerpo)))] : vacio(varios && local && todas.length ? `Sin entradas en ${nombreLocal(local)}` : 'Todavía no hay entradas',
          varios && local && todas.length ? 'Elegí "Todos los locales" arriba para ver las entradas de los otros locales.'
            : 'Cuando llegue mercadería, registrala acá para sumar el stock. El proveedor es opcional.', nueva?.cloneNode(true)));
}

async function detalle({ params, puede, ir, locales }) {
  const c = await db.rpc('detalle_compra', { id: params[0] });
  if (!c) throw new Error('La entrada no existe.');
  const mini = r => h('div', { class: 'mini' }, r ? h('img', { src: fotos.url(r, true), alt: '', loading: 'lazy' }) : icono('imagen'));
  // "12 pares y 9 unidades": el calzado se cuenta por par y lo demás por unidad
  const sumar = u => c.items.filter(i => i.unidad === u).reduce((a, i) => a + i.cantidad, 0);
  const sumado = [['par', sumar('par')], ['unidad', sumar('unidad')]].filter(x => x[1]).map(([u, n]) => unidades(n, u)).join(' y ');

  async function anular() {
    const motivo = h('textarea', { class: 'input', placeholder: 'Ej. Se cargó dos veces por error', maxlength: 300 });
    const ok = await ventana({
      titulo: `Anular ${nEntrada(c.numero)}`,
      cuerpo: [h('p', null, `Se descuentan del stock las ${num(c.unidades)} unidades de esta entrada. Queda registrado quién la anuló, cuándo y por qué.`),
        campo('Motivo de la anulación', motivo)],
      acciones: [{ texto: 'Cancelar', valor: false }, {
        texto: 'Anular entrada', clase: 'btn-peligro',
        accion: async () => {
          if (motivo.value.trim().length < 4) { aviso('Escribí el motivo de la anulación.', 'error'); motivo.focus(); return false; }
          await db.rpc('anular_compra', { id: c.id, motivo: motivo.value.trim() });
          return true;
        },
      }],
    });
    if (ok) { aviso('Entrada anulada. El stock se actualizó.'); ir('/compras/' + c.id + '?r=' + Date.now()); }
  }

  const dato = (etq, valor) => h('div', { class: 'dato' }, h('span', null, etq), h('strong', null, valor));
  const paso = (ico, clase, titulo, texto) => h('li', { class: clase }, h('span', { class: 'paso-ico' }, icono(ico)), h('div', null, h('strong', null, titulo), texto ? h('span', null, texto) : null));

  return h('div', { 'data-titulo': nEntrada(c.numero) },
    h('div', { class: 'miga' }, h('a', { href: '#/compras' }, 'Compras'), '/', h('span', null, nEntrada(c.numero))),
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Detalle de entrada')),
      h('div', { class: 'acciones' },
        !c.anulada_en ? h('a', { class: 'btn btn-primario', href: `#/etiquetas?compra=${c.id}` }, icono('barras'), 'Imprimir etiquetas') : null,
        !c.anulada_en && puede('anular') ? h('button', { class: 'btn btn-peligro', onclick: anular }, icono('anular'), 'Anular entrada') : null)),
    c.anulada_en ? h('div', { class: 'sello-anulada' }, icono('anular'),
      h('div', null, h('strong', null, `Anulada por ${c.anulada_por} el ${fechaHora(c.anulada_en)}`), h('div', null, `Motivo: ${c.motivo_anulacion}`))) : null,
    h('div', { class: 'tarjeta tarjeta-pad encabezado' },
      h('div', { class: 'encabezado-num' }, h('span', { class: 'numero' }, nEntrada(c.numero)),
        c.anulada_en ? h('span', { class: 'chip chip-peligro' }, 'Anulada') : h('span', { class: 'chip chip-ok' }, 'Registrada')),
      h('div', { class: 'datos-fila' },
        dato('Fecha de recepción', fecha(c.fecha)),
        c.local && locales.length > 1 ? dato('Local que recibió', c.local) : null,
        dato('Proveedor', c.proveedor || 'Sin proveedor'),
        dato('Registró', c.registrado_por),
        c.nota ? dato('Nota', c.nota) : null)),
    h('div', { class: 'tarjeta', style: { margin: '20px 0' } },
      h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' },
        h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', { class: 'cen' }, 'Talle'), h('th', { class: 'der' }, 'Cantidad'),
          h('th', { class: 'der' }, 'Costo unitario'), h('th', { class: 'der' }, 'Subtotal'))),
        h('tbody', null, c.items.map(i => h('tr', null,
          h('td', { 'data-movil': 'ancho' }, h('div', { class: 'prod' }, mini(i.foto),
            h('div', null, h('strong', null, i.modelo), h('span', null, `${i.color} · `, h('span', { class: 'codigo' }, i.codigo))))),
          h('td', { class: 'cen', 'data-etq': 'Talle' }, h('strong', null, i.talle)),
          h('td', { class: 'der num', 'data-etq': 'Cantidad' }, h('strong', null, unidades(i.cantidad, i.unidad))),
          h('td', { class: 'der num', 'data-etq': 'Costo unit.', 'data-movil': i.costo_unitario == null ? 'ocultar' : null }, i.costo_unitario == null ? '—' : gs(i.costo_unitario)),
          h('td', { class: 'der num', 'data-etq': 'Subtotal', 'data-movil': i.costo_unitario == null ? 'ocultar' : null }, i.costo_unitario == null ? '—' : gs(i.costo_unitario * i.cantidad)))))))),
    h('div', { class: 'rejilla-2', style: { alignItems: 'start' } },
      h('div', { class: 'tarjeta tarjeta-pad' }, h('h2', { style: { fontSize: '22px', marginBottom: '14px' } }, 'Seguimiento'),
        h('ul', { class: 'seguimiento' },
          paso('check', 'hecho', `Entrada registrada por ${c.registrado_por}`, fechaHora(c.creado_en)),
          paso('check', 'hecho', `Stock sumado: ${sumado}`, `${num(c.items.length)} ${c.items.length === 1 ? 'artículo' : 'artículos'}`),
          c.anulada_en ? paso('anular', 'anulado', `Anulada por ${c.anulada_por}: el stock volvió atrás`, `${fechaHora(c.anulada_en)} · Motivo: ${c.motivo_anulacion}`) : null)),
      h('div', { class: 'tarjeta' },
        h('div', { class: 'total-fila' }, h('span', null, 'Unidades'), h('strong', { class: 'num' }, num(c.unidades))),
        h('div', { class: 'total-fila total' }, h('span', null, 'Costo total'), h('strong', { class: 'num' }, c.costo_total ? gs(c.costo_total) : '—')))));
}

export async function editarProveedor(p) {
  const nombre = h('input', { class: 'input', value: p?.nombre || '', maxlength: 120 });
  const telefono = h('input', { class: 'input', value: p?.telefono || '', inputmode: 'tel', placeholder: 'Ej. 0981 123 456' });
  const notas = h('textarea', { class: 'input', maxlength: 400 }, p?.notas || '');
  return ventana({
    titulo: p ? 'Editar proveedor' : 'Nuevo proveedor',
    cuerpo: [campo('Nombre', nombre), campo('Teléfono', telefono), campo('Notas', notas)],
    acciones: [{ texto: 'Cancelar', valor: null }, {
      texto: 'Guardar', clase: 'btn-primario',
      accion: async () => {
        if (!nombre.value.trim()) { aviso('Escribí el nombre del proveedor.', 'error'); return false; }
        return db.rpc('guardar_proveedor', { id: p?.id || uuid(), nombre: nombre.value, telefono: telefono.value, notas: notas.value });
      },
    }],
  });
}

async function proveedores({ puede }) {
  const raiz = h('div', { 'data-titulo': 'Proveedores' });
  const cuerpo = h('div');
  const cargar = async () => {
    const filas = await db.select('v_proveedores', { order: 'nombre.asc' });
    vaciar(cuerpo).appendChild(filas.length ? h('div', { class: 'tarjeta' }, h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' },
      h('thead', null, h('tr', null, h('th', null, 'Proveedor'), h('th', null, 'Teléfono'), h('th', { class: 'der' }, 'Compras'), h('th', null, 'Última compra'), h('th', null, ''))),
      h('tbody', null, filas.map(p => h('tr', null,
        h('td', { 'data-movil': 'ancho' }, h('strong', null, p.nombre), p.notas ? h('div', { class: 'tenue' }, p.notas) : null),
        h('td', { 'data-etq': 'Teléfono' }, p.telefono || '—'),
        h('td', { class: 'der num', 'data-etq': 'Compras' }, num(p.compras)),
        h('td', { class: 'num', 'data-etq': 'Última' }, p.ultima_compra ? fecha(p.ultima_compra) : '—'),
        h('td', { class: 'der' }, puede('compras') ? h('button', { class: 'btn btn-chico', onclick: async () => { if (await editarProveedor(p)) { aviso('Proveedor actualizado.'); cargar(); } } }, icono('editar'), 'Editar') : null)))))))
      : vacio('Sin proveedores', 'Podés agregarlos acá o al registrar una entrada. El proveedor es opcional en cada entrada.'));
  };
  await cargar();
  raiz.append(
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Compras'), h('div', { class: 'sub' }, 'Proveedores con los que trabaja el local.')),
      h('div', { class: 'acciones' }, puede('compras') ? h('button', { class: 'btn btn-primario', onclick: async () => { if (await editarProveedor()) { aviso('Proveedor guardado.'); cargar(); } } }, icono('mas'), 'Nuevo proveedor') : null)),
    pestanas('proveedores'), cuerpo);
  return raiz;
}
