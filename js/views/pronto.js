// Secciones de las próximas etapas: se muestran para que el personal sepa qué viene.
import { h, icono } from '../ui.js';

const SECCIONES = {
  ventas: {
    titulo: 'Ventas y reservas', etapa: 'Falta un paso', icono: 'ventas',
    texto: 'La app ya trae las ventas, pero la base de datos todavía no. Para activarlas, ejecutá sql/005_ventas.sql en el SQL Editor de Supabase y recargá.',
    puntos: [
      'Venta en el local: se registra y se entrega en un solo paso.',
      'Reserva con nombre del cliente, modelo, color, talle y cantidad: baja lo disponible al instante.',
      'Aviso cuando una reserva pasa 30 días sin seña.',
      'Al entregar, baja el stock físico y el reservado por igual.',
      'Anular antes de la entrega devuelve la mercadería al stock, con motivo, responsable y fecha.',
      'Señas y cuotas con fecha, monto, medio y quién cobró; ficha del cliente con su saldo.',
    ],
  },
};

export default function pronto({ extra }) {
  const s = SECCIONES[extra] || SECCIONES.ventas;
  return h('div', { 'data-titulo': s.titulo },
    h('div', { class: 'cab' }, h('div', null, h('h1', null, s.titulo),
      h('div', { class: 'sub' }, h('span', { class: 'chip chip-oscuro chip-chico' }, s.etapa), 'Pide el script 005'))),
    h('div', { class: 'tarjeta tarjeta-pad', style: { maxWidth: '760px' } },
      h('div', { style: { display: 'flex', gap: '18px', alignItems: 'center', marginBottom: '18px' } },
        h('div', { class: 'metrica-ico' }, icono(s.icono)),
        h('p', { style: { margin: 0, fontSize: '18px' } }, s.texto)),
      h('ul', { style: { margin: '0 0 20px', paddingLeft: '22px', display: 'grid', gap: '10px' } }, s.puntos.map(p => h('li', null, p))),
      h('div', { class: 'nota' }, icono('info'),
        h('div', null, 'Mientras tanto, el catálogo, el inventario, las entradas y los envíos funcionan igual. Lo que cargues ahora se usa tal cual en las ventas.'))));
}
