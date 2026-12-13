// Utilidades de interfaz: creación de elementos, formatos, íconos, avisos y ventanas.
import { TIENDA } from './config.js';

// h('div', {class: 'x', onclick: fn}, hijos...)
export function h(tag, attrs, ...hijos) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'html') el.innerHTML = v;
      else if (k in el && typeof v !== 'string' && k !== 'list') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  agregar(el, hijos);
  return el;
}
function agregar(el, hijos) {
  for (const c of hijos) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) agregar(el, c);
    else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
export const vaciar = el => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

// ---------------------------------------------------------------- Formatos
const nf = new Intl.NumberFormat('es-PY');
export const num = n => nf.format(Number(n) || 0);
export const gs = n => (n === null || n === undefined || n === '') ? '—' : `Gs. ${nf.format(Number(n))}`;
export const unidades = (n, unidad) => `${num(n)} ${unidad === 'par' ? (Number(n) === 1 ? 'par' : 'pares') : (Number(n) === 1 ? 'unidad' : 'unidades')}`;
const df = new Intl.DateTimeFormat('es-PY', { timeZone: TIENDA.zona, day: '2-digit', month: '2-digit', year: 'numeric' });
const dtf = new Intl.DateTimeFormat('es-PY', { timeZone: TIENDA.zona, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const fecha = d => d ? df.format(typeof d === 'string' && d.length === 10 ? new Date(d + 'T12:00:00') : new Date(d)) : '—';
export const fechaHora = d => d ? dtf.format(new Date(d)) : '—';
// El día (AAAA-MM-DD) en la hora de la tienda
export function diaISO(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TIENDA.zona, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(d)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export const hoyISO = () => diaISO();
const hm = new Intl.DateTimeFormat('es-PY', { timeZone: TIENDA.zona, hour: '2-digit', minute: '2-digit' });
// Termina la frase con punto, salvo que ya lo tenga (la hora puede terminar en "p. m.")
export const conPunto = t => /[.!?]$/.test(t) ? t : `${t}.`;
// "hoy a las 14:32", "ayer a las 9:05" o "el 06/12/2026 a las 18:40"
export function cuando(d) {
  const dia = diaISO(d), hoy = hoyISO(), ayer = diaISO(Date.now() - 864e5);
  return `${dia === hoy ? 'hoy' : dia === ayer ? 'ayer' : `el ${fecha(dia)}`} a las ${hm.format(new Date(d))}`;
}
export const nEnvio = n => `ENV-${String(n).padStart(4, '0')}`;
export const nPedido = n => `PED-${String(n).padStart(4, '0')}`;
export const nVenta = n => `V-${String(n).padStart(4, '0')}`;
export const MEDIOS = { efectivo: 'Efectivo', transferencia: 'Transferencia', qr: 'QR', tarjeta_debito: 'Tarjeta de débito', tarjeta_credito: 'Tarjeta de crédito' };
export const FRECUENCIAS = { semanal: 'Semanal', quincenal: 'Quincenal', mensual: 'Mensual' };
// Enlace de WhatsApp para un número de Paraguay (0981 123 456 → 595981123456)
export function whatsapp(tel) {
  let d = String(tel ?? '').replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = '595' + d.slice(1);
  else if (!d.startsWith('595') && d.length === 9) d = '595' + d;
  return `https://wa.me/${d}`;
}
export const nEntrada = n => `E-${String(n).padStart(4, '0')}`;
export const soloDigitos = s => String(s ?? '').replace(/\D/g, '');
export const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)));
export const iniciales = nombre => String(nombre || '?').trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase();
export const normal = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// ---------------------------------------------------------------- Íconos (24×24, trazo)
const ICONOS = {
  inicio: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h5v-6h4v6h5V9.5"/>',
  productos: '<path d="M8 3 3 6l2 5 3-1v11h8V10l3 1 2-5-5-3c-1 2.2-7 2.2-8 0z"/>',
  inventario: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5"/><path d="M12 13v8"/>',
  ventas: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.6 12.2a2 2 0 0 0 2 1.6h8.2a2 2 0 0 0 1.9-1.5L22 8H6.2"/>',
  facturacion: '<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  compras: '<path d="M2 6h12v10H2z"/><path d="M14 9h4l4 4v3h-8"/><circle cx="6.5" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/>',
  usuarios: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-6 6.5-6s5.9 2.4 6.5 6"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.3c1.7.9 2.8 2.9 3 5.7"/>',
  buscar: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  mas: '<path d="M12 5v14M5 12h14"/>',
  editar: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  camara: '<path d="M4 7h3l2-3h6l2 3h3v13H4z"/><circle cx="12" cy="13" r="4"/>',
  cerrar: '<path d="M6 6l12 12M18 6 6 18"/>',
  abajo: '<path d="m6 9 6 6 6-6"/>', derecha: '<path d="m9 6 6 6-6 6"/>', izquierda: '<path d="m15 6-6 6 6 6"/>',
  salir: '<path d="M10 4H5v16h5"/><path d="m14 8 4 4-4 4M18 12H9"/>',
  alerta: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17v.01"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  ojo: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  ojoNo: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M3 3l18 18"/>',
  lugar: '<path d="M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  calendario: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  imagen: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  borrar: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  estrella: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  anular: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  escudo: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>',
  reloj: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  etiqueta: '<path d="M3 12V3h9l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/>',
  envio: '<path d="M3 8h14l-4-4M21 16H7l4 4"/>',
  dinero: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 12h.01M18 12h.01"/>',
  caja: '<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  telefono: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  cambio: '<path d="M4 9h13l-3.5-3.5M20 15H7l3.5 3.5"/>',
  cliente: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4 4-7 8-7s7.2 3 8 7"/>',
  imprimir: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
  barras: '<path d="M3 5v14M6.5 5v14M9 5v14M12.5 5v14M15 5v14M18 5v14M21 5v14"/>',
  nube: '<path d="M7 19a4.5 4.5 0 0 1-.7-8.95A6 6 0 0 1 17.9 9 4.5 4.5 0 0 1 17.5 19z"/>',
  sinRed: '<path d="M7 19a4.5 4.5 0 0 1-.7-8.95 6 6 0 0 1 1.2-2.6M10.5 5.3A6 6 0 0 1 17.9 9a4.5 4.5 0 0 1 2.4 7.6M17 19H7"/><path d="m3 3 18 18"/>',
  subir: '<path d="M7 19a4.5 4.5 0 0 1-.7-8.95A6 6 0 0 1 17.9 9 4.5 4.5 0 0 1 17.5 19"/><path d="M12 19v-7m-3 3 3-3 3 3"/>',
};
export function icono(nombre, clase = '') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', `ico ${clase}`.trim());
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONOS[nombre] || '';
  return s;
}

let logoSvg = '';
export async function cargarLogo() {
  if (!logoSvg) logoSvg = await (await fetch('assets/logo.svg')).text();
  return logoSvg;
}
export function logo(clase = '') {
  const d = h('div', { class: `logo ${clase}`.trim(), role: 'img', 'aria-label': 'FB STORE PY' });
  d.innerHTML = logoSvg;
  return d;
}

// ---------------------------------------------------------------- Avisos y ventanas
// Resalta un momento una fila recién agregada (por ejemplo, con el lector de códigos) y la deja a la vista.
export function destacar(el) {
  if (!el) return;
  el.classList.remove('destacado'); void el.offsetWidth; el.classList.add('destacado');
  el.scrollIntoView?.({ block: 'nearest' });
}

export function aviso(texto, tipo = 'ok') {
  let zona = document.getElementById('avisos');
  if (!zona) zona = document.body.appendChild(h('div', { id: 'avisos', 'aria-live': 'polite' }));
  const el = h('div', { class: `aviso aviso-${tipo}` }, icono(tipo === 'error' ? 'alerta' : 'check'), h('span', null, texto));
  zona.appendChild(el);
  setTimeout(() => { el.classList.add('saliendo'); setTimeout(() => el.remove(), 300); }, tipo === 'error' ? 6000 : 3200);
}

export function ventana({ titulo, cuerpo, acciones = [], ancho = 520 }) {
  return new Promise(resolve => {
    const cerrar = valor => { fondo.classList.add('saliendo'); setTimeout(() => fondo.remove(), 180); document.removeEventListener('keydown', tecla); resolve(valor); };
    const tecla = e => { if (e.key === 'Escape') cerrar(null); };
    const pie = h('div', { class: 'ventana-pie' }, acciones.map(a => h('button', {
      class: `btn ${a.clase || ''}`, type: 'button',
      onclick: async ev => {
        if (!a.accion) return cerrar(a.valor ?? null);
        const b = ev.currentTarget; b.disabled = true;
        try { const r = await a.accion(); if (r !== false) cerrar(r ?? a.valor ?? true); }
        catch (e) { aviso(e.message, 'error'); }
        finally { b.disabled = false; }
      },
    }, a.texto)));
    const caja = h('div', { class: 'ventana', role: 'dialog', 'aria-modal': 'true', style: { maxWidth: `${ancho}px` } },
      h('div', { class: 'ventana-cab' }, h('h2', null, titulo),
        h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Cerrar', onclick: () => cerrar(null) }, icono('cerrar'))),
      h('div', { class: 'ventana-cuerpo' }, cuerpo), pie);
    const fondo = h('div', { class: 'ventana-fondo', onclick: e => { if (e.target === fondo) cerrar(null); } }, caja);
    document.body.appendChild(fondo);
    document.addEventListener('keydown', tecla);
    // foco en el primer campo, salvo que la persona ya esté escribiendo en otro de la ventana
    setTimeout(() => { if (!caja.contains(document.activeElement)) (caja.querySelector('input,textarea,select') || caja.querySelector('button'))?.focus(); }, 30);
  });
}

export const confirmar = (titulo, texto, si = 'Confirmar', clase = 'btn-primario') =>
  ventana({ titulo, cuerpo: h('p', null, texto), acciones: [{ texto: 'Cancelar', valor: false }, { texto: si, clase, valor: true }] });

// ---------------------------------------------------------------- Formularios
export function campo(etiqueta, control, ayuda) {
  return h('label', { class: 'campo' }, h('span', { class: 'campo-etq' }, etiqueta), control, ayuda ? h('small', { class: 'campo-ayuda' }, ayuda) : null);
}
// Input de guaraníes que muestra puntos de miles mientras se escribe
export function inputGs(valor, attrs = {}) {
  const el = h('input', { class: 'input', inputmode: 'numeric', autocomplete: 'off', ...attrs });
  const pintar = v => { const d = soloDigitos(v); el.value = d ? num(d) : ''; };
  pintar(valor ?? '');
  el.addEventListener('input', () => {
    const pos = el.value.length - el.selectionStart;
    pintar(el.value);
    const np = Math.max(0, el.value.length - pos); el.setSelectionRange(np, np);
  });
  el.valorGs = () => (soloDigitos(el.value) === '' ? null : Number(soloDigitos(el.value)));
  return el;
}

// Botones para elegir una opción (como un interruptor de varias posiciones)
export function segmento(opciones, valor, alCambiar) {
  const el = h('div', { class: 'segmento', role: 'radiogroup' });
  let actual = valor;
  const pintar = () => el.querySelectorAll('button').forEach(b => {
    const on = b.dataset.valor === String(actual);
    b.classList.toggle('activo', on); b.setAttribute('aria-checked', on ? 'true' : 'false');
  });
  for (const [v, texto, ico] of opciones) {
    el.appendChild(h('button', { type: 'button', role: 'radio', 'data-valor': String(v),
      onclick: () => { if (actual === v) return; actual = v; pintar(); alCambiar?.(v); } }, ico ? icono(ico) : null, texto));
  }
  pintar();
  el.valor = () => actual;
  el.elegir = v => { actual = v; pintar(); };
  return el;
}

export function chipEstado(estado) {
  const m = { ok: ['Disponible', 'chip-ok'], bajo: ['Stock bajo', 'chip-alerta'], sin_stock: ['Sin stock', 'chip-peligro'] };
  const [t, c] = m[estado] || [estado, ''];
  return h('span', { class: `chip ${c}` }, t);
}

export function vacio(titulo, texto, accion) {
  return h('div', { class: 'vacio' }, h('div', { class: 'vacio-ico' }, icono('inventario')), h('h3', null, titulo), h('p', null, texto), accion || null);
}

export function cargando(texto = 'Cargando…') {
  return h('div', { class: 'cargando' }, h('span', { class: 'giro' }), texto);
}

export function errorVista(e, reintentar) {
  const sinRed = e.code === 'offline', sinPermiso = e.code === 'permiso' || e.code === '42501' || e.status === 403;
  return h('div', { class: 'vacio' }, h('div', { class: `vacio-ico ${sinRed ? 'alerta' : 'peligro'}` }, icono(sinPermiso ? 'escudo' : sinRed ? 'info' : 'alerta')),
    h('h3', null, sinRed ? 'Sin conexión' : sinPermiso ? 'Sin permiso' : 'No se pudo cargar'),
    h('p', null, sinRed ? 'No hay internet en este momento. Revisá la conexión y tocá Reintentar.' : e.message),
    reintentar && !sinPermiso ? h('button', { class: 'btn', onclick: reintentar }, 'Reintentar') : null);
}

// ---------------------------------------------------------------- Fotos: se achican en el equipo antes de subir
export async function prepararFoto(file, lado) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  const img = bmp || await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = URL.createObjectURL(file); });
  const w = img.width, hh = img.height, k = Math.min(1, lado / Math.max(w, hh));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(hh * k);
  const ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(img, 0, 0, c.width, c.height);
  let blob = await new Promise(ok => c.toBlob(ok, 'image/webp', 0.85));
  if (!blob || blob.type !== 'image/webp') blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.86));
  return blob;
}
