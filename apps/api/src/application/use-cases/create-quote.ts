import { Money } from '../../domain/money.js';
import { MxPhone } from '../../domain/phone.js';
import { Quote } from '../../domain/quote.js';
import type { Clock, IdGenerator, QuoteRepository } from '../ports.js';

export interface CreateQuoteInput {
  title: string;
  customerName: string;
  customerPhone?: string;
  items: { description: string; quantity: number; unitPrice: number }[];
  /** Porcentaje del total que arranca el trabajo (100 = pago completo por adelantado). */
  depositPercent: number;
}

export class CreateQuote {
  constructor(
    private readonly quotes: QuoteRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  execute(input: CreateQuoteInput): Quote {
    const quote = Quote.create({
      id: this.ids.newId(),
      numRef: this.ids.numericRef(),
      title: input.title,
      customerName: input.customerName,
      ...(input.customerPhone ? { customerPhone: MxPhone.parse(input.customerPhone) } : {}),
      items: input.items.map((i) => ({
        description: i.description,
        quantity: i.quantity,
        unitPrice: Money.fromPesos(i.unitPrice),
      })),
      depositPercent: input.depositPercent,
      createdAt: this.clock.now(),
    });
    this.quotes.save(quote);
    return quote;
  }
}
