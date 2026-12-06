// Registro de errores: lo que falla se anota en Supabase (pantalla, equipo, versión; sin datos
// de clientes) para que el administrador lo vea en Soporte y lo copie como informe.
// Si no hay internet, queda en el equipo y se manda la próxima vez.
import { db, sesion } from './api.js';
import { VERSION } from './config.js';
import { fechaHora } from './ui.js';

const COLA = 'fbstore.errores';
let enviando = false;

export function equipo() {
  const ua = navigator.userAgent;
  const so = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iPhone/iPad' : /Windows/i.test(ua) ? 'Windows'
    : /Mac OS/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Otro sistema';
  const nav = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Chrome\//.test(ua) ? 'Chrome'
    : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'otro navegador';
  const modo = matchMedia('(display-mode: standalone)').matches ? 'app instalada' : 'en el navegador';
  return `${so} · ${nav} · ${modo} · ${innerWidth}×${innerHeight}`;
}

const leer = () => { try { return JSON.parse(localStorage.getItem(COLA)) || []; } catch { return []; } };
const guardar = l => { try { localStorage.setItem(COLA, JSON.stringify(l.slice(-20))); } catch { /* sin espacio */ } };

export function reportar(error, contexto = '') {
  try {
    const e = error instanceof Error ? error : new Error(typeof error === 'string' ? error : (error?.message || JSON.stringify(error)));
    guardar([...leer(), {
      pantalla: location.hash || '#/',
      mensaje: String(e.message || e).slice(0, 500),
      detalle: [contexto, e.stack, `Ocurrió: ${fechaHora(new Date())}`].filter(Boolean).join('\n').slice(0, 3000),
      equipo: equipo(), version: VERSION,
    }]);
    enviar();
  } catch { /* el registro nunca debe romper la app */ }
}

export async function enviar() {
  if (enviando || !sesion()) return;
  enviando = true;
  try {
    while (leer().length) {
      try { await db.rpc('registrar_error', leer()[0]); }
      catch (e) { if (e.code === 'offline') break; }   // sin conexión: se reintenta después
      guardar(leer().slice(1));
    }
  } finally { enviando = false; }
}
