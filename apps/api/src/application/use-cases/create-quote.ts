import { LoyaltyCard, type LoyaltyPolicy } from '../../domain/loyalty.js';
import { DomainError } from '../../domain/errors.js';
import { Money } from '../../domain/money.js';
import { MxPhone } from '../../domain/phone.js';
import { Quote } from '../../domain/quote.js';
import type {
  EventPublisher,
  OrderRepository,
  Clock,
  IdGenerator,
  LoyaltyRepository,
  QuoteRepository,
  UnitOfWork,
} from '../ports.js';

export interface CreateQuoteInput {
  title: string;
  customerName: string;
  customerPhone?: string;
  items: { description: string; quantity: number; unitPrice: number }[];
  /** Porcentaje del total que arranca el trabajo (100 = pago completo por adelantado). */
  depositPercent: number;
  /** Canjear una recompensa de lealtad del cliente (descuento en esta cotización). */
  redeemReward?: boolean;
  /** Pedido que llegó por el QR o WhatsApp y del que sale esta cotización. */
  orderId?: string;
}

export interface CreateQuoteDeps {
  quotes: QuoteRepository;
  loyalty: LoyaltyRepository;
  loyaltyPolicy: LoyaltyPolicy;
  uow: UnitOfWork;
  ids: IdGenerator;
  clock: Clock;
  /** Opcional: el modo presentador sigue el recorrido con este evento. */
  publisher?: EventPublisher;
  /** Opcional: para ligar el pedido de origen en la misma transacción. */
  orders?: OrderRepository;
}

export class CreateQuote {
  constructor(private readonly deps: CreateQuoteDeps) {}

  execute(input: CreateQuoteInput): Quote {
    const { quotes, loyalty, loyaltyPolicy, uow, ids, clock } = this.deps;
    const phone = input.customerPhone ? MxPhone.parse(input.customerPhone) : undefined;
    const id = ids.newId();

    const created = uow.run(() => {
      let discountPercent = 0;
      if (input.redeemReward) {
        if (!phone) {
          throw new DomainError(
            'NO_REWARD_AVAILABLE',
            'Para canjear la recompensa captura el celular del cliente',
          );
        }
        const card = loyalty.find(phone.digits) ?? LoyaltyCard.empty(phone.digits, loyaltyPolicy);
        discountPercent = card.redeem(id);
        loyalty.save(card);
      }
      const quote = Quote.create({
        id,
        numRef: ids.numericRef(),
        title: input.title,
        customerName: input.customerName,
        ...(phone ? { customerPhone: phone } : {}),
        items: input.items.map((i) => ({
          description: i.description,
          quantity: i.quantity,
          unitPrice: Money.fromPesos(i.unitPrice),
        })),
        depositPercent: input.depositPercent,
        discountPercent,
        createdAt: clock.now(),
      });
      quotes.save(quote);
      if (input.orderId) this.deps.orders?.markQuoted(input.orderId, quote.id);
      return quote;
    });
    this.deps.publisher?.publish([
      { type: 'QuoteCreated', quoteId: created.id, title: created.title, occurredAt: created.createdAt },
    ]);
    return created;
  }
}
