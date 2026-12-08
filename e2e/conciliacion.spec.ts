import { expect, test } from '@playwright/test';
import { createQuoteViaApi, enterAsBusiness, unique } from './helpers';

test('si el webhook se pierde, «Conciliar ahora» arranca el trabajo y el cliente lo ve en vivo', async ({
  browser,
  request,
}) => {
  const title = unique('Webhook perdido');
  const id = await createQuoteViaApi(request, title);

  const context = await browser.newContext();
  const customer = await context.newPage();
  await customer.goto(`/c/${id}`);
  await customer.getByRole('button', { name: 'Pagar con QR CoDi' }).click();
  await expect(customer.getByText(/Vigente por \d\d:\d\d/)).toBeVisible();
  const { activeRequest } = (await (await request.get(`/api/quotes/${id}`)).json()) as {
    activeRequest: { id: string };
  };

  // El banco cobra, pero el webhook nunca llega.
  const sim = await request.post('/dev/pey/simulate', {
    data: { paymentRequestId: activeRequest.id, deliveries: 0 },
  });
  expect(((await sim.json()) as { statuses: number[] }).statuses).toEqual([]);
  await expect(customer.getByRole('heading', { level: 1 })).toHaveText(title);

  // El equipo concilia desde el tablero.
  const board = await context.newPage();
  await board.goto('/tablero');
  await enterAsBusiness(board);
  await expect(board.getByRole('heading', { name: 'Notificaciones del banco' })).toBeVisible();
  await board.getByRole('button', { name: 'Conciliar ahora' }).click();
  await expect(board.getByText(/Última conciliación .*: \d+ revisados, [1-9]\d* aplicados/)).toBeVisible();

  await expect(board.getByTestId('jobs').getByRole('listitem').filter({ hasText: title })).toBeVisible();
  await expect(customer.getByRole('heading', { name: '¡Tu trabajo arrancó!' })).toBeVisible();
  await context.close();
});
