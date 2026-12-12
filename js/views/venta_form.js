// Nueva venta: de mostrador (el cliente se la lleva ahora) o reserva (queda apartada hasta que la retira).
// Se cobra en el momento (seña o todo) y, si queda saldo, se arma el plan de pago.
import { db, fotos } from '../api.js';
import { h, icono, gs, num, uuid, normal, aviso, vaciar, campo, inputGs, segmento, nVenta, MEDIOS, destacar, cuando } from '../ui.js';
import * as sr from '../sinred.js';
import { selectorCliente, editorPlan } from '../ventas_comun.js';
import { textoCodigo, esCodigo, esDeClave } from '../codigos.js';

export default async function ventaForm({ query, ir, puede, locales, local, perfil, nombreLocal, escaner, alSalir }) {
  const [todas, clientes] = await Promise.all([
    db.todos('v_inventario', { order: 'categoria_id.asc,modelo.asc,color.asc,orden.asc' }),
    db.todos('v_clientes', { order: 'nombre.asc' }),
  ]);
  const variantes = todas.filter(v => v.activo);
  const id = uuid();                                  // el mismo id en cada reintento: la venta no se duplica
  const varios = locales.length > 1;
  const central = locales.find(l => l.es_central)?.id ?? locales[0]?.id ?? 1;
  let lugar = local || perfil.local_id || central;
  const hay = v => varios ? (v.por_local?.find(x => x.local_id === lugar)?.disponible || 0) : v.disponible;
  const precios = puede('precios'), cobra = puede('cobros');
  const items = [];                                   // { v, cantidad, precio, motivo }
  const mini = r => h('div', { class: 'mini' }, r ? h('img', { src: fotos.url(r, true), alt: '', loading: 'lazy' }) : icono('imagen'));

  // ---- local
  const selLocal = varios ? h('select', { class: 'select', 'aria-label': 'Local' },
    locales.map(l => h('option', { value: String(l.id), selected: l.id === lugar }, l.nombre))) : null;
  selLocal?.addEventListener('change', () => {
    lugar = Number(selLocal.value);
    for (let i = items.length - 1; i >= 0; i--) if (hay(items[i].v) <= 0) items.splice(i, 1);
    filtrar(); pintarItems();
  });

  // ---- buscador (solo lo que hay en el local)
  const buscar = h('input', { class: 'input', type: 'search', placeholder: 'Buscá por código, modelo, color o talle y tocá para agregar', autocomplete: 'off' });
  const resultados = h('div', { class: 'resultados', hidden: true });
  let encontrados = [], foco = 0, ocultar;
  const pintarResultados = () => {
    vaciar(resultados);
    resultados.hidden = !encontrados.length;
    encontrados.forEach((v, i) => resultados.appendChild(h('button', {
      type: 'button', class: i === foco ? 'foco' : '', onmousedown: e => e.preventDefault(), onclick: () => agregar(v),
    }, mini(v.foto), h('div', { style: { flex: 1, minWidth: 0 } }, h('strong', null, `${v.modelo} · Talle ${v.talle}`),
      h('div', { class: 'tenue' }, `${v.color} · `, h('span', { class: 'codigo' }, v.codigo))),
      h('div', { class: 'der' }, h('strong', { class: 'num' }, gs(v.precio)), h('div', { class: 'tenue num' }, `Hay ${num(hay(v))}`)))));
  };
  function filtrar() {
    const texto = normal(buscar.value).trim(), q = texto.split(/\s+/).filter(Boolean);
    encontrados = q.length ? variantes.filter(v => hay(v) > 0 &&
      q.every(w => normal(`${textoCodigo(v.codigo)} ${v.modelo} ${v.marca || ''} ${v.color} talle ${v.talle} ${v.categoria}`).includes(w))) : [];
    encontrados.sort((a, b) => esCodigo(b.codigo, texto) - esCodigo(a.codigo, texto));
    encontrados = encontrados.slice(0, 12);
    foco = 0; pintarResultados();
  }
  buscar.addEventListener('input', () => { clearTimeout(ocultar); filtrar(); });
  buscar.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { foco = Math.min(encontrados.length - 1, foco + 1); pintarResultados(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { foco = Math.max(0, foco - 1); pintarResultados(); e.preventDefault(); }
    if (e.key === 'Enter') { e.preventDefault(); if (encontrados[foco]) agregar(encontrados[foco]); }
    if (e.key === 'Escape') { encontrados = []; pintarResultados(); }
  });
  buscar.addEventListener('blur', () => { ocultar = setTimeout(() => { if (document.activeElement !== buscar) resultados.hidden = true; }, 150); });
  buscar.addEventListener('focus', () => { clearTimeout(ocultar); if (encontrados.length) resultados.hidden = false; });

  // ---- artículos
  const cuerpo = h('tbody');
  const total = () => items.reduce((a, i) => a + (i.cantidad || 0) * (i.precio ?? 0), 0);
  const totalLista = () => items.reduce((a, i) => a + (i.cantidad || 0) * i.v.precio, 0);
  function agregar(v, cantidad = 1, escaneado = false) {
    let it = items.find(x => x.v.id === v.id);
    if (it) it.cantidad = Math.min(hay(v), it.cantidad + cantidad);
    else items.push(it = { v, cantidad: Math.min(cantidad, hay(v)), precio: v.precio, motivo: '' });
    buscar.value = ''; encontrados = []; pintarResultados(); pintarItems();
    const fila = cuerpo.querySelector(`[data-id="${v.id}"]`);
    if (escaneado) { document.activeElement?.blur(); destacar(fila); }   // el próximo escaneo no cae en un campo
    else setTimeout(() => fila?.querySelector('.input-cant')?.select(), 0);
  }
  // lo que lee el lector se suma a la venta
  escaner(({ clave }) => {
    const v = variantes.find(x => esDeClave(x.codigo, clave));
    if (!v) return aviso(`No hay ningún producto activo con el código ${clave}.`, 'error');
    const ya = items.find(x => x.v.id === v.id)?.cantidad || 0;
    if (hay(v) <= ya) return aviso(ya ? `De ${v.modelo} talle ${v.talle} hay ${num(hay(v))} y ya están todos en la venta.`
      : `No hay ${v.modelo} talle ${v.talle} disponible${varios ? ` en ${nombreLocal(lugar)}` : ''}.`, 'error');
    agregar(v, 1, true);
  });
  function pintarItems() {
    vaciar(cuerpo).append(...items.flatMap(it => {
      const max = hay(it.v);
      const subtotal = h('strong', { class: 'num' }, gs(it.cantidad * it.precio));
      const lista = h('div', { class: 'precio-lista' });
      const motivo = h('input', { class: 'input input-chico', placeholder: `Motivo del precio de ${it.v.modelo} (opcional)`, maxlength: 200, value: it.motivo,
        'aria-label': `Motivo del precio de ${it.v.codigo}`, oninput: e => { it.motivo = e.target.value; } });
      const filaMotivo = h('tr', { class: 'fila-motivo' }, h('td', { colspan: 5, 'data-movil': 'ancho' }, motivo));
      const pintarPrecio = () => {
        const distinto = it.precio !== it.v.precio;
        lista.textContent = distinto ? `Lista ${gs(it.v.precio)}` : '';
        lista.hidden = !distinto; filaMotivo.hidden = !distinto;
        subtotal.textContent = gs(it.cantidad * (it.precio ?? 0));
      };
      const cant = h('input', { class: 'input input-cant', type: 'number', min: 0, max, inputmode: 'numeric', value: it.cantidad, 'aria-label': `Cantidad de ${it.v.codigo}`,
        oninput: e => { it.cantidad = Math.max(0, parseInt(e.target.value, 10) || 0); fila.classList.toggle('excede', it.cantidad > max); pintarPrecio(); pintarResumen(); },
        onchange: () => pintarPlan() });
      let celdaPrecio;
      if (precios) {
        const precio = inputGs(it.precio, { class: 'input input-precio', 'aria-label': `Precio de ${it.v.codigo}` });
        precio.addEventListener('input', () => { it.precio = precio.valorGs() ?? 0; pintarPrecio(); pintarResumen(); });
        precio.addEventListener('change', () => pintarPlan());
        celdaPrecio = h('div', { class: 'celda-precio' }, precio, lista);
      } else {
        celdaPrecio = h('strong', { class: 'num' }, gs(it.precio));
      }
      const fila = h('tr', { 'data-id': it.v.id, class: it.cantidad > max ? 'excede' : '' },
        h('td', { 'data-movil': 'ancho' }, h('div', { class: 'prod' }, mini(it.v.foto),
          h('div', null, h('strong', null, it.v.modelo), h('span', null, `${it.v.color} · `, h('span', { class: 'codigo' }, it.v.codigo)),
            h('span', { class: 'talle-hay' }, h('b', null, `Talle ${it.v.talle}`), ` · hay ${num(max)}`)))),
        h('td', { class: 'der', 'data-etq': 'Cantidad' }, cant),
        h('td', { class: 'der', 'data-etq': 'Precio' }, celdaPrecio),
        h('td', { class: 'der', 'data-etq': 'Subtotal' }, subtotal),
        h('td', { class: 'der' }, h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Quitar', onclick: () => { items.splice(items.indexOf(it), 1); pintarItems(); } }, icono('borrar'))));
      pintarPrecio();
      return [fila, filaMotivo];
    }));
    tabla.hidden = !items.length; sinItems.hidden = !!items.length;
    pintarResumen(); pintarPlan();
  }
  const tabla = h('div', { class: 'tabla-env', hidden: true }, h('table', { class: 'tabla tabla-movil tabla-venta' },
    h('thead', null, h('tr', null, h('th', null, 'Artículo'), h('th', { class: 'der' }, 'Cant.'), h('th', { class: 'der' }, 'Precio'),
      h('th', { class: 'der' }, 'Subtotal'), h('th', null, ''))),
    cuerpo));
  const sinItems = h('div', { class: 'tarjeta-pad tenue' }, 'Buscá lo que se lleva el cliente. También podés escanear el código.');

  // ---- cliente y entrega
  const desdeCliente = clientes.find(c => c.id === query.get('cliente')) || null;
  const cliente = selectorCliente(clientes, { inicial: desdeCliente, alCambiar: () => { pintarResumen(); pintarPlan(); } });
  const entrega = segmento([['ahora', 'Se lleva ahora', 'check'], ['reserva', 'Reservar', 'reloj']], 'ahora', () => { pintarResumen(); pintarPlan(); });
  const ayudaEntrega = h('small', { class: 'campo-ayuda' });

  // ---- cobro
  const pagos = [];                                   // { monto (input), medio (select) }
  let pagoTocado = false;                             // hasta que se toque el monto, en una venta de mostrador se cobra el total
  const listaPagos = h('div', { class: 'lista-pagos' });
  const cobrado = () => pagos.reduce((a, p) => a + (p.monto.valorGs() || 0), 0);
  function filaPago(medioInicial = 'efectivo') {
    const p = { monto: inputGs(null, { placeholder: 'Monto', 'aria-label': 'Monto cobrado' }),
                medio: h('select', { class: 'select', 'aria-label': 'Medio de pago' }, Object.entries(MEDIOS).map(([v, t]) => h('option', { value: v, selected: v === medioInicial }, t))) };
    p.monto.addEventListener('input', () => { pagoTocado = true; pintarResumen(); });
    p.monto.addEventListener('change', pintarPlan);
    p.el = h('div', { class: 'fila-pago' }, p.monto, p.medio,
      h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Quitar medio', onclick: () => { pagos.splice(pagos.indexOf(p), 1); p.el.remove(); pintarResumen(); pintarPlan(); } }, icono('borrar')));
    pagos.push(p); listaPagos.appendChild(p.el);
    return p;
  }
  if (cobra) filaPago();
  const autoCobro = () => {
    if (!cobra || pagoTocado || !pagos[0]) return;
    const t = total();
    pagos[0].monto.value = entrega.valor() === 'ahora' && t > 0 ? num(t) : '';
  };
  const todoBtn = h('button', { class: 'btn btn-chico', type: 'button', onclick: () => {
    const resto = total() - pagos.slice(1).reduce((a, p) => a + (p.monto.valorGs() || 0), 0);
    pagos[0].monto.value = resto > 0 ? num(resto) : ''; pintarResumen(); pintarPlan();
  } }, 'Cobra todo');

  // ---- resumen y plan
  const resumen = h('div', { class: 'resumen-venta' });
  const avisoSaldo = h('div', { class: 'nota nota-alerta', hidden: true });
  const conPlan = h('input', { type: 'checkbox' });
  const casillaPlan = h('label', { class: 'casilla', hidden: true }, conPlan, 'Armar plan de cuotas para el saldo');
  conPlan.addEventListener('change', () => pintarPlan());
  const cajaPlan = h('div');
  let editor = null, saldoPlan = null;
  const saldo = () => total() - cobrado();
  function pintarResumen() {
    autoCobro();
    const t = total(), c = cobrado(), s = t - c, d = totalLista() - t;
    vaciar(resumen).append(...[
      d > 0 ? h('div', { class: 'total-fila' }, h('span', null, 'Descuento'), h('strong', { class: 'num' }, `− ${gs(d)}`)) : null,
      h('div', { class: 'total-fila total' }, h('span', null, 'Total'), h('strong', { class: 'num' }, gs(t))),
      cobra ? h('div', { class: 'total-fila' }, h('span', null, 'Cobra ahora'), h('strong', { class: 'num' }, gs(c))) : null,
      h('div', { class: `total-fila ${s > 0 ? 'saldo' : ''}` }, h('span', null, s > 0 ? 'Queda debiendo' : s < 0 ? 'Cobrás de más' : 'Saldo'), h('strong', { class: 'num' }, gs(Math.abs(s)))),
    ].filter(Boolean));
    const ahora = entrega.valor() === 'ahora';
    ayudaEntrega.textContent = ahora ? 'Sale del stock ahora.' : 'Queda apartada: nadie la puede vender hasta que se entregue o se cancele.';
    let msg = '';
    if (s > 0 && ahora && !cliente.valor()) msg = 'Para que quede debiendo, elegí o cargá el cliente.';
    if (!ahora && !cliente.valor()) msg = 'Para reservar, elegí o cargá el cliente.';
    if (s < 0) msg = 'Lo cobrado supera el total.';
    avisoSaldo.hidden = !msg; vaciar(avisoSaldo).append(icono('alerta'), h('div', null, msg));
    enviarBtn.replaceChildren(icono(ahora ? 'ventas' : 'reloj'), ahora ? 'Registrar venta' : 'Registrar reserva');
  }
  function pintarPlan() {
    const s = saldo(), ahora = entrega.valor() === 'ahora';
    const mostrar = s > 0 && !!cliente.valor() && (ahora || conPlan.checked);
    casillaPlan.hidden = !(s > 0 && !ahora && cliente.valor());
    if (!mostrar) { vaciar(cajaPlan); editor = null; saldoPlan = null; return; }
    if (editor && saldoPlan === s) return;
    const previo = editor ? { plan_frecuencia: editor.valor().frecuencia } : null;
    editor = editorPlan(s, previo); saldoPlan = s;
    vaciar(cajaPlan).append(h('h3', { class: 'sub-titulo' }, ahora ? 'Cómo paga el saldo' : 'Plan de cuotas'), editor);
  }

  // ---- precarga desde la ficha de un producto
  if (query.get('v')) { const v = variantes.find(x => x.id === query.get('v')); if (v && hay(v) > 0) items.push({ v, cantidad: 1, precio: v.precio, motivo: '' }); }
  if (query.get('color')) variantes.filter(v => v.color_id === query.get('color') && hay(v) > 0)
    .forEach(v => items.push({ v, cantidad: 0, precio: v.precio, motivo: '' }));

  const nota = h('textarea', { class: 'input', placeholder: 'Opcional: para cuándo, quién lo retira…', maxlength: 400 });
  const enviarBtn = h('button', { class: 'btn btn-primario', type: 'submit' });

  async function guardar(e) {
    e.preventDefault();
    const validos = items.filter(i => i.cantidad > 0);
    if (!validos.length) return aviso('Agregá al menos un artículo con cantidad mayor a cero.', 'error');
    const excede = validos.find(i => i.cantidad > hay(i.v));
    if (excede) return aviso(`De ${excede.v.codigo} hay ${num(hay(excede.v))}${varios ? ` en ${nombreLocal(lugar)}` : ''}.`, 'error');
    const ahora = entrega.valor() === 'ahora', s = saldo();
    if (s < 0) return aviso(`Lo cobrado (${gs(cobrado())}) supera el total (${gs(total())}).`, 'error');
    if (!cliente.valor() && (!ahora || s > 0)) {
      aviso(ahora ? 'Queda debiendo: elegí o cargá el cliente.' : 'Para reservar, elegí o cargá el cliente.', 'error');
      return cliente.querySelector('input')?.focus();
    }
    if (editor) { const err = editor.error(); if (err) return aviso(err, 'error'); }
    enviarBtn.disabled = true; enviarBtn.textContent = 'Registrando…';
    try {
      // sin internet queda en el equipo (solo en la caja del local) y se sube sola al volver la conexión
      const r = await db.rpc('crear_venta', {
        id, local_id: lugar, cliente_id: cliente.valor()?.id || null, entregar: ahora, nota: nota.value,
        items: validos.map(i => ({ variante_id: i.v.id, cantidad: i.cantidad,
          ...(precios && i.precio !== i.v.precio ? { precio: i.precio, motivo_precio: i.motivo } : {}) })),
        pagos: pagos.filter(p => p.monto.valorGs()).map(p => ({ monto: p.monto.valorGs(), medio: p.medio.value })),
        plan: editor ? editor.valor() : null,
      }, { sinRed: { resumen: sr.resumenVenta(validos, total(), cliente.valor(), ahora), local_id: lugar, caja: true, total: total() } });
      if (r.pendiente) {
        aviso(`Sin internet: ${ahora ? 'la venta' : 'la reserva'} quedó guardada en este equipo${s > 0 ? ` (queda debiendo ${gs(s)})` : ''}. Se sube sola cuando vuelva la conexión y ahí recibe su número.`);
        return ir('/ventas');
      }
      aviso(`${nVenta(r.numero)} registrada${r.debe > 0 ? `: queda debiendo ${gs(r.debe)}` : r.estado === 'entregada' ? ' y pagada' : ''}.`);
      ir('/ventas/' + id);
    } catch (x) {
      aviso(x.message, 'error');
      enviarBtn.disabled = false; pintarResumen();
    }
  }

  // sin internet vende solo la caja del local: se avisa antes de cargar todo
  const notaRed = h('div');
  const pintarRed = e => {
    vaciar(notaRed);
    if (e.enLinea) return;
    const c = sr.cajaDe(lugar), mia = sr.soyCaja(lugar);
    const copia = sr.ultimaCopia();
    notaRed.append(h('div', { class: `nota ${mia ? '' : 'nota-alerta'}`, style: { marginBottom: '20px' } }, icono(mia ? 'info' : 'alerta'), h('div', null,
      !sr.hay006() ? 'Sin internet todavía no se puede guardar la venta: falta actualizar la base de datos (script 006). Esperá a que vuelva la conexión.'
        : mia ? `Sin internet: la venta queda guardada en este equipo y se sube sola cuando vuelva la conexión.${copia ? ` El stock es el guardado ${cuando(copia)}.` : ''}`
        : c?.caja_equipo ? `Sin internet, en ${c.nombre} vende solo la caja (${c.caja_nombre || 'otro equipo'}). Desde acá no se puede registrar hasta que vuelva la conexión.`
        : `Sin internet no se puede vender en ${c?.nombre || 'este local'}: todavía no se eligió su caja (con internet, en Más → Sin internet).`)));
  };
  selLocal?.addEventListener('change', () => pintarRed(sr.estadoActual()));
  alSalir(sr.alCambiar(pintarRed));

  pintarItems();
  return h('form', { 'data-titulo': 'Nueva venta', onsubmit: guardar, novalidate: true },
    h('div', { class: 'miga' }, h('a', { href: '#/ventas' }, 'Ventas'), '/', h('span', null, 'Nueva venta')),
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Nueva venta'),
      h('div', { class: 'sub' }, varios ? `Sale del stock de ${nombreLocal(lugar)}.` : 'Elegí lo que se lleva, el cliente y cómo paga.')),
      selLocal ? h('div', { class: 'acciones' }, campo('Local', selLocal)) : null),
    notaRed,
    h('div', { class: 'venta-grid' },
      h('div', { class: 'tarjeta venta-items' },
        h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Lo que se lleva')),
        h('div', { class: 'tarjeta-pad buscador', style: { paddingBottom: '0' } }, h('div', { class: 'input-ico' }, icono('buscar'), buscar), resultados),
        tabla, sinItems),
      h('div', { class: 'venta-lado' },
        h('div', { class: 'tarjeta tarjeta-pad' }, h('h2', { class: 'sub-titulo' }, 'Cliente'), cliente),
        h('div', { class: 'tarjeta tarjeta-pad' }, h('h2', { class: 'sub-titulo' }, 'Entrega'), entrega, ayudaEntrega),
        h('div', { class: 'tarjeta' },
          cobra ? h('div', { class: 'tarjeta-pad', style: { paddingBottom: '8px' } },
            h('div', { class: 'cab-chica' }, h('h2', { class: 'sub-titulo' }, 'Cobro'), todoBtn),
            listaPagos,
            h('button', { class: 'btn btn-chico', type: 'button', onclick: () => { filaPago('transferencia'); } }, icono('mas'), 'Otro medio de pago'))
            : h('div', { class: 'tarjeta-pad tenue' }, 'Tu usuario no cobra: el cobro lo registra otra persona desde la venta.'),
          resumen,
          h('div', { class: 'tarjeta-pad', style: { paddingTop: '8px' } }, avisoSaldo, casillaPlan, cajaPlan)),
        h('div', { class: 'tarjeta tarjeta-pad' }, campo('Nota', nota)))),
    h('div', { class: 'barra-guardar' }, h('a', { class: 'btn', href: '#/ventas' }, 'Cancelar'), enviarBtn));
}
