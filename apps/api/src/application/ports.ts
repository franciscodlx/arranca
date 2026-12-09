import type { BusinessAccount, CodiStatus } from '../domain/business-account.js';
import type { AccountEntity } from '../domain/clabe.js';
import type { DomainEvent } from '../domain/events.js';
import type { Job } from '../domain/job.js';
import type { Order } from '../domain/order.js';
import type { Money } from '../domain/money.js';
import type { PaymentChannel, PaymentRequest } from '../domain/payment-request.js';
import type { LoyaltyCard } from '../domain/loyalty.js';
import type { Quote } from '../domain/quote.js';

// ── Persistencia ─────────────────────────────────────────────────────────────
// Síncrona a propósito: SQLite embebido (ADR 0003) permite transacciones reales y simples.

export interface QuoteRepository {
  save(quote: Quote): void;
  findById(id: string): Quote | null;
}

export interface PaymentRequestRepository {
  save(request: PaymentRequest): void;
  findById(id: string): PaymentRequest | null;
  findByCodiQrId(codiQrId: string): PaymentRequest | null;
  findByProviderTransactionId(transactionId: string): PaymentRequest | null;
  findByPaymentLinkId(paymentLinkId: string): PaymentRequest | null;
  listByQuote(quoteId: string): PaymentRequest[];
  /** Cobros sin pagar cuya vigencia (más un margen) aún no vence: candidatos a conciliar. */
  listPendingSince(cutoff: Date): PaymentRequest[];
}

export interface JobRepository {
  /** Falla si la cotización ya tiene trabajo: segunda barrera contra cumplir dos veces. */
  insert(job: Job): void;
  findByQuoteId(quoteId: string): Job | null;
  findById(id: string): Job | null;
  list(): Job[];
  /** Marca la confirmación de la cuadrilla. false si ya estaba confirmado (idempotente). */
  acknowledge(jobId: string, at: Date): boolean;
  /** Marca el trabajo como terminado. false si ya lo estaba (idempotente). */
  complete(jobId: string, at: Date): boolean;
}

/** Libro de cargos aplicados. La clave primaria es el transactionId de Pey. */
export interface PaymentLedger {
  /** true si se registró; false si ese cargo ya estaba aplicado. */
  recordOnce(entry: {
    transactionId: string;
    quoteId: string;
    amount: Money;
    channel: PaymentChannel;
  }): boolean;
  /** Cargos aplicados y su suma (lo que el negocio cobró por CoDi). */
  totals(): { count: number; amount: Money };
}

/** Bandeja de entrada de webhooks: deduplica entregas por su webhook-id. */
export interface WebhookInbox {
  has(deliveryId: string): boolean;
  record(deliveryId: string, eventType: string, outcome: string): void;
  recent(limit: number): WebhookDelivery[];
  /** Pey reenvió una entrega ya procesada (mismo webhook-id): se cuenta y no se vuelve a aplicar. */
  recordRedelivery(deliveryId: string): void;
  /** Entregas por resultado (`applied`, `duplicate`, `unmatched`…) y reenvíos bloqueados. */
  counts(): { byOutcome: Record<string, number>; redeliveries: number };
}

export interface WebhookDelivery {
  deliveryId: string;
  eventType: string;
  outcome: string;
  receivedAt: string;
}

/** Tarjetas de sellos por cliente (clave: los 10 dígitos de su celular). */
export interface LoyaltyRepository {
  find(customerKey: string): LoyaltyCard | null;
  save(card: LoyaltyCard): void;
}

/** Pedidos que llegan por el QR o el enlace de WhatsApp. */
export interface OrderRepository {
  save(order: Order): void;
  findById(id: string): Order | null;
  /** Pedidos sin cotización, más recientes primero. */
  listOpen(limit: number): Order[];
  /** Liga el pedido a su cotización. false si no existe o ya estaba cotizado. */
  markQuoted(orderId: string, quoteId: string): boolean;
}

/** La cuenta CLABE del negocio (una sola por instalación). */
export interface BusinessAccountRepository {
  current(): BusinessAccount | null;
  save(account: BusinessAccount): void;
}

/** Suscripción Web Push de un celular de cuadrilla (lo que entrega PushManager.subscribe). */
export interface PushSubscriptionData {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface PushSubscriptionRepository {
  /** Alta o reasignación (el mismo celular puede cambiar de cuadrilla). */
  save(crew: string, subscription: PushSubscriptionData, at: Date): void;
  listByCrew(crew: string): PushSubscriptionData[];
  remove(endpoint: string): void;
}

export interface PushMessage {
  title: string;
  body: string;
  /** A dónde lleva el aviso al tocarlo. */
  url: string;
  /** Un aviso por trabajo: si llega dos veces, el sistema reemplaza el anterior. */
  tag: string;
}

/** 'gone': el servicio push dice que la suscripción ya no existe (404/410) y hay que borrarla. */
export interface PushSender {
  readonly publicKey: string;
  send(subscription: PushSubscriptionData, message: PushMessage): Promise<'sent' | 'gone'>;
}

export interface UnitOfWork {
  run<T>(work: () => T): T;
}

// ── Proveedor de pagos ───────────────────────────────────────────────────────

export interface CodiCharge {
  amount: Money;
  concept: string;
  numRef: string;
  expiresInSeconds: number;
  /** Se devuelve en el webhook como metadata.externalMetadata. */
  metadata: Record<string, string>;
  /** Cuenta del negocio que recibe el cobro (solo CoDi, solo si está ACTIVE). */
  bankAccountId?: string;
}

export interface PaymentLinkRequest {
  amount: Money;
  /** HTTPS: a dónde vuelve el cliente al pagar o al cancelar. */
  successUrl: string;
  backUrl: string;
  clientReferenceId: string;
  metadata: Record<string, string>;
}

export interface BankAccountRegistration {
  alias: string;
  holderName: string;
  clabe: string;
  entity: AccountEntity;
  taxId?: string;
}

export interface BankAccountStatus {
  id: string;
  codiStatus: CodiStatus;
  errorMessage?: string;
}

export interface ConfirmedTransaction {
  id: string;
  status: 'PENDING' | 'PAID';
  /** Monto base que recibe el negocio (sin la comisión que pagó el cliente). */
  amount: Money;
  /** Solo presente si ya se pagó. */
  paidAt?: Date;
  externalMetadata: Record<string, string>;
}

export interface PaymentGateway {
  createQr(charge: CodiCharge): Promise<{ codiQrId: string; qrString: string }>;
  sendPushNotification(
    charge: CodiCharge & { phone: string },
  ): Promise<{ transactionId: string; codiId: string }>;
  getTransaction(transactionId: string): Promise<ConfirmedTransaction | null>;
  /** Pagos más recientes de un QR (primera página de GET /transaction/codi/qr/{IDC}). */
  listQrTransactions(codiQrId: string): Promise<ConfirmedTransaction[]>;
  /** Enlace de pago de Pey (tarjeta o CoDi, según lo que tenga habilitado la cuenta). */
  createPaymentLink(link: PaymentLinkRequest): Promise<{ paymentLinkId: string; url: string }>;
  /** Transacciones pagadas de un enlace (GET /payment-link/{id}). */
  listPaymentLinkTransactions(paymentLinkId: string): Promise<ConfirmedTransaction[]>;
  registerBankAccount(account: BankAccountRegistration): Promise<BankAccountStatus>;
  /** null si Pey no la conoce (404). */
  getBankAccount(id: string): Promise<BankAccountStatus | null>;
}

/** Notificación del proveedor ya autenticada (firma válida) y traducida al lenguaje de la app. */
export type VerifiedNotification =
  | {
      kind: 'payment_received';
      deliveryId: string;
      eventType: string;
      channel: PaymentChannel;
      transactionId: string;
      codiQrId?: string;
      amount: Money;
      paidAt: Date;
      externalMetadata: Record<string, string>;
    }
  | {
      /** payment_link.status_updated: un enlace puede traer varias transacciones liquidadas. */
      kind: 'payment_link_paid';
      deliveryId: string;
      eventType: string;
      paymentLinkId: string;
      clientReferenceId?: string;
      transactions: {
        transactionId: string;
        amount: Money;
        paidAt: Date;
        externalMetadata: Record<string, string>;
      }[];
    }
  | {
      /** bank.account.updated: Pey solo lo manda cuando la cuenta pasa a ACTIVE. */
      kind: 'bank_account_active';
      deliveryId: string;
      eventType: string;
      bankAccountId: string;
    }
  | { kind: 'other'; deliveryId: string; eventType: string };

export interface NotificationReader {
  /** Lanza InvalidSignatureError si la firma no es válida o es demasiado vieja. */
  read(rawBody: string, headers: Record<string, string | undefined>): VerifiedNotification;
}

// ── Efectos ──────────────────────────────────────────────────────────────────

export interface EventPublisher {
  publish(events: readonly DomainEvent[]): void;
}

export interface EventStream {
  subscribe(listener: (event: DomainEvent) => void): () => void;
}

/** Elige qué cuadrilla se activa para un trabajo. */
export interface CrewRoster {
  next(): string;
}

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  newId(): string;
  /** Referencia numérica de 7 dígitos (numRef de CoDi). */
  numericRef(): string;
}

// ── IA: cotizar hablando ─────────────────────────────────────────────────────

/** Borrador que propone la IA. El negocio lo revisa y lo corrige antes de crear la cotización. */
export interface QuoteDraft {
  title: string;
  customerName: string | null;
  customerPhone: string | null;
  items: { description: string; quantity: number; unitPrice: number }[];
  depositPercent: number | null;
  /** Dudas o supuestos que el negocio debe revisar (p. ej. «no dijiste el precio de la mano de obra»). */
  notes: string[];
}

export interface QuoteDrafter {
  readonly name: 'muse' | 'reglas';
  draft(text: string): Promise<QuoteDraft>;
}
