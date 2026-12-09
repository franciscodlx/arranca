import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, type DemoMetrics } from '../api';
import { AdminGate } from '../components/AdminGate';
import { Layout } from '../components/Layout';
import { Qr } from '../components/Qr';
import { useAdminSession } from '../lib/admin-session';
import { announce } from '../lib/announcer';
import { formatBankLatency, formatDuration, formatMoney, formatTime } from '../lib/format';
import {
  advance,
  emptyJourney,
  pinnedJourney,
  sincePrevious,
  STEPS,
  type BoardEvent,
  type Journey,
} from '../lib/journey';
import { useServerInfo } from '../lib/server-info';
import { useBoardStream } from '../lib/board-stream';
import { useWakeLock } from '../lib/wake-lock';

export function Presenter() {
  return (
    <Layout title="Modo presentador" wide>
      <AdminGate>
        <Stage />
      </AdminGate>
    </Layout>
  );
}

const ANNOUNCE: Partial<Record<BoardEvent['type'], (e: BoardEvent) => string>> = {
  QuoteCreated: () => 'Cotización creada.',
  PaymentReceived: () => 'El banco confirmó el pago.',
  JobDispatched: (e) =>
    e.type === 'JobDispatched' && e.paymentToStartMs !== null
      ? `Trabajo arrancado ${formatBankLatency(e.paymentToStartMs)} después del pago.`
      : 'Trabajo arrancado.',
};

/** Pantalla para proyectar en la demo: el recorrido en vivo y lo rápido que reacciona Arranca. */
function Stage() {
  const info = useServerInfo();
  const [metrics, setMetrics] = useState<DemoMetrics | null>(null);
  // `?cotizacion=<id>`: sigue solo esa cotización (y retoma sus pasos si se recarga la página).
  const [pinned] = useState(() => new URLSearchParams(window.location.search).get('cotizacion'));
  const [journey, setJourney] = useState<Journey>(() =>
    pinned ? { ...emptyJourney, quoteId: pinned, pinned: true } : emptyJourney,
  );
  const [live, setLive] = useState(false);
  const [denied, setDenied] = useState(false);
  const { reject } = useAdminSession();
  const awake = useWakeLock(true);
  // El manejador de SSE decide con el recorrido vigente sin esperar al siguiente render.
  const journeyRef = useRef(journey);
  useEffect(() => {
    journeyRef.current = journey;
  }, [journey]);

  const refresh = useCallback(() => {
    api
      .metrics()
      .then(setMetrics)
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) {
          setDenied(true);
          reject();
        }
      });
  }, [reject]);

  useEffect(refresh, [refresh]);

  useEffect(() => {
    if (!pinned) return;
    api
      .quote(pinned)
      .then((q) => {
        // Lo que llegó por SSE mientras tanto gana sobre lo sembrado.
        setJourney((current) => {
          if (current.quoteId !== q.id) return current;
          const seed = pinnedJourney(q);
          return { ...seed, steps: { ...seed.steps, ...current.steps } };
        });
      })
      .catch(() => {
        announce('No encontré esa cotización; sigo la siguiente que se cree.');
      });
  }, [pinned]);

  useBoardStream(
    {
      domain: (data) => {
        const e = data as BoardEvent;
        if (e.type === 'JobDispatched' || e.type === 'PaymentReceived') refresh();
        const next = advance(journeyRef.current, e);
        if (next === journeyRef.current) return; // De otra cotización: ni se muestra ni se anuncia.
        journeyRef.current = next;
        setJourney(next);
        const say = ANNOUNCE[e.type];
        if (say) announce(say(e));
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

  const customerUrl = journey.quoteId ? `${window.location.origin}/c/${journey.quoteId}` : null;
  const last = metrics?.paymentToStart.lastMs ?? null;

  return (
    <div className="stage">
      <section className="card" aria-labelledby="stage-title">
        <div className="row spread">
          <h1 id="stage-title" tabIndex={-1}>
            Del pago al trabajo, en vivo
          </h1>
          <span className={`live-pill ${live ? 'on' : ''}`}>{live ? 'En vivo' : 'Reconectando…'}</span>
        </div>
        <p className="lead">
          {info?.mode === 'live'
            ? 'Cobros reales con CoDi: cada paso lo confirma el banco.'
            : 'Modo demostración: el simulador hace de banco.'}
          {awake ? ' La pantalla se mantiene encendida.' : ''}
        </p>

        <div className="hero-metric" data-testid="hero-metric">
          <p className="hero-label">Del pago al arranque</p>
          <p className="hero-value">{last === null ? '—' : formatBankLatency(last)}</p>
          <p className="muted">
            {metrics && metrics.paymentToStart.samples > 0
              ? `Mediana ${formatBankLatency(metrics.paymentToStart.p50Ms ?? 0)} · p95 ${formatBankLatency(
                  metrics.paymentToStart.p95Ms ?? 0,
                )} · ${String(metrics.paymentToStart.samples)} ${
                  metrics.paymentToStart.samples === 1 ? 'trabajo' : 'trabajos'
                } · la hora del banco viene en segundos`
              : 'Aún no hay pagos medidos.'}
          </p>
        </div>

        <dl className="stats" data-testid="stats">
          <div>
            <dt>Trabajos arrancados</dt>
            <dd>{metrics?.jobsStarted ?? '—'}</dd>
          </div>
          <div>
            <dt>Cobrado con CoDi</dt>
            <dd>{metrics ? formatMoney(metrics.collectedCents / 100) : '—'}</dd>
          </div>
          <div>
            <dt>Cargos repetidos bloqueados</dt>
            <dd>{metrics?.duplicatesBlocked ?? '—'}</dd>
          </div>
          <div>
            <dt>Cotización → arranque (mediana)</dt>
            <dd>
              {metrics?.quoteToStart.p50Ms === null || !metrics
                ? '—'
                : formatDuration(metrics.quoteToStart.p50Ms)}
            </dd>
          </div>
        </dl>
      </section>

      <section className="card" aria-labelledby="journey-title">
        <div className="row spread">
          <h2 id="journey-title">{journey.title ? `Recorrido: ${journey.title}` : 'Recorrido'}</h2>
          <button
            type="button"
            onClick={() => {
              setJourney(emptyJourney);
              if (pinned) window.history.replaceState(null, '', '/presentador');
              announce('Recorrido reiniciado: sigo la siguiente cotización.');
            }}
          >
            Reiniciar
          </button>
        </div>
        <ol className="journey" data-testid="journey">
          {STEPS.map((s) => {
            const done = journey.steps[s.id];
            const delta = sincePrevious(journey, s.id);
            return (
              <li key={s.id} className={done ? 'done' : undefined} data-step={s.id}>
                <span className="journey-mark" aria-hidden="true">
                  {done ? '✓' : ''}
                </span>
                <span className="journey-text">
                  <strong>{s.label}</strong>
                  <span className="visually-hidden">{done ? ' (hecho)' : ' (pendiente)'}</span>
                  <span className="muted">{done ? done.detail : s.pending}</span>
                </span>
                {done && (
                  <span className="journey-time">
                    {formatTime(done.at)}
                    {delta !== null && <span className="muted"> +{formatDuration(delta)}</span>}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      {customerUrl && (
        <aside className="card follow" aria-labelledby="follow-title">
          <h2 id="follow-title">Síguelo desde tu celular</h2>
          <p className="muted">Escanea con la cámara: verás lo mismo que ve el cliente, en vivo.</p>
          <Qr value={customerUrl} label="Código QR con el enlace del cliente" size={200} />
        </aside>
      )}
    </div>
  );
}
