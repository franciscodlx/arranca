import { generateVAPIDKeys, sendNotification, WebPushError } from 'web-push';
import type { PushMessage, PushSender, PushSubscriptionData } from '../../application/ports.js';

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  /** `mailto:` o URL https del dueño del servidor (lo exige el protocolo VAPID). */
  subject: string;
}

/** Llaves efímeras para el simulador: las suscripciones mueren al reiniciar, y está bien. */
export function ephemeralVapidKeys(subject: string): VapidKeys {
  const keys = generateVAPIDKeys();
  return { ...keys, subject };
}

/** Web Push con VAPID (RFC 8292). El payload va cifrado de extremo a extremo (RFC 8291). */
export class WebPushSender implements PushSender {
  constructor(
    private readonly vapid: VapidKeys,
    private readonly ttlSeconds = 3600,
  ) {}

  get publicKey(): string {
    return this.vapid.publicKey;
  }

  async send(subscription: PushSubscriptionData, message: PushMessage): Promise<'sent' | 'gone'> {
    try {
      await sendNotification(subscription, JSON.stringify(message), {
        vapidDetails: this.vapid,
        TTL: this.ttlSeconds,
        // Un trabajo recién pagado es urgente: el sistema lo entrega aunque el celular ahorre batería.
        urgency: 'high',
        timeout: 10_000,
      });
      return 'sent';
    } catch (error) {
      if (error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410)) {
        return 'gone';
      }
      throw error;
    }
  }
}
