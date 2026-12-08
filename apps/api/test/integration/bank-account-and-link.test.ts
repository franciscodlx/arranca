import type { Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { CodiCharge, PaymentGateway } from '../../src/application/ports.js';
import type { DomainEvent } from '../../src/domain/events.js';
import { loadConfig } from '../../src/main/config.js';
import { buildContainer, type ContainerOverrides } from '../../src/main/container.js';
import { unusedGateway } from '../support/gateway-stub.js';

const ADMIN = 'token-de-prueba-arranca-123';
const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };
const auth = { Authorization: `Bearer ${ADMIN}` };
const CLABE = '012180001234567899';

function boot(overrides: ContainerOverrides = {}) {
  const config = loadConfig({
    PEY_MODE: 'simulator',
    DATABASE_PATH: ':memory:',
    ADMIN_TOKEN: ADMIN,
    PUBLIC_BASE_URL: 'https://arranca.test',
  });
  const holder: { app?: Express } = {};
  const container = buildContainer(config, silent, {
    deliver: async (body, headers) => {
      if (!holder.app) throw new Error('app no lista');
      const res = await request(holder.app).post('/webhooks/pey').set(headers).send(body);
      return { status: res.status };
    },
    ...overrides,
  });
  holder.app = container.app;
  const events: DomainEvent[] = [];
  container.bus.subscribe((e) => events.push(e));
  return { app: container.app, events };
}

async function newQuote(app: Express, depositPercent = 50) {
  const created = await request(app)
    .post('/api/quotes')
    .set(auth)
    .send({
      title: 'Cambiar calentador',
      customerName: 'Lupita',
      items: [{ description: 'Calentador', quantity: 1, unitPrice: 4000 }],
      depositPercent,
    });
  return created.body.quote.id as string;
}

describe('Cuenta CLABE del negocio (ADR 0012)', () => {
  it('se registra PENDING, el webhook de Pey la activa y se avisa al tablero', async () => {
    const { app, events } = boot();
    expect((await request(app).get('/api/settings/bank-account').set(auth)).body).toEqual({ account: null });

    const created = await request(app)
      .post('/api/settings/bank-account')
      .set(auth)
      .send({ alias: 'BBVA del taller', holderName: 'Taller Arranca', clabe: CLABE, entity: 'BUSINESS' });
    expect(created.status).toBe(201);
    expect(created.body.account).toMatchObject({
      alias: 'BBVA del taller',
      clabeMasked: '•••• 7899',
      bankName: 'BBVA',
      codiStatus: 'PENDING',
    });
    // Nunca se guarda ni se devuelve la CLABE completa.
    expect(JSON.stringify(created.body)).not.toContain(CLABE);

    const id = created.body.account.bankAccountId as string;
    const activated = await request(app).post(`/dev/pey/bank-account/${id}/activate`);
    expect(activated.body.statuses).toEqual([200]);
    const after = await request(app).get('/api/settings/bank-account').set(auth);
    expect(after.body.account.codiStatus).toBe('ACTIVE');
    expect(events.filter((e) => e.type === 'CodiAccountActivated')).toHaveLength(1);

    const refreshed = await request(app).post('/api/settings/bank-account/refresh').set(auth);
    expect(refreshed.body.account.codiStatus).toBe('ACTIVE');
    expect(events.filter((e) => e.type === 'CodiAccountActivated')).toHaveLength(1);
  });

  it('valida la CLABE antes de llamar a Pey y protege las rutas', async () => {
    const { app } = boot();
    const bad = await request(app)
      .post('/api/settings/bank-account')
      .set(auth)
      .send({ alias: 'x', holderName: 'Taller', clabe: '012180001234567890', entity: 'BUSINESS' });
    expect(bad.status).toBe(422);
    expect(bad.body.error.type).toBe('INVALID_CLABE');
    expect((await request(app).get('/api/settings/bank-account')).status).toBe(401);
  });

  it('con la cuenta ACTIVE, los cobros CoDi se emiten a esa cuenta', async () => {
    const charges: CodiCharge[] = [];
    const gateway: PaymentGateway = {
      ...unusedGateway,
      createQr: (c) => {
        charges.push(c);
        return Promise.resolve({ codiQrId: `IDC-${String(charges.length)}`, qrString: 'qr' });
      },
      sendPushNotification: () => Promise.reject(new Error('no aplica')),
      getTransaction: () => Promise.resolve(null),
      listQrTransactions: () => Promise.resolve([]),
      registerBankAccount: () => Promise.resolve({ id: 'BA-ACTIVA', codiStatus: 'ACTIVE' }),
    };
    const { app } = boot({ gateway });
    const quoteId = await newQuote(app);
    await request(app).post(`/api/quotes/${quoteId}/payment-requests`).send({ channel: 'qr' });
    expect(charges[0]?.bankAccountId).toBeUndefined();

    await request(app)
      .post('/api/settings/bank-account')
      .set(auth)
      .send({ alias: 'BBVA', holderName: 'Taller Arranca', clabe: CLABE, entity: 'BUSINESS' });
    await request(app).post(`/api/quotes/${quoteId}/payment-requests`).send({ channel: 'qr' });
    expect(charges[1]?.bankAccountId).toBe('BA-ACTIVA');
  });
});

describe('Enlace de pago de Pey', () => {
  it('el cliente paga en la página del enlace, vuelve a su pantalla y el trabajo arranca una vez', async () => {
    const { app, events } = boot();
    const quoteId = await newQuote(app);
    const res = await request(app).post(`/api/quotes/${quoteId}/payment-requests`).send({ channel: 'link' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ channel: 'PAYMENT_LINK', amount: 2000 });
    const linkUrl = res.body.linkUrl as string;
    expect(linkUrl).toMatch(/^\/dev\/pey\/enlace\//);

    const page = await request(app).get(linkUrl);
    expect(page.status).toBe(200);
    expect(page.text).toContain('Pagar $2,000.00 (simulado)');

    const paid = await request(app).post(`${linkUrl}/pagar`);
    expect(paid.status).toBe(303);
    expect(paid.headers['location']).toBe(`https://arranca.test/c/${quoteId}?pago=enviado`);

    const view = await request(app).get(`/api/quotes/${quoteId}`);
    expect(view.body.status).toBe('IN_PROGRESS');
    expect(view.body.payments).toEqual([expect.objectContaining({ amount: 2000, channel: 'PAYMENT_LINK' })]);
    expect(events.filter((e) => e.type === 'JobDispatched')).toHaveLength(1);
  });

  it('el mismo webhook del enlace entregado dos veces se aplica una sola vez', async () => {
    const { app, events } = boot();
    const quoteId = await newQuote(app);
    const res = await request(app).post(`/api/quotes/${quoteId}/payment-requests`).send({ channel: 'link' });
    const sim = await request(app)
      .post('/dev/pey/simulate')
      .send({ paymentRequestId: res.body.id, deliveries: 2 });
    expect(sim.body.statuses).toEqual([200, 200]);
    expect((await request(app).get(`/api/quotes/${quoteId}`)).body.payments).toHaveLength(1);
    expect(events.filter((e) => e.type === 'JobDispatched')).toHaveLength(1);
  });

  it('si el webhook del enlace se pierde, la conciliación lo encuentra con GET /payment-link', async () => {
    const config = loadConfig({
      PEY_MODE: 'simulator',
      DATABASE_PATH: ':memory:',
      ADMIN_TOKEN: ADMIN,
      PUBLIC_BASE_URL: 'https://arranca.test',
    });
    const holder: { app?: Express } = {};
    const c = buildContainer(config, silent, {
      deliver: async (body, headers) => {
        if (!holder.app) throw new Error('app no lista');
        const r = await request(holder.app).post('/webhooks/pey').set(headers).send(body);
        return { status: r.status };
      },
    });
    holder.app = c.app;
    const quoteId = await newQuote(c.app, 100);
    const res = await request(c.app)
      .post(`/api/quotes/${quoteId}/payment-requests`)
      .send({ channel: 'link' });
    await request(c.app).post('/dev/pey/simulate').send({ paymentRequestId: res.body.id, deliveries: 0 });
    expect((await request(c.app).get(`/api/quotes/${quoteId}`)).body.status).toBe('AWAITING_DEPOSIT');

    expect(await c.reconcile()).toMatchObject({ applied: 1, failed: 0 });
    const jobs = (await request(c.app).get('/api/jobs').set(auth)).body.jobs;
    expect(jobs[0]).toMatchObject({ via: 'conciliacion' });
  });
});
