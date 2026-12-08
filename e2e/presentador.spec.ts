import { expect, test } from '@playwright/test';
import { audit, createQuoteViaApi, enterAsBusiness, unique } from './helpers';

test('modo presentador: el recorrido avanza solo y mide del pago al arranque', async ({ page, request }) => {
  const title = unique('Proyección');
  const id = await createQuoteViaApi(request, title);

  await page.goto(`/presentador?cotizacion=${id}`);
  await enterAsBusiness(page);
  await expect(page.getByRole('heading', { name: 'Del pago al trabajo, en vivo' })).toBeVisible();
  await expect(page.getByRole('heading', { name: `Recorrido: ${title}` })).toBeVisible();

  const journey = page.getByTestId('journey');
  const step = (id: string) => journey.locator(`li[data-step="${id}"]`);
  await expect(step('quote')).toHaveClass(/done/);
  await expect(step('paid')).not.toHaveClass(/done/);
  await expect(page.getByRole('img', { name: 'Código QR con el enlace del cliente' })).toBeVisible();
  await audit(page);

  // El cliente pide el QR y el banco (simulador) cobra: el webhook llega dos veces.
  const charge = await request.post(`/api/quotes/${id}/payment-requests`, { data: { channel: 'qr' } });
  await expect(step('charge')).toHaveClass(/done/);
  await expect(step('charge')).toContainText('QR en pantalla');
  const { id: paymentRequestId } = (await charge.json()) as { id: string };
  await request.post('/dev/pey/simulate', { data: { paymentRequestId, deliveries: 2 } });

  await expect(step('paid')).toHaveClass(/done/);
  await expect(step('started')).toHaveClass(/done/);
  await expect(step('started')).toContainText(/Cuadrilla .* activada/);
  await expect(page.getByTestId('hero-metric')).toContainText(/menos de 1 s|\d+ s/);
  const stats = page.getByTestId('stats');
  await expect(stats.getByText('Cargos repetidos bloqueados')).toBeVisible();
  await expect(page.getByTestId('announcer')).toContainText('Trabajo arrancado');
  await audit(page);

  // Otra cotización no le quita la pantalla a la que se está demostrando.
  await createQuoteViaApi(request, unique('Otra'));
  await expect(page.getByRole('heading', { name: `Recorrido: ${title}` })).toBeVisible();
});

test('el negocio proyecta el recorrido desde la cotización recién creada', async ({ page }) => {
  await page.goto('/');
  await enterAsBusiness(page);
  const title = unique('Proyectar');
  await page.getByLabel('Nombre').fill('Lupita');
  await page.getByLabel('¿Qué se va a hacer?').fill(title);
  const item = page.getByRole('group', { name: 'Concepto 1' });
  await item.getByLabel('Descripción').fill('Servicio');
  await item.getByLabel('Precio ($)').fill('900');
  await page.getByRole('button', { name: 'Crear cotización y enlace' }).click();
  await page.getByRole('link', { name: 'Proyectar recorrido' }).click();
  await expect(page).toHaveURL(/\/presentador\?cotizacion=/);
  await expect(page.getByRole('heading', { name: `Recorrido: ${title}` })).toBeVisible();
});
