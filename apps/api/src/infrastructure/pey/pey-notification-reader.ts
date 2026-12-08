import { z } from 'zod';
import { MalformedNotificationError } from '../../application/errors.js';
import type { NotificationReader, VerifiedNotification } from '../../application/ports.js';
import { Money } from '../../domain/money.js';
import type { StandardWebhooks } from './standard-webhooks.js';

/** Contrato de los eventos de pago CoDi (docs.pey.mx/docs/webhooks/codi/qr y /pn). */
const codiPayment = z.object({
  type: z.enum(['codi.qr.payment_received', 'codi.pn.payment_received']),
  transactionId: z.string().min(1),
  amount: z.number().positive(),
  datePaid: z.number().int().positive(),
  codiQrId: z.string().optional(),
  numRef: z.string().optional(),
  concept: z.string().optional(),
  metadata: z
    .object({ externalMetadata: z.record(z.string(), z.unknown()).optional() })
    .loose()
    .optional(),
});

/** docs.pey.mx/docs/webhooks/payment-link/status-update */
const linkStatus = z.object({
  type: z.literal('payment_link.status_updated'),
  paymentLinkId: z.string().min(1),
  status: z.string(),
  clientReferenceId: z.string().optional(),
  transactions: z
    .array(
      z.object({
        transactionId: z.string().min(1),
        datePaid: z.number().int().positive(),
        amount: z.number().positive(),
        // base = lo que recibe el negocio; amount incluye propina y comisión.
        amountBreakdown: z.object({ base: z.number().positive() }).loose().optional(),
        metadata: z
          .object({ externalMetadata: z.record(z.string(), z.unknown()).optional() })
          .loose()
          .optional(),
      }),
    )
    .default([]),
});

/** docs.pey.mx/docs/webhooks/bank-account/updated (solo se envía al pasar a ACTIVE). */
const bankAccountUpdated = z.object({
  type: z.literal('bank.account.updated'),
  bankAccountId: z.string().min(1),
  codiStatus: z.string(),
});

const anyEvent = z.object({ type: z.string() }).loose();

function stringify(record: Record<string, unknown> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(record ?? {})) {
    if (v !== null && v !== undefined) out[k] = typeof v === 'string' ? v : JSON.stringify(v);
  }
  return out;
}

export class PeyNotificationReader implements NotificationReader {
  constructor(
    private readonly signer: StandardWebhooks,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  read(rawBody: string, headers: Record<string, string | undefined>): VerifiedNotification {
    const deliveryId = this.signer.verify(rawBody, headers, this.clock());

    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      throw new MalformedNotificationError('el cuerpo no es JSON');
    }
    const envelope = anyEvent.safeParse(json);
    if (!envelope.success) throw new MalformedNotificationError('falta el campo type');

    const type = envelope.data.type;
    if (type === 'payment_link.status_updated') return this.link(json, deliveryId);
    if (type === 'bank.account.updated') {
      const e = this.parse(bankAccountUpdated, json);
      if (e.codiStatus !== 'ACTIVE') return { kind: 'other', deliveryId, eventType: type };
      return { kind: 'bank_account_active', deliveryId, eventType: type, bankAccountId: e.bankAccountId };
    }
    if (type !== 'codi.qr.payment_received' && type !== 'codi.pn.payment_received') {
      return { kind: 'other', deliveryId, eventType: type };
    }
    const parsed = codiPayment.safeParse(json);
    if (!parsed.success) throw new MalformedNotificationError(parsed.error.issues[0]?.message ?? 'contrato');
    const e = parsed.data;
    return {
      kind: 'payment_received',
      deliveryId,
      eventType: e.type,
      channel: e.type === 'codi.qr.payment_received' ? 'CODI_QR' : 'CODI_PUSH',
      transactionId: e.transactionId,
      ...(e.codiQrId ? { codiQrId: e.codiQrId } : {}),
      amount: Money.fromPesos(e.amount),
      paidAt: new Date(e.datePaid * 1000),
      externalMetadata: stringify(e.metadata?.externalMetadata),
    };
  }

  /** Solo nos interesan las transacciones liquidadas; PROCESSING sin transacciones se ignora. */
  private link(json: unknown, deliveryId: string): VerifiedNotification {
    const e = this.parse(linkStatus, json);
    if (e.transactions.length === 0) return { kind: 'other', deliveryId, eventType: e.type };
    return {
      kind: 'payment_link_paid',
      deliveryId,
      eventType: e.type,
      paymentLinkId: e.paymentLinkId,
      ...(e.clientReferenceId ? { clientReferenceId: e.clientReferenceId } : {}),
      transactions: e.transactions.map((t) => ({
        transactionId: t.transactionId,
        amount: Money.fromPesos(t.amountBreakdown?.base ?? t.amount),
        paidAt: new Date(t.datePaid * 1000),
        externalMetadata: stringify(t.metadata?.externalMetadata),
      })),
    };
  }

  private parse<T>(schema: z.ZodType<T>, json: unknown): T {
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new MalformedNotificationError(parsed.error.issues[0]?.message ?? 'contrato');
    return parsed.data;
  }
}
