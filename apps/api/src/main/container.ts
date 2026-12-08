import type { Clock, IdGenerator, PaymentGateway } from '../application/ports.js';
import { CreateQuote } from '../application/use-cases/create-quote.js';
import { HandlePaymentNotification } from '../application/use-cases/handle-payment-notification.js';
import { ListJobs } from '../application/use-cases/list-jobs.js';
import { GetQuoteView } from '../application/use-cases/quote-view.js';
import { RequestPayment } from '../application/use-cases/request-payment.js';
import { InMemoryEventBus } from '../infrastructure/events/in-memory-event-bus.js';
import {
  openDatabase,
  SqliteJobRepository,
  SqlitePaymentLedger,
  SqlitePaymentRequestRepository,
  SqliteQuoteRepository,
  SqliteUnitOfWork,
  SqliteWebhookInbox,
} from '../infrastructure/persistence/sqlite.js';
import { PeyHttpGateway } from '../infrastructure/pey/pey-http-gateway.js';
import { PeyNotificationReader } from '../infrastructure/pey/pey-notification-reader.js';
import { PeySimulator, type WebhookDelivery } from '../infrastructure/pey/pey-simulator.js';
import { StandardWebhooks } from '../infrastructure/pey/standard-webhooks.js';
import { cryptoIds, RoundRobinRoster, systemClock } from '../infrastructure/system/system.js';
import { createHttpApp, type SimulatePayment } from '../presentation/http/app.js';
import type { Logger } from '../presentation/http/logger.js';
import type { AppConfig } from './config.js';

export interface ContainerOverrides {
  /** Cómo entrega el simulador sus webhooks (por defecto, HTTP a este mismo servidor). */
  deliver?: WebhookDelivery;
  /** Pasarela alternativa (pruebas del modo live con un doble). */
  gateway?: PaymentGateway;
  clock?: Clock;
  ids?: IdGenerator;
}

/** Raíz de composición: el único lugar que conoce todas las piezas concretas. */
export function buildContainer(config: AppConfig, logger: Logger, overrides: ContainerOverrides = {}) {
  const db = openDatabase(config.databasePath);
  const clock = overrides.clock ?? systemClock;
  const ids = overrides.ids ?? cryptoIds;
  const signer = new StandardWebhooks(config.peyWebhookSecret);
  const bus = new InMemoryEventBus((err) => {
    logger.error({ err }, 'oyente de eventos falló');
  });

  const quotes = new SqliteQuoteRepository(db);
  const requests = new SqlitePaymentRequestRepository(db);
  const jobs = new SqliteJobRepository(db);

  const deliver: WebhookDelivery =
    overrides.deliver ??
    (async (body, headers) => {
      const res = await fetch(`http://127.0.0.1:${config.port}/webhooks/pey`, {
        method: 'POST',
        body,
        headers,
      });
      return { status: res.status };
    });

  const simulator =
    config.peyMode === 'simulator' && !overrides.gateway
      ? new PeySimulator(signer, deliver, () => clock.now())
      : undefined;
  const gateway: PaymentGateway =
    overrides.gateway ??
    simulator ??
    new PeyHttpGateway({ baseUrl: config.peyBaseUrl, apiKey: config.peyApiKey });

  const handleNotification = new HandlePaymentNotification({
    reader: new PeyNotificationReader(signer, () => clock.now()),
    gateway,
    quotes,
    requests,
    jobs,
    ledger: new SqlitePaymentLedger(db),
    inbox: new SqliteWebhookInbox(db),
    uow: new SqliteUnitOfWork(db),
    publisher: bus,
    roster: new RoundRobinRoster(config.crews),
    ids,
    clock,
    confirmWithProvider: config.confirmTransactions,
  });

  const simulate: SimulatePayment | undefined = simulator
    ? async ({ paymentRequestId, amount, deliveries }) => {
        const request = requests.findById(paymentRequestId);
        const ref = request?.providerRef.codiQrId ?? request?.providerRef.transactionId;
        if (!ref) throw new Error('Solicitud de pago desconocida');
        return simulator.pay({
          ref,
          ...(amount === undefined ? {} : { amount }),
          ...(deliveries === undefined ? {} : { deliveries }),
        });
      }
    : undefined;

  const app = createHttpApp({
    createQuote: new CreateQuote(quotes, ids, clock),
    requestPayment: new RequestPayment(quotes, requests, gateway, ids, clock, {
      businessName: config.businessName,
      expiresInSeconds: config.paymentExpirationSeconds,
      maxRequestsPerQuote: config.maxRequestsPerQuote,
    }),
    handleNotification,
    getQuoteView: new GetQuoteView(quotes, requests, jobs, clock),
    listJobs: new ListJobs(jobs),
    events: bus,
    adminToken: config.adminToken,
    publicBaseUrl: config.publicBaseUrl,
    businessName: config.businessName,
    logger,
    ...(simulate ? { simulate } : {}),
    ...(config.webDist ? { staticDir: config.webDist } : {}),
  });

  return { app, db, bus, signer, simulator };
}
