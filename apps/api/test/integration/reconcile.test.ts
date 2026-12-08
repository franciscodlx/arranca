import type { Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { Clock, PaymentGateway } from '../../src/application/ports.js';
import { loadConfig } from '../../src/main/config.js';
import { buildContainer } from '../../src/main/container.js';
import { unusedGateway } from '../support/gateway-stub.js';

const ADMIN = 'token-de-prueba-arranca-123';
const auth = { Authorization: `Bearer ${ADMIN}` };
const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };

class FakeClock implements Clock {
  constructor(private t = Date.parse('2026-12-08T18:00:00Z')) {}
  now = () => new Date(this.t);
  advance(seconds: number) {
    this.t += seconds * 1000;
  }
}

function boot(opts: { clock?: Clock; gateway?: PaymentGateway } = {}) {
  const config = loadConfig({
    PEY_MODE: 'simulator',
    DATABASE_PATH: ':memory:',
    ADMIN_TOKEN: ADMIN,
    PAYMENT_EXPIRATION_SECONDS: '900',
    RECONCILE_GRACE_SECONDS: '600',
  });
  const holder: { app?: Express } = {};
  const c = buildContainer(config, silent, {
    deliver: async (body, headers) => {
      if (!holder.app) throw new Error('app no lista');
      return { status: (await request(holder.app).post('/webhooks/pey').set(headers).send(body)).status };
    },
    ...(opts.clock ? { clock: opts.clock } : {}),
    ...(opts.gateway ? { gateway: opts.gateway } : {}),
  });
  holder.app = c.app;
  return c;
}

async function quoteWithCharge(app: Express, channel: 'qr' | 'push') {
  const q = await request(app)
    .post('/api/quotes')
    .set(auth)
    .send({
      title: 'Cambio de calentador',
      customerName: 'Lupita',
      customerPhone: '5512345678',
      items: [{ description: 'Calentador', quantity: 1, unitPrice: 1000 }],
      depositPercent: 50,
    });
  const quoteId = (q.body as { quote: { id: string } }).quote.id;
  const r = await request(app).post(`/api/quotes/${quoteId}/payment-requests`).send({ channel });
  return { quoteId, paymentRequestId: (r.body as { id: string }).id };
}

const view = async (app: Express, id: string) => (await request(app).get(`/api/quotes/${id}`)).body;

describe('Conciliación: el webhook se perdió, pero el trabajo arranca igual (una sola vez)', () => {
  it.each(['qr', 'push'] as const)(
    'cobro por %s pagado sin webhook → la conciliación lo aplica',
    async (channel) => {
      const { app } = boot();
      const { quoteId, paymentRequestId } = await quoteWithCharge(app, channel);

      const sim = await request(app).post('/dev/pey/simulate').send({ paymentRequestId, deliveries: 0 });
      expect(sim.body.statuses).toEqual([]);
      expect((await view(app, quoteId)).status).toBe('AWAITING_DEPOSIT');

      const first = await request(app).post('/api/ops/reconcile').set(auth);
      expect(first.body).toEqual({ checked: 1, applied: 1, failed: 0 });
      const v = await view(app, quoteId);
      expect(v.status).toBe('IN_PROGRESS');
      expect(v.job.crew).toBeTruthy();

      // Correr otra vez no cambia nada: el cobro ya está pagado.
      expect((await request(app).post('/api/ops/reconcile').set(auth)).body).toEqual({
        checked: 0,
        applied: 0,
        failed: 0,
      });
    },
  );

  it('si el webhook llega DESPUÉS de conciliar, se reconoce como duplicado', async () => {
    const c = boot();
    const { quoteId, paymentRequestId } = await quoteWithCharge(c.app, 'qr');
    const sim = await request(c.app).post('/dev/pey/simulate').send({ paymentRequestId, deliveries: 0 });
    await request(c.app).post('/api/ops/reconcile').set(auth);

    const body = JSON.stringify({
      type: 'codi.qr.payment_received',
      amount: 500,
      datePaid: Math.floor(Date.now() / 1000),
      transactionId: sim.body.transactionId,
      metadata: { externalMetadata: { quoteId, paymentRequestId } },
    });
    const ts = Math.floor(Date.now() / 1000);
    const late = await request(c.app)
      .post('/webhooks/pey')
      .set({
        'webhook-id': 'msg_tarde',
        'webhook-timestamp': String(ts),
        'webhook-signature': c.signer.sign('msg_tarde', ts, body),
      })
      .send(body);
    expect(late.body.outcome).toBe('duplicate');
    expect((await view(c.app, quoteId)).payments).toHaveLength(1);
    const jobs = (await request(c.app).get('/api/jobs').set(auth)).body.jobs;
    expect(jobs).toHaveLength(1);
    // El trabajo lo arrancó la conciliación; el webhook tardío cuenta como cargo duplicado bloqueado.
    expect(jobs[0].via).toBe('conciliacion');
    const metrics = (await request(c.app).get('/api/metrics').set(auth)).body;
    expect(metrics).toMatchObject({ viaReconcile: 1, viaWebhook: 0, duplicatesBlocked: 1 });
  });

  it('no pregunta por cobros vencidos más allá del margen', async () => {
    const clock = new FakeClock();
    const { app } = boot({ clock });
    await quoteWithCharge(app, 'qr');
    clock.advance(900 + 599);
    expect((await request(app).post('/api/ops/reconcile').set(auth)).body.checked).toBe(1);
    clock.advance(2);
    expect((await request(app).post('/api/ops/reconcile').set(auth)).body.checked).toBe(0);
  });

  it('cuenta los fallos de Pey sin detener la corrida', async () => {
    const failing: PaymentGateway = {
      ...unusedGateway,
      createQr: () => Promise.resolve({ codiQrId: 'IDC-X', qrString: 'qr' }),
      sendPushNotification: () => Promise.resolve({ transactionId: 'TX-PN', codiId: '1'.repeat(20) }),
      getTransaction: () => Promise.reject(new Error('Pey 503')),
      listQrTransactions: () => Promise.reject(new Error('Pey 503')),
    };
    const { app } = boot({ gateway: failing });
    await quoteWithCharge(app, 'qr');
    await quoteWithCharge(app, 'push');
    expect((await request(app).post('/api/ops/reconcile').set(auth)).body).toEqual({
      checked: 2,
      applied: 0,
      failed: 2,
    });
  });
});

describe('Diagnóstico de pagos', () => {
  it('muestra las entregas recientes del webhook y la última conciliación', async () => {
    const { app } = boot();
    const { paymentRequestId } = await quoteWithCharge(app, 'qr');
    await request(app).post('/dev/pey/simulate').send({ paymentRequestId, deliveries: 2 });
    await request(app).post('/api/ops/reconcile').set(auth);

    const res = await request(app).get('/api/ops/payments').set(auth);
    expect(res.body.mode).toBe('simulator');
    expect(res.body.deliveries.map((d: { outcome: string }) => d.outcome)).toEqual(['applied']);
    expect(res.body.deliveries[0].eventType).toBe('codi.qr.payment_received');
    expect(res.body.lastReconcile).toMatchObject({ checked: 0, applied: 0 });
  });

  it('exige el token del negocio', async () => {
    const { app } = boot();
    expect((await request(app).get('/api/ops/payments')).status).toBe(401);
    expect((await request(app).post('/api/ops/reconcile')).status).toBe(401);
  });
});
