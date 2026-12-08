import { canReceiveCodi } from '../../domain/business-account.js';
import { DomainError } from '../../domain/errors.js';
import type { PaymentChannel, PaymentRequest } from '../../domain/payment-request.js';
import { MxPhone } from '../../domain/phone.js';
import { NotFoundError, TooManyRequestsError } from '../errors.js';
import type {
  BusinessAccountRepository,
  Clock,
  CodiCharge,
  EventPublisher,
  IdGenerator,
  PaymentGateway,
  PaymentRequestRepository,
  QuoteRepository,
} from '../ports.js';

export interface RequestPaymentInput {
  quoteId: string;
  channel: PaymentChannel;
  /** Solo push; si falta se usa el celular de la cotización. */
  phone?: string;
}

export interface RequestPaymentConfig {
  businessName: string;
  expiresInSeconds: number;
  /** Tope de cobros emitidos por cotización: evita usar el endpoint público para spamear celulares. */
  maxRequestsPerQuote: number;
  /** Para las URLs de regreso del enlace de pago (Pey exige HTTPS en producción). */
  publicBaseUrl: string;
}

/** CoDi limita el concepto a 40 caracteres. */
export const CONCEPT_MAX = 40;

export function buildConcept(businessName: string, purpose: 'DEPOSIT' | 'BALANCE', numRef: string): string {
  const label = purpose === 'DEPOSIT' ? 'Anticipo' : 'Saldo';
  const suffix = ` ${label} #${numRef}`;
  const room = CONCEPT_MAX - suffix.length;
  const name =
    businessName.length > room ? businessName.slice(0, Math.max(0, room - 1)).trimEnd() + '…' : businessName;
  return `${name}${suffix}`.slice(0, CONCEPT_MAX);
}

/**
 * Emite el cobro de lo que toca ahora (anticipo o saldo) por el canal que elige el cliente:
 * QR en pantalla, notificación CoDi directa a su app bancaria o enlace de pago de Pey.
 * Si la cuenta CLABE del negocio ya está ACTIVE (ADR 0012), el cobro CoDi va a esa cuenta.
 */
export class RequestPayment {
  constructor(
    private readonly quotes: QuoteRepository,
    private readonly requests: PaymentRequestRepository,
    private readonly gateway: PaymentGateway,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly config: RequestPaymentConfig,
    /** Opcional: el modo presentador sigue el recorrido con PaymentRequested. */
    private readonly publisher?: EventPublisher,
    private readonly accounts?: BusinessAccountRepository,
  ) {}

  async execute(input: RequestPaymentInput): Promise<PaymentRequest> {
    const quote = this.quotes.findById(input.quoteId);
    if (!quote) throw new NotFoundError('Cotización');

    const { amount, purpose } = quote.amountDueNow();
    if (amount.isZero()) throw new DomainError('NOTHING_TO_CHARGE', 'La cotización ya está pagada');

    if (this.requests.listByQuote(quote.id).length >= this.config.maxRequestsPerQuote) {
      throw new TooManyRequestsError('Se alcanzó el máximo de cobros para esta cotización');
    }

    const id = this.ids.newId();
    const now = this.clock.now();
    const charge: CodiCharge = {
      amount,
      concept: buildConcept(this.config.businessName, purpose, quote.numRef),
      numRef: quote.numRef,
      expiresInSeconds: this.config.expiresInSeconds,
      metadata: { quoteId: quote.id, paymentRequestId: id, purpose },
    };
    const account = this.accounts?.current() ?? null;
    if (canReceiveCodi(account)) charge.bankAccountId = account.bankAccountId;
    const base = {
      id,
      quoteId: quote.id,
      channel: input.channel,
      purpose,
      amount,
      numRef: quote.numRef,
      createdAt: now,
      expiresAt: new Date(now.getTime() + this.config.expiresInSeconds * 1000),
      status: 'PENDING' as const,
    };

    let request: PaymentRequest;
    if (input.channel === 'CODI_QR') {
      const qr = await this.gateway.createQr(charge);
      request = { ...base, providerRef: { codiQrId: qr.codiQrId }, qrString: qr.qrString };
    } else if (input.channel === 'PAYMENT_LINK') {
      const back = `${this.config.publicBaseUrl}/c/${quote.id}`;
      const link = await this.gateway.createPaymentLink({
        amount,
        successUrl: `${back}?pago=enviado`,
        backUrl: back,
        clientReferenceId: id,
        metadata: charge.metadata,
      });
      request = { ...base, providerRef: { paymentLinkId: link.paymentLinkId }, linkUrl: link.url };
    } else {
      const raw = input.phone ?? quote.customerPhone;
      if (!raw) throw new DomainError('INVALID_PHONE', 'Falta el celular para enviar la notificación CoDi');
      const phone = MxPhone.parse(raw);
      const pn = await this.gateway.sendPushNotification({ ...charge, phone: phone.digits });
      request = {
        ...base,
        providerRef: { transactionId: pn.transactionId, codiId: pn.codiId },
        phoneMasked: phone.masked(),
      };
    }
    this.requests.save(request);
    this.publisher?.publish([
      {
        type: 'PaymentRequested',
        quoteId: quote.id,
        channel: request.channel,
        purpose: request.purpose,
        amountCents: request.amount.cents,
        occurredAt: request.createdAt,
      },
    ]);
    return request;
  }
}
