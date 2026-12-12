#!/usr/bin/env node
// Prueba del service worker (sw.js) sin navegador: se corre en Node con caches y fetch de mentira.
//   node sw_node.mjs
// Revisa: al instalarse guarda todos los archivos de la app; con internet usa la red; sin internet, o con
// señal tan débil que la red no responde, abre lo guardado; las fotos quedan guardadas para verlas sin internet.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const problemas = [];
const ok = (c, t) => { console.log(`${c ? '  ✔' : '  ✘'} ${t}`); if (!c) problemas.push(t); };
const ORIGEN = 'https://ronybaez.github.io/fb-store/';
const FOTO = 'https://abc.supabase.co/storage/v1/object/public/productos/m1/a-mini.webp';

// ---------------------------------------------------------------- un navegador de mentira
const RequestReal = globalThis.Request;
globalThis.Request = class extends RequestReal { constructor(u, o) { super(typeof u === 'string' ? new URL(u, ORIGEN) : u, o); } };
const almacenes = new Map();
const clave = r => (typeof r === 'string' ? new URL(r, ORIGEN).href : r.url).split('?')[0];
class Cache {
  constructor() { this.m = new Map(); }
  async match(r) { return this.m.get(clave(r))?.clone(); }
  async put(r, res) { this.m.set(clave(r), res); }
  async addAll(rs) { for (const r of rs) { const res = await fetch(r); if (!res.ok) throw new Error(`no se pudo guardar ${r.url}`); this.m.set(clave(r), res); } }
  async keys() { return [...this.m.keys()].map(u => new Request(u)); }
  async delete(r) { return this.m.delete(clave(r)); }
}
globalThis.caches = {
  open: async n => { if (!almacenes.has(n)) almacenes.set(n, new Cache()); return almacenes.get(n); },
  keys: async () => [...almacenes.keys()],
  delete: async n => almacenes.delete(n),
};
let modo = 'red';   // red | sin | lenta
const pedidos = [];
const respuesta = (texto, tipo = 'basic') => { const r = new Response(texto, { status: 200 }); Object.defineProperty(r, 'type', { value: tipo }); return r; };
globalThis.fetch = async (req, opts) => {
  const url = typeof req === 'string' ? req : req.url;
  pedidos.push({ url, opts });
  if (modo === 'sin') throw new TypeError('Failed to fetch');
  if (modo === 'lenta') await new Promise(r => setTimeout(r, 6000));
  return respuesta(`red:${url.replace(ORIGEN, '')}`, url.startsWith(ORIGEN) ? 'basic' : 'cors');
};
const oyentes = {};
globalThis.self = { location: new URL(ORIGEN), addEventListener: (t, fn) => { oyentes[t] = fn; }, skipWaiting: () => {}, clients: { claim: () => {} } };
new Function(readFileSync(join(AQUI, '..', 'sw.js'), 'utf8'))();

function evento(datos) {
  const esperas = [];
  let resp = null;
  return { ...datos, waitUntil: p => esperas.push(p), respondWith: p => { resp = p; }, get resp() { return resp; }, esperas };
}
async function pedir(ruta, modoPedido = 'no-cors') {
  const e = evento({ request: Object.assign(new Request(new URL(ruta, ORIGEN)), {}), });
  Object.defineProperty(e.request, 'mode', { value: modoPedido });
  oyentes.fetch(e);
  if (!e.resp) return null;
  const t0 = Date.now();
  try { const r = await e.resp; return { texto: await r.text(), ms: Date.now() - t0, esperas: e.esperas }; }
  catch (err) { return { error: err, ms: Date.now() - t0 }; }
}

// ---------------------------------------------------------------- prueba
console.log('Instalar');
const ins = evento({});
oyentes.install(ins);
await Promise.all(ins.esperas);
const app = [...almacenes.keys()].find(n => n.startsWith('fbstore-app-'));
ok(app === 'fbstore-app-1.6.0', 'la copia de la app es la de la versión 1.6.0');
for (const a of ['js/sinred.js', 'js/views/sin_internet.js', 'index.html', 'css/app.css'])
  ok(!!await almacenes.get(app).match(a), `queda guardado ${a}`);

console.log('\nCon internet');
let r = await pedir('js/app.js');
ok(r.texto === 'red:js/app.js', 'los archivos vienen de la red (así cada cambio publicado se ve enseguida)');
r = await pedir('https://abc.supabase.co/rest/v1/v_inventario');
ok(r === null, 'los datos de Supabase no pasan por el service worker');

console.log('\nSin internet');
modo = 'sin';
r = await pedir('js/sinred.js');
ok(r.texto === 'red:js/sinred.js', 'abre sinred.js desde lo guardado');
r = await pedir('?v=3#/ventas', 'navigate');
ok(/^red:(\?|$|index)/.test(r.texto ?? ''), 'abrir la app sin internet muestra la página guardada');
r = await pedir('js/no_existe.js');
ok(!!r.error, 'lo que nunca se guardó falla como siempre');

console.log('\nSeñal débil (la red tarda)');
modo = 'lenta';
r = await pedir('js/ui.js');
ok(r.texto === 'red:js/ui.js' && r.ms >= 3500 && r.ms < 5500, `a los 4 segundos abre lo guardado (tardó ${r.ms} ms)`);
await Promise.all(r.esperas);

console.log('\nFotos');
modo = 'red';
pedidos.length = 0;
r = await pedir(FOTO);
ok(r.texto === `red:${FOTO}` && pedidos[0]?.opts?.mode === 'cors', 'la foto se baja (en modo CORS, así la copia ocupa lo que pesa)');
await new Promise(res => setTimeout(res, 20));
ok(!!await almacenes.get('fbstore-fotos')?.match(FOTO), 'la foto queda guardada');
modo = 'sin';
r = await pedir(FOTO);
ok(r.texto === `red:${FOTO}`, 'sin internet la foto se ve igual');

console.log('\nLa app pide guardar las miniaturas del catálogo');
modo = 'red';
const otras = [1, 2, 3, 4, 5].map(i => FOTO.replace('m1/a', `m${i + 1}/b`));
const msj = evento({ data: { tipo: 'fotos', urls: [FOTO, ...otras, 'no es una dirección', 'https://otro.sitio/x.png'] } });
oyentes.message(msj);
await Promise.all(msj.esperas);
const guardadas = await Promise.all(otras.map(u => almacenes.get('fbstore-fotos').match(u)));
ok(guardadas.every(Boolean), 'se guardan las 5 miniaturas que faltaban');
ok(!pedidos.some(p => p.url.includes('otro.sitio')), 'no baja nada que no sea una foto de productos');

console.log('\nNueva versión');
almacenes.set('fbstore-app-1.5.4', new Cache());
const act = evento({});
oyentes.activate(act);
await Promise.all(act.esperas);
ok(!almacenes.has('fbstore-app-1.5.4') && almacenes.has('fbstore-fotos'), 'se borra la copia de la versión anterior y quedan las fotos');

console.log(problemas.length ? `\n${problemas.length} problemas:\n- ${problemas.join('\n- ')}` : '\nTodo bien.');
process.exit(problemas.length ? 1 : 0);
