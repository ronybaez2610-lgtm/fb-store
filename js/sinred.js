// Trabajo sin internet.
// · Copia: cada consulta que sale bien queda guardada en el equipo. Sin conexión, la app muestra esa copia.
// · Cola: ventas, reservas, ventas a crédito, clientes nuevos y entradas cargadas sin conexión quedan en el
//   equipo y se suben solas al volver, en el mismo orden, con la hora en que se hicieron y sin duplicarse
//   (script 006: sincronizar). Mientras esperan, el stock y los clientes de la copia ya las tienen en cuenta.
// · Sin conexión vende solo la caja de cada local (se elige con internet, en Más → Sin internet), para no
//   vender dos veces el mismo par desde dos celulares. Las entradas se pueden cargar desde cualquier equipo.
import { db, sesion, ApiError, fotos } from './api.js';
import { h, icono, uuid, gs, num, fechaHora } from './ui.js';

// ---------------------------------------------------------------- Base del equipo (IndexedDB)
const NOMBRE_BASE = 'fbstore', COPIAS = 'copias', COLA = 'cola';
let base = null;
const enMemoria = { [COPIAS]: new Map(), [COLA]: new Map() };   // si el navegador no deja usar IndexedDB

function abrir() {
  if (!base) base = new Promise(resolve => {
    try {
      const pedido = indexedDB.open(NOMBRE_BASE, 1);
      pedido.onupgradeneeded = () => {
        pedido.result.createObjectStore(COPIAS);
        pedido.result.createObjectStore(COLA, { keyPath: 'id' });
      };
      pedido.onsuccess = () => resolve(pedido.result);
      pedido.onerror = pedido.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return base;
}
async function hacer(almacen, modo, fn) {
  const b = await abrir();
  if (!b) return fn(null)?.result;
  return new Promise((resolve, reject) => {
    const t = b.transaction(almacen, modo);
    const r = fn(t.objectStore(almacen));
    t.oncomplete = () => resolve(r?.result);
    t.onerror = t.onabort = () => reject(t.error);
  });
}
const copiaDeMemoria = x => x === undefined ? undefined : structuredClone(x);
const leer = (almacen, clave) => hacer(almacen, 'readonly', s => s ? s.get(clave) : { result: copiaDeMemoria(enMemoria[almacen].get(clave)) });
const todos = almacen => hacer(almacen, 'readonly', s => s ? s.getAll() : { result: [...enMemoria[almacen].values()].map(copiaDeMemoria) });
const poner = (almacen, valor, clave) => hacer(almacen, 'readwrite', s => s
  ? (clave === undefined ? s.put(valor) : s.put(valor, clave))
  : enMemoria[almacen].set(clave ?? valor.id, structuredClone(valor)));
const borrar = (almacen, clave) => hacer(almacen, 'readwrite', s => s ? s.delete(clave) : enMemoria[almacen].delete(clave));

// ---------------------------------------------------------------- Estado (para la banda de arriba)
// enLinea: si la última consulta llegó al servidor. copiaDe: la pantalla muestra datos guardados de esa hora.
const estado = { enLinea: navigator.onLine, copiaDe: null, pendientes: 0, errores: 0, otros: 0, subiendo: false, falta006: false };
const oyentes = new Set();
export const estadoActual = () => ({ ...estado });
export function alCambiar(fn) { oyentes.add(fn); fn(estadoActual()); return () => oyentes.delete(fn); }
const avisar = () => { const e = estadoActual(); oyentes.forEach(fn => fn(e)); };

export function marcarRed(enLinea) {
  if (estado.enLinea === enLinea) return;
  estado.enLinea = enLinea;
  avisar();
  if (enLinea) {
    window.dispatchEvent(new CustomEvent('fb:conexion'));
    sincronizar();
  }
}
// cada pantalla nueva arranca sin copia; si usa alguna, la banda dice de cuándo es
export function nuevaPantalla() { if (estado.copiaDe !== null) { estado.copiaDe = null; avisar(); } }
function usoCopia(fecha) {
  if (estado.copiaDe === null || fecha < estado.copiaDe) { estado.copiaDe = fecha; avisar(); }
}

// Sin internet el navegador avisa enseguida; con señal débil, el aviso llega cuando una consulta falla.
// Mientras tanto, cada 20 segundos se prueba si el servidor ya responde.
let sondeo = null;
async function sondear() {
  if (!navigator.onLine || !yo()) return;
  try { await db.select('locales', { limit: 1 }, { soloRed: true }); marcarRed(true); }
  catch (e) { if (e.code === 'offline') marcarRed(false); }
}
function vigilar() {
  addEventListener('offline', () => marcarRed(false));
  addEventListener('online', sondear);
  sondeo = setInterval(() => {
    if (!estado.enLinea) sondear();
    else if (estado.pendientes && !estado.subiendo) sincronizar();
  }, 20000);
}

// ---------------------------------------------------------------- Este equipo
export function equipo() {
  let id = null;
  try { id = localStorage.getItem('fbstore.equipo'); } catch { /* nada */ }
  if (!id) { id = uuid(); try { localStorage.setItem('fbstore.equipo', id); } catch { /* nada */ } }
  return id;
}
export function nombreEquipo() {
  try { const n = localStorage.getItem('fbstore.equipo.nombre'); if (n) return n; } catch { /* nada */ }
  const ua = navigator.userAgent;
  return /Android/i.test(ua) ? 'Celular Android' : /iPhone|iPad/i.test(ua) ? 'iPhone' : /Windows/i.test(ua) ? 'Computadora Windows' : 'Este equipo';
}
export function ponerNombreEquipo(n) { try { localStorage.setItem('fbstore.equipo.nombre', String(n).trim().slice(0, 60)); } catch { /* nada */ } }

// Lo que la app sabe de la sesión (lo conecta app.js)
let ctx = { locales: () => [], perfil: () => null, alCambiarLocal: () => {} };
let configurado = false;
export function configurar(c) {
  ctx = { ...ctx, ...c };
  if (!configurado) { configurado = true; vigilar(); }
  recontar();
  limpiarCopias();
}
export const hay006 = () => { const ls = ctx.locales(); return ls.length > 0 && 'caja_equipo' in ls[0]; };
export const cajaDe = localId => ctx.locales().find(l => l.id === localId) || null;
export const soyCaja = localId => !!cajaDe(localId)?.caja_equipo && cajaDe(localId).caja_equipo === equipo();

// Elegir este equipo como la caja del local (o dejar de serlo). Necesita internet.
export async function cambiarCaja(localId, quitar = false) {
  const l = await db.rpc('designar_caja', quitar ? { local_id: localId, quitar: true }
    : { local_id: localId, equipo: equipo(), nombre: nombreEquipo() }, { directo: true });
  ctx.alCambiarLocal(l);
  // la copia de los locales también: si la app se vuelve a abrir sin internet, tiene que seguir sabiendo cuál es la caja
  try { await db.select('locales', { order: 'orden.asc' }, { soloRed: true }); } catch { /* queda lo de arriba */ }
  avisar();
  return l;
}

// ---------------------------------------------------------------- Copia de los datos
const yo = () => sesion()?.user?.id || '';
// lista: las listas enteras de productos y stock van siempre a la misma clave (con ellas se arman fichas sin internet)
export const claveCopia = (metodo, ruta, cuerpo, lista = null) =>
  lista ? `${yo()}|lista|${lista}` : `${yo()}|${metodo}|${ruta}|${cuerpo === undefined ? '' : JSON.stringify(cuerpo)}`;
const CLAVE_INVENTARIO = () => claveCopia(null, null, null, 'v_inventario');
const CLAVE_CATALOGO = () => claveCopia(null, null, null, 'v_catalogo');

export async function guardarCopia(clave, datos) {
  const fecha = Date.now();
  try { await poner(COPIAS, { datos, fecha }, clave); }
  catch { return; }   // sin espacio: se sigue sin copia
  if (clave === CLAVE_INVENTARIO()) { try { localStorage.setItem(`fbstore.copia.${yo()}`, String(fecha)); } catch { /* nada */ } }
}
// { datos, fecha } o undefined
export async function leerCopia(clave) {
  let c;
  try { c = await leer(COPIAS, clave); } catch { return undefined; }
  if (!c) return undefined;
  usoCopia(c.fecha);
  return c;
}
// Hora de la copia del stock (la que sirve para vender sin internet)
export function ultimaCopia() { try { return Number(localStorage.getItem(`fbstore.copia.${yo()}`)) || null; } catch { return null; } }

// Las copias de más de 30 días se borran (consultas que no se repiten, como una venta vieja).
async function limpiarCopias() {
  const b = await abrir();
  if (!b) return;
  const limite = Date.now() - 30 * 864e5;
  await hacer(COPIAS, 'readwrite', s => {
    const c = s.openCursor();
    c.onsuccess = () => { const x = c.result; if (!x) return; if (x.value?.fecha < limite) x.delete(); x.continue(); };
    return c;
  }).catch(() => {});
}

// ---------------------------------------------------------------- Cola de lo cargado sin internet
export async function cola() {
  try { return (await todos(COLA)).sort((a, b) => a.creado - b.creado); } catch { return []; }
}
export async function recontar() {
  const ops = await cola(), mio = yo();
  estado.pendientes = ops.filter(o => o.usuario === mio && o.estado !== 'error').length;
  estado.errores = ops.filter(o => o.usuario === mio && o.estado === 'error').length;
  estado.otros = ops.filter(o => o.usuario !== mio).length;
  avisar();
}

// Guarda en la cola lo que no se pudo mandar por falta de conexión.
// opciones: { resumen, local_id, caja, total } — caja: sin internet lo hace solo la caja del local.
export async function encolar(tipo, datos, { resumen = '', local_id = null, caja = false, total = null } = {}) {
  if (!hay006()) {
    throw new ApiError('Sin internet todavía no se puede guardar: falta correr el script 006 en Supabase. Intentá de nuevo cuando vuelva la conexión.', 0, 'sin-006');
  }
  if (caja && !soyCaja(local_id)) {
    const c = cajaDe(local_id);
    throw new ApiError(c?.caja_equipo
      ? `Sin internet, en ${c.nombre} vende solo la caja (${c.caja_nombre || 'otro equipo'}), para no vender dos veces lo mismo. Vendé desde ese equipo o esperá a que vuelva la conexión.`
      : `Sin internet no se puede vender en ${c?.nombre || 'este local'}: todavía no se eligió su caja. Con internet, entrá a Más → Sin internet y tocá "Usar este equipo".`,
    0, 'no-caja');
  }
  const p = ctx.perfil();
  const op = {
    id: uuid(), tipo, datos, hecha_en: new Date().toISOString(), creado: Date.now(),
    usuario: yo(), usuario_nombre: p?.nombre || '', local_id, resumen, total, estado: 'pendiente', error: null, intentos: 0,
  };
  await poner(COLA, op);
  await recontar();
  setTimeout(sincronizar, 1500);   // por si fue un corte de un momento
  if (tipo === 'guardar_cliente') return { ...clienteDe(datos), pendiente: true };
  return { id: datos.id, pendiente: true, op: op.id };
}
export const operacion = id => leer(COLA, id);

export async function descartar(id) { await borrar(COLA, id); await recontar(); }
export async function reintentar(id) {
  const op = await leer(COLA, id);
  if (op) await poner(COLA, { ...op, estado: 'pendiente', error: null });
  await recontar();
  return sincronizar();
}

// ---------------------------------------------------------------- Subir
let subiendo = null;
export function sincronizar() {
  if (!subiendo) subiendo = subir().finally(() => { subiendo = null; });
  return subiendo;
}
async function subir() {
  const mio = yo();
  if (!mio || !navigator.onLine) return 0;
  const ops = (await cola()).filter(o => o.usuario === mio && o.estado !== 'error');
  if (!ops.length) { await recontar(); return 0; }
  estado.subiendo = true; avisar();
  const subidas = [];
  try {
    for (const op of ops) {
      try {
        const r = await db.rpc('sincronizar', { op: op.id, tipo: op.tipo, datos: op.datos, hecha_en: op.hecha_en, equipo: equipo() }, { directo: true });
        await borrar(COLA, op.id);
        subidas.push({ tipo: op.tipo, numero: r?.numero ?? null, id: r?.id ?? op.datos?.id, resumen: op.resumen });
        estado.falta006 = false;
        if (!estado.enLinea) { estado.enLinea = true; window.dispatchEvent(new CustomEvent('fb:conexion')); }
      } catch (e) {
        if (e.code === 'offline') { estado.enLinea = false; break; }
        if (e.status === 401 || e.code === 'session') break;                                     // hay que volver a ingresar
        if (/Falta actualizar la base de datos/.test(e.message)) { estado.falta006 = true; break; } // falta el script 006
        const intentos = (op.intentos || 0) + 1;
        if (e.status >= 500 && intentos < 3) { await poner(COLA, { ...op, intentos }); break; }  // el servidor falló: se reintenta después
        await poner(COLA, { ...op, estado: 'error', error: e.message, intentos });
      }
    }
  } finally {
    estado.subiendo = false;
    await recontar();
  }
  if (subidas.length) window.dispatchEvent(new CustomEvent('fb:subido', { detail: subidas }));
  return subidas.length;
}

// ---------------------------------------------------------------- La copia, con lo que espera en la cola
// Cuánto cambia el stock de cada talle en cada local por lo que todavía no se subió.
async function cambiosDeStock(ops) {
  const d = new Map();   // variante → Map(local → { fisico, reservado })
  const sumar = (v, l, f, r) => {
    if (!d.has(v)) d.set(v, new Map());
    const m = d.get(v), x = m.get(l) || { fisico: 0, reservado: 0 };
    m.set(l, { fisico: x.fisico + f, reservado: x.reservado + r });
  };
  for (const op of ops) {
    const l = Number(op.local_id ?? op.datos?.local_id);
    for (const it of op.datos?.items || []) {
      const q = Number(it.cantidad) || 0;
      if (!q) continue;
      if (op.tipo === 'crear_venta') op.datos.entregar ? sumar(it.variante_id, l, -q, 0) : sumar(it.variante_id, l, 0, q);
      if (op.tipo === 'registrar_compra') sumar(it.variante_id, l, q, 0);
    }
  }
  return d;
}
function ajustarTalle(v, cambios) {
  if (!cambios) return v;
  let df = 0, dr = 0;
  const lista = [...(v.por_local || [])];
  for (const [l, c] of cambios) {
    df += c.fisico; dr += c.reservado;
    const i = lista.findIndex(x => x.local_id === l);
    const x = i >= 0 ? lista[i] : { local_id: l, fisico: 0, reservado: 0, disponible: 0 };
    const nuevo = { ...x, fisico: x.fisico + c.fisico, reservado: x.reservado + c.reservado };
    nuevo.disponible = nuevo.fisico - nuevo.reservado;
    if (i >= 0) lista[i] = nuevo; else lista.push(nuevo);
  }
  const fisico = (v.fisico || 0) + df, reservado = (v.reservado || 0) + dr, disponible = fisico - reservado;
  return { ...v, por_local: lista, fisico, reservado, disponible,
    estado: disponible <= 0 ? 'sin_stock' : disponible < (v.stock_minimo || 0) ? 'bajo' : 'ok' };
}
const clienteDe = d => ({ id: d.id, nombre: String(d.nombre || '').trim(), telefono: d.telefono || null, direccion: d.direccion || null,
  nota: d.nota || null, activo: true, ventas: 0, reservas: 0, comprado: 0, pagado: 0, debe: 0, a_reintegrar: 0, atrasado: 0, pendiente: true });
const cobradoDe = op => (op.datos?.pagos || []).reduce((a, p) => a + (Number(p.monto) || 0), 0);

// vista: la tabla, vista o función consultada. fecha: si los datos son de la copia, de cuándo son.
// completa: es la lista entera (los clientes nuevos se agregan solo ahí, no en una búsqueda por id).
export async function ajustar(vista, datos, { fecha = null, completa = false } = {}) {
  if (!datos) return datos;
  const ops = await cola();
  if (vista === 'detalle_modelo' && fecha) datos = await conStockNuevo(datos, fecha);
  if (!ops.length) return datos;
  if (vista === 'v_inventario') {
    const d = await cambiosDeStock(ops);
    return datos.map(v => ajustarTalle(v, d.get(v.id)));
  }
  if (vista === 'detalle_modelo') {
    const d = await cambiosDeStock(ops);
    return { ...datos, colores: datos.colores.map(c => ({ ...c, variantes: c.variantes.map(v => ajustarTalle(v, d.get(v.id))) })) };
  }
  if (vista === 'v_catalogo') return ajustarCatalogo(datos, await cambiosDeStock(ops));
  if (vista === 'v_clientes') return ajustarClientes(datos, ops, completa);
  return datos;
}

// La ficha de un producto guardada hace días: el stock se toma de la copia de stock, si es más nueva.
async function conStockNuevo(m, fecha) {
  const c = await leer(COPIAS, CLAVE_INVENTARIO()).catch(() => null);
  if (!c || c.fecha <= fecha) return m;
  const porId = new Map(c.datos.filter(v => v.modelo_id === m.id).map(v => [v.id, v]));
  const k = ['fisico', 'reservado', 'disponible', 'estado', 'por_local', 'en_camino'];
  return { ...m, colores: m.colores.map(col => ({ ...col, variantes: col.variantes.map(v => {
    const n = porId.get(v.id);
    return n ? { ...v, ...Object.fromEntries(k.map(x => [x, n[x]])) } : v;
  }) })) };
}

async function ajustarCatalogo(filas, d) {
  if (!d.size) return filas;
  const inv = (await leer(COPIAS, CLAVE_INVENTARIO()).catch(() => null))?.datos || [];
  const porColor = new Map();
  for (const v of inv) {
    if (!v.activo) continue;
    if (!porColor.has(v.color_id)) porColor.set(v.color_id, []);
    porColor.get(v.color_id).push(v);
  }
  const suma = (lista, k) => lista.reduce((a, v) => a + (v[k] || 0), 0);
  const talles = lista => lista.filter(v => v.disponible > 0).sort((a, b) => a.orden - b.orden).map(v => v.talle);
  return filas.map(f => {
    const antes = porColor.get(f.color_id);
    if (!antes || !antes.some(v => d.has(v.id))) return f;
    const despues = antes.map(v => ajustarTalle(v, d.get(v.id)));
    const porLocal = { ...(f.por_local || {}) };
    const locs = new Set(Object.keys(porLocal).map(Number));
    despues.forEach(v => v.por_local?.forEach(p => locs.add(p.local_id)));
    for (const l of locs) {
      const enL = lista => lista.map(v => ({ ...v, disponible: v.por_local?.find(p => p.local_id === l)?.disponible ?? 0 }));
      const actual = porLocal[String(l)] || { disponible: 0, talles: [] };
      porLocal[String(l)] = { ...actual, disponible: actual.disponible + suma(enL(despues), 'disponible') - suma(enL(antes), 'disponible'),
        talles: talles(enL(despues)) };
    }
    return { ...f, fisico: f.fisico + suma(despues, 'fisico') - suma(antes, 'fisico'),
      disponible: f.disponible + suma(despues, 'disponible') - suma(antes, 'disponible'),
      talles_disponibles: talles(despues), por_local: porLocal };
  });
}

// Clientes nuevos o editados sin internet, y lo que deben por las ventas que esperan.
function ajustarClientes(filas, ops, completa) {
  const lista = filas.map(c => ({ ...c }));
  const porId = new Map(lista.map(c => [c.id, c]));
  for (const op of ops) {
    if (op.tipo === 'guardar_cliente') {
      const d = op.datos, c = porId.get(d.id);
      if (c) Object.assign(c, { nombre: String(d.nombre || c.nombre).trim(), telefono: d.telefono || null, direccion: d.direccion || null, nota: d.nota || null });
      else if (completa) { const n = clienteDe(d); lista.push(n); porId.set(n.id, n); }
    }
    if (op.tipo === 'crear_venta' && op.datos?.cliente_id && porId.has(op.datos.cliente_id) && op.total != null) {
      const c = porId.get(op.datos.cliente_id), cobrado = cobradoDe(op);
      c.ventas += 1; if (!op.datos.entregar) c.reservas += 1;
      c.comprado += op.total; c.pagado += cobrado; c.debe += Math.max(0, op.total - cobrado);
    }
  }
  return completa ? lista.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')) : lista;
}

// La ficha de un producto sin internet, armada con la copia del stock y del catálogo.
export async function fichaDesdeCopia(modeloId) {
  const inv = await leerCopia(CLAVE_INVENTARIO()), cat = await leerCopia(CLAVE_CATALOGO());
  const vs = (inv?.datos || []).filter(v => v.modelo_id === modeloId);
  if (!vs.length) return null;
  const d = await cambiosDeStock(await cola());
  const filas = (cat?.datos || []).filter(x => x.modelo_id === modeloId);
  const colores = [];
  for (const v of vs) {
    let c = colores.find(x => x.id === v.color_id);
    if (!c) {
      const f = filas.find(x => x.color_id === v.color_id);
      c = { id: v.color_id, nombre: v.color, activo: f ? f.activo !== false : v.activo, fotos: f?.fotos?.length ? f.fotos : (v.foto ? [v.foto] : []), variantes: [] };
      colores.push(c);
    }
    c.variantes.push(ajustarTalle(v, d.get(v.id)));
  }
  const v0 = vs[0];
  return {
    id: modeloId, nombre: v0.modelo, marca: v0.marca, categoria: v0.categoria, categoria_id: v0.categoria_id, numero: v0.modelo_numero,
    precio: filas[0]?.precio ?? v0.precio, unidad: v0.unidad, activo: filas.length ? filas.some(f => f.activo) : vs.some(v => v.activo),
    creado_por: '—', usa_escalas: vs.some(v => v.talle_eur || v.talle_br || v.talle_uk || v.talle_us), colores, desdeCopia: true,
  };
}
// Todo el stock guardado (para el lector de códigos sin internet)
export async function inventarioDeCopia() {
  const c = await leerCopia(CLAVE_INVENTARIO());
  return c ? ajustar('v_inventario', c.datos, { completa: true }) : null;
}

// ---------------------------------------------------------------- Mantener la copia al día
// Con internet, al abrir la app (y al volver a ella) se baja lo necesario para trabajar sin conexión,
// si la copia tiene más de 15 minutos. Las pantallas de productos, stock y ventas también la renuevan.
let refrescando = null;
export function refrescarCopia({ ventas = false, forzar = false } = {}) {
  if (refrescando || !navigator.onLine || !yo()) return refrescando;
  if (!forzar && Date.now() - (ultimaCopia() || 0) < 15 * 60000) return null;
  const solo = { soloRed: true };
  refrescando = (async () => {
    const pasos = [
      () => db.todos('v_inventario', { order: 'categoria_id.asc,modelo.asc,color.asc,orden.asc' }, solo),
      () => db.todos('v_catalogo', { order: 'categoria_id.asc,nombre.asc,color.asc' }, solo).then(guardarMiniaturas),
      () => db.select('categorias', { order: 'orden.asc' }, solo),
      () => db.select('v_proveedores', { order: 'nombre.asc' }, solo),
      ventas ? () => db.todos('v_clientes', { order: 'nombre.asc' }, solo) : null,
    ].filter(Boolean);
    for (const paso of pasos) {
      try { await paso(); } catch (e) { if (e.code === 'offline') return false; }
    }
    return true;
  })().finally(() => { refrescando = null; });
  return refrescando;
}

// Las miniaturas de todo el catálogo quedan en el equipo (las baja el service worker, sw.js): así los
// productos se reconocen sin internet aunque no se hayan visto antes. Solo se bajan las que faltan.
function guardarMiniaturas(filas) {
  try {
    const sw = navigator.serviceWorker?.controller;
    if (!sw || !Array.isArray(filas)) return;
    const rutas = new Set();
    for (const f of filas) for (const r of [f.foto, ...(f.fotos || []).slice(0, 1)]) if (r) rutas.add(r);
    sw.postMessage({ tipo: 'fotos', urls: [...rutas].map(r => fotos.url(r, true)) });
  } catch { /* sin service worker: las fotos se ven solo las ya vistas */ }
}

// ---------------------------------------------------------------- Para mostrar
export const NOMBRES = { crear_venta: 'Venta', guardar_cliente: 'Cliente', registrar_compra: 'Entrada de mercadería' };
export function resumenVenta(items, total, cliente, entregar) {
  const n = items.reduce((a, i) => a + i.cantidad, 0);
  const que = items.length === 1 ? `${items[0].v.modelo} talle ${items[0].v.talle}${n > 1 ? ` × ${num(n)}` : ''}` : `${num(n)} artículos`;
  return [entregar ? null : 'Reserva', que, gs(total), cliente?.nombre].filter(Boolean).join(' · ');
}
export function resumenEntrada(items, proveedor) {
  const n = items.reduce((a, i) => a + i.cantidad, 0);
  const que = items.length === 1 ? `${items[0].v.modelo} talle ${items[0].v.talle}` : `${num(items.length)} artículos`;
  return [que, `${num(n)} ${n === 1 ? 'unidad' : 'unidades'}`, proveedor].filter(Boolean).join(' · ');
}

// Tarjeta con lo que espera conexión (en Ventas, Compras y la caja).
export async function bloquePendientes(tipos, { local = null, titulo = 'Esperando conexión', accion = null } = {}) {
  const ops = (await cola()).filter(o => tipos.includes(o.tipo) && (!local || !o.local_id || o.local_id === local));
  if (!ops.length) return null;
  const mal = ops.filter(o => o.estado === 'error').length;
  return h('div', { class: `tarjeta pendientes${mal ? ' con-error' : ''}` },
    h('div', { class: 'tarjeta-cab' }, h('h2', null, titulo), h('span', { class: `chip ${mal ? 'chip-peligro' : 'chip-alerta'}` }, num(ops.length)),
      h('div', { class: 'acciones' }, h('a', { class: 'btn btn-chico', href: '#/sin-internet' }, 'Ver detalle'))),
    h('div', { class: 'lista-alertas' }, ops.map(o => h('div', { class: 'alerta-fila fila-pendiente' },
      h('div', { class: `pendiente-ico${o.estado === 'error' ? ' mal' : ''}` }, icono(o.estado === 'error' ? 'alerta' : 'reloj')),
      h('div', { style: { flex: 1, minWidth: 0 } },
        h('strong', null, o.resumen || NOMBRES[o.tipo] || o.tipo),
        h('div', { class: 'tenue' }, `${NOMBRES[o.tipo] || o.tipo} sin número todavía · ${fechaHora(o.hecha_en)}${o.usuario_nombre ? ` · ${o.usuario_nombre}` : ''}`),
        o.estado === 'error' ? h('div', { class: 'texto-peligro' }, `No se pudo subir: ${o.error}`) : null),
      accion ? h('div', { class: 'acciones-pendiente' }, accion(o)) : null))));
}
