import type { QuoteView } from '../api';
import { formatMoney, formatTime } from '../lib/format';

/** Recorrido del cliente como lista ordenada: cada paso dice si ya ocurrió, no solo con color. */
export function Timeline({ quote }: { quote: QuoteView }) {
  const depositPaid = quote.status !== 'AWAITING_DEPOSIT';
  const steps = [
    { done: true, title: 'Cotización lista', detail: `Total ${formatMoney(quote.total)}` },
    {
      done: depositPaid,
      title: `Anticipo del ${quote.depositPercent}%`,
      detail:
        depositPaid && quote.startedAt
          ? `Pagado a las ${formatTime(quote.startedAt)}`
          : formatMoney(quote.deposit),
    },
    {
      done: quote.job !== null,
      title: 'Cuadrilla asignada',
      detail: quote.job
        ? `${quote.job.crew} · ${formatTime(quote.job.dispatchedAt)}`
        : 'Se asigna sola al confirmarse el pago',
    },
    {
      done: quote.job?.acknowledgedAt != null,
      title: 'La cuadrilla va en camino',
      detail: quote.job?.acknowledgedAt
        ? `Confirmó a las ${formatTime(quote.job.acknowledgedAt)}`
        : 'Le avisamos a su celular; confirma al salir',
    },
    {
      done: quote.job?.completedAt != null,
      title: 'Trabajo terminado',
      detail: quote.job?.completedAt
        ? `Terminó a las ${formatTime(quote.job.completedAt)}`
        : 'La cuadrilla lo marca al entregar',
    },
    {
      done: quote.status === 'PAID_IN_FULL',
      title: 'Saldo al entregar',
      detail:
        quote.status === 'PAID_IN_FULL'
          ? 'Liquidado'
          : formatMoney(depositPaid ? quote.balance : quote.total - quote.deposit),
    },
  ];
  return (
    <ol className="timeline">
      {steps.map((s) => (
        <li key={s.title} className={s.done ? 'done' : 'todo'}>
          <span className="dot" aria-hidden="true">
            {s.done ? '✓' : ''}
          </span>
          <span>
            <strong>{s.title}</strong>
            <span className="visually-hidden">{s.done ? ' (completado)' : ' (pendiente)'}</span>
            <br />
            <span className="muted">{s.detail}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
