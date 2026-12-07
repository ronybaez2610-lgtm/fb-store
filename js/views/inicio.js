// Inicio: resumen del día del local elegido (o de todos): ventas, cuotas atrasadas, reservas para revisar,
// pedidos entre locales, envíos en camino, alertas de reposición, últimas entradas y anulaciones.
import { db, fotos } from '../api.js';
import { h, icono, num, gs, unidades, fecha, fechaHora, nEntrada, nEnvio, nPedido, nVenta, aviso } from '../ui.js';
import { TIENDA } from '../config.js';

function metrica(ico, titulo, valor, pie, alerta = false) {
  return h('div', { class: 'tarjeta metrica' },
    h('div', { class: `metrica-ico ${alerta ? 'alerta' : ''}` }, icono(ico)),
    h('div', { class: 'metrica-txt' }, h('span', null, titulo), h('strong', null, valor), pie ? h('small', null, pie) : null));
}

function mini(ruta) {
  return h('div', { class: 'mini' }, ruta ? h('img', { src: fotos.url(ruta, true), alt: '', loading: 'lazy', decoding: 'async' }) : icono('imagen'));
}

export default async function inicio({ puede, ir, locales, local, nombreLocal, perfil, ventas: conVentas }) {
  const varios = locales.length > 1;
  const sel = varios && local ? { local_id: local } : {};
  const [r, rv] = await Promise.all([db.rpc('resumen_inicio', sel), conVentas ? db.rpc('resumen_ventas', sel) : null]);
  const donde = !varios ? 'en el local' : local ? `en ${nombreLocal(local)}` : 'en los locales';

  // envíos que todavía no llegaron (de o hacia el local elegido)
  const enCamino = r.envios_en_camino || [];
  const envios = enCamino.length ? h('div', { class: 'tarjeta tarjeta-envios', style: { marginBottom: '24px' } },
    h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Envíos en camino'), h('span', { class: 'chip chip-alerta' }, num(enCamino.length)),
      h('div', { class: 'acciones' }, h('a', { class: 'btn btn-chico', href: '#/envios' }, 'Ver envíos'))),
    h('div', { class: 'lista-alertas' }, enCamino.map(e => h('div', { class: 'alerta-fila' },
      h('a', { class: 'prod', href: '#/envios/' + e.id, style: { color: 'inherit' } }, h('div', { class: 'envio-ico' }, icono('envio')),
        h('div', null, h('strong', null, `${e.origen} → ${e.destino}`),
          h('span', null, `${nEnvio(e.numero)} · ${num(e.unidades)} ${e.unidades === 1 ? 'unidad' : 'unidades'}`),
          h('span', null, `Envió ${e.enviado_por} · ${fechaHora(e.enviado_en)}`))),
      h('div', { class: 'alerta-dato' }, h('button', {
        class: 'btn btn-primario btn-chico', type: 'button',
        onclick: async ev => {
          const b = ev.currentTarget; b.disabled = true;
          try { await db.rpc('recibir_envio', { id: e.id }); aviso(`Llegada confirmada: ${nEnvio(e.numero)} sumado a ${e.destino}.`); ir('/?r=' + Date.now()); }
          catch (x) { aviso(x.message, 'error'); b.disabled = false; }
        },
      }, icono('check'), 'Llegó')))))) : null;

  // pedidos que todavía no se mandaron: los que le hacen al local (para mandar) y los que hizo (esperando)
  const lado = local ?? perfil.local_id ?? null;
  const pend = r.pedidos_pendientes || [];
  const pedidos = pend.length ? h('div', { class: 'tarjeta tarjeta-pedidos', style: { marginBottom: '24px' } },
    h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Pedidos entre locales'), h('span', { class: 'chip chip-alerta' }, num(pend.length)),
      h('div', { class: 'acciones' }, h('a', { class: 'btn btn-chico', href: '#/envios?ver=pedidos' }, 'Ver pedidos'))),
    h('div', { class: 'lista-alertas' }, pend.map(x => {
      const meToca = lado !== x.destino_id;       // lo tiene que mandar este local (o se mira desde todos)
      return h('div', { class: 'alerta-fila' },
        h('a', { class: 'prod', href: '#/pedidos/' + x.id, style: { color: 'inherit' } }, h('div', { class: 'envio-ico' }, icono('envio')),
          h('div', null, h('strong', null, meToca ? `${x.destino} pide ${num(x.unidades)} ${x.unidades === 1 ? 'unidad' : 'unidades'}` : `Pediste a ${x.origen}`),
            h('span', null, meToca ? `${nPedido(x.numero)} · a ${x.origen} · ${x.pedido_por}` : `${nPedido(x.numero)} · ${num(x.unidades)} ${x.unidades === 1 ? 'unidad apartada' : 'unidades apartadas'} · esperando que lo manden`),
            x.nota ? h('span', null, x.nota) : h('span', null, fechaHora(x.pedido_en)))),
        h('div', { class: 'alerta-dato' }, meToca && puede('enviar')
          ? h('a', { class: 'btn btn-primario btn-chico', href: '#/pedidos/' + x.id }, icono('envio'), 'Ver y mandar')
          : h('a', { class: 'btn btn-chico', href: '#/pedidos/' + x.id }, 'Ver')));
    }))) : null;

  const alertas = h('div', { class: 'tarjeta' },
    h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Alertas de reposición'),
      r.alertas_total ? h('span', { class: 'chip chip-alerta' }, icono('alerta'), `${num(r.alertas_total)}`) : null,
      h('div', { class: 'acciones' }, h('a', { class: 'btn btn-chico', href: '#/inventario?estado=alerta' }, 'Ver en inventario'))),
    r.alertas.length
      ? h('div', { class: 'lista-alertas' }, r.alertas.map(a => h('a', { class: 'alerta-fila', href: '#/inventario?q=' + encodeURIComponent(a.codigo) },
          h('div', { class: 'prod' }, mini(a.foto),
            h('div', null, h('strong', null, a.modelo), h('span', null, `Talle ${a.talle} · ${a.color}`),
              varios && a.por_local ? h('span', null, a.por_local.map(l => `${nombreLocal(l.local_id)} ${num(l.disponible)}`).join(' · '))
                : h('span', { class: 'codigo' }, a.codigo))),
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
          h('td', null, e.proveedor || h('span', { class: 'tenue' }, 'Sin proveedor'),
            h('div', { class: 'tenue' }, varios && !local && e.local ? `${e.local} · ${e.registrado_por}` : e.registrado_por)),
          h('td', { class: 'der num' }, h('strong', null, num(e.unidades)), h('div', { class: 'tenue' }, 'recibidas'))))))
      : h('div', { class: 'tarjeta-pad tenue' }, `Todavía no se registraron entradas de mercadería ${donde}.`));

  const anulaciones = h('div', { class: 'tarjeta' },
    h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Anulaciones recientes')),
    r.anulaciones.length
      ? h('table', { class: 'tabla tabla-movil' }, h('tbody', null, r.anulaciones.map(a => h('tr', { class: 'clic', onclick: () => ir((({ envio: '/envios/', pedido: '/pedidos/', venta: '/ventas/' })[a.tipo] ?? '/compras/') + a.id) },
          h('td', null, h('strong', null, a.referencia), h('div', { class: 'tenue' }, fechaHora(a.fecha))),
          h('td', { 'data-movil': 'ancho' }, h('div', null, h('span', { class: 'tenue' }, 'Motivo: '), a.motivo)),
          h('td', { class: 'der' }, h('span', { class: 'tenue' }, 'Anuló: '), h('strong', null, a.responsable))))))
      : h('div', { class: 'tarjeta-pad tenue' }, 'No hay anulaciones.'));

  // ---- ventas: lo de hoy y lo que pide atención (cuotas atrasadas, reservas sin seña, dinero para devolver)
  const filaVenta = (x, titulo, sub, dato) => h('a', { class: 'alerta-fila', href: '#/ventas/' + x.id, style: { color: 'inherit' } },
    h('div', { class: 'prod' }, h('div', { class: 'envio-ico' }, icono('ventas')), h('div', null, h('strong', null, titulo), h('span', null, sub))),
    h('div', { class: 'alerta-dato' }, dato));
  const atencion = [];
  if (rv?.atrasadas_total) atencion.push(h('div', { class: 'tarjeta tarjeta-atencion', style: { marginBottom: '24px' } },
    h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Cuotas atrasadas'), h('span', { class: 'chip chip-peligro' }, num(rv.atrasadas_total)),
      h('div', { class: 'acciones' }, h('a', { class: 'btn btn-chico', href: '#/ventas?estado=atrasada' }, 'Ver todas'))),
    h('div', { class: 'lista-alertas' }, rv.atrasadas.map(x => filaVenta(x, x.cliente,
      `${nVenta(x.numero)} · vencida el ${fecha(x.proxima_cuota_fecha)}${varios && !local ? ` · ${x.local}` : ''}`,
      [h('span', { class: 'chip chip-peligro chip-chico' }, gs(x.atrasado)), h('small', { class: 'num' }, `Debe ${gs(x.debe)} en total`)])))));
  if (rv?.revisar_total) atencion.push(h('div', { class: 'tarjeta tarjeta-atencion', style: { marginBottom: '24px' } },
    h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Reservas sin seña hace 30 días'), h('span', { class: 'chip chip-alerta' }, num(rv.revisar_total)),
      h('div', { class: 'acciones' }, h('a', { class: 'btn btn-chico', href: '#/ventas?estado=reservada' }, 'Ver reservas'))),
    h('div', { class: 'tarjeta-pad tenue', style: { paddingTop: 0, paddingBottom: '10px' } }, 'Decidí si se mantienen o se libera la mercadería.'),
    h('div', { class: 'lista-alertas' }, rv.revisar.map(x => filaVenta(x, x.cliente, `${nVenta(x.numero)} · reservada el ${fecha(x.creada_en)}`,
      [h('span', { class: 'chip chip-alerta chip-chico' }, 'Revisar'), h('small', { class: 'num' }, gs(x.total))])))));
  if (rv?.a_reintegrar?.length) atencion.push(h('div', { class: 'tarjeta tarjeta-atencion', style: { marginBottom: '24px' } },
    h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Dinero para devolver'), h('span', { class: 'chip chip-peligro' }, num(rv.a_reintegrar.length))),
    h('div', { class: 'lista-alertas' }, rv.a_reintegrar.map(x => filaVenta(x, x.cliente || 'Cliente de mostrador',
      `${nVenta(x.numero)} · ${x.estado === 'cancelada' ? 'cancelada' : 'devolución'}`, h('span', { class: 'chip chip-peligro chip-chico' }, gs(x.a_reintegrar)))))));

  const ventas = rv ? h('div', { class: 'tarjeta' },
    h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Ventas de hoy'),
      h('div', { class: 'acciones' }, h('a', { class: 'btn btn-chico', href: '#/ventas?periodo=hoy' }, 'Ver ventas'), h('a', { class: 'btn btn-chico', href: '#/caja' }, 'Caja'))),
    h('div', { class: 'mini-metricas' },
      h('div', null, h('span', null, 'Ventas'), h('strong', { class: 'num' }, num(rv.ventas_hoy))),
      h('div', null, h('span', null, 'Vendido'), h('strong', { class: 'num' }, gs(rv.vendido_hoy))),
      h('div', null, h('span', null, 'Cobrado'), h('strong', { class: 'num' }, gs(rv.cobrado_hoy))),
      puede('precios') && rv.ganancia_hoy != null ? h('div', null, h('span', null, 'Ganancia'), h('strong', { class: 'num' }, gs(rv.ganancia_hoy))) : null,
      h('div', null, h('span', null, 'Reservas activas'), h('strong', { class: 'num' }, num(rv.reservas))),
      h('div', null, h('span', null, 'Por cobrar'), h('strong', { class: 'num' }, gs(rv.por_cobrar)))))
    : h('div', { class: 'tarjeta tarjeta-pad' },
      h('h2', { style: { marginBottom: '12px' } }, 'Ventas y reservas'),
      h('div', { class: 'nota' }, icono('info'),
        h('div', null, 'Para empezar a vender, falta ejecutar sql/005_ventas.sql en Supabase.')));

  const botones = [
    conVentas && puede('ventas') ? h('button', { class: 'btn btn-primario btn-grande', onclick: () => ir('/ventas/nueva') }, icono('ventas'), 'Nueva venta') : null,
    puede('compras') ? h('button', { class: `btn ${conVentas && puede('ventas') ? '' : 'btn-primario'} btn-grande`, onclick: () => ir('/compras/nueva') }, icono('mas'), 'Nueva entrada') : null,
    varios && puede('pedir') && r.pedidos_pendientes ? h('button', { class: 'btn btn-grande', onclick: () => ir('/pedidos/nuevo') }, icono('mas'), 'Pedir a otro local') : null,
    varios && puede('enviar') ? h('button', { class: 'btn btn-grande', onclick: () => ir('/envios/nuevo') }, icono('envio'), 'Enviar a otro local') : null,
  ].filter(Boolean);
  // "Consultar stock" ya está en el menú: solo se agrega si hay lugar
  if (botones.length < 4) botones.push(h('button', { class: 'btn btn-grande solo-escritorio', onclick: () => ir('/inventario') }, icono('inventario'), 'Consultar stock'));

  return h('div', { 'data-titulo': 'Inicio' },
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Resumen del día'),
      h('div', { class: 'sub' }, varios ? (local ? nombreLocal(local) : 'Todos los locales') : TIENDA.ciudad,
        h('span', null, '|'), h('span', { class: 'num' }, fecha(new Date()))))),
    h('div', { class: 'metricas metricas-4' },
      metrica('inventario', 'Calzado en stock', num(r.pares), `${r.pares === 1 ? 'par' : 'pares'} ${donde}`),
      metrica('productos', 'Ropa, accesorios y más', num(r.unidades), `unidades ${donde}`),
      metrica('compras', 'Entradas de hoy', num(r.entradas_hoy), `${num(r.unidades_hoy)} recibidas`),
      metrica('alerta', 'Alertas de reposición', num(r.alertas_total), 'talles bajo el mínimo', r.alertas_total > 0)),
    h('div', { class: 'acciones-grandes' }, botones),
    atencion, pedidos, envios,
    h('div', { class: 'rejilla-2' }, ventas, alertas, entradas, anulaciones));
}
