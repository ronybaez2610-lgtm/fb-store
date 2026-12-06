// Envíos entre locales: lista, detalle con seguimiento, confirmar la llegada y anular (con motivo).
import { db, fotos } from '../api.js';
import { h, icono, num, unidades, fecha, fechaHora, nEnvio, normal, vaciar, vacio, aviso, ventana, campo } from '../ui.js';

export default async function envios(ctx) {
  if (ctx.extra === 'detalle') return detalle(ctx);
  return lista(ctx);
}

const chipEstado = e => e.estado === 'en_camino' ? h('span', { class: 'chip chip-alerta' }, 'En camino')
  : e.estado === 'recibido' ? h('span', { class: 'chip chip-ok' }, 'Recibido') : h('span', { class: 'chip chip-peligro' }, 'Anulado');

async function lista({ puede, ir, local, nombreLocal }) {
  const todas = await db.todos('v_envios', { order: 'enviado_en.desc' });
  // con un local elegido se ven los envíos que salen o llegan a ese local
  const filas = local ? todas.filter(e => e.origen_id === local || e.destino_id === local) : todas;
  const buscar = h('input', { class: 'input', type: 'search', placeholder: 'Buscar por número, local o persona…', 'aria-label': 'Buscar' });
  const est = h('select', { class: 'select', 'aria-label': 'Estado' },
    [['', 'Todos'], ['en_camino', 'En camino'], ['recibido', 'Recibidos'], ['anulado', 'Anulados']].map(([v, t]) => h('option', { value: v }, t)));
  const cuerpo = h('tbody');
  const aplicar = () => {
    const q = normal(buscar.value).split(/\s+/).filter(Boolean);
    const l = filas.filter(e => (!est.value || e.estado === est.value) &&
      q.every(w => normal(`${nEnvio(e.numero)} ${e.numero} ${e.origen} ${e.destino} ${e.enviado_por} ${e.recibido_por || ''}`).includes(w)));
    vaciar(cuerpo).append(...l.map(e => h('tr', { class: `clic ${e.estado === 'anulado' ? 'anulada' : ''}`, onclick: () => ir('/envios/' + e.id) },
      h('td', null, h('strong', { class: 'codigo' }, nEnvio(e.numero))),
      h('td', { class: 'num', 'data-etq': 'Fecha' }, fecha(e.enviado_en)),
      h('td', { 'data-movil': 'ancho' }, h('strong', null, `${e.origen} → ${e.destino}`)),
      h('td', { class: 'der num', 'data-etq': 'Unidades' }, num(e.unidades)),
      h('td', { 'data-etq': 'Envió' }, e.enviado_por),
      h('td', null, chipEstado(e), e.recibido_por ? h('div', { class: 'tenue' }, `Recibió ${e.recibido_por}`) : null))));
  };
  buscar.addEventListener('input', aplicar); est.addEventListener('change', aplicar);
  aplicar();
  const nuevo = puede('enviar') ? h('a', { class: 'btn btn-primario', href: '#/envios/nuevo' }, icono('envio'), 'Nuevo envío') : null;
  return h('div', { 'data-titulo': 'Envíos' },
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Envíos entre locales'),
      h('div', { class: 'sub' }, local ? `Lo que sale de ${nombreLocal(local)} o llega ahí.` : 'Mercadería que pasa de un local a otro.')),
      h('div', { class: 'acciones' }, nuevo)),
    filas.length ? [
      h('div', { class: 'filtros' }, h('div', { class: 'input-ico' }, icono('buscar'), buscar), est),
      h('div', { class: 'tarjeta' }, h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' },
        h('thead', null, h('tr', null, h('th', null, 'Envío'), h('th', null, 'Fecha'), h('th', null, 'Recorrido'),
          h('th', { class: 'der' }, 'Unidades'), h('th', null, 'Envió'), h('th', null, 'Estado'))),
        cuerpo)))]
      : vacio('Todavía no hay envíos', 'Cuando mandes mercadería de un local al otro, registrala acá: sale del stock de un local y entra al otro cuando confirman que llegó.', nuevo?.cloneNode(true)));
}

async function detalle({ params, puede, ir }) {
  const e = await db.rpc('detalle_envio', { id: params[0] });
  if (!e) throw new Error('El envío no existe.');
  const mini = r => h('div', { class: 'mini' }, r ? h('img', { src: fotos.url(r, true), alt: '', loading: 'lazy' }) : icono('imagen'));
  const sumar = u => e.items.filter(i => i.unidad === u).reduce((a, i) => a + i.cantidad, 0);
  const total = [['par', sumar('par')], ['unidad', sumar('unidad')]].filter(x => x[1]).map(([u, n]) => unidades(n, u)).join(' y ');

  async function recibir(ev) {
    const b = ev.currentTarget; b.disabled = true;
    try {
      await db.rpc('recibir_envio', { id: e.id });
      aviso(`Llegada confirmada: ${total} sumados a ${e.destino}.`);
      ir('/envios/' + e.id + '?r=' + Date.now());
    } catch (x) { aviso(x.message, 'error'); b.disabled = false; }
  }

  async function anular() {
    const motivo = h('textarea', { class: 'input', placeholder: 'Ej. Al final no se mandó', maxlength: 300 });
    const ok = await ventana({
      titulo: `Anular ${nEnvio(e.numero)}`,
      cuerpo: [h('p', null, `La mercadería vuelve al stock de ${e.origen}. Queda registrado quién lo anuló, cuándo y por qué.`),
        campo('Motivo de la anulación', motivo)],
      acciones: [{ texto: 'Cancelar', valor: false }, {
        texto: 'Anular envío', clase: 'btn-peligro',
        accion: async () => {
          if (motivo.value.trim().length < 4) { aviso('Escribí el motivo de la anulación.', 'error'); motivo.focus(); return false; }
          await db.rpc('anular_envio', { id: e.id, motivo: motivo.value.trim() });
          return true;
        },
      }],
    });
    if (ok) { aviso(`Envío anulado. La mercadería volvió a ${e.origen}.`); ir('/envios/' + e.id + '?r=' + Date.now()); }
  }

  const dato = (etq, valor) => h('div', { class: 'dato' }, h('span', null, etq), h('strong', null, valor));
  const paso = (ico, clase, titulo, texto) => h('li', { class: clase }, h('span', { class: 'paso-ico' }, icono(ico)), h('div', null, h('strong', null, titulo), texto ? h('span', null, texto) : null));
  const enCamino = e.estado === 'en_camino';

  return h('div', { 'data-titulo': nEnvio(e.numero) },
    h('div', { class: 'miga' }, h('a', { href: '#/envios' }, 'Envíos'), '/', h('span', null, nEnvio(e.numero))),
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Detalle de envío')),
      h('div', { class: 'acciones' },
        enCamino && puede('anular') ? h('button', { class: 'btn btn-peligro', type: 'button', onclick: anular }, icono('anular'), 'Anular envío') : null,
        enCamino ? h('button', { class: 'btn btn-primario', type: 'button', onclick: recibir }, icono('check'), `Llegó a ${e.destino}`) : null)),
    e.estado === 'anulado' ? h('div', { class: 'sello-anulada' }, icono('anular'),
      h('div', null, h('strong', null, `Anulado por ${e.anulado_por} el ${fechaHora(e.anulado_en)}`), h('div', null, `Motivo: ${e.motivo_anulacion}`))) : null,
    h('div', { class: 'tarjeta tarjeta-pad encabezado' },
      h('div', { class: 'encabezado-num' }, h('span', { class: 'numero' }, nEnvio(e.numero)), chipEstado(e)),
      h('div', { class: 'datos-fila' },
        dato('Desde', e.origen), dato('Hacia', e.destino), dato('Envió', e.enviado_por), dato('Fecha', fechaHora(e.enviado_en)),
        e.nota ? dato('Nota', e.nota) : null)),
    h('div', { class: 'tarjeta', style: { margin: '20px 0' } },
      h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' },
        h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', { class: 'cen' }, 'Talle'), h('th', { class: 'der' }, 'Cantidad'))),
        h('tbody', null, e.items.map(i => h('tr', null,
          h('td', { 'data-movil': 'ancho' }, h('div', { class: 'prod' }, mini(i.foto),
            h('div', null, h('strong', null, i.modelo), h('span', null, `${i.color} · `, h('span', { class: 'codigo' }, i.codigo))))),
          h('td', { class: 'cen', 'data-etq': 'Talle' }, h('strong', null, i.talle)),
          h('td', { class: 'der num', 'data-etq': 'Cantidad' }, h('strong', null, unidades(i.cantidad, i.unidad))))))))),
    h('div', { class: 'rejilla-2', style: { alignItems: 'start' } },
      h('div', { class: 'tarjeta tarjeta-pad' }, h('h2', { style: { fontSize: '22px', marginBottom: '14px' } }, 'Seguimiento'),
        h('ul', { class: 'seguimiento' },
          paso('check', 'hecho', `Salió de ${e.origen}`, `${e.enviado_por} · ${fechaHora(e.enviado_en)}`),
          e.estado === 'recibido' ? paso('check', 'hecho', `Llegó a ${e.destino}`, `Confirmó ${e.recibido_por} · ${fechaHora(e.recibido_en)}`)
            : e.estado === 'anulado' ? paso('anular', 'anulado', `Anulado: volvió a ${e.origen}`, `${e.anulado_por} · ${fechaHora(e.anulado_en)} · Motivo: ${e.motivo_anulacion}`)
            : paso('envio', 'pendiente', `En camino a ${e.destino}`, 'Cuando llegue, alguien en el local toca "Llegó" y se suma a su stock.'))),
      h('div', { class: 'tarjeta' },
        h('div', { class: 'total-fila' }, h('span', null, 'Artículos'), h('strong', { class: 'num' }, num(e.items.length))),
        h('div', { class: 'total-fila total' }, h('span', null, 'Total enviado'), h('strong', { class: 'num' }, total || '—')))));
}
