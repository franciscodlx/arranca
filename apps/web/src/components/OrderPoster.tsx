import { useServerInfo } from '../lib/server-info';
import { Qr } from './Qr';

/** Cartel imprimible con el QR de pedidos (caso 01): para el local, la camioneta o la tarjeta. */
export function OrderPoster() {
  const info = useServerInfo();
  const url = `${window.location.origin}/pedir`;
  const name = info?.businessName ?? 'Arranca';
  return (
    <section className="card poster" aria-labelledby="poster-title" data-testid="order-poster">
      <h2 id="poster-title">¿Necesitas a {name}? Escanea y pide</h2>
      <p>Cuéntanos qué necesitas y te mandamos la cotización por WhatsApp. Pagas con CoDi.</p>
      <Qr value={url} label={`Código QR para pedir un servicio a ${name}`} size={240} />
      <p>
        <strong>{url.replace(/^https?:\/\//, '')}</strong>
      </p>
      <div className="no-print">
        <p className="muted">
          Imprímelo o comparte el enlace en tu estado de WhatsApp: cada pedido aparece en vivo en «Cotizar».
        </p>
        <button
          type="button"
          onClick={() => {
            window.print();
          }}
        >
          🖨️ Imprimir cartel
        </button>
      </div>
    </section>
  );
}
