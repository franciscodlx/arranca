import AxeBuilder from '@axe-core/playwright';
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

/** Auditoría axe con WCAG 2.2 AA y buenas prácticas. */
export async function audit(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
}

/** Celular único por prueba: la base es compartida y la tarjeta de sellos es por celular. */
export const uniquePhone = () => `55${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

/** Trabajo pagado completo por la API (anticipo del 100 % + pago simulado): suma un sello. */
export async function paidJobViaApi(request: APIRequestContext, phone: string) {
  const created = await request.post('/api/quotes', {
    headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    data: {
      title: 'Destapar coladera',
      customerName: 'Don Beto',
      customerPhone: phone,
      items: [{ description: 'Servicio', quantity: 1, unitPrice: 500 }],
      depositPercent: 100,
    },
  });
  const { quote } = (await created.json()) as { quote: { id: string } };
  const charge = await request.post(`/api/quotes/${quote.id}/payment-requests`, { data: { channel: 'qr' } });
  const { id } = (await charge.json()) as { id: string };
  const paid = await request.post('/dev/pey/simulate', { data: { paymentRequestId: id } });
  expect(paid.status()).toBe(200);
}
