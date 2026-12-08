import type { DomainEvent } from '../../domain/events.js';
import type { PaymentRequest } from '../../domain/payment-request.js';
import type {
  Clock,
  ConfirmedTransaction,
  EventPublisher,
  PaymentGateway,
  PaymentRequestRepository,
  UnitOfWork,
} from '../ports.js';
import type { PaymentApplier } from './payment-applier.js';

export interface ReconcileResult {
  checked: number;
  applied: number;
  failed: number;
}

export interface ReconcilePaymentsDeps {
  gateway: PaymentGateway;
  requests: PaymentRequestRepository;
  uow: UnitOfWork;
  publisher: EventPublisher;
  applier: PaymentApplier;
  clock: Clock;
  /** Margen después de la expiración en que todavía se pregunta (el banco puede tardar). */
  graceSeconds: number;
  onError?: (request: PaymentRequest, error: unknown) => void;
}

/**
 * Red de seguridad del webhook (ADR 0008): pregunta a Pey por los cobros pendientes y aplica
 * lo que ya esté PAID por el mismo PaymentApplier. Si el webhook llega después, el libro lo
 * marca como duplicado: el trabajo nunca arranca dos veces, sin importar quién llegue primero.
 */
export class ReconcilePayments {
  private running = false;

  constructor(private readonly deps: ReconcilePaymentsDeps) {}

  async execute(): Promise<ReconcileResult> {
    // Una sola corrida a la vez (el intervalo y el botón «Conciliar ahora» pueden coincidir).
    if (this.running) return { checked: 0, applied: 0, failed: 0 };
    this.running = true;
    try {
      const cutoff = new Date(this.deps.clock.now().getTime() - this.deps.graceSeconds * 1000);
      const pending = this.deps.requests.listPendingSince(cutoff);
      const result: ReconcileResult = { checked: pending.length, applied: 0, failed: 0 };
      for (const request of pending) {
        try {
          for (const tx of await this.paidTransactions(request)) {
            if (this.applyOne(request, tx)) result.applied += 1;
          }
        } catch (error) {
          result.failed += 1;
          this.deps.onError?.(request, error);
        }
      }
      return result;
    } finally {
      this.running = false;
    }
  }

  private async paidTransactions(request: PaymentRequest): Promise<ConfirmedTransaction[]> {
    const { gateway } = this.deps;
    if (request.channel === 'CODI_QR' && request.providerRef.codiQrId) {
      return (await gateway.listQrTransactions(request.providerRef.codiQrId)).filter(
        (t) => t.status === 'PAID',
      );
    }
    if (request.channel === 'CODI_PUSH' && request.providerRef.transactionId) {
      const tx = await gateway.getTransaction(request.providerRef.transactionId);
      return tx?.status === 'PAID' ? [tx] : [];
    }
    if (request.channel === 'PAYMENT_LINK' && request.providerRef.paymentLinkId) {
      return (await gateway.listPaymentLinkTransactions(request.providerRef.paymentLinkId)).filter(
        (t) => t.status === 'PAID',
      );
    }
    return [];
  }

  private applyOne(request: PaymentRequest, tx: ConfirmedTransaction): boolean {
    let events: DomainEvent[] = [];
    const outcome = this.deps.uow.run(() => {
      // Releer dentro de la transacción: el webhook pudo haberlo aplicado mientras preguntábamos.
      const current = this.deps.requests.findById(request.id) ?? request;
      const r = this.deps.applier.apply(current, {
        transactionId: tx.id,
        amount: tx.amount,
        channel: request.channel,
        paidAt: tx.paidAt ?? this.deps.clock.now(),
        via: 'conciliacion',
      });
      events = r.events;
      return r.outcome;
    });
    this.deps.publisher.publish(events);
    return outcome === 'applied';
  }
}
