import { describe, expect, it } from 'vitest';
import { paymentToStartMs, quoteToStartMs, type Job } from '../../../src/domain/job.js';
import { percentile, summarizeJobs } from '../../../src/domain/metrics.js';

const at = (ms: number) => new Date(Date.UTC(2026, 11, 8, 12, 0, 0) + ms);

function job(id: string, paidMs: number | null, startMs: number, extra: Partial<Job> = {}): Job {
  return {
    id,
    quoteId: `q-${id}`,
    crew: 'Cuadrilla Norte',
    title: 'Trabajo',
    customerName: 'Lupita',
    dispatchedAt: at(startMs),
    ...(paidMs === null ? {} : { paidAt: at(paidMs) }),
    ...extra,
  };
}

describe('métricas del recorrido', () => {
  it('pago → arranque nunca es negativo aunque el reloj del banco vaya adelantado', () => {
    expect(paymentToStartMs(job('a', 0, 850))).toBe(850);
    expect(paymentToStartMs(job('b', 900, 850))).toBe(0);
    expect(paymentToStartMs(job('c', null, 850))).toBeNull();
    expect(quoteToStartMs(job('d', 0, 60_000, { quotedAt: at(0) }))).toBe(60_000);
  });

  it('percentil por rango más cercano', () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([7], 95)).toBe(7);
    expect(percentile([1, 2, 3, 4], 50)).toBe(2);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 100], 95)).toBe(100);
  });

  it('resume trabajos (más reciente primero), ignora los que no tienen hora del banco y cuenta la vía', () => {
    const m = summarizeJobs([
      job('3', 0, 300, { via: 'webhook' }),
      job('2', 0, 1200, { via: 'conciliacion' }),
      job('1', null, 500),
    ]);
    expect(m.jobsStarted).toBe(3);
    expect(m.paymentToStart).toEqual({ samples: 2, p50Ms: 300, p95Ms: 1200, lastMs: 300 });
    expect(m.quoteToStart.samples).toBe(0);
    expect(m.viaWebhook).toBe(1);
    expect(m.viaReconcile).toBe(1);
  });
});
