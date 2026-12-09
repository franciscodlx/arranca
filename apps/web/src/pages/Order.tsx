import { type SubmitEvent, useEffect, useRef, useState } from 'react';
import { api, type ServerInfo } from '../api';
import { Layout } from '../components/Layout';
import { announce } from '../lib/announcer';
import { canDictate, startDictation } from '../lib/dictation';
import { businessWhatsappLink, formText } from '../lib/format';

/**
 * Página pública de pedidos (casos 01 y 02, ADR 0015): a la que llega el cliente desde el QR del
 * negocio o desde el enlace que le compartieron por WhatsApp. Sin cuenta ni contraseña.
 */
export function Order({ info }: { info: ServerInfo | null }) {
  const businessName = info?.businessName ?? 'el negocio';
  const [sent, setSent] = useState<{ phoneMasked: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [listening, setListening] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const before = useRef('');
  const doneRef = useRef<HTMLHeadingElement>(null);
  const micAvailable = canDictate();

  useEffect(() => () => stop.current?.(), []);

  const toggleMic = () => {
    if (listening) {
      stop.current?.();
      return;
    }
    before.current = description ? `${description} ` : '';
    setListening(true);
    stop.current = startDictation({
      onText: (finalText, interim) => {
        setDescription(`${before.current}${finalText}${interim}`.trimStart());
      },
      onError: (message) => {
        setError(message);
      },
      onEnd: () => {
        setListening(false);
        stop.current = null;
      },
    });
  };

  const onSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const r = await api.placeOrder({
        customerName: formText(data, 'customerName'),
        customerPhone: formText(data, 'customerPhone'),
        description: description.trim(),
        website: formText(data, 'website'),
      });
      setSent({ phoneMasked: r.phoneMasked });
      announce(`Pedido enviado. ${businessName} te mandará tu cotización por WhatsApp.`);
      requestAnimationFrame(() => doneRef.current?.focus());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar el pedido');
    } finally {
      setBusy(false);
    }
  };

  const whatsapp = info?.whatsapp ? businessWhatsappLink(info.whatsapp, businessName) : null;

  return (
    <Layout title={`Pide a ${businessName}`} nav={false}>
      {sent ? (
        <section className="card narrow" aria-labelledby="order-done">
          <h1 id="order-done" ref={doneRef} tabIndex={-1}>
            ¡Listo, recibimos tu pedido!
          </h1>
          <p>
            {businessName} lo revisa y te manda tu cotización por WhatsApp al {sent.phoneMasked}. Ahí mismo
            podrás pagar el anticipo con CoDi desde tu app del banco.
          </p>
          {whatsapp && (
            <a className="button whatsapp" href={whatsapp} target="_blank" rel="noreferrer">
              ¿Es urgente? Escríbenos por WhatsApp
            </a>
          )}
        </section>
      ) : (
        <section className="card narrow" aria-labelledby="order-title">
          <h1 id="order-title" tabIndex={-1}>
            Pide tu servicio a {businessName}
          </h1>
          <p className="lead">Cuéntanos qué necesitas y te mandamos la cotización por WhatsApp.</p>
          <form onSubmit={(e) => void onSubmit(e)} aria-labelledby="order-title">
            <div className="field">
              <label htmlFor="order-name">
                Tu nombre <span aria-hidden="true">*</span>
              </label>
              <input
                id="order-name"
                name="customerName"
                required
                minLength={2}
                maxLength={80}
                autoComplete="name"
                data-error="order-name-error"
              />
              <span id="order-name-error" className="error-msg">
                Escribe tu nombre.
              </span>
            </div>
            <div className="field">
              <label htmlFor="order-phone">
                Tu WhatsApp <span aria-hidden="true">*</span>
              </label>
              <span id="order-phone-hint" className="hint">
                10 dígitos. Ahí te llega la cotización.
              </span>
              <input
                id="order-phone"
                name="customerPhone"
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                required
                pattern="(\D*\d){10}\D*|\D*52(\D*\d){10}\D*"
                aria-describedby="order-phone-hint"
                data-error="order-phone-error"
              />
              <span id="order-phone-error" className="error-msg">
                El celular debe tener 10 dígitos.
              </span>
            </div>
            <div className="field">
              <label htmlFor="order-description">
                ¿Qué necesitas? <span aria-hidden="true">*</span>
              </label>
              <span id="order-description-hint" className="hint">
                Por ejemplo: «se me tapó la coladera del baño» o «cambiar dos contactos de la cocina».
              </span>
              <textarea
                id="order-description"
                name="description"
                required
                minLength={5}
                maxLength={1000}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                }}
                aria-describedby="order-description-hint"
                data-error="order-description-error"
              />
              <span id="order-description-error" className="error-msg">
                Cuéntanos qué necesitas.
              </span>
              {micAvailable && (
                <button type="button" aria-pressed={listening} onClick={toggleMic}>
                  {listening ? '⏹ Dejar de dictar' : '🎤 Dictar'}
                </button>
              )}
            </div>
            {/* Campo trampa para bots: fuera de la vista y del orden de tabulación. */}
            <div className="visually-hidden" aria-hidden="true">
              <label htmlFor="order-website">No llenes este campo</label>
              <input id="order-website" name="website" tabIndex={-1} autoComplete="off" />
            </div>
            <button className="primary" type="submit" disabled={busy}>
              Enviar pedido
            </button>
          </form>
          {whatsapp && (
            <p className="muted">
              ¿Prefieres escribir?{' '}
              <a href={whatsapp} target="_blank" rel="noreferrer">
                Mándanos un WhatsApp
              </a>
              .
            </p>
          )}
          {error && (
            <p className="error-banner" role="alert">
              {error}
            </p>
          )}
        </section>
      )}
    </Layout>
  );
}
