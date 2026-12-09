import type { PaymentVia } from './job.js';
import type { PaymentChannel, PaymentPurpose } from './payment-request.js';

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
  | {
      type: 'JobDispatched';
      quoteId: string;
      jobId: string;
      crew: string;
      /** Del cobro en el banco a este arranque; null si no se conoce la hora del banco. */
      paymentToStartMs: number | null;
      via: PaymentVia;
      occurredAt: Date;
    }
  | { type: 'QuoteCreated'; quoteId: string; title: string; occurredAt: Date }
  /** La cuadrilla vio el aviso y confirmó que va en camino. */
  | { type: 'CrewAcknowledged'; quoteId: string; jobId: string; crew: string; occurredAt: Date }
  /** Un cliente dejó un pedido por el QR o por WhatsApp. Sin cotización todavía. */
  | { type: 'OrderPlaced'; quoteId: null; orderId: string; customerName: string; occurredAt: Date }
  /** La cuadrilla terminó en la obra: toca cobrar el saldo. */
  | { type: 'JobCompleted'; quoteId: string; jobId: string; crew: string; occurredAt: Date }
  /** La cuenta CLABE del negocio ya recibe CoDi. Sin cotización: se publica al tablero. */
  | { type: 'CodiAccountActivated'; quoteId: null; bankAccountId: string; occurredAt: Date }
  | {
      type: 'PaymentRequested';
      quoteId: string;
      channel: PaymentChannel;
      purpose: PaymentPurpose;
      amountCents: number;
      occurredAt: Date;
    }
  | {
      type: 'LoyaltyStampEarned';
      quoteId: string;
      /** Sellos hacia la siguiente recompensa (0 justo al completarla). */
      progress: number;
      goal: number;
      rewardUnlocked: boolean;
      occurredAt: Date;
    };
