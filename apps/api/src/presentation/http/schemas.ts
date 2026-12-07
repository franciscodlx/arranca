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
});

export const paymentRequestBody = z.object({
  channel: z.enum(['qr', 'push']),
  phone: z.string().max(20).optional(),
});

export const simulateBody = z.object({
  paymentRequestId: z.string().min(1),
  amount: z.number().positive().optional(),
  deliveries: z.number().int().min(1).max(5).optional(),
});
