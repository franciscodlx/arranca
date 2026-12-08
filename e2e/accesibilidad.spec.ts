import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { createQuoteViaApi, enterAsBusiness, unique } from './helpers';

const audit = async (page: Page) => {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
};

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`modo ${scheme === 'light' ? 'claro' : 'oscuro'}`, () => {
    test.use({ colorScheme: scheme });

    test('formulario del negocio sin violaciones WCAG 2.2 AA', async ({ page }) => {
      await page.goto('/');
      await audit(page);
      await enterAsBusiness(page);
      await expect(page.getByRole('heading', { name: 'Nueva cotización' })).toBeVisible();
      await audit(page);
    });

    test('pantalla del cliente (pendiente y arrancada) sin violaciones', async ({ page, request }) => {
      const id = await createQuoteViaApi(request, unique('Pintar fachada'), '5512345678');
      await page.goto(`/c/${id}`);
      await page.getByRole('button', { name: 'Pagar con QR CoDi' }).click();
      await expect(page.getByRole('img', { name: /Código QR CoDi/ })).toBeVisible();
      await audit(page);
      await page.getByRole('button', { name: 'Simular pago del banco (demo)' }).click();
      await expect(page.getByRole('heading', { name: '¡Tu trabajo arrancó!' })).toBeVisible();
      await audit(page);
    });

    test('tablero sin violaciones', async ({ page }) => {
      await page.goto('/tablero');
      await enterAsBusiness(page);
      await expect(page.getByRole('heading', { name: 'Trabajos arrancados' })).toBeVisible();
      await audit(page);
    });
  });
}

test('se llega al formulario solo con teclado', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Saltar al contenido' })).toBeFocused();
  await page.getByLabel('Token del negocio').focus();
  await page.keyboard.type('incorrecto-pero-no-vacio');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Nueva cotización' })).toBeVisible();
});
