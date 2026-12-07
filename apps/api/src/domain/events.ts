import type { PaymentChannel } from './payment-request.js';

/** Hechos del dominio. Se publican solo después de confirmar la transacción de base de datos. */
export type DomainEvent =
  | {
      type: 'PaymentReceived';
      quoteId: string;
      transactionId: string;
      amountCents: number;
      channel: PaymentChannel;
      occurredAt: Date;
    }
  | { type: 'WorkStarted'; quoteId: string; occurredAt: Date }
  | { type: 'QuoteFullyPaid'; quoteId: string; occurredAt: Date }
  | { type: 'JobDispatched'; quoteId: string; jobId: string; crew: string; occurredAt: Date };
