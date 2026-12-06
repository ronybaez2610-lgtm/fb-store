// Catálogo de productos: una tarjeta por modelo y color, con foto, precio y disponibilidad.
import { db, fotos } from '../api.js';
import { h, icono, gs, num, unidades, normal, vacio, vaciar } from '../ui.js';

const CLAVE = 'fbstore.catalogo';

export default async function productos({ puede, ir, locales, local, nombreLocal }) {
  const varios = locales.length > 1;
  // disponibilidad en el local elegido (o en todos)
  const enLocal = p => (varios && local && p.por_local?.[local]) ? p.por_local[local] : { disponible: p.disponible, talles: p.talles_disponibles };
  const otros = p => !varios || !p.por_local ? [] : Object.entries(p.por_local)
    .filter(([id, x]) => (!local || Number(id) !== local) && x.disponible > 0)
    .map(([id, x]) => `${local ? '+' : ''}${num(x.disponible)} en ${nombreLocal(Number(id))}`);
  const [filas, categorias] = await Promise.all([
    db.todos('v_catalogo', { order: 'categoria_id.asc,nombre.asc,color.asc' }),
    db.select('categorias', { order: 'orden.asc' }),
  ]);
  let f = { q: '', cat: '', ver: 'activos' };
  try { f = { ...f, ...JSON.parse(sessionStorage.getItem(CLAVE)) }; } catch { /* nada */ }

  const buscar = h('input', { class: 'input', type: 'search', placeholder: 'Buscar producto, marca o color…', value: f.q, 'aria-label': 'Buscar' });
  const cat = h('select', { class: 'select', 'aria-label': 'Categoría' },
    h('option', { value: '' }, 'Todas las categorías'), categorias.map(c => h('option', { value: String(c.id), selected: String(c.id) === f.cat }, c.nombre)));
  const ver = h('select', { class: 'select', 'aria-label': 'Mostrar' },
    [['activos', 'Todos los activos'], ['stock', 'Solo con stock'], ['sin', 'Sin stock'], ['inactivos', 'Inactivos']]
      .map(([v, t]) => h('option', { value: v, selected: v === f.ver }, t)));
  const grilla = h('div', { class: 'catalogo' });
  const contador = h('span', { class: 'tenue' });
  const centinela = h('div', { style: { height: '1px' } });
  let lista = [], hechos = 0;

  const tarjeta = p => { const l = enLocal(p), extra = otros(p); return h('article', {
    class: 'tarjeta producto', tabindex: '0', role: 'link',
    onclick: () => ir(`/productos/${p.modelo_id}?color=${p.color_id}`),
    onkeydown: e => { if (e.key === 'Enter') ir(`/productos/${p.modelo_id}?color=${p.color_id}`); },
  },
  h('div', { class: 'producto-foto' }, p.foto
    ? h('img', { src: fotos.url(p.foto, true), alt: `${p.nombre} ${p.color}`, loading: 'lazy', decoding: 'async', width: 400, height: 320 })
    : icono('imagen')),
  h('div', { class: 'producto-cuerpo' },
    h('h3', null, p.nombre),
    h('div', { class: 'tenue' }, [p.marca, p.color].filter(Boolean).join(' · ')),
    l.talles.length ? h('div', { class: 'talles' }, l.talles.slice(0, 8).map(t => h('span', null, t)),
      l.talles.length > 8 ? h('span', null, `+${l.talles.length - 8}`) : null) : null,
    h('div', { class: 'producto-pie' }, h('strong', null, gs(p.precio)),
      l.disponible > 0 ? h('span', { class: 'chip chip-ok chip-chico' }, unidades(l.disponible, p.unidad)) : h('span', { class: 'chip chip-peligro chip-chico' }, local && varios ? 'Sin stock acá' : 'Sin stock')),
    extra.length ? h('div', { class: 'producto-otros' }, icono('lugar'), extra.join(' · ')) : null)); };

  // se pintan de a 40 tarjetas para que el desplazamiento sea fluido
  const masTarjetas = () => {
    const frag = document.createDocumentFragment();
    lista.slice(hechos, hechos + 40).forEach(p => frag.appendChild(tarjeta(p)));
    hechos = Math.min(lista.length, hechos + 40);
    grilla.appendChild(frag);
  };
  const obs = new IntersectionObserver(e => { if (e[0].isIntersecting && hechos < lista.length) masTarjetas(); }, { rootMargin: '1200px' });

  const aplicar = () => {
    f = { q: buscar.value, cat: cat.value, ver: ver.value };
    try { sessionStorage.setItem(CLAVE, JSON.stringify(f)); } catch { /* nada */ }
    const q = normal(f.q).split(/\s+/).filter(Boolean);
    lista = filas.filter(p =>
      (f.ver === 'inactivos' ? !p.activo : p.activo) &&
      (f.ver !== 'stock' || enLocal(p).disponible > 0) && (f.ver !== 'sin' || enLocal(p).disponible <= 0) &&
      (!f.cat || String(p.categoria_id) === f.cat) &&
      q.every(w => normal(`${p.nombre} ${p.marca || ''} ${p.color} ${p.categoria}`).includes(w)));
    vaciar(grilla); hechos = 0; masTarjetas();
    contador.textContent = `${lista.length} ${lista.length === 1 ? 'producto' : 'productos'}${varios ? ` · stock de ${local ? nombreLocal(local) : 'todos los locales'}` : ''}`;
  };
  let espera;
  buscar.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(aplicar, 120); });
  cat.addEventListener('change', aplicar); ver.addEventListener('change', aplicar);
  aplicar();
  obs.observe(centinela);

  const nuevo = puede('mercaderia') ? h('a', { class: 'btn btn-primario', href: '#/productos/nuevo' }, icono('mas'), 'Nuevo producto') : null;
  const contenidoVacio = filas.length === 0
    ? vacio('Todavía no hay productos', 'Cargá los botines, championes, ropa y accesorios con sus colores, talles y fotos. El sistema les asigna un código a cada talle.', nuevo?.cloneNode(true))
    : null;

  return h('div', { 'data-titulo': 'Productos' },
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Catálogo de productos'), h('div', { class: 'sub' }, contador)),
      h('div', { class: 'acciones' }, nuevo)),
    contenidoVacio || [
      h('div', { class: 'filtros' }, h('div', { class: 'input-ico' }, icono('buscar'), buscar), cat, ver),
      grilla, centinela],
  );
}
