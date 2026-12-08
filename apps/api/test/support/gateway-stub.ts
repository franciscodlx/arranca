import type { PaymentGateway } from '../../src/application/ports.js';

const unsupported = () => Promise.reject(new Error('no aplica en esta prueba'));

/** Métodos de la pasarela que una prueba no usa: fallan si se llaman. */
export const unusedGateway: Omit<
  PaymentGateway,
  'createQr' | 'sendPushNotification' | 'getTransaction' | 'listQrTransactions'
> = {
  createPaymentLink: unsupported,
  listPaymentLinkTransactions: unsupported,
  registerBankAccount: unsupported,
  getBankAccount: unsupported,
};
