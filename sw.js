// Service worker: guarda los archivos de la app para que abra aunque se corte internet.
// · Archivos de la app: primero la red (así cada cambio publicado se ve enseguida). Si no hay conexión,
//   o la señal es tan débil que la red no responde en 5 segundos, se usa la copia guardada; durante el
//   minuto siguiente se sigue usando la copia (y la red la actualiza por detrás), para que todo abra rápido.
// · Fotos de los productos (Supabase): se guardan las que se van viendo, así se ven también sin internet.
//   Nunca cambian (cada foto nueva tiene otro nombre), por eso se usa la guardada si existe.
// · Los datos no pasan por acá: la copia de los datos la maneja la app (js/sinred.js).
const VERSION = '1.6.0';
const CACHE = `fbstore-app-${VERSION}`;
const FOTOS = 'fbstore-fotos';
const MAX_FOTOS = 600;
const ESPERA = 5000, LENTO = 60000;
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

const esFoto = url => url.pathname.startsWith('/storage/v1/object/public/');   // Storage de Supabase

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (esFoto(url)) return e.respondWith(foto(req, e));
  if (url.origin !== self.location.origin) return;   // los datos de Supabase van directo a la red
  e.respondWith(redPrimero(req, e));
});

let lentoHasta = 0;
async function redPrimero(req, e) {
  const cache = await caches.open(CACHE);
  const guardada = async () => (await cache.match(req, { ignoreSearch: true }))
    || (req.mode === 'navigate' ? (await cache.match('./')) || (await cache.match('index.html')) : undefined);
  const red = fetch(req).then(res => {
    if (res.ok && res.status === 200 && res.type === 'basic') cache.put(req, res.clone());
    return res;
  });
  e.waitUntil(red.then(() => {}, () => {}));            // que termine de actualizar la copia aunque ya se respondió

  if (Date.now() < lentoHasta) { const g = await guardada(); if (g) return g; }
  let reloj;
  const lento = new Promise(resolve => { reloj = setTimeout(resolve, ESPERA, 'lento'); });
  try {
    const r = await Promise.race([red, lento]);
    if (r !== 'lento') return r;
    lentoHasta = Date.now() + LENTO;
    return (await guardada()) || await red;
  } catch (err) {
    const g = await guardada();
    if (g) return g;
    throw err;
  } finally {
    clearTimeout(reloj);
  }
}

let fotosNuevas = 0;
async function foto(req, e) {
  const cache = await caches.open(FOTOS);
  const g = await cache.match(req.url);
  if (g) return g;
  try {
    // con CORS (no "opaca"): así ocupa lo que pesa la foto y no varios megas
    const res = await fetch(req.url, { mode: 'cors', credentials: 'omit' });
    if (res.ok) {
      e.waitUntil(cache.put(req.url, res.clone()).then(() => (++fotosNuevas % 25 === 0 ? recortar(cache) : null)).catch(() => {}));
    }
    return res;
  } catch {
    return fetch(req);   // sin internet y sin copia: que el navegador muestre la foto rota como siempre
  }
}
// Se guardan las últimas MAX_FOTOS fotos vistas; las más viejas se borran.
async function recortar(cache) {
  const claves = await cache.keys();
  await Promise.all(claves.slice(0, Math.max(0, claves.length - MAX_FOTOS)).map(k => cache.delete(k)));
}
