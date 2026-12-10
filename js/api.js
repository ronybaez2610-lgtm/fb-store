// Cliente mínimo de Supabase (Auth + REST + Storage) sin dependencias externas.
import { SUPABASE_URL, SUPABASE_KEY, USER_DOMAIN } from './config.js';

const SESSION_KEY = 'fbstore.sesion';
let session = cargar();
let refreshing = null;
const oyentes = new Set();
let alFallar = null;    // registro de errores del servidor (lo conecta app.js)
export const alFallarServidor = fn => { alFallar = fn; };
let sinRed = null;      // copia de los datos y cola de lo cargado sin internet (sinred.js, lo conecta app.js)
export const usarSinRed = m => { sinRed = m; };

export class ApiError extends Error {
  constructor(message, status = 0, code = '') { super(message); this.status = status; this.code = code; }
}

function cargar() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY)) || null; } catch { return null; }
}
function guardar(s) {
  session = s;
  try { s ? localStorage.setItem(SESSION_KEY, JSON.stringify(s)) : localStorage.removeItem(SESSION_KEY); } catch { /* modo privado */ }
  oyentes.forEach(fn => fn(session));
}
export const sesion = () => session;
export const alCambiarSesion = fn => { oyentes.add(fn); return () => oyentes.delete(fn); };

function aSesion(d) {
  return {
    access_token: d.access_token, refresh_token: d.refresh_token,
    expires_at: d.expires_at || Math.floor(Date.now() / 1000) + (d.expires_in || 3600),
    user: { id: d.user?.id, email: d.user?.email },
  };
}

async function leerError(res) {
  let body = null;
  try { body = await res.json(); } catch { /* sin cuerpo */ }
  const msg = body?.message || body?.msg || body?.error_description || body?.error || `Error ${res.status}`;
  return new ApiError(traducir(msg, res.status), res.status, body?.code || body?.error_code || '');
}

function traducir(msg, status) {
  if (/JWT expired|invalid JWT|jwt/i.test(msg)) return 'Tu sesión venció. Volvé a ingresar.';
  if (/Invalid login credentials/i.test(msg)) return 'Usuario o contraseña incorrectos.';
  if (/Email not confirmed/i.test(msg)) return 'El usuario todavía no está confirmado en Supabase.';
  if (/Payload too large|maximum allowed size/i.test(msg)) return 'La foto es demasiado pesada.';
  if (/mime type/i.test(msg)) return 'Ese tipo de archivo no está permitido. Usá una foto JPG, PNG o WebP.';
  if (/row-level security|violates row-level/i.test(msg)) return 'Tu usuario no tiene permiso para esta acción.';
  if (/Could not find the function|Could not find the table|schema cache/i.test(msg))
    return 'Falta actualizar la base de datos: en Supabase ejecutá los scripts de la carpeta sql que todavía no corriste (ver README).';
  if (status >= 500 && !/[áéíóúñ]/i.test(msg)) return 'El servidor tuvo un problema. Intentá de nuevo en un momento.';
  return msg;
}

const SIN_CONEXION = 'Sin conexión. Revisá internet e intentá de nuevo.';
// espera: cuánto esperar la respuesta del servidor (con señal débil, fetch puede quedar colgado minutos)
async function pedir(url, opts, espera = 0) {
  const ctrl = espera ? new AbortController() : null;
  const reloj = ctrl ? setTimeout(() => ctrl.abort(), espera) : null;
  try { return await fetch(url, ctrl ? { ...opts, signal: ctrl.signal } : opts); }
  catch { throw new ApiError(ctrl?.signal.aborted ? 'La conexión está muy lenta: el servidor no respondió. Intentá de nuevo.' : SIN_CONEXION, 0, 'offline'); }
  finally { clearTimeout(reloj); }
}
// lee el cuerpo de la respuesta con un tope (si la señal se cae a mitad de camino)
async function texto(res, espera = 60000) {
  let reloj;
  try {
    return await Promise.race([res.text(), new Promise((_, mal) => { reloj = setTimeout(() => mal(new Error('lento')), espera); })]);
  } catch { throw new ApiError(SIN_CONEXION, 0, 'offline'); }
  finally { clearTimeout(reloj); }
}

// ---------------------------------------------------------------- Auth
export function emailDeUsuario(usuario) {
  const u = String(usuario || '').trim().toLowerCase();
  return u.includes('@') ? u : `${u}@${USER_DOMAIN}`;
}

export async function ingresar(usuario, password) {
  const res = await pedir(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: emailDeUsuario(usuario), password }),
  });
  if (!res.ok) {
    const e = await leerError(res);
    if (res.status === 400 || res.status === 401) e.message = 'Usuario o contraseña incorrectos.';
    throw e;
  }
  guardar(aSesion(await res.json()));
  return session;
}

export async function salir() {
  const s = session;
  guardar(null);
  if (s) {
    try {
      await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
        method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${s.access_token}` },
      });
    } catch { /* sin conexión: la sesión local ya se cerró */ }
  }
}

async function renovar() {
  if (!session?.refresh_token) throw new ApiError('Tu sesión venció. Volvé a ingresar.', 401, 'session');
  if (!refreshing) {
    refreshing = (async () => {
      const res = await pedir(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: session.refresh_token }),
      }, 15000);
      if (!res.ok) {
        if (res.status === 400 || res.status === 401) guardar(null);
        throw new ApiError('Tu sesión venció. Volvé a ingresar.', 401, 'session');
      }
      guardar(aSesion(await res.json()));
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

async function asegurarSesion() {
  if (session && session.expires_at - Date.now() / 1000 < 90) await renovar();
}

function cabeceras(extra = {}) {
  const h = { apikey: SUPABASE_KEY, ...extra };
  if (session) h.Authorization = `Bearer ${session.access_token}`;
  return h;
}

async function llamar(metodo, ruta, { body, headers = {}, crudo = false, espera = metodo === 'GET' ? 15000 : 45000 } = {}) {
  await asegurarSesion();
  const hacer = () => pedir(`${SUPABASE_URL}${ruta}`, {
    method: metodo,
    headers: cabeceras(body !== undefined && !(body instanceof Blob)
      ? { 'Content-Type': 'application/json', ...headers } : headers),
    body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
  }, body instanceof Blob ? 0 : espera);
  let res = await hacer();
  if (res.status === 401 && session) { await renovar(); res = await hacer(); }
  if (!res.ok) {
    const e = await leerError(res);
    if (res.status >= 500 && alFallar && !ruta.includes('registrar_error')) alFallar(e, `${metodo} ${ruta.split('?')[0]} → ${res.status}`);
    throw e;
  }
  if (crudo) return res;
  if (res.status === 204) return null;
  const txt = await texto(res);
  return txt ? JSON.parse(txt) : null;
}

// ---------------------------------------------------------------- Base de datos
function query(params = {}) {
  const q = new URLSearchParams({ select: '*' });
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) q.set(k, v);
  return q.toString();
}

// Consultas que solo leen: si no hay conexión, se responde con la copia guardada en el equipo.
const RPC_LECTURA = new Set(['detalle_modelo', 'detalle_venta', 'detalle_compra', 'detalle_envio', 'detalle_pedido',
  'resumen_inicio', 'resumen_ventas', 'caja_dia']);

// leer(): pide a la red. Con internet guarda lo que llega; sin internet (o si la red falla) usa la copia.
// Lo que espera en la cola del equipo se suma (stock, clientes nuevos). completa: la lista entera, sin filtros.
// soloRed: para la precarga (si falla, no se muestra la copia como si fuera la pantalla).
async function conCopia(clave, { vista, completa = false }, leer, { soloRed = false } = {}) {
  if (!sinRed) return leer();
  const deCopia = async error => {
    const c = soloRed ? undefined : await sinRed.leerCopia(clave);
    if (c === undefined) throw error || new ApiError(SIN_CONEXION, 0, 'offline');
    return sinRed.ajustar(vista, c.datos, { fecha: c.fecha, completa });
  };
  if (!navigator.onLine) { sinRed.marcarRed(false); return deCopia(); }
  try {
    const datos = await leer();
    sinRed.marcarRed(true);
    sinRed.guardarCopia(clave, datos);
    return sinRed.ajustar(vista, datos, { completa });
  } catch (e) {
    if (e.code !== 'offline') throw e;
    sinRed.marcarRed(false);
    return deCopia(e);
  }
}

// Guardar algo que también se puede hacer sin internet (ventas, clientes, entradas): si no hay conexión,
// queda en la cola del equipo y se sube solo después. opciones: { resumen, local_id, caja, total }
async function guardarOEncolar(fn, p, opciones) {
  if (!navigator.onLine) { sinRed.marcarRed(false); return sinRed.encolar(fn, p, opciones); }
  // lo que quedó esperando va antes (por ejemplo, el cliente nuevo de una venta)
  if (sinRed.estadoActual().pendientes) await sinRed.sincronizar().catch(() => {});
  try {
    const r = await llamar('POST', `/rest/v1/rpc/${fn}`, { body: { p }, espera: 25000 });
    sinRed.marcarRed(true);
    return r;
  } catch (e) {
    if (e.code !== 'offline') throw e;
    sinRed.marcarRed(false);
    return sinRed.encolar(fn, p, opciones);   // el mismo id: si igual había llegado, al subirse no se duplica
  }
}

export const db = {
  // GET /rest/v1/vista?select=*&order=...&col=eq.valor
  select: (vista, params = {}, opciones) => {
    const ruta = `/rest/v1/${vista}?${query(params)}`;
    const completa = Object.keys(params).every(k => k === 'order');
    return conCopia(sinRed?.claveCopia('GET', ruta), { vista, completa }, () => llamar('GET', ruta), opciones);
  },
  // Trae todas las filas en páginas de 1000 (el límite de Supabase por consulta)
  todos(vista, params = {}, opciones) {
    const ruta = `/rest/v1/${vista}?${query(params)}`;
    const completa = Object.keys(params).every(k => k === 'order');   // la lista entera (para armar fichas sin internet)
    return conCopia(sinRed?.claveCopia('GET', ruta, undefined, completa ? vista : null), { vista, completa }, async () => {
      const filas = [];
      for (let desde = 0; ; desde += 1000) {
        const pag = await llamar('GET', `/rest/v1/${vista}?${query({ ...params, limit: 1000, offset: desde })}`);
        filas.push(...pag);
        if (pag.length < 1000) return filas;
      }
    }, opciones);
  },
  // POST /rest/v1/rpc/funcion  { p: {...} }
  // opciones.sinRed: { resumen, local_id, caja } → si no hay conexión queda en la cola del equipo
  // opciones.directo: sin copia ni cola
  rpc: (fn, p = {}, opciones = {}) => {
    const ruta = `/rest/v1/rpc/${fn}`;
    if (sinRed && !opciones.directo && RPC_LECTURA.has(fn))
      return conCopia(sinRed.claveCopia('POST', ruta, p), { vista: fn }, () => llamar('POST', ruta, { body: { p }, espera: 15000 }), opciones);
    if (sinRed && opciones.sinRed) return guardarOEncolar(fn, p, opciones.sinRed);
    return llamar('POST', ruta, { body: { p } });
  },
};

// ---------------------------------------------------------------- Fotos
export const fotos = {
  url(ruta, miniatura = false) {
    if (!ruta) return '';
    const r = miniatura ? ruta.replace(/\.(\w+)$/, '_t.$1') : ruta;
    return `${SUPABASE_URL}/storage/v1/object/public/productos/${r.split('/').map(encodeURIComponent).join('/')}`;
  },
  async subir(ruta, blob) {
    await llamar('POST', `/storage/v1/object/productos/${ruta.split('/').map(encodeURIComponent).join('/')}`, {
      body: blob, headers: { 'Content-Type': blob.type, 'x-upsert': 'false', 'cache-control': 'max-age=31536000' },
    });
    return ruta;
  },
};
