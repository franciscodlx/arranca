import type { Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { PushMessage, PushSender, PushSubscriptionData } from '../../src/application/ports.js';
import type { DomainEvent } from '../../src/domain/events.js';
import { loadConfig } from '../../src/main/config.js';
import { buildContainer } from '../../src/main/container.js';

const ADMIN = 'token-de-prueba-arranca-123';
const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };
const auth = { Authorization: `Bearer ${ADMIN}` };

const sub = (id: string): PushSubscriptionData => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
  keys: { p256dh: 'BPk-clave-publica-de-prueba', auth: 'secreto-de-prueba' },
});

/** Doble del servicio push: registra lo enviado; los endpoints «gone-*» ya no existen. */
class FakePush implements PushSender {
  readonly publicKey = 'BPublicaDePrueba';
  readonly sent: { endpoint: string; message: PushMessage }[] = [];
  send(subscription: PushSubscriptionData, message: PushMessage): Promise<'sent' | 'gone'> {
    if (subscription.endpoint.includes('gone-')) return Promise.resolve('gone');
    this.sent.push({ endpoint: subscription.endpoint, message });
    return Promise.resolve('sent');
  }
}

function boot(push: PushSender | null = new FakePush()) {
  const config = loadConfig({
    PEY_MODE: 'simulator',
    DATABASE_PATH: ':memory:',
    ADMIN_TOKEN: ADMIN,
    CREWS: 'Cuadrilla Norte',
  });
  const holder: { app?: Express } = {};
  const c = buildContainer(config, silent, {
    push,
    deliver: async (body, headers) => {
      if (!holder.app) throw new Error('app no lista');
      const r = await request(holder.app).post('/webhooks/pey').set(headers).send(body);
      return { status: r.status };
    },
  });
  holder.app = c.app;
  const events: DomainEvent[] = [];
  c.bus.subscribe((e) => events.push(e));
  return { app: c.app, events };
}

async function paidQuote(app: Express) {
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
  await request(app).post('/dev/pey/simulate').send({ paymentRequestId: charge.body.id });
  return quoteId;
}

const settle = () => new Promise((r) => setTimeout(r, 20));

describe('La cuadrilla se entera y confirma (ADR 0013)', () => {
  it('avisa a los celulares de la cuadrilla, borra los vencidos y la confirmación llega al cliente una vez', async () => {
    const push = new FakePush();
    const { app, events } = boot(push);
    const crews = await request(app).get('/api/crews').set(auth);
    expect(crews.body).toEqual({ crews: ['Cuadrilla Norte'], pushPublicKey: 'BPublicaDePrueba' });

    for (const id of ['cel-1', 'gone-2']) {
      const r = await request(app)
        .post('/api/crews/subscriptions')
        .set(auth)
        .send({ crew: 'Cuadrilla Norte', subscription: sub(id) });
      expect(r.status).toBe(201);
    }

    const quoteId = await paidQuote(app);
    await settle();
    expect(push.sent).toHaveLength(1);
    expect(push.sent[0]?.message).toMatchObject({
      title: 'Nuevo trabajo: Cambiar calentador',
      url: '/cuadrilla?c=Cuadrilla%20Norte',
    });

    // El celular vencido se borró: el siguiente trabajo solo va al vigente.
    await paidQuote(app);
    await settle();
    expect(push.sent.map((s) => s.endpoint)).toEqual([sub('cel-1').endpoint, sub('cel-1').endpoint]);

    const view = await request(app).get(`/api/quotes/${quoteId}`);
    expect(view.body.job.acknowledgedAt).toBeNull();
    const jobId = (await request(app).get('/api/jobs').set(auth)).body.jobs.find(
      (j: { quoteId: string }) => j.quoteId === quoteId,
    ).id as string;

    expect((await request(app).post(`/api/jobs/${jobId}/ack`).set(auth)).body).toEqual({
      acknowledged: true,
    });
    expect((await request(app).post(`/api/jobs/${jobId}/ack`).set(auth)).body).toEqual({
      acknowledged: false,
    });
    expect(events.filter((e) => e.type === 'CrewAcknowledged')).toHaveLength(1);
    expect((await request(app).get(`/api/quotes/${quoteId}`)).body.job.acknowledgedAt).toEqual(
      expect.any(String),
    );
  });

  it('rechaza cuadrillas desconocidas y endpoints que no son de un servicio push', async () => {
    const { app } = boot();
    const unknown = await request(app)
      .post('/api/crews/subscriptions')
      .set(auth)
      .send({ crew: 'Otra', subscription: sub('x') });
    expect(unknown.body.error.type).toBe('UNKNOWN_CREW');
    const ssrf = await request(app)
      .post('/api/crews/subscriptions')
      .set(auth)
      .send({ crew: 'Cuadrilla Norte', subscription: { ...sub('x'), endpoint: 'https://10.0.0.1/x' } });
    expect(ssrf.status).toBe(422);
    expect(ssrf.body.error.type).toBe('INVALID_PUSH_SUBSCRIPTION');
    expect((await request(app).post('/api/jobs/nope/ack').set(auth)).status).toBe(404);
    expect((await request(app).get('/api/crews')).status).toBe(401);
  });

  it('sin llaves VAPID no hay avisos, pero la cuadrilla igual puede confirmar', async () => {
    const { app } = boot(null);
    expect((await request(app).get('/api/crews').set(auth)).body.pushPublicKey).toBeNull();
    await paidQuote(app);
    const [job] = (await request(app).get('/api/jobs').set(auth)).body.jobs as { id: string }[];
    expect(
      (
        await request(app)
          .post(`/api/jobs/${job?.id ?? ''}/ack`)
          .set(auth)
      ).body.acknowledged,
    ).toBe(true);
  });
});
