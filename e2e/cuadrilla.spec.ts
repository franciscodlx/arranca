import { expect, test } from '@playwright/test';
import { ADMIN_TOKEN } from '../playwright.config';
import { audit, createQuoteViaApi, enterAsBusiness, unique, uniquePhone } from './helpers';

const auth = { Authorization: `Bearer ${ADMIN_TOKEN}` };

test('la cuadrilla confirma, termina y el saldo se cobra solo: el cliente lo ve todo en vivo', async ({
  browser,
  request,
}) => {
  const title = unique('Cuadrilla');
  const phoneNumber = uniquePhone();
  const id = await createQuoteViaApi(request, title, phoneNumber);
  const charge = await request.post(`/api/quotes/${id}/payment-requests`, { data: { channel: 'qr' } });
  const { id: paymentRequestId } = (await charge.json()) as { id: string };
  await request.post('/dev/pey/simulate', { data: { paymentRequestId } });
  const { jobs } = (await (await request.get('/api/jobs', { headers: auth })).json()) as {
    jobs: { quoteId: string; crew: string }[];
  };
  const crew = jobs.find((j) => j.quoteId === id)?.crew ?? '';

  const context = await browser.newContext();
  const customer = await context.newPage();
  await customer.goto(`/c/${id}`);
  await expect(customer.getByRole('heading', { name: '¡Tu trabajo arrancó!' })).toBeVisible();
  await expect(customer.getByText('Le avisamos a su celular; confirma al salir')).toBeVisible();

  const phone = await context.newPage();
  await phone.goto(`/cuadrilla?c=${encodeURIComponent(crew)}`);
  await enterAsBusiness(phone);
  await expect(phone.getByRole('heading', { level: 1, name: crew })).toBeVisible();
  await expect(phone.getByRole('radio', { name: crew })).toBeChecked();
  await expect(phone.getByTestId('push-box')).toBeVisible();
  const job = phone.getByTestId('crew-jobs').getByRole('listitem').filter({ hasText: title });
  await audit(phone);

  await job.getByRole('button', { name: 'Confirmar: vamos en camino' }).click();
  await expect(job.getByText(/En camino desde las/)).toBeVisible();

  await expect(customer.getByText(/Confirmó a las/)).toBeVisible();
  await expect(customer.getByTestId('announcer')).toContainText(`${crew} confirmó: va en camino.`);
  await audit(customer);

  // Cobro al entregar: la cuadrilla termina y al cliente le llega la solicitud del saldo.
  await job.getByRole('button', { name: 'Terminamos: cobrar saldo' }).click();
  await expect(job.getByTestId('balance-result')).toContainText(
    `la solicitud del saldo por $2,400.00 a ••• ••• ${phoneNumber.slice(-4)}`,
  );
  await expect(job.getByText(/Terminado a las/)).toBeVisible();
  await audit(phone);

  await expect(customer.getByText(/Terminó a las/)).toBeVisible();
  await expect(customer.getByTestId('active-request')).toContainText('Te llegó una solicitud');
  const { activeRequest } = (await (await request.get(`/api/quotes/${id}`)).json()) as {
    activeRequest: { id: string; purpose: string };
  };
  expect(activeRequest.purpose).toBe('BALANCE');
  await request.post('/dev/pey/simulate', { data: { paymentRequestId: activeRequest.id } });
  await expect(customer.getByTestId('announcer')).toContainText('Todo pagado');
  await context.close();
});

test('el service worker y el manifiesto se sirven desde el origen', async ({ request }) => {
  const sw = await request.get('/sw.js');
  expect(sw.status()).toBe(200);
  expect(sw.headers()['content-type']).toContain('javascript');
  expect(sw.headers()['cache-control']).toBe('no-cache');
  expect(await sw.text()).toContain("addEventListener('push'");
  const manifest = await request.get('/manifest.webmanifest');
  expect(manifest.status()).toBe(200);
  expect(((await manifest.json()) as { start_url: string }).start_url).toBe('/cuadrilla');
});
