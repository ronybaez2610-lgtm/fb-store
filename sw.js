// Service worker: guarda los archivos de la app para que abra aunque se corte internet.
// Siempre pide primero a la red (así cada cambio publicado se ve enseguida) y usa la copia
// guardada solo si no hay conexión. Los datos y las fotos (Supabase) no pasan por acá.
const VERSION = '1.5.2';
const CACHE = `fbstore-app-${VERSION}`;
const ARCHIVOS = [
  './', 'index.html', 'manifest.webmanifest',
  'css/app.css',
  'js/config.js', 'js/api.js', 'js/ui.js', 'js/errores.js', 'js/fluidez.js', 'js/codigos.js', 'js/code128.js', 'js/app.js',
  'js/views/ingreso.js', 'js/views/inicio.js', 'js/views/productos.js', 'js/views/producto_form.js',
  'js/views/producto_ficha.js', 'js/views/inventario.js', 'js/views/compras.js', 'js/views/compra_form.js',
  'js/views/envios.js', 'js/views/pedidos.js', 'js/views/envio_form.js',
  'js/ventas_comun.js', 'js/views/ventas.js', 'js/views/venta.js', 'js/views/venta_form.js', 'js/views/clientes.js', 'js/views/caja.js',
  'js/views/etiquetas.js', 'js/views/pronto.js', 'js/views/usuarios.js', 'js/views/soporte.js',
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

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   // Supabase: siempre directo a la red
  e.respondWith(redPrimero(req));
});

async function redPrimero(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok && res.status === 200 && res.type === 'basic') cache.put(req, res.clone());
    return res;
  } catch (err) {
    const guardada = await cache.match(req, { ignoreSearch: true })
      || (req.mode === 'navigate' ? (await cache.match('./')) || (await cache.match('index.html')) : undefined);
    if (guardada) return guardada;
    throw err;
  }
}
