import type { WebhookDelivery, WebhookInbox } from '../ports.js';

export interface PaymentDiagnostics {
  deliveries: WebhookDelivery[];
  lastReconcile: { at: string; checked: number; applied: number; failed: number } | null;
}

/** Lo que el negocio necesita ver para confiar en las notificaciones del banco antes de la demo. */
export class GetPaymentDiagnostics {
  private last: PaymentDiagnostics['lastReconcile'] = null;

  constructor(private readonly inbox: WebhookInbox) {}

  recordReconcile(at: Date, r: { checked: number; applied: number; failed: number }): void {
    this.last = { at: at.toISOString(), ...r };
  }

  execute(limit = 15): PaymentDiagnostics {
    return { deliveries: this.inbox.recent(limit), lastReconcile: this.last };
  }
}
