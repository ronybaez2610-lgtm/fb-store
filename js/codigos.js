// Códigos de los artículos y lector de códigos de barras USB.
// En la etiqueta el código va sin guiones (BOT-0001-01-40 → BOT00010140): el código de barras sale más corto
// y no depende del idioma del teclado (con el teclado en español, un lector configurado en inglés
// escribe otra cosa en lugar del guion; letras, números y punto salen iguales en los dos).

// Solo letras, números y punto, en mayúsculas.
export const compacto = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9.]/g, '');

// El código del sistema a partir de lo que leyó el lector o escribió alguien, con o sin guiones.
// Todos los códigos son PREFIJO (3 letras) - MODELO (4 dígitos) - COLOR (2 dígitos) - TALLE, así que se rearma.
export function codigoDesdeBarras(s) {
  const m = compacto(s).match(/^([A-Z]{3})(\d{4})(\d{2})([A-Z0-9.]+)$/);
  return m ? `${m[1]}-${m[2]}-${m[3]}-${m[4]}` : null;
}

// Para los buscadores: el código con y sin guiones, así encuentra "bot00010140" y "BOT-0001-01-40".
export const textoCodigo = codigo => `${codigo} ${compacto(codigo)}`;
// ¿Lo que se escribió es justo este código (con o sin guiones)?
export const esCodigo = (codigo, texto) => !!compacto(texto) && compacto(codigo) === compacto(texto);

// ---------------------------------------------------------------- Lector
// El lector escribe como un teclado muy rápido y termina con Enter. Se lo reconoce por la velocidad:
// nadie escribe seis teclas seguidas con menos de 50 ms entre una y otra.
const LARGO_MIN = 6, ENTRE_TECLAS = 50, HASTA_ENTER = 100;

// activo(): si ahora se escucha al lector (por ejemplo, no en la pantalla de ingreso).
export function iniciarLector(alLeer, activo = () => true) {
  let teclas = [], ultima = -1e9, campo = null, antes = '';
  const editable = el => !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit)$/.test(el.type)));
  document.addEventListener('keydown', e => {
    const t = e.timeStamp;
    if (e.key === 'Enter') {
      const lectura = teclas.length >= LARGO_MIN && t - ultima <= HASTA_ENTER ? teclas.join('') : null;
      teclas = [];
      if (!lectura || !activo()) return;
      // que el Enter no envíe un formulario ni lo tome el buscador, y que no quede lo escrito en el campo
      e.preventDefault(); e.stopImmediatePropagation();
      if (campo?.isConnected && campo.value !== antes) { campo.value = antes; campo.dispatchEvent(new Event('input', { bubbles: true })); }
      alLeer(lectura);
      return;
    }
    if (e.key === 'Shift') return;
    // las contraseñas nunca (un gestor de contraseñas también escribe rápido)
    if (e.key.length !== 1 || e.ctrlKey || e.altKey || e.metaKey || e.target?.type === 'password') { teclas = []; return; }
    // en una lista desplegable, una letra elige la opción que empieza así: un escaneo cambiaría el local o
    // el medio de pago sin que nadie lo note. Las listas se eligen con el mouse, el dedo o las flechas.
    if (e.target?.tagName === 'SELECT' && activo()) e.preventDefault();
    if (t - ultima > ENTRE_TECLAS) { teclas = []; campo = editable(e.target) ? e.target : null; antes = campo ? campo.value : ''; }
    teclas.push(e.key);
    ultima = t;
  }, true);
}
