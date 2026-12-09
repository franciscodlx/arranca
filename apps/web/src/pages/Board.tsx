import { useEffect, useState } from 'react';
import { api, ApiError, type JobView } from '../api';
import { AdminGate } from '../components/AdminGate';
import { Layout } from '../components/Layout';
import { PaymentHealth } from '../components/PaymentHealth';
import { useAdminSession } from '../lib/admin-session';
import { announce } from '../lib/announcer';
import { formatBankLatency, formatMoney, formatTime } from '../lib/format';
import { channelLabel, type BoardEvent } from '../lib/journey';
import { navigate } from '../lib/router';
import { useBoardStream } from '../lib/board-stream';

interface ActivityItem {
  key: string;
  text: string;
  at: string;
}

export function Board() {
  return (
    <Layout title="Tablero del equipo">
      <AdminGate>
        <JobBoard />
      </AdminGate>
    </Layout>
  );
}

function describe(e: BoardEvent): string | null {
  switch (e.type) {
    case 'PaymentReceived':
      return e.channel === 'PAYMENT_LINK'
        ? `Pago con el enlace de Pey de ${formatMoney(e.amountCents / 100)}`
        : `Pago CoDi de ${formatMoney(e.amountCents / 100)} (${e.channel === 'CODI_QR' ? 'QR' : 'celular'})`;
    case 'JobDispatched':
      return `${e.crew} activada${e.paymentToStartMs === null ? '' : ` ${formatBankLatency(e.paymentToStartMs)} después del pago`}`;
    case 'PaymentRequested':
      return `Cobro enviado (${channelLabel(e.channel)}) por ${formatMoney(e.amountCents / 100)}`;
    case 'CrewAcknowledged':
      return `${e.crew} confirmó: va en camino`;
    case 'JobCompleted':
      return `${e.crew} terminó el trabajo: se cobra el saldo`;
    case 'CodiAccountActivated':
      return 'Cuenta CoDi del negocio activa: los cobros llegan a tu CLABE';
    case 'QuoteFullyPaid':
      return 'Cotización liquidada';
    case 'LoyaltyStampEarned':
      return e.rewardUnlocked
        ? 'Cliente frecuente: ¡recompensa desbloqueada!'
        : `Sello de lealtad (${e.progress} de ${e.goal})`;
    case 'WorkStarted':
    case 'QuoteCreated':
      return null;
  }
}

/** Lo que ve el equipo: cada pago confirmado aparece aquí sin recargar. */
function JobBoard() {
  const [jobs, setJobs] = useState<JobView[] | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [live, setLive] = useState(false);
  const [healthKey, setHealthKey] = useState(0);
  const [denied, setDenied] = useState(false);
  const { reject } = useAdminSession();

  useEffect(() => {
    api
      .jobs()
      .then((r) => {
        setJobs(r.jobs);
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) {
          setDenied(true);
          reject();
        }
      });
  }, [reject]);

  useBoardStream(
    {
      jobs: (data) => {
        const next = data as JobView[];
        setJobs((prev) => {
          const newest = next[0];
          if (prev && newest && !prev.some((j) => j.id === newest.id)) {
            setFresh(newest.id);
            announce(`Nuevo trabajo arrancado: ${newest.title} para ${newest.customerName}, ${newest.crew}.`);
          }
          return next;
        });
      },
      domain: (data) => {
        const e = data as BoardEvent;
        if (e.type === 'PaymentReceived') setHealthKey((k) => k + 1);
        const text = describe(e);
        if (text)
          setActivity((prev) =>
            [{ key: `${e.type}-${e.occurredAt}-${prev.length}`, text, at: e.occurredAt }, ...prev].slice(
              0,
              8,
            ),
          );
      },
    },
    {
      enabled: !denied,
      onState: setLive,
      onDenied: () => {
        setDenied(true);
      },
    },
  );

  return (
    <>
      <section className="card" aria-labelledby="board-title">
        <div className="row spread">
          <h1 id="board-title" tabIndex={-1}>
            Trabajos arrancados
          </h1>
          <span className={`live-pill ${live ? 'on' : ''}`}>{live ? 'En vivo' : 'Reconectando…'}</span>
        </div>
        <p className="lead">
          Cada anticipo confirmado por el banco activa una cuadrilla aquí, sin que nadie toque nada.
        </p>
        {jobs === null ? (
          <p aria-busy="true">Cargando…</p>
        ) : jobs.length === 0 ? (
          <p className="empty">
            Aún no hay trabajos. En cuanto un cliente pague su anticipo, aparecerá aquí.
          </p>
        ) : (
          <ol className="jobs" data-testid="jobs">
            {jobs.map((j) => (
              <li key={j.id} className={j.id === fresh ? 'fresh' : undefined}>
                <strong>{j.title}</strong>
                <span>{j.customerName}</span>
                <span className="crew">{j.crew}</span>
                <span className="muted">
                  Arrancó {formatTime(j.dispatchedAt)}
                  {j.paymentToStartMs !== null &&
                    ` · ${formatBankLatency(j.paymentToStartMs)} después del pago`}
                  {j.via === 'conciliacion' && ' · por conciliación'}
                  {j.acknowledgedAt && ` · confirmó ${formatTime(j.acknowledgedAt)}`}
                  {j.completedAt && ` · terminó ${formatTime(j.completedAt)}`}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
      <p className="card">
        ¿Eres de la cuadrilla? Abre{' '}
        <a
          href="/cuadrilla"
          onClick={(e) => {
            e.preventDefault();
            navigate('/cuadrilla');
          }}
        >
          la vista de cuadrilla
        </a>{' '}
        en tu celular para recibir los avisos y confirmar que van en camino.
      </p>
      <PaymentHealth refreshKey={healthKey} />
      <aside className="card" aria-labelledby="activity-title">
        <h2 id="activity-title">Actividad del banco</h2>
        {activity.length === 0 ? (
          <p className="muted">Sin movimientos desde que abriste el tablero.</p>
        ) : (
          <ul className="activity">
            {activity.map((a) => (
              <li key={a.key}>
                <span className="muted">{formatTime(a.at)}</span> {a.text}
              </li>
            ))}
          </ul>
        )}
      </aside>
    </>
  );
}
