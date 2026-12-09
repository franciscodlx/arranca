/** Regla de negocio violada. El código es estable: la presentación lo traduce a HTTP. */
export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}

export type DomainErrorCode =
  | 'INVALID_AMOUNT'
  | 'INVALID_PHONE'
  | 'INVALID_QUOTE'
  | 'NOTHING_TO_CHARGE'
  | 'QUOTE_NOT_PAYABLE'
  | 'NO_REWARD_AVAILABLE'
  | 'INVALID_CLABE'
  | 'INVALID_TAX_ID'
  | 'INVALID_PUSH_SUBSCRIPTION'
  | 'UNKNOWN_CREW'
  | 'INVALID_ORDER';
