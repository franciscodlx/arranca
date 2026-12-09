import { newOrder, type Order } from '../../domain/order.js';
import type { Clock, EventPublisher, IdGenerator, OrderRepository } from '../ports.js';

export interface OrderView {
  id: string;
  customerName: string;
  customerPhone: string;
  description: string;
  createdAt: string;
}

const toView = (o: Order): OrderView => ({
  id: o.id,
  customerName: o.customerName,
  customerPhone: o.customerPhone,
  description: o.description,
  createdAt: o.createdAt.toISOString(),
});

export interface OrdersDeps {
  orders: OrderRepository;
  ids: IdGenerator;
  clock: Clock;
  publisher: EventPublisher;
}

/**
 * Del QR o el mensaje al pedido (casos 01 y 02, ADR 0015). El cliente deja su pedido sin cuenta;
 * el negocio lo ve en vivo y arma la cotización con el mismo borrador de IA del dictado.
 */
export class Orders {
  constructor(private readonly deps: OrdersDeps) {}

  place(input: { customerName: string; customerPhone: string; description: string }): {
    id: string;
    phoneMasked: string;
  } {
    const order = newOrder({ ...input, id: this.deps.ids.newId(), createdAt: this.deps.clock.now() });
    this.deps.orders.save(order);
    this.deps.publisher.publish([
      {
        type: 'OrderPlaced',
        quoteId: null,
        orderId: order.id,
        customerName: order.customerName,
        occurredAt: order.createdAt,
      },
    ]);
    return { id: order.id, phoneMasked: `••• ••• ${order.customerPhone.slice(-4)}` };
  }

  open(): OrderView[] {
    return this.deps.orders.listOpen(50).map(toView);
  }
}
