import type { Clock, IdGenerator, PaymentGateway, PushSender, QuoteDrafter } from '../application/ports.js';
import { CompleteJob } from '../application/use-cases/complete-job.js';
import { Orders } from '../application/use-cases/orders.js';
import { CrewDispatch } from '../application/use-cases/crew-dispatch.js';
import { ephemeralVapidKeys, WebPushSender } from '../infrastructure/push/web-push-sender.js';
import { DraftQuote } from '../application/use-cases/draft-quote.js';
import { GetLoyaltySummary } from '../application/use-cases/loyalty-summary.js';
import { MuseQuoteDrafter } from '../infrastructure/ai/muse-quote-drafter.js';
import { RuleQuoteDrafter } from '../infrastructure/ai/rule-quote-drafter.js';
import { CreateQuote } from '../application/use-cases/create-quote.js';
import { HandlePaymentNotification } from '../application/use-cases/handle-payment-notification.js';
import { PaymentApplier } from '../application/use-cases/payment-applier.js';
import { GetPaymentDiagnostics } from '../application/use-cases/payment-diagnostics.js';
import { ReconcilePayments } from '../application/use-cases/reconcile-payments.js';
import { ListJobs } from '../application/use-cases/list-jobs.js';
import { GetQuoteView } from '../application/use-cases/quote-view.js';
import { GetDemoMetrics } from '../application/use-cases/demo-metrics.js';
import { ManageBusinessAccount } from '../application/use-cases/business-account.js';
import { RequestPayment } from '../application/use-cases/request-payment.js';
import { InMemoryEventBus } from '../infrastructure/events/in-memory-event-bus.js';
import {
  openDatabase,
  SqliteBusinessAccountRepository,
  SqliteJobRepository,
  SqliteOrderRepository,
  SqlitePushSubscriptionRepository,
  SqliteLoyaltyRepository,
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
  /** Redactor de borradores alternativo (pruebas: un doble de Muse). */
  drafter?: QuoteDrafter;
  /** Emisor de avisos push alternativo (pruebas: un doble que no sale a la red). */
  push?: PushSender | null;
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
  const loyaltyPolicy = { goal: config.loyaltyGoal, rewardPercent: config.loyaltyRewardPercent };
  const loyalty = new SqliteLoyaltyRepository(db, loyaltyPolicy);
  const loyaltySummary = new GetLoyaltySummary(loyalty, loyaltyPolicy);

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

  const uow = new SqliteUnitOfWork(db);
  const orders = new SqliteOrderRepository(db);
  const push: PushSender | null =
    overrides.push !== undefined
      ? overrides.push
      : config.vapid === null
        ? null
        : new WebPushSender(
            config.vapid === 'ephemeral' ? ephemeralVapidKeys('https://arranca.invalid') : config.vapid,
          );
  const crewDispatch = new CrewDispatch({
    jobs,
    subscriptions: new SqlitePushSubscriptionRepository(db),
    push,
    publisher: bus,
    clock,
    crews: config.crews,
    onPushError: (err) => {
      logger.warn({ err }, 'no se pudo avisar a la cuadrilla');
    },
  });
  // El aviso sale después del commit, en segundo plano: no retrasa la respuesta al webhook de Pey.
  bus.subscribe((event) => {
    if (event.type === 'JobDispatched') void crewDispatch.notify(event);
  });
  const accountsRepo = new SqliteBusinessAccountRepository(db);
  const businessAccount = new ManageBusinessAccount({
    accounts: accountsRepo,
    gateway,
    publisher: bus,
    clock,
  });
  const inbox = new SqliteWebhookInbox(db);
  const ledger = new SqlitePaymentLedger(db);
  const applier = new PaymentApplier({
    quotes,
    requests,
    jobs,
    ledger,
    roster: new RoundRobinRoster(config.crews),
    ids,
    clock,
    loyalty,
    loyaltyPolicy,
  });
  const handleNotification = new HandlePaymentNotification({
    reader: new PeyNotificationReader(signer, () => clock.now()),
    gateway,
    requests,
    inbox,
    uow,
    publisher: bus,
    applier,
    confirmWithProvider: config.confirmTransactions,
    accounts: businessAccount,
  });
  const diagnostics = new GetPaymentDiagnostics(inbox);
  const reconcile = new ReconcilePayments({
    gateway,
    requests,
    uow,
    publisher: bus,
    applier,
    clock,
    graceSeconds: config.reconcileGraceSeconds,
    onError: (request, err) => {
      logger.warn({ err, paymentRequestId: request.id }, 'conciliación: no se pudo consultar a Pey');
    },
  });
  const runReconcile = async () => {
    const result = await reconcile.execute();
    diagnostics.recordReconcile(clock.now(), result);
    if (result.applied > 0) logger.info(result, 'conciliación aplicó pagos que no llegaron por webhook');
    return result;
  };

  const rules = new RuleQuoteDrafter();
  const primaryDrafter: QuoteDrafter =
    overrides.drafter ?? (config.quoteAi === 'muse' ? new MuseQuoteDrafter(config.muse) : rules);
  const draftQuote = new DraftQuote(primaryDrafter, primaryDrafter === rules ? undefined : rules, (err) => {
    logger.warn({ err }, 'borrador con IA falló; se usó el lector por reglas');
  });

  const simulate: SimulatePayment | undefined = simulator
    ? async ({ paymentRequestId, amount, deliveries }) => {
        const request = requests.findById(paymentRequestId);
        const ref =
          request?.providerRef.codiQrId ??
          request?.providerRef.transactionId ??
          request?.providerRef.paymentLinkId;
        if (!ref) throw new Error('Solicitud de pago desconocida');
        return simulator.pay({
          ref,
          ...(amount === undefined ? {} : { amount }),
          ...(deliveries === undefined ? {} : { deliveries }),
        });
      }
    : undefined;

  const requestPayment = new RequestPayment(
    quotes,
    requests,
    gateway,
    ids,
    clock,
    {
      businessName: config.businessName,
      expiresInSeconds: config.paymentExpirationSeconds,
      maxRequestsPerQuote: config.maxRequestsPerQuote,
      publicBaseUrl: config.publicBaseUrl,
    },
    bus,
    accountsRepo,
  );
  const completeJob = new CompleteJob({
    jobs,
    quotes,
    requestPayment,
    publisher: bus,
    clock,
    onBalanceError: (err) => {
      logger.warn({ err }, 'no se pudo mandar la solicitud del saldo');
    },
  });

  const app = createHttpApp({
    createQuote: new CreateQuote({ quotes, loyalty, loyaltyPolicy, uow, ids, clock, publisher: bus, orders }),
    orders: new Orders({ orders, ids, clock, publisher: bus }),
    businessWhatsapp: config.businessWhatsapp,
    ordersPerIp: config.ordersPerIp,
    draftQuote,
    loyaltySummary,
    requestPayment,
    completeJob,
    businessAccount,
    crewDispatch,
    handleNotification,
    reconcile: runReconcile,
    diagnostics,
    getQuoteView: new GetQuoteView(quotes, requests, jobs, clock, loyaltySummary),
    listJobs: new ListJobs(jobs),
    metrics: new GetDemoMetrics(jobs, ledger, inbox, () => clock.now()),
    events: bus,
    adminToken: config.adminToken,
    publicBaseUrl: config.publicBaseUrl,
    businessName: config.businessName,
    logger,
    ...(simulate ? { simulate } : {}),
    ...(simulator
      ? {
          simulatorPages: {
            link: (id: string) => {
              const link = simulator.link(id);
              return link
                ? { successUrl: link.successUrl, backUrl: link.backUrl, amount: link.amount.toPesos() }
                : null;
            },
            activateBankAccount: (id: string) => simulator.activateBankAccount(id),
            paymentRequestIdForLink: (id: string) => requests.findByPaymentLinkId(id)?.id ?? null,
          },
        }
      : {}),
    ...(config.webDist ? { staticDir: config.webDist } : {}),
  });

  return { app, db, bus, signer, simulator, reconcile: runReconcile };
}
