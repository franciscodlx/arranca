import type { DomainEvent } from '../../domain/events.js';
import { paymentToStartMs, type Job, type PaymentVia } from '../../domain/job.js';
import { LoyaltyCard, type LoyaltyPolicy } from '../../domain/loyalty.js';
import type { Money } from '../../domain/money.js';
import { markRequestPaid, type PaymentChannel, type PaymentRequest } from '../../domain/payment-request.js';
import type {
  Clock,
  CrewRoster,
  IdGenerator,
  JobRepository,
  LoyaltyRepository,
  PaymentLedger,
  PaymentRequestRepository,
  QuoteRepository,
} from '../ports.js';

export interface ConfirmedPayment {
  transactionId: string;
  amount: Money;
  channel: PaymentChannel;
  paidAt: Date;
  via: PaymentVia;
}

export type ApplyOutcome = 'applied' | 'duplicate' | 'unmatched';

export interface ApplyResult {
  outcome: ApplyOutcome;
  quoteId?: string;
  events: DomainEvent[];
}

export interface PaymentApplierDeps {
  quotes: QuoteRepository;
  requests: PaymentRequestRepository;
  jobs: JobRepository;
  ledger: PaymentLedger;
  roster: CrewRoster;
  ids: IdGenerator;
  clock: Clock;
  loyalty: LoyaltyRepository;
  loyaltyPolicy: LoyaltyPolicy;
}

/**
 * Aplica un pago YA confirmado a su cobro. Es el único camino al cumplimiento: lo usan el webhook
 * y la conciliación, así que las garantías de «una sola vez» (ADR 0002) valen para los dos.
 * Debe llamarse dentro de una UnitOfWork; quien llama publica los eventos tras el commit.
 */
export class PaymentApplier {
  constructor(private readonly deps: PaymentApplierDeps) {}

  apply(request: PaymentRequest, payment: ConfirmedPayment): ApplyResult {
    const { quotes, requests, jobs, ledger, roster, ids, clock, loyalty, loyaltyPolicy } = this.deps;
    const quote = quotes.findById(request.quoteId);
    if (!quote) return { outcome: 'unmatched', events: [] };

    const fresh = ledger.recordOnce({
      transactionId: payment.transactionId,
      quoteId: quote.id,
      amount: payment.amount,
      channel: payment.channel,
    });
    const events = fresh ? quote.applyPayment(payment) : [];
    if (events.length === 0) return { outcome: 'duplicate', quoteId: quote.id, events: [] };

    if (events.some((e) => e.type === 'WorkStarted') && !jobs.findByQuoteId(quote.id)) {
      const job: Job = {
        id: ids.newId(),
        quoteId: quote.id,
        crew: roster.next(),
        title: quote.title,
        customerName: quote.customerName,
        dispatchedAt: clock.now(),
        paidAt: payment.paidAt,
        quotedAt: quote.createdAt,
        via: payment.via,
      };
      jobs.insert(job);
      events.push({
        type: 'JobDispatched',
        quoteId: quote.id,
        jobId: job.id,
        crew: job.crew,
        paymentToStartMs: paymentToStartMs(job),
        via: payment.via,
        occurredAt: job.dispatchedAt,
      });
    }

    // Lealtad: un sello por trabajo pagado completo, solo si conocemos el celular del cliente.
    const fullyPaid = events.find((e) => e.type === 'QuoteFullyPaid');
    if (fullyPaid && quote.customerPhone) {
      const card = loyalty.find(quote.customerPhone) ?? LoyaltyCard.empty(quote.customerPhone, loyaltyPolicy);
      if (card.stamp(quote.id)) {
        loyalty.save(card);
        events.push({
          type: 'LoyaltyStampEarned',
          quoteId: quote.id,
          progress: card.progress,
          goal: card.goal,
          rewardUnlocked: card.justUnlocked,
          occurredAt: fullyPaid.occurredAt,
        });
      }
    }

    quotes.save(quote);
    requests.save(markRequestPaid(request));
    return { outcome: 'applied', quoteId: quote.id, events };
  }
}
