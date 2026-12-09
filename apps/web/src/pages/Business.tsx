import { type SubmitEvent, useEffect, useId, useRef, useState } from 'react';
import { api, ApiError, type LoyaltyView, type OrderView, type QuoteDraft, type QuoteView } from '../api';
import { AdminGate } from '../components/AdminGate';
import { Dictation } from '../components/Dictation';
import { OrdersInbox } from '../components/OrdersInbox';
import { Stamps } from '../components/Stamps';
import { Layout } from '../components/Layout';
import { Qr } from '../components/Qr';
import { useAdminSession } from '../lib/admin-session';
import { announce } from '../lib/announcer';
import { formatMoney, phoneDigits, previewTotals, whatsappLink } from '../lib/format';
import { navigate } from '../lib/router';

interface ItemDraft {
  key: number;
  description: string;
  quantity: string;
  unitPrice: string;
}

const DEPOSITS: readonly number[] = [30, 50, 100];
let nextKey = 1;
const emptyItem = (): ItemDraft => ({ key: nextKey++, description: '', quantity: '1', unitPrice: '' });

export function Business() {
  return (
    <Layout title="Nueva cotización">
      <AdminGate>
        <QuoteForm />
      </AdminGate>
    </Layout>
  );
}

function QuoteForm() {
  const { reject } = useAdminSession();
  const [items, setItems] = useState<ItemDraft[]>([emptyItem()]);
  const [deposit, setDeposit] = useState<number>(50);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [title, setTitle] = useState('');
  const [loyalty, setLoyalty] = useState<LoyaltyView | null>(null);
  const [redeem, setRedeem] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ quote: QuoteView; url: string; phone?: string } | null>(null);
  // Pedido del QR o WhatsApp del que sale esta cotización (se liga al crearla).
  const [orderId, setOrderId] = useState<string | null>(null);
  const [inboxKey, setInboxKey] = useState(0);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const resultRef = useRef<HTMLHeadingElement>(null);
  const formId = useId();

  const discountPercent = redeem && loyalty ? loyalty.rewardPercent : 0;
  const totals = previewTotals(
    items.map((i) => ({ quantity: Number(i.quantity) || 0, unitPrice: Number(i.unitPrice) || 0 })),
    deposit,
    discountPercent,
  );

  // Tarjeta de sellos: se consulta en cuanto el celular tiene 10 dígitos.
  const phone = phoneDigits(customerPhone);
  useEffect(() => {
    if (phone.length !== 10) return;
    let cancelled = false;
    api
      .loyalty(phone)
      .then((card) => {
        if (cancelled) return;
        setLoyalty(card);
        if (card.rewardsAvailable > 0) {
          announce(`Cliente frecuente: tiene una recompensa de ${card.rewardPercent} % disponible.`);
        }
      })
      .catch(() => {
        if (!cancelled) setLoyalty(null);
      });
    return () => {
      cancelled = true;
      setLoyalty(null);
      setRedeem(false);
    };
  }, [phone]);

  const applyDraft = (draft: QuoteDraft) => {
    if (draft.title) setTitle(draft.title);
    if (draft.customerName) setCustomerName(draft.customerName);
    if (draft.customerPhone) setCustomerPhone(draft.customerPhone);
    if (draft.depositPercent) setDeposit(draft.depositPercent);
    if (draft.items.length > 0) {
      setItems(
        draft.items.map((i) => ({
          key: nextKey++,
          description: i.description,
          quantity: String(i.quantity),
          unitPrice: i.unitPrice > 0 ? String(i.unitPrice) : '',
        })),
      );
    }
  };

  /** Del pedido a la cotización: cliente del pedido + borrador de la IA sobre lo que pidió. */
  const quoteFromOrder = async (order: OrderView) => {
    setOrderId(order.id);
    setCustomerName(order.customerName);
    setCustomerPhone(order.customerPhone);
    try {
      const { draft } = await api.draftQuote(order.description);
      applyDraft({ ...draft, customerName: order.customerName, customerPhone: order.customerPhone });
      announce(
        `Borrador listo para ${order.customerName} con ${String(draft.items.length)} conceptos. Revisa los precios y crea la cotización.`,
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        reject();
        return;
      }
      setTitle(order.description.slice(0, 120));
      announce(`Pedido de ${order.customerName} cargado. Agrega los conceptos y crea la cotización.`);
    }
    requestAnimationFrame(() => titleRef.current?.focus());
  };

  const update = (key: number, patch: Partial<ItemDraft>) => {
    setItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  };

  const onSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const phone = customerPhone.trim();
    setBusy(true);
    setError(null);
    try {
      const res = await api.createQuote({
        title: title.trim(),
        customerName: customerName.trim(),
        ...(phone ? { customerPhone: phone } : {}),
        depositPercent: deposit,
        ...(discountPercent > 0 ? { redeemReward: true } : {}),
        ...(orderId ? { orderId } : {}),
        items: items.map((i) => ({
          description: i.description,
          quantity: Number(i.quantity),
          unitPrice: Number(i.unitPrice),
        })),
      });
      setCreated({ quote: res.quote, url: res.customerUrl, ...(phone ? { phone } : {}) });
      setOrderId(null);
      setInboxKey((k) => k + 1);
      announce(`Cotización creada por ${formatMoney(res.quote.total)}. Comparte el enlace con tu cliente.`);
      requestAnimationFrame(() => resultRef.current?.focus());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        reject();
        return;
      }
      setError(err instanceof Error ? err.message : 'No se pudo crear la cotización');
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    const { quote, url, phone } = created;
    const local = new URL(url).pathname;
    return (
      <section className="card" aria-labelledby="created-title">
        <h1 id="created-title" ref={resultRef} tabIndex={-1}>
          Cotización lista
        </h1>
        <p className="lead">
          {quote.customerName} · {quote.title} · <strong>{formatMoney(quote.total)}</strong> (anticipo{' '}
          {formatMoney(quote.deposit)})
        </p>
        <div className="share">
          <Qr
            value={url}
            label={`Código QR con el enlace de la cotización de ${quote.customerName}`}
            size={200}
          />
          <div className="stack">
            <label htmlFor="link">Enlace para el cliente</label>
            <input
              id="link"
              readOnly
              value={url}
              onFocus={(e) => {
                e.currentTarget.select();
              }}
            />
            <a
              className="button whatsapp"
              href={whatsappLink(phone, quote.customerName, url)}
              target="_blank"
              rel="noreferrer"
            >
              Enviar por WhatsApp
            </a>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(url).then(() => {
                  announce('Enlace copiado');
                });
              }}
            >
              Copiar enlace
            </button>
            <a
              className="button"
              href={local}
              onClick={(e) => {
                e.preventDefault();
                navigate(local);
              }}
            >
              Ver como cliente
            </a>
            <a
              className="button"
              href={`/presentador?cotizacion=${quote.id}`}
              onClick={(e) => {
                e.preventDefault();
                navigate(`/presentador?cotizacion=${quote.id}`);
              }}
            >
              Proyectar recorrido
            </a>
          </div>
        </div>
        <button
          type="button"
          className="link"
          onClick={() => {
            setCreated(null);
            setItems([emptyItem()]);
            setTitle('');
            setCustomerName('');
            setCustomerPhone('');
            setDeposit(50);
            setOrderId(null);
          }}
        >
          Hacer otra cotización
        </button>
      </section>
    );
  }

  return (
    <section className="card" aria-labelledby={`${formId}-title`}>
      <h1 id={`${formId}-title`} ref={titleRef} tabIndex={-1}>
        Nueva cotización
      </h1>
      <p className="lead">El trabajo arranca solo en cuanto el banco confirme el anticipo.</p>
      <OrdersInbox onQuote={quoteFromOrder} refreshKey={inboxKey} />
      {orderId && (
        <p className="badge" data-testid="from-order">
          Cotizando un pedido de {customerName}
        </p>
      )}
      <form onSubmit={(e) => void onSubmit(e)} aria-labelledby={`${formId}-title`}>
        <Dictation onDraft={applyDraft} />
        <fieldset>
          <legend>Cliente</legend>
          <div className="field">
            <label htmlFor="customerName">
              Nombre <span aria-hidden="true">*</span>
            </label>
            <input
              id="customerName"
              name="customerName"
              autoComplete="off"
              required
              maxLength={120}
              value={customerName}
              onChange={(e) => {
                setCustomerName(e.target.value);
              }}
              data-error="name-error"
            />
            <span id="name-error" className="error-msg">
              Escribe el nombre del cliente.
            </span>
          </div>
          <div className="field">
            <label htmlFor="customerPhone">Celular (opcional)</label>
            <span id="phone-hint" className="hint">
              10 dígitos. Sirve para cobrarle directo en su app del banco.
            </span>
            <input
              id="customerPhone"
              name="customerPhone"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              pattern="(\D*\d){10}\D*|\D*52(\D*\d){10}\D*"
              aria-describedby="phone-hint"
              value={customerPhone}
              onChange={(e) => {
                setCustomerPhone(e.target.value);
              }}
              data-error="phone-error"
            />
            <span id="phone-error" className="error-msg">
              El celular debe tener 10 dígitos.
            </span>
          </div>
          {loyalty && (
            <div className="loyalty-box" data-testid="loyalty-box">
              <Stamps loyalty={loyalty} />
              {loyalty.rewardsAvailable > 0 ? (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={redeem}
                    onChange={(e) => {
                      setRedeem(e.target.checked);
                    }}
                  />
                  <span>Aplicar recompensa: {loyalty.rewardPercent} % de descuento</span>
                </label>
              ) : (
                <p className="hint">
                  Con cada trabajo pagado gana un sello; al juntar {loyalty.goal} recibe{' '}
                  {loyalty.rewardPercent} % en el siguiente.
                </p>
              )}
            </div>
          )}
        </fieldset>

        <fieldset>
          <legend>Trabajo</legend>
          <div className="field">
            <label htmlFor="title">
              ¿Qué se va a hacer? <span aria-hidden="true">*</span>
            </label>
            <input
              id="title"
              name="title"
              required
              maxLength={120}
              placeholder="Ej. Cambio de calentador"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
              }}
              data-error="title-error"
            />
            <span id="title-error" className="error-msg">
              Describe el trabajo en pocas palabras.
            </span>
          </div>

          {items.map((item, index) => (
            <div className="item-row" key={item.key} role="group" aria-label={`Concepto ${index + 1}`}>
              <div className="field grow">
                <label htmlFor={`desc-${item.key}`}>Descripción</label>
                <input
                  id={`desc-${item.key}`}
                  required
                  maxLength={200}
                  value={item.description}
                  onChange={(e) => {
                    update(item.key, { description: e.target.value });
                  }}
                  data-error={`desc-error-${item.key}`}
                />
                <span id={`desc-error-${item.key}`} className="error-msg">
                  Describe el concepto.
                </span>
              </div>
              <div className="field qty">
                <label htmlFor={`qty-${item.key}`}>Cantidad</label>
                <input
                  id={`qty-${item.key}`}
                  type="text"
                  inputMode="numeric"
                  pattern="[1-9][0-9]{0,3}"
                  required
                  value={item.quantity}
                  onChange={(e) => {
                    update(item.key, { quantity: e.target.value });
                  }}
                  data-error={`qty-error-${item.key}`}
                />
                <span id={`qty-error-${item.key}`} className="error-msg">
                  Número entero.
                </span>
              </div>
              <div className="field price">
                <label htmlFor={`price-${item.key}`}>Precio ($)</label>
                <input
                  id={`price-${item.key}`}
                  type="text"
                  inputMode="decimal"
                  pattern="[0-9]+(\.[0-9]{1,2})?"
                  required
                  value={item.unitPrice}
                  onChange={(e) => {
                    update(item.key, { unitPrice: e.target.value });
                  }}
                  data-error={`price-error-${item.key}`}
                />
                <span id={`price-error-${item.key}`} className="error-msg">
                  Precio en pesos, ej. 850.50
                </span>
              </div>
              {items.length > 1 && (
                <button
                  type="button"
                  className="icon"
                  onClick={() => {
                    setItems((prev) => prev.filter((i) => i.key !== item.key));
                    announce(`Concepto ${index + 1} eliminado`);
                  }}
                >
                  Quitar <span className="visually-hidden">concepto {index + 1}</span>
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            onClick={() => {
              setItems((prev) => [...prev, emptyItem()]);
            }}
          >
            + Agregar concepto
          </button>
        </fieldset>

        <fieldset>
          <legend>Anticipo que arranca el trabajo</legend>
          <div className="segmented">
            {(DEPOSITS.includes(deposit) ? DEPOSITS : [...DEPOSITS, deposit].sort((a, b) => a - b)).map(
              (pct) => (
                <span key={pct}>
                  <input
                    type="radio"
                    id={`dep-${pct}`}
                    name="deposit"
                    value={pct}
                    checked={deposit === pct}
                    onChange={() => {
                      setDeposit(pct);
                    }}
                  />
                  <label htmlFor={`dep-${pct}`}>{pct === 100 ? 'Pago completo' : `${pct}%`}</label>
                </span>
              ),
            )}
          </div>
        </fieldset>

        <dl className="totals" aria-label="Resumen">
          {totals.discount > 0 && (
            <div>
              <dt>Descuento de lealtad ({discountPercent} %)</dt>
              <dd>−{formatMoney(totals.discount)}</dd>
            </div>
          )}
          <div>
            <dt>Total</dt>
            <dd>{formatMoney(totals.total)}</dd>
          </div>
          <div>
            <dt>Anticipo</dt>
            <dd>{formatMoney(totals.deposit)}</dd>
          </div>
        </dl>

        {error && (
          <p className="error-banner" role="alert">
            {error}
          </p>
        )}
        <button className="primary" type="submit" disabled={busy}>
          {busy ? 'Creando…' : 'Crear cotización y enlace'}
        </button>
      </form>
    </section>
  );
}
