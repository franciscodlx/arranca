import express, { type Express, type Request } from 'express';
import helmet from 'helmet';
import type { EventStream } from '../../application/ports.js';
import type { CreateQuote } from '../../application/use-cases/create-quote.js';
import type { DemoMetrics } from '../../application/use-cases/demo-metrics.js';
import type { DraftQuote } from '../../application/use-cases/draft-quote.js';
import type { GetLoyaltySummary } from '../../application/use-cases/loyalty-summary.js';
import type { HandlePaymentNotification } from '../../application/use-cases/handle-payment-notification.js';
import type { ListJobs } from '../../application/use-cases/list-jobs.js';
import type { GetPaymentDiagnostics } from '../../application/use-cases/payment-diagnostics.js';
import type { GetQuoteView } from '../../application/use-cases/quote-view.js';
import { toPaymentRequestView } from '../../application/use-cases/quote-view.js';
import type { RequestPayment } from '../../application/use-cases/request-payment.js';
import { requireAdmin } from './auth.js';
import { errorHandler } from './errors.js';
import type { Logger } from './logger.js';
import {
  createQuoteBody,
  draftQuoteBody,
  loyaltyQuery,
  paymentRequestBody,
  simulateBody,
} from './schemas.js';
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
  metrics: { execute(): DemoMetrics };
  events: EventStream;
  adminToken: string;
  publicBaseUrl: string;
  businessName: string;
  logger: Logger;
  /** Solo en PEY_MODE=simulator. */
  simulate?: SimulatePayment;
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
  const admin = requireAdmin(deps.adminToken);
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
    res.json({ ok: true, mode: deps.simulate ? 'simulator' : 'live', businessName: deps.businessName });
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

  app.get('/api/board/stream', admin, (req, res) => {
    let unsubscribe = () => undefined as unknown;
    const send = openSse(req, res, () => unsubscribe());
    send('jobs', deps.listJobs.execute());
    unsubscribe = deps.events.subscribe((event) => {
      send('domain', event);
      if (event.type === 'JobDispatched') send('jobs', deps.listJobs.execute());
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
      channel: body.channel === 'qr' ? 'CODI_QR' : 'CODI_PUSH',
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
