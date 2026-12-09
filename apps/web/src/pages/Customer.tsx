import { type SubmitEvent, useCallback, useEffect, useRef, useState } from 'react';
import { api, type PaymentRequestView, type QuoteView, type ServerInfo } from '../api';
import { Countdown } from '../components/Countdown';
import { Layout } from '../components/Layout';
import { Qr } from '../components/Qr';
import { Stamps } from '../components/Stamps';
import { Timeline } from '../components/Timeline';
import { announce } from '../lib/announcer';
import { formatMoney, formText, statusSentence } from '../lib/format';
import { canSpeak, speak } from '../lib/speech';
import { useEventSource } from '../lib/use-event-source';

/** Lo que el cliente abre desde WhatsApp. Cambia sola cuando el banco confirma el pago. */
export function Customer({ id, info }: { id: string; info: ServerInfo | null }) {
  const [quote, setQuote] = useState<QuoteView | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [live, setLive] = useState(false);
  const previous = useRef<QuoteView | null>(null);

  useEffect(() => {
    api
      .quote(id)
      .then(setQuote)
      .catch(() => {
        setNotFound(true);
      });
  }, [id]);

  useEventSource(
    notFound ? null : api.quoteStreamUrl(id),
    {
      quote: (data) => {
        setQuote(data as QuoteView);
      },
    },
    setLive,
  );

  // Anuncia los cambios que llegan en vivo en UN solo mensaje: la región «polite» es única y un
  // segundo anuncio taparía al primero (p. ej. «todo pagado» y «ganaste un sello» llegan juntos).
  useEffect(() => {
    const before = previous.current;
    previous.current = quote;
    if (!before || !quote) return;
    const parts: string[] = [];
    if (before.status === 'AWAITING_DEPOSIT' && quote.status !== 'AWAITING_DEPOSIT') {
      parts.push(`Pago recibido. Tu trabajo arrancó. ${statusSentence(quote)}`);
    } else if (before.status !== 'PAID_IN_FULL' && quote.status === 'PAID_IN_FULL') {
      parts.push('Pago recibido. Todo pagado, gracias.');
    } else if (quote.paid > before.paid) {
      parts.push(`Recibimos ${formatMoney(quote.paid - before.paid)}. ${statusSentence(quote)}`);
    }
    if (!before.job?.completedAt && quote.job?.completedAt) {
      parts.push(
        quote.status === 'PAID_IN_FULL'
          ? 'Tu trabajo está terminado.'
          : `Tu trabajo está terminado. Falta el saldo de ${formatMoney(quote.due.amount)}.`,
      );
    } else if (!before.job?.acknowledgedAt && quote.job?.acknowledgedAt) {
      parts.push(`${quote.job.crew} confirmó: va en camino.`);
    }
    if (before.loyalty && quote.loyalty && quote.loyalty.stamps > before.loyalty.stamps) {
      parts.push(
        quote.loyalty.rewardsAvailable > before.loyalty.rewardsAvailable
          ? `¡Ganaste ${String(quote.loyalty.rewardPercent)} % de descuento para tu próximo trabajo!`
          : `Ganaste un sello: llevas ${String(quote.loyalty.progress)} de ${String(quote.loyalty.goal)}.`,
      );
    }
    if (parts.length > 0) announce(parts.join(' '));
  }, [quote]);

  if (notFound) {
    return (
      <Layout title="Cotización no encontrada" nav={false}>
        <section className="card narrow">
          <h1 tabIndex={-1}>No encontramos esta cotización</h1>
          <p>Revisa que el enlace esté completo o pídele uno nuevo al negocio.</p>
        </section>
      </Layout>
    );
  }
  if (!quote) {
    return (
      <Layout title="Cargando cotización" nav={false}>
        <section className="card narrow" aria-busy="true">
          <h1 tabIndex={-1}>Cargando tu cotización…</h1>
        </section>
      </Layout>
    );
  }

  const started = quote.status !== 'AWAITING_DEPOSIT';
  return (
    <Layout title={`${quote.title} · ${info?.businessName ?? 'Cotización'}`} nav={false}>
      <section className={`card status ${quote.status.toLowerCase()}`} aria-labelledby="quote-title">
        <p className="eyebrow">
          {info?.businessName ?? 'Tu proveedor'} · Cotización #{quote.numRef}
        </p>
        <h1 id="quote-title" tabIndex={-1}>
          {started
            ? quote.status === 'PAID_IN_FULL'
              ? '¡Todo pagado!'
              : '¡Tu trabajo arrancó!'
            : quote.title}
        </h1>
        <p className="lead" data-testid="status-sentence">
          {statusSentence(quote)}
        </p>
        <div className="row">
          {canSpeak() && (
            <button
              type="button"
              onClick={() => {
                speak(
                  `${quote.customerName}. ${started ? (quote.status === 'PAID_IN_FULL' ? 'Todo pagado.' : 'Tu trabajo arrancó.') : ''} ${statusSentence(quote)}`,
                );
              }}
            >
              🔊 Escuchar
            </button>
          )}
          <span className={`live-pill ${live ? 'on' : ''}`}>{live ? 'En vivo' : 'Reconectando…'}</span>
        </div>
      </section>

      {/* key: la sección se reinicia cuando entra un pago (el cobro anterior ya no está activo) o
          cuando aparece un cobro nuevo, p. ej. la solicitud del saldo que manda la cuadrilla. */}
      {quote.status !== 'PAID_IN_FULL' && (
        <PaySection
          key={`${String(quote.paid)}-${quote.activeRequest?.id ?? ''}`}
          quote={quote}
          simulator={info?.mode === 'simulator'}
        />
      )}

      <section className="card" aria-labelledby="progress-title">
        <h2 id="progress-title">Avance</h2>
        <Timeline quote={quote} />
      </section>

      {quote.loyalty && (
        <section className="card" aria-labelledby="loyalty-title" data-testid="customer-loyalty">
          <h2 id="loyalty-title">Tu tarjeta de cliente frecuente</h2>
          <Stamps loyalty={quote.loyalty} />
          <p className="muted">
            {quote.loyalty.rewardsAvailable > 0
              ? `Tienes ${String(quote.loyalty.rewardPercent)} % de descuento para tu próximo trabajo con nosotros.`
              : `Cada trabajo pagado suma un sello. Al juntar ${String(quote.loyalty.goal)}, tu siguiente trabajo tiene ${String(quote.loyalty.rewardPercent)} % de descuento.`}
          </p>
        </section>
      )}

      <section className="card" aria-labelledby="detail-title">
        <h2 id="detail-title">Detalle</h2>
        <table className="items">
          <caption className="visually-hidden">Conceptos de la cotización</caption>
          <thead>
            <tr>
              <th scope="col">Concepto</th>
              <th scope="col">Cant.</th>
              <th scope="col">Importe</th>
            </tr>
          </thead>
          <tbody>
            {quote.items.map((i) => (
              <tr key={i.description}>
                <th scope="row">{i.description}</th>
                <td>{i.quantity}</td>
                <td>{formatMoney(i.subtotal)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            {quote.discount > 0 && (
              <>
                <tr>
                  <th scope="row" colSpan={2}>
                    Subtotal
                  </th>
                  <td>{formatMoney(quote.subtotal)}</td>
                </tr>
                <tr>
                  <th scope="row" colSpan={2}>
                    Descuento cliente frecuente ({quote.discountPercent} %)
                  </th>
                  <td>−{formatMoney(quote.discount)}</td>
                </tr>
              </>
            )}
            <tr>
              <th scope="row" colSpan={2}>
                Total
              </th>
              <td>{formatMoney(quote.total)}</td>
            </tr>
            <tr>
              <th scope="row" colSpan={2}>
                Pagado
              </th>
              <td>{formatMoney(quote.paid)}</td>
            </tr>
          </tfoot>
        </table>
      </section>
    </Layout>
  );
}

function PaySection({ quote, simulator }: { quote: QuoteView; simulator: boolean }) {
  const [request, setRequest] = useState<PaymentRequestView | null>(quote.activeRequest);
  const [mode, setMode] = useState<'qr' | 'push' | null>(null);
  // De regreso de la página de Pey (`?pago=enviado`): el pago se confirma por webhook.
  const [returned] = useState(() => new URLSearchParams(window.location.search).get('pago') === 'enviado');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = quote.due.purpose === 'DEPOSIT' ? 'anticipo' : 'saldo';
  const expire = useCallback(() => {
    setRequest(null);
    announce('El cobro venció. Genera uno nuevo para pagar.');
  }, []);

  const charge = async (channel: 'qr' | 'push' | 'link', phone?: string) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.requestPayment(quote.id, channel, phone);
      setRequest(r);
      if (channel === 'link' && r.linkUrl) {
        announce('Te llevamos a la página de pago de Pey.');
        window.location.assign(r.linkUrl);
        return;
      }
      announce(
        channel === 'qr'
          ? `Código QR CoDi listo por ${formatMoney(r.amount)}. Escanéalo desde tu app del banco.`
          : `Enviamos la solicitud de pago a ${r.phoneMasked ?? 'tu celular'}. Ábrela en tu app del banco.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar el cobro');
    } finally {
      setBusy(false);
    }
  };

  const onPush = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const phone = formText(new FormData(e.currentTarget), 'phone');
    void charge('push', phone);
  };

  return (
    <section className="card pay" aria-labelledby="pay-title">
      <h2 id="pay-title">
        Pagar {label}: <span className="amount">{formatMoney(quote.due.amount)}</span>
      </h2>
      <p className="muted">
        Con CoDi el dinero llega al momento, sin comisiones para ti y desde tu app del banco.
      </p>

      {returned && (
        <p className="lead" data-testid="returned-from-link">
          Recibimos tu regreso de la página de pago. En cuanto el banco confirme, esta pantalla cambia sola.
        </p>
      )}
      {request ? (
        <div className="request" data-testid="active-request">
          {request.channel === 'PAYMENT_LINK' ? (
            <p className="big">
              💳 Paga {formatMoney(request.amount)} en la página segura de Pey.{' '}
              {request.linkUrl && <a href={request.linkUrl}>Ir a la página de pago</a>}
            </p>
          ) : request.channel === 'CODI_QR' && request.qrString ? (
            <>
              <Qr
                value={request.qrString}
                label={`Código QR CoDi para pagar ${formatMoney(request.amount)}`}
              />
              <p>Abre tu app del banco → CoDi → Escanear y paga {formatMoney(request.amount)}.</p>
            </>
          ) : (
            <p className="big">
              📲 Te llegó una solicitud por <strong>{formatMoney(request.amount)}</strong> a{' '}
              {request.phoneMasked}. Ábrela en tu app del banco y acepta.
            </p>
          )}
          <Countdown until={request.expiresAt} onExpire={expire} />
          <p className="muted">Esta pantalla se actualiza sola en cuanto el banco confirme.</p>
          {simulator && (
            <button
              type="button"
              className="simulate"
              onClick={() => {
                void api.simulatePayment(request.id);
              }}
            >
              Simular pago del banco (demo)
            </button>
          )}
          <button
            type="button"
            className="link"
            onClick={() => {
              setRequest(null);
              setMode(null);
            }}
          >
            Usar otro método
          </button>
        </div>
      ) : (
        <>
          <div className="choices">
            <button type="button" className="primary" disabled={busy} onClick={() => void charge('qr')}>
              Pagar con QR CoDi
            </button>
            <button
              type="button"
              aria-expanded={mode === 'push'}
              aria-controls="push-form"
              onClick={() => {
                setMode(mode === 'push' ? null : 'push');
              }}
            >
              Cóbrame en mi celular
            </button>
            <button type="button" disabled={busy} onClick={() => void charge('link')}>
              Pagar con tarjeta u otro método
            </button>
          </div>
          {mode === 'push' && (
            <form id="push-form" onSubmit={onPush}>
              <div className="field">
                <label htmlFor="phone">Tu celular</label>
                <span id="pay-phone-hint" className="hint">
                  10 dígitos, el mismo de tu app del banco.
                </span>
                <input
                  id="phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel-national"
                  enterKeyHint="send"
                  required
                  pattern="(\D*\d){10}\D*|\D*52(\D*\d){10}\D*"
                  aria-describedby="pay-phone-hint"
                  data-error="pay-phone-error"
                />
                <span id="pay-phone-error" className="error-msg">
                  El celular debe tener 10 dígitos.
                </span>
              </div>
              <button className="primary" type="submit" disabled={busy}>
                Enviar solicitud de {formatMoney(quote.due.amount)}
              </button>
            </form>
          )}
        </>
      )}
      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
