import type { Money } from './money.js';

/** QR CoDi, notificación CoDi al celular o enlace de pago de Pey (tarjeta o CoDi). */
export type PaymentChannel = 'CODI_QR' | 'CODI_PUSH' | 'PAYMENT_LINK';
export type PaymentPurpose = 'DEPOSIT' | 'BALANCE';
export type PaymentRequestStatus = 'PENDING' | 'PAID';

/** Referencias que devuelve el proveedor; sirven para casar el webhook con la solicitud. */
export interface ProviderRef {
  /** IDC de Banxico del QR (POST /codi/qr → id). */
  codiQrId?: string;
  /** ULID de la transacción de la notificación (POST /codi/pn → transactionId). */
  transactionId?: string;
  /** Folio CoDi de 20 dígitos (solo notificación). */
  codiId?: string;
  /** ULID del enlace de pago (POST /payment-link/create → id). */
  paymentLinkId?: string;
}

/** Un cobro concreto emitido para una cotización: un QR o una notificación al celular. */
export interface PaymentRequest {
  readonly id: string;
  readonly quoteId: string;
  readonly channel: PaymentChannel;
  readonly purpose: PaymentPurpose;
  readonly amount: Money;
  readonly numRef: string;
  readonly providerRef: ProviderRef;
  /** Contenido a codificar como imagen QR (solo canal QR). */
  readonly qrString?: string;
  /** Celular enmascarado (solo canal push). */
  readonly phoneMasked?: string;
  /** Página de pago de Pey a la que se lleva al cliente (solo enlace de pago). */
  readonly linkUrl?: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  status: PaymentRequestStatus;
}

export function markRequestPaid(request: PaymentRequest): PaymentRequest {
  return { ...request, status: 'PAID' };
}
