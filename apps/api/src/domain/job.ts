/** Por dónde llegó el pago que arrancó el trabajo. */
export type PaymentVia = 'webhook' | 'conciliacion';

/** El trabajo que arranca cuando el anticipo queda cubierto. Uno por cotización. */
export interface Job {
  readonly id: string;
  readonly quoteId: string;
  readonly crew: string;
  readonly title: string;
  readonly customerName: string;
  readonly dispatchedAt: Date;
  /** Hora del banco del pago que lo arrancó. Ausente en trabajos anteriores a la iteración 5. */
  readonly paidAt?: Date;
  /** Cuándo se creó la cotización. */
  readonly quotedAt?: Date;
  readonly via?: PaymentVia;
  /** Cuando la cuadrilla confirmó que va en camino (iteración 7). */
  readonly acknowledgedAt?: Date;
  /** Cuando la cuadrilla marcó el trabajo como terminado (iteración 8: cobro al entregar). */
  readonly completedAt?: Date;
}

/**
 * Milisegundos entre que el banco cobró y el trabajo arrancó. Nunca negativo: el reloj del banco
 * y el nuestro pueden diferir unos milisegundos.
 */
export function paymentToStartMs(job: Job): number | null {
  if (!job.paidAt) return null;
  return Math.max(0, job.dispatchedAt.getTime() - job.paidAt.getTime());
}

export function quoteToStartMs(job: Job): number | null {
  if (!job.quotedAt) return null;
  return Math.max(0, job.dispatchedAt.getTime() - job.quotedAt.getTime());
}
