// Ficha de producto: fotos, colores, talles con código y existencias, e historial de movimientos.
import { db, fotos } from '../api.js';
import { h, icono, gs, num, unidades, fechaHora, nEntrada, nEnvio, nPedido, nVenta, chipEstado, vaciar, cuando } from '../ui.js';
import * as sr from '../sinred.js';

export const TIPOS = {
  entrada: 'Entrada', anulacion_entrada: 'Anulación de entrada', ajuste: 'Ajuste', reserva: 'Reserva',
  liberacion: 'Reserva liberada', entrega: 'Entrega de reserva', venta_mostrador: 'Venta', anulacion_venta: 'Venta anulada',
  envio: 'Envío a otro local', recepcion: 'Llegada de envío', anulacion_envio: 'Envío anulado',
  devolucion: 'Devolución de cliente', cambio: 'Cambio: se lo llevó',
};
const TIPOS_PEDIDO = { reserva: 'Apartado por un pedido', liberacion: 'Pedido: se liberó', envio: 'Envío de un pedido' };

export default async function ficha({ params, query, puede, ir, locales, local, nombreLocal, perfil, ventas: conVentas }) {
  const varios = locales.length > 1;
  const enLocal = (v, id) => v.por_local?.find(x => x.local_id === id) || { fisico: 0, reservado: 0, disponible: 0 };
  let m;
  try { m = await db.rpc('detalle_modelo', { id: params[0] }); }
  catch (e) {
    // sin internet y sin copia de esta ficha: se arma con la copia de productos, precios y stock
    if (e.code !== 'offline') throw e;
    m = await sr.fichaDesdeCopia(params[0]);
    if (!m) throw e;
  }
  if (!m) throw new Error('El producto no existe.');
  let color = m.colores.find(c => c.id === query.get('color')) || m.colores.find(c => c.activo) || m.colores[0];
  const raiz = h('div', { 'data-titulo': m.nombre });
  const izquierda = h('div'), derecha = h('div'), abajo = h('div', { style: { marginTop: '24px' } });

  function galeria() {
    let i = 0;
    const principal = h('div', { class: 'galeria-principal' });
    const minis = h('div', { class: 'galeria-mini' });
    const ver = j => {
      i = j;
      vaciar(principal).appendChild(color.fotos.length
        ? h('img', { src: fotos.url(color.fotos[i]), alt: `${m.nombre} ${color.nombre}`, decoding: 'async' }) : icono('imagen'));
      [...minis.children].forEach((b, k) => b.classList.toggle('activo', k === i));
    };
    color.fotos.forEach((r, j) => minis.appendChild(h('button', { type: 'button', onclick: () => ver(j), 'aria-label': `Foto ${j + 1}` },
      h('img', { src: fotos.url(r, true), alt: '', loading: 'lazy' }))));
    ver(0);
    return h('div', { class: 'tarjeta', style: { overflow: 'hidden' } }, principal, color.fotos.length > 1 ? minis : null);
  }

  function datos() {
    const vs = color.variantes.filter(v => v.activo);
    const disp = vs.reduce((a, v) => a + v.disponible, 0), res = vs.reduce((a, v) => a + v.reservado, 0);
    // pedir a otro local: al que más tiene de este color (si este local es "todos", se pide para el local de la persona)
    const aca = local ?? perfil.local_id ?? locales.find(l => l.es_central)?.id;
    const vender = conVentas && puede('ventas') && vs.some(v => (varios ? enLocal(v, aca).disponible : v.disponible) > 0);
    const pedirA = varios && puede('pedir') ? locales.filter(l => l.id !== aca)
      .map(l => ({ l, n: vs.reduce((a, v) => a + enLocal(v, l.id).disponible, 0) })).filter(x => x.n > 0).sort((a, b) => b.n - a.n)[0] : null;
    return h('div', { class: 'tarjeta tarjeta-pad' },
      h('h2', { class: 'ficha-titulo' }, m.nombre),
      h('div', { class: 'tenue', style: { marginTop: '6px' } }, [m.marca, m.categoria, `Modelo ${String(m.numero).padStart(4, '0')}`].filter(Boolean).join(' · ')),
      m.desdeCopia ? h('div', { class: 'nota nota-alerta', style: { marginTop: '12px' } }, icono('sinRed'),
        h('div', null, `Sin internet: precio y stock guardados ${sr.ultimaCopia() ? cuando(sr.ultimaCopia()) : 'la última vez que hubo conexión'}, con lo vendido y recibido en este equipo.`)) : null,
      !m.activo ? h('span', { class: 'chip chip-peligro', style: { marginTop: '10px' } }, 'Producto inactivo') : null,
      h('div', { class: 'colores' }, m.colores.map(c => h('button', {
        type: 'button', class: c.id === color.id ? 'activo' : '',
        onclick: () => { color = c; history.replaceState(null, '', `#/productos/${m.id}?color=${c.id}`); pintar(); },
      }, c.nombre, c.activo ? null : ' (quitado)'))),
      h('dl', { class: 'lista-datos', style: { marginTop: '10px' } },
        h('dt', null, 'Color'), h('dd', null, color.nombre),
        h('dt', null, 'Precio de venta'), h('dd', { class: 'num' }, gs(m.precio)),
        h('dt', null, varios ? 'Disponible (total)' : 'Disponible'), h('dd', { class: 'num' }, unidades(disp, m.unidad)),
        varios ? locales.map(l => [h('dt', null, `En ${l.nombre}`),
          h('dd', { class: `num${l.id === local ? ' dd-sel' : ''}` }, unidades(vs.reduce((a, v) => a + enLocal(v, l.id).disponible, 0), m.unidad))]) : null,
        varios && vs.some(v => v.en_camino) ? [h('dt', null, 'En camino'), h('dd', { class: 'num' }, unidades(vs.reduce((a, v) => a + (v.en_camino || 0), 0), m.unidad))] : null,
        res ? [h('dt', null, 'Reservado'), h('dd', { class: 'num' }, unidades(res, m.unidad))] : null,
        m.desdeCopia ? null : [h('dt', null, 'Cargado por'), h('dd', null, m.creado_por)]),
      h('div', { style: { display: 'flex', gap: '12px', marginTop: '22px', flexWrap: 'wrap' } },
        vender ? h('a', { class: 'btn btn-primario', href: `#/ventas/nueva?color=${color.id}`, style: { flex: '1 1 40%' } }, icono('ventas'), 'Vender') : null,
        puede('mercaderia') ? h('a', { class: `btn ${vender ? '' : 'btn-primario'}`, href: `#/productos/${m.id}/editar`, style: { flex: '1 1 40%' } }, icono('editar'), 'Editar producto') : null,
        puede('compras') ? h('a', { class: 'btn', href: `#/compras/nueva?color=${color.id}`, style: { flex: '1 1 40%' } }, icono('compras'), 'Registrar entrada') : null,
        pedirA ? h('a', { class: 'btn', href: `#/pedidos/nuevo?color=${color.id}&a=${pedirA.l.id}`, style: { flex: '1 1 40%' } }, icono('mas'), `Pedir a ${pedirA.l.nombre}`) : null,
        varios && puede('enviar') ? h('a', { class: 'btn', href: `#/envios/nuevo?color=${color.id}`, style: { flex: '1 1 40%' } }, icono('envio'), 'Enviar a otro local') : null,
        vs.length ? h('a', { class: 'btn', href: `#/etiquetas?color=${color.id}`, style: { flex: '1 1 40%' } }, icono('barras'), 'Imprimir etiquetas') : null));
  }

  function talles() {
    return h('div', { class: 'tarjeta', style: { marginTop: '24px' } },
      h('div', { class: 'tarjeta-cab' }, h('h2', null, `Talles · ${color.nombre}`)),
      color.variantes.length ? h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' },
        h('thead', null, h('tr', null, h('th', null, 'Talle'), h('th', null, 'Código'),
          varios
            ? [...locales.map(l => h('th', { class: `der${l.id === local ? ' col-sel' : ''}` }, l.nombre)), h('th', { class: 'der' }, 'Total')]
            : [h('th', { class: 'der' }, 'Stock'), h('th', { class: 'der' }, 'Reservado'), h('th', { class: 'der' }, 'Disponible')],
          h('th', { class: 'der' }, 'Mínimo'), h('th', null, 'Estado'))),
        h('tbody', null, color.variantes.map(v => h('tr', { class: v.activo ? '' : 'tenue' },
          h('td', null, h('strong', null, `Talle ${v.talle}`),
            m.usa_escalas && (v.talle_eur || v.talle_br || v.talle_uk || v.talle_us)
              ? h('div', { class: 'escalas' }, [['EUR', v.talle_eur], ['BR', v.talle_br], ['UK', v.talle_uk], ['US', v.talle_us]].filter(x => x[1]).map(x => `${x[0]} ${x[1]}`).join(' · ')) : null),
          h('td', { class: 'codigo' }, v.codigo),
          varios
            ? [...locales.map(l => { const x = enLocal(v, l.id); return h('td', { class: `der num${l.id === local ? ' col-sel' : ''}`, 'data-etq': l.nombre },
                  h('strong', null, num(x.disponible)), x.reservado ? h('div', { class: 'tenue' }, `${num(x.reservado)} reserv.`) : null); }),
              h('td', { class: 'der num', 'data-etq': 'Total' }, num(v.disponible), v.en_camino ? h('div', { class: 'tenue' }, `+${num(v.en_camino)} en camino`) : null)]
            : [h('td', { class: 'der num', 'data-etq': 'Stock' }, num(v.fisico)),
              h('td', { class: 'der num', 'data-etq': 'Reservado', 'data-movil': v.reservado ? null : 'ocultar' }, num(v.reservado)),
              h('td', { class: 'der num', 'data-etq': 'Disponible' }, h('strong', null, num(v.disponible)))],
          h('td', { class: 'der num', 'data-etq': 'Mínimo' }, num(v.stock_minimo)),
          h('td', null, v.activo ? chipEstado(v.estado) : h('span', { class: 'chip' }, 'Quitado'))))))) :
        h('div', { class: 'tarjeta-pad tenue' }, 'Este color no tiene talles.'));
  }

  async function movimientos() {
    const caja = h('div', { class: 'tarjeta' }, h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Movimientos de stock')), h('div', { class: 'tarjeta-pad tenue' }, 'Cargando…'));
    const ids = color.variantes.map(v => v.id);
    if (!ids.length) { caja.lastChild.textContent = 'Sin movimientos.'; return caja; }
    if (m.desdeCopia) { caja.lastChild.textContent = 'Los movimientos se ven cuando vuelva la conexión.'; return caja; }
    db.select('v_movimientos', { variante_id: `in.(${ids.join(',')})`, order: 'creado_en.desc', limit: 40 }).then(filas => {
      const porId = Object.fromEntries(color.variantes.map(v => [v.id, v]));
      caja.lastChild.replaceWith(filas.length ? h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' },
        h('thead', null, h('tr', null, h('th', null, 'Fecha'), h('th', null, 'Movimiento'), varios ? h('th', null, 'Local') : null, h('th', null, 'Talle'),
          h('th', { class: 'der' }, 'Cantidad'), h('th', { class: 'der' }, varios ? 'Queda en el local' : 'Stock final'), h('th', null, 'Registró'))),
        h('tbody', null, filas.map(f => {
          const destino = f.compra_id ? '/compras/' + f.compra_id : f.envio_id ? '/envios/' + f.envio_id : f.pedido_id ? '/pedidos/' + f.pedido_id
            : f.venta_id ? '/ventas/' + f.venta_id : null;
          return h('tr', { class: destino ? 'clic' : '', onclick: destino ? () => ir(destino) : null },
          h('td', { class: 'num' }, fechaHora(f.creado_en)),
          h('td', null, h('strong', null, f.pedido_id && TIPOS_PEDIDO[f.tipo] || TIPOS[f.tipo] || f.tipo),
            f.compra_numero ? h('div', { class: 'tenue' }, nEntrada(f.compra_numero))
              : f.envio_numero ? h('div', { class: 'tenue' }, nEnvio(f.envio_numero), f.pedido_numero ? ` · ${nPedido(f.pedido_numero)}` : '')
              : f.pedido_numero ? h('div', { class: 'tenue' }, nPedido(f.pedido_numero))
              : f.venta_numero ? h('div', { class: 'tenue' }, nVenta(f.venta_numero)) : null,
            f.nota ? h('div', { class: 'tenue' }, `Motivo: ${f.nota}`) : null),
          varios ? h('td', { 'data-etq': 'Local' }, f.local || '—') : null,
          h('td', { 'data-etq': 'Talle' }, porId[f.variante_id]?.talle ?? f.codigo),
          h('td', { class: 'der num', 'data-etq': 'Cantidad' }, f.d_fisico === 0 && f.d_reservado
            ? h('span', { class: 'tenue' }, `${f.d_reservado > 0 ? 'Aparta' : 'Libera'} ${num(Math.abs(f.d_reservado))}`)
            : h('strong', { style: { color: f.d_fisico < 0 ? 'var(--rojo)' : 'var(--verde)' } }, `${f.d_fisico > 0 ? '+' : ''}${num(f.d_fisico)}`)),
          h('td', { class: 'der num', 'data-etq': 'Stock final' }, num(f.fisico_resultante)),
          h('td', { 'data-etq': 'Registró' }, f.usuario)); })))) :
        h('div', { class: 'tarjeta-pad tenue' }, 'Todavía no hay movimientos. Registrá una entrada para sumar stock.'));
    }).catch(e => { caja.lastChild.textContent = e.code === 'offline' ? 'Los movimientos se ven cuando vuelva la conexión.' : e.message; });
    return caja;
  }

  async function pintar() {
    vaciar(izquierda).appendChild(galeria());
    vaciar(derecha).appendChild(datos());
    vaciar(abajo).append(talles(), h('div', { style: { height: '24px' } }), await movimientos());
  }
  await pintar();

  raiz.append(
    h('div', { class: 'miga' }, h('a', { href: '#/productos' }, 'Productos'), '/', h('span', null, 'Ficha de producto')),
    h('div', { class: 'ficha' }, izquierda, derecha), abajo);
  return raiz;
}
