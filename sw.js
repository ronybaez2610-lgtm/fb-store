// Service worker: guarda los archivos de la app para que abra aunque se corte internet.
// · Archivos de la app: pide primero a la red (así cada cambio publicado se ve enseguida). Si no hay
//   conexión, o la señal está tan débil que la red no responde en unos segundos, usa la copia guardada
//   (y la actualiza en segundo plano cuando la red termina de responder).
// · Fotos de los productos (Supabase Storage): se guardan en el equipo la primera vez que se ven, para
//   verlas sin internet. Cada foto tiene una dirección única, así que la copia nunca queda vieja.
//   Al actualizar la copia de los datos, la app pide guardar las miniaturas de todo el catálogo.
// · Los datos (ventas, stock…) no pasan por acá: los guarda la app (js/sinred.js).
const VERSION = '1.6.0';
const CACHE = `fbstore-app-${VERSION}`;
const FOTOS = 'fbstore-fotos';
const MAX_FOTOS = 800;            // tope de fotos guardadas (las más viejas se borran)
const ESPERA_RED = 4000;          // con señal débil, después de esto se abre lo guardado
const ARCHIVOS = [
  './', 'index.html', 'manifest.webmanifest',
  'css/app.css',
  'js/config.js', 'js/api.js', 'js/ui.js', 'js/errores.js', 'js/fluidez.js', 'js/codigos.js', 'js/code128.js', 'js/sinred.js', 'js/app.js',
  'js/views/ingreso.js', 'js/views/inicio.js', 'js/views/productos.js', 'js/views/producto_form.js',
  'js/views/producto_ficha.js', 'js/views/inventario.js', 'js/views/compras.js', 'js/views/compra_form.js',
  'js/views/envios.js', 'js/views/pedidos.js', 'js/views/envio_form.js',
  'js/ventas_comun.js', 'js/views/ventas.js', 'js/views/venta.js', 'js/views/venta_form.js', 'js/views/clientes.js', 'js/views/caja.js',
  'js/views/etiquetas.js', 'js/views/pronto.js', 'js/views/usuarios.js', 'js/views/soporte.js', 'js/views/sin_internet.js',
  'assets/logo.svg',
  'assets/fonts/inter-regular.woff', 'assets/fonts/inter-semibold.woff', 'assets/fonts/inter-bold.woff', 'assets/fonts/inter-extrabold.woff',
  'assets/icons/favicon-32.png', 'assets/icons/icon-192.png', 'assets/icons/icon-512.png',
  'assets/icons/icon-maskable-512.png', 'assets/icons/apple-touch-icon.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS.map(a => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(nombres => Promise.all(nombres.filter(n => n.startsWith('fbstore-app-') && n !== CACHE).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

const esFoto = url => url.pathname.includes('/storage/v1/object/public/productos/');

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) return e.respondWith(redPrimero(req, e));
  if (esFoto(url)) return e.respondWith(foto(req));
  // el resto de Supabase (datos, ingreso): siempre directo a la red
});

// ---------------------------------------------------------------- Archivos de la app
async function redPrimero(req, evento) {
  const cache = await caches.open(CACHE);
  const guardada = () => cache.match(req, { ignoreSearch: true })
    .then(r => r || (req.mode === 'navigate' ? cache.match('./').then(x => x || cache.match('index.html')) : undefined));
  const red = fetch(req).then(res => {
    if (res.ok && res.status === 200 && res.type === 'basic') cache.put(req, res.clone()).catch(() => {});
    return res;
  });
  evento.waitUntil(red.then(() => {}, () => {}));   // si gana la copia, la red igual termina y la actualiza
  let reloj;
  const lenta = new Promise(resolve => { reloj = setTimeout(resolve, ESPERA_RED, 'lenta'); });
  try {
    const r = await Promise.race([red, lenta]);
    if (r !== 'lenta') return r;
    const g = await guardada();
    return g || await red;                           // sin copia: no queda otra que esperar a la red
  } catch (err) {
    const g = await guardada();
    if (g) return g;
    throw err;
  } finally { clearTimeout(reloj); }
}

// ---------------------------------------------------------------- Fotos
// Se piden en modo CORS (Supabase lo permite en las fotos públicas) para que la copia ocupe lo que pesa la foto.
async function bajarFoto(url) {
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    return res.ok ? res : null;
  } catch { return null; }
}
async function guardarFoto(cache, url, res) {
  try {
    await cache.put(url, res);
    recortar(cache);
  } catch { /* sin espacio: se sigue sin guardar */ }
}
let recortando = false;
async function recortar(cache) {
  if (recortando) return;
  recortando = true;
  try {
    const claves = await cache.keys();
    for (const k of claves.slice(0, Math.max(0, claves.length - MAX_FOTOS))) await cache.delete(k);
  } finally { recortando = false; }
}
async function foto(req) {
  const cache = await caches.open(FOTOS);
  const guardada = await cache.match(req.url);
  if (guardada) return guardada;
  const res = await bajarFoto(req.url);
  if (res) { guardarFoto(cache, req.url, res.clone()); return res; }
  return fetch(req);                                 // como lo pidió la página (si falla, sale la foto rota de siempre)
}

// La app manda las miniaturas del catálogo al actualizar la copia de los datos: se bajan las que faltan, de a pocas.
self.addEventListener('message', e => {
  if (e.data?.tipo !== 'fotos' || !Array.isArray(e.data.urls)) return;
  const valida = u => { try { return typeof u === 'string' && esFoto(new URL(u)); } catch { return false; } };
  e.waitUntil(precargar(e.data.urls.filter(valida).slice(0, MAX_FOTOS)));
});
async function precargar(urls) {
  const cache = await caches.open(FOTOS);
  const faltan = [];
  for (const u of urls) if (!await cache.match(u)) faltan.push(u);
  const trabajar = async () => {
    for (let u = faltan.shift(); u; u = faltan.shift()) {
      const res = await bajarFoto(u);
      if (!res) return;                              // sin conexión: se deja para la próxima
      await guardarFoto(cache, u, res);
    }
  };
  await Promise.all([trabajar(), trabajar(), trabajar()]);
}
