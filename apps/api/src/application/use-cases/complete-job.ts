import type { DomainEvent } from '../../domain/events.js';
import { NotFoundError } from '../errors.js';
import type { Clock, EventPublisher, JobRepository, QuoteRepository } from '../ports.js';
import type { RequestPayment } from './request-payment.js';

/**
 * Qué pasó con el saldo al terminar:
 * - sent: se mandó la solicitud CoDi al celular del cliente.
 * - no-phone: la cotización no tiene celular; el cliente paga desde su enlace.
 * - nothing-due: ya estaba todo pagado.
 * - failed: Pey no aceptó la solicitud; el cliente puede pagar desde su enlace.
 * - already-completed: ya estaba terminado; no se manda otra solicitud.
 */
export type BalanceOutcome = 'sent' | 'no-phone' | 'nothing-due' | 'failed' | 'already-completed';

export interface CompleteJobResult {
  completed: boolean;
  balance: BalanceOutcome;
  /** Celular enmascarado al que se mandó la solicitud. */
  phoneMasked?: string;
  amount?: number;
}

export interface CompleteJobDeps {
  jobs: JobRepository;
  quotes: QuoteRepository;
  requestPayment: RequestPayment;
  publisher: EventPublisher;
  clock: Clock;
  onBalanceError?: (error: unknown) => void;
}

/**
 * Cobro al entregar (caso 05, ADR 0014): la cuadrilla marca el trabajo como terminado en la obra y
 * Arranca le manda al cliente la solicitud CoDi del saldo a su celular. El pago entra por el mismo
 * camino de siempre (webhook o conciliación → PaymentApplier), así que liquidar y sellar la tarjeta
 * de lealtad siguen ocurriendo una sola vez.
 */
export class CompleteJob {
  constructor(private readonly deps: CompleteJobDeps) {}

  async execute(jobId: string): Promise<CompleteJobResult> {
    const { jobs, quotes, clock, publisher } = this.deps;
    const job = jobs.findById(jobId);
    if (!job) throw new NotFoundError('Trabajo');

    const at = clock.now();
    const completed = jobs.complete(jobId, at);
    if (completed) {
      const event: DomainEvent = {
        type: 'JobCompleted',
        quoteId: job.quoteId,
        jobId: job.id,
        crew: job.crew,
        occurredAt: at,
      };
      publisher.publish([event]);
    }

    const quote = quotes.findById(job.quoteId);
    if (!quote || quote.status === 'PAID_IN_FULL' || quote.balance.isZero()) {
      return { completed, balance: 'nothing-due' };
    }
    // Pulsar dos veces no manda dos solicitudes: solo se cobra al marcar el trabajo como terminado.
    if (!completed) return { completed, balance: 'already-completed' };
    if (!quote.customerPhone) return { completed, balance: 'no-phone' };

    try {
      const request = await this.deps.requestPayment.execute({ quoteId: quote.id, channel: 'CODI_PUSH' });
      return {
        completed,
        balance: 'sent',
        ...(request.phoneMasked ? { phoneMasked: request.phoneMasked } : {}),
        amount: request.amount.toPesos(),
      };
    } catch (error) {
      this.deps.onBalanceError?.(error);
      return { completed, balance: 'failed' };
    }
  }
}
