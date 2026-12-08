import { DomainError } from './errors.js';
import type { DomainEvent } from './events.js';
import { Money } from './money.js';
import type { PaymentChannel, PaymentPurpose } from './payment-request.js';
import type { MxPhone } from './phone.js';

/**
 * Ciclo de vida del cobro:
 *   AWAITING_DEPOSIT ──(anticipo cubierto)──▶ IN_PROGRESS ──(saldo cubierto)──▶ PAID_IN_FULL
 * Con anticipo del 100 % se pasa directo a PAID_IN_FULL (arranca y queda liquidado a la vez).
 */
export type QuoteStatus = 'AWAITING_DEPOSIT' | 'IN_PROGRESS' | 'PAID_IN_FULL';

export interface QuoteItem {
  readonly description: string;
  readonly quantity: number;
  readonly unitPrice: Money;
}

export interface AppliedPayment {
  readonly transactionId: string;
  readonly amount: Money;
  readonly channel: PaymentChannel;
  readonly paidAt: Date;
}

export interface NewQuote {
  id: string;
  numRef: string;
  title: string;
  customerName: string;
  customerPhone?: MxPhone;
  items: readonly QuoteItem[];
  depositPercent: number;
  /** Descuento sobre el subtotal (recompensa de lealtad). 0 si no hay. */
  discountPercent?: number;
  createdAt: Date;
}

export interface QuoteSnapshot {
  id: string;
  numRef: string;
  title: string;
  customerName: string;
  customerPhone?: string;
  items: { description: string; quantity: number; unitPriceCents: number }[];
  depositPercent: number;
  discountPercent?: number;
  status: QuoteStatus;
  payments: { transactionId: string; amountCents: number; channel: PaymentChannel; paidAt: string }[];
  createdAt: string;
  startedAt?: string;
}

const MAX_ITEMS = 50;
const MAX_DISCOUNT = 50;

export class Quote {
  private constructor(
    readonly id: string,
    readonly numRef: string,
    readonly title: string,
    readonly customerName: string,
    readonly customerPhone: string | undefined,
    readonly items: readonly QuoteItem[],
    readonly depositPercent: number,
    readonly discountPercent: number,
    private _status: QuoteStatus,
    private readonly _payments: AppliedPayment[],
    readonly createdAt: Date,
    private _startedAt: Date | undefined,
  ) {}

  static create(input: NewQuote): Quote {
    const title = input.title.trim();
    const customerName = input.customerName.trim();
    if (!title) throw new DomainError('INVALID_QUOTE', 'La cotización necesita un título');
    if (!customerName) throw new DomainError('INVALID_QUOTE', 'La cotización necesita el nombre del cliente');
    if (input.items.length === 0 || input.items.length > MAX_ITEMS) {
      throw new DomainError('INVALID_QUOTE', `La cotización necesita entre 1 y ${MAX_ITEMS} conceptos`);
    }
    for (const item of input.items) {
      if (!item.description.trim())
        throw new DomainError('INVALID_QUOTE', 'Cada concepto necesita descripción');
      if (!Number.isInteger(item.quantity) || item.quantity < 1) {
        throw new DomainError('INVALID_QUOTE', 'La cantidad debe ser un entero positivo');
      }
    }
    if (!Number.isInteger(input.depositPercent) || input.depositPercent < 1 || input.depositPercent > 100) {
      throw new DomainError('INVALID_QUOTE', 'El anticipo debe ser un porcentaje entero entre 1 y 100');
    }
    const discountPercent = input.discountPercent ?? 0;
    if (!Number.isInteger(discountPercent) || discountPercent < 0 || discountPercent > MAX_DISCOUNT) {
      throw new DomainError(
        'INVALID_QUOTE',
        `El descuento debe ser un porcentaje entero entre 0 y ${MAX_DISCOUNT}`,
      );
    }
    const quote = new Quote(
      input.id,
      input.numRef,
      title,
      customerName,
      input.customerPhone?.digits,
      input.items.map((i) => ({ ...i, description: i.description.trim() })),
      input.depositPercent,
      discountPercent,
      'AWAITING_DEPOSIT',
      [],
      input.createdAt,
      undefined,
    );
    if (quote.total.isZero()) throw new DomainError('INVALID_QUOTE', 'El total debe ser mayor a cero');
    return quote;
  }

  get status(): QuoteStatus {
    return this._status;
  }

  get startedAt(): Date | undefined {
    return this._startedAt;
  }

  get payments(): readonly AppliedPayment[] {
    return this._payments;
  }

  /** Suma de los conceptos, antes del descuento. */
  get subtotal(): Money {
    return this.items.reduce((sum, i) => sum.add(i.unitPrice.multiply(i.quantity)), Money.ZERO);
  }

  get discount(): Money {
    return this.subtotal.percent(this.discountPercent);
  }

  get total(): Money {
    return this.subtotal.minusOrZero(this.discount);
  }

  /** Anticipo que arranca el trabajo. Nunca cero: al menos un centavo. */
  get deposit(): Money {
    const deposit = this.total.percent(this.depositPercent);
    return deposit.isZero() ? Money.ofCents(1) : deposit;
  }

  get paid(): Money {
    return this._payments.reduce((sum, p) => sum.add(p.amount), Money.ZERO);
  }

  get balance(): Money {
    return this.total.minusOrZero(this.paid);
  }

  /** Lo que toca cobrar ahora y por qué: primero el anticipo, después el saldo al entregar. */
  amountDueNow(): { amount: Money; purpose: PaymentPurpose } {
    switch (this._status) {
      case 'AWAITING_DEPOSIT':
        return { amount: this.deposit.minusOrZero(this.paid), purpose: 'DEPOSIT' };
      case 'IN_PROGRESS':
        return { amount: this.balance, purpose: 'BALANCE' };
      case 'PAID_IN_FULL':
        return { amount: Money.ZERO, purpose: 'BALANCE' };
    }
  }

  hasPayment(transactionId: string): boolean {
    return this._payments.some((p) => p.transactionId === transactionId);
  }

  /**
   * Aplica un pago confirmado. Idempotente por transactionId: el mismo cargo nunca cuenta dos veces.
   * Devuelve los hechos que provocó (vacío si era un duplicado).
   */
  applyPayment(payment: AppliedPayment): DomainEvent[] {
    if (this.hasPayment(payment.transactionId)) return [];
    if (payment.amount.isZero()) throw new DomainError('INVALID_AMOUNT', 'Un pago no puede ser de $0');

    this._payments.push(payment);
    const at = payment.paidAt;
    const events: DomainEvent[] = [
      {
        type: 'PaymentReceived',
        quoteId: this.id,
        transactionId: payment.transactionId,
        amountCents: payment.amount.cents,
        channel: payment.channel,
        occurredAt: at,
      },
    ];

    if (this._status === 'AWAITING_DEPOSIT' && this.paid.gte(this.deposit)) {
      this._status = 'IN_PROGRESS';
      this._startedAt = at;
      events.push({ type: 'WorkStarted', quoteId: this.id, occurredAt: at });
    }
    if (this._status === 'IN_PROGRESS' && this.paid.gte(this.total)) {
      this._status = 'PAID_IN_FULL';
      events.push({ type: 'QuoteFullyPaid', quoteId: this.id, occurredAt: at });
    }
    return events;
  }

  toSnapshot(): QuoteSnapshot {
    return {
      id: this.id,
      numRef: this.numRef,
      title: this.title,
      customerName: this.customerName,
      ...(this.customerPhone ? { customerPhone: this.customerPhone } : {}),
      items: this.items.map((i) => ({
        description: i.description,
        quantity: i.quantity,
        unitPriceCents: i.unitPrice.cents,
      })),
      depositPercent: this.depositPercent,
      ...(this.discountPercent > 0 ? { discountPercent: this.discountPercent } : {}),
      status: this._status,
      payments: this._payments.map((p) => ({
        transactionId: p.transactionId,
        amountCents: p.amount.cents,
        channel: p.channel,
        paidAt: p.paidAt.toISOString(),
      })),
      createdAt: this.createdAt.toISOString(),
      ...(this._startedAt ? { startedAt: this._startedAt.toISOString() } : {}),
    };
  }

  static fromSnapshot(s: QuoteSnapshot): Quote {
    return new Quote(
      s.id,
      s.numRef,
      s.title,
      s.customerName,
      s.customerPhone,
      s.items.map((i) => ({
        description: i.description,
        quantity: i.quantity,
        unitPrice: Money.ofCents(i.unitPriceCents),
      })),
      s.depositPercent,
      s.discountPercent ?? 0,
      s.status,
      s.payments.map((p) => ({
        transactionId: p.transactionId,
        amount: Money.ofCents(p.amountCents),
        channel: p.channel,
        paidAt: new Date(p.paidAt),
      })),
      new Date(s.createdAt),
      s.startedAt ? new Date(s.startedAt) : undefined,
    );
  }
}
