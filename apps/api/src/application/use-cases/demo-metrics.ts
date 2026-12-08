import { summarizeJobs, type JobMetrics } from '../../domain/metrics.js';
import type { JobRepository, PaymentLedger, WebhookInbox } from '../ports.js';

export interface DemoMetrics extends JobMetrics {
  payments: number;
  collectedCents: number;
  /** Cargos que llegaron más de una vez y no se cumplieron dos veces (reenvíos + mismo cargo). */
  duplicatesBlocked: number;
  generatedAt: string;
}

/**
 * Métricas del recorrido para el modo presentador, calculadas desde lo que ya está guardado:
 * nada de analítica externa, y los números sobreviven a un reinicio.
 */
export class GetDemoMetrics {
  constructor(
    private readonly jobs: JobRepository,
    private readonly ledger: PaymentLedger,
    private readonly inbox: WebhookInbox,
    private readonly now: () => Date,
  ) {}

  execute(): DemoMetrics {
    const totals = this.ledger.totals();
    const inbox = this.inbox.counts();
    return {
      ...summarizeJobs(this.jobs.list()),
      payments: totals.count,
      collectedCents: totals.amount.cents,
      duplicatesBlocked: inbox.redeliveries + (inbox.byOutcome['duplicate'] ?? 0),
      generatedAt: this.now().toISOString(),
    };
  }
}
