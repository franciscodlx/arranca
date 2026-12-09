import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, type CompleteJobResult, type JobView } from '../api';
import { AdminGate } from '../components/AdminGate';
import { Layout } from '../components/Layout';
import { useAdminSession } from '../lib/admin-session';
import { announce } from '../lib/announcer';
import { formatMoney, formatTime } from '../lib/format';
import { currentSubscription, enablePush, pushSupport } from '../lib/push';
import { useBoardStream } from '../lib/board-stream';

export function Crew() {
  return (
    <Layout title="Vista de cuadrilla">
      <AdminGate>
        <CrewView />
      </AdminGate>
    </Layout>
  );
}

type PushState = 'checking' | 'off' | 'on' | 'denied' | 'unsupported' | 'needs-install';

const STORAGE_KEY = 'arranca.cuadrilla';

/** Lo que ve la cuadrilla en su celular: sus trabajos arrancados y el botón para confirmar (ADR 0013). */
function CrewView() {
  const [crews, setCrews] = useState<string[] | null>(null);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [crew, setCrew] = useState<string | null>(
    () => new URLSearchParams(window.location.search).get('c') ?? localStorage.getItem(STORAGE_KEY),
  );
  const [jobs, setJobs] = useState<JobView[]>([]);
  const [push, setPush] = useState<PushState>(() => {
    const support = pushSupport();
    if (support !== 'supported') return support;
    return Notification.permission === 'denied' ? 'denied' : 'checking';
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const { reject } = useAdminSession();

  const fail = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) {
        setDenied(true);
        reject();
        return;
      }
      setError(err instanceof Error ? err.message : 'Algo salió mal');
    },
    [reject],
  );

  useEffect(() => {
    api
      .crews()
      .then((r) => {
        setCrews(r.crews);
        setPublicKey(r.pushPublicKey);
      })
      .catch(fail);
    api
      .jobs()
      .then((r) => {
        setJobs(r.jobs);
      })
      .catch(fail);
  }, [fail]);

  useEffect(() => {
    if (push !== 'checking') return;
    void currentSubscription().then((s) => {
      setPush(s ? 'on' : 'off');
    });
  }, [push]);

  useBoardStream(
    {
      jobs: (data) => {
        const next = data as JobView[];
        setJobs((prev) => {
          const fresh = next.find((j) => j.crew === crew && !prev.some((p) => p.id === j.id));
          if (fresh) announce(`Nuevo trabajo: ${fresh.title} para ${fresh.customerName}.`);
          return next;
        });
      },
    },
    {
      enabled: !denied,
      onDenied: () => {
        setDenied(true);
      },
    },
  );

  const choose = (name: string) => {
    setCrew(name);
    localStorage.setItem(STORAGE_KEY, name);
    // Si ya tenía avisos, este celular pasa a recibir los de la nueva cuadrilla.
    if (push === 'on' && publicKey) void activate(name);
  };

  const activate = async (name: string) => {
    if (!publicKey) return;
    setError(null);
    try {
      const subscription = await enablePush(publicKey);
      if (subscription === 'denied') {
        setPush('denied');
        return;
      }
      await api.subscribeCrew(name, subscription);
      setPush('on');
      announce(`Avisos activados para ${name}.`);
    } catch (err) {
      fail(err);
    }
  };

  const complete = async (job: JobView) => {
    setBusy(job.id);
    setError(null);
    try {
      const r = await api.completeJob(job.id);
      const text = balanceText(r, job.customerName);
      setResults((prev) => ({ ...prev, [job.id]: text }));
      announce(`Trabajo terminado. ${text}`);
      setJobs((prev) =>
        prev.map((j) =>
          j.id === job.id ? { ...j, completedAt: j.completedAt ?? new Date().toISOString() } : j,
        ),
      );
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const acknowledge = async (job: JobView) => {
    setBusy(job.id);
    setError(null);
    try {
      await api.acknowledgeJob(job.id);
      announce(`Listo: ${job.customerName} ya sabe que van en camino.`);
      setJobs((prev) =>
        prev.map((j) => (j.id === job.id ? { ...j, acknowledgedAt: new Date().toISOString() } : j)),
      );
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const mine = crew ? jobs.filter((j) => j.crew === crew) : [];
  const pending = mine.filter((j) => !j.acknowledgedAt);

  return (
    <>
      <section className="card" aria-labelledby="crew-title">
        <h1 id="crew-title" tabIndex={-1}>
          {crew ?? 'Vista de cuadrilla'}
        </h1>
        {crews === null ? (
          <p aria-busy="true">Cargando…</p>
        ) : (
          <fieldset>
            <legend>¿De qué cuadrilla eres?</legend>
            <div className="segmented">
              {crews.map((name, i) => (
                <span key={name}>
                  <input
                    type="radio"
                    id={`crew-${String(i)}`}
                    name="crew"
                    value={name}
                    checked={crew === name}
                    onChange={() => {
                      choose(name);
                    }}
                  />
                  <label htmlFor={`crew-${String(i)}`}>{name}</label>
                </span>
              ))}
            </div>
          </fieldset>
        )}

        {crew && (
          <div className="push-box" data-testid="push-box">
            {publicKey === null ? (
              <p className="muted">
                Los avisos al celular no están configurados en este servidor. Deja esta pantalla abierta: los
                trabajos aparecen solos.
              </p>
            ) : push === 'on' ? (
              <p>🔔 Avisos activados: te llega una notificación en cuanto un cliente pague su anticipo.</p>
            ) : push === 'denied' ? (
              <p>
                Bloqueaste las notificaciones para este sitio. Actívalas en los ajustes del navegador o deja
                esta pantalla abierta.
              </p>
            ) : push === 'needs-install' ? (
              <p>
                En iPhone, primero agrega Arranca a tu pantalla de inicio (Compartir → Agregar a inicio) y
                ábrela desde ahí para activar los avisos.
              </p>
            ) : push === 'unsupported' ? (
              <p className="muted">
                Este navegador no recibe avisos. Deja esta pantalla abierta: los trabajos aparecen solos.
              </p>
            ) : (
              <button type="button" className="primary" onClick={() => void activate(crew)}>
                🔔 Activar avisos en este celular
              </button>
            )}
          </div>
        )}
      </section>

      {crew && (
        <section className="card" aria-labelledby="crew-jobs-title">
          <h2 id="crew-jobs-title">
            Trabajos {pending.length > 0 ? `(${String(pending.length)} por confirmar)` : ''}
          </h2>
          {mine.length === 0 ? (
            <p className="empty">Aún no hay trabajos para {crew}. Cuando un cliente pague, aparece aquí.</p>
          ) : (
            <ol className="jobs" data-testid="crew-jobs">
              {mine.map((j) => (
                <li key={j.id}>
                  <strong>{j.title}</strong>
                  <span>{j.customerName}</span>
                  <span className="muted">Anticipo pagado · arrancó {formatTime(j.dispatchedAt)}</span>
                  {j.completedAt ? (
                    <span className="crew">✓ Terminado a las {formatTime(j.completedAt)}</span>
                  ) : j.acknowledgedAt ? (
                    <>
                      <span className="crew">✓ En camino desde las {formatTime(j.acknowledgedAt)}</span>
                      <button
                        type="button"
                        className="primary"
                        disabled={busy === j.id}
                        onClick={() => void complete(j)}
                      >
                        Terminamos: cobrar saldo
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="primary"
                      disabled={busy === j.id}
                      onClick={() => void acknowledge(j)}
                    >
                      Confirmar: vamos en camino
                    </button>
                  )}
                  {results[j.id] && (
                    <span className="muted" data-testid="balance-result">
                      {results[j.id]}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/** Lo que la cuadrilla le dice al cliente en la obra, según qué pasó con el saldo. */
function balanceText(r: CompleteJobResult, customer: string): string {
  switch (r.balance) {
    case 'sent':
      return `Le llegó a ${customer} la solicitud del saldo${r.amount ? ` por ${formatMoney(r.amount)}` : ''} a ${r.phoneMasked ?? 'su celular'}: que la acepte en su app del banco.`;
    case 'no-phone':
      return `${customer} no dejó celular: que pague el saldo desde su enlace.`;
    case 'nothing-due':
      return 'Ya estaba todo pagado.';
    case 'failed':
      return `No se pudo mandar la solicitud del saldo; ${customer} puede pagarlo desde su enlace.`;
    case 'already-completed':
      return 'Este trabajo ya estaba terminado.';
  }
}
