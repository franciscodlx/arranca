import type { Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '../../src/domain/events.js';
import { loadConfig } from '../../src/main/config.js';
import { buildContainer } from '../../src/main/container.js';

const ADMIN = 'token-de-prueba-arranca-123';
const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };
const auth = { Authorization: `Bearer ${ADMIN}` };

function boot() {
  const config = loadConfig({ PEY_MODE: 'simulator', DATABASE_PATH: ':memory:', ADMIN_TOKEN: ADMIN });
  const holder: { app?: Express } = {};
  const container = buildContainer(config, silent, {
    deliver: async (body, headers) => {
      if (!holder.app) throw new Error('app no lista');
      const res = await request(holder.app).post('/webhooks/pey').set(headers).send(body);
      return { status: res.status };
    },
  });
  holder.app = container.app;
  const events: DomainEvent[] = [];
  container.bus.subscribe((e) => events.push(e));
  return { app: container.app, events };
}

describe('Modo presentador: métricas y eventos del recorrido', () => {
  it('mide pago → arranque, suma lo cobrado y cuenta los reenvíos bloqueados', async () => {
    const { app, events } = boot();
    const empty = await request(app).get('/api/metrics').set(auth);
    expect(empty.body).toMatchObject({
      jobsStarted: 0,
      payments: 0,
      collectedCents: 0,
      duplicatesBlocked: 0,
    });
    expect(empty.body.paymentToStart).toEqual({ samples: 0, p50Ms: null, p95Ms: null, lastMs: null });

    const created = await request(app)
      .post('/api/quotes')
      .set(auth)
      .send({
        title: 'Cambiar calentador',
        customerName: 'Lupita',
        items: [{ description: 'Calentador', quantity: 1, unitPrice: 4000 }],
        depositPercent: 50,
      });
    const quoteId = created.body.quote.id as string;
    const charge = await request(app).post(`/api/quotes/${quoteId}/payment-requests`).send({ channel: 'qr' });
    // El simulador entrega el mismo webhook tres veces: se aplica una y se bloquean dos.
    await request(app).post('/dev/pey/simulate').send({ paymentRequestId: charge.body.id, deliveries: 3 });

    expect(events.map((e) => e.type)).toEqual([
      'QuoteCreated',
      'PaymentRequested',
      'PaymentReceived',
      'WorkStarted',
      'JobDispatched',
    ]);
    const dispatched = events.find((e) => e.type === 'JobDispatched');
    expect(dispatched).toMatchObject({ via: 'webhook' });
    expect(dispatched?.type === 'JobDispatched' && dispatched.paymentToStartMs).toBeGreaterThanOrEqual(0);
    expect(events.find((e) => e.type === 'PaymentRequested')).toMatchObject({
      channel: 'CODI_QR',
      purpose: 'DEPOSIT',
      amountCents: 200_000,
    });

    const m = await request(app).get('/api/metrics').set(auth);
    expect(m.body).toMatchObject({
      jobsStarted: 1,
      payments: 1,
      collectedCents: 200_000,
      duplicatesBlocked: 2,
      viaWebhook: 1,
      viaReconcile: 0,
    });
    expect(m.body.paymentToStart.samples).toBe(1);
    expect(m.body.quoteToStart.samples).toBe(1);

    const jobs = await request(app).get('/api/jobs').set(auth);
    expect(jobs.body.jobs[0]).toMatchObject({ via: 'webhook' });
    expect(typeof jobs.body.jobs[0].paymentToStartMs).toBe('number');
  });

  it('las métricas son solo para el negocio', async () => {
    const { app } = boot();
    expect((await request(app).get('/api/metrics')).status).toBe(401);
  });
});
