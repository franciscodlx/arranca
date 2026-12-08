import { expect, test } from '@playwright/test';
import { enterAsBusiness } from './helpers';

test('un token equivocado regresa a la entrada con un aviso claro', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Token del negocio').fill('token-equivocado-123456');
  await page.getByRole('button', { name: 'Entrar' }).click();

  await page.getByLabel('Nombre').fill('Francisco');
  await page.getByLabel('¿Qué se va a hacer?').fill('Pago 1 peso');
  const item = page.getByRole('group', { name: 'Concepto 1' });
  await item.getByLabel('Descripción').fill('prueba');
  await item.getByLabel('Precio ($)').fill('1');
  await page.getByRole('button', { name: 'Crear cotización y enlace' }).click();

  await expect(page.getByRole('alert')).toHaveText(/no coincide con el del servidor/);
  await expect(page.getByRole('heading', { name: 'Entrar como negocio' })).toBeVisible();

  await enterAsBusiness(page);
  await expect(page.getByRole('heading', { name: 'Nueva cotización' })).toBeVisible();
});
