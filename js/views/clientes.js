// Clientes: lista con lo que deben y la ficha de cada uno (compras, cobros y saldo).
import { db } from '../api.js';
import { h, icono, gs, num, fecha, fechaHora, nVenta, normal, vaciar, vacio, aviso, MEDIOS } from '../ui.js';
import { chipVenta, chipSaldo, dialogoCliente, enlaceWhatsapp, textoFrecuencia } from '../ventas_comun.js';

export default async function clientes(ctx) {
  return ctx.extra === 'ficha' ? ficha(ctx) : lista(ctx);
}

async function lista({ puede, ir }) {
  const todos = await db.todos('v_clientes', { order: 'nombre.asc' });
  const buscar = h('input', { class: 'input', type: 'search', placeholder: 'Buscar por nombre o teléfono…', 'aria-label': 'Buscar' });
  const filtro = h('select', { class: 'select', 'aria-label': 'Filtro' },
    [['', 'Todos'], ['debe', 'Con deuda'], ['atrasado', 'Con cuotas atrasadas'], ['devolver', 'Hay que devolverles dinero'], ['reservas', 'Con reservas']].map(([v, t]) => h('option', { value: v }, t)));
  const cuerpo = h('tbody');
  const aplicar = () => {
    const q = normal(buscar.value).split(/\s+/).filter(Boolean), dig = buscar.value.replace(/\D/g, '');
    const l = todos.filter(c => ({ '': true, debe: c.debe > 0, atrasado: c.atrasado > 0, devolver: c.a_reintegrar > 0, reservas: c.reservas > 0 })[filtro.value] &&
      (q.every(w => normal(c.nombre).includes(w)) || (dig.length >= 3 && String(c.telefono || '').replace(/\D/g, '').includes(dig))));
    vaciar(cuerpo).append(...l.map(c => h('tr', { class: 'clic', onclick: () => ir('/clientes/' + c.id) },
      h('td', { 'data-movil': 'ancho' }, h('strong', null, c.nombre), c.telefono ? h('div', { class: 'tenue' }, c.telefono) : null),
      h('td', { class: 'der num', 'data-etq': 'Compras' }, num(c.ventas)),
      h('td', { class: 'der num', 'data-etq': 'Comprado' }, gs(c.comprado)),
      h('td', { class: 'num', 'data-etq': 'Última' }, c.ultima_compra ? fecha(c.ultima_compra) : '—'),
      h('td', null, c.a_reintegrar > 0 ? h('span', { class: 'chip chip-peligro chip-chico' }, `Devolver ${gs(c.a_reintegrar)}`)
        : c.atrasado > 0 ? h('span', { class: 'chip chip-peligro chip-chico' }, `Atrasado ${gs(c.atrasado)}`)
        : c.debe > 0 ? h('span', { class: 'chip chip-alerta chip-chico' }, `Debe ${gs(c.debe)}`)
        : c.reservas > 0 ? h('span', { class: 'chip chip-chico' }, `${num(c.reservas)} ${c.reservas === 1 ? 'reserva' : 'reservas'}`) : null))));
  };
  buscar.addEventListener('input', aplicar); filtro.addEventListener('change', aplicar);
  aplicar();
  const nuevo = puede('ventas') || puede('cobros') ? h('button', { class: 'btn btn-primario', type: 'button', onclick: async () => {
    const c = await dialogoCliente();
    if (c?.pendiente) { aviso(`Sin internet: ${c.nombre} quedó guardado en este equipo y se sube cuando vuelva la conexión.`); ir('/clientes?r=' + Date.now()); }
    else if (c?.id) { aviso(`Cliente ${c.nombre} guardado.`); ir('/clientes/' + c.id); }
  } }, icono('mas'), 'Nuevo cliente') : null;
  const deben = todos.reduce((a, c) => a + c.debe, 0);
  return h('div', { 'data-titulo': 'Clientes' },
    h('div', { class: 'miga' }, h('a', { href: '#/ventas' }, 'Ventas'), '/', h('span', null, 'Clientes')),
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Clientes'),
      h('div', { class: 'sub' }, todos.length ? `${num(todos.length)} clientes · deben ${gs(deben)} en total` : 'Las personas a las que se les vende con reserva o cuotas.')),
      h('div', { class: 'acciones' }, nuevo)),
    todos.length ? [
      h('div', { class: 'filtros' }, h('div', { class: 'input-ico' }, icono('buscar'), buscar), filtro),
      h('div', { class: 'tarjeta' }, h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' },
        h('thead', null, h('tr', null, h('th', null, 'Cliente'), h('th', { class: 'der' }, 'Compras'), h('th', { class: 'der' }, 'Comprado'),
          h('th', null, 'Última compra'), h('th', null, 'Saldo'))),
        cuerpo)))]
      : vacio('Todavía no hay clientes', 'Se cargan al hacer una venta o con "Nuevo cliente".', nuevo?.cloneNode(true)));
}

async function ficha({ params, puede, ir }) {
  const [rc, ventas, pagos] = await Promise.all([
    db.select('v_clientes', { id: `eq.${params[0]}` }),
    db.todos('v_ventas', { cliente_id: `eq.${params[0]}`, order: 'creada_en.desc' }),
    db.todos('v_pagos', { cliente_id: `eq.${params[0]}`, order: 'cobrado_en.desc' }),
  ]);
  const c = rc?.[0];
  if (!c) throw new Error('El cliente no existe.');
  const editar = async () => {
    const r = await dialogoCliente(c);
    if (r?.pendiente) aviso('Sin internet: los cambios quedaron guardados en este equipo y se suben cuando vuelva la conexión.');
    else if (r?.id) { aviso('Datos guardados.'); ir('/clientes/' + c.id + '?r=' + Date.now()); }
  };
  const dato = (etq, valor) => h('div', { class: 'dato' }, h('span', null, etq), h('strong', null, valor));
  const pendientes = ventas.filter(v => v.debe > 0 || v.a_reintegrar > 0 || v.estado === 'reservada');

  const filaVenta = v => h('tr', { class: `clic ${v.estado === 'cancelada' ? 'anulada' : ''}`, onclick: () => ir('/ventas/' + v.id) },
    h('td', null, h('strong', { class: 'codigo' }, nVenta(v.numero)), h('div', null, chipVenta(v))),
    h('td', { class: 'num', 'data-etq': 'Fecha' }, fecha(v.creada_en)),
    h('td', { class: 'der num', 'data-etq': 'Total' }, h('strong', null, gs(v.total))),
    h('td', { class: 'der num', 'data-etq': 'Pagado' }, gs(v.neto)),
    h('td', { 'data-movil': 'ancho' }, chipSaldo(v, true),
      v.plan_frecuencia && v.debe > 0 ? h('div', { class: 'tenue chico' }, `Plan ${textoFrecuencia(v.plan_frecuencia, 1)} · próxima ${gs(v.proxima_cuota_monto)} el ${fecha(v.proxima_cuota_fecha)}`) : null));
  const tablaVentas = l => h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' },
    h('thead', null, h('tr', null, h('th', null, 'Venta'), h('th', null, 'Fecha'), h('th', { class: 'der' }, 'Total'), h('th', { class: 'der' }, 'Pagado'), h('th', null, 'Saldo'))),
    h('tbody', null, l.map(filaVenta))));

  return h('div', { 'data-titulo': c.nombre },
    h('div', { class: 'miga' }, h('a', { href: '#/clientes' }, 'Clientes'), '/', h('span', null, c.nombre)),
    h('div', { class: 'cab' }, h('div', null, h('h1', null, c.nombre),
      h('div', { class: 'sub' }, c.telefono ? enlaceWhatsapp(c.telefono) : 'Sin teléfono', c.direccion ? h('span', null, c.direccion) : null)),
      h('div', { class: 'acciones' },
        puede('ventas') || puede('cobros') ? h('button', { class: 'btn', type: 'button', onclick: editar }, icono('editar'), 'Editar datos') : null,
        puede('ventas') ? h('a', { class: 'btn btn-primario', href: `#/ventas/nueva?cliente=${c.id}` }, icono('mas'), 'Nueva venta') : null)),
    h('div', { class: 'metricas metricas-4' },
      [['Comprado', gs(c.comprado), `${num(c.ventas)} ${c.ventas === 1 ? 'compra' : 'compras'}`, 'ventas', ''],
       ['Pagado', gs(c.pagado), 'en total', 'dinero', ''],
       ['Debe', gs(c.debe), c.atrasado > 0 ? `${gs(c.atrasado)} atrasado` : 'al día', 'reloj', c.atrasado > 0 ? 'alerta' : ''],
       [c.a_reintegrar > 0 ? 'Hay que devolverle' : 'Reservas', c.a_reintegrar > 0 ? gs(c.a_reintegrar) : num(c.reservas), c.a_reintegrar > 0 ? 'de cancelaciones o devoluciones' : 'esperando que las retire', c.a_reintegrar > 0 ? 'cambio' : 'reloj', c.a_reintegrar > 0 ? 'alerta' : '']]
        .map(([t, valor, sub, ico, clase]) => h('div', { class: 'tarjeta metrica' }, h('div', { class: `metrica-ico ${clase}` }, icono(ico)),
          h('div', { class: 'metrica-txt' }, h('span', null, t), h('strong', { class: 'dinero' }, valor), h('small', null, sub))))),
    c.nota ? h('div', { class: 'nota', style: { marginBottom: '20px' } }, icono('info'), h('div', null, c.nota)) : null,
    pendientes.length ? h('div', { class: 'tarjeta', style: { marginBottom: '20px' } },
      h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Pendiente'), h('span', { class: 'chip chip-alerta' }, num(pendientes.length))), tablaVentas(pendientes)) : null,
    h('div', { class: 'rejilla-2', style: { alignItems: 'start' } },
      h('div', { class: 'tarjeta' }, h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Todas sus compras')),
        ventas.length ? tablaVentas(ventas) : h('div', { class: 'tarjeta-pad tenue' }, 'Todavía no compró nada.')),
      h('div', { class: 'tarjeta' }, h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Cobros')),
        pagos.length ? h('div', null, pagos.map(p => h('a', { class: `fila-dinero ${p.anulado_en ? 'anulada' : ''}`, href: '#/ventas/' + p.venta_id, style: { color: 'inherit' } },
          h('div', { class: 'fila-dinero-ico' }, icono('dinero')),
          h('div', { style: { flex: 1, minWidth: 0 } }, h('strong', null, `${nVenta(p.venta_numero)} · ${MEDIOS[p.medio]}`),
            h('div', { class: 'tenue' }, `${fechaHora(p.cobrado_en)} · ${p.cobrado_por}${p.anulado_en ? ' · anulado' : ''}`)),
          h('strong', { class: 'num' }, gs(p.monto)))))
          : h('div', { class: 'tarjeta-pad tenue' }, 'Todavía no hay cobros.'))),
    h('div', { class: 'tenue', style: { marginTop: '16px', fontSize: '14px' } }, `Cliente desde el ${fecha(c.creado_en)} · lo cargó ${c.creado_por}`));
}
