// Piezas compartidas de ventas: estados, plan de pago, elegir cliente y las ventanas de cobro,
// devolución de dinero y motivo.
import { db } from './api.js';
import { h, icono, gs, num, fecha, campo, inputGs, segmento, aviso, ventana, uuid, normal, vaciar,
         whatsapp, hoyISO, MEDIOS, FRECUENCIAS } from './ui.js';

// ---------------------------------------------------------------- Estados
export function chipVenta(v) {
  if (v.estado === 'cancelada') return h('span', { class: 'chip chip-peligro' }, v.entregada_en ? 'Anulada' : 'Cancelada');
  if (v.estado === 'reservada') return h('span', { class: 'chip chip-alerta' }, 'Reservada');
  return h('span', { class: 'chip chip-ok' }, 'Entregada');
}
export function chipSaldo(v, chico = false) {
  const c = chico ? ' chip-chico' : '';
  if (v.a_reintegrar > 0) return h('span', { class: `chip chip-peligro${c}` }, `Devolver ${gs(v.a_reintegrar)}`);
  if (v.atrasado > 0) return h('span', { class: `chip chip-peligro${c}` }, `Atrasado ${gs(v.atrasado)}`);
  if (v.debe > 0) return h('span', { class: `chip chip-alerta${c}` }, `Debe ${gs(v.debe)}`);
  if (v.estado === 'cancelada' || !v.total) return null;
  return h('span', { class: `chip chip-ok${c}` }, 'Pagada');
}
export const textoFrecuencia = (f, n) => ({ semanal: n === 1 ? 'semanal' : 'semanales', quincenal: n === 1 ? 'quincenal' : 'quincenales', mensual: n === 1 ? 'mensual' : 'mensuales' })[f] || f;
export const enlaceCliente = v => v.cliente_id
  ? h('a', { href: '#/clientes/' + v.cliente_id }, v.cliente)
  : h('span', { class: 'tenue' }, 'Cliente de mostrador');
export function enlaceWhatsapp(tel) {
  const url = whatsapp(tel);
  return url ? h('a', { href: url, target: '_blank', rel: 'noopener', class: 'enlace-wa', onclick: e => e.stopPropagation() }, icono('telefono'), tel) : null;
}

// ---------------------------------------------------------------- Fechas de cuotas (igual que en la base)
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function fechaCuota(inicio, frec, k) {
  const [y, m, d] = inicio.split('-').map(Number);
  if (frec === 'semanal') return iso(new Date(y, m - 1, d + (k - 1) * 7));
  if (frec === 'quincenal') return iso(new Date(y, m - 1, d + (k - 1) * 15));
  const ultimo = new Date(y, m - 1 + k, 0).getDate();      // último día del mes de la cuota
  return iso(new Date(y, m - 2 + k, Math.min(d, ultimo)));
}
const PRIMERA = { semanal: 7, quincenal: 15, mensual: 30 };
const sumarDias = (s, n) => { const [y, m, d] = s.split('-').map(Number); return iso(new Date(y, m - 1, d + n)); };

// ---------------------------------------------------------------- Plan de pago
// Elegir cómo se paga un saldo: frecuencia, cuántas cuotas (o de cuánto) y la fecha de la primera.
export function editorPlan(saldo, previo = null) {
  let frec = previo?.plan_frecuencia || 'semanal', inicioTocado = !!previo?.plan_inicio;
  const cuotas = h('input', { class: 'input', type: 'number', min: 1, max: 60, inputmode: 'numeric', 'aria-label': 'Cantidad de cuotas' });
  const monto = inputGs(null, { 'aria-label': 'Monto de cada cuota' });
  const hoy = hoyISO();
  const inicio = h('input', { class: 'input', type: 'date', min: hoy, value: previo?.plan_inicio && previo.plan_inicio >= hoy ? previo.plan_inicio : sumarDias(hoy, PRIMERA[frec]) });
  const resumen = h('div', { class: 'plan-resumen' });
  const redondear = n => Math.ceil(saldo / n / 1000) * 1000;
  const pintar = () => {
    const c = monto.valorGs();
    vaciar(resumen);
    if (!c || !inicio.value) return;
    const n = Math.ceil(saldo / c), ultima = saldo - c * (n - 1);
    const fechas = Array.from({ length: Math.min(n, 4) }, (_, i) => fecha(fechaCuota(inicio.value, frec, i + 1)));
    resumen.append(icono('calendario'), h('div', null,
      h('strong', null, `${num(n)} ${n === 1 ? 'cuota' : 'cuotas'} ${textoFrecuencia(frec, n)} de ${gs(c)}`),
      ultima !== c ? h('span', null, ` (la última de ${gs(ultima)})`) : null,
      h('div', { class: 'tenue' }, `${fechas.join(', ')}${n > 4 ? '…' : ''}`)));
  };
  const n0 = previo?.plan_cuota ? Math.max(1, Math.ceil(saldo / previo.plan_cuota)) : (saldo > 400000 ? 4 : 2);
  cuotas.value = n0;
  monto.value = num(previo?.plan_cuota && n0 > 1 ? Math.min(previo.plan_cuota, saldo) : redondear(n0));
  cuotas.addEventListener('input', () => { const n = Math.max(1, parseInt(cuotas.value, 10) || 1); monto.value = num(redondear(n)); pintar(); });
  monto.addEventListener('input', () => { const c = monto.valorGs(); if (c) cuotas.value = Math.ceil(saldo / c); pintar(); });
  inicio.addEventListener('input', () => { inicioTocado = true; pintar(); });
  const seg = segmento(Object.entries(FRECUENCIAS), frec, v => {
    frec = v; if (!inicioTocado) inicio.value = sumarDias(hoy, PRIMERA[v]); pintar();
  });
  pintar();
  const el = h('div', { class: 'editor-plan' },
    campo('Paga', seg),
    h('div', { class: 'form-grid plan-grid' }, campo('Cuotas', cuotas), campo('De', monto), h('div', { class: 'ancho' }, campo('Primera cuota', inicio))),
    resumen);
  el.valor = () => ({ frecuencia: frec, cuota: monto.valorGs(), inicio: inicio.value });
  el.error = () => {
    if (!monto.valorGs()) return 'Poné el monto de cada cuota.';
    if (!inicio.value) return 'Elegí la fecha de la primera cuota.';
    if (inicio.value < hoy) return 'La primera cuota no puede ser antes de hoy.';
    return null;
  };
  return el;
}

// ---------------------------------------------------------------- Clientes
export async function dialogoCliente(cliente = null, nombreInicial = '') {
  const id = cliente?.id || uuid();
  const nombre = h('input', { class: 'input', value: cliente?.nombre || nombreInicial, maxlength: 120, autocomplete: 'off' });
  const telefono = h('input', { class: 'input', type: 'tel', value: cliente?.telefono || '', placeholder: 'Ej. 0981 123 456', maxlength: 40 });
  const direccion = h('input', { class: 'input', value: cliente?.direccion || '', placeholder: 'Para entregas a domicilio', maxlength: 200 });
  const nota = h('input', { class: 'input', value: cliente?.nota || '', placeholder: 'Opcional', maxlength: 300 });
  return ventana({
    titulo: cliente ? 'Editar cliente' : 'Nuevo cliente',
    cuerpo: [campo('Nombre y apellido', nombre), campo('Teléfono o WhatsApp', telefono), campo('Dirección', direccion), campo('Nota', nota)],
    acciones: [{ texto: 'Cancelar', valor: null }, {
      texto: 'Guardar cliente', clase: 'btn-primario',
      accion: async () => {
        if (!nombre.value.trim()) { aviso('Escribí el nombre del cliente.', 'error'); nombre.focus(); return false; }
        // sin internet queda en el equipo y se sube antes que la venta que lo usa
        return db.rpc('guardar_cliente', { id, nombre: nombre.value, telefono: telefono.value, direccion: direccion.value, nota: nota.value },
          { sinRed: { resumen: `${cliente ? 'Datos de' : 'Cliente nuevo:'} ${nombre.value.trim()}` } });
      },
    }],
  });
}

// Buscador de clientes (por nombre o teléfono) con la opción de cargar uno nuevo.
export function selectorCliente(clientes, { inicial = null, alCambiar, textoVacio = 'Cliente de mostrador', puedeCargar = true } = {}) {
  let elegido = inicial;
  const el = h('div', { class: 'selector-cliente' });
  const buscar = h('input', { class: 'input', type: 'search', placeholder: 'Buscá por nombre o teléfono', autocomplete: 'off', 'aria-label': 'Buscar cliente' });
  const resultados = h('div', { class: 'resultados', hidden: true });
  let encontrados = [], foco = 0, ocultar;
  const elegir = c => { elegido = c; buscar.value = ''; encontrados = []; pintar(); alCambiar?.(c); };
  const nuevo = async () => {
    const c = await dialogoCliente(null, /\d/.test(buscar.value) ? '' : buscar.value.trim());
    if (c?.id) { clientes.push(c); elegir(c); aviso(c.pendiente ? `Cliente ${c.nombre} guardado en este equipo: se sube cuando vuelva la conexión.` : `Cliente ${c.nombre} guardado.`); }
  };
  const pintarResultados = () => {
    vaciar(resultados);
    resultados.hidden = !encontrados.length && !buscar.value.trim();
    encontrados.forEach((c, i) => resultados.appendChild(h('button', {
      type: 'button', class: i === foco ? 'foco' : '', onmousedown: e => e.preventDefault(), onclick: () => elegir(c),
    }, h('div', { class: 'avatar avatar-chico' }, c.nombre.split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase()),
      h('div', { style: { flex: 1, minWidth: 0 } }, h('strong', null, c.nombre), h('div', { class: 'tenue' }, c.telefono || 'Sin teléfono')),
      c.debe > 0 ? h('span', { class: 'chip chip-alerta chip-chico' }, `Debe ${gs(c.debe)}`) : null)));
    if (buscar.value.trim() && puedeCargar) resultados.appendChild(h('button', { type: 'button', onmousedown: e => e.preventDefault(), onclick: nuevo },
      h('div', { class: 'avatar avatar-chico' }, icono('mas')), h('strong', null, `Cargar "${buscar.value.trim()}" como cliente nuevo`)));
  };
  const filtrar = () => {
    const q = normal(buscar.value).split(/\s+/).filter(Boolean);
    const dig = buscar.value.replace(/\D/g, '');
    encontrados = q.length ? clientes.filter(c => c.activo !== false && (q.every(w => normal(c.nombre).includes(w)) ||
      (dig.length >= 3 && String(c.telefono || '').replace(/\D/g, '').includes(dig)))).slice(0, 8) : [];
    foco = 0; pintarResultados();
  };
  buscar.addEventListener('input', () => { clearTimeout(ocultar); filtrar(); });
  buscar.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { foco = Math.min(encontrados.length - 1, foco + 1); pintarResultados(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { foco = Math.max(0, foco - 1); pintarResultados(); e.preventDefault(); }
    if (e.key === 'Enter') { e.preventDefault(); if (encontrados[foco]) elegir(encontrados[foco]); }
  });
  buscar.addEventListener('blur', () => { ocultar = setTimeout(() => { if (document.activeElement !== buscar) resultados.hidden = true; }, 150); });
  buscar.addEventListener('focus', () => { clearTimeout(ocultar); if (buscar.value.trim()) resultados.hidden = false; });

  function pintar() {
    vaciar(el);
    if (elegido) {
      el.append(h('div', { class: 'cliente-elegido' },
        h('div', { class: 'avatar' }, elegido.nombre.split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase()),
        h('div', { style: { flex: 1, minWidth: 0 } }, h('strong', null, elegido.nombre),
          h('div', { class: 'tenue' }, elegido.telefono || 'Sin teléfono'),
          elegido.debe > 0 ? h('div', { class: 'cliente-debe' }, icono('alerta'), `Ya debe ${gs(elegido.debe)} de otras compras`) : null),
        h('button', { class: 'btn btn-chico', type: 'button', onclick: () => { elegido = null; pintar(); alCambiar?.(null); setTimeout(() => buscar.focus(), 0); } }, 'Cambiar')));
    } else {
      el.append(h('div', { class: 'buscador' }, h('div', { class: 'input-ico' }, icono('buscar'), buscar), resultados),
        h('div', { class: 'cliente-acciones' },
          textoVacio ? h('span', { class: 'tenue' }, textoVacio) : null,
          puedeCargar ? h('button', { class: 'btn btn-chico', type: 'button', onclick: nuevo }, icono('mas'), 'Cliente nuevo') : null));
    }
  }
  pintar();
  el.valor = () => elegido;
  return el;
}

// ---------------------------------------------------------------- Ventanas de dinero
const selectorMedio = (inicial = 'efectivo') => segmento(Object.entries(MEDIOS), inicial);

// Cobrar una seña, una cuota o todo lo que se debe.
export async function dialogoCobro(v, local) {
  const id = uuid();                                   // el mismo id si se reintenta: no se cobra dos veces
  const sugerido = v.atrasado > 0 ? v.atrasado : (v.proxima_cuota_monto && v.proxima_cuota_monto < v.debe ? v.proxima_cuota_monto : v.debe);
  const monto = inputGs(sugerido, { 'aria-label': 'Monto cobrado' });
  const medio = selectorMedio();
  const nota = h('input', { class: 'input', placeholder: 'Opcional: número de transferencia, comprobante…', maxlength: 200 });
  const rapidos = h('div', { class: 'acciones-fila', style: { justifyContent: 'flex-start', marginBottom: '14px' } },
    v.proxima_cuota_monto && v.proxima_cuota_monto < v.debe ? h('button', { class: 'btn btn-chico', type: 'button', onclick: () => { monto.value = num(v.proxima_cuota_monto); } }, `Cuota: ${gs(v.proxima_cuota_monto)}`) : null,
    v.atrasado > 0 && v.atrasado !== v.proxima_cuota_monto ? h('button', { class: 'btn btn-chico', type: 'button', onclick: () => { monto.value = num(v.atrasado); } }, `Lo atrasado: ${gs(v.atrasado)}`) : null,
    h('button', { class: 'btn btn-chico', type: 'button', onclick: () => { monto.value = num(v.debe); } }, `Todo: ${gs(v.debe)}`));
  return ventana({
    titulo: 'Registrar cobro', ancho: 600,
    cuerpo: [h('p', null, `${v.cliente || 'El cliente'} debe ${gs(v.debe)}.`), rapidos, campo('Monto que recibís', monto), campo('Medio de pago', medio), campo('Nota', nota)],
    acciones: [{ texto: 'Cancelar', valor: null }, {
      texto: 'Registrar cobro', clase: 'btn-primario',
      accion: async () => {
        const m = monto.valorGs();
        if (!m) { aviso('Poné el monto que recibís.', 'error'); monto.focus(); return false; }
        if (m > v.debe) { aviso(`Debe ${gs(v.debe)}: no se puede cobrar más que eso.`, 'error'); return false; }
        return db.rpc('registrar_pago', { id, venta_id: v.id, monto: m, medio: medio.valor(), nota: nota.value, local_id: local || v.local_id });
      },
    }],
  });
}

// Devolverle dinero al cliente (después de cancelar o de una devolución).
export async function dialogoReintegro(v, local) {
  const id = uuid();
  const monto = inputGs(v.a_reintegrar, { 'aria-label': 'Monto que se devuelve' });
  const medio = selectorMedio();
  const nota = h('input', { class: 'input', placeholder: 'Opcional', maxlength: 200 });
  return ventana({
    titulo: 'Devolver dinero', ancho: 600,
    cuerpo: [h('p', null, `Hay que devolverle ${gs(v.a_reintegrar)} a ${v.cliente || 'el cliente'}. Registralo cuando le entregues el dinero.`),
      campo('Monto que se devuelve', monto), campo('Cómo se devuelve', medio), campo('Nota', nota)],
    acciones: [{ texto: 'Cancelar', valor: null }, {
      texto: 'Registrar devolución', clase: 'btn-primario',
      accion: async () => {
        const m = monto.valorGs();
        if (!m) { aviso('Poné el monto que se devuelve.', 'error'); return false; }
        if (m > v.a_reintegrar) { aviso(`Hay que devolver ${gs(v.a_reintegrar)} como máximo.`, 'error'); return false; }
        return db.rpc('registrar_reintegro', { id, venta_id: v.id, monto: m, medio: medio.valor(), nota: nota.value, local_id: local || v.local_id });
      },
    }],
  });
}

// Pide un motivo y ejecuta la acción. Devuelve lo que devuelve la acción, o null si se cancela.
export function dialogoMotivo({ titulo, texto, boton, ejemplo, accion, clase = 'btn-peligro' }) {
  const motivo = h('textarea', { class: 'input', placeholder: ejemplo, maxlength: 300 });
  return ventana({
    titulo,
    cuerpo: [texto ? h('p', null, texto) : null, campo('Motivo', motivo)],
    acciones: [{ texto: 'Volver', valor: null }, {
      texto: boton, clase,
      accion: async () => {
        if (motivo.value.trim().length < 4) { aviso('Escribí el motivo.', 'error'); motivo.focus(); return false; }
        return accion(motivo.value.trim());
      },
    }],
  });
}

// Ventana para armar o cambiar el plan de pago de una venta.
export function dialogoPlan(v) {
  const editor = editorPlan(v.debe, v);
  return ventana({
    titulo: v.plan_frecuencia ? 'Cambiar plan de pago' : 'Armar plan de pago', ancho: 620,
    cuerpo: [h('p', null, `Saldo: ${gs(v.debe)}. Las cuotas se cuentan desde lo que ya pagó.`), editor],
    acciones: [{ texto: 'Cancelar', valor: null }, {
      texto: 'Guardar plan', clase: 'btn-primario',
      accion: async () => {
        const err = editor.error(); if (err) { aviso(err, 'error'); return false; }
        return db.rpc('guardar_plan', { venta_id: v.id, ...editor.valor() });
      },
    }],
  });
}
