// Caja del día: lo cobrado y lo devuelto por medio de pago, por persona y uno por uno.
import { db } from '../api.js';
import { h, icono, gs, num, fecha, nVenta, vaciar, hoyISO, diaISO, MEDIOS } from '../ui.js';
import { cola } from '../sinred.js';

export default async function caja({ puede, ir, local, locales, nombreLocal, query }) {
  const dia = query.get('fecha') || hoyISO();
  // sin internet: la caja guardada (si se abrió antes) o vacía, y aparte lo cobrado que todavía no se subió
  let sinDatos = false;
  const c = await db.rpc('caja_dia', { fecha: dia, local_id: local || null }).catch(e => {
    if (e.code !== 'offline') throw e;
    sinDatos = true;
    return { cobrado: 0, reintegrado: 0, vendido: 0, ventas: 0, ganancia: null, por_persona: [], movimientos: [],
      por_medio: Object.keys(MEDIOS).map(medio => ({ medio, cobrado: 0, reintegrado: 0, neto: 0 })) };
  });
  const enCola = (await cola()).filter(o => o.tipo === 'crear_venta' && diaISO(o.hecha_en) === dia && (!local || o.local_id === local));
  const pagosCola = enCola.flatMap(o => o.datos.pagos || []);
  const cobradoCola = pagosCola.reduce((a, p) => a + p.monto, 0), efectivoCola = pagosCola.filter(p => p.medio === 'efectivo').reduce((a, p) => a + p.monto, 0);
  const notaCola = enCola.length ? h('div', { class: 'nota nota-alerta', style: { marginBottom: '20px' } }, icono('reloj'), h('div', null,
    h('strong', null, `Sin subir todavía: ${num(enCola.length)} ${enCola.length === 1 ? 'venta hecha' : 'ventas hechas'} sin internet`),
    ` con ${gs(cobradoCola)} cobrados${efectivoCola ? ` (${gs(efectivoCola)} en efectivo)` : ''}. Se suman acá cuando vuelva la conexión. `,
    h('a', { href: '#/sin-internet' }, 'Ver'))) : null;
  const varios = locales.length > 1, verGanancia = puede('precios') && c.ganancia != null;
  const hora = d => new Date(d).toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });
  const elegirDia = h('input', { class: 'input', type: 'date', value: dia, max: hoyISO(), 'aria-label': 'Día',
    onchange: e => { if (e.target.value) ir(`/caja?fecha=${e.target.value}`); } });
  const efectivo = c.por_medio.find(m => m.medio === 'efectivo') || { neto: 0 };
  const metrica = (t, valor, sub, ico, clase = '') => h('div', { class: 'tarjeta metrica' }, h('div', { class: `metrica-ico ${clase}` }, icono(ico)),
    h('div', { class: 'metrica-txt' }, h('span', null, t), h('strong', { class: 'dinero' }, valor), h('small', null, sub)));

  return h('div', { 'data-titulo': 'Caja del día' },
    h('div', { class: 'miga' }, h('a', { href: '#/ventas' }, 'Ventas'), '/', h('span', null, 'Caja del día')),
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Caja del día'),
      h('div', { class: 'sub' }, `${dia === hoyISO() ? 'Hoy' : fecha(dia)}${varios ? ` · ${local ? nombreLocal(local) : 'Todos los locales'}` : ''}`)),
      h('div', { class: 'acciones' }, campo2('Día', elegirDia))),
    sinDatos ? h('div', { class: 'nota nota-alerta', style: { marginBottom: '20px' } }, icono('sinRed'),
      h('div', null, 'Sin conexión: lo cobrado con internet este día se ve cuando vuelva la conexión.')) : null,
    notaCola,
    h('div', { class: 'metricas metricas-4' },
      metrica('Cobrado', gs(c.cobrado), `${num(c.movimientos.filter(m => m.tipo === 'cobro' && !m.anulado_en).length)} cobros`, 'dinero'),
      metrica('Efectivo en caja', gs(efectivo.neto), c.reintegrado > 0 ? 'ya descontado lo devuelto' : 'cobrado en efectivo', 'caja'),
      metrica('Vendido', gs(c.vendido), `${num(c.ventas)} ${c.ventas === 1 ? 'venta' : 'ventas'} del día`, 'ventas'),
      verGanancia ? metrica('Ganancia', gs(c.ganancia), 'de las ventas del día', 'estrella')
        : metrica('Devuelto', gs(c.reintegrado), 'a clientes', 'cambio', c.reintegrado > 0 ? 'alerta' : '')),
    h('div', { class: 'rejilla-2', style: { alignItems: 'start' } },
      h('div', { class: 'tarjeta' },
        h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Por medio de pago')),
        h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' },
          h('thead', null, h('tr', null, h('th', null, 'Medio'), h('th', { class: 'der' }, 'Cobrado'), h('th', { class: 'der' }, 'Devuelto'), h('th', { class: 'der' }, 'Queda'))),
          h('tbody', null, c.por_medio.map(m => h('tr', { class: m.cobrado || m.reintegrado ? '' : 'apagada' },
            h('td', { 'data-movil': 'ancho' }, h('strong', null, MEDIOS[m.medio])), h('td', { class: 'der num', 'data-etq': 'Cobrado' }, gs(m.cobrado)),
            h('td', { class: 'der num', 'data-etq': 'Devuelto' }, m.reintegrado ? `− ${gs(m.reintegrado)}` : '—'),
            h('td', { class: 'der num', 'data-etq': 'Queda' }, h('strong', null, gs(m.neto))))),
            h('tr', { class: 'fila-total' }, h('td', { 'data-movil': 'ancho' }, h('strong', null, 'Total')), h('td', { class: 'der num', 'data-etq': 'Cobrado' }, h('strong', null, gs(c.cobrado))),
              h('td', { class: 'der num', 'data-etq': 'Devuelto' }, c.reintegrado ? `− ${gs(c.reintegrado)}` : '—'),
              h('td', { class: 'der num', 'data-etq': 'Queda' }, h('strong', null, gs(c.cobrado - c.reintegrado)))))))),
      h('div', { class: 'tarjeta' },
        h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Por persona')),
        c.por_persona.length ? h('div', { class: 'lista-alertas' }, c.por_persona.map(p => h('div', { class: 'alerta-fila' },
          h('div', { style: { flex: 1 } }, h('strong', null, p.nombre)),
          h('div', { class: 'alerta-dato' }, h('strong', { class: 'num' }, gs(p.cobrado)), p.reintegrado ? h('small', null, `devolvió ${gs(p.reintegrado)}`) : null))))
          : h('div', { class: 'tarjeta-pad tenue' }, 'Nadie cobró este día.'))),
    h('div', { class: 'tarjeta', style: { marginTop: '20px' } },
      h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Movimientos'), h('span', { class: 'tenue' }, num(c.movimientos.length))),
      c.movimientos.length ? h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' },
        h('thead', null, h('tr', null, h('th', null, 'Hora'), h('th', null, 'Venta'), h('th', null, 'Medio'), varios && !local ? h('th', null, 'Local') : null,
          h('th', null, 'Quién'), h('th', { class: 'der' }, 'Monto'))),
        h('tbody', null, c.movimientos.map(m => h('tr', { class: `clic ${m.anulado_en ? 'anulada' : ''}`, onclick: () => ir('/ventas/' + m.venta_id) },
          h('td', { class: 'num' }, hora(m.en)),
          h('td', { 'data-movil': 'ancho' }, h('strong', null, `${m.tipo === 'cobro' ? 'Cobro' : 'Devolución'} · ${nVenta(m.venta_numero)}`),
            h('div', { class: 'tenue' }, m.cliente || 'Cliente de mostrador'), m.anulado_en ? h('div', { class: 'texto-peligro' }, `Anulado: ${m.motivo_anulacion}`) : null),
          h('td', { 'data-etq': 'Medio' }, MEDIOS[m.medio]),
          varios && !local ? h('td', { 'data-etq': 'Local' }, m.local) : null,
          h('td', { 'data-etq': 'Quién' }, m.por),
          h('td', { class: 'der num' }, h('strong', { style: { color: m.tipo === 'reintegro' ? 'var(--rojo)' : null } }, `${m.tipo === 'reintegro' ? '− ' : ''}${gs(m.monto)}`)))))))
        : h('div', { class: 'tarjeta-pad tenue' }, 'No hubo cobros ni devoluciones este día.')));
}

const campo2 = (etq, control) => h('label', { class: 'campo campo-linea' }, h('span', { class: 'campo-etq' }, etq), control);
