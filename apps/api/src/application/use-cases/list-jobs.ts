import type { Job } from '../../domain/job.js';
import type { JobRepository } from '../ports.js';

export interface JobView {
  id: string;
  quoteId: string;
  crew: string;
  title: string;
  customerName: string;
  dispatchedAt: string;
}

export const toJobView = (j: Job): JobView => ({
  id: j.id,
  quoteId: j.quoteId,
  crew: j.crew,
  title: j.title,
  customerName: j.customerName,
  dispatchedAt: j.dispatchedAt.toISOString(),
});

/** Tablero del equipo: trabajos que arrancaron porque el pago se confirmó. */
export class ListJobs {
  constructor(private readonly jobs: JobRepository) {}

  execute(): JobView[] {
    return this.jobs.list().map(toJobView);
  }
}
