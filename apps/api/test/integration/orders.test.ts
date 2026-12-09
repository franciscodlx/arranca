import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '../../src/domain/events.js';
import { loadConfig } from '../../src/main/config.js';
import { buildContainer } from '../../src/main/container.js';

const ADMIN = 'token-de-prueba-arranca-123';
const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };
const auth = { Authorization: `Bearer ${ADMIN}` };

function boot(env: Record<string, string> = {}) {
  const config = loadConfig({
    PEY_MODE: 'simulator',
    DATABASE_PATH: ':memory:',
    ADMIN_TOKEN: ADMIN,
    BUSINESS_WHATSAPP: '+52 55 1111 2222',
    ...env,
  });
  const c = buildContainer(config, silent, { push: null, deliver: () => Promise.resolve({ status: 200 }) });
  const events: DomainEvent[] = [];
  c.bus.subscribe((e) => events.push(e));
  return { app: c.app, events };
}

const order = {
  customerName: '  Don   Beto ',
  customerPhone: '55 9876 5432',
  description: 'Se me tapó la coladera del baño, ¿pueden venir hoy?',
};

describe('Pedidos por QR o WhatsApp (ADR 0015)', () => {
  it('el cliente pide sin cuenta, el negocio lo ve y al cotizar el pedido sale de la bandeja', async () => {
    const { app, events } = boot();
    expect((await request(app).get('/healthz')).body.whatsapp).toBe('5511112222');

    const placed = await request(app).post('/api/orders').send(order);
    expect(placed.status).toBe(201);
    expect(placed.body.phoneMasked).toBe('••• ••• 5432');
    expect(events).toEqual([expect.objectContaining({ type: 'OrderPlaced', customerName: 'Don Beto' })]);

    const open = await request(app).get('/api/orders').set(auth);
    expect(open.body.orders).toEqual([
      expect.objectContaining({
        id: placed.body.id,
        customerName: 'Don Beto',
        customerPhone: '5598765432',
        description: order.description,
      }),
    ]);

    const quote = await request(app)
      .post('/api/quotes')
      .set(auth)
      .send({
        title: 'Destapar coladera',
        customerName: 'Don Beto',
        customerPhone: '5598765432',
        items: [{ description: 'Servicio', quantity: 1, unitPrice: 600 }],
        depositPercent: 50,
        orderId: placed.body.id,
      });
    expect(quote.status).toBe(201);
    expect((await request(app).get('/api/orders').set(auth)).body.orders).toEqual([]);
  });

  it('valida el pedido, descarta bots con el campo trampa y protege la bandeja', async () => {
    const { app } = boot();
    const badPhone = await request(app)
      .post('/api/orders')
      .send({ ...order, customerPhone: '12345' });
    expect(badPhone.status).toBe(400);
    const bot = await request(app)
      .post('/api/orders')
      .send({ ...order, website: 'https://spam.test' });
    expect(bot.status).toBe(400);
    expect((await request(app).get('/api/orders')).status).toBe(401);
    expect((await request(app).get('/api/orders').set(auth)).body.orders).toEqual([]);
  });

  it('limita los pedidos por IP', async () => {
    const { app } = boot({ ORDERS_PER_IP: '2' });
    expect((await request(app).post('/api/orders').send(order)).status).toBe(201);
    expect((await request(app).post('/api/orders').send(order)).status).toBe(201);
    const third = await request(app).post('/api/orders').send(order);
    expect(third.status).toBe(429);
    expect(Number(third.headers['retry-after'])).toBeGreaterThan(0);
  });
});
