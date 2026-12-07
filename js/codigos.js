// Códigos de los artículos y lector de códigos de barras USB.
// Los códigos son CATEGORÍA (3 letras) - MODELO (4 dígitos) - COLOR (2 dígitos) - TALLE, ej. BOT-0001-01-40.
// En el código de barras va solo MODELO + COLOR + TALLE, sin guiones: 00010140. El número de modelo no se
// repite entre categorías, así que alcanza para encontrar el artículo, y casi todo son dígitos (que van de a
// dos por barra): sale muy corto y entra con barras gruesas hasta en una etiqueta de 4 × 2 cm. Tampoco
// depende del idioma del teclado: un lector configurado en inglés con la laptop en español escribe otra cosa
// en lugar del guion, pero los números, las letras y el punto salen iguales.

// Solo letras, números y punto, en mayúsculas.
export const compacto = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9.]/g, '');

// Lo que se imprime en el código de barras: BOT-0001-01-40 → 00010140.
export const barrasDe = codigo => compacto(codigo).replace(/^[A-Z]{3}/, '');

// Lo que leyó el lector (o escribió alguien) → la parte que identifica al artículo: "0001-01-40".
// Acepta también el código entero, con la categoría y con o sin guiones (BOT00010140, BOT-0001-01-40).
export function claveDesdeBarras(s) {
  const m = compacto(s).match(/^(?:[A-Z]{3})?(\d{4})(\d{2})([A-Z0-9.]+)$/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
// ¿Este código es el de la clave leída?
export const esDeClave = (codigo, clave) => !!clave && String(codigo).slice(4) === clave;
// El código de un fabricante (EAN o UPC de la caja): solo números, de 12 a 14
export const esDeFabrica = s => /^\d{12,14}$/.test(compacto(s));

// Para los buscadores: el código con y sin guiones, y el del código de barras.
export const textoCodigo = codigo => `${codigo} ${compacto(codigo)} ${barrasDe(codigo)}`;
// ¿Lo que se escribió es justo este código (con o sin guiones, con o sin la categoría)?
export const esCodigo = (codigo, texto) => esDeClave(codigo, claveDesdeBarras(texto));

// ---------------------------------------------------------------- Lector
// El lector escribe como un teclado muy rápido y termina con Enter. Se lo reconoce por la velocidad:
// nadie escribe seis teclas seguidas con menos de 50 ms entre una y otra.
const LARGO_MIN = 6, ENTRE_TECLAS = 50, HASTA_ENTER = 100;

// activo(): si ahora se escucha al lector (por ejemplo, no en la pantalla de ingreso).
export function iniciarLector(alLeer, activo = () => true) {
  let teclas = [], ultima = -1e9, campo = null, antes = '';
  const editable = el => !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit)$/.test(el.type)));
  document.addEventListener('keydown', e => {
    if (typeof e.key !== 'string') return;   // el autocompletado de Chrome manda "teclas" sin tecla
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
