// Lista de ventas y reservas, con filtros por estado y período, y los totales de lo que se ve.
import { db } from '../api.js';
import { h, icono, gs, num, fecha, nVenta, normal, vaciar, vacio, hoyISO } from '../ui.js';
import { chipVenta, chipSaldo } from '../ventas_comun.js';
import * as sr from '../sinred.js';

const ESTADOS = [
  ['', 'Todas'], ['reservada', 'Reservas'], ['entregada', 'Entregadas'], ['debe', 'Con saldo'],
  ['atrasada', 'Cuotas atrasadas'], ['devolver', 'Dinero para devolver'], ['cancelada', 'Canceladas y anuladas'],
];
const PERIODOS = [['hoy', 'Hoy'], ['7', 'Últimos 7 días'], ['mes', 'Este mes'], ['', 'Todo']];

export default async function ventas({ puede, ir, local, locales, nombreLocal, query }) {
  // sin internet se ve la lista guardada la última vez que se abrió (si no hay, solo lo que espera para subirse)
  let todas, sinLista = false;
  try { todas = await db.todos('v_ventas', { order: 'creada_en.desc' }); }
  catch (e) { if (e.code !== 'offline') throw e; todas = []; sinLista = true; }
  const filas = todas.filter(v => !local || v.local_id === local);
  const pendientes = [
    await sr.bloquePendientes(['crear_venta'], { local, titulo: 'Ventas hechas sin internet' }),
    sinLista ? h('div', { class: 'nota nota-alerta', style: { marginBottom: '20px' } }, icono('sinRed'),
      h('div', null, 'Sin internet: la lista de ventas se ve cuando vuelva la conexión (en este equipo no quedó guardada).')) : null,
  ];
  const varios = locales.length > 1, verLocal = varios && !local, verGanancia = puede('precios');

  const buscar = h('input', { class: 'input', type: 'search', placeholder: 'Buscar por número, cliente o teléfono…', 'aria-label': 'Buscar', value: query.get('q') || '' });
  const est = h('select', { class: 'select', 'aria-label': 'Estado' }, ESTADOS.map(([v, t]) => h('option', { value: v, selected: v === (query.get('estado') || '') }, t)));
  const per = h('select', { class: 'select', 'aria-label': 'Período' }, PERIODOS.map(([v, t]) => h('option', { value: v, selected: v === (query.get('periodo') ?? '') }, t)));
  const cuerpo = h('tbody'), resumen = h('div', { class: 'resumen-lista' });
  const masBtn = h('button', { class: 'btn', type: 'button', hidden: true });
  let limite = 100;

  const enPeriodo = v => {
    if (!per.value) return true;
    const d = new Date(v.creada_en), hoy = hoyISO();
    const dia = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (per.value === 'hoy') return dia === hoy;
    if (per.value === 'mes') return dia.slice(0, 7) === hoy.slice(0, 7);
    return Date.now() - d.getTime() < Number(per.value) * 86400000;
  };
  const enEstado = v => ({
    '': true, reservada: v.estado === 'reservada', entregada: v.estado === 'entregada', debe: v.debe > 0,
    atrasada: v.atrasado > 0, devolver: v.a_reintegrar > 0, cancelada: v.estado === 'cancelada',
  })[est.value];

  function aplicar() {
    const q = normal(buscar.value).split(/\s+/).filter(Boolean);
    const dig = buscar.value.replace(/\D/g, '');
    const l = filas.filter(v => enEstado(v) && enPeriodo(v) && (q.every(w => normal(`${nVenta(v.numero)} ${v.numero} ${v.cliente || 'mostrador'} ${v.creada_por}`).includes(w)) ||
      (dig.length >= 4 && String(v.cliente_telefono || '').replace(/\D/g, '').includes(dig))));
    const vivas = l.filter(v => v.estado !== 'cancelada');
    const suma = k => vivas.reduce((a, v) => a + (Number(v[k]) || 0), 0);
    vaciar(resumen).append(...[
      h('div', null, h('span', null, 'Ventas'), h('strong', { class: 'num' }, num(vivas.length))),
      h('div', null, h('span', null, 'Vendido'), h('strong', { class: 'num' }, gs(suma('total')))),
      h('div', null, h('span', null, 'Pagado'), h('strong', { class: 'num' }, gs(suma('neto')))),
      h('div', null, h('span', null, 'Por cobrar'), h('strong', { class: 'num' }, gs(suma('debe')))),
      verGanancia ? h('div', null, h('span', null, 'Ganancia'), h('strong', { class: 'num' }, gs(suma('ganancia')))) : null,
    ].filter(Boolean));
    vaciar(cuerpo).append(...l.slice(0, limite).map(v => h('tr', { class: `clic ${v.estado === 'cancelada' ? 'anulada' : ''}`, onclick: () => ir('/ventas/' + v.id) },
      h('td', null, h('strong', { class: 'codigo' }, nVenta(v.numero)), h('div', null, chipVenta(v))),
      h('td', { class: 'num', 'data-etq': 'Fecha' }, fecha(v.creada_en)),
      h('td', { 'data-movil': 'ancho' }, h('strong', null, v.cliente || 'Cliente de mostrador'),
        h('div', { class: 'tenue' }, `${num(v.unidades)} ${v.unidades === 1 ? 'artículo' : 'artículos'} · ${v.creada_por}${verLocal ? ` · ${v.local}` : ''}`)),
      h('td', { class: 'der num', 'data-etq': 'Total' }, h('strong', null, gs(v.total))),
      h('td', { class: 'der num', 'data-etq': 'Pagado' }, gs(v.neto)),
      verGanancia ? h('td', { class: 'der num', 'data-etq': 'Ganancia' }, v.ganancia == null ? '—' : gs(v.ganancia)) : null,
      h('td', null, chipSaldo(v, true)))));
    masBtn.hidden = l.length <= limite;
    masBtn.textContent = `Ver ${num(Math.min(100, l.length - limite))} más`;
    tabla.hidden = !l.length; nada.hidden = !!l.length;
  }
  masBtn.addEventListener('click', () => { limite += 100; aplicar(); });
  buscar.addEventListener('input', aplicar); est.addEventListener('change', aplicar); per.addEventListener('change', aplicar);

  const tabla = h('div', { class: 'tarjeta' }, h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' },
    h('thead', null, h('tr', null, h('th', null, 'Venta'), h('th', null, 'Fecha'), h('th', null, 'Cliente'),
      h('th', { class: 'der' }, 'Total'), h('th', { class: 'der' }, 'Pagado'), verGanancia ? h('th', { class: 'der' }, 'Ganancia') : null, h('th', null, 'Pago'))),
    cuerpo)));
  const nada = h('div', { class: 'tarjeta tarjeta-pad tenue' }, 'No hay ventas con estos filtros.');
  const nueva = puede('ventas') ? h('a', { class: 'btn btn-primario', href: '#/ventas/nueva' }, icono('mas'), 'Nueva venta') : null;

  if (!filas.length) {
    return h('div', { 'data-titulo': 'Ventas' },
      h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Ventas'), h('div', { class: 'sub' }, local ? `En ${nombreLocal(local)}.` : 'Ventas de mostrador y reservas.')),
        h('div', { class: 'acciones' }, nueva)),
      pendientes,
      sinLista ? null : vacio('Todavía no hay ventas', 'Registrá la primera con "Nueva venta": se la lleva en el acto o queda reservada con seña.', nueva?.cloneNode(true)));
  }
  aplicar();
  return h('div', { 'data-titulo': 'Ventas' },
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Ventas'), h('div', { class: 'sub' }, local ? `En ${nombreLocal(local)}.` : 'Ventas de mostrador y reservas.')),
      h('div', { class: 'acciones' }, h('a', { class: 'btn', href: '#/clientes' }, icono('cliente'), 'Clientes'), h('a', { class: 'btn', href: '#/caja' }, icono('caja'), 'Caja del día'), nueva)),
    pendientes,
    h('div', { class: 'filtros' }, h('div', { class: 'input-ico' }, icono('buscar'), buscar), est, per),
    h('div', { class: 'tarjeta resumen-lista-env' }, resumen),
    tabla, nada, h('div', { class: 'acciones-fila', style: { justifyContent: 'center', marginTop: '16px' } }, masBtn));
}
