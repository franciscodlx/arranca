import { describe, expect, it } from 'vitest';
import { InvalidSignatureError, MalformedNotificationError } from '../../../src/application/errors.js';
import { PeyNotificationReader } from '../../../src/infrastructure/pey/pey-notification-reader.js';
import { StandardWebhooks } from '../../../src/infrastructure/pey/standard-webhooks.js';

const signer = new StandardWebhooks('whsec_' + Buffer.from('secreto-de-prueba-arranca').toString('base64'));
const now = new Date('2026-12-07T18:00:00Z');
const ts = Math.floor(now.getTime() / 1000);
const reader = new PeyNotificationReader(signer, () => now);

function signed(payload: unknown, id = 'msg_1') {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return {
    body,
    headers: {
      'webhook-id': id,
      'webhook-timestamp': String(ts),
      'webhook-signature': signer.sign(id, ts, body),
    },
  };
}

const qrPaid = {
  type: 'codi.qr.payment_received',
  amount: 150.5,
  apiKeyId: 'key',
  codiQrId: '35a13c183a',
  concept: 'Anticipo',
  datePaid: ts,
  numRef: '1234567',
  transactionId: '01M3QR8H0RH0XBCKYYD242YXNV',
  metadata: { trackingKey: 'X', externalMetadata: { quoteId: 'q1', paymentRequestId: 'r1', n: 3 } },
};

describe('PeyNotificationReader', () => {
  it('traduce un pago por QR', () => {
    const { body, headers } = signed(qrPaid);
    expect(reader.read(body, headers)).toEqual({
      kind: 'payment_received',
      deliveryId: 'msg_1',
      eventType: 'codi.qr.payment_received',
      channel: 'CODI_QR',
      transactionId: qrPaid.transactionId,
      codiQrId: '35a13c183a',
      amount: expect.objectContaining({ cents: 15050 }),
      paidAt: new Date(ts * 1000),
      externalMetadata: { quoteId: 'q1', paymentRequestId: 'r1', n: '3' },
    });
  });

  it('traduce un pago por notificación al celular', () => {
    const { codiQrId: _omit, ...pn } = qrPaid;
    const { body, headers } = signed({ ...pn, type: 'codi.pn.payment_received', metadata: undefined });
    const n = reader.read(body, headers);
    expect(n).toMatchObject({ kind: 'payment_received', channel: 'CODI_PUSH', externalMetadata: {} });
  });

  it('deja pasar otros eventos como «other»', () => {
    const { body, headers } = signed({ type: 'customer.updated', id: 'c1' }, 'msg_2');
    expect(reader.read(body, headers)).toEqual({
      kind: 'other',
      deliveryId: 'msg_2',
      eventType: 'customer.updated',
    });
  });

  it('lee la cuenta bancaria activada (bank.account.updated)', () => {
    const event = { type: 'bank.account.updated', bankAccountId: 'BA1', codiStatus: 'ACTIVE', clabe: '0' };
    const { body, headers } = signed(event, 'msg_ba');
    expect(reader.read(body, headers)).toEqual({
      kind: 'bank_account_active',
      deliveryId: 'msg_ba',
      eventType: 'bank.account.updated',
      bankAccountId: 'BA1',
    });
  });

  it('lee las transacciones del enlace de pago con el monto base (sin propina ni comisión)', () => {
    const event = {
      apiKeyId: 'k',
      type: 'payment_link.status_updated',
      paymentLinkId: 'PL1',
      status: 'PAID',
      clientReferenceId: 'pr-1',
      remainingAmount: 0,
      transactions: [
        {
          transactionId: 'TX1',
          paymentMethod: 'CARD',
          datePaid: 1715000000,
          amount: 153.5,
          amountBreakdown: { base: 100, tip: 50, fee: 3.5 },
          metadata: { externalMetadata: { quoteId: 'q1' } },
        },
      ],
    };
    const { body, headers } = signed(event, 'msg_pl');
    const read = reader.read(body, headers);
    expect(read).toMatchObject({
      kind: 'payment_link_paid',
      paymentLinkId: 'PL1',
      clientReferenceId: 'pr-1',
    });
    if (read.kind !== 'payment_link_paid') throw new Error('tipo');
    expect(read.transactions[0]?.amount.cents).toBe(10_000);
    expect(read.transactions[0]?.externalMetadata).toEqual({ quoteId: 'q1' });

    const processing = signed({ ...event, status: 'PROCESSING', transactions: [] }, 'msg_pl2');
    expect(reader.read(processing.body, processing.headers).kind).toBe('other');
  });

  it('verifica la firma antes de mirar el contenido', () => {
    const { body, headers } = signed(qrPaid);
    expect(() => reader.read(body.replace('150.5', '1500'), headers)).toThrow(InvalidSignatureError);
  });

  it('rechaza cuerpos firmados pero malformados', () => {
    const notJson = signed('no-json');
    expect(() => reader.read(notJson.body, notJson.headers)).toThrow(MalformedNotificationError);
    const noType = signed({ amount: 1 });
    expect(() => reader.read(noType.body, noType.headers)).toThrow(/type/);
    const badAmount = signed({ ...qrPaid, amount: -1 });
    expect(() => reader.read(badAmount.body, badAmount.headers)).toThrow(MalformedNotificationError);
  });
});
