import { z } from 'zod';
import { PaymentProviderError } from '../../application/errors.js';
import type {
  BankAccountRegistration,
  BankAccountStatus,
  CodiCharge,
  ConfirmedTransaction,
  PaymentGateway,
  PaymentLinkRequest,
} from '../../application/ports.js';
import { Money } from '../../domain/money.js';

const qrResponse = z.object({ id: z.string(), qrString: z.string() });
const pnResponse = z.object({ transactionId: z.string(), codiId: z.string() });
const transactionResponse = z.object({
  id: z.string(),
  status: z.enum(['PENDING', 'PAID']),
  amount: z.number(),
  datePaid: z.number().int().optional(),
  amountBreakdown: z.object({ base: z.number() }).loose().optional(),
  metadata: z
    .object({ externalMetadata: z.record(z.string(), z.unknown()).optional() })
    .loose()
    .optional(),
});
const qrTransactionsResponse = z.object({ items: z.array(transactionResponse) });
const linkResponse = z.object({ id: z.string(), url: z.url() });
/** GET /payment-link/{id}: las transacciones traen la misma forma que el webhook del enlace. */
const linkDetailResponse = z.object({
  id: z.string(),
  status: z.string(),
  transactions: z
    .array(
      z
        .object({
          transactionId: z.string(),
          datePaid: z.number().int().optional(),
          amount: z.number(),
          amountBreakdown: z.object({ base: z.number() }).loose().optional(),
          metadata: z
            .object({ externalMetadata: z.record(z.string(), z.unknown()).optional() })
            .loose()
            .optional(),
        })
        .loose(),
    )
    .default([]),
});
const codiStatus = z.enum(['PENDING', 'PROCESSING', 'ACTIVE', 'ERROR']);
const bankAccountResponse = z.object({
  id: z.string(),
  codiStatus,
  errorMessage: z.string().optional(),
});
const errorResponse = z.object({ error: z.object({ message: z.string(), type: z.string() }).loose() });

function toConfirmed(tx: z.infer<typeof transactionResponse>): ConfirmedTransaction {
  const external: Record<string, string> = {};
  for (const [k, v] of Object.entries(tx.metadata?.externalMetadata ?? {})) {
    external[k] = typeof v === 'string' ? v : JSON.stringify(v);
  }
  return {
    id: tx.id,
    status: tx.status,
    // base = lo que recibe el negocio; amount puede incluir la comisión que pagó el cliente.
    amount: Money.fromPesos(tx.amountBreakdown?.base ?? tx.amount),
    ...(tx.datePaid ? { paidAt: new Date(tx.datePaid * 1000) } : {}),
    externalMetadata: external,
  };
}

function toAccountStatus(a: z.infer<typeof bankAccountResponse>): BankAccountStatus {
  return { id: a.id, codiStatus: a.codiStatus, ...(a.errorMessage ? { errorMessage: a.errorMessage } : {}) };
}

export interface PeyHttpGatewayOptions {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/** Adaptador de la API real (https://api.pey.mx). Autenticación Bearer; montos en pesos. */
export class PeyHttpGateway implements PaymentGateway {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: PeyHttpGatewayOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async createQr(charge: CodiCharge): Promise<{ codiQrId: string; qrString: string }> {
    const body = await this.call('POST', '/codi/qr', {
      amount: charge.amount.toPesos(),
      concept: charge.concept,
      numRef: charge.numRef,
      expiration: charge.expiresInSeconds,
      metadata: charge.metadata,
      ...(charge.bankAccountId ? { bankAccountId: charge.bankAccountId } : {}),
    });
    const qr = qrResponse.parse(body);
    return { codiQrId: qr.id, qrString: qr.qrString };
  }

  async sendPushNotification(
    charge: CodiCharge & { phone: string },
  ): Promise<{ transactionId: string; codiId: string }> {
    const body = await this.call('POST', '/codi/pn', {
      amount: charge.amount.toPesos(),
      phoneNumber: charge.phone,
      concept: charge.concept,
      numRef: charge.numRef,
      expiration: charge.expiresInSeconds,
      metadata: charge.metadata,
      ...(charge.bankAccountId ? { bankAccountId: charge.bankAccountId } : {}),
    });
    return pnResponse.parse(body);
  }

  async getTransaction(transactionId: string): Promise<ConfirmedTransaction | null> {
    const body = await this.call('GET', `/transaction/${encodeURIComponent(transactionId)}`, undefined, true);
    if (body === null) return null;
    return toConfirmed(transactionResponse.parse(body));
  }

  async listQrTransactions(codiQrId: string): Promise<ConfirmedTransaction[]> {
    const body = await this.call(
      'GET',
      `/transaction/codi/qr/${encodeURIComponent(codiQrId)}`,
      undefined,
      true,
    );
    if (body === null) return [];
    return qrTransactionsResponse.parse(body).items.map(toConfirmed);
  }

  async createPaymentLink(link: PaymentLinkRequest): Promise<{ paymentLinkId: string; url: string }> {
    const body = await this.call('POST', '/payment-link/create', {
      amount: link.amount.toPesos(),
      successUrl: link.successUrl,
      backUrl: link.backUrl,
      clientReferenceId: link.clientReferenceId,
      metadata: link.metadata,
      // Un enlace por cobro (anticipo o saldo): sin propina ni pagos parciales.
      hasTip: false,
      isMultiplePayments: false,
    });
    const created = linkResponse.parse(body);
    return { paymentLinkId: created.id, url: created.url };
  }

  async listPaymentLinkTransactions(paymentLinkId: string): Promise<ConfirmedTransaction[]> {
    const body = await this.call(
      'GET',
      `/payment-link/${encodeURIComponent(paymentLinkId)}`,
      undefined,
      true,
    );
    if (body === null) return [];
    const link = linkDetailResponse.parse(body);
    return link.transactions.map((t) =>
      toConfirmed({
        id: t.transactionId,
        status: t.datePaid ? 'PAID' : 'PENDING',
        amount: t.amount,
        ...(t.datePaid ? { datePaid: t.datePaid } : {}),
        ...(t.amountBreakdown ? { amountBreakdown: t.amountBreakdown } : {}),
        ...(t.metadata ? { metadata: t.metadata } : {}),
      }),
    );
  }

  async registerBankAccount(account: BankAccountRegistration): Promise<BankAccountStatus> {
    const body = await this.call('POST', '/bank-account', {
      alias: account.alias,
      name: account.holderName,
      clabe: account.clabe,
      entity: account.entity,
      ...(account.taxId ? { taxId: account.taxId } : {}),
    });
    return toAccountStatus(bankAccountResponse.parse(body));
  }

  async getBankAccount(id: string): Promise<BankAccountStatus | null> {
    const body = await this.call('GET', `/bank-account/${encodeURIComponent(id)}`, undefined, true);
    return body === null ? null : toAccountStatus(bankAccountResponse.parse(body));
  }

  private async call(
    method: 'GET' | 'POST',
    path: string,
    payload?: unknown,
    nullOn404 = false,
  ): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.options.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.options.apiKey}`,
          Accept: 'application/json',
          ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 10_000),
      });
    } catch (error) {
      throw new PaymentProviderError(
        `Pey no respondió: ${error instanceof Error ? error.message : 'error de red'}`,
      );
    }
    if (nullOn404 && response.status === 404) return null;
    const json: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const parsed = errorResponse.safeParse(json);
      throw new PaymentProviderError(
        parsed.success ? parsed.data.error.message : `Pey respondió ${response.status}`,
        response.status,
        parsed.success ? parsed.data.error.type : undefined,
      );
    }
    return json;
  }
}
