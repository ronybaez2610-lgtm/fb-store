// Arranque, sesión, estructura (menú lateral / barra inferior) y navegación por #rutas.
import { sesion, salir, db, alCambiarSesion, alFallarServidor, ApiError, usarSinRed } from './api.js';
import { reportar, enviar as enviarErrores } from './errores.js';
import { h, vaciar, icono, logo, cargarLogo, iniciales, fecha, cargando, errorVista, aviso, cuando, conPunto, num, nVenta, nEntrada, confirmar } from './ui.js';
import * as sinRed from './sinred.js';
import { iniciarLector, claveDesdeBarras, esDeClave, esDeFabrica } from './codigos.js';
import { TIENDA, VERSION } from './config.js';

const raiz = document.getElementById('app');
let perfil = null;
let locales = [];      // locales activos (Carapeguá es el central)
let localSel = null;   // local que se está mirando; null = todos los locales
let marco = null;      // estructura con menú, se arma una vez por sesión
let turno = 0;         // evita que una vista lenta pise a la siguiente
let limpiar = [];      // lo que la pantalla anterior dejó escuchando (el lector de códigos)

// ventas: true → solo si la base ya tiene la etapa de ventas (script 005)
const MENU = [
  { id: 'inicio', ruta: '/', icono: 'inicio', texto: 'Inicio' },
  { id: 'ventas', ruta: '/ventas', icono: 'ventas', texto: 'Ventas' },
  { id: 'clientes', ruta: '/clientes', icono: 'cliente', texto: 'Clientes', ventas: true },
  { id: 'caja', ruta: '/caja', icono: 'caja', texto: 'Caja del día', ventas: true },
  { id: 'productos', ruta: '/productos', icono: 'productos', texto: 'Productos' },
  { id: 'inventario', ruta: '/inventario', icono: 'inventario', texto: 'Inventario' },
  { id: 'compras', ruta: '/compras', icono: 'compras', texto: 'Compras' },
  { id: 'envios', ruta: '/envios', icono: 'envio', texto: 'Envíos', locales: true },
  { id: 'sin-internet', ruta: '/sin-internet', icono: 'nube', texto: 'Sin internet' },
  { id: 'usuarios', ruta: '/usuarios', icono: 'usuarios', texto: 'Usuarios', admin: true, sep: true },
  { id: 'soporte', ruta: '/soporte', icono: 'info', texto: 'Soporte', admin: true },
];

const RUTAS = [
  { re: /^\/$/, nav: 'inicio', modulo: () => import('./views/inicio.js') },
  { re: /^\/productos$/, nav: 'productos', modulo: () => import('./views/productos.js') },
  { re: /^\/productos\/nuevo$/, nav: 'productos', permiso: 'mercaderia', modulo: () => import('./views/producto_form.js') },
  { re: /^\/productos\/([0-9a-f-]{36})\/editar$/, nav: 'productos', permiso: 'mercaderia', modulo: () => import('./views/producto_form.js') },
  { re: /^\/productos\/([0-9a-f-]{36})$/, nav: 'productos', modulo: () => import('./views/producto_ficha.js') },
  { re: /^\/inventario$/, nav: 'inventario', modulo: () => import('./views/inventario.js') },
  { re: /^\/etiquetas$/, nav: 'inventario', modulo: () => import('./views/etiquetas.js') },
  { re: /^\/compras$/, nav: 'compras', modulo: () => import('./views/compras.js') },
  { re: /^\/compras\/proveedores$/, nav: 'compras', modulo: () => import('./views/compras.js'), extra: 'proveedores' },
  { re: /^\/compras\/nueva$/, nav: 'compras', permiso: 'compras', modulo: () => import('./views/compra_form.js') },
  { re: /^\/compras\/([0-9a-f-]{36})$/, nav: 'compras', modulo: () => import('./views/compras.js'), extra: 'detalle' },
  { re: /^\/envios$/, nav: 'envios', modulo: () => import('./views/envios.js') },
  { re: /^\/envios\/nuevo$/, nav: 'envios', permiso: 'enviar', modulo: () => import('./views/envio_form.js') },
  { re: /^\/envios\/([0-9a-f-]{36})$/, nav: 'envios', modulo: () => import('./views/envios.js'), extra: 'detalle' },
  { re: /^\/pedidos\/nuevo$/, nav: 'envios', permiso: 'pedir', modulo: () => import('./views/envio_form.js'), extra: 'pedido' },
  { re: /^\/pedidos\/([0-9a-f-]{36})$/, nav: 'envios', modulo: () => import('./views/pedidos.js') },
  { re: /^\/ventas$/, nav: 'ventas', modulo: () => hayVentas() ? import('./views/ventas.js') : import('./views/pronto.js'), extra: 'ventas' },
  { re: /^\/ventas\/nueva$/, nav: 'ventas', permiso: 'ventas', modulo: () => import('./views/venta_form.js') },
  { re: /^\/ventas\/([0-9a-f-]{36})$/, nav: 'ventas', modulo: () => import('./views/venta.js') },
  { re: /^\/clientes$/, nav: 'clientes', modulo: () => import('./views/clientes.js') },
  { re: /^\/clientes\/([0-9a-f-]{36})$/, nav: 'clientes', modulo: () => import('./views/clientes.js'), extra: 'ficha' },
  { re: /^\/caja$/, nav: 'caja', modulo: () => import('./views/caja.js') },
  { re: /^\/usuarios$/, nav: 'usuarios', permiso: 'admin', modulo: () => import('./views/usuarios.js') },
  { re: /^\/soporte$/, nav: 'soporte', permiso: 'admin', modulo: () => import('./views/soporte.js') },
  { re: /^\/sin-internet$/, nav: 'sin-internet', modulo: () => import('./views/sin_internet.js') },
];

// La base tiene la etapa de ventas si el perfil trae el permiso nuevo (script 005).
export const hayVentas = () => !!perfil && 'perm_precios' in perfil;
export function puede(p) {
  if (!perfil?.activo) return false;
  if (p === 'admin') return perfil.es_admin;
  if (p === 'enviar') return perfil.es_admin || perfil.perm_mercaderia || perfil.perm_compras;
  if (p === 'pedir') return perfil.es_admin || perfil.perm_mercaderia || perfil.perm_compras || perfil.perm_ventas;
  return perfil.es_admin || !!perfil[`perm_${p}`];
}
export const ir = ruta => { location.hash = '#' + ruta; };
const rutaActual = () => (location.hash.replace(/^#/, '').split('?')[0] || '/');
const consulta = () => new URLSearchParams(location.hash.split('?')[1] || '');

async function cargarPerfil() {
  const s = sesion();
  const [filas, ls] = await Promise.all([
    db.select('perfiles', { id: `eq.${s.user.id}` }),
    db.select('locales', { order: 'orden.asc' }).catch(e => { if (e.code === 'offline') throw e; return []; }),
  ]);
  const p = filas[0];
  if (!p || !p.activo) {
    await salir();
    throw new Error('Tu usuario está desactivado o no tiene perfil. Hablá con el administrador.');
  }
  perfil = p;
  locales = ls.filter(l => l.activo);
  guardarLocales();
  try { localStorage.setItem('fbstore.perfil', JSON.stringify(p)); } catch { /* sin espacio */ }
  elegirLocal();
}
const guardarLocales = () => { try { localStorage.setItem('fbstore.locales', JSON.stringify(locales)); } catch { /* sin espacio */ } };

// Los locales cambian poco, pero la caja de cada uno se puede elegir desde otro equipo: al volver la conexión se releen.
async function actualizarLocales() {
  try {
    const ls = (await db.select('locales', { order: 'orden.asc' }, { soloRed: true })).filter(l => l.activo);
    if (ls.length === locales.length) { locales.splice(0, locales.length, ...ls); guardarLocales(); }
  } catch { /* sin conexión: queda lo que había */ }
}

function perfilGuardado() {
  try {
    const p = JSON.parse(localStorage.getItem('fbstore.perfil'));
    if (!(p && p.activo && p.id === sesion()?.user?.id)) return null;
    locales = JSON.parse(localStorage.getItem('fbstore.locales')) || [];
    return p;
  } catch { return null; }
}

// El local que se mira: el último que eligió esta persona en este equipo, o su local habitual, o el central.
// Se guarda por persona: en una laptop compartida cada uno arranca en lo suyo.
const claveLocal = () => `fbstore.local.${perfil.id}`;
function elegirLocal() {
  let guardado = null;
  try { guardado = localStorage.getItem(claveLocal()); } catch { /* nada */ }
  if (locales.length < 2) localSel = locales[0]?.id ?? null;
  else if (guardado === 'todos') localSel = null;
  else if (locales.some(l => String(l.id) === guardado)) localSel = Number(guardado);
  else localSel = locales.some(l => l.id === perfil.local_id) ? perfil.local_id : (locales.find(l => l.es_central) || locales[0]).id;
}
const nombreLocal = id => locales.find(l => l.id === id)?.nombre || '';

function armarMarco() {
  const vista = h('main', { class: 'vista', id: 'vista' });
  const enlaces = new Map();
  const nav = h('nav', { class: 'nav', 'aria-label': 'Secciones' });
  for (const m of MENU) {
    if (m.admin && !perfil.es_admin) continue;
    if (m.locales && locales.length < 2) continue;
    if (m.ventas && !hayVentas()) continue;
    if (m.sep) nav.appendChild(h('div', { class: 'nav-sep' }));
    const a = h('a', { href: '#' + m.ruta }, icono(m.icono), h('span', null, m.texto), m.pronto ? h('span', { class: 'pronto' }, 'Pronto') : null);
    enlaces.set(m.id, [a]);
    nav.appendChild(a);
  }
  let menuAbierto = null;
  const cerrarMenu = () => { menuAbierto?.remove(); menuAbierto = null; };
  const avatar = h('button', {
    class: 'avatar', type: 'button', 'aria-label': 'Mi cuenta', title: perfil.nombre,
    onclick: e => {
      e.stopPropagation();
      if (menuAbierto) return cerrarMenu();
      menuAbierto = h('div', { class: 'menu-usuario' },
        h('div', { class: 'quien' }, h('strong', null, perfil.nombre),
          h('span', null, `@${perfil.usuario} · ${perfil.es_admin ? 'Administrador' : 'Personal'}`)),
        h('button', { type: 'button', onclick: cambiarClave }, icono('escudo'), 'Cambiar mi contraseña'),
        h('button', { type: 'button', onclick: cerrarSesion }, icono('salir'), 'Cerrar sesión'));
      document.body.appendChild(menuAbierto);
    },
  }, iniciales(perfil.nombre));
  document.addEventListener('click', cerrarMenu);

  // barra inferior del celular
  let hoja = null;
  const cerrarHoja = () => { hoja?.remove(); hoja = null; };
  const movil = h('nav', { class: 'nav-movil', 'aria-label': 'Secciones' });
  const enBarra = ['inicio', 'ventas', 'productos', 'inventario'];
  for (const id of enBarra) {
    const m = MENU.find(x => x.id === id);
    const a = h('a', { href: '#' + m.ruta, onclick: cerrarHoja }, icono(m.icono), m.texto);
    enlaces.get(id).push(a);
    movil.appendChild(a);
  }
  movil.appendChild(h('button', {
    type: 'button', onclick: e => {
      e.stopPropagation();
      if (hoja) return cerrarHoja();
      hoja = h('div', { class: 'hoja-mas' },
        MENU.filter(m => !enBarra.includes(m.id) && (!m.admin || perfil.es_admin) && (!m.locales || locales.length > 1) && (!m.ventas || hayVentas()))
          .map(m => h('a', { href: '#' + m.ruta, onclick: cerrarHoja }, icono(m.icono), m.texto, m.pronto ? h('span', { class: 'chip chip-chico', style: { marginLeft: 'auto' } }, 'Pronto') : null)),
        h('button', { type: 'button', onclick: () => { cerrarHoja(); cambiarClave(); } }, icono('escudo'), 'Cambiar mi contraseña'),
        h('button', { type: 'button', onclick: cerrarSesion }, icono('salir'), 'Cerrar sesión'));
      document.body.appendChild(hoja);
    },
  }, icono('menu'), 'Más'));
  document.addEventListener('click', e => { if (hoja && !hoja.contains(e.target)) cerrarHoja(); });

  // selector de local (con dos o más locales); si hay uno solo, se muestra la ciudad
  let menuLocal = null;
  const cerrarLocales = () => { menuLocal?.remove(); menuLocal = null; };
  const textoLocal = h('span', null, localSel ? nombreLocal(localSel) : 'Todos los locales');
  const selector = locales.length > 1
    ? h('button', {
        class: 'selector-local', type: 'button', 'aria-label': 'Elegir local', 'aria-haspopup': 'true',
        onclick: e => {
          e.stopPropagation();
          if (menuLocal) return cerrarLocales();
          const r = e.currentTarget.getBoundingClientRect();
          const opcion = (id, texto, sub) => h('button', {
            type: 'button', class: localSel === id ? 'activo' : '',
            onclick: () => {
              cerrarLocales();
              localSel = id;
              try { localStorage.setItem(claveLocal(), id == null ? 'todos' : String(id)); } catch { /* nada */ }
              textoLocal.textContent = id ? nombreLocal(id) : 'Todos los locales';
              mostrar();
            },
          }, icono(id ? 'lugar' : 'inventario'), h('span', null, h('strong', null, texto), sub ? h('small', null, sub) : null),
            localSel === id ? icono('check') : null);
          menuLocal = h('div', { class: 'menu-usuario menu-local', style: { left: `${Math.max(8, r.left)}px`, top: `${r.bottom + 8}px`, right: 'auto' } },
            locales.map(l => opcion(l.id, l.nombre, l.es_central ? 'Local central' : null)),
            opcion(null, 'Todos los locales', 'Suma de los locales'));
          document.body.appendChild(menuLocal);
        },
      }, icono('lugar'), textoLocal, icono('abajo'))
    : h('div', { class: 'barra-dato' }, icono('lugar'), TIENDA.ciudad);
  document.addEventListener('click', cerrarLocales);

  const banda = h('div', { class: 'banda-red', hidden: true, role: 'status', 'aria-live': 'polite' });
  const el = h('div', { class: 'app' },
    h('aside', { class: 'lateral' },
      h('a', { class: 'lateral-marca', href: '#/', style: { color: 'inherit' } }, logo(), h('strong', null, TIENDA.nombre)),
      nav, h('div', { class: 'lateral-pie' }, `Versión ${VERSION}`)),
    h('div', { class: 'contenido' },
      h('header', { class: `barra${locales.length > 1 ? ' con-locales' : ''}` },
        h('div', { class: 'barra-titulo' }, logo(), h('span', { class: 'barra-nombre' }, TIENDA.nombre)),
        selector,
        h('div', { class: 'barra-sep' }),
        h('div', { class: 'barra-dato num' }, icono('calendario'), fecha(new Date())),
        avatar),
      banda,
      vista),
    movil);
  return { el, vista, enlaces, banda };
}

// ---- banda de conexión: sin internet, subiendo lo cargado sin conexión, o algo que no se pudo subir
const cargas = n => `${num(n)} ${n === 1 ? 'carga' : 'cargas'}`;
function pintarBanda(e) {
  const banda = marco?.banda;
  if (!banda) return;
  const ver = (texto = 'Ver') => h('a', { href: '#/sin-internet' }, texto);
  let clase = '', ico = 'sinRed', partes = [];
  if (!e.enLinea) {
    clase = 'sin';
    partes = [h('strong', null, 'Sin internet. '), e.copiaDe ? `${conPunto(`Ves los datos guardados ${cuando(e.copiaDe)}`)} ` : 'Seguís trabajando con lo guardado en este equipo. ',
      e.pendientes ? [`${cargas(e.pendientes)} ${e.pendientes === 1 ? 'espera' : 'esperan'} para subirse. `, ver()] : ver('Qué se puede hacer')];
  } else if (e.subiendo) {
    clase = 'sube'; ico = 'subir';
    partes = [h('strong', null, 'Volvió la conexión. '), `Subiendo ${e.pendientes === 1 ? 'lo cargado' : cargas(e.pendientes)} sin internet…`];
  } else if (e.errores) {
    clase = 'mal'; ico = 'alerta';
    partes = [h('strong', null, `${e.errores === 1 ? 'Una carga hecha' : `${num(e.errores)} cargas hechas`} sin internet no se ${e.errores === 1 ? 'pudo' : 'pudieron'} subir. `), ver('Revisar')];
  } else if (e.copiaDe) {
    clase = 'sin';
    partes = [h('strong', null, 'La conexión está lenta. '), `${conPunto(`Ves los datos guardados ${cuando(e.copiaDe)}`)} `,
      h('button', { type: 'button', class: 'enlace', onclick: () => mostrar() }, 'Reintentar')];
  } else if (e.pendientes) {
    clase = 'sube'; ico = 'subir';
    partes = [`${cargas(e.pendientes)} hechas sin internet ${e.pendientes === 1 ? 'espera' : 'esperan'} para subirse`,
      e.falta006 ? ' (falta actualizar la base de datos: avisale al administrador). ' : '. ', ver()];
  }
  banda.hidden = !clase;
  banda.className = `banda-red ${clase}`;
  vaciar(banda).append(icono(ico), h('span', null, partes));
}
sinRed.alCambiar(pintarBanda);

// Lo que se pueda estar llenando no se pisa: solo se vuelven a pintar las pantallas que muestran datos.
const esFormulario = () => /\/(nueva|nuevo|editar)$/.test(rutaActual()) || rutaActual() === '/etiquetas';
window.addEventListener('fb:subido', e => {
  const l = e.detail, ventas = l.filter(x => x.tipo === 'crear_venta' && x.numero), entradas = l.filter(x => x.tipo === 'registrar_compra' && x.numero);
  const que = [ventas.length ? `${ventas.length === 1 ? 'la venta' : 'las ventas'} ${ventas.map(x => nVenta(x.numero)).join(', ')}` : null,
    entradas.length ? `${entradas.length === 1 ? 'la entrada' : 'las entradas'} ${entradas.map(x => nEntrada(x.numero)).join(', ')}` : null].filter(Boolean);
  aviso(`Se subió lo cargado sin internet${que.length ? `: ${que.join(' y ')}` : ''}.`);
  if (perfil && !esFormulario()) mostrar();
});
window.addEventListener('fb:conexion', () => {
  if (!perfil) return;
  actualizarLocales();
  sinRed.refrescarCopia({ ventas: hayVentas() });
  if (sinRed.estadoActual().copiaDe !== null && !esFormulario()) mostrar();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && perfil) { actualizarLocales(); sinRed.refrescarCopia({ ventas: hayVentas() }); sinRed.sincronizar(); }
});
// Si la caja de un local pasa a otro equipo, este se entera enseguida (y deja de vender sin internet).
setInterval(() => { if (perfil && navigator.onLine && document.visibilityState === 'visible') actualizarLocales(); }, 5 * 60000);

async function cambiarClave() {
  document.querySelector('.menu-usuario')?.remove();
  const { cambiarMiClave } = await import('./views/usuarios.js');
  cambiarMiClave();
}

async function cerrarSesion() {
  document.querySelector('.menu-usuario')?.remove();
  document.querySelector('.hoja-mas')?.remove();
  const { pendientes, errores } = sinRed.estadoActual();
  if (pendientes + errores && !await confirmar('Hay cargas sin subir',
    `${cargas(pendientes + errores)} hechas sin internet todavía no ${pendientes + errores === 1 ? 'se subió' : 'se subieron'}. Quedan guardadas en este equipo y se suben cuando vuelvas a entrar acá con tu usuario. ¿Cerrar sesión igual?`,
    'Cerrar sesión')) return;
  try { localStorage.removeItem('fbstore.perfil'); } catch { /* nada */ }
  await salir();
}

function marcarMenu(id) {
  for (const [k, els] of marco.enlaces) els.forEach(a => a.classList.toggle('activo', k === id));
}

async function mostrar() {
  const mio = ++turno;
  limpiar.splice(0).forEach(f => f());
  if (!sesion()) return mostrarIngreso();
  if (!perfil) {
    vaciar(raiz).appendChild(cargando('Abriendo FB STORE PY…'));
    try { await cargarPerfil(); }
    catch (e) {
      // sin internet: se sigue con el perfil de la última vez (los datos avisan que no hay conexión)
      const guardado = e.code === 'offline' ? perfilGuardado() : null;
      if (!guardado) { if (mio === turno) mostrarIngreso(e.message); return; }
      perfil = guardado;
    }
    if (mio !== turno) return;
    enviarErrores();   // si quedaron errores anotados sin internet, se mandan ahora
    sinRed.recontar();
    sinRed.sincronizar();
    setTimeout(() => { if (perfil) sinRed.refrescarCopia({ ventas: hayVentas() }); }, 5000);   // después de la primera pantalla
  }
  if (!marco || !raiz.contains(marco.el)) { marco = armarMarco(); vaciar(raiz).appendChild(marco.el); pintarBanda(sinRed.estadoActual()); }
  sinRed.nuevaPantalla();

  const ruta = rutaActual();
  const r = RUTAS.find(x => x.re.test(ruta));
  if (!r) return ir('/');
  marcarMenu(r.nav);
  const vista = marco.vista;
  if (r.permiso && !puede(r.permiso)) {
    vaciar(vista).appendChild(errorVista(Object.assign(new Error('Tu usuario no tiene permiso para entrar a esta sección. Si lo necesitás, pedíselo al administrador.'), { code: 'permiso' })));
    return;
  }
  vaciar(vista).appendChild(cargando());
  window.scrollTo(0, 0);
  try {
    const mod = await r.modulo();
    // escaner(fn): la pantalla recibe lo que lee el lector ({ clave, texto }) en lugar de abrir la venta
    const escaner = fn => {
      const oyente = e => { if (mio !== turno) return; e.preventDefault(); fn(e.detail); };
      window.addEventListener('fb:escaneo', oyente);
      limpiar.push(() => window.removeEventListener('fb:escaneo', oyente));
    };
    const ctx = { params: ruta.match(r.re).slice(1), query: consulta(), extra: r.extra, perfil, puede, ir, sigue: () => mio === turno,
                  locales, local: localSel, nombreLocal, ventas: hayVentas(), escaner, alSalir: fn => limpiar.push(fn) };
    const nodo = await mod.default(ctx);
    if (mio !== turno) return;
    vaciar(vista).appendChild(nodo);
    document.title = `${nodo.dataset?.titulo || 'Inicio'} · ${TIENDA.nombre}`;
  } catch (e) {
    if (mio !== turno) return;
    if (!(e instanceof ApiError)) { console.error(e); reportar(e, 'Al abrir la pantalla'); }   // los errores de datos ya se muestran en pantalla
    vaciar(vista).appendChild(errorVista(e, () => mostrar()));
  }
}

async function mostrarIngreso(mensaje) {
  perfil = null; marco = null; locales = []; localSel = null;
  const { default: ingreso } = await import('./views/ingreso.js');
  vaciar(raiz).appendChild(ingreso({ mensaje, alIngresar: () => mostrar() }));
  document.title = `Ingresar · ${TIENDA.nombre}`;
}

// ---- lector de códigos de barras
// Si la pantalla abierta no lo usa (Nueva venta, entradas, envíos y etiquetas lo agregan a su lista),
// abre la venta con ese artículo; si la persona no vende o no hay stock, abre la ficha del producto.
function alLeerCodigo(texto) {
  if (document.querySelector('.ventana-fondo')) return aviso('Cerrá la ventana abierta y volvé a escanear.', 'error');
  const clave = claveDesdeBarras(texto);
  if (!clave || esDeFabrica(texto)) return aviso(`El código ${texto} no es de una etiqueta de ${TIENDA.nombre}: escaneá la que se imprime desde la app.`, 'error');
  const ev = new CustomEvent('fb:escaneo', { detail: { clave, texto }, cancelable: true });
  window.dispatchEvent(ev);
  if (!ev.defaultPrevented) abrirEscaneado(clave);
}

async function abrirEscaneado(clave) {
  let v;
  try { v = (await db.select('v_inventario', { modelo_numero: `eq.${Number(clave.slice(0, 4))}` })).find(x => esDeClave(x.codigo, clave)); }
  catch (e) {
    // sin internet: se busca en la copia del stock
    const copia = e.code === 'offline' ? await sinRed.inventarioDeCopia() : null;
    if (!copia) return aviso(e.message, 'error');
    v = copia.find(x => esDeClave(x.codigo, clave));
  }
  if (!v) return aviso(`No hay ningún producto con el código ${clave}.`, 'error');
  const vende = hayVentas() && puede('ventas');
  const aca = localSel ?? perfil.local_id ?? (locales.find(l => l.es_central) || locales[0])?.id;
  const hay = locales.length > 1 ? (v.por_local?.find(x => x.local_id === aca)?.disponible || 0) : v.disponible;
  if (vende && v.activo && hay > 0) return ir(`/ventas/nueva?v=${v.id}`);
  if (vende) aviso(v.activo ? `No hay ${v.modelo} talle ${v.talle} disponible${locales.length > 1 ? ` en ${nombreLocal(aca)}` : ''}.`
    : `${v.modelo} talle ${v.talle} está inactivo.`, 'error');
  ir(`/productos/${v.modelo_id}?color=${v.color_id}`);
}
iniciarLector(alLeerCodigo, () => !!perfil && !!marco && raiz.contains(marco.el));

alCambiarSesion(s => { if (!s) { perfil = null; mostrar(); } });
usarSinRed(sinRed);
sinRed.configurar({
  locales: () => locales, perfil: () => perfil,
  alCambiarLocal: l => { const i = locales.findIndex(x => x.id === l.id); if (i >= 0) { locales[i] = { ...locales[i], ...l }; guardarLocales(); } },
});
alFallarServidor((e, donde) => reportar(e, `Error del servidor en ${donde}`));
window.addEventListener('error', e => /ResizeObserver loop/.test(e.message) || reportar(e.error || e.message, e.filename ? `En ${e.filename.split('/').slice(-2).join('/')}:${e.lineno}` : ''));
window.addEventListener('unhandledrejection', e => { if (!(e.reason instanceof ApiError)) reportar(e.reason, 'Promesa sin manejar'); });
window.addEventListener('hashchange', () => mostrar());

(async () => {
  await cargarLogo().catch(() => {});
  mostrar();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
