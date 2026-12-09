import { DomainError } from './errors.js';
import { MxPhone } from './phone.js';

export type OrderStatus = 'NEW' | 'QUOTED';

/**
 * Un pedido que el cliente deja por el QR o el enlace que el negocio comparte por WhatsApp
 * (casos 01 y 02, ADR 0015). Todavía no es una cotización: el negocio la arma a partir de él.
 */
export interface Order {
  readonly id: string;
  readonly customerName: string;
  /** 10 dígitos: a donde el negocio manda la cotización por WhatsApp. */
  readonly customerPhone: string;
  readonly description: string;
  readonly createdAt: Date;
  readonly status: OrderStatus;
  readonly quoteId: string | null;
}

export function newOrder(input: {
  id: string;
  customerName: string;
  customerPhone: string;
  description: string;
  createdAt: Date;
}): Order {
  const customerName = input.customerName.trim().replace(/\s+/g, ' ');
  const description = input.description.trim();
  if (customerName.length < 2 || customerName.length > 80) {
    throw new DomainError('INVALID_ORDER', 'Escribe tu nombre');
  }
  if (description.length < 5 || description.length > 1000) {
    throw new DomainError('INVALID_ORDER', 'Cuéntanos qué necesitas (de 5 a 1000 caracteres)');
  }
  return {
    id: input.id,
    customerName,
    customerPhone: MxPhone.parse(input.customerPhone).digits,
    description,
    createdAt: input.createdAt,
    status: 'NEW',
    quoteId: null,
  };
}
