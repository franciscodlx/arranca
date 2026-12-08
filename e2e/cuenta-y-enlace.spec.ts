import { expect, test } from '@playwright/test';
import { ADMIN_TOKEN } from '../playwright.config';
import { audit, createQuoteViaApi, enterAsBusiness, unique } from './helpers';

test('el cliente paga con el enlace de Pey, vuelve a su pantalla y ve el trabajo arrancado', async ({
  page,
  request,
}) => {
  const title = unique('Enlace');
  const id = await createQuoteViaApi(request, title);
  await page.goto(`/c/${id}`);
  await page.getByRole('button', { name: 'Pagar con tarjeta u otro método' }).click();

  // La «página de Pey» del simulador.
  await expect(page).toHaveURL(/\/dev\/pey\/enlace\//);
  await expect(page.getByRole('heading', { name: 'Enlace de pago simulado' })).toBeVisible();
  await audit(page);
  await page.getByRole('button', { name: /Pagar \$1,600\.00 \(simulado\)/ }).click();

  await expect(page).toHaveURL(new RegExp(`/c/${id}\\?pago=enviado$`));
  await expect(page.getByRole('heading', { name: '¡Tu trabajo arrancó!' })).toBeVisible();
  await audit(page);
});

test('cuenta CoDi del negocio: registrar la CLABE y ver cuando Banxico la activa', async ({
  page,
  request,
}, info) => {
  await page.goto('/cuenta');
  await enterAsBusiness(page);
  await expect(page.getByRole('heading', { name: 'Cuenta CoDi del negocio' })).toBeVisible();
  // La cuenta es una sola por instalación y la base de las E2E es compartida: el registro completo
  // lo hace el proyecto de escritorio; el de celular revisa la accesibilidad del estado que vea.
  if (info.project.name !== 'escritorio') {
    await audit(page);
    return;
  }

  const clabe = page.getByLabel('CLABE');
  await clabe.fill('012180001234567890');
  await clabe.blur();
  await expect(clabe).toHaveAttribute('aria-invalid', 'true');
  await clabe.fill('012180001234567899');
  await page.getByLabel('Alias').fill('BBVA del taller');
  await page.getByLabel('Titular de la cuenta').fill('Plomería Lupe SA de CV');
  await audit(page);
  await page.getByRole('button', { name: 'Registrar cuenta en Pey' }).click();

  const status = page.getByTestId('account-status');
  await expect(status).toContainText('Pendiente');
  await expect(status).toContainText('BBVA •••• 7899');
  await expect(page.getByTestId('announcer')).toContainText('Cuenta registrada en Pey');

  const { account } = (await (
    await request.get('/api/settings/bank-account', { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } })
  ).json()) as { account: { bankAccountId: string } };
  await request.post(`/dev/pey/bank-account/${account.bankAccountId}/activate`);
  await page.getByRole('button', { name: 'Revisar estado ahora' }).click();
  await expect(status).toContainText('Activa');
  await expect(page.getByRole('button', { name: 'Revisar estado ahora' })).toBeHidden();
  await audit(page);
});
