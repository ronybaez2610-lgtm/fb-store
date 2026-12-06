// Detalle de un pedido entre locales: qué se pidió, quién, y el seguimiento.
// El local que tiene la mercadería lo manda con un toque (puede mandar menos) o avisa que no puede.
// Quien pidió lo puede cancelar mientras no salió. Cuando llega, cualquiera toca "Llegó".
import { db, fotos } from '../api.js';
import { h, icono, num, unidades, fechaHora, nEnvio, nPedido, aviso, ventana, campo, uuid } from '../ui.js';

export const chipPedido = p => ({
  pendiente: h('span', { class: 'chip chip-alerta' }, 'Pendiente'),
  en_camino: h('span', { class: 'chip chip-alerta' }, 'En camino'),
  recibido: h('span', { class: 'chip chip-ok' }, 'Recibido'),
  cancelado: h('span', { class: 'chip chip-peligro' }, 'Cancelado'),
  envio_anulado: h('span', { class: 'chip chip-peligro' }, 'Envío anulado'),
})[p.estado];

export default async function pedido({ params, puede, ir, perfil, local }) {
  const p = await db.rpc('detalle_pedido', { id: params[0] });
  if (!p) throw new Error('El pedido no existe.');
  const recargar = () => ir('/pedidos/' + p.id + '?r=' + Date.now());
  const mini = r => h('div', { class: 'mini' }, r ? h('img', { src: fotos.url(r, true), alt: '', loading: 'lazy' }) : icono('imagen'));
  const total = items => {
    const s = u => items.filter(i => i.unidad === u).reduce((a, i) => a + (i.n || 0), 0);
    return [['par', s('par')], ['unidad', s('unidad')]].filter(x => x[1]).map(([u, n]) => unidades(n, u)).join(' y ') || '—';
  };

  const pendiente = p.estado === 'pendiente';
  const lado = local ?? perfil.local_id ?? null;           // desde qué local se está mirando
  const puedeMandar = pendiente && puede('enviar') && lado !== p.destino_id;
  const puedeCancelar = pendiente && (p.pedido_por_id === perfil.id || puede('enviar') || puede('anular'));
  const envioId = uuid();                                   // el mismo en cada reintento: no se manda dos veces

  // cantidades a mandar (por defecto, lo pedido)
  const mandar = Object.fromEntries(p.items.map(i => [i.variante_id, i.cantidad]));
  const totalMandar = h('strong', { class: 'num' });
  const pintarTotal = () => { totalMandar.textContent = total(p.items.map(i => ({ unidad: i.unidad, n: mandar[i.variante_id] }))); };

  async function enviar(ev) {
    const b = ev.currentTarget;
    const items = p.items.map(i => ({ variante_id: i.variante_id, cantidad: mandar[i.variante_id] || 0 }));
    if (items.some((x, k) => x.cantidad > p.items[k].cantidad)) return aviso('No se puede mandar más de lo que se pidió.', 'error');
    if (!items.some(x => x.cantidad > 0)) return aviso('No hay nada para mandar. Si no se puede, tocá "No se puede enviar".', 'error');
    b.disabled = true;
    try {
      const r = await db.rpc('enviar_pedido', { id: p.id, envio_id: envioId, items });
      aviso(`${nEnvio(r.envio_numero)} en camino a ${r.destino}: salieron ${num(r.unidades_enviadas)} de ${r.origen}.`);
      recargar();
    } catch (x) { aviso(x.message, 'error'); b.disabled = false; }
  }

  async function cancelar(titulo, ayuda, ejemplo) {
    const motivo = h('textarea', { class: 'input', placeholder: ejemplo, maxlength: 300 });
    const ok = await ventana({
      titulo,
      cuerpo: [h('p', null, ayuda), campo('Motivo', motivo)],
      acciones: [{ texto: 'Volver', valor: false }, {
        texto: titulo, clase: 'btn-peligro',
        accion: async () => {
          if (motivo.value.trim().length < 4) { aviso('Escribí el motivo.', 'error'); motivo.focus(); return false; }
          await db.rpc('cancelar_pedido', { id: p.id, motivo: motivo.value.trim() });
          return true;
        },
      }],
    });
    if (ok) { aviso(`${nPedido(p.numero)} cancelado. Lo apartado quedó libre en ${p.origen}.`); recargar(); }
  }

  async function llego(ev) {
    const b = ev.currentTarget; b.disabled = true;
    try {
      await db.rpc('recibir_envio', { id: p.envio_id });
      aviso(`Llegada confirmada: ${total(p.items.map(i => ({ unidad: i.unidad, n: i.enviado })))} sumados a ${p.destino}.`);
      recargar();
    } catch (x) { aviso(x.message, 'error'); b.disabled = false; }
  }

  const acciones = [];
  if (puedeMandar) {
    acciones.push(h('button', { class: 'btn btn-peligro', type: 'button',
      onclick: () => cancelar('No se puede enviar', `Lo apartado vuelve a quedar libre en ${p.origen} y ${p.destino} ve el motivo.`, 'Ej. Se vendió ayer') },
    icono('anular'), 'No se puede enviar'));
    acciones.push(h('button', { class: 'btn btn-primario', type: 'button', onclick: enviar }, icono('envio'), `Enviar a ${p.destino}`));
  } else if (puedeCancelar) {
    acciones.push(h('button', { class: 'btn btn-peligro', type: 'button',
      onclick: () => cancelar('Cancelar pedido', `Lo apartado vuelve a quedar libre en ${p.origen}.`, 'Ej. El cliente ya no lo quiere') },
    icono('anular'), 'Cancelar pedido'));
  }
  if (p.estado === 'en_camino') acciones.push(h('button', { class: 'btn btn-primario', type: 'button', onclick: llego }, icono('check'), `Llegó a ${p.destino}`));

  const dato = (etq, valor) => h('div', { class: 'dato' }, h('span', null, etq), h('strong', null, valor));
  const paso = (ico, clase, titulo, texto) => h('li', { class: clase }, h('span', { class: 'paso-ico' }, icono(ico)), h('div', null, h('strong', null, titulo), texto ? h('span', null, texto) : null));
  const enlaceEnvio = p.envio_id ? h('a', { href: '#/envios/' + p.envio_id }, nEnvio(p.envio_numero)) : null;
  const conEnvio = !!p.envio_id;

  const filas = p.items.map(i => {
    let celda;
    if (puedeMandar) {
      const fila = () => celda.closest('tr');
      celda = h('input', { class: 'input input-cant', type: 'number', min: 0, max: i.cantidad, inputmode: 'numeric', value: i.cantidad,
        'aria-label': `Mandar de ${i.codigo}`,
        oninput: e => { mandar[i.variante_id] = Math.max(0, parseInt(e.target.value, 10) || 0); fila().classList.toggle('excede', mandar[i.variante_id] > i.cantidad); pintarTotal(); } });
    }
    return h('tr', null,
      h('td', { 'data-movil': 'ancho' }, h('a', { class: 'prod', href: `#/productos/${i.modelo_id}?color=${i.color_id}`, style: { color: 'inherit' } }, mini(i.foto),
        h('div', null, h('strong', null, i.modelo), h('span', null, `${i.color} · `, h('span', { class: 'codigo' }, i.codigo))))),
      h('td', { class: 'cen', 'data-etq': 'Talle' }, h('strong', null, i.talle)),
      h('td', { class: 'der num', 'data-etq': 'Pedido' }, unidades(i.cantidad, i.unidad)),
      puedeMandar ? h('td', { class: 'der', 'data-etq': 'Mandar' }, celda)
        : conEnvio ? h('td', { class: 'der num', 'data-etq': 'Enviado' }, h('strong', null, num(i.enviado || 0))) : null);
  });
  pintarTotal();

  const seguimiento = [paso('check', 'hecho', `${p.destino} lo pidió`, `${p.pedido_por} · ${fechaHora(p.pedido_en)} · quedó apartado en ${p.origen}`)];
  if (p.estado === 'pendiente') seguimiento.push(paso('envio', 'pendiente', `Esperando que ${p.origen} lo mande`, 'Mientras tanto nadie lo puede vender ni mandar a otro lado.'));
  if (p.estado === 'cancelado') seguimiento.push(paso('anular', 'anulado', 'Cancelado', `${p.cancelado_por} · ${fechaHora(p.cancelado_en)} · Motivo: ${p.motivo_cancelacion}`));
  if (conEnvio) seguimiento.push(paso('check', 'hecho', `Salió de ${p.origen}`, [`${p.enviado_por} · ${fechaHora(p.enviado_en)} · `, enlaceEnvio,
    p.unidades_enviadas < p.unidades ? ` · se mandaron ${num(p.unidades_enviadas)} de ${num(p.unidades)}` : '']));
  if (p.estado === 'en_camino') seguimiento.push(paso('envio', 'pendiente', `En camino a ${p.destino}`, 'Cuando llegue, alguien en el local toca "Llegó" y se suma a su stock.'));
  if (p.estado === 'recibido') seguimiento.push(paso('check', 'hecho', `Llegó a ${p.destino}`, `Confirmó ${p.recibido_por} · ${fechaHora(p.recibido_en)}`));
  if (p.estado === 'envio_anulado') seguimiento.push(paso('anular', 'anulado', 'El envío se anuló', [enlaceEnvio.cloneNode(true), ` · la mercadería volvió a ${p.origen}`]));

  return h('div', { 'data-titulo': nPedido(p.numero) },
    h('div', { class: 'miga' }, h('a', { href: '#/envios?ver=pedidos' }, 'Pedidos'), '/', h('span', null, nPedido(p.numero))),
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Pedido entre locales'),
      h('div', { class: 'sub' }, `${p.destino} le pide a ${p.origen}`)),
      acciones.length ? h('div', { class: 'acciones' }, acciones) : null),
    p.estado === 'cancelado' ? h('div', { class: 'sello-anulada' }, icono('anular'),
      h('div', null, h('strong', null, `Cancelado por ${p.cancelado_por} el ${fechaHora(p.cancelado_en)}`), h('div', null, `Motivo: ${p.motivo_cancelacion}`))) : null,
    h('div', { class: 'tarjeta tarjeta-pad encabezado' },
      h('div', { class: 'encabezado-num' }, h('span', { class: 'numero' }, nPedido(p.numero)), chipPedido(p)),
      h('div', { class: 'datos-fila' },
        dato('Pide', p.destino), dato('A', p.origen), dato('Pidió', p.pedido_por), dato('Fecha', fechaHora(p.pedido_en)),
        p.nota ? dato('Nota', p.nota) : null)),
    puedeMandar ? h('div', { class: 'nota', style: { marginTop: '20px' } }, icono('info'),
      h('div', null, `Revisá que esté todo. Si falta algo, bajá la cantidad a lo que tenés: lo que no mandes vuelve a quedar libre en ${p.origen}.`)) : null,
    h('div', { class: 'tarjeta', style: { margin: '20px 0' } },
      h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' },
        h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', { class: 'cen' }, 'Talle'), h('th', { class: 'der' }, 'Pedido'),
          puedeMandar ? h('th', { class: 'der' }, 'Mandar') : conEnvio ? h('th', { class: 'der' }, 'Enviado') : null)),
        h('tbody', null, filas))),
      puedeMandar ? h('div', { class: 'total-fila total' }, h('span', null, 'Sale ahora'), totalMandar) : null),
    h('div', { class: 'rejilla-2', style: { alignItems: 'start' } },
      h('div', { class: 'tarjeta tarjeta-pad' }, h('h2', { style: { fontSize: '22px', marginBottom: '14px' } }, 'Seguimiento'),
        h('ul', { class: 'seguimiento' }, seguimiento)),
      h('div', { class: 'tarjeta' },
        h('div', { class: 'total-fila' }, h('span', null, 'Artículos'), h('strong', { class: 'num' }, num(p.items.length))),
        h('div', { class: 'total-fila' }, h('span', null, 'Pedido'), h('strong', { class: 'num' }, total(p.items.map(i => ({ unidad: i.unidad, n: i.cantidad }))))),
        conEnvio ? h('div', { class: 'total-fila total' }, h('span', null, 'Enviado'), h('strong', { class: 'num' }, total(p.items.map(i => ({ unidad: i.unidad, n: i.enviado }))))) : null)));
}
