import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ConfirmedTransaction, PaymentGateway } from '../../src/application/ports.js';
import { PaymentProviderError } from '../../src/application/errors.js';
import { Money } from '../../src/domain/money.js';
import { loadConfig } from '../../src/main/config.js';
import { buildContainer } from '../../src/main/container.js';
import { unusedGateway } from '../support/gateway-stub.js';

const ADMIN = 'token-de-prueba-arranca-123';
const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };

function boot(env: Record<string, string> = {}, gateway?: PaymentGateway) {
  const config = loadConfig({
    PEY_MODE: 'simulator',
    DATABASE_PATH: ':memory:',
    ADMIN_TOKEN: ADMIN,
    PUBLIC_BASE_URL: 'https://arranca.test',
    CREWS: 'Norte,Sur',
    ...env,
  });
  const holder: { app?: Express } = {};
  const container = buildContainer(config, silent, {
    deliver: async (body, headers) => {
      if (!holder.app) throw new Error('app no lista');
      const res = await request(holder.app).post('/webhooks/pey').set(headers).send(body);
      return { status: res.status };
    },
    ...(gateway ? { gateway } : {}),
  });
  holder.app = container.app;
  return container;
}

async function createQuote(app: Express, depositPercent = 30) {
  const res = await request(app)
    .post('/api/quotes')
    .set('Authorization', `Bearer ${ADMIN}`)
    .send({
      title: 'Impermeabilizar azotea',
      customerName: 'Lupita',
      customerPhone: '+52 55 1234 5678',
      items: [
        { description: 'Material', quantity: 2, unitPrice: 1500 },
        { description: 'Mano de obra', quantity: 1, unitPrice: 2000 },
      ],
      depositPercent,
    });
  expect(res.status).toBe(201);
  return res.body as { quote: { id: string }; customerUrl: string };
}

async function charge(app: Express, quoteId: string, channel: 'qr' | 'push' = 'qr') {
  const res = await request(app).post(`/api/quotes/${quoteId}/payment-requests`).send({ channel });
  expect(res.status).toBe(201);
  return res.body as { id: string; amount: number; qrString: string | null; phoneMasked: string | null };
}

const view = async (app: Express, id: string) => (await request(app).get(`/api/quotes/${id}`)).body;

describe('Recorrido completo: cotización → anticipo CoDi → trabajo arrancado → saldo al entregar', () => {
  let ctx: ReturnType<typeof boot>;
  beforeEach(() => {
    ctx = boot();
  });

  it('el anticipo por QR arranca el trabajo y activa una cuadrilla; el saldo por celular lo liquida', async () => {
    const { quote, customerUrl } = await createQuote(ctx.app);
    expect(customerUrl).toBe(`https://arranca.test/c/${quote.id}`);

    const qr = await charge(ctx.app, quote.id, 'qr');
    expect(qr.amount).toBe(1500);
    expect(qr.qrString).toContain('TYP');
    expect((await view(ctx.app, quote.id)).activeRequest.id).toBe(qr.id);

    const paid = await request(ctx.app).post('/dev/pey/simulate').send({ paymentRequestId: qr.id });
    expect(paid.body.statuses).toEqual([200]);

    let v = await view(ctx.app, quote.id);
    expect(v).toMatchObject({
      status: 'IN_PROGRESS',
      paid: 1500,
      balance: 3500,
      due: { amount: 3500, purpose: 'BALANCE' },
    });
    expect(v.job.crew).toBe('Norte');

    const jobs = await request(ctx.app).get('/api/jobs').set('Authorization', `Bearer ${ADMIN}`);
    expect(jobs.body.jobs).toHaveLength(1);

    const pn = await charge(ctx.app, quote.id, 'push');
    expect(pn).toMatchObject({ amount: 3500, phoneMasked: '••• ••• 5678' });
    await request(ctx.app).post('/dev/pey/simulate').send({ paymentRequestId: pn.id });

    v = await view(ctx.app, quote.id);
    expect(v).toMatchObject({ status: 'PAID_IN_FULL', balance: 0, activeRequest: null });
    expect(v.payments.map((p: { channel: string }) => p.channel)).toEqual(['CODI_QR', 'CODI_PUSH']);

    const again = await request(ctx.app)
      .post(`/api/quotes/${quote.id}/payment-requests`)
      .send({ channel: 'qr' });
    expect(again.status).toBe(409);
  });

  it('la misma entrega repetida 3 veces cumple UNA sola vez', async () => {
    const { quote } = await createQuote(ctx.app);
    const qr = await charge(ctx.app, quote.id);
    const res = await request(ctx.app)
      .post('/dev/pey/simulate')
      .send({ paymentRequestId: qr.id, deliveries: 3 });
    expect(res.body.statuses).toEqual([200, 200, 200]);

    const v = await view(ctx.app, quote.id);
    expect(v.paid).toBe(1500);
    expect(v.payments).toHaveLength(1);
    const jobs = await request(ctx.app).get('/api/jobs').set('Authorization', `Bearer ${ADMIN}`);
    expect(jobs.body.jobs).toHaveLength(1);
  });

  it('con confirmación activa, un cargo firmado que Pey no reconoce como PAID no se cumple', async () => {
    const { quote } = await createQuote(ctx.app);
    const qr = await charge(ctx.app, quote.id);
    const outcomes: string[] = [];
    const events: string[] = [];
    ctx.bus.subscribe((e) => events.push(e.type));

    const body = JSON.stringify({
      type: 'codi.qr.payment_received',
      amount: 1500,
      datePaid: Math.floor(Date.now() / 1000),
      transactionId: 'TX-UNICO',
      metadata: { externalMetadata: { quoteId: quote.id, paymentRequestId: qr.id } },
    });
    for (const id of ['msg_a', 'msg_b']) {
      const ts = Math.floor(Date.now() / 1000);
      const res = await request(ctx.app)
        .post('/webhooks/pey')
        .set({
          'webhook-id': id,
          'webhook-timestamp': String(ts),
          'webhook-signature': ctx.signer.sign(id, ts, body),
        })
        .set('content-type', 'application/json')
        .send(body);
      outcomes.push(res.body.outcome);
    }
    // El «proveedor» (simulador) nunca emitió TX-UNICO: sin confirmación del servidor no hay cumplimiento.
    expect(outcomes).toEqual(['unconfirmed', 'unconfirmed']);
    expect(events).toEqual([]);
  });

  it('sin confirmación del proveedor: cargo duplicado con otro webhook-id → duplicate', async () => {
    ctx = boot({ PEY_CONFIRM_TRANSACTIONS: 'false' });
    const { quote } = await createQuote(ctx.app);
    const qr = await charge(ctx.app, quote.id);
    const body = JSON.stringify({
      type: 'codi.qr.payment_received',
      amount: 1500,
      datePaid: Math.floor(Date.now() / 1000),
      transactionId: 'TX-UNICO',
      metadata: { externalMetadata: { quoteId: quote.id, paymentRequestId: qr.id } },
    });
    const outcomes: string[] = [];
    for (const id of ['msg_a', 'msg_b']) {
      const ts = Math.floor(Date.now() / 1000);
      const res = await request(ctx.app)
        .post('/webhooks/pey')
        .set({
          'webhook-id': id,
          'webhook-timestamp': String(ts),
          'webhook-signature': ctx.signer.sign(id, ts, body),
        })
        .set('content-type', 'application/json')
        .send(body);
      outcomes.push(res.body.outcome);
    }
    expect(outcomes).toEqual(['applied', 'duplicate']);
    expect((await view(ctx.app, quote.id)).paid).toBe(1500);
  });

  it('rechaza webhooks sin firma válida (401) y no toca nada', async () => {
    const { quote } = await createQuote(ctx.app);
    const res = await request(ctx.app)
      .post('/webhooks/pey')
      .set({
        'webhook-id': 'x',
        'webhook-timestamp': String(Math.floor(Date.now() / 1000)),
        'webhook-signature': 'v1,AAAA',
      })
      .send('{"type":"codi.qr.payment_received"}');
    expect(res.status).toBe(401);
    expect((await view(ctx.app, quote.id)).status).toBe('AWAITING_DEPOSIT');
  });

  it('ignora eventos ajenos al cobro (200) y pagos que no son nuestros (unmatched)', async () => {
    const send = async (id: string, payload: unknown) => {
      const body = JSON.stringify(payload);
      const ts = Math.floor(Date.now() / 1000);
      return request(ctx.app)
        .post('/webhooks/pey')
        .set({
          'webhook-id': id,
          'webhook-timestamp': String(ts),
          'webhook-signature': ctx.signer.sign(id, ts, body),
        })
        .send(body);
    };
    expect((await send('m1', { type: 'customer.updated' })).body.outcome).toBe('ignored');
    ctx = boot({ PEY_CONFIRM_TRANSACTIONS: 'false' });
    const foreign = await send('m2', {
      type: 'codi.pn.payment_received',
      amount: 10,
      datePaid: Math.floor(Date.now() / 1000),
      transactionId: 'TX-AJENO',
    });
    expect(foreign.status).toBe(200);
    expect(foreign.body.outcome).toBe('unmatched');
  });

  it('si Pey aún no confirma la transacción, pide reintento (503) y la aplica cuando ya está PAID', async () => {
    const paid = new Set<string>();
    const fake: PaymentGateway = {
      ...unusedGateway,
      createQr: () => Promise.resolve({ codiQrId: 'IDC-1', qrString: 'qr' }),
      sendPushNotification: () => Promise.reject(new Error('no aplica')),
      listQrTransactions: () => Promise.resolve([]),
      getTransaction: (id): Promise<ConfirmedTransaction | null> =>
        Promise.resolve({
          id,
          status: paid.has(id) ? 'PAID' : 'PENDING',
          amount: Money.fromPesos(1500),
          externalMetadata: {},
        }),
    };
    ctx = boot({}, fake);
    const { quote } = await createQuote(ctx.app);
    await charge(ctx.app, quote.id);
    const body = JSON.stringify({
      type: 'codi.qr.payment_received',
      amount: 1500,
      codiQrId: 'IDC-1',
      datePaid: Math.floor(Date.now() / 1000),
      transactionId: 'TX-LIVE',
    });
    const deliver = () => {
      const ts = Math.floor(Date.now() / 1000);
      return request(ctx.app)
        .post('/webhooks/pey')
        .set({
          'webhook-id': 'msg_live',
          'webhook-timestamp': String(ts),
          'webhook-signature': ctx.signer.sign('msg_live', ts, body),
        })
        .send(body);
    };
    const first = await deliver();
    expect(first.status).toBe(503);
    expect(first.headers['retry-after']).toBe('30');

    paid.add('TX-LIVE');
    const second = await deliver();
    expect(second.body.outcome).toBe('applied');
    expect((await view(ctx.app, quote.id)).status).toBe('IN_PROGRESS');
  });
});

describe('Bordes HTTP', () => {
  it('protege las rutas del negocio con el token', async () => {
    const { app } = boot();
    expect((await request(app).post('/api/quotes').send({})).status).toBe(401);
    expect((await request(app).get('/api/jobs').set('Authorization', 'Bearer otro')).status).toBe(401);
  });

  it('valida entradas y traduce errores', async () => {
    const { app } = boot();
    const bad = await request(app)
      .post('/api/quotes')
      .set('Authorization', `Bearer ${ADMIN}`)
      .send({ title: '' });
    expect(bad.status).toBe(400);
    expect((await request(app).get('/api/quotes/no-existe')).status).toBe(404);
    const { quote } = await createQuote(app);
    const badPhone = await request(app)
      .post(`/api/quotes/${quote.id}/payment-requests`)
      .send({ channel: 'push', phone: '123' });
    expect(badPhone.status).toBe(422);
  });

  it('limita los cobros por cotización (evita spam de notificaciones)', async () => {
    const { app } = boot({ MAX_REQUESTS_PER_QUOTE: '2' });
    const { quote } = await createQuote(app);
    await charge(app, quote.id);
    await charge(app, quote.id);
    expect(
      (await request(app).post(`/api/quotes/${quote.id}/payment-requests`).send({ channel: 'qr' })).status,
    ).toBe(429);
  });

  it('traduce los errores de Pey sin usar 502 (Cloudflare lo tapa con su página)', async () => {
    const failing = (error: PaymentProviderError): PaymentGateway => ({
      ...unusedGateway,
      createQr: () => Promise.reject(error),
      sendPushNotification: () => Promise.reject(error),
      getTransaction: () => Promise.resolve(null),
      listQrTransactions: () => Promise.resolve([]),
    });
    const codiOff = boot(
      {},
      failing(new PaymentProviderError('API key does not have CoDi enabled', 400, 'INVALID_STATE')),
    );
    const q1 = (await createQuote(codiOff.app)).quote;
    const rejected = await request(codiOff.app)
      .post(`/api/quotes/${q1.id}/payment-requests`)
      .send({ channel: 'qr' });
    expect(rejected.status).toBe(424);
    expect(rejected.body.error.type).toBe('CODI_NOT_ENABLED');

    const down = boot({}, failing(new PaymentProviderError('Pey no respondió: timeout')));
    const q2 = (await createQuote(down.app)).quote;
    const unavailable = await request(down.app)
      .post(`/api/quotes/${q2.id}/payment-requests`)
      .send({ channel: 'qr' });
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers['retry-after']).toBe('30');
  });

  it('informa el modo en /healthz y oculta el simulador en live', async () => {
    expect((await request(boot().app).get('/healthz')).body).toEqual({
      ok: true,
      mode: 'simulator',
      businessName: 'Taller Arranca',
      whatsapp: null,
    });
    const live = boot({
      PEY_MODE: 'live',
      PEY_API_KEY: 'sk_live_prueba',
      PEY_WEBHOOK_SECRET: 'whsec_' + Buffer.from('secreto-live').toString('base64'),
    });
    expect((await request(live.app).get('/healthz')).body.mode).toBe('live');
    expect((await request(live.app).post('/dev/pey/simulate').send({ paymentRequestId: 'x' })).status).toBe(
      404,
    );
  });
});

describe('Cabeceras de seguridad', () => {
  it('CSP solo permite scripts propios y el beacon de Cloudflare', async () => {
    const res = await request(boot().app).get('/healthz');
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toContain("script-src 'self' https://static.cloudflareinsights.com");
    expect(csp).toContain("connect-src 'self' https://cloudflareinsights.com");
    expect(csp).not.toContain('upgrade-insecure-requests');
  });
});
