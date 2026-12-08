import { expect, test } from '@playwright/test';
import { audit, enterAsBusiness, paidJobViaApi, uniquePhone } from './helpers';

test('dictar el trabajo llena la cotización y el negocio la revisa antes de crear', async ({ page }) => {
  await page.goto('/');
  await enterAsBusiness(page);
  await page
    .getByLabel('Cuéntalo como se lo dirías a tu cliente')
    .fill(
      'Cambiar calentador de 6 litros, 3200 más 800 de instalación, para Lupita Hernández, anticipo del 30%',
    );
  await page.getByRole('button', { name: '✨ Armar cotización' }).click();

  await expect(page.getByTestId('announcer')).toContainText('Borrador listo con 2 conceptos');
  await expect(page.getByLabel('Nombre')).toHaveValue('Lupita Hernández');
  await expect(page.getByLabel('¿Qué se va a hacer?')).toHaveValue('Cambiar calentador de 6 litros');
  const first = page.getByRole('group', { name: 'Concepto 1' });
  await expect(first.getByLabel('Descripción')).toHaveValue('Cambiar calentador de 6 litros');
  await expect(first.getByLabel('Precio ($)')).toHaveValue('3200');
  const second = page.getByRole('group', { name: 'Concepto 2' });
  await expect(second.getByLabel('Descripción')).toHaveValue('Instalación');
  await expect(second.getByLabel('Precio ($)')).toHaveValue('800');
  await expect(page.getByLabel('30%')).toBeChecked();
  await audit(page);

  // El negocio corrige lo que quiera y crea: el borrador nunca se crea solo.
  await second.getByLabel('Precio ($)').fill('900');
  await page.getByRole('button', { name: 'Crear cotización y enlace' }).click();
  await expect(page.getByRole('heading', { name: 'Cotización lista' })).toBeFocused();
  await expect(page.getByText('$4,100.00')).toBeVisible();
});

test('lealtad: al juntar los sellos, el siguiente trabajo lleva descuento y el cliente lo ve', async ({
  page,
  request,
}) => {
  const phone = uniquePhone();
  for (let i = 0; i < 3; i++) await paidJobViaApi(request, phone); // LOYALTY_GOAL=3 en las pruebas

  await page.goto('/');
  await enterAsBusiness(page);
  await page.getByLabel('Nombre').fill('Don Beto');
  await page.getByLabel('Celular (opcional)').fill(phone);
  await expect(page.getByTestId('loyalty-box')).toContainText('3 de 3 sellos · 1 recompensa lista');
  await page.getByLabel('Aplicar recompensa: 10 % de descuento').check();
  await page.getByLabel('¿Qué se va a hacer?').fill('Cambiar llave de paso');
  const first = page.getByRole('group', { name: 'Concepto 1' });
  await first.getByLabel('Descripción').fill('Llave de paso');
  await first.getByLabel('Precio ($)').fill('1000');
  await expect(page.getByText('−$100.00')).toBeVisible();
  await audit(page);
  await page.getByRole('button', { name: 'Crear cotización y enlace' }).click();

  const link = await page.getByLabel('Enlace para el cliente').inputValue();
  await page.goto(link);
  await expect(page.getByRole('heading', { name: /Pagar anticipo/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Descuento cliente frecuente \(10 %\)/ })).toContainText(
    '−$100.00',
  );
  await expect(page.getByTestId('customer-loyalty')).toContainText('0 de 3 sellos');
  await audit(page);
});
