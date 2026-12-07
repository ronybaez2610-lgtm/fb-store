// Inventario: existencias por talle. Con dos locales muestra lo disponible en cada uno, lo que está
// en camino y el total; el estado (para reponer, bajo, sin stock) mira el total.
import { db, fotos } from '../api.js';
import { h, icono, num, normal, chipEstado, vaciar, vacio } from '../ui.js';
import { textoCodigo } from '../codigos.js';

export default async function inventario({ query, puede, ir, locales, local, nombreLocal }) {
  const varios = locales.length > 1;
  const enLocal = (v, id) => v.por_local?.find(x => x.local_id === id) || { fisico: 0, reservado: 0, disponible: 0 };
  const [filas, categorias] = await Promise.all([
    db.todos('v_inventario', { order: 'categoria_id.asc,modelo.asc,color.asc,orden.asc' }),
    db.select('categorias', { order: 'orden.asc' }),
  ]);

  const buscar = h('input', { class: 'input', type: 'search', placeholder: 'Buscar por código, producto, color o talle…', value: query.get('q') || '', 'aria-label': 'Buscar' });
  const cat = h('select', { class: 'select', 'aria-label': 'Categoría' }, h('option', { value: '' }, 'Todas las categorías'),
    categorias.map(c => h('option', { value: String(c.id) }, c.nombre)));
  const est = h('select', { class: 'select', 'aria-label': 'Estado' },
    [['', 'Todos los estados'], ['alerta', 'Para reponer'], ['ok', 'Disponible'], ['bajo', 'Stock bajo'], ['sin_stock', 'Sin stock'], ['inactivos', 'Inactivos']]
      .concat(varios && local ? [['aca', `Con stock en ${nombreLocal(local)}`], ['noaca', `Sin stock en ${nombreLocal(local)}`]] : [])
      .map(([v, t]) => h('option', { value: v, selected: v === (query.get('estado') || '') }, t)));
  const cuerpo = h('tbody');
  const resumen = h('span', { class: 'tenue num' });
  const centinela = h('div', { style: { height: '1px' } });
  let lista = [], hechos = 0;

  const mini = r => h('div', { class: 'mini' }, r ? h('img', { src: fotos.url(r, true), alt: '', loading: 'lazy', decoding: 'async' }) : icono('imagen'));
  const hayEnCamino = filas.some(v => v.en_camino > 0);
  const celdasStock = v => varios
    ? [...locales.map(l => {
        const x = enLocal(v, l.id);
        return h('td', { class: `der num${l.id === local ? ' col-sel' : ''}`, 'data-etq': l.nombre },
          h('strong', null, num(x.disponible)), x.reservado ? h('div', { class: 'tenue' }, `${num(x.reservado)} reserv.`) : null);
      }),
      hayEnCamino ? h('td', { class: 'der num', 'data-etq': 'En camino', 'data-movil': v.en_camino ? null : 'ocultar' }, v.en_camino ? num(v.en_camino) : '—') : null,
      h('td', { class: 'der num', 'data-etq': 'Total' }, h('strong', null, num(v.disponible)))]
    : [h('td', { class: 'der num', 'data-etq': 'Stock' }, num(v.fisico)),
      h('td', { class: 'der num', 'data-etq': 'Reservado', 'data-movil': v.reservado ? null : 'ocultar' }, num(v.reservado)),
      h('td', { class: 'der num', 'data-etq': 'Disponible' }, h('strong', null, num(v.disponible)))];
  const fila = v => h('tr', { class: 'clic', onclick: () => ir(`/productos/${v.modelo_id}?color=${v.color_id}`) },
    h('td', { class: 'codigo', 'data-movil': 'ancho' }, v.codigo),
    h('td', { 'data-movil': 'ancho' }, h('div', { class: 'prod' }, mini(v.foto),
      h('div', null, h('strong', null, v.modelo), h('span', null, [v.marca, v.color].filter(Boolean).join(' · '))))),
    h('td', { class: 'cen', 'data-etq': 'Talle' }, h('strong', null, v.talle)),
    celdasStock(v),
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
      (!e || e === 'inactivos' || (e === 'alerta' ? v.stock_minimo > 0 && v.disponible < v.stock_minimo
        : e === 'aca' ? enLocal(v, local).disponible > 0 : e === 'noaca' ? enLocal(v, local).disponible <= 0 : v.estado === e)) &&
      q.every(w => normal(`${textoCodigo(v.codigo)} ${v.modelo} ${v.marca || ''} ${v.color} talle ${v.talle} ${v.talle_eur || ''} ${v.talle_br || ''}`).includes(w)));
    vaciar(cuerpo); hechos = 0; mas();
    const disp = v => (varios && local ? enLocal(v, local).disponible : v.disponible);
    const pares = lista.filter(v => v.unidad === 'par').reduce((a, v) => a + disp(v), 0);
    const uds = lista.filter(v => v.unidad === 'unidad').reduce((a, v) => a + disp(v), 0);
    resumen.textContent = `${num(lista.length)} talles · ${num(pares)} pares y ${num(uds)} unidades disponibles`
      + (varios ? ` ${local ? `en ${nombreLocal(local)}` : 'entre los locales'}` : '');
  };
  let espera;
  buscar.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(aplicar, 120); });
  cat.addEventListener('change', aplicar); est.addEventListener('change', aplicar);
  aplicar();

  const entrada = puede('compras') ? h('a', { class: 'btn btn-verde', href: '#/compras/nueva' }, icono('inventario'), 'Registrar entrada') : null;
  const enviar = varios && puede('enviar') ? h('a', { class: 'btn', href: '#/envios/nuevo' }, icono('envio'), 'Enviar a otro local') : null;
  return h('div', { 'data-titulo': 'Inventario' },
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Existencias por talle'), h('div', { class: 'sub' }, resumen)),
      h('div', { class: 'acciones' }, filas.length ? h('a', { class: 'btn', href: '#/etiquetas' }, icono('barras'), 'Etiquetas') : null, enviar, entrada)),
    filas.length ? [
      h('div', { class: 'filtros' }, h('div', { class: 'input-ico' }, icono('buscar'), buscar), cat, est),
      h('div', { class: 'tarjeta' }, h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' },
        h('thead', null, h('tr', null, h('th', null, 'Código'), h('th', null, 'Producto'), h('th', { class: 'cen' }, 'Talle'),
          varios
            ? [...locales.map(l => h('th', { class: `der${l.id === local ? ' col-sel' : ''}` }, l.nombre)),
              hayEnCamino ? h('th', { class: 'der' }, 'En camino') : null, h('th', { class: 'der' }, 'Total')]
            : [h('th', { class: 'der' }, 'Stock'), h('th', { class: 'der' }, 'Reservado'), h('th', { class: 'der' }, 'Disponible')],
          h('th', { class: 'der' }, 'Mínimo'), h('th', null, 'Estado'))),
        cuerpo))),
      centinela] : vacio('Todavía no hay talles cargados', 'Primero cargá los productos en el catálogo. Después registrá una entrada para sumar el stock.',
        puede('mercaderia') ? h('a', { class: 'btn btn-primario', href: '#/productos/nuevo' }, icono('mas'), 'Nuevo producto') : null));
}
