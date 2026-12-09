import { paymentToStartMs, type Job, type PaymentVia } from '../../domain/job.js';
import type { JobRepository } from '../ports.js';

export interface JobView {
  id: string;
  quoteId: string;
  crew: string;
  title: string;
  customerName: string;
  dispatchedAt: string;
  paymentToStartMs: number | null;
  via: PaymentVia | null;
  acknowledgedAt: string | null;
  completedAt: string | null;
}

export const toJobView = (j: Job): JobView => ({
  id: j.id,
  quoteId: j.quoteId,
  crew: j.crew,
  title: j.title,
  customerName: j.customerName,
  dispatchedAt: j.dispatchedAt.toISOString(),
  paymentToStartMs: paymentToStartMs(j),
  via: j.via ?? null,
  acknowledgedAt: j.acknowledgedAt?.toISOString() ?? null,
  completedAt: j.completedAt?.toISOString() ?? null,
});

/** Tablero del equipo: trabajos que arrancaron porque el pago se confirmó. */
export class ListJobs {
  constructor(private readonly jobs: JobRepository) {}

  execute(): JobView[] {
    return this.jobs.list().map(toJobView);
  }
}
