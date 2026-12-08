import { describe, expect, it } from 'vitest';
import { advance, emptyJourney, pinnedJourney, sincePrevious, type BoardEvent } from './journey';

const t = (s: number) => new Date(Date.UTC(2026, 11, 8, 18, 0, s)).toISOString();

describe('recorrido del modo presentador', () => {
  it('avanza paso a paso con los eventos de la misma cotización', () => {
    const events: BoardEvent[] = [
      { type: 'QuoteCreated', quoteId: 'q1', title: 'Calentador', occurredAt: t(0) },
      {
        type: 'PaymentRequested',
        quoteId: 'q1',
        channel: 'CODI_QR',
        purpose: 'DEPOSIT',
        amountCents: 200_000,
        occurredAt: t(10),
      },
      { type: 'PaymentReceived', quoteId: 'q1', amountCents: 200_000, channel: 'CODI_QR', occurredAt: t(40) },
      { type: 'WorkStarted', quoteId: 'q1', occurredAt: t(41) },
      {
        type: 'JobDispatched',
        quoteId: 'q1',
        crew: 'Cuadrilla Norte',
        paymentToStartMs: 800,
        via: 'webhook',
        occurredAt: t(41),
      },
    ];
    const j = events.reduce(advance, emptyJourney);
    expect(Object.keys(j.steps)).toEqual(['quote', 'charge', 'paid', 'started']);
    expect(j.steps.charge?.detail).toContain('QR en pantalla');
    expect(j.steps.started?.detail).toBe('Cuadrilla Norte activada');
    expect(sincePrevious(j, 'paid')).toBe(30_000);
    expect(sincePrevious(j, 'quote')).toBeNull();
  });

  it('ignora otras cotizaciones y el cobro del saldo; una cotización nueva reinicia', () => {
    let j = advance(emptyJourney, { type: 'QuoteCreated', quoteId: 'q1', title: 'A', occurredAt: t(0) });
    j = advance(j, {
      type: 'PaymentReceived',
      quoteId: 'otra',
      amountCents: 1,
      channel: 'x',
      occurredAt: t(1),
    });
    j = advance(j, {
      type: 'PaymentRequested',
      quoteId: 'q1',
      channel: 'CODI_PUSH',
      purpose: 'BALANCE',
      amountCents: 1,
      occurredAt: t(2),
    });
    expect(Object.keys(j.steps)).toEqual(['quote']);
    j = advance(j, { type: 'QuoteCreated', quoteId: 'q2', title: 'B', occurredAt: t(3) });
    expect(j).toMatchObject({ quoteId: 'q2', title: 'B' });
  });

  it('sin cotización en pantalla, el primer pago que llega abre el recorrido', () => {
    const j = advance(emptyJourney, {
      type: 'PaymentReceived',
      quoteId: 'q9',
      amountCents: 100,
      channel: 'CODI_PUSH',
      occurredAt: t(0),
    });
    expect(j.quoteId).toBe('q9');
    expect(j.steps.paid).toBeDefined();
  });

  it('fijado a una cotización: retoma lo ocurrido e ignora cotizaciones nuevas', () => {
    let j = pinnedJourney({
      id: 'q1',
      title: 'Calentador',
      createdAt: t(0),
      payments: [{ amount: 1600, paidAt: t(30) }],
      job: { crew: 'Cuadrilla Sur', dispatchedAt: t(31) },
      activeRequest: null,
    });
    expect(Object.keys(j.steps)).toEqual(['quote', 'charge', 'paid', 'started']);
    // El cobro ya pagado se retoma sin hora exacta: no se inventa el «+N s».
    expect(sincePrevious(j, 'charge')).toBeNull();
    expect(sincePrevious(j, 'paid')).toBeNull();
    expect(sincePrevious(j, 'started')).toBe(1000);
    j = advance(j, { type: 'QuoteCreated', quoteId: 'q2', title: 'Otra', occurredAt: t(40) });
    expect(j).toMatchObject({ quoteId: 'q1', title: 'Calentador', pinned: true });
    j = advance(j, { type: 'QuoteFullyPaid', quoteId: 'q1', occurredAt: t(90) });
    expect(j.steps.loyalty?.detail).toBe('Cotización liquidada');
  });
});
