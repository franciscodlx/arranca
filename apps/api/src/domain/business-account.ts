import type { AccountEntity } from './clabe.js';

/** Estado del alta CoDi de la cuenta en Banxico, tal como lo reporta Pey. */
export type CodiStatus = 'PENDING' | 'PROCESSING' | 'ACTIVE' | 'ERROR';

/**
 * La cuenta CLABE del negocio registrada en Pey. Cuando está ACTIVE, los cobros CoDi se emiten con
 * su `bankAccountId`; mientras tanto se usa la cuenta ligada a la API key (si la hay).
 * Solo guardamos la CLABE enmascarada: la completa vive en Pey.
 */
export interface BusinessAccount {
  readonly bankAccountId: string;
  readonly alias: string;
  readonly clabeMasked: string;
  readonly bankName: string | null;
  readonly entity: AccountEntity;
  readonly codiStatus: CodiStatus;
  readonly errorMessage: string | null;
  readonly updatedAt: Date;
}

export const canReceiveCodi = (account: BusinessAccount | null): account is BusinessAccount =>
  account?.codiStatus === 'ACTIVE';
