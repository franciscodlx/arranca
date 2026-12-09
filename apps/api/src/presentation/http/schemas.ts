import { z } from 'zod';

export const createQuoteBody = z.object({
  title: z.string().min(1).max(120),
  customerName: z.string().min(1).max(120),
  customerPhone: z.string().max(20).optional(),
  items: z
    .array(
      z.object({
        description: z.string().min(1).max(200),
        quantity: z.number().int().min(1).max(10_000),
        unitPrice: z.number().positive().max(1_000_000),
      }),
    )
    .min(1)
    .max(50),
  depositPercent: z.number().int().min(1).max(100).default(50),
  redeemReward: z.boolean().optional(),
  orderId: z.string().min(8).max(64).optional(),
});

export const draftQuoteBody = z.object({
  text: z.string().trim().min(3, 'Dicta o escribe el trabajo').max(2000, 'Máximo 2000 caracteres'),
});

export const loyaltyQuery = z.object({ phone: z.string().min(10).max(20) });

export const paymentRequestBody = z.object({
  channel: z.enum(['qr', 'push', 'link']),
  phone: z.string().max(20).optional(),
});

export const crewSubscriptionBody = z.object({
  crew: z.string().min(1).max(60),
  subscription: z.object({
    endpoint: z.url().max(1000),
    keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(10).max(100) }),
  }),
});

export const unsubscribeBody = z.object({ endpoint: z.url().max(1000) });

export const orderBody = z.object({
  customerName: z.string().trim().min(2, 'Escribe tu nombre').max(80),
  customerPhone: z.string().trim().min(10, 'El celular debe tener 10 dígitos').max(20),
  description: z.string().trim().min(5, 'Cuéntanos qué necesitas').max(1000),
  // Campo trampa: invisible para personas; si un bot lo llena, el pedido se descarta.
  website: z.string().max(0).optional(),
});

export const bankAccountBody = z.object({
  alias: z.string().trim().min(1, 'Ponle un alias a la cuenta').max(60),
  holderName: z.string().trim().min(3, 'Escribe el nombre del titular').max(255),
  clabe: z.string().trim().min(18).max(24),
  entity: z.enum(['BUSINESS', 'PERSON']),
  taxId: z.string().trim().max(13).optional(),
});

export const simulateBody = z.object({
  paymentRequestId: z.string().min(1),
  amount: z.number().positive().optional(),
  deliveries: z.number().int().min(0).max(5).optional(),
});
