import { describe, expect, it } from 'vitest';
import { Money } from '../../../src/domain/money.js';
import { Quote, type NewQuote } from '../../../src/domain/quote.js';

const at = new Date('2026-12-07T12:00:00Z');

function quote(overrides: Partial<NewQuote> = {}): Quote {
  return Quote.create({
    id: 'q1',
    numRef: '1234567',
    title: 'Impermeabilizar azotea',
    customerName: 'Lupita',
    items: [
      { description: 'Material', quantity: 2, unitPrice: Money.fromPesos(1500) },
      { description: 'Mano de obra', quantity: 1, unitPrice: Money.fromPesos(2000) },
    ],
    depositPercent: 30,
    createdAt: at,
    ...overrides,
  });
}

const pay = (transactionId: string, pesos: number) => ({
  transactionId,
  amount: Money.fromPesos(pesos),
  channel: 'CODI_QR' as const,
  paidAt: at,
});

describe('Quote', () => {
  it('calcula total, anticipo y lo que toca cobrar', () => {
    const q = quote();
    expect(q.total.toPesos()).toBe(5000);
    expect(q.deposit.toPesos()).toBe(1500);
    expect(q.amountDueNow()).toEqual({ amount: Money.fromPesos(1500), purpose: 'DEPOSIT' });
  });

  it('arranca el trabajo cuando el anticipo queda cubierto', () => {
    const q = quote();
    const events = q.applyPayment(pay('tx1', 1500));
    expect(events.map((e) => e.type)).toEqual(['PaymentReceived', 'WorkStarted']);
    expect(q.status).toBe('IN_PROGRESS');
    expect(q.startedAt).toEqual(at);
    expect(q.amountDueNow()).toEqual({ amount: Money.fromPesos(3500), purpose: 'BALANCE' });
  });

  it('acumula pagos parciales del anticipo sin arrancar antes de tiempo', () => {
    const q = quote();
    expect(q.applyPayment(pay('tx1', 1000)).map((e) => e.type)).toEqual(['PaymentReceived']);
    expect(q.status).toBe('AWAITING_DEPOSIT');
    expect(q.amountDueNow().amount.toPesos()).toBe(500);
    expect(q.applyPayment(pay('tx2', 500)).map((e) => e.type)).toContain('WorkStarted');
  });

  it('es idempotente por transactionId: el mismo cargo no cuenta dos veces', () => {
    const q = quote();
    q.applyPayment(pay('tx1', 1500));
    expect(q.applyPayment(pay('tx1', 1500))).toEqual([]);
    expect(q.paid.toPesos()).toBe(1500);
  });

  it('con anticipo del 100 % arranca y queda liquidada en el mismo pago', () => {
    const q = quote({ depositPercent: 100 });
    const events = q.applyPayment(pay('tx1', 5000));
    expect(events.map((e) => e.type)).toEqual(['PaymentReceived', 'WorkStarted', 'QuoteFullyPaid']);
    expect(q.status).toBe('PAID_IN_FULL');
    expect(q.amountDueNow().amount.isZero()).toBe(true);
  });

  it('cobra el saldo al entregar y cierra la cotización', () => {
    const q = quote();
    q.applyPayment(pay('tx1', 1500));
    expect(q.applyPayment(pay('tx2', 3500)).map((e) => e.type)).toEqual([
      'PaymentReceived',
      'QuoteFullyPaid',
    ]);
    expect(q.balance.isZero()).toBe(true);
  });

  it('sobrevive al viaje por snapshot', () => {
    const q = quote({ customerPhone: undefined });
    q.applyPayment(pay('tx1', 1500));
    const copy = Quote.fromSnapshot(JSON.parse(JSON.stringify(q.toSnapshot())));
    expect(copy.toSnapshot()).toEqual(q.toSnapshot());
    expect(copy.hasPayment('tx1')).toBe(true);
  });

  it.each([
    [{ title: '  ' }, /título/],
    [{ customerName: '' }, /cliente/],
    [{ items: [] }, /conceptos/],
    [{ depositPercent: 0 }, /anticipo/],
    [{ depositPercent: 101 }, /anticipo/],
    [{ items: [{ description: 'x', quantity: 0, unitPrice: Money.fromPesos(1) }] }, /cantidad/],
    [{ items: [{ description: ' ', quantity: 1, unitPrice: Money.fromPesos(1) }] }, /descripción/],
    [{ items: [{ description: 'x', quantity: 1, unitPrice: Money.ZERO }] }, /mayor a cero/],
  ])('valida %o', (overrides, message) => {
    expect(() => quote(overrides as Partial<NewQuote>)).toThrow(message);
  });

  it('rechaza pagos de cero', () => {
    expect(() => quote().applyPayment(pay('tx0', 0))).toThrow(/\$0/);
  });
});

describe('Quote con descuento de lealtad', () => {
  const discounted = () =>
    Quote.create({
      id: 'q2',
      numRef: '7654321',
      title: 'Cambio de calentador',
      customerName: 'Lupita',
      items: [{ description: 'Calentador', quantity: 1, unitPrice: Money.fromPesos(4000) }],
      depositPercent: 50,
      discountPercent: 10,
      createdAt: at,
    });

  it('descuenta sobre el subtotal y el anticipo sale del total con descuento', () => {
    const q = discounted();
    expect(q.subtotal.toPesos()).toBe(4000);
    expect(q.discount.toPesos()).toBe(400);
    expect(q.total.toPesos()).toBe(3600);
    expect(q.deposit.toPesos()).toBe(1800);
  });

  it('conserva el descuento en el snapshot y acepta snapshots viejos sin él', () => {
    const q = discounted();
    expect(Quote.fromSnapshot(q.toSnapshot()).total.toPesos()).toBe(3600);
    const { discountPercent: _ignored, ...legacy } = q.toSnapshot();
    expect(Quote.fromSnapshot(legacy).total.toPesos()).toBe(4000);
  });

  it('rechaza descuentos fuera de 0–50 %', () => {
    expect(() =>
      Quote.create({
        id: 'q3',
        numRef: '1',
        title: 'x',
        customerName: 'y',
        items: [{ description: 'z', quantity: 1, unitPrice: Money.fromPesos(10) }],
        depositPercent: 50,
        discountPercent: 80,
        createdAt: at,
      }),
    ).toThrow('descuento');
  });
});
