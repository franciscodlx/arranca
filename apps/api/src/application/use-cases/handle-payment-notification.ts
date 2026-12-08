import type { DomainEvent } from '../../domain/events.js';
import type { Money } from '../../domain/money.js';
import type { PaymentChannel, PaymentRequest } from '../../domain/payment-request.js';
import type {
  EventPublisher,
  NotificationReader,
  PaymentGateway,
  PaymentRequestRepository,
  UnitOfWork,
  VerifiedNotification,
  WebhookInbox,
} from '../ports.js';
import type { ManageBusinessAccount } from './business-account.js';
import type { PaymentApplier } from './payment-applier.js';

/**
 * Resultado de procesar una entrega:
 * - applied: el pago se aplicó (y quizá arrancó el trabajo).
 * - duplicate: entrega o cargo ya procesado; no se vuelve a cumplir.
 * - ignored: evento que no nos interesa (o una cuenta bancaria que no es la nuestra).
 * - unmatched: pago válido que no corresponde a ningún cobro nuestro.
 * - unconfirmed: el servidor de Pey aún no da la transacción como PAID; se pide reintento.
 */
export type NotificationOutcome = 'applied' | 'duplicate' | 'ignored' | 'unmatched' | 'unconfirmed';

export interface NotificationResult {
  outcome: NotificationOutcome;
  quoteId?: string;
  events: DomainEvent[];
}

export interface HandlePaymentNotificationDeps {
  reader: NotificationReader;
  gateway: PaymentGateway;
  requests: PaymentRequestRepository;
  inbox: WebhookInbox;
  uow: UnitOfWork;
  publisher: EventPublisher;
  applier: PaymentApplier;
  /** Re-consultar la transacción en Pey antes de cumplir (ADR 0002). */
  confirmWithProvider: boolean;
  /** Cuenta CLABE del negocio: atiende `bank.account.updated` (ADR 0012). */
  accounts?: ManageBusinessAccount;
}

type PaymentNotification = Extract<VerifiedNotification, { kind: 'payment_received' }>;
type LinkNotification = Extract<VerifiedNotification, { kind: 'payment_link_paid' }>;

/**
 * El corazón del reto: «confirma el pago en el servidor y evita cumplir dos veces el mismo cargo».
 *
 * 1. Autentica la firma (Standard Webhooks) sobre el cuerpo crudo.
 * 2. Deduplica por webhook-id (bandeja de entrada).
 * 3. Confirma la transacción contra la API de Pey (activado por defecto).
 * 4. En UNA transacción aplica el pago con PaymentApplier (libro por transactionId, trabajo único).
 * 5. Publica los hechos solo después del commit.
 */
export class HandlePaymentNotification {
  constructor(private readonly deps: HandlePaymentNotificationDeps) {}

  async execute(rawBody: string, headers: Record<string, string | undefined>): Promise<NotificationResult> {
    const { reader, inbox, uow } = this.deps;
    const notification = reader.read(rawBody, headers);

    if (inbox.has(notification.deliveryId)) {
      inbox.recordRedelivery(notification.deliveryId);
      return { outcome: 'duplicate', events: [] };
    }

    switch (notification.kind) {
      case 'other':
        uow.run(() => {
          inbox.record(notification.deliveryId, notification.eventType, 'ignored');
        });
        return { outcome: 'ignored', events: [] };
      case 'bank_account_active':
        return this.accountActivated(notification);
      case 'payment_link_paid':
        return this.linkPaid(notification);
      case 'payment_received':
        return this.codiPaid(notification);
    }
  }

  private async codiPaid(notification: PaymentNotification): Promise<NotificationResult> {
    let amount = notification.amount;
    if (this.deps.confirmWithProvider) {
      const tx = await this.deps.gateway.getTransaction(notification.transactionId);
      // Sin registrar en la bandeja: si Pey reintenta, se vuelve a confirmar.
      if (tx?.status !== 'PAID') return { outcome: 'unconfirmed', events: [] };
      amount = tx.amount;
    }
    return this.applyOnce(notification, (apply) => {
      const request = this.match(notification);
      if (!request) return { outcome: 'unmatched', events: [] };
      return apply(request, {
        transactionId: notification.transactionId,
        amount,
        channel: notification.channel,
        paidAt: notification.paidAt,
      });
    });
  }

  /** Un enlace puede traer varias transacciones: cada una pasa por el libro (una sola vez). */
  private async linkPaid(notification: LinkNotification): Promise<NotificationResult> {
    const confirmed: { transactionId: string; amount: Money; paidAt: Date }[] = [];
    for (const t of notification.transactions) {
      let amount = t.amount;
      if (this.deps.confirmWithProvider) {
        const tx = await this.deps.gateway.getTransaction(t.transactionId);
        if (tx?.status !== 'PAID') return { outcome: 'unconfirmed', events: [] };
        amount = tx.amount;
      }
      confirmed.push({ transactionId: t.transactionId, amount, paidAt: t.paidAt });
    }
    return this.applyOnce(notification, (apply) => {
      const { requests } = this.deps;
      const request =
        requests.findByPaymentLinkId(notification.paymentLinkId) ??
        (notification.clientReferenceId ? requests.findById(notification.clientReferenceId) : null);
      if (!request) return { outcome: 'unmatched', events: [] };
      const results = confirmed.map((t) => apply(request, { ...t, channel: 'PAYMENT_LINK' }));
      const events = results.flatMap((r) => r.events);
      const applied = results.some((r) => r.outcome === 'applied');
      return { outcome: applied ? 'applied' : 'duplicate', quoteId: request.quoteId, events };
    });
  }

  private async accountActivated(
    notification: Extract<VerifiedNotification, { kind: 'bank_account_active' }>,
  ): Promise<NotificationResult> {
    const outcome = this.deps.accounts
      ? await this.deps.accounts.activate(notification.bankAccountId, this.deps.confirmWithProvider)
      : 'unknown';
    if (outcome === 'unconfirmed') return { outcome: 'unconfirmed', events: [] };
    const recorded = outcome === 'activated' ? 'applied' : 'ignored';
    this.deps.uow.run(() => {
      this.deps.inbox.record(notification.deliveryId, notification.eventType, recorded);
    });
    // El evento CodiAccountActivated lo publica ManageBusinessAccount.
    return { outcome: recorded, events: [] };
  }

  /**
   * Aplica dentro de UNA transacción, con la bandeja de entrada re-chequeada (dos entregas
   * simultáneas no pasan ambas), y publica los hechos después del commit.
   */
  private applyOnce(
    notification: { deliveryId: string; eventType: string },
    work: (
      apply: (
        request: PaymentRequest,
        payment: { transactionId: string; amount: Money; channel: PaymentChannel; paidAt: Date },
      ) => NotificationResult,
    ) => NotificationResult,
  ): NotificationResult {
    const { inbox, uow, applier } = this.deps;
    const result = uow.run((): NotificationResult => {
      if (inbox.has(notification.deliveryId)) {
        inbox.recordRedelivery(notification.deliveryId);
        return { outcome: 'duplicate', events: [] };
      }
      const r = work((request, payment) => applier.apply(request, { ...payment, via: 'webhook' }));
      inbox.record(notification.deliveryId, notification.eventType, r.outcome);
      return r;
    });
    this.deps.publisher.publish(result.events);
    return result;
  }

  /** Casa el pago con nuestro cobro: primero por metadata propia, luego por las referencias de Pey. */
  private match(n: PaymentNotification): PaymentRequest | null {
    const { requests } = this.deps;
    const byMetadata = n.externalMetadata['paymentRequestId'];
    const candidate =
      (byMetadata ? requests.findById(byMetadata) : null) ??
      (n.codiQrId ? requests.findByCodiQrId(n.codiQrId) : null) ??
      requests.findByProviderTransactionId(n.transactionId);
    if (!candidate) return null;
    const quoteFromMetadata = n.externalMetadata['quoteId'];
    if (quoteFromMetadata && quoteFromMetadata !== candidate.quoteId) return null;
    return candidate;
  }
}
