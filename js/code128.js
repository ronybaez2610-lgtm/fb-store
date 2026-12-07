// Código de barras Code 128 (el que leen todos los lectores USB), dibujado en SVG sin librerías.
// Usa el juego B (letras, números y signos) y el C (dos dígitos por símbolo) y elige la combinación más corta.

// Anchos de barra y espacio de cada símbolo (0 a 106), en módulos. El 106 es el de cierre.
const PATRONES = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 '
  + '122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 '
  + '212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 '
  + '113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 '
  + '431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 '
  + '241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 '
  + '131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ');
const A_C = 99, A_B = 100, INICIO_B = 104, INICIO_C = 105, CIERRE = 106;
export const SILENCIO = 10;   // margen en blanco obligatorio a cada lado, en módulos

const esDigito = c => c >= '0' && c <= '9';

// Símbolos del código (inicio, datos, control y cierre) para un texto ASCII imprimible.
export function valores(texto) {
  const s = String(texto ?? '');
  if (!s) throw new Error('No hay nada para codificar.');
  for (const c of s) if (c < ' ' || c > '~') throw new Error(`El código "${s}" tiene caracteres que no se pueden imprimir en barras.`);
  const n = s.length;
  const par = i => i + 1 < n && esDigito(s[i]) && esDigito(s[i + 1]);
  // minimo[i][j]: símbolos que hacen falta para s[i..] estando en el juego j (0 = B, 1 = C)
  const minimo = Array.from({ length: n + 2 }, () => [0, 0]);
  for (let i = n - 1; i >= 0; i--) {
    const enB = 1 + minimo[i + 1][0];
    const enC = par(i) ? 1 + minimo[i + 2][1] : Infinity;
    minimo[i][0] = Math.min(enB, 1 + enC);
    minimo[i][1] = Math.min(enC, 1 + enB);
  }
  let juego = minimo[0][1] < minimo[0][0] ? 1 : 0;
  const v = [juego ? INICIO_C : INICIO_B];
  for (let i = 0; i < n;) {
    const enB = 1 + minimo[i + 1][0];
    const enC = par(i) ? 1 + minimo[i + 2][1] : Infinity;
    const quiere = (juego ? enC <= 1 + enB : 1 + enC < enB) ? 1 : 0;
    if (quiere !== juego) { v.push(quiere ? A_C : A_B); juego = quiere; }
    if (juego) { v.push(Number(s.slice(i, i + 2))); i += 2; }
    else { v.push(s.charCodeAt(i) - 32); i += 1; }
  }
  v.push(v.reduce((a, x, i) => a + x * (i || 1), 0) % 103, CIERRE);
  return v;
}

// Anchos alternados barra/espacio (empieza y termina en barra), sin los márgenes en blanco.
export const anchos = texto => valores(texto).flatMap(x => [...PATRONES[x]].map(Number));
export const modulos = texto => anchos(texto).reduce((a, b) => a + b, 0) + 2 * SILENCIO;

// SVG del código. modulo y alto en milímetros; el ancho total sale de la cantidad de módulos.
export function svgCode128(texto, { modulo = 0.25, alto = 10 } = {}) {
  const w = anchos(texto);
  const total = w.reduce((a, b) => a + b, 0) + 2 * SILENCIO;
  let x = SILENCIO, d = '';
  w.forEach((ancho, i) => { if (i % 2 === 0) d += `M${x} 0h${ancho}v1h-${ancho}z`; x += ancho; });
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [k, val] of Object.entries({
    viewBox: `0 0 ${total} 1`, preserveAspectRatio: 'none', 'shape-rendering': 'crispEdges',
    width: `${+(total * modulo).toFixed(3)}mm`, height: `${alto}mm`, role: 'img', 'aria-label': `Código de barras ${texto}`,
  })) svg.setAttribute(k, val);
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', d);
  svg.appendChild(p);
  return svg;
}
