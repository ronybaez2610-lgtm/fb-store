// Pantalla de ingreso con usuario y contraseña.
import { ingresar } from '../api.js';
import { h, icono, logo } from '../ui.js';
import { TIENDA } from '../config.js';

export default function ingreso({ mensaje, alIngresar }) {
  const usuario = h('input', { class: 'input', id: 'usuario', name: 'usuario', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', placeholder: 'Ingresá tu usuario', required: true });
  const clave = h('input', { class: 'input', id: 'clave', name: 'clave', type: 'password', autocomplete: 'current-password', placeholder: 'Ingresá tu contraseña', required: true });
  const ojo = h('button', {
    class: 'btn-icono', type: 'button', 'aria-label': 'Mostrar contraseña',
    onclick: () => { const ver = clave.type === 'password'; clave.type = ver ? 'text' : 'password'; ojo.replaceChildren(icono(ver ? 'ojoNo' : 'ojo')); },
  }, icono('ojo'));
  const error = h('div', { class: 'error-caja', role: 'alert', hidden: !mensaje }, icono('alerta'), h('span', null, mensaje || ''));
  const boton = h('button', { class: 'btn btn-primario', type: 'submit' }, 'Ingresar');

  const form = h('form', {
    class: 'ingreso-caja', novalidate: true,
    onsubmit: async e => {
      e.preventDefault();
      if (!usuario.value.trim() || !clave.value) {
        error.hidden = false; error.lastChild.textContent = 'Completá tu usuario y tu contraseña.'; return;
      }
      boton.disabled = true; boton.textContent = 'Ingresando…'; error.hidden = true;
      try { await ingresar(usuario.value, clave.value); alIngresar(); }
      catch (err) {
        error.hidden = false; error.lastChild.textContent = err.message;
        boton.disabled = false; boton.textContent = 'Ingresar'; clave.select();
      }
    },
  },
  h('h2', null, 'Iniciar sesión'),
  h('label', { class: 'campo', for: 'usuario' }, h('span', { class: 'campo-etq' }, 'Usuario'), usuario),
  h('label', { class: 'campo', for: 'clave' }, h('span', { class: 'campo-etq' }, 'Contraseña'), h('div', { class: 'input-ojo' }, clave, ojo)),
  error, boton);

  // foco inicial en "Usuario", salvo que la persona (o el autocompletado) ya esté en otro campo
  setTimeout(() => { if (!form.contains(document.activeElement)) usuario.focus(); }, 50);
  return h('div', { class: 'ingreso' },
    h('section', { class: 'ingreso-marca' }, logo(), h('h1', null, TIENDA.nombre), h('p', null, 'Gestión de stock y ventas')),
    h('section', { class: 'ingreso-form' }, form));
}
