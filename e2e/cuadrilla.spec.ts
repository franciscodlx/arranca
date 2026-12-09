import { expect, test } from '@playwright/test';
import { ADMIN_TOKEN } from '../playwright.config';
import { audit, createQuoteViaApi, enterAsBusiness, unique } from './helpers';

const auth = { Authorization: `Bearer ${ADMIN_TOKEN}` };

test('la cuadrilla ve el trabajo pagado, confirma y el cliente lo ve en vivo', async ({
  browser,
  request,
}) => {
  const title = unique('Cuadrilla');
  const id = await createQuoteViaApi(request, title);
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
  await expect(job.getByText(/Confirmado a las/)).toBeVisible();
  await expect(phone.getByTestId('announcer')).toContainText('ya sabe que van en camino');

  await expect(customer.getByText(/Confirmó a las/)).toBeVisible();
  await expect(customer.getByTestId('announcer')).toContainText(`${crew} confirmó: va en camino.`);
  await audit(customer);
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
