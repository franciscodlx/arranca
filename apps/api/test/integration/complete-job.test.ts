import type { Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '../../src/domain/events.js';
import { loadConfig } from '../../src/main/config.js';
import { buildContainer, type ContainerOverrides } from '../../src/main/container.js';

const ADMIN = 'token-de-prueba-arranca-123';
const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };
const auth = { Authorization: `Bearer ${ADMIN}` };

function boot(overrides: ContainerOverrides = {}, env: Record<string, string> = {}) {
  const config = loadConfig({ PEY_MODE: 'simulator', DATABASE_PATH: ':memory:', ADMIN_TOKEN: ADMIN, ...env });
  const holder: { app?: Express } = {};
  const c = buildContainer(config, silent, {
    push: null,
    deliver: async (body, headers) => {
      if (!holder.app) throw new Error('app no lista');
      const r = await request(holder.app).post('/webhooks/pey').set(headers).send(body);
      return { status: r.status };
    },
    ...overrides,
  });
  holder.app = c.app;
  const events: DomainEvent[] = [];
  c.bus.subscribe((e) => events.push(e));
  return { app: c.app, events };
}

async function startedJob(
  app: Express,
  opts: { phone?: string; depositPercent?: number; pay?: boolean } = {},
) {
  const created = await request(app)
    .post('/api/quotes')
    .set(auth)
    .send({
      title: 'Cambiar calentador',
      customerName: 'Lupita',
      ...(opts.phone ? { customerPhone: opts.phone } : {}),
      items: [{ description: 'Calentador', quantity: 1, unitPrice: 4000 }],
      depositPercent: opts.depositPercent ?? 50,
    });
  const quoteId = created.body.quote.id as string;
  if (opts.pay !== false) {
    const charge = await request(app).post(`/api/quotes/${quoteId}/payment-requests`).send({ channel: 'qr' });
    await request(app).post('/dev/pey/simulate').send({ paymentRequestId: charge.body.id });
  }
  const jobs = (await request(app).get('/api/jobs').set(auth)).body.jobs as { id: string; quoteId: string }[];
  return { quoteId, jobId: jobs.find((j) => j.quoteId === quoteId)?.id ?? '' };
}

describe('Cobro al entregar (ADR 0014)', () => {
  it('terminar manda la solicitud del saldo al celular; al pagarla se liquida y se sella una vez', async () => {
    const { app, events } = boot();
    const { quoteId, jobId } = await startedJob(app, { phone: '55 1234 5678' });

    const done = await request(app).post(`/api/jobs/${jobId}/complete`).set(auth);
    expect(done.body).toEqual({
      completed: true,
      balance: 'sent',
      phoneMasked: '••• ••• 5678',
      amount: 2000,
    });
    const again = await request(app).post(`/api/jobs/${jobId}/complete`).set(auth);
    expect(again.body).toEqual({ completed: false, balance: 'already-completed' });
    expect(events.filter((e) => e.type === 'JobCompleted')).toHaveLength(1);

    const view = (await request(app).get(`/api/quotes/${quoteId}`)).body;
    expect(view.job.completedAt).toEqual(expect.any(String));
    // Terminar implica haber llegado.
    expect(view.job.acknowledgedAt).toEqual(view.job.completedAt);
    expect(view.activeRequest).toMatchObject({ channel: 'CODI_PUSH', purpose: 'BALANCE', amount: 2000 });

    await request(app)
      .post('/dev/pey/simulate')
      .send({ paymentRequestId: view.activeRequest.id, deliveries: 2 });
    const paid = (await request(app).get(`/api/quotes/${quoteId}`)).body;
    expect(paid.status).toBe('PAID_IN_FULL');
    expect(paid.loyalty).toMatchObject({ stamps: 1 });
  });

  it('sin celular, el cliente paga desde su enlace; con todo pagado, no hay nada que cobrar', async () => {
    const { app } = boot();
    const noPhone = await startedJob(app);
    expect((await request(app).post(`/api/jobs/${noPhone.jobId}/complete`).set(auth)).body).toEqual({
      completed: true,
      balance: 'no-phone',
    });
    const full = await startedJob(app, { phone: '5512345678', depositPercent: 100 });
    expect((await request(app).post(`/api/jobs/${full.jobId}/complete`).set(auth)).body).toEqual({
      completed: true,
      balance: 'nothing-due',
    });
    expect((await request(app).post('/api/jobs/nope/complete').set(auth)).status).toBe(404);
    expect((await request(app).post(`/api/jobs/${full.jobId}/complete`)).status).toBe(401);
  });

  it('si la solicitud del saldo falla, el trabajo queda terminado y se informa', async () => {
    // Con un tope de 1 cobro por cotización, el QR del anticipo agota el cupo y el saldo falla.
    const { app, events } = boot({}, { MAX_REQUESTS_PER_QUOTE: '1' });
    const { quoteId, jobId } = await startedJob(app, { phone: '5512345678' });
    expect((await request(app).post(`/api/jobs/${jobId}/complete`).set(auth)).body).toEqual({
      completed: true,
      balance: 'failed',
    });
    expect(events.filter((e) => e.type === 'JobCompleted')).toHaveLength(1);
    expect((await request(app).get(`/api/quotes/${quoteId}`)).body.job.completedAt).toEqual(
      expect.any(String),
    );
  });
});
