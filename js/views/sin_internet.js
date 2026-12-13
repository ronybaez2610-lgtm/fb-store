// Sin internet: cómo está la conexión, la copia de los datos, lo que espera para subirse y la caja de cada local
// (el único equipo que vende en ese local cuando se corta internet).
import { h, icono, num, fechaHora, cuando, conPunto, aviso, confirmar, vaciar, campo } from '../ui.js';
import * as sr from '../sinred.js';

export default async function sinInternet({ locales, puede, perfil, ventas: conVentas, alSalir }) {
  const zonaEstado = h('div'), zonaCola = h('div'), zonaCaja = h('div');

  // ---- conexión y copia
  function pintarEstado(e) {
    const copia = sr.ultimaCopia();
    const actualizar = h('button', { class: 'btn', type: 'button', disabled: !e.enLinea, onclick: async ev => {
      const b = ev.currentTarget; b.disabled = true; b.textContent = 'Actualizando…';
      const ok = await sr.refrescarCopia({ ventas: conVentas, forzar: true });
      aviso(ok ? 'Copia actualizada: productos, precios, stock y clientes.' : 'No se pudo actualizar la copia: revisá la conexión.', ok ? 'ok' : 'error');
      pintarEstado(sr.estadoActual());
    } }, icono('cambio'), 'Actualizar copia ahora');
    vaciar(zonaEstado).append(h('div', { class: 'tarjeta tarjeta-pad', style: { marginBottom: '20px' } },
      h('div', { class: 'estado-red' },
        h('div', { class: `pendiente-ico${e.enLinea ? ' ok' : ''}` }, icono(e.enLinea ? 'nube' : 'sinRed')),
        h('div', { class: 'estado-red-txt' },
          h('strong', null, e.enLinea ? 'Hay conexión' : 'Sin conexión'),
          h('div', { class: 'tenue' }, copia ? conPunto(`Copia de productos, precios y stock guardada ${cuando(copia)}`)
            : 'Todavía no hay copia de los datos en este equipo: tocá "Actualizar copia ahora" con internet.')),
        actualizar)));
  }

  // ---- lo que espera para subirse
  async function pintarCola(e) {
    const ops = await sr.cola(), mio = perfil.id;
    const mias = ops.filter(o => o.usuario === mio), otras = ops.filter(o => o.usuario !== mio);
    const fila = o => {
      const propia = o.usuario === mio, mal = o.estado === 'error';
      return h('div', { class: 'alerta-fila fila-pendiente', 'data-op': o.id },
        h('div', { class: `pendiente-ico${mal ? ' mal' : ''}` }, icono(mal ? 'alerta' : 'reloj')),
        h('div', { style: { flex: 1, minWidth: 0 } },
          h('strong', null, o.resumen || sr.NOMBRES[o.tipo] || o.tipo),
          h('div', { class: 'tenue' }, `${sr.NOMBRES[o.tipo] || o.tipo} · hecha ${fechaHora(o.hecha_en)}${o.usuario_nombre ? ` · ${o.usuario_nombre}` : ''}`),
          mal ? h('div', { class: 'texto-peligro' }, `No se pudo subir: ${o.error}`) : null,
          mal && o.tipo === 'crear_venta' && /stock/i.test(o.error || '') ? h('div', { class: 'tenue chico' },
            'Puede que otra persona lo haya vendido mientras no había conexión. Corregí el stock y tocá Reintentar, o descartala si ya se resolvió de otra forma.') : null,
          !propia ? h('div', { class: 'tenue chico' }, `Se sube cuando ${o.usuario_nombre || 'esa persona'} vuelva a entrar en este equipo.`) : null),
        propia && mal ? h('div', { class: 'acciones-pendiente' },
          h('button', { class: 'btn btn-chico', type: 'button', disabled: !e.enLinea, onclick: async () => {
            await sr.reintentar(o.id);
            const op = await sr.operacion(o.id);
            if (op?.estado === 'error') aviso(`Todavía no se puede subir: ${op.error}`, 'error');
          } }, 'Reintentar'),
          h('button', { class: 'btn btn-chico btn-peligro', type: 'button', onclick: async () => {
            const ok = await confirmar('Descartar esta carga', `"${o.resumen || sr.NOMBRES[o.tipo]}" se borra de este equipo y no se sube. Hacelo solo si ya se cargó de otra forma o no corresponde. No se puede deshacer.`, 'Descartar', 'btn-peligro');
            if (ok) { await sr.descartar(o.id); aviso('Carga descartada.'); }
          } }, 'Descartar')) : null);
    };
    const subir = e.enLinea && e.pendientes && !e.subiendo
      ? h('button', { class: 'btn btn-chico btn-primario', type: 'button', onclick: () => sr.sincronizar() }, icono('subir'), 'Subir ahora') : null;
    vaciar(zonaCola).append(h('div', { class: 'tarjeta', style: { marginBottom: '20px' } },
      h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Esperando para subirse'),
        ops.length ? h('span', { class: `chip ${mias.some(o => o.estado === 'error') ? 'chip-peligro' : 'chip-alerta'}` }, num(ops.length)) : null,
        h('div', { class: 'acciones' }, e.subiendo ? h('span', { class: 'tenue' }, 'Subiendo…') : subir)),
      ops.length ? h('div', { class: 'lista-alertas' }, [...mias, ...otras].map(fila))
        : h('div', { class: 'tarjeta-pad tenue' }, 'No hay nada esperando: todo lo cargado en este equipo ya está en el sistema.'),
      e.falta006 ? h('div', { class: 'tarjeta-pad' }, h('div', { class: 'nota nota-alerta' }, icono('alerta'),
        h('div', null, 'Para subir lo cargado sin internet falta correr el script 006 en Supabase. Avisale al administrador.'))) : null));
  }

  // ---- caja de cada local
  const nombre = h('input', { class: 'input', value: sr.nombreEquipo(), maxlength: 60, 'aria-label': 'Nombre de este equipo' });
  function pintarCaja(e) {
    const hay = sr.hay006(), puedeElegir = puede('ventas') && hay && e.enLinea;
    const guardarNombre = h('button', { class: 'btn', type: 'button', onclick: async ev => {
      if (!nombre.value.trim()) { aviso('Escribí un nombre para este equipo.', 'error'); return nombre.focus(); }
      sr.ponerNombreEquipo(nombre.value);
      const mios = locales.filter(l => sr.soyCaja(l.id));
      if (mios.length && e.enLinea) {
        const b = ev.currentTarget; b.disabled = true;
        try { for (const l of mios) await sr.cambiarCaja(l.id); } catch (x) { aviso(x.message, 'error'); }
        b.disabled = false;
      }
      aviso('Nombre guardado.');
      pintarCaja(sr.estadoActual());
    } }, 'Guardar nombre');
    const local = l => {
      const mia = sr.soyCaja(l.id);
      const boton = !puedeElegir ? null : mia
        ? h('button', { class: 'btn', type: 'button', onclick: ev => elegir(ev, l, true) }, 'Dejar de usar este equipo')
        : h('button', { class: 'btn btn-primario', type: 'button', onclick: ev => elegir(ev, l, false) }, icono('check'), 'Usar este equipo');
      return h('div', { class: 'caja-local' },
        h('div', null, h('strong', null, l.nombre),
          h('div', { class: 'tenue' }, !hay ? '—' : l.caja_equipo
            ? (mia ? `La caja es este equipo (${l.caja_nombre || sr.nombreEquipo()})` : `La caja es ${l.caja_nombre || 'otro equipo'}`) + (l.caja_desde ? ` · desde ${fechaHora(l.caja_desde)}` : '')
            : 'Todavía no tiene caja: sin internet no se puede vender en este local.')),
        mia ? h('span', { class: 'chip chip-ok' }, 'Este equipo') : null,
        boton);
    };
    vaciar(zonaCaja).append(h('div', { class: 'tarjeta', style: { marginBottom: '20px' } },
      h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Caja de cada local')),
      h('div', { class: 'tarjeta-pad', style: { paddingTop: 0 } },
        h('p', { style: { marginTop: 0 } }, 'Sin internet, en cada local vende un solo equipo: su caja. Así no se vende dos veces el mismo par desde dos celulares. Con internet vende cualquiera, como siempre.'),
        !hay ? h('div', { class: 'nota nota-alerta' }, icono('alerta'), h('div', null, 'Para elegir la caja falta correr el script 006 en Supabase (lo hace el administrador).'))
          : !e.enLinea ? h('div', { class: 'nota nota-alerta' }, icono('info'), h('div', null, 'La caja se elige con internet.'))
          : !puede('ventas') ? h('div', { class: 'nota' }, icono('info'), h('div', null, 'La elige alguien que vende.')) : null,
        h('div', { class: 'fila-nombre-equipo', style: { marginTop: '14px' } }, campo('Nombre de este equipo', nombre, 'Así aparece como caja. Ej. Celular de la caja de Carapeguá.'), guardarNombre)),
      locales.map(local)));
  }
  async function elegir(ev, l, quitar) {
    if (!quitar && l.caja_equipo && !await confirmar(`Caja de ${l.nombre}`,
      `Ahora la caja es ${l.caja_nombre || 'otro equipo'}. Si elegís este, ese equipo deja de poder vender sin internet en ${l.nombre}.`, 'Usar este equipo')) return;
    if (!nombre.value.trim()) { aviso('Escribí un nombre para este equipo.', 'error'); return nombre.focus(); }
    sr.ponerNombreEquipo(nombre.value);
    const b = ev.currentTarget; b.disabled = true;
    try {
      await sr.cambiarCaja(l.id, quitar);
      aviso(quitar ? `Este equipo ya no es la caja de ${l.nombre}.` : `Listo: sin internet, en ${l.nombre} vende este equipo.`);
      await sr.refrescarCopia({ ventas: conVentas, forzar: !quitar });   // la caja necesita la copia al día
    } catch (x) { aviso(x.message, 'error'); }
    b.disabled = false;
    pintarCaja(sr.estadoActual());
  }

  let ultimo = null;
  const pintar = e => {
    const clave = JSON.stringify([e.enLinea, e.pendientes, e.errores, e.otros, e.subiendo, e.falta006]);
    if (clave === ultimo) return;
    ultimo = clave;
    pintarEstado(e); pintarCola(e); pintarCaja(e);
  };
  alSalir(sr.alCambiar(pintar));

  return h('div', { 'data-titulo': 'Sin internet' },
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Sin internet'),
      h('div', { class: 'sub' }, 'Lo que se puede hacer cuando se corta la conexión y lo que quedó esperando para subirse.'))),
    zonaEstado, zonaCola, zonaCaja,
    h('div', { class: 'rejilla-2', style: { alignItems: 'start' } },
      h('div', { class: 'tarjeta' }, h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Sin internet se puede')),
        h('ul', { class: 'lista-puntos tarjeta-pad' },
          h('li', null, 'Ver productos, precios y stock (lo guardado la última vez que hubo conexión).'),
          h('li', null, 'Vender, reservar y vender a cuotas, con cliente nuevo o de la lista: solo desde la caja del local.'),
          h('li', null, 'Registrar entradas de mercadería, desde cualquier equipo.'),
          h('li', null, 'Todo se sube solo cuando vuelve la conexión, con la hora en que se hizo, y recibe su número.'))),
      h('div', { class: 'tarjeta' }, h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Necesita internet')),
        h('ul', { class: 'lista-puntos tarjeta-pad' },
          h('li', null, 'Cobrar cuotas, entregar reservas, cancelar o anular.'),
          h('li', null, 'Envíos y pedidos entre locales.'),
          h('li', null, 'Cargar o editar productos y fotos, usuarios y soporte.'),
          h('li', null, 'Elegir la caja de cada local.')))));
}
