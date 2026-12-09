import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, type OrderView } from '../api';
import { announce } from '../lib/announcer';
import { formatTime } from '../lib/format';
import { useBoardStream } from '../lib/board-stream';

/**
 * Pedidos que llegaron por el QR o el enlace de WhatsApp (ADR 0015). Aparecen en vivo; «Armar
 * cotización» llena el formulario con el cliente y el borrador de la IA a partir del pedido.
 */
export function OrdersInbox({
  onQuote,
  refreshKey,
}: {
  onQuote: (order: OrderView) => Promise<void>;
  refreshKey: number;
}) {
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);

  const load = useCallback(() => {
    api
      .orders()
      .then((r) => {
        setOrders(r.orders);
      })
      .catch((err: unknown) => {
        // Con un token inválido la bandeja no se muestra; el rechazo (y volver a la entrada) ocurre
        // al crear la cotización, como en el resto del formulario.
        if (err instanceof ApiError && err.status === 401) setDenied(true);
      });
  }, []);

  useEffect(load, [load, refreshKey]);

  useBoardStream(
    {
      domain: (data) => {
        const e = data as { type: string; customerName?: string };
        if (e.type !== 'OrderPlaced') return;
        announce(`Nuevo pedido de ${e.customerName ?? 'un cliente'}.`);
        load();
      },
    },
    {
      enabled: !denied,
      onDenied: () => {
        setDenied(true);
      },
    },
  );

  if (orders.length === 0) return null;

  return (
    <section className="inbox" aria-labelledby="inbox-title" data-testid="orders-inbox">
      <h2 id="inbox-title">Pedidos nuevos ({orders.length})</h2>
      <p className="muted">Llegaron por tu QR o tu enlace de WhatsApp.</p>
      <ul className="jobs">
        {orders.map((o) => (
          <li key={o.id}>
            <strong>{o.customerName}</strong>
            <span>«{o.description}»</span>
            <span className="muted">
              {formatTime(o.createdAt)} · WhatsApp ••• ••• {o.customerPhone.slice(-4)}
            </span>
            <button
              type="button"
              className="primary"
              disabled={busy !== null}
              onClick={() => {
                setBusy(o.id);
                void onQuote(o).finally(() => {
                  setBusy(null);
                });
              }}
            >
              {busy === o.id ? 'Armando…' : `Armar cotización para ${o.customerName}`}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
