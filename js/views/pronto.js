// Secciones de las próximas etapas: se muestran para que el personal sepa qué viene.
import { h, icono } from '../ui.js';

const SECCIONES = {
  ventas: {
    titulo: 'Ventas y reservas', etapa: 'Próxima etapa', icono: 'ventas',
    texto: 'Acá se van a registrar las ventas de mostrador, las reservas de clientes y las entregas.',
    puntos: [
      'Venta en el local: se registra y se entrega en un solo paso.',
      'Reserva con nombre del cliente, modelo, color, talle y cantidad: baja lo disponible al instante.',
      'Aviso cuando una reserva pasa 30 días sin seña.',
      'Al entregar, baja el stock físico y el reservado por igual.',
      'Anular antes de la entrega devuelve la mercadería al stock, con motivo, responsable y fecha.',
    ],
  },
  facturacion: {
    titulo: 'Cobros y facturas', etapa: 'Próxima etapa', icono: 'facturacion',
    texto: 'Acá se van a cargar los pagos de cada cliente y la foto de la factura del talonario.',
    puntos: [
      'Pagos en guaraníes con fecha, monto, medio (efectivo, transferencia, QR o tarjeta por POS) y quién cobró.',
      'Ficha del cliente con historial, total pagado y saldo pendiente.',
      'Devolución pendiente hasta que se entregue el dinero, con monto, fecha y medio.',
      'Número de la factura del talonario y su foto o escaneo, para ver, descargar o imprimir.',
    ],
  },
};

export default function pronto({ extra }) {
  const s = SECCIONES[extra] || SECCIONES.ventas;
  return h('div', { 'data-titulo': s.titulo },
    h('div', { class: 'cab' }, h('div', null, h('h1', null, s.titulo),
      h('div', { class: 'sub' }, h('span', { class: 'chip chip-oscuro chip-chico' }, s.etapa), 'En preparación'))),
    h('div', { class: 'tarjeta tarjeta-pad', style: { maxWidth: '760px' } },
      h('div', { style: { display: 'flex', gap: '18px', alignItems: 'center', marginBottom: '18px' } },
        h('div', { class: 'metrica-ico' }, icono(s.icono)),
        h('p', { style: { margin: 0, fontSize: '18px' } }, s.texto)),
      h('ul', { style: { margin: '0 0 20px', paddingLeft: '22px', display: 'grid', gap: '10px' } }, s.puntos.map(p => h('li', null, p))),
      h('div', { class: 'nota' }, icono('info'),
        h('div', null, 'Mientras tanto, el catálogo, el inventario y las entradas de mercadería ya funcionan. Lo que cargues ahora se usa tal cual en esta sección.'))));
}
