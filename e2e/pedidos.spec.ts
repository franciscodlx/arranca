import { expect, test } from '@playwright/test';
import { audit, enterAsBusiness, unique, uniquePhone } from './helpers';

test('del QR al pedido y del pedido a la cotización por WhatsApp', async ({ browser }) => {
  const name = unique('Beto');
  const phoneNumber = uniquePhone();
  const context = await browser.newContext();

  // El cliente escanea el QR del negocio (o abre el enlace de WhatsApp) y pide sin cuenta.
  const customer = await context.newPage();
  await customer.goto('/pedir');
  await expect(
    customer.getByRole('heading', { level: 1, name: 'Pide tu servicio a Plomería Lupe' }),
  ).toBeVisible();
  await expect(customer.getByRole('link', { name: 'Mándanos un WhatsApp' })).toHaveAttribute(
    'href',
    /^https:\/\/wa\.me\/525511112222\?text=/,
  );
  await customer.getByLabel('Tu nombre').fill(name);
  await customer.getByLabel('Tu WhatsApp').fill(phoneNumber);
  await customer.getByLabel('¿Qué necesitas?').fill('Destapar la coladera del baño $600');
  await audit(customer);
  await customer.getByRole('button', { name: 'Enviar pedido' }).click();
  await expect(customer.getByRole('heading', { name: '¡Listo, recibimos tu pedido!' })).toBeVisible();
  await expect(customer.getByText(`al ••• ••• ${phoneNumber.slice(-4)}`)).toBeVisible();
  await audit(customer);

  // El negocio lo ve en su bandeja y arma la cotización con el borrador de la IA.
  const business = await context.newPage();
  await business.goto('/');
  await enterAsBusiness(business);
  const inbox = business.getByTestId('orders-inbox');
  const order = inbox.getByRole('listitem').filter({ hasText: name });
  await expect(order).toContainText('Destapar la coladera del baño');
  await audit(business);
  await order.getByRole('button', { name: `Armar cotización para ${name}` }).click();

  await expect(business.getByTestId('from-order')).toContainText(name);
  await expect(business.locator('#customerName')).toHaveValue(name);
  const item = business.getByRole('group', { name: 'Concepto 1' });
  await expect(item.getByLabel('Precio ($)')).toHaveValue('600');
  await business.getByRole('button', { name: 'Crear cotización y enlace' }).click();

  const share = business.getByRole('link', { name: 'Enviar por WhatsApp' });
  await expect(share).toHaveAttribute('href', new RegExp(`^https://wa\\.me/52${phoneNumber}\\?text=`));
  await business.getByRole('button', { name: 'Hacer otra cotización' }).click();
  await expect(business.getByText(name)).toHaveCount(0);
  await context.close();
});

test('el cartel del QR de pedidos está listo para imprimir', async ({ page }) => {
  await page.goto('/cuenta');
  await enterAsBusiness(page);
  const poster = page.getByTestId('order-poster');
  await expect(
    poster.getByRole('img', { name: 'Código QR para pedir un servicio a Plomería Lupe' }),
  ).toBeVisible();
  await expect(poster).toContainText('localhost:7259/pedir');
  await audit(page);
});
