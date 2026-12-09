import express, { type Express, type Request } from 'express';
import helmet from 'helmet';
import type { EventStream } from '../../application/ports.js';
import type { CreateQuote } from '../../application/use-cases/create-quote.js';
import type { ManageBusinessAccount } from '../../application/use-cases/business-account.js';
import type { CompleteJob } from '../../application/use-cases/complete-job.js';
import type { Orders } from '../../application/use-cases/orders.js';
import type { CrewDispatch } from '../../application/use-cases/crew-dispatch.js';
import type { DemoMetrics } from '../../application/use-cases/demo-metrics.js';
import type { DraftQuote } from '../../application/use-cases/draft-quote.js';
import type { GetLoyaltySummary } from '../../application/use-cases/loyalty-summary.js';
import type { HandlePaymentNotification } from '../../application/use-cases/handle-payment-notification.js';
import type { ListJobs } from '../../application/use-cases/list-jobs.js';
import type { GetPaymentDiagnostics } from '../../application/use-cases/payment-diagnostics.js';
import type { GetQuoteView } from '../../application/use-cases/quote-view.js';
import { toPaymentRequestView } from '../../application/use-cases/quote-view.js';
import type { RequestPayment } from '../../application/use-cases/request-payment.js';
import { BOARD_COOKIE, BOARD_COOKIE_MAX_AGE_S, boardCookieValue, requireAdmin } from './auth.js';
import { errorHandler } from './errors.js';
import type { Logger } from './logger.js';
import {
  bankAccountBody,
  orderBody,
  crewSubscriptionBody,
  unsubscribeBody,
  createQuoteBody,
  draftQuoteBody,
  loyaltyQuery,
  paymentRequestBody,
  simulateBody,
} from './schemas.js';
import { rateLimit } from './rate-limit.js';
import { openSse } from './sse.js';

export type SimulatePayment = (input: {
  paymentRequestId: string;
  amount?: number;
  deliveries?: number;
}) => Promise<{ transactionId: string; statuses: number[] }>;

export interface HttpDeps {
  createQuote: CreateQuote;
  draftQuote: DraftQuote;
  loyaltySummary: GetLoyaltySummary;
  requestPayment: RequestPayment;
  handleNotification: HandlePaymentNotification;
  reconcile: () => Promise<{ checked: number; applied: number; failed: number }>;
  diagnostics: GetPaymentDiagnostics;
  getQuoteView: GetQuoteView;
  listJobs: ListJobs;
  businessAccount: ManageBusinessAccount;
  crewDispatch: CrewDispatch;
  completeJob: CompleteJob;
  orders: Orders;
  businessWhatsapp: string | null;
  ordersPerIp: number;
  metrics: { execute(): DemoMetrics };
  events: EventStream;
  adminToken: string;
  publicBaseUrl: string;
  businessName: string;
  logger: Logger;
  /** Solo en PEY_MODE=simulator. */
  simulate?: SimulatePayment;
  /** Solo en simulador: la «página de Pey» del enlace y el alta simulada de la cuenta. */
  simulatorPages?: {
    link(paymentLinkId: string): { successUrl: string; backUrl: string; amount: number } | null;
    activateBankAccount(id: string): Promise<{ statuses: number[] }>;
    paymentRequestIdForLink(paymentLinkId: string): string | null;
  };
  /** Directorio de la web compilada (iteración 2). */
  staticDir?: string;
}

function headersOf(req: Request): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(req.headers)) out[k.toLowerCase()] = Array.isArray(v) ? v.join(' ') : v;
  return out;
}

export function createHttpApp(deps: HttpDeps): Express {
  const app = express();
  const { admin, adminStream } = requireAdmin(deps.adminToken);
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback, uniquelocal');
  app.use(
    helmet({
      // CSP estricta: solo scripts propios; QR como data: URL. Sin upgrade-insecure-requests
      // para que funcione en http://localhost (en producción TLS lo pone Cloudflare).
      // Cloudflare inyecta su beacon de Web Analytics en las páginas del túnel: se permite solo ese origen.
      contentSecurityPolicy: {
        directives: {
          'img-src': ["'self'", 'data:'],
          'script-src': ["'self'", 'https://static.cloudflareinsights.com'],
          'connect-src': ["'self'", 'https://cloudflareinsights.com'],
          upgradeInsecureRequests: null,
        },
      },
    }),
  );

  app.get('/healthz', (_req, res) => {
    res.json({
      ok: true,
      mode: deps.simulate ? 'simulator' : 'live',
      businessName: deps.businessName,
      whatsapp: deps.businessWhatsapp,
    });
  });

  // ── Webhook de Pey: cuerpo CRUDO (la firma se calcula sobre los bytes exactos) ──
  app.post('/webhooks/pey', express.raw({ type: '*/*', limit: '256kb' }), async (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    const result = await deps.handleNotification.execute(raw, headersOf(req));
    deps.logger.info({ outcome: result.outcome, quoteId: result.quoteId }, 'webhook de Pey procesado');
    if (result.outcome === 'unconfirmed') {
      // Pey aún no da el cargo como pagado: pedimos reintento en lugar de cumplir.
      res.status(503).set('Retry-After', '30').json({ outcome: result.outcome });
      return;
    }
    res.status(200).json({ outcome: result.outcome });
  });

  app.use(express.json({ limit: '64kb' }));

  // ── Negocio ──
  app.post('/api/quotes', admin, (req, res) => {
    const body = createQuoteBody.parse(req.body);
    const quote = deps.createQuote.execute(body);
    res.status(201).json({
      quote: deps.getQuoteView.execute(quote.id),
      customerUrl: `${deps.publicBaseUrl}/c/${quote.id}`,
    });
  });

  // Cotizar hablando: devuelve un borrador para revisar; no crea nada.
  app.post('/api/quotes/draft', admin, async (req, res) => {
    const { text } = draftQuoteBody.parse(req.body);
    res.json(await deps.draftQuote.execute(text));
  });

  app.get('/api/loyalty', admin, (req, res) => {
    const { phone } = loyaltyQuery.parse(req.query);
    res.json(deps.loyaltySummary.execute(phone));
  });

  app.get('/api/jobs', admin, (_req, res) => {
    res.json({ jobs: deps.listJobs.execute() });
  });

  // ── Pedidos por QR o WhatsApp (ADR 0015): público, con tope por IP y campo trampa ──
  app.post('/api/orders', rateLimit({ max: deps.ordersPerIp, windowMs: 10 * 60_000 }), (req, res) => {
    const body = orderBody.parse(req.body);
    res.status(201).json(
      deps.orders.place({
        customerName: body.customerName,
        customerPhone: body.customerPhone,
        description: body.description,
      }),
    );
  });

  app.get('/api/orders', admin, (_req, res) => {
    res.json({ orders: deps.orders.open() });
  });

  // ── Cuadrillas: avisos push y confirmación (ADR 0013) ──
  app.get('/api/crews', admin, (_req, res) => {
    res.json({ crews: deps.crewDispatch.crews, pushPublicKey: deps.crewDispatch.pushPublicKey });
  });

  app.post('/api/crews/subscriptions', admin, (req, res) => {
    const { crew, subscription } = crewSubscriptionBody.parse(req.body);
    deps.crewDispatch.subscribe(crew, subscription);
    res.status(201).json({ crew });
  });

  app.delete('/api/crews/subscriptions', admin, (req, res) => {
    deps.crewDispatch.unsubscribe(unsubscribeBody.parse(req.body).endpoint);
    res.status(204).end();
  });

  app.post('/api/jobs/:id/ack', admin, (req, res) => {
    res.json(deps.crewDispatch.acknowledge(String(req.params['id'])));
  });

  // Cobro al entregar: la cuadrilla termina y se manda la solicitud del saldo al cliente.
  app.post('/api/jobs/:id/complete', admin, async (req, res) => {
    res.json(await deps.completeJob.execute(String(req.params['id'])));
  });

  // ── Cuenta CLABE del negocio en Pey (ADR 0012) ──
  app.get('/api/settings/bank-account', admin, (_req, res) => {
    res.json({ account: deps.businessAccount.current() });
  });

  app.post('/api/settings/bank-account', admin, async (req, res) => {
    const body = bankAccountBody.parse(req.body);
    const account = await deps.businessAccount.register({
      alias: body.alias,
      holderName: body.holderName,
      clabe: body.clabe,
      entity: body.entity,
      ...(body.taxId ? { taxId: body.taxId } : {}),
    });
    res.status(201).json({ account });
  });

  app.post('/api/settings/bank-account/refresh', admin, async (_req, res) => {
    res.json({ account: await deps.businessAccount.refresh() });
  });

  // Modo presentador: métricas del recorrido (pago → arranque, cobrado, duplicados bloqueados).
  app.get('/api/metrics', admin, (_req, res) => {
    res.json(deps.metrics.execute());
  });

  // ── Diagnóstico: ¿están llegando las notificaciones del banco? ──
  app.get('/api/ops/payments', admin, (_req, res) => {
    res.json({ mode: deps.simulate ? 'simulator' : 'live', ...deps.diagnostics.execute() });
  });

  app.post('/api/ops/reconcile', admin, async (_req, res) => {
    res.json(await deps.reconcile());
  });

  // Abre la sesión del SSE del tablero: cookie HttpOnly limitada a /api/board, nunca el token en la URL.
  app.post('/api/board/session', admin, (req, res) => {
    res.cookie(BOARD_COOKIE, boardCookieValue(deps.adminToken), {
      httpOnly: true,
      sameSite: 'strict',
      // Detrás de Cloudflare req.secure es true (trust proxy + X-Forwarded-Proto); en localhost, no.
      secure: req.secure,
      path: '/api/board',
      maxAge: BOARD_COOKIE_MAX_AGE_S * 1000,
    });
    res.status(204).end();
  });

  app.get('/api/board/stream', adminStream, (req, res) => {
    let unsubscribe = () => undefined as unknown;
    const send = openSse(req, res, () => unsubscribe());
    send('jobs', deps.listJobs.execute());
    unsubscribe = deps.events.subscribe((event) => {
      send('domain', event);
      if (
        event.type === 'JobDispatched' ||
        event.type === 'CrewAcknowledged' ||
        event.type === 'JobCompleted'
      ) {
        send('jobs', deps.listJobs.execute());
      }
    });
  });

  // ── Cliente (el id de la cotización es un UUID inadivinable: funciona como enlace privado) ──
  app.get('/api/quotes/:id', (req, res) => {
    res.json(deps.getQuoteView.execute(req.params.id));
  });

  app.post('/api/quotes/:id/payment-requests', async (req, res) => {
    const body = paymentRequestBody.parse(req.body);
    const request = await deps.requestPayment.execute({
      quoteId: req.params.id,
      channel: body.channel === 'qr' ? 'CODI_QR' : body.channel === 'link' ? 'PAYMENT_LINK' : 'CODI_PUSH',
      ...(body.phone ? { phone: body.phone } : {}),
    });
    res.status(201).json(toPaymentRequestView(request));
  });

  app.get('/api/quotes/:id/stream', (req, res) => {
    const quoteId = req.params.id;
    const initial = deps.getQuoteView.execute(quoteId); // 404 antes de abrir el stream
    let unsubscribe = () => undefined as unknown;
    const send = openSse(req, res, () => unsubscribe());
    send('quote', initial);
    unsubscribe = deps.events.subscribe((event) => {
      if (event.quoteId !== quoteId) return;
      send('domain', event);
      send('quote', deps.getQuoteView.execute(quoteId));
    });
  });

  // ── Simulador (sin dinero real) ──
  const simulate = deps.simulate;
  if (simulate) {
    app.post('/dev/pey/simulate', async (req, res) => {
      const body = simulateBody.parse(req.body);
      res.json(await simulate(body));
    });
  }
  const pages = deps.simulatorPages;
  if (simulate && pages) {
    app.post('/dev/pey/bank-account/:id/activate', async (req, res) => {
      res.json(await pages.activateBankAccount(req.params.id));
    });
    // Página de pago simulada del enlace: lo que en producción sería app.pey.mx/payment-link/…
    app.get('/dev/pey/enlace/:id', (req, res) => {
      const link = pages.link(req.params.id);
      if (!link) {
        res.status(404).type('text/plain').send('Enlace desconocido');
        return;
      }
      res.type('html').send(simulatedLinkPage(req.params.id, link.amount, link.backUrl));
    });
    app.post('/dev/pey/enlace/:id/pagar', async (req, res) => {
      const link = pages.link(req.params.id);
      const paymentRequestId = pages.paymentRequestIdForLink(req.params.id);
      if (!link || !paymentRequestId) {
        res.status(404).type('text/plain').send('Enlace desconocido');
        return;
      }
      await simulate({ paymentRequestId });
      res.redirect(303, link.successUrl);
    });
  }

  if (deps.staticDir) {
    const dir = deps.staticDir;
    // Los assets llevan hash en el nombre (inmutables); index.html siempre se revalida tras un deploy.
    app.use(
      express.static(dir, {
        index: false,
        setHeaders: (res, path) => {
          res.setHeader(
            'Cache-Control',
            path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
          );
        },
      }),
    );
    app.get(/^\/(?!api\/|webhooks\/|dev\/).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile('index.html', { root: dir });
    });
  }

  app.use(errorHandler(deps.logger));
  return app;
}

const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

/** HTML mínimo (sin scripts: la CSP los bloquearía) de la página de pago simulada. */
function simulatedLinkPage(id: string, amount: number, backUrl: string): string {
  const safeId = encodeURIComponent(id);
  const back = backUrl.replace(/[&<>"']/g, (c) => `&#${String(c.charCodeAt(0))};`);
  return `<!doctype html>
<html lang="es-MX">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Enlace de pago (simulado) · Pey</title>
<style>
body{font:1.0625rem/1.5 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100dvh;padding:1rem}
main{max-inline-size:26rem;border:2px dashed currentColor;border-radius:1rem;padding:1.5rem}
button,a{font:inherit;font-weight:700;display:block;text-align:center;padding:.8rem 1rem;border-radius:.75rem;min-block-size:48px;box-sizing:border-box}
button{inline-size:100%;background:#0b5d3b;color:#fff;border:0;cursor:pointer}
button:focus-visible,a:focus-visible{outline:3px solid #0b5d3b;outline-offset:3px}
a{color:inherit;margin-top:.75rem}
</style>
</head>
<body>
<main>
<h1>Enlace de pago simulado</h1>
<p>En producción aquí estaría la página de Pey para pagar con tarjeta o CoDi. No se mueve dinero.</p>
<p><strong>Total: ${money.format(amount)}</strong></p>
<form method="post" action="/dev/pey/enlace/${safeId}/pagar">
<button type="submit">Pagar ${money.format(amount)} (simulado)</button>
</form>
<a href="${back}">Volver sin pagar</a>
</main>
</body>
</html>`;
}
