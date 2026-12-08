import { type APIRequestContext, expect, type Page } from '@playwright/test';
import { ADMIN_TOKEN } from '../playwright.config';

/** Crea una cotización por la API (atajo para pruebas que empiezan del lado del cliente). */
export async function createQuoteViaApi(request: APIRequestContext, title: string, phone?: string) {
  const res = await request.post('/api/quotes', {
    headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    data: {
      title,
      customerName: 'Lupita Hernández',
      ...(phone ? { customerPhone: phone } : {}),
      items: [
        { description: 'Calentador de paso 6 L', quantity: 1, unitPrice: 3200 },
        { description: 'Instalación', quantity: 1, unitPrice: 800 },
      ],
      depositPercent: 40,
    },
  });
  expect(res.status()).toBe(201);
  const body = (await res.json()) as { quote: { id: string } };
  return body.quote.id;
}

export async function enterAsBusiness(page: Page) {
  await page.getByLabel('Token del negocio').fill(ADMIN_TOKEN);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

export const unique = (prefix: string) => `${prefix} ${Math.random().toString(36).slice(2, 7)}`;
