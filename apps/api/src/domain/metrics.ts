import { paymentToStartMs, quoteToStartMs, type Job } from './job.js';

export interface LatencyStats {
  samples: number;
  p50Ms: number | null;
  p95Ms: number | null;
  lastMs: number | null;
}

export interface JobMetrics {
  jobsStarted: number;
  /** Del cobro en el banco al trabajo arrancado: lo que tarda Arranca en reaccionar. */
  paymentToStart: LatencyStats;
  /** De la cotización al trabajo arrancado: el ciclo comercial completo. */
  quoteToStart: LatencyStats;
  viaWebhook: number;
  viaReconcile: number;
}

/** Percentil por rango más cercano sobre una lista ya ordenada. */
export function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1] ?? null;
}

function stats(jobsNewestFirst: readonly Job[], measure: (j: Job) => number | null): LatencyStats {
  const values = jobsNewestFirst.map(measure).filter((v): v is number => v !== null);
  const sorted = [...values].sort((a, b) => a - b);
  return {
    samples: values.length,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    lastMs: values[0] ?? null,
  };
}

/** Métricas del recorrido calculadas desde los trabajos guardados (más reciente primero). */
export function summarizeJobs(jobsNewestFirst: readonly Job[]): JobMetrics {
  return {
    jobsStarted: jobsNewestFirst.length,
    paymentToStart: stats(jobsNewestFirst, paymentToStartMs),
    quoteToStart: stats(jobsNewestFirst, quoteToStartMs),
    viaWebhook: jobsNewestFirst.filter((j) => j.via === 'webhook').length,
    viaReconcile: jobsNewestFirst.filter((j) => j.via === 'conciliacion').length,
  };
}
