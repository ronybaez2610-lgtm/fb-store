// Soporte (solo administrador): errores que registró la app en los equipos del local.
// "Copiar informe" arma un texto para pegarlo en el chat con Claude y encontrar la causa.
import { db } from '../api.js';
import { h, icono, num, fechaHora, vaciar, aviso, confirmar, ventana } from '../ui.js';
import { TIENDA, VERSION } from '../config.js';

const esperar = (cond, ms = 15000) => new Promise((ok, mal) => {
  const t0 = Date.now();
  (function mirar() { if (cond()) ok(); else if (Date.now() - t0 > ms) mal(new Error('La pantalla no terminó de cargar.')); else setTimeout(mirar, 100); })();
});

// Recorre el catálogo o el inventario durante 30 s y muestra el resultado (queda guardado acá)
async function probar(ruta, nombre) {
  location.hash = '#' + ruta;
  try {
    await esperar(() => { const v = document.getElementById('vista'); return v && !v.querySelector('.cargando') && v.querySelector('.catalogo, table'); });
    await new Promise(r => setTimeout(r, 800));
    const { probarFluidez } = await import('../fluidez.js');
    const r = await probarFluidez(nombre);
    await ventana({
      titulo: r.aprobado ? 'Fluidez aprobada' : 'Fluidez por debajo del objetivo',
      cuerpo: [
        h('div', { class: `resultado-fluidez ${r.aprobado ? 'ok' : 'mal'}` }, icono(r.aprobado ? 'check' : 'alerta'),
          h('div', null, h('strong', null, `${String(r.porcentaje).replace('.', ',')} % de cuadros perdidos`), h('span', null, 'Objetivo: 5 % o menos'))),
        h('dl', { class: 'lista-datos' },
          h('dt', null, 'Pantalla probada'), h('dd', null, nombre),
          h('dt', null, 'Equipo'), h('dd', null, r.equipo),
          h('dt', null, 'Frecuencia de la pantalla'), h('dd', null, `${r.hz} Hz (medida ${String(r.hz_medida).replace('.', ',')})`),
          h('dt', null, 'Duración'), h('dd', null, `${String(r.segundos).replace('.', ',')} s`),
          h('dt', null, 'Cuadros esperados / perdidos'), h('dd', null, `${num(r.esperados)} / ${num(r.perdidos)}`),
          h('dt', null, 'Pausas visibles'), h('dd', null, r.pausas ? `${num(r.pausas)} (la más larga: ${num(r.pausa_max_ms)} ms)` : 'Ninguna')),
      ],
      acciones: [{ texto: 'Listo', clase: 'btn-primario' }],
    });
  } catch (e) { aviso(e.message, 'error'); }
  location.hash = '#/soporte';
}

export default async function soporte() {
  const cuerpo = h('div');
  let filas = [];

  const pruebasEl = h('div');
  async function cargar() {
    const [errores, perfiles, pruebas] = await Promise.all([
      db.select('errores', { order: 'creado_en.desc', limit: 200 }),
      db.select('perfiles', {}),
      db.select('pruebas_fluidez', { order: 'creado_en.desc', limit: 30 }),
    ]);
    const nombre = Object.fromEntries(perfiles.map(p => [p.id, p.nombre]));
    vaciar(pruebasEl).appendChild(pruebas.length ? h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' },
      h('thead', null, h('tr', null, h('th', null, 'Fecha'), h('th', null, 'Pantalla'), h('th', null, 'Equipo'), h('th', { class: 'der' }, 'Frecuencia'),
        h('th', { class: 'der' }, 'Perdidos'), h('th', { class: 'der' }, 'Pausas'), h('th', null, 'Resultado'))),
      h('tbody', null, pruebas.map(p => h('tr', null,
        h('td', { class: 'num' }, fechaHora(p.creado_en), h('div', { class: 'tenue' }, nombre[p.usuario_id] || '—')),
        h('td', { 'data-etq': 'Pantalla' }, p.pantalla),
        h('td', { 'data-movil': 'ancho' }, h('span', { class: 'tenue' }, p.equipo)),
        h('td', { class: 'der num', 'data-etq': 'Frecuencia' }, `${p.hz} Hz`),
        h('td', { class: 'der num', 'data-etq': 'Perdidos' }, `${String(p.porcentaje).replace('.', ',')} %`),
        h('td', { class: 'der num', 'data-etq': 'Pausas' }, num(p.pausas)),
        h('td', null, p.aprobado ? h('span', { class: 'chip chip-ok' }, 'Aprobada') : h('span', { class: 'chip chip-peligro' }, 'No alcanza')))))))
      : h('p', { class: 'tenue', style: { margin: '0 24px 22px' } }, 'Todavía no se hizo ninguna prueba.'));
    filas = errores.map(e => ({ ...e, quien: nombre[e.usuario_id] || '—' }));
    vaciar(cuerpo).appendChild(filas.length
      ? h('div', { class: 'lista-errores' }, filas.map(e => {
          const det = h('pre', { class: 'error-detalle', hidden: true }, e.detalle || 'Sin más detalle.');
          return h('div', { class: 'error-fila' },
            h('button', { type: 'button', class: 'error-cab', onclick: () => { det.hidden = !det.hidden; } },
              h('span', { class: 'error-ico' }, icono('alerta')),
              h('div', { style: { minWidth: 0, flex: 1 } },
                h('strong', null, e.mensaje),
                h('span', null, `${fechaHora(e.creado_en)} · ${e.quien} · ${e.pantalla || '#/'} · v${e.version || '?'}`),
                h('span', null, e.equipo || '')),
              icono('abajo')),
            det);
        }))
      : h('p', { class: 'tenue', style: { margin: '18px 24px 22px' } }, 'Sin errores registrados. Si algo falla en algún equipo del local, aparece acá con la pantalla, el equipo y la hora.'));
  }
  await cargar();

  const informe = () => [
    `Informe de errores · ${TIENDA.nombre} · app v${VERSION} · generado ${fechaHora(new Date())}`,
    `${filas.length} ${filas.length === 1 ? 'error' : 'errores'} (los más recientes primero)`,
    ...filas.slice(0, 50).map(e => [
      '----------------------------------------',
      `[${fechaHora(e.creado_en)}] ${e.quien} · ${e.pantalla || '#/'} · v${e.version || '?'}`,
      `Equipo: ${e.equipo || '—'}`,
      `Error: ${e.mensaje}`,
      e.detalle || '',
    ].join('\n')),
  ].join('\n');

  async function copiar() {
    const texto = informe();
    try { await navigator.clipboard.writeText(texto); aviso('Informe copiado. Pegalo en el chat para revisarlo.'); }
    catch {
      // sin permiso para el portapapeles: se muestra el texto para copiarlo a mano
      const area = h('textarea', { class: 'input', style: { minHeight: '260px', fontSize: '13px' }, readonly: true }, texto);
      setTimeout(() => area.select(), 60);
      ventana({ titulo: 'Copiá el informe', cuerpo: [h('p', null, 'Seleccioná todo el texto y copialo.'), area], acciones: [{ texto: 'Listo', clase: 'btn-primario' }] });
    }
  }

  async function vaciarRegistro() {
    if (!filas.length) return;
    if (!(await confirmar('¿Vaciar el registro?', 'Se borran todos los errores anotados. Hacelo después de copiar el informe y de revisar los problemas.', 'Vaciar registro', 'btn-peligro'))) return;
    const r = await db.rpc('admin_vaciar_errores');
    aviso(`Registro vacío (${r.borrados} borrados).`);
    await cargar();
  }

  return h('div', { 'data-titulo': 'Soporte' },
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Soporte'),
      h('div', { class: 'sub' }, `Herramientas del administrador técnico · versión instalada ${VERSION}`))),
    h('div', { class: 'tarjeta', style: { marginBottom: '24px' } },
      h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Errores registrados'),
        h('div', { class: 'acciones' },
          h('button', { class: 'btn btn-chico', type: 'button', onclick: vaciarRegistro }, icono('borrar'), 'Vaciar'),
          h('button', { class: 'btn btn-primario btn-chico', type: 'button', onclick: copiar }, icono('check'), 'Copiar informe'))),
      h('p', { class: 'tenue', style: { margin: '14px 24px 4px' } },
        'Lo que falla en los equipos del local queda anotado acá, sin datos de clientes. Tocá un error para ver el detalle; para revisarlo, copiá el informe y pegalo en el chat.'),
      cuerpo),
    h('div', { class: 'tarjeta' },
      h('div', { class: 'tarjeta-cab' }, h('h2', null, 'Prueba de fluidez'),
        h('div', { class: 'acciones' },
          h('button', { class: 'btn btn-chico', type: 'button', onclick: () => probar('/productos', 'Catálogo') }, 'Probar catálogo'),
          h('button', { class: 'btn btn-chico', type: 'button', onclick: () => probar('/inventario', 'Inventario') }, 'Probar inventario'))),
      h('p', { class: 'tenue', style: { margin: '14px 24px 18px' } },
        'Recorre la pantalla con fotos durante 30 segundos y mide los cuadros perdidos a la frecuencia de la pantalla (60, 90 o 120 Hz). ',
        'Hacela en cada equipo del local: el objetivo es perder 5 % o menos y que no haya pausas visibles.'),
      pruebasEl));
}
