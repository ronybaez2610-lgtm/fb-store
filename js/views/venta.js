// Detalle de una venta o reserva: lo que se llevó, cobros, plan de pago, cambios y el historial.
// Desde acá se cobra, se entrega, se arma el plan, se hacen cambios o devoluciones, se cancela y se devuelve dinero.
import { db, fotos } from '../api.js';
import { h, icono, gs, num, fecha, fechaHora, nVenta, aviso, ventana, campo, inputGs, segmento, uuid, normal, vaciar, MEDIOS, FRECUENCIAS } from '../ui.js';
import { chipVenta, chipSaldo, enlaceCliente, enlaceWhatsapp, editorPlan, dialogoCobro, dialogoReintegro, dialogoMotivo, dialogoPlan, textoFrecuencia } from '../ventas_comun.js';

export default async function venta({ params, puede, ir, perfil, local, locales, nombreLocal }) {
  const v = await db.rpc('detalle_venta', { id: params[0] });
  if (!v) throw new Error('La venta no existe.');
  const recargar = () => ir('/ventas/' + v.id + '?r=' + Date.now());
  const varios = locales.length > 1;
  const mini = r => h('div', { class: 'mini' }, r ? h('img', { src: fotos.url(r, true), alt: '', loading: 'lazy' }) : icono('imagen'));
  const verGanancia = puede('precios') && v.ganancia !== undefined;
  const reservada = v.estado === 'reservada', entregada = v.estado === 'entregada', cancelada = v.estado === 'cancelada';
  const titulo = reservada ? 'Reserva' : cancelada && !v.entregada_en ? 'Reserva cancelada' : cancelada ? 'Venta anulada' : 'Venta';

  // ---------------------------------------------------------------- acciones
  const hecho = (r, texto) => { if (r) { aviso(texto(r)); recargar(); } };
  const cobrar = async () => hecho(await dialogoCobro(v, local), r => `Cobro registrado. ${r.debe > 0 ? `Queda debiendo ${gs(r.debe)}.` : 'La venta quedó pagada.'}`);
  const devolver = async () => hecho(await dialogoReintegro(v, local), r => `Devolución registrada.${r.a_reintegrar > 0 ? ` Falta devolver ${gs(r.a_reintegrar)}.` : ''}`);
  const plan = async () => hecho(await dialogoPlan(v), () => 'Plan de pago guardado.');
  const cancelar = async () => hecho(await dialogoMotivo({
    titulo: reservada ? 'Cancelar reserva' : 'Anular venta', boton: reservada ? 'Cancelar reserva' : 'Anular venta',
    texto: (reservada ? 'Lo apartado vuelve a estar disponible.' : `La mercadería vuelve al stock de ${v.local}.`) +
      (v.neto > 0 ? ` Lo cobrado (${gs(v.neto)}) queda para devolver al cliente.` : ''),
    ejemplo: reservada ? 'Ej. El cliente ya no lo quiere' : 'Ej. Se registró por error',
    accion: motivo => db.rpc('cancelar_venta', { id: v.id, motivo }),
  }), r => r.a_reintegrar > 0 ? `Listo. Hay que devolverle ${gs(r.a_reintegrar)} al cliente.` : 'Listo.');
  const mantener = async ev => {
    ev.currentTarget.disabled = true;
    try { await db.rpc('mantener_reserva', { id: v.id }); aviso('La reserva se mantiene. El aviso vuelve en 30 días si sigue sin seña.'); recargar(); }
    catch (x) { aviso(x.message, 'error'); ev.currentTarget.disabled = false; }
  };
  const anularPago = p => async () => hecho(await dialogoMotivo({
    titulo: 'Anular cobro', boton: 'Anular cobro', texto: `Cobro de ${gs(p.monto)} (${MEDIOS[p.medio]}) del ${fechaHora(p.cobrado_en)}. Usalo solo si se cargó por error.`,
    ejemplo: 'Ej. Se cargó dos veces', accion: motivo => db.rpc('anular_pago', { id: p.id, motivo }),
  }), () => 'Cobro anulado.');
  const anularReintegro = r => async () => hecho(await dialogoMotivo({
    titulo: 'Anular devolución', boton: 'Anular devolución', texto: `Devolución de ${gs(r.monto)} del ${fechaHora(r.entregado_en)}.`,
    ejemplo: 'Ej. Se cargó por error', accion: motivo => db.rpc('anular_reintegro', { id: r.id, motivo }),
  }), () => 'Devolución anulada.');

  async function entregar() {
    const modo = segmento([['local', 'Retira en el local', 'lugar'], ['domicilio', 'A domicilio', 'envio']], 'local', m => { dir.hidden = m !== 'domicilio'; });
    const direccion = h('input', { class: 'input', placeholder: 'Dirección de entrega', maxlength: 200 });
    const dir = campo('Dirección', direccion); dir.hidden = true;
    const editor = v.debe > 0 && !v.plan_frecuencia ? editorPlan(v.debe) : null;
    const r = await ventana({
      titulo: 'Entregar', ancho: 620,
      cuerpo: [campo('Cómo se entrega', modo), dir,
        v.debe > 0 ? h('div', { class: 'nota nota-alerta', style: { marginBottom: '16px' } }, icono('alerta'),
          h('div', null, `Se lleva debiendo ${gs(v.debe)}.`, editor ? ' Elegí cómo va a pagar el saldo:' : ` Sigue el plan ${textoFrecuencia(v.plan_frecuencia, 1)} que ya tiene.`)) : null,
        editor],
      acciones: [{ texto: 'Volver', valor: null }, {
        texto: 'Confirmar entrega', clase: 'btn-primario',
        accion: async () => {
          if (editor) { const err = editor.error(); if (err) { aviso(err, 'error'); return false; } }
          return db.rpc('entregar_venta', { id: v.id, entrega_modo: modo.valor(), entrega_direccion: direccion.value, plan: editor ? editor.valor() : null });
        },
      }],
    });
    hecho(r, () => 'Entrega registrada: salió del stock.');
  }

  async function cambio() {
    const todas = (await db.todos('v_inventario', { order: 'modelo.asc,color.asc,orden.asc' })).filter(x => x.activo);
    let lugar = local || v.local_id;
    const hay = x => varios ? (x.por_local?.find(p => p.local_id === lugar)?.disponible || 0) : x.disponible;
    const id = uuid();
    const vuelven = v.en_mano.map(x => ({ x, cantidad: 0 }));
    const salen = [];                                  // { x, cantidad, precio }
    const resumen = h('div', { class: 'resumen-venta' });
    const precioSale = s => {                        // mismo modelo que algo que vuelve: vale lo mismo que pagó
      const igual = vuelven.find(r => r.cantidad > 0 && r.x.modelo_id === s.x.modelo_id);
      return igual ? igual.x.precio : s.x.precio;
    };
    const pintarResumen = () => {
      const vuelve = vuelven.reduce((a, r) => a + r.cantidad * r.x.precio, 0);
      const sale = salen.reduce((a, s) => a + s.cantidad * (s.precio ?? precioSale(s)), 0);
      const dif = sale - vuelve;
      vaciar(resumen).append(
        h('div', { class: 'total-fila' }, h('span', null, 'Vuelve'), h('strong', { class: 'num' }, gs(vuelve))),
        h('div', { class: 'total-fila' }, h('span', null, 'Se lleva'), h('strong', { class: 'num' }, gs(sale))),
        h('div', { class: 'total-fila total' }, h('span', null, dif > 0 ? 'El cliente paga' : dif < 0 ? 'Hay que devolverle' : 'Diferencia'), h('strong', { class: 'num' }, gs(Math.abs(dif)))));
    };
    const filaArt = (x, extra) => h('div', { class: 'fila-cambio' }, mini(x.foto),
      h('div', { style: { flex: 1, minWidth: 0 } }, h('strong', null, `${x.modelo} · Talle ${x.talle}`), h('div', { class: 'tenue' }, `${x.color} · ${x.codigo}`)), extra);
    const listaVuelven = h('div', null, vuelven.map(r => filaArt(r.x, h('div', { class: 'der' },
      h('input', { class: 'input input-cant', type: 'number', min: 0, max: r.x.cantidad, value: 0, 'aria-label': `Devuelve ${r.x.codigo}`,
        oninput: e => { r.cantidad = Math.min(r.x.cantidad, Math.max(0, parseInt(e.target.value, 10) || 0)); pintarSalen(); pintarResumen(); } }),
      h('div', { class: 'tenue num' }, `de ${r.x.cantidad} · ${gs(r.x.precio)}`)))));
    const listaSalen = h('div');
    const pintarSalen = () => vaciar(listaSalen).append(...salen.map(s => {
      const precio = puede('precios') ? inputGs(s.precio ?? precioSale(s), { class: 'input input-precio', 'aria-label': `Precio de ${s.x.codigo}` }) : null;
      precio?.addEventListener('input', () => { s.precio = precio.valorGs() ?? 0; pintarResumen(); });
      return filaArt(s.x, h('div', { class: 'der' },
        h('input', { class: 'input input-cant', type: 'number', min: 1, max: hay(s.x), value: s.cantidad, 'aria-label': `Se lleva ${s.x.codigo}`,
          oninput: e => { s.cantidad = Math.max(0, parseInt(e.target.value, 10) || 0); pintarResumen(); } }),
        precio || h('div', { class: 'tenue num' }, gs(precioSale(s))),
        h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Quitar', onclick: () => { salen.splice(salen.indexOf(s), 1); pintarSalen(); pintarResumen(); } }, icono('borrar'))));
    }));
    // buscador de lo nuevo (lo que hay en el local)
    const buscar = h('input', { class: 'input', type: 'search', placeholder: 'Buscá el talle o artículo nuevo', autocomplete: 'off' });
    const resultados = h('div', { class: 'resultados', hidden: true });
    buscar.addEventListener('input', () => {
      const q = normal(buscar.value).split(/\s+/).filter(Boolean);
      const enc = q.length ? todas.filter(x => hay(x) > 0 && q.every(w => normal(`${x.codigo} ${x.modelo} ${x.color} talle ${x.talle}`).includes(w))).slice(0, 8) : [];
      // primero los del mismo modelo que lo que devuelve
      const modelos = new Set(v.en_mano.map(x => x.modelo_id));
      enc.sort((a, b) => modelos.has(b.modelo_id) - modelos.has(a.modelo_id));
      vaciar(resultados).append(...enc.map(x => h('button', { type: 'button', onmousedown: e => e.preventDefault(), onclick: () => {
        const s = salen.find(y => y.x.id === x.id); if (s) s.cantidad++; else salen.push({ x, cantidad: 1, precio: null });
        buscar.value = ''; resultados.hidden = true; pintarSalen(); pintarResumen();
      } }, mini(x.foto), h('div', { style: { flex: 1 } }, h('strong', null, `${x.modelo} · Talle ${x.talle}`), h('div', { class: 'tenue' }, `${x.color} · ${x.codigo}`)),
        h('span', { class: 'tenue num' }, `Hay ${num(hay(x))}`))));
      resultados.hidden = !enc.length;
    });
    buscar.addEventListener('blur', () => setTimeout(() => { resultados.hidden = true; }, 150));
    // con varios locales: dónde se hace el cambio (ahí vuelve y de ahí sale)
    const selLocal = varios ? h('select', { class: 'select' }, locales.map(l => h('option', { value: String(l.id), selected: l.id === lugar }, l.nombre))) : null;
    selLocal?.addEventListener('change', () => { lugar = Number(selLocal.value); for (let i = salen.length - 1; i >= 0; i--) if (hay(salen[i].x) <= 0) salen.splice(i, 1); pintarSalen(); pintarResumen(); });
    const motivo = h('input', { class: 'input', placeholder: 'Ej. Le quedó chico', maxlength: 200 });
    pintarResumen();
    const r = await ventana({
      titulo: 'Cambio o devolución', ancho: 760,
      cuerpo: [
        selLocal ? campo('Local donde se hace', selLocal) : null,
        h('h3', { class: 'sub-titulo' }, 'Lo que trae el cliente'), listaVuelven,
        h('h3', { class: 'sub-titulo', style: { marginTop: '18px' } }, 'Lo que se lleva a cambio'),
        h('p', { class: 'tenue', style: { marginTop: '-6px' } }, 'Dejalo vacío si es una devolución. Si es del mismo modelo, vale lo mismo que pagó.'),
        h('div', { class: 'buscador', style: { marginBottom: '10px' } }, h('div', { class: 'input-ico' }, icono('buscar'), buscar), resultados),
        listaSalen, h('div', { class: 'tarjeta', style: { margin: '14px 0' } }, resumen), campo('Motivo', motivo)],
      acciones: [{ texto: 'Volver', valor: null }, {
        texto: 'Registrar', clase: 'btn-primario',
        accion: async () => {
          const vu = vuelven.filter(r => r.cantidad > 0), sa = salen.filter(s => s.cantidad > 0);
          if (!vu.length) { aviso('Elegí lo que trae el cliente.', 'error'); return false; }
          if (motivo.value.trim().length < 4) { aviso('Escribí el motivo.', 'error'); motivo.focus(); return false; }
          const sinStock = sa.find(s => s.cantidad > hay(s.x));
          if (sinStock) { aviso(`De ${sinStock.x.codigo} hay ${num(hay(sinStock.x))}.`, 'error'); return false; }
          return db.rpc('registrar_cambio', {
            id, venta_id: v.id, local_id: lugar, motivo: motivo.value.trim(),
            vuelven: vu.map(r => ({ variante_id: r.x.variante_id, cantidad: r.cantidad })),
            salen: sa.map(s => ({ variante_id: s.x.id, cantidad: s.cantidad, ...(s.precio != null && s.precio !== precioSale(s) ? { precio: s.precio } : {}) })),
          });
        },
      }],
    });
    hecho(r, x => x.debe > 0 ? `Cambio registrado. El cliente tiene que pagar ${gs(x.debe)}.` : x.a_reintegrar > 0 ? `Registrado. Hay que devolverle ${gs(x.a_reintegrar)}.` : 'Cambio registrado.');
  }

  const acciones = [];
  if (!cancelada && puede('anular')) acciones.push(h('button', { class: 'btn btn-peligro', type: 'button', onclick: cancelar }, icono('anular'), reservada ? 'Cancelar reserva' : 'Anular venta'));
  if (entregada && puede('ventas') && v.en_mano.length) acciones.push(h('button', { class: 'btn', type: 'button', onclick: cambio }, icono('cambio'), 'Cambio o devolución'));
  if (!cancelada && v.debe > 0 && (puede('ventas') || puede('cobros'))) acciones.push(h('button', { class: 'btn', type: 'button', onclick: plan }, icono('calendario'), v.plan_frecuencia ? 'Cambiar plan' : 'Plan de pago'));
  if (v.a_reintegrar > 0 && puede('cobros')) acciones.push(h('button', { class: 'btn btn-primario', type: 'button', onclick: devolver }, icono('dinero'), 'Devolver dinero'));
  if (!cancelada && v.debe > 0 && puede('cobros')) acciones.push(h('button', { class: `btn ${reservada && puede('ventas') ? '' : 'btn-primario'}`, type: 'button', onclick: cobrar }, icono('dinero'), 'Cobrar'));
  if (reservada && puede('ventas')) acciones.push(h('button', { class: 'btn btn-primario', type: 'button', onclick: entregar }, icono('check'), 'Entregar'));

  // ---------------------------------------------------------------- artículos
  const originales = v.lineas.filter(l => !l.cambio_id);
  const filaLinea = l => h('tr', null,
    h('td', { 'data-movil': 'ancho' }, h('a', { class: 'prod', href: `#/productos/${l.modelo_id}?color=${l.color_id}`, style: { color: 'inherit' } }, mini(l.foto),
      h('div', null, h('strong', null, l.modelo), h('span', null, `${l.color} · `, h('span', { class: 'codigo' }, l.codigo))))),
    h('td', { class: 'cen', 'data-etq': 'Talle' }, h('strong', null, l.talle)),
    h('td', { class: 'der num', 'data-etq': l.cantidad < 0 ? 'Vuelve' : 'Cantidad' }, h('strong', { style: { color: l.cantidad < 0 ? 'var(--rojo)' : null } }, l.cantidad < 0 ? `Vuelve ${num(-l.cantidad)}` : num(l.cantidad))),
    h('td', { class: 'der', 'data-etq': 'Precio' }, h('strong', { class: 'num' }, gs(l.precio)),
      l.precio !== l.precio_lista ? h('div', { class: 'precio-lista' }, `Lista ${gs(l.precio_lista)}`) : null,
      l.motivo_precio ? h('div', { class: 'tenue chico' }, `${l.motivo_precio}${l.precio_por ? ` · ${l.precio_por}` : ''}`) : null),
    h('td', { class: 'der num', 'data-etq': 'Subtotal' }, h('strong', null, `${l.cantidad < 0 ? '− ' : ''}${gs(Math.abs(l.cantidad * l.precio))}`)),
    verGanancia ? h('td', { class: 'der num tenue', 'data-etq': 'Costo' }, l.costo_unitario != null ? gs(l.costo_unitario) : 'sin costo') : null);
  const cabTabla = () => h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', { class: 'cen' }, 'Talle'), h('th', { class: 'der' }, 'Cantidad'),
    h('th', { class: 'der' }, 'Precio'), h('th', { class: 'der' }, 'Subtotal'), verGanancia ? h('th', { class: 'der' }, 'Costo') : null));
  const bloquesCambio = v.lista_cambios.map(c => h('div', { class: 'bloque-cambio' },
    h('div', { class: 'bloque-cambio-cab' }, icono('cambio'), h('strong', null, `Cambio o devolución · ${fechaHora(c.creado_en)}`),
      h('span', { class: 'tenue' }, `${c.creado_por}${varios ? ` · ${c.local}` : ''} · ${c.motivo}`)),
    h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' }, cabTabla(), h('tbody', null, v.lineas.filter(l => l.cambio_id === c.id).map(filaLinea))))));

  // ---------------------------------------------------------------- dinero
  const filasPagos = [
    ...v.pagos.map(p => ({ en: p.cobrado_en, el: h('div', { class: `fila-dinero ${p.anulado_en ? 'anulada' : ''}` },
      h('div', { class: 'fila-dinero-ico' }, icono('dinero')),
      h('div', { style: { flex: 1, minWidth: 0 } }, h('strong', null, `Cobro · ${MEDIOS[p.medio]}`),
        h('div', { class: 'tenue' }, `${fechaHora(p.cobrado_en)} · ${p.cobrado_por}${varios && p.local !== v.local ? ` · en ${p.local}` : ''}${p.nota ? ` · ${p.nota}` : ''}`),
        p.anulado_en ? h('div', { class: 'texto-peligro' }, `Anulado por ${p.anulado_por}: ${p.motivo_anulacion}`) : null),
      h('div', { class: 'der' }, h('strong', { class: 'num' }, gs(p.monto)),
        !p.anulado_en && puede('anular') ? h('button', { class: 'btn-texto', type: 'button', onclick: anularPago(p) }, 'Anular') : null)) })),
    ...v.reintegros.map(r => ({ en: r.entregado_en, el: h('div', { class: `fila-dinero devolucion ${r.anulado_en ? 'anulada' : ''}` },
      h('div', { class: 'fila-dinero-ico' }, icono('cambio')),
      h('div', { style: { flex: 1, minWidth: 0 } }, h('strong', null, `Devolución al cliente · ${MEDIOS[r.medio]}`),
        h('div', { class: 'tenue' }, `${fechaHora(r.entregado_en)} · ${r.entregado_por}${r.nota ? ` · ${r.nota}` : ''}`),
        r.anulado_en ? h('div', { class: 'texto-peligro' }, `Anulada por ${r.anulado_por}: ${r.motivo_anulacion}`) : null),
      h('div', { class: 'der' }, h('strong', { class: 'num' }, `− ${gs(r.monto)}`),
        !r.anulado_en && puede('anular') ? h('button', { class: 'btn-texto', type: 'button', onclick: anularReintegro(r) }, 'Anular') : null)) })),
  ].sort((a, b) => new Date(a.en) - new Date(b.en)).map(x => x.el);

  const totales = h('div', null,
    v.descuento > 0 ? h('div', { class: 'total-fila' }, h('span', null, 'Precio de lista'), h('strong', { class: 'num' }, gs(v.total_lista))) : null,
    v.descuento > 0 ? h('div', { class: 'total-fila' }, h('span', null, 'Descuento'), h('strong', { class: 'num' }, `− ${gs(v.descuento)}`)) : null,
    h('div', { class: 'total-fila total' }, h('span', null, cancelada ? 'Total (cancelada)' : 'Total'), h('strong', { class: 'num' }, gs(v.total))),
    h('div', { class: 'total-fila' }, h('span', null, 'Pagado'), h('strong', { class: 'num' }, gs(v.pagado))),
    v.reintegrado > 0 ? h('div', { class: 'total-fila' }, h('span', null, 'Devuelto al cliente'), h('strong', { class: 'num' }, `− ${gs(v.reintegrado)}`)) : null,
    h('div', { class: `total-fila ${v.debe > 0 || v.a_reintegrar > 0 ? 'saldo' : ''}` },
      h('span', null, v.a_reintegrar > 0 ? 'Falta devolverle' : v.debe > 0 ? 'Debe' : 'Saldo'),
      h('strong', { class: 'num' }, gs(v.a_reintegrar > 0 ? v.a_reintegrar : v.debe))),
    verGanancia ? h('div', { class: 'total-fila' }, h('span', null, 'Ganancia',
        !v.costo_completo && !cancelada ? h('small', { class: 'tenue', style: { display: 'block', fontWeight: 500, fontSize: '13px' } },
          v.ganancia == null ? 'Sin costo cargado en las entradas.' : 'Algún artículo no tiene costo cargado.') : null),
      h('strong', { class: 'num', style: { color: v.ganancia < 0 ? 'var(--rojo)' : 'var(--verde)' } }, v.ganancia == null ? '—' : gs(v.ganancia))) : null);

  // ---------------------------------------------------------------- plan de pago
  const tarjetaPlan = v.plan_frecuencia && !cancelada ? h('div', { class: 'tarjeta' },
    h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Plan de pago'),
      v.atrasado > 0 ? h('span', { class: 'chip chip-peligro' }, `Atrasado ${gs(v.atrasado)}`) : v.debe > 0 ? h('span', { class: 'chip chip-ok' }, 'Al día') : h('span', { class: 'chip chip-ok' }, 'Pagado')),
    h('div', { class: 'tarjeta-pad', style: { paddingBottom: '6px' } },
      h('p', { style: { margin: 0 } }, h('strong', null, `${FRECUENCIAS[v.plan_frecuencia]}: ${num(v.plan_cuotas)} ${v.plan_cuotas === 1 ? 'cuota' : 'cuotas'} de ${gs(v.plan_cuota)}`),
        v.plan_base > 0 ? h('span', { class: 'tenue' }, ` · ya había pagado ${gs(v.plan_base)}`) : null),
      v.debe > 0 && v.proxima_cuota_fecha ? h('p', { class: 'tenue', style: { margin: '6px 0 0' } }, `Próxima: ${gs(v.proxima_cuota_monto)} el ${fecha(v.proxima_cuota_fecha)}`) : null),
    h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-cuotas' },
      h('thead', null, h('tr', null, h('th', null, 'Cuota'), h('th', null, 'Fecha'), h('th', { class: 'der' }, 'Monto'), h('th', null, ''))),
      h('tbody', null, v.cuotas.map(c => h('tr', null,
        h('td', null, `${c.n}`), h('td', { class: 'num' }, fecha(c.fecha)), h('td', { class: 'der num' }, gs(c.monto)),
        h('td', null, h('span', { class: `chip chip-chico ${c.estado === 'pagada' ? 'chip-ok' : c.estado === 'vencida' ? 'chip-peligro' : ''}` },
          ({ pagada: 'Pagada', vencida: 'Vencida', pendiente: 'Pendiente' })[c.estado]))))))))
    : null;

  // ---------------------------------------------------------------- historial
  const mostrador = !!v.entregada_en && v.entregada_en === v.creada_en;   // se registró y entregó en el mismo momento
  const ev = [{ en: v.creada_en, ico: 'ventas', titulo: mostrador ? 'Venta de mostrador: se la llevó en el acto' : 'Se reservó', texto: v.creada_por }];
  if (v.entregada_en && !mostrador) ev.push({ en: v.entregada_en, ico: 'check', titulo: v.entrega_modo === 'domicilio' ? 'Se entregó a domicilio' : 'Se entregó en el local',
    texto: `${v.entregada_por}${v.entrega_direccion ? ` · ${v.entrega_direccion}` : ''}` });
  for (const p of v.pagos) ev.push({ en: p.cobrado_en, ico: 'dinero', titulo: `Cobro de ${gs(p.monto)}`, texto: `${p.cobrado_por} · ${MEDIOS[p.medio]}${p.anulado_en ? ' · anulado' : ''}` });
  for (const p of v.pagos.filter(p => p.anulado_en)) ev.push({ en: p.anulado_en, ico: 'anular', clase: 'anulado', titulo: `Se anuló el cobro de ${gs(p.monto)}`, texto: `${p.anulado_por} · ${p.motivo_anulacion}` });
  for (const r of v.reintegros) ev.push({ en: r.entregado_en, ico: 'cambio', titulo: `Se devolvió ${gs(r.monto)}`, texto: `${r.entregado_por} · ${MEDIOS[r.medio]}` });
  for (const c of v.lista_cambios) ev.push({ en: c.creado_en, ico: 'cambio', titulo: 'Cambio o devolución', texto: `${c.creado_por} · ${c.motivo}` });
  if (v.revisada_en) ev.push({ en: v.revisada_en, ico: 'reloj', titulo: 'Se decidió mantener la reserva', texto: v.revisada_por });
  if (v.cancelada_en) ev.push({ en: v.cancelada_en, ico: 'anular', clase: 'anulado', titulo: v.entregada_en ? 'Se anuló la venta' : 'Se canceló la reserva', texto: `${v.cancelada_por} · ${v.motivo_cancelacion}` });
  ev.sort((a, b) => new Date(a.en) - new Date(b.en));

  const dato = (etq, valor) => h('div', { class: 'dato' }, h('span', null, etq), h('strong', null, valor));
  return h('div', { 'data-titulo': `${titulo} ${nVenta(v.numero)}` },
    h('div', { class: 'miga' }, h('a', { href: '#/ventas' }, 'Ventas'), '/', h('span', null, nVenta(v.numero))),
    h('div', { class: 'cab' }, h('div', null, h('h1', null, titulo),
      h('div', { class: 'sub' }, v.cliente_id ? [enlaceCliente(v), v.cliente_telefono ? enlaceWhatsapp(v.cliente_telefono) : null] : 'Cliente de mostrador')),
      acciones.length ? h('div', { class: 'acciones' }, acciones) : null),
    cancelada ? h('div', { class: 'sello-anulada' }, icono('anular'),
      h('div', null, h('strong', null, `${v.entregada_en ? 'Anulada' : 'Cancelada'} por ${v.cancelada_por} el ${fechaHora(v.cancelada_en)}`), h('div', null, `Motivo: ${v.motivo_cancelacion}`))) : null,
    v.revisar ? h('div', { class: 'nota nota-alerta', style: { marginBottom: '20px' } }, icono('reloj'),
      h('div', { style: { flex: 1 } }, h('strong', null, 'Lleva más de 30 días sin seña.'), ' Decidí si se mantiene o se libera.'),
      puede('anular') ? h('div', { class: 'acciones-fila' }, h('button', { class: 'btn btn-chico', type: 'button', onclick: mantener }, 'Mantener'),
        h('button', { class: 'btn btn-chico btn-peligro', type: 'button', onclick: cancelar }, 'Liberar')) : null) : null,
    v.a_reintegrar > 0 ? h('div', { class: 'nota nota-alerta', style: { marginBottom: '20px' } }, icono('dinero'),
      h('div', null, h('strong', null, `Falta devolverle ${gs(v.a_reintegrar)} al cliente.`), ' Cuando se le entregue el dinero, registralo con "Devolver dinero".')) : null,
    h('div', { class: 'tarjeta tarjeta-pad encabezado' },
      h('div', { class: 'encabezado-num' }, h('span', { class: 'numero' }, nVenta(v.numero)), chipVenta(v), chipSaldo(v)),
      h('div', { class: 'datos-fila' },
        dato('Fecha', fechaHora(v.creada_en)), dato('Vendió', v.creada_por), varios ? dato('Local', v.local) : null,
        v.entregada_en ? dato('Entrega', `${v.entrega_modo === 'domicilio' ? 'A domicilio' : 'En el local'} · ${fecha(v.entregada_en)}`) : null,
        v.nota ? dato('Nota', v.nota) : null)),
    h('div', { class: 'tarjeta', style: { margin: '20px 0' } },
      h('div', { class: 'tarjeta-cab' }, h('h2', null, v.lista_cambios.length ? 'Lo que se vendió' : 'Lo que se llevó'), h('span', { class: 'tenue' }, `${num(v.unidades)} en total`)),
      h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' }, cabTabla(), h('tbody', null, originales.map(filaLinea)))),
      bloquesCambio),
    h('div', { class: 'rejilla-2', style: { alignItems: 'start' } },
      h('div', { class: 'columna' },
        h('div', { class: 'tarjeta' },
          h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Cobros'), v.debe > 0 && puede('cobros') && !cancelada ? h('div', { class: 'acciones' }, h('button', { class: 'btn btn-chico', type: 'button', onclick: cobrar }, icono('dinero'), 'Cobrar')) : null),
          filasPagos.length ? h('div', null, filasPagos) : h('div', { class: 'tarjeta-pad tenue' }, 'Todavía no hay cobros.'),
          totales),
        tarjetaPlan),
      h('div', { class: 'tarjeta tarjeta-pad' }, h('h2', { style: { fontSize: '22px', marginBottom: '14px' } }, 'Historial'),
        h('ul', { class: 'seguimiento' }, ev.map(e => h('li', { class: e.clase || 'hecho' }, h('span', { class: 'paso-ico' }, icono(e.ico)),
          h('div', null, h('strong', null, e.titulo), h('span', null, `${fechaHora(e.en)} · ${e.texto}`))))))));
}
