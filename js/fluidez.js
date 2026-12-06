// Prueba de fluidez del documento de requisitos: recorrer el catálogo (o el inventario) con fotos
// durante 30 segundos y medir los cuadros perdidos. Objetivo: 5 % como máximo, a la frecuencia
// activa de la pantalla (60, 90 o 120 Hz según el equipo).
import { db } from './api.js';
import { h } from './ui.js';
import { equipo } from './errores.js';

const cuadro = () => new Promise(r => requestAnimationFrame(r));
const FRECUENCIAS = [60, 75, 90, 120, 144, 165];

async function medirFrecuencia() {
  const t = [];
  for (let i = 0; i < 90; i++) t.push(await cuadro());
  const d = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b);
  return 1000 / d[Math.floor(d.length / 2)];
}

export async function probarFluidez(pantalla, segundos = window.__segundosPrueba || 30) {
  const panel = h('div', { class: 'prueba-fluidez', role: 'status' }, h('strong', null, `Prueba de fluidez · ${pantalla}`), h('span', null, 'Midiendo la pantalla…'));
  document.body.appendChild(panel);
  scrollTo(0, 0);
  await new Promise(r => setTimeout(r, 500));
  const hzMedida = await medirFrecuencia();
  const hz = FRECUENCIAS.reduce((a, b) => (Math.abs(b - hzMedida) < Math.abs(a - hzMedida) ? b : a));
  const nominal = 1000 / hz;

  // desplazamiento continuo de ida y vuelta, como alguien que recorre la lista
  const velocidad = 1500;   // píxeles por segundo
  let dir = 1;
  const t0 = await cuadro(), tiempos = [t0];
  for (;;) {
    const t = await cuadro();
    const dt = Math.min(100, t - tiempos[tiempos.length - 1]);
    tiempos.push(t);
    const max = document.documentElement.scrollHeight - innerHeight;
    let y = scrollY + dir * velocidad * dt / 1000;
    if (y >= max) { y = max; dir = -1; } else if (y <= 0) { y = 0; dir = 1; }
    scrollTo(0, y);
    const resta = segundos - (t - t0) / 1000;
    panel.lastChild.textContent = `Desplazando… ${Math.max(0, Math.ceil(resta))} s · pantalla de ${hz} Hz`;
    if (resta <= 0) break;
  }
  panel.remove();
  scrollTo(0, 0);

  const intervalos = tiempos.slice(1).map((x, i) => x - tiempos[i]);
  const duracion = tiempos[tiempos.length - 1] - t0;
  const esperados = Math.max(1, Math.round(duracion / nominal));
  const perdidos = intervalos.reduce((a, d) => a + Math.max(0, Math.round(d / nominal) - 1), 0);
  const pausas = intervalos.filter(d => d >= 100);   // una pausa que se nota a simple vista
  const r = {
    pantalla, equipo: equipo(), hz, hz_medida: Math.round(hzMedida * 10) / 10, segundos: Math.round(duracion / 100) / 10,
    esperados, perdidos, porcentaje: Math.round((perdidos / esperados) * 1000) / 10,
    pausas: pausas.length, pausa_max_ms: Math.round(Math.max(0, ...pausas)),
  };
  r.aprobado = r.porcentaje <= 5;
  await db.rpc('registrar_prueba_fluidez', r);
  return r;
}
