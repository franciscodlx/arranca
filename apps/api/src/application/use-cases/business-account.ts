import type { BusinessAccount } from '../../domain/business-account.js';
import { Clabe, parseTaxId, type AccountEntity } from '../../domain/clabe.js';
import type { DomainEvent } from '../../domain/events.js';
import { NotFoundError } from '../errors.js';
import type { BusinessAccountRepository, Clock, EventPublisher, PaymentGateway } from '../ports.js';

export interface RegisterAccountInput {
  alias: string;
  holderName: string;
  clabe: string;
  entity: AccountEntity;
  taxId?: string;
}

export interface BusinessAccountView {
  bankAccountId: string;
  alias: string;
  clabeMasked: string;
  bankName: string | null;
  entity: AccountEntity;
  codiStatus: BusinessAccount['codiStatus'];
  errorMessage: string | null;
  updatedAt: string;
}

export const toAccountView = (a: BusinessAccount): BusinessAccountView => ({
  ...a,
  updatedAt: a.updatedAt.toISOString(),
});

export interface BusinessAccountDeps {
  accounts: BusinessAccountRepository;
  gateway: PaymentGateway;
  publisher: EventPublisher;
  clock: Clock;
}

/**
 * La cuenta CLABE del negocio en Pey (ADR 0012). Registrarla es lo que habilita CoDi cuando la
 * API key no trae una cuenta ligada: Pey la da de alta en Banxico (hasta 5 días hábiles) y avisa
 * con `bank.account.updated` cuando queda ACTIVE.
 */
export class ManageBusinessAccount {
  constructor(private readonly deps: BusinessAccountDeps) {}

  current(): BusinessAccountView | null {
    const account = this.deps.accounts.current();
    return account ? toAccountView(account) : null;
  }

  async register(input: RegisterAccountInput): Promise<BusinessAccountView> {
    const clabe = Clabe.parse(input.clabe);
    const taxId = parseTaxId(input.taxId, input.entity);
    const status = await this.deps.gateway.registerBankAccount({
      alias: input.alias.trim(),
      holderName: input.holderName.trim(),
      clabe: clabe.digits,
      entity: input.entity,
      ...(taxId ? { taxId } : {}),
    });
    const account: BusinessAccount = {
      bankAccountId: status.id,
      alias: input.alias.trim(),
      clabeMasked: clabe.masked(),
      bankName: clabe.bankName,
      entity: input.entity,
      codiStatus: status.codiStatus,
      errorMessage: status.errorMessage ?? null,
      updatedAt: this.deps.clock.now(),
    };
    this.deps.accounts.save(account);
    this.publishIfActivated(null, account);
    return toAccountView(account);
  }

  /** Pregunta a Pey por el estado del alta (el webhook solo llega al pasar a ACTIVE). */
  async refresh(): Promise<BusinessAccountView> {
    const account = this.deps.accounts.current();
    if (!account) throw new NotFoundError('Cuenta del negocio');
    const status = await this.deps.gateway.getBankAccount(account.bankAccountId);
    if (!status) throw new NotFoundError('Cuenta en Pey');
    return toAccountView(this.update(account, status.codiStatus, status.errorMessage ?? null));
  }

  /**
   * Webhook `bank.account.updated` ya verificado. Si se pide, se confirma con Pey antes de
   * creerle; si Pey aún no la da por activa, se pide reintento.
   */
  async activate(
    bankAccountId: string,
    confirmWithProvider: boolean,
  ): Promise<'activated' | 'unknown' | 'unconfirmed'> {
    const account = this.deps.accounts.current();
    if (account?.bankAccountId !== bankAccountId) return 'unknown';
    if (confirmWithProvider) {
      const status = await this.deps.gateway.getBankAccount(bankAccountId);
      if (status?.codiStatus !== 'ACTIVE') return 'unconfirmed';
    }
    this.update(account, 'ACTIVE', null);
    return 'activated';
  }

  private update(
    account: BusinessAccount,
    codiStatus: BusinessAccount['codiStatus'],
    errorMessage: string | null,
  ): BusinessAccount {
    const next: BusinessAccount = { ...account, codiStatus, errorMessage, updatedAt: this.deps.clock.now() };
    this.deps.accounts.save(next);
    this.publishIfActivated(account, next);
    return next;
  }

  private publishIfActivated(before: BusinessAccount | null, after: BusinessAccount): void {
    if (after.codiStatus !== 'ACTIVE' || before?.codiStatus === 'ACTIVE') return;
    const event: DomainEvent = {
      type: 'CodiAccountActivated',
      quoteId: null,
      bankAccountId: after.bankAccountId,
      occurredAt: after.updatedAt,
    };
    this.deps.publisher.publish([event]);
  }
}
