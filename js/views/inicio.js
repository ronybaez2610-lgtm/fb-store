// Inicio: resumen del día, alertas de reposición, últimas entradas y anulaciones.
import { db, fotos } from '../api.js';
import { h, icono, num, unidades, fecha, fechaHora, nEntrada } from '../ui.js';
import { TIENDA } from '../config.js';

function metrica(ico, titulo, valor, pie, alerta = false) {
  return h('div', { class: 'tarjeta metrica' },
    h('div', { class: `metrica-ico ${alerta ? 'alerta' : ''}` }, icono(ico)),
    h('div', { class: 'metrica-txt' }, h('span', null, titulo), h('strong', null, valor), pie ? h('small', null, pie) : null));
}

function mini(ruta) {
  return h('div', { class: 'mini' }, ruta ? h('img', { src: fotos.url(ruta, true), alt: '', loading: 'lazy', decoding: 'async' }) : icono('imagen'));
}

export default async function inicio({ puede, ir }) {
  const r = await db.rpc('resumen_inicio');

  const alertas = h('div', { class: 'tarjeta' },
    h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Alertas de reposición'),
      r.alertas_total ? h('span', { class: 'chip chip-alerta' }, icono('alerta'), `${num(r.alertas_total)}`) : null,
      h('div', { class: 'acciones' }, h('a', { class: 'btn btn-chico', href: '#/inventario?estado=alerta' }, 'Ver en inventario'))),
    r.alertas.length
      ? h('div', { class: 'lista-alertas' }, r.alertas.map(a => h('a', { class: 'alerta-fila', href: '#/inventario?q=' + encodeURIComponent(a.codigo) },
          h('div', { class: 'prod' }, mini(a.foto),
            h('div', null, h('strong', null, a.modelo), h('span', null, `Talle ${a.talle} · ${a.color}`), h('span', { class: 'codigo' }, a.codigo))),
          h('div', { class: 'alerta-dato' },
            h('span', { class: `chip chip-chico ${a.disponible <= 0 ? 'chip-peligro' : 'chip-alerta'}` }, `Faltan ${unidades(a.stock_minimo - a.disponible, a.unidad)}`),
            h('small', { class: 'num' }, `Hay ${num(a.disponible)} · mínimo ${num(a.stock_minimo)}`)))))
      : h('div', { class: 'tarjeta-pad tenue' }, 'Todo en orden: ningún talle está por debajo de su stock mínimo.'));

  const entradas = h('div', { class: 'tarjeta' },
    h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Últimas entradas'),
      h('div', { class: 'acciones' }, h('a', { class: 'btn btn-chico', href: '#/compras' }, 'Ver todas'))),
    r.ultimas_entradas.length
      ? h('table', { class: 'tabla tabla-movil' }, h('tbody', null, r.ultimas_entradas.map(e => h('tr', { class: 'clic', onclick: () => ir('/compras/' + e.id) },
          h('td', null, h('strong', { class: 'codigo' }, nEntrada(e.numero)), h('div', { class: 'tenue' }, fecha(e.fecha))),
          h('td', null, e.proveedor || h('span', { class: 'tenue' }, 'Sin proveedor'), h('div', { class: 'tenue' }, e.registrado_por)),
          h('td', { class: 'der num' }, h('strong', null, num(e.unidades)), h('div', { class: 'tenue' }, 'recibidas'))))))
      : h('div', { class: 'tarjeta-pad tenue' }, 'Todavía no se registraron entradas de mercadería.'));

  const anulaciones = h('div', { class: 'tarjeta' },
    h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Anulaciones recientes')),
    r.anulaciones.length
      ? h('table', { class: 'tabla tabla-movil' }, h('tbody', null, r.anulaciones.map(a => h('tr', { class: 'clic', onclick: () => ir('/compras/' + a.id) },
          h('td', null, h('strong', null, a.referencia), h('div', { class: 'tenue' }, fechaHora(a.fecha))),
          h('td', { 'data-movil': 'ancho' }, h('div', null, h('span', { class: 'tenue' }, 'Motivo: '), a.motivo)),
          h('td', { class: 'der' }, h('span', { class: 'tenue' }, 'Anuló: '), h('strong', null, a.responsable))))))
      : h('div', { class: 'tarjeta-pad tenue' }, 'No hay anulaciones.'));

  const ventas = h('div', { class: 'tarjeta tarjeta-pad' },
    h('h2', { style: { marginBottom: '12px' } }, 'Ventas y reservas'),
    h('div', { class: 'nota' }, icono('info'),
      h('div', null, 'Se habilitan en la próxima etapa. Acá vas a ver las ventas del día, las reservas activas y las que llevan 30 días sin seña para revisarlas.')));

  return h('div', { 'data-titulo': 'Inicio' },
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Resumen del día'),
      h('div', { class: 'sub' }, TIENDA.ciudad, h('span', null, '|'), h('span', { class: 'num' }, fecha(new Date()))))),
    h('div', { class: 'metricas metricas-4' },
      metrica('inventario', 'Calzado en stock', num(r.pares), `${r.pares === 1 ? 'par' : 'pares'} en el local`),
      metrica('productos', 'Remeras y accesorios', num(r.unidades), 'unidades en el local'),
      metrica('compras', 'Entradas de hoy', num(r.entradas_hoy), `${num(r.unidades_hoy)} recibidas`),
      metrica('alerta', 'Alertas de reposición', num(r.alertas_total), 'talles bajo el mínimo', r.alertas_total > 0)),
    h('div', { class: 'acciones-grandes' },
      puede('compras') ? h('button', { class: 'btn btn-primario btn-grande', onclick: () => ir('/compras/nueva') }, icono('mas'), 'Nueva entrada') : null,
      h('button', { class: 'btn btn-grande', onclick: () => ir('/inventario') }, icono('inventario'), 'Consultar stock')),
    h('div', { class: 'rejilla-2' }, alertas, entradas, anulaciones, ventas));
}
