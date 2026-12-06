// Inventario: existencias por talle con stock físico, reservado, disponible, mínimo y estado.
import { db, fotos } from '../api.js';
import { h, icono, num, normal, chipEstado, vaciar, vacio } from '../ui.js';

export default async function inventario({ query, puede, ir }) {
  const [filas, categorias] = await Promise.all([
    db.todos('v_inventario', { order: 'categoria_id.asc,modelo.asc,color.asc,orden.asc' }),
    db.select('categorias', { order: 'orden.asc' }),
  ]);

  const buscar = h('input', { class: 'input', type: 'search', placeholder: 'Buscar por código, producto, color o talle…', value: query.get('q') || '', 'aria-label': 'Buscar' });
  const cat = h('select', { class: 'select', 'aria-label': 'Categoría' }, h('option', { value: '' }, 'Todas las categorías'),
    categorias.map(c => h('option', { value: String(c.id) }, c.nombre)));
  const est = h('select', { class: 'select', 'aria-label': 'Estado' },
    [['', 'Todos los estados'], ['alerta', 'Para reponer'], ['ok', 'Disponible'], ['bajo', 'Stock bajo'], ['sin_stock', 'Sin stock'], ['inactivos', 'Inactivos']]
      .map(([v, t]) => h('option', { value: v, selected: v === (query.get('estado') || '') }, t)));
  const cuerpo = h('tbody');
  const resumen = h('span', { class: 'tenue num' });
  const centinela = h('div', { style: { height: '1px' } });
  let lista = [], hechos = 0;

  const mini = r => h('div', { class: 'mini' }, r ? h('img', { src: fotos.url(r, true), alt: '', loading: 'lazy', decoding: 'async' }) : icono('imagen'));
  const fila = v => h('tr', { class: 'clic', onclick: () => ir(`/productos/${v.modelo_id}?color=${v.color_id}`) },
    h('td', { class: 'codigo', 'data-movil': 'ancho' }, v.codigo),
    h('td', { 'data-movil': 'ancho' }, h('div', { class: 'prod' }, mini(v.foto),
      h('div', null, h('strong', null, v.modelo), h('span', null, [v.marca, v.color].filter(Boolean).join(' · '))))),
    h('td', { class: 'cen', 'data-etq': 'Talle' }, h('strong', null, v.talle)),
    h('td', { class: 'der num', 'data-etq': 'Stock' }, num(v.fisico)),
    h('td', { class: 'der num', 'data-etq': 'Reservado', 'data-movil': v.reservado ? null : 'ocultar' }, num(v.reservado)),
    h('td', { class: 'der num', 'data-etq': 'Disponible' }, h('strong', null, num(v.disponible))),
    h('td', { class: 'der num', 'data-etq': 'Mínimo' }, num(v.stock_minimo)),
    h('td', null, v.activo ? chipEstado(v.estado) : h('span', { class: 'chip' }, 'Inactivo')));

  const mas = () => {
    const frag = document.createDocumentFragment();
    lista.slice(hechos, hechos + 80).forEach(v => frag.appendChild(fila(v)));
    hechos = Math.min(lista.length, hechos + 80);
    cuerpo.appendChild(frag);
  };
  new IntersectionObserver(e => { if (e[0].isIntersecting && hechos < lista.length) mas(); }, { rootMargin: '1500px' }).observe(centinela);

  const aplicar = () => {
    const q = normal(buscar.value).split(/\s+/).filter(Boolean), e = est.value;
    lista = filas.filter(v =>
      (e === 'inactivos' ? !v.activo : v.activo) &&
      (!cat.value || String(v.categoria_id) === cat.value) &&
      (!e || e === 'inactivos' || (e === 'alerta' ? v.stock_minimo > 0 && v.disponible < v.stock_minimo : v.estado === e)) &&
      q.every(w => normal(`${v.codigo} ${v.modelo} ${v.marca || ''} ${v.color} talle ${v.talle} ${v.talle_eur || ''} ${v.talle_br || ''}`).includes(w)));
    vaciar(cuerpo); hechos = 0; mas();
    const pares = lista.filter(v => v.unidad === 'par').reduce((a, v) => a + v.disponible, 0);
    const uds = lista.filter(v => v.unidad === 'unidad').reduce((a, v) => a + v.disponible, 0);
    resumen.textContent = `${num(lista.length)} talles · ${num(pares)} pares y ${num(uds)} unidades disponibles`;
  };
  let espera;
  buscar.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(aplicar, 120); });
  cat.addEventListener('change', aplicar); est.addEventListener('change', aplicar);
  aplicar();

  const entrada = puede('compras') ? h('a', { class: 'btn btn-verde', href: '#/compras/nueva' }, icono('inventario'), 'Registrar entrada') : null;
  return h('div', { 'data-titulo': 'Inventario' },
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Existencias por talle'), h('div', { class: 'sub' }, resumen)),
      h('div', { class: 'acciones' }, entrada)),
    filas.length ? [
      h('div', { class: 'filtros' }, h('div', { class: 'input-ico' }, icono('buscar'), buscar), cat, est),
      h('div', { class: 'tarjeta' }, h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' },
        h('thead', null, h('tr', null, h('th', null, 'Código'), h('th', null, 'Producto'), h('th', { class: 'cen' }, 'Talle'),
          h('th', { class: 'der' }, 'Stock'), h('th', { class: 'der' }, 'Reservado'), h('th', { class: 'der' }, 'Disponible'),
          h('th', { class: 'der' }, 'Mínimo'), h('th', null, 'Estado'))),
        cuerpo))),
      centinela] : vacio('Todavía no hay talles cargados', 'Primero cargá los productos en el catálogo. Después registrá una entrada para sumar el stock.',
        puede('mercaderia') ? h('a', { class: 'btn btn-primario', href: '#/productos/nuevo' }, icono('mas'), 'Nuevo producto') : null));
}
