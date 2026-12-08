import type { Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { DraftUnavailableError } from '../../src/application/errors.js';
import type { QuoteDrafter } from '../../src/application/ports.js';
import { loadConfig } from '../../src/main/config.js';
import { buildContainer } from '../../src/main/container.js';

const ADMIN = 'token-de-prueba-arranca-123';
const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };
const auth = { Authorization: `Bearer ${ADMIN}` };

function boot(drafter?: QuoteDrafter) {
  const config = loadConfig({
    PEY_MODE: 'simulator',
    DATABASE_PATH: ':memory:',
    ADMIN_TOKEN: ADMIN,
    PUBLIC_BASE_URL: 'https://arranca.test',
    LOYALTY_GOAL: '2',
    LOYALTY_REWARD_PERCENT: '10',
  });
  const holder: { app?: Express } = {};
  const container = buildContainer(config, silent, {
    deliver: async (body, headers) => {
      if (!holder.app) throw new Error('app no lista');
      const res = await request(holder.app).post('/webhooks/pey').set(headers).send(body);
      return { status: res.status };
    },
    ...(drafter ? { drafter } : {}),
  });
  holder.app = container.app;
  return container.app;
}

async function paidJob(app: Express, extra: Record<string, unknown> = {}) {
  const created = await request(app)
    .post('/api/quotes')
    .set(auth)
    .send({
      title: 'Destapar coladera',
      customerName: 'Lupita',
      customerPhone: '55 1234 5678',
      items: [{ description: 'Servicio', quantity: 1, unitPrice: 1000 }],
      depositPercent: 100,
      ...extra,
    });
  expect(created.status).toBe(201);
  const quoteId = (created.body as { quote: { id: string } }).quote.id;
  const charge = await request(app).post(`/api/quotes/${quoteId}/payment-requests`).send({ channel: 'qr' });
  await request(app).post('/dev/pey/simulate').send({ paymentRequestId: charge.body.id, deliveries: 2 });
  return (await request(app).get(`/api/quotes/${quoteId}`)).body;
}

describe('Lealtad: sellos por trabajo pagado', () => {
  it('sella una vez por trabajo (aunque el webhook llegue dos veces) y canjea la recompensa', async () => {
    const app = boot();
    const first = await paidJob(app);
    expect(first.status).toBe('PAID_IN_FULL');
    expect(first.loyalty).toMatchObject({ stamps: 1, progress: 1, goal: 2, rewardsAvailable: 0 });

    await paidJob(app);
    const card = await request(app).get('/api/loyalty').query({ phone: '5512345678' }).set(auth);
    expect(card.body).toMatchObject({ stamps: 2, rewardsAvailable: 1, rewardPercent: 10 });

    const rewarded = await paidJob(app, { redeemReward: true });
    expect(rewarded).toMatchObject({ subtotal: 1000, discountPercent: 10, discount: 100, total: 900 });
    expect(rewarded.payments[0].amount).toBe(900);

    const noMore = await request(app)
      .post('/api/quotes')
      .set(auth)
      .send({
        title: 'Otra',
        customerName: 'Lupita',
        customerPhone: '5512345678',
        items: [{ description: 'Servicio', quantity: 1, unitPrice: 500 }],
        redeemReward: true,
      });
    expect(noMore.status).toBe(409);
    expect(noMore.body.error.type).toBe('NO_REWARD_AVAILABLE');
  });

  it('sin celular no hay tarjeta', async () => {
    const app = boot();
    const created = await request(app)
      .post('/api/quotes')
      .set(auth)
      .send({ title: 'x', customerName: 'y', items: [{ description: 'z', quantity: 1, unitPrice: 10 }] });
    expect(created.body.quote.loyalty).toBeNull();
  });
});

describe('Cotizar hablando: POST /api/quotes/draft', () => {
  it('arma un borrador con el lector por reglas (sin ANTHROPIC_API_KEY) y no crea nada', async () => {
    const app = boot();
    const res = await request(app)
      .post('/api/quotes/draft')
      .set(auth)
      .send({ text: 'cambiar calentador de 6 litros, 3200 más 800 de instalación' });
    expect(res.status).toBe(200);
    expect(res.body.source).toBe('reglas');
    expect(res.body.draft.items).toHaveLength(2);
  });

  it('protege la ruta y valida el texto', async () => {
    const app = boot();
    expect((await request(app).post('/api/quotes/draft').send({ text: 'hola mundo' })).status).toBe(401);
    expect((await request(app).post('/api/quotes/draft').set(auth).send({ text: ' a ' })).status).toBe(400);
  });

  it('si Claude falla, responde con el lector por reglas', async () => {
    const broken: QuoteDrafter = {
      name: 'claude',
      draft: () => Promise.reject(new DraftUnavailableError('caído')),
    };
    const res = await request(boot(broken))
      .post('/api/quotes/draft')
      .set(auth)
      .send({ text: 'pintar recámara 1800' });
    expect(res.status).toBe(200);
    expect(res.body.source).toBe('reglas');
    expect(res.body.draft.notes[0]).toContain('lector básico');
  });
});
