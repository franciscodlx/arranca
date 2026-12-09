import { type Browser, devices, expect, type Page, test } from '@playwright/test';
import { ADMIN_TOKEN } from '../playwright.config';

const OUT = 'docs/capturas';
const auth = { Authorization: `Bearer ${ADMIN_TOKEN}` };

async function phone(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'es-MX' });
  return context.newPage();
}

async function enter(page: Page) {
  await page.getByLabel('Token del negocio').fill(ADMIN_TOKEN);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

const shot = (page: Page, name: string, fullPage = false) =>
  page.screenshot({ path: `${OUT}/${name}.png`, fullPage, animations: 'disabled' });

test('capturas del recorrido', async ({ browser, request }) => {
  // 1. El cliente pide por el QR del negocio.
  const customerOrder = await phone(browser);
  await customerOrder.goto('/pedir');
  await customerOrder.getByLabel('Tu nombre').fill('Lupita Hernández');
  await customerOrder.getByLabel('Tu WhatsApp').fill('55 1234 5678');
  await customerOrder
    .getByLabel('¿Qué necesitas?')
    .fill('Cambiar el calentador de 6 litros, 3200 más 800 de instalación');
  await shot(customerOrder, '01-pedir');
  await customerOrder.getByRole('button', { name: 'Enviar pedido' }).click();
  await expect(customerOrder.getByRole('heading', { name: '¡Listo, recibimos tu pedido!' })).toBeVisible();

  // 2. El negocio arma la cotización con la IA a partir del pedido.
  const business = await phone(browser);
  await business.goto('/');
  await enter(business);
  await business.getByRole('button', { name: /Armar cotización para Lupita/ }).click();
  await expect(business.getByTestId('from-order')).toBeVisible();
  await business.getByRole('radio', { name: '50%' }).check();
  await shot(business, '02-negocio-borrador');
  await business.getByRole('button', { name: 'Crear cotización y enlace' }).click();
  const link = await business.getByRole('link', { name: 'Ver como cliente' }).getAttribute('href');
  const quoteId = (link ?? '').split('/').pop() ?? '';

  // 3. El presentador sigue el recorrido; el cliente paga el anticipo con el QR CoDi.
  const presenter = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await presenter.goto(`/presentador?cotizacion=${quoteId}`);
  await enter(presenter);
  await expect(presenter.getByText('En vivo', { exact: true })).toBeVisible();

  const customer = await phone(browser);
  await customer.goto(`/c/${quoteId}`);
  await customer.getByRole('button', { name: 'Pagar con QR CoDi' }).click();
  await expect(customer.getByTestId('active-request')).toBeVisible();
  await shot(customer, '03-cliente-qr-codi');
  const { activeRequest } = (await (await request.get(`/api/quotes/${quoteId}`)).json()) as {
    activeRequest: { id: string };
  };
  await request.post('/dev/pey/simulate', { data: { paymentRequestId: activeRequest.id, deliveries: 2 } });
  await expect(customer.getByRole('heading', { name: '¡Tu trabajo arrancó!' })).toBeVisible();
  await shot(customer, '04-cliente-arranco');

  // 4. La cuadrilla confirma desde su celular.
  const { jobs } = (await (await request.get('/api/jobs', { headers: auth })).json()) as {
    jobs: { quoteId: string; crew: string }[];
  };
  const crew = jobs.find((j) => j.quoteId === quoteId)?.crew ?? '';
  const crewPhone = await phone(browser);
  await crewPhone.goto(`/cuadrilla?c=${encodeURIComponent(crew)}`);
  await enter(crewPhone);
  await expect(crewPhone.getByRole('button', { name: 'Confirmar: vamos en camino' })).toBeVisible();
  await shot(crewPhone, '05-cuadrilla');
  await crewPhone.getByRole('button', { name: 'Confirmar: vamos en camino' }).click();
  await expect(crewPhone.getByRole('button', { name: 'Terminamos: cobrar saldo' })).toBeVisible();

  await expect(presenter.getByTestId('journey').locator('li[data-step="started"].done')).toBeVisible();
  await presenter.waitForTimeout(700);
  await shot(presenter, '06-presentador');

  await presenter.emulateMedia({ colorScheme: 'dark' });
  await presenter.goto('/tablero');
  await expect(presenter.getByRole('heading', { name: 'Trabajos arrancados' })).toBeVisible();
  await shot(presenter, '07-tablero-oscuro');
});
