import type { DomainEvent } from '../../domain/events.js';
import type { Job } from '../../domain/job.js';
import { markRequestPaid, type PaymentRequest } from '../../domain/payment-request.js';
import type {
  Clock,
  CrewRoster,
  EventPublisher,
  IdGenerator,
  JobRepository,
  NotificationReader,
  PaymentGateway,
  PaymentLedger,
  PaymentRequestRepository,
  QuoteRepository,
  UnitOfWork,
  VerifiedNotification,
  WebhookInbox,
} from '../ports.js';

/**
 * Resultado de procesar una entrega:
 * - applied: el pago se aplicó (y quizá arrancó el trabajo).
 * - duplicate: entrega o cargo ya procesado; no se vuelve a cumplir.
 * - ignored: evento que no nos interesa (p. ej. bank.account.updated).
 * - unmatched: pago válido que no corresponde a ningún cobro nuestro.
 * - unconfirmed: el servidor de Pey aún no da la transacción como PAID; se pide reintento.
 */
export type NotificationOutcome = 'applied' | 'duplicate' | 'ignored' | 'unmatched' | 'unconfirmed';

export interface NotificationResult {
  outcome: NotificationOutcome;
  quoteId?: string;
  events: DomainEvent[];
}

export interface HandlePaymentNotificationDeps {
  reader: NotificationReader;
  gateway: PaymentGateway;
  quotes: QuoteRepository;
  requests: PaymentRequestRepository;
  jobs: JobRepository;
  ledger: PaymentLedger;
  inbox: WebhookInbox;
  uow: UnitOfWork;
  publisher: EventPublisher;
  roster: CrewRoster;
  ids: IdGenerator;
  clock: Clock;
  /** Re-consultar la transacción en Pey antes de cumplir (ADR 0002). */
  confirmWithProvider: boolean;
}

/**
 * El corazón del reto: «confirma el pago en el servidor y evita cumplir dos veces el mismo cargo».
 *
 * 1. Autentica la firma (Standard Webhooks) sobre el cuerpo crudo.
 * 2. Deduplica por webhook-id (bandeja de entrada).
 * 3. Confirma la transacción contra la API de Pey (opcional, activado en producción).
 * 4. En UNA transacción: registra el cargo (PK = transactionId), aplica el pago a la cotización,
 *    crea el trabajo y activa la cuadrilla si el anticipo quedó cubierto.
 * 5. Publica los hechos solo después de confirmar (las pantallas en vivo nunca ven algo que se revirtió).
 */
export class HandlePaymentNotification {
  constructor(private readonly deps: HandlePaymentNotificationDeps) {}

  async execute(rawBody: string, headers: Record<string, string | undefined>): Promise<NotificationResult> {
    const { reader, inbox, uow } = this.deps;
    const notification = reader.read(rawBody, headers);

    if (inbox.has(notification.deliveryId)) return { outcome: 'duplicate', events: [] };

    if (notification.kind === 'other') {
      uow.run(() => {
        inbox.record(notification.deliveryId, notification.eventType, 'ignored');
      });
      return { outcome: 'ignored', events: [] };
    }

    let amount = notification.amount;
    if (this.deps.confirmWithProvider) {
      const tx = await this.deps.gateway.getTransaction(notification.transactionId);
      // Sin registrar en la bandeja: si Pey reintenta, se vuelve a confirmar.
      if (tx?.status !== 'PAID') return { outcome: 'unconfirmed', events: [] };
      amount = tx.amount;
    }

    const result = uow.run(() => this.apply({ ...notification, amount }));
    this.deps.publisher.publish(result.events);
    return result;
  }

  private apply(n: Extract<VerifiedNotification, { kind: 'payment_received' }>): NotificationResult {
    const { inbox, ledger, quotes, requests, jobs, roster, ids, clock } = this.deps;

    // Re-chequeo dentro de la transacción: dos entregas simultáneas no pasan ambas.
    if (inbox.has(n.deliveryId)) return { outcome: 'duplicate', events: [] };

    const request = this.match(n);
    if (!request) {
      inbox.record(n.deliveryId, n.eventType, 'unmatched');
      return { outcome: 'unmatched', events: [] };
    }
    const quote = quotes.findById(request.quoteId);
    if (!quote) {
      inbox.record(n.deliveryId, n.eventType, 'unmatched');
      return { outcome: 'unmatched', events: [] };
    }

    const fresh = ledger.recordOnce({
      transactionId: n.transactionId,
      quoteId: quote.id,
      amount: n.amount,
      channel: n.channel,
    });
    const events = fresh
      ? quote.applyPayment({
          transactionId: n.transactionId,
          amount: n.amount,
          channel: n.channel,
          paidAt: n.paidAt,
        })
      : [];
    if (events.length === 0) {
      inbox.record(n.deliveryId, n.eventType, 'duplicate');
      return { outcome: 'duplicate', quoteId: quote.id, events: [] };
    }

    if (events.some((e) => e.type === 'WorkStarted') && !jobs.findByQuoteId(quote.id)) {
      const job: Job = {
        id: ids.newId(),
        quoteId: quote.id,
        crew: roster.next(),
        title: quote.title,
        customerName: quote.customerName,
        dispatchedAt: clock.now(),
      };
      jobs.insert(job);
      events.push({
        type: 'JobDispatched',
        quoteId: quote.id,
        jobId: job.id,
        crew: job.crew,
        occurredAt: job.dispatchedAt,
      });
    }

    quotes.save(quote);
    requests.save(markRequestPaid(request));
    inbox.record(n.deliveryId, n.eventType, 'applied');
    return { outcome: 'applied', quoteId: quote.id, events };
  }

  /** Casa el pago con nuestro cobro: primero por metadata propia, luego por las referencias de Pey. */
  private match(n: Extract<VerifiedNotification, { kind: 'payment_received' }>): PaymentRequest | null {
    const { requests } = this.deps;
    const byMetadata = n.externalMetadata['paymentRequestId'];
    const candidate =
      (byMetadata ? requests.findById(byMetadata) : null) ??
      (n.codiQrId ? requests.findByCodiQrId(n.codiQrId) : null) ??
      requests.findByProviderTransactionId(n.transactionId);
    if (!candidate) return null;
    const quoteFromMetadata = n.externalMetadata['quoteId'];
    if (quoteFromMetadata && quoteFromMetadata !== candidate.quoteId) return null;
    return candidate;
  }
}
