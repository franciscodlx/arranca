import type { Job } from '../../domain/job.js';
import type { PaymentChannel, PaymentPurpose, PaymentRequest } from '../../domain/payment-request.js';
import type { Quote, QuoteStatus } from '../../domain/quote.js';
import { NotFoundError } from '../errors.js';
import type { GetLoyaltySummary, LoyaltyView } from './loyalty-summary.js';
import type { JobRepository, PaymentRequestRepository, QuoteRepository } from '../ports.js';

/** Lo que ve el cliente en su enlace. Montos en pesos; nada de datos internos sensibles. */
export interface QuoteView {
  id: string;
  numRef: string;
  title: string;
  customerName: string;
  status: QuoteStatus;
  items: { description: string; quantity: number; unitPrice: number; subtotal: number }[];
  subtotal: number;
  discountPercent: number;
  discount: number;
  total: number;
  depositPercent: number;
  deposit: number;
  paid: number;
  balance: number;
  due: { amount: number; purpose: PaymentPurpose };
  payments: { amount: number; channel: PaymentChannel; paidAt: string }[];
  job: {
    crew: string;
    dispatchedAt: string;
    acknowledgedAt: string | null;
    completedAt: string | null;
  } | null;
  activeRequest: PaymentRequestView | null;
  startedAt: string | null;
  createdAt: string;
  /** Tarjeta de sellos del cliente (solo si la cotización tiene celular). */
  loyalty: LoyaltyView | null;
}

export interface PaymentRequestView {
  id: string;
  channel: PaymentChannel;
  purpose: PaymentPurpose;
  amount: number;
  status: PaymentRequest['status'];
  qrString: string | null;
  phoneMasked: string | null;
  /** Página de pago de Pey (solo enlace). */
  linkUrl: string | null;
  createdAt: string;
  expiresAt: string;
}

export function toPaymentRequestView(r: PaymentRequest): PaymentRequestView {
  return {
    id: r.id,
    channel: r.channel,
    purpose: r.purpose,
    amount: r.amount.toPesos(),
    status: r.status,
    qrString: r.qrString ?? null,
    phoneMasked: r.phoneMasked ?? null,
    linkUrl: r.linkUrl ?? null,
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
  };
}

export function toQuoteView(
  quote: Quote,
  job: Job | null,
  active: PaymentRequest | null,
  loyalty: LoyaltyView | null = null,
): QuoteView {
  const due = quote.amountDueNow();
  return {
    id: quote.id,
    numRef: quote.numRef,
    title: quote.title,
    customerName: quote.customerName,
    status: quote.status,
    items: quote.items.map((i) => ({
      description: i.description,
      quantity: i.quantity,
      unitPrice: i.unitPrice.toPesos(),
      subtotal: i.unitPrice.multiply(i.quantity).toPesos(),
    })),
    subtotal: quote.subtotal.toPesos(),
    discountPercent: quote.discountPercent,
    discount: quote.discount.toPesos(),
    total: quote.total.toPesos(),
    depositPercent: quote.depositPercent,
    deposit: quote.deposit.toPesos(),
    paid: quote.paid.toPesos(),
    balance: quote.balance.toPesos(),
    due: { amount: due.amount.toPesos(), purpose: due.purpose },
    payments: quote.payments.map((p) => ({
      amount: p.amount.toPesos(),
      channel: p.channel,
      paidAt: p.paidAt.toISOString(),
    })),
    job: job
      ? {
          crew: job.crew,
          dispatchedAt: job.dispatchedAt.toISOString(),
          acknowledgedAt: job.acknowledgedAt?.toISOString() ?? null,
          completedAt: job.completedAt?.toISOString() ?? null,
        }
      : null,
    activeRequest: active ? toPaymentRequestView(active) : null,
    startedAt: quote.startedAt?.toISOString() ?? null,
    createdAt: quote.createdAt.toISOString(),
    loyalty,
  };
}

export class GetQuoteView {
  constructor(
    private readonly quotes: QuoteRepository,
    private readonly requests: PaymentRequestRepository,
    private readonly jobs: JobRepository,
    private readonly clock: { now(): Date },
    private readonly loyalty?: GetLoyaltySummary,
  ) {}

  execute(quoteId: string): QuoteView {
    const quote = this.quotes.findById(quoteId);
    if (!quote) throw new NotFoundError('Cotización');
    const now = this.clock.now().getTime();
    const active =
      this.requests
        .listByQuote(quote.id)
        .filter((r) => r.status === 'PENDING' && r.expiresAt.getTime() > now)
        .at(-1) ?? null;
    return toQuoteView(
      quote,
      this.jobs.findByQuoteId(quote.id),
      quote.status === 'PAID_IN_FULL' ? null : active,
      quote.customerPhone && this.loyalty ? this.loyalty.byKey(quote.customerPhone) : null,
    );
  }
}
