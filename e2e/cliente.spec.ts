import { expect, test } from '@playwright/test';
import { createQuoteViaApi, unique } from './helpers';

test('valida el celular solo después de interactuar y lo anuncia', async ({ page, request }) => {
  const id = await createQuoteViaApi(request, unique('Fuga en baño'));
  await page.goto(`/c/${id}`);
  await page.getByRole('button', { name: 'Cóbrame en mi celular' }).click();

  const phone = page.getByLabel('Tu celular');
  await expect(phone).toHaveAttribute('aria-invalid', 'false');
  await phone.fill('123');
  await phone.blur();
  await expect(phone).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('El celular debe tener 10 dígitos.')).toBeVisible();
  await expect(phone).toHaveAccessibleDescription(/El celular debe tener 10 dígitos/);

  await phone.fill('+52 55 8765 4321');
  await expect(phone).toHaveAttribute('aria-invalid', 'false');
  await page.getByRole('button', { name: /Enviar solicitud/ }).click();
  await expect(page.getByText(/a ••• ••• 4321/)).toBeVisible();
});

test('un enlace inexistente muestra un mensaje claro', async ({ page }) => {
  await page.goto('/c/00000000-0000-4000-8000-000000000000');
  await expect(page.getByRole('heading', { name: 'No encontramos esta cotización' })).toBeVisible();
});

test('el mismo pago entregado 3 veces arranca UN solo trabajo', async ({ page, request }) => {
  const title = unique('Impermeabilizar');
  const id = await createQuoteViaApi(request, title);
  const charge = await request.post(`/api/quotes/${id}/payment-requests`, { data: { channel: 'qr' } });
  const { id: paymentRequestId } = (await charge.json()) as { id: string };
  const sim = await request.post('/dev/pey/simulate', { data: { paymentRequestId, deliveries: 3 } });
  expect(((await sim.json()) as { statuses: number[] }).statuses).toEqual([200, 200, 200]);

  await page.goto(`/c/${id}`);
  await expect(page.getByRole('heading', { name: '¡Tu trabajo arrancó!' })).toBeVisible();
  await expect(page.getByRole('table')).toContainText('$1,600.00');
});
