// Usuarios (solo administrador): permisos de cada persona, activar/desactivar y contraseñas.
// También exporta el cambio de la propia contraseña, que usa cualquier usuario desde su menú.
import { db } from '../api.js';
import { h, icono, fecha, iniciales, vaciar, aviso, ventana, campo, vacio } from '../ui.js';
import { USER_DOMAIN } from '../config.js';

const PERMISOS = [
  ['perm_mercaderia', 'Mercadería', 'Productos, talles, fotos y precios.'],
  ['perm_compras', 'Compras', 'Proveedores y entradas de mercadería.'],
  ['perm_ventas', 'Ventas', 'Reservas, ventas y entregas.'],
  ['perm_cobros', 'Cobros', 'Señas, cuotas y devoluciones.'],
  ['perm_anular', 'Anular', 'Anular operaciones, siempre con motivo.'],
  ['perm_precios', 'Precios y ganancias', 'Cobrar un precio distinto al de lista y ver costos y ganancias.'],
];
// Perfiles del documento de requisitos: el tío lleva la mercadería, la mamá los pedidos
// a proveedores, y los dos cobran y pueden anular.
const SUGERIDOS = [
  ['Encargado de mercadería', { perm_mercaderia: true, perm_compras: false, perm_ventas: true, perm_cobros: true, perm_anular: true, perm_precios: true }],
  ['Pedidos a proveedores', { perm_mercaderia: false, perm_compras: true, perm_ventas: true, perm_cobros: true, perm_anular: true, perm_precios: true }],
  ['Vendedor o vendedora', { perm_mercaderia: false, perm_compras: false, perm_ventas: true, perm_cobros: true, perm_anular: false, perm_precios: false }],
  ['Solo consulta', { perm_mercaderia: false, perm_compras: false, perm_ventas: false, perm_cobros: false, perm_anular: false, perm_precios: false }],
];

function inputClave(attrs) {
  const el = h('input', { class: 'input', type: 'password', minlength: 6, autocomplete: 'new-password', ...attrs });
  const ojo = h('button', {
    class: 'btn-icono', type: 'button', 'aria-label': 'Mostrar contraseña',
    onclick: () => { const ver = el.type === 'password'; el.type = ver ? 'text' : 'password'; ojo.replaceChildren(icono(ver ? 'ojoNo' : 'ojo')); },
  }, icono('ojo'));
  const caja = h('div', { class: 'input-ojo' }, el, ojo);
  caja.input = el;
  return caja;
}

function validarNueva(nueva, repetir) {
  if (nueva.input.value.length < 6) { aviso('La contraseña nueva debe tener al menos 6 caracteres.', 'error'); nueva.input.focus(); return false; }
  if (nueva.input.value !== repetir.input.value) { aviso('Las dos contraseñas nuevas no coinciden.', 'error'); repetir.input.focus(); return false; }
  return true;
}

export function cambiarMiClave() {
  const actual = inputClave({ autocomplete: 'current-password' });
  const nueva = inputClave(), repetir = inputClave();
  return ventana({
    titulo: 'Cambiar mi contraseña', ancho: 460,
    cuerpo: [campo('Contraseña actual', actual), campo('Contraseña nueva', nueva, 'Al menos 6 caracteres.'), campo('Repetí la contraseña nueva', repetir)],
    acciones: [{ texto: 'Cancelar', valor: false }, {
      texto: 'Guardar', clase: 'btn-primario',
      accion: async () => {
        if (!actual.input.value) { aviso('Escribí tu contraseña actual.', 'error'); actual.input.focus(); return false; }
        if (!validarNueva(nueva, repetir)) return false;
        await db.rpc('cambiar_mi_clave', { actual: actual.input.value, nueva: nueva.input.value });
        aviso('Listo, tu contraseña cambió. Usala la próxima vez que ingreses.');
        return true;
      },
    }],
  });
}

function blanquearClave(p) {
  const nueva = inputClave(), repetir = inputClave();
  return ventana({
    titulo: `Contraseña de ${p.nombre}`, ancho: 460,
    cuerpo: [h('p', null, `Sirve cuando ${p.nombre} se olvidó la contraseña. Después pasale la nueva en persona.`),
      campo('Contraseña nueva', nueva, 'Al menos 6 caracteres.'), campo('Repetí la contraseña nueva', repetir)],
    acciones: [{ texto: 'Cancelar', valor: false }, {
      texto: 'Cambiar contraseña', clase: 'btn-primario',
      accion: async () => {
        if (!validarNueva(nueva, repetir)) return false;
        await db.rpc('admin_cambiar_clave', { id: p.id, clave: nueva.input.value });
        aviso(`Contraseña de ${p.nombre} cambiada.`);
        return true;
      },
    }],
  });
}

function editar(p, yo, locales) {
  const esYo = p.id === yo.id;
  const nombre = h('input', { class: 'input', value: p.nombre, maxlength: 60 });
  const localEl = locales.length > 1 ? h('select', { class: 'select' }, h('option', { value: '' }, 'Sin local fijo (arranca en el central)'),
    locales.map(l => h('option', { value: String(l.id), selected: l.id === p.local_id }, l.nombre))) : null;
  const casillas = {};
  const casilla = (clave, titulo, ayuda, attrs = {}) => {
    const c = h('input', { type: 'checkbox', checked: !!p[clave], ...attrs });
    casillas[clave] = c;
    return h('label', { class: 'casilla' }, c, h('span', null, titulo, h('small', null, ayuda)));
  };
  const admin = casilla('es_admin', 'Administrador', 'Todo lo anterior y la gestión de usuarios.', { disabled: esYo });
  const activo = casilla('activo', 'Activo', 'Puede ingresar al sistema. Desactivar no borra su historial.', { disabled: esYo });
  // (Precios y ganancias aparece cuando la base ya tiene la etapa de ventas)
  const lista = h('div', { class: 'lista-permisos' }, PERMISOS.filter(([k]) => k in p).map(([k, t, a]) => casilla(k, t, a)), admin);
  const refrescar = () => lista.classList.toggle('todo', casillas.es_admin.checked);
  casillas.es_admin.addEventListener('change', refrescar); refrescar();

  return ventana({
    titulo: `Editar a ${p.nombre}`, ancho: 560,
    cuerpo: [
      localEl ? h('div', { class: 'form-grid' }, campo('Nombre', nombre), campo('Local habitual', localEl, 'La app arranca mostrando este local.')) : campo('Nombre', nombre),
      h('div', { class: 'campo-etq', style: { marginBottom: '10px' } }, 'Perfil sugerido'),
      h('div', { class: 'opciones' }, SUGERIDOS.map(([t, v]) => h('button', {
        type: 'button', class: 'btn btn-chico',
        onclick: () => { for (const [k, on] of Object.entries(v)) if (casillas[k]) casillas[k].checked = on; if (!esYo) casillas.es_admin.checked = false; refrescar(); },
      }, t))),
      h('div', { class: 'campo-etq', style: { marginBottom: '10px' } }, 'Permisos'), lista,
      h('div', { class: 'lista-permisos' }, activo),
      esYo ? h('div', { class: 'nota' }, icono('info'), h('div', null, 'Es tu propio usuario: no podés quitarte el acceso de administrador ni desactivarte.')) : null,
    ],
    acciones: [{ texto: 'Cancelar', valor: null }, {
      texto: 'Guardar', clase: 'btn-primario',
      accion: async () => {
        if (!nombre.value.trim()) { aviso('Escribí el nombre.', 'error'); nombre.focus(); return false; }
        const cambios = { id: p.id, nombre: nombre.value.trim() };
        if (localEl) cambios.local_id = localEl.value ? Number(localEl.value) : null;
        for (const [k, c] of Object.entries(casillas)) cambios[k] = c.checked;
        return db.rpc('admin_guardar_perfil', cambios);
      },
    }],
  });
}

function chipsPermisos(p) {
  if (p.es_admin) return [h('span', { class: 'chip chip-oscuro chip-chico' }, 'Administrador')];
  const l = PERMISOS.filter(([k]) => p[k]).map(([, t]) => h('span', { class: 'chip chip-ok chip-chico' }, t));
  return l.length ? l : [h('span', { class: 'chip chip-chico' }, 'Solo consulta')];
}

export default async function usuarios({ perfil, locales }) {
  const nombreLocal = id => locales.find(l => l.id === id)?.nombre;
  const cuerpo = h('div');
  async function cargar() {
    const filas = await db.select('perfiles', { order: 'creado_en.asc' });
    vaciar(cuerpo).appendChild(filas.length ? h('div', { class: 'tarjeta', style: { marginBottom: '20px' } },
      h('div', { class: 'tabla-env' }, h('table', { class: 'tabla tabla-movil' },
        h('thead', null, h('tr', null, h('th', null, 'Persona'), h('th', null, 'Permisos'), h('th', null, 'Estado'), h('th', null, 'Alta'), h('th', null, ''))),
        h('tbody', null, filas.map(p => h('tr', { class: p.activo ? '' : 'inactivo' },
          h('td', { 'data-movil': 'ancho' }, h('div', { class: 'persona' }, h('span', { class: 'avatar avatar-chico' }, iniciales(p.nombre)),
            h('div', null, h('strong', null, p.nombre, p.id === perfil.id ? h('span', { class: 'tenue' }, ' (vos)') : null),
              h('span', null, `@${p.usuario}${locales.length > 1 && p.local_id ? ` · ${nombreLocal(p.local_id)}` : ''}`)))),
          h('td', { 'data-movil': 'ancho' }, h('div', { class: 'permisos' }, chipsPermisos(p))),
          h('td', null, p.activo ? h('span', { class: 'chip chip-ok' }, 'Activo') : h('span', { class: 'chip chip-peligro' }, 'Desactivado')),
          h('td', { class: 'num', 'data-etq': 'Alta' }, fecha(p.creado_en)),
          h('td', { class: 'der', 'data-movil': 'ancho' }, h('div', { class: 'acciones-fila' },
            h('button', { class: 'btn btn-chico', type: 'button', onclick: async () => {
              const r = await editar(p, perfil, locales);
              if (!r) return;
              if (r.id === perfil.id) perfil.nombre = r.nombre;
              aviso(`Permisos de ${r.nombre} guardados.`); cargar();
            } }, icono('editar'), 'Editar'),
            h('button', { class: 'btn btn-chico', type: 'button', onclick: () => blanquearClave(p) }, icono('escudo'), 'Contraseña')))))))))
      : vacio('Sin usuarios', 'Creá el primero en Supabase como se explica abajo.'));
  }
  await cargar();

  const ejemplo = `carlos@${USER_DOMAIN}`;
  return h('div', { 'data-titulo': 'Usuarios' },
    h('div', { class: 'cab' }, h('div', null, h('h1', null, 'Usuarios'), h('div', { class: 'sub' }, 'Quién entra al sistema y qué puede hacer cada uno.')),
      h('div', { class: 'acciones' }, h('button', { class: 'btn', type: 'button', onclick: async e => { const b = e.currentTarget; b.disabled = true; try { await cargar(); } finally { b.disabled = false; } } }, 'Actualizar'))),
    cuerpo,
    h('div', { class: 'tarjeta tarjeta-pad' }, h('h2', { style: { marginBottom: '14px' } }, 'Agregar una persona'),
      h('ol', { class: 'pasos' },
        h('li', null, 'Entrá a supabase.com, abrí el proyecto ', h('strong', null, 'fb-store'), ' y andá a ', h('strong', null, 'Authentication → Users'), '.'),
        h('li', null, 'Tocá ', h('strong', null, 'Add user → Create new user'), '.'),
        h('li', null, 'En Email poné el usuario con el que va a ingresar seguido de ', h('strong', { class: 'codigo' }, `@${USER_DOMAIN}`), ' (por ejemplo ', h('strong', { class: 'codigo' }, ejemplo), '). Sin espacios ni tildes.'),
        h('li', null, 'Escribí una contraseña de al menos 6 caracteres, dejá marcado ', h('strong', null, 'Auto Confirm User'), ' y tocá ', h('strong', null, 'Create user'), '.'),
        h('li', null, 'Volvé acá y tocá ', h('strong', null, 'Actualizar'), ': la persona aparece como "Solo consulta". Tocá ', h('strong', null, 'Editar'), ' para darle sus permisos.')),
      h('div', { class: 'nota' }, icono('info'), h('div', null, 'Para que alguien deje de entrar, editalo y desmarcá "Activo". Su historial de ventas, entradas y anulaciones se conserva.'))));
}
