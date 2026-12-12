#!/usr/bin/env node
// Prueba del trabajo sin internet sin navegador: corre js/api.js y js/sinred.js de verdad (en Node 20+)
// contra el simulador de Supabase (mock_supabase.py) y una base PostgreSQL local con los scripts hasta el 006.
//
//   ./preparar_e2e.sh && MOCK_DB=fbe2e python3 mock_supabase.py &   (en otra terminal)
//   node sinred_node.mjs
//
// Cortar internet = fetch falla como en el navegador y navigator.onLine es false. Ninguna consulta puede salir
// a otro lado que no sea el simulador (127.0.0.1:8788): la dirección de Supabase de config.js se cambia por esa.
// Sin IndexedDB, sinred.js guarda la copia y la cola en memoria (es el mismo código de la cola).
import { execFileSync } from 'node:child_process';
import { randomUUID as uuid } from 'node:crypto';

const API = process.env.MOCK_API || 'http://127.0.0.1:8788';
const DB = process.env.MOCK_DB || 'fbe2e';
const KEY = 'sb_publishable_8aI_9v0R5qTu3qLPjpAVuQ_kop_UMHz';
const problemas = [];
const ok = (c, t) => { console.log(`${c ? '  ✔' : '  ✘'} ${t}`); if (!c) problemas.push(t); };
const psql = sql => execFileSync('psql', ['-h', process.env.PGHOST || '/tmp', '-p', process.env.PGPORT || '5544', '-U', 'postgres',
  '-d', DB, '-X', '-A', '-t', '-c', sql], { encoding: 'utf8' }).trim();
const stock = vid => psql(`select coalesce(fisico,0)||'/'||coalesce(reservado,0) from existencias where variante_id='${vid}' and local_id=1`) || '0/0';
const esperar = ms => new Promise(r => setTimeout(r, ms));

// ---------------------------------------------------------------- un "navegador" mínimo
const guardado = new Map();
globalThis.localStorage = { getItem: k => guardado.get(k) ?? null, setItem: (k, v) => guardado.set(k, String(v)), removeItem: k => guardado.delete(k) };
let enLinea = true;
Object.defineProperty(globalThis, 'navigator', { configurable: true,
  value: { get onLine() { return enLinea; }, userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile' } });
const eventos = new EventTarget();
globalThis.addEventListener = eventos.addEventListener.bind(eventos);
globalThis.removeEventListener = eventos.removeEventListener.bind(eventos);
globalThis.dispatchEvent = eventos.dispatchEvent.bind(eventos);
globalThis.window = globalThis;
const subidos = [];
addEventListener('fb:subido', e => subidos.push(...e.detail));

const { SUPABASE_URL } = await import('../js/config.js');
const fetchReal = globalThis.fetch;
globalThis.fetch = (url, opts) => {
  const u = String(url);
  if (!u.startsWith(SUPABASE_URL)) return Promise.reject(new Error(`Pedido fuera del simulador: ${u}`));
  if (!enLinea) return Promise.reject(new TypeError('Failed to fetch'));
  return fetchReal(API + u.slice(SUPABASE_URL.length), opts);
};
const cortar = () => { enLinea = false; globalThis.dispatchEvent(new Event('offline')); };
const volver = () => { enLinea = true; globalThis.dispatchEvent(new Event('online')); };

const api = await import('../js/api.js');
const sr = await import('../js/sinred.js');
const { db, usarSinRed, ingresar } = api;

// ---------------------------------------------------------------- datos de prueba (por la API, con internet)
async function llamar(ruta, cuerpo, token) {
  const r = await fetchReal(API + ruta, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(cuerpo) });
  const t = await r.text();
  if (!r.ok) throw new Error(`${ruta} → ${r.status} ${t}`);
  return t ? JSON.parse(t) : null;
}
const tokenDe = async (u, c) => (await llamar('/auth/v1/token?grant_type=password', { email: `${u}@fbstore.local`, password: c })).access_token;
const rpcComo = (tok, fn, p) => llamar(`/rest/v1/rpc/${fn}`, { p }, tok);

console.log('Datos de prueba');
const admin = await tokenDe('lolo', 'lolo123');
const V = {};
const modelo = async (cat, marca, nombre, precio, ts) => {
  const vs = ts.map(t => ({ id: uuid(), talle: t, stock_minimo: 1 }));
  vs.forEach(v => { V[`${nombre} ${v.talle}`] = v.id; });
  const id = uuid();
  await rpcComo(admin, 'guardar_modelo', { id, categoria_id: cat, marca, nombre, precio, colores: [{ id: uuid(), nombre: 'Negro', fotos: [], variantes: vs }] });
  return id;
};
const sufijo = Date.now().toString(36).slice(-4);
const m1 = await modelo(1, 'Nike', `Pegasus ${sufijo}`, 450000, ['40', '41', '42']);
const nP = `Pegasus ${sufijo}`;
await rpcComo(admin, 'registrar_compra', { id: uuid(), fecha: new Date().toISOString().slice(0, 10), local_id: 1,
  items: [[`${nP} 40`, 3], [`${nP} 41`, 2], [`${nP} 42`, 1]].map(([k, c]) => ({ variante_id: V[k], cantidad: c, costo_unitario: 250000 })) });
const clienteLista = uuid();
await rpcComo(admin, 'guardar_cliente', { id: clienteLista, nombre: `Marta ${sufijo}`, telefono: '0981 444 555' });
ok(stock(V[`${nP} 40`]) === '3/0', 'hay 3 del talle 40 en Carapeguá');
const subidasAntes = Number(psql('select count(*) from subidas_sin_internet'));

// ---------------------------------------------------------------- la app
let locales = [];
let perfil = null;
usarSinRed(sr);
sr.configurar({ locales: () => locales, perfil: () => perfil,
  alCambiarLocal: l => { const i = locales.findIndex(x => x.id === l.id); if (i >= 0) locales[i] = { ...locales[i], ...l }; } });

console.log('\n1. Con internet: ingresar, elegir la caja y bajar la copia');
await ingresar('lolo', 'lolo123');
perfil = { nombre: 'Lolo' };
locales = await db.select('locales', { order: 'id.asc' });
ok(sr.hay006(), 'la base tiene el script 006 (locales.caja_equipo)');
sr.ponerNombreEquipo('Caja de prueba');
await sr.cambiarCaja(1);
ok(sr.soyCaja(1), 'este equipo es la caja de Carapeguá');
ok(psql('select caja_nombre from locales where id = 1') === 'Caja de prueba', 'la base guarda el nombre de la caja');
ok(await sr.refrescarCopia({ ventas: true, forzar: true }) === true, 'se baja la copia de stock, catálogo, categorías, proveedores y clientes');
ok(!!sr.ultimaCopia(), 'queda anotado de cuándo es la copia');

console.log('\n2. Sin internet: se lee la copia');
cortar();
const inv = await db.todos('v_inventario', { order: 'categoria_id.asc,modelo.asc,color.asc,orden.asc' });
const t40 = () => inv.find(v => v.id === V[`${nP} 40`]);
ok(t40()?.disponible === 3, 'el stock se lee de la copia');
const ficha = await sr.fichaDesdeCopia(m1);
ok(ficha?.desdeCopia && ficha.nombre === nP && ficha.precio === 450000, 'la ficha del producto se arma con la copia (nombre y precio)');
ok(ficha?.colores?.[0]?.variantes?.length === 3, 'la ficha tiene los 3 talles');
let error = null;
try { await db.rpc('detalle_modelo', { id: m1 }); } catch (e) { error = e; }
ok(error?.code === 'offline', 'una ficha nunca abierta no está en la copia: avisa "sin conexión" (la pantalla usa fichaDesdeCopia)');

console.log('\n3. Sin internet: venta de mostrador, cliente nuevo con venta a crédito, reserva y entrada');
const hecha = Date.now();
const venta1 = uuid();
let r = await db.rpc('crear_venta', { id: venta1, local_id: 1, cliente_id: null, entregar: true, nota: '',
  items: [{ variante_id: V[`${nP} 40`], cantidad: 1 }], pagos: [{ monto: 450000, medio: 'efectivo' }], plan: null },
{ sinRed: { resumen: `${nP} talle 40 · Gs. 450.000`, local_id: 1, caja: true, total: 450000 } });
ok(r.pendiente && r.id === venta1, 'la venta queda guardada en el equipo');
const anaId = uuid();
r = await db.rpc('guardar_cliente', { id: anaId, nombre: `Ana ${sufijo}`, telefono: '0981 000 111' }, { sinRed: { resumen: `Cliente nuevo: Ana ${sufijo}` } });
ok(r.pendiente && r.id === anaId && r.nombre === `Ana ${sufijo}`, 'el cliente nuevo queda guardado y se puede elegir en la venta');
const inicio = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
const venta2 = uuid();
await db.rpc('crear_venta', { id: venta2, local_id: 1, cliente_id: anaId, entregar: true, nota: '',
  items: [{ variante_id: V[`${nP} 41`], cantidad: 1 }], pagos: [{ monto: 100000, medio: 'efectivo' }],
  plan: { frecuencia: 'semanal', cuota: 50000, inicio } },
{ sinRed: { resumen: 'crédito', local_id: 1, caja: true, total: 450000 } });
const venta3 = uuid();
await db.rpc('crear_venta', { id: venta3, local_id: 1, cliente_id: clienteLista, entregar: false, nota: 'retira el sábado',
  items: [{ variante_id: V[`${nP} 42`], cantidad: 1 }], pagos: [{ monto: 50000, medio: 'transferencia' }], plan: null },
{ sinRed: { resumen: 'Reserva', local_id: 1, caja: true, total: 450000 } });
const entrada = uuid();
r = await db.rpc('registrar_compra', { id: entrada, fecha: new Date().toISOString().slice(0, 10), nota: '', local_id: undefined, proveedor_id: null,
  proveedor_nuevo: null, items: [{ variante_id: V[`${nP} 40`], cantidad: 4, costo_unitario: 250000 }] },
{ sinRed: { resumen: 'entrada', local_id: 1 } });
ok(r.pendiente && (await sr.operacion(r.op))?.tipo === 'registrar_compra', 'la entrada queda guardada (y sus etiquetas la encuentran por su número de carga)');
ok(sr.estadoActual().pendientes === 5, '5 cargas esperan conexión');

console.log('\n4. Sin internet: la copia ya tiene en cuenta lo cargado');
const inv2 = await db.todos('v_inventario', { order: 'categoria_id.asc,modelo.asc,color.asc,orden.asc' });
const de = t => inv2.find(v => v.id === V[`${nP} ${t}`]);
ok(de('40')?.disponible === 6, 'talle 40: 3 − 1 vendido + 4 de la entrada = 6');
ok(de('41')?.disponible === 1, 'talle 41: 2 − 1 vendido a crédito = 1');
ok(de('42')?.reservado === 1 && de('42')?.disponible === 0, 'talle 42: queda reservado');
const fichaDespues = await sr.fichaDesdeCopia(m1);
ok(fichaDespues.colores[0].variantes.find(v => v.talle === '40')?.disponible === 6, 'la ficha desde la copia también lo descuenta');
const clientes = await db.todos('v_clientes', { order: 'nombre.asc' });
const ana = clientes.find(c => c.id === anaId), marta = clientes.find(c => c.id === clienteLista);
ok(ana?.pendiente && ana.debe === 350000, 'Ana aparece en clientes y debe 350.000');
ok(marta?.reservas === 1 && marta.debe === 400000, 'Marta tiene la reserva y debe 400.000');
const cobros = (await sr.cola()).filter(o => o.tipo === 'crear_venta').reduce((a, o) => a + sr.cobradoPendiente(o), 0);
ok(cobros === 600000, 'la caja suma 600.000 cobrados sin internet (450.000 + 100.000 + 50.000)');

console.log('\n5. Otro equipo, sin internet, no puede vender (no es la caja)');
const miEquipo = localStorage.getItem('fbstore.equipo');
localStorage.setItem('fbstore.equipo', uuid());
error = null;
try {
  await db.rpc('crear_venta', { id: uuid(), local_id: 1, entregar: true, items: [{ variante_id: V[`${nP} 40`], cantidad: 1 }], pagos: [] },
    { sinRed: { resumen: 'x', local_id: 1, caja: true, total: 450000 } });
} catch (e) { error = e; }
ok(error?.code === 'no-caja' && /vende solo la caja \(Caja de prueba\)/.test(error.message), 'avisa que sin internet vende solo la caja');
error = null;
try {
  await db.rpc('registrar_compra', { id: uuid(), fecha: new Date().toISOString().slice(0, 10), local_id: 1, items: [{ variante_id: V[`${nP} 41`], cantidad: 1, costo_unitario: 1 }] },
    { sinRed: { resumen: 'otra entrada', local_id: 1 } });
} catch (e) { error = e; }
ok(!error, 'las entradas sí se pueden cargar desde cualquier equipo');
const otra = (await sr.cola()).find(o => o.resumen === 'otra entrada');
await sr.descartar(otra.id);
ok(sr.estadoActual().pendientes === 5, 'descartar una carga la saca de la cola');
localStorage.setItem('fbstore.equipo', miEquipo);

console.log('\n6. Una venta que va a chocar: con internet, otro equipo vende el último 41');
const venta4 = uuid();
await db.rpc('crear_venta', { id: venta4, local_id: 1, entregar: true, items: [{ variante_id: V[`${nP} 41`], cantidad: 1 }], pagos: [{ monto: 450000, medio: 'efectivo' }] },
  { sinRed: { resumen: 'choca', local_id: 1, caja: true, total: 450000 } });
const vende = await tokenDe('vende', 'vende123');
await rpcComo(vende, 'crear_venta', { id: uuid(), local_id: 1, entregar: true, items: [{ variante_id: V[`${nP} 41`], cantidad: 1 }], pagos: [{ monto: 450000, medio: 'efectivo' }] });

console.log('\n7. Vuelve la conexión: se sube todo en orden');
await esperar(1200);   // que pase un momento: la hora de la venta tiene que ser la de antes
const antesDeSubir = Date.now();
volver();
const subidas = await sr.sincronizar();
await esperar(200);
ok(subidas === 5, `se suben 5 cargas (subieron ${subidas})`);
ok(subidos.length === 5 && subidos.filter(s => s.tipo === 'crear_venta').every(s => s.numero), 'cada venta subida recibe su número');
ok(Number(psql('select count(*) from subidas_sin_internet')) === subidasAntes + 5, 'quedan anotadas 5 subidas sin internet');
ok(psql(`select count(*) from ventas where id in ('${venta1}','${venta2}','${venta3}')`) === '3', 'las 3 ventas están en la base');
ok(psql(`select count(*) from ventas where id = '${venta4}'`) === '0', 'la que choca no se subió');
ok(psql(`select count(*) from clientes where id = '${anaId}'`) === '1', 'Ana se subió (antes que su venta)');
const horas = psql(`select string_agg(extract(epoch from creada_en)::bigint::text, ',') from ventas where id in ('${venta1}','${venta2}','${venta3}')`).split(',').map(Number);
ok(horas.every(h => h * 1000 >= hecha - 2000 && h * 1000 < antesDeSubir), 'las ventas quedan con la hora en que se hicieron en el equipo, no la de la subida');
ok(stock(V[`${nP} 40`]) === '6/0', 'stock del 40 en la base: 6');
ok(stock(V[`${nP} 41`]) === '0/0', 'stock del 41 en la base: 0 (la venta a crédito y la del otro equipo)');
ok(stock(V[`${nP} 42`]) === '1/1', 'el 42 queda reservado en la base');
ok(psql(`select debe from v_clientes where id = '${anaId}'`) === '350000', 'Ana queda debiendo 350.000 en su ficha');
ok(psql(`select plan_frecuencia from ventas where id = '${venta2}'`) === 'semanal', 'la venta a crédito tiene su plan semanal');
ok(psql(`select coalesce(sum(monto),0) from pagos where venta_id = '${venta3}'`) === '50000', 'la reserva conserva la seña de 50.000');

console.log('\n8. La venta que no se pudo subir');
const cola = await sr.cola();
const mala = cola.find(o => o.datos?.id === venta4);
ok(cola.length === 1 && mala?.estado === 'error', 'queda una sola carga, marcada con error');
ok(/stock|alcanza|disponible/i.test(mala?.error || ''), `se guarda por qué no se subió (${mala?.error})`);
ok(sr.estadoActual().errores === 1 && sr.estadoActual().pendientes === 0, 'la banda cuenta 1 con error y 0 esperando');
await sr.reintentar(mala.id);
ok((await sr.cola())[0]?.estado === 'error', 'reintentar sin stock vuelve a fallar y no duplica nada');
ok(psql(`select count(*) from ventas where id = '${venta4}'`) === '0', 'sigue sin subirse');
await sr.descartar(mala.id);
ok(!(await sr.cola()).length && sr.estadoActual().errores === 0, 'descartarla deja la cola vacía');

console.log('\n9. Subir dos veces lo mismo no duplica (por ejemplo, si se cortó justo al recibir la respuesta)');
const n = Number(psql('select count(*) from ventas'));
const opVenta1 = psql(`select id from subidas_sin_internet where ref = '${venta1}'`);
const repetida = await rpcComo(admin, 'sincronizar', { op: opVenta1,
  tipo: 'crear_venta', datos: { id: venta1 }, hecha_en: new Date(hecha).toISOString(), equipo: miEquipo });
ok(Number(psql('select count(*) from ventas')) === n && repetida?.id === venta1, 'la misma carga devuelve la venta ya subida, sin crear otra');

console.log('\n10. Con internet, guardar funciona como antes');
r = await db.rpc('guardar_cliente', { id: uuid(), nombre: `Directo ${sufijo}` }, { sinRed: { resumen: 'x' } });
ok(!r.pendiente && r.nombre === `Directo ${sufijo}`, 'el cliente se guarda directo en la base');

console.log(problemas.length ? `\n${problemas.length} problemas:\n- ${problemas.join('\n- ')}` : '\nTodo bien.');
process.exit(problemas.length ? 1 : 0);
