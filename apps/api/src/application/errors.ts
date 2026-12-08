/** Errores de aplicación con código estable; la capa HTTP los traduce a estados. */
export class NotFoundError extends Error {
  constructor(readonly resource: string) {
    super(`${resource} no encontrado`);
    this.name = 'NotFoundError';
  }
}

export class TooManyRequestsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TooManyRequestsError';
  }
}

/** Firma ausente, inválida o fuera de la ventana de tolerancia. */
export class InvalidSignatureError extends Error {
  constructor(reason: string) {
    super(`Firma de webhook inválida: ${reason}`);
    this.name = 'InvalidSignatureError';
  }
}

/** Cuerpo con firma válida pero que no cumple el contrato esperado. */
export class MalformedNotificationError extends Error {
  constructor(reason: string) {
    super(`Notificación malformada: ${reason}`);
    this.name = 'MalformedNotificationError';
  }
}

/** El proveedor de pagos rechazó o no respondió la operación. */
export class PaymentProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly providerType?: string,
  ) {
    super(message);
    this.name = 'PaymentProviderError';
  }
}

/** La IA no pudo armar el borrador (sin red, rechazo, respuesta inválida). Se llena a mano. */
export class DraftUnavailableError extends Error {
  constructor(reason: string) {
    super(`No se pudo armar el borrador: ${reason}`);
    this.name = 'DraftUnavailableError';
  }
}
