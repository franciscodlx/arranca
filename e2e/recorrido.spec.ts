import { expect, test } from '@playwright/test';
import { enterAsBusiness, unique } from './helpers';

test('cotización → anticipo con QR CoDi → el trabajo arranca y la cuadrilla aparece en vivo', async ({
  browser,
}) => {
  const context = await browser.newContext();
  const business = await context.newPage();
  const board = await context.newPage();
  const title = unique('Cambio de calentador');

  // El equipo deja abierto su tablero.
  await board.goto('/tablero');
  await enterAsBusiness(board);
  await expect(board.getByRole('heading', { name: 'Trabajos arrancados' })).toBeVisible();
  await expect(board.getByText('En vivo')).toBeVisible();

  // El negocio cotiza.
  await business.goto('/');
  await enterAsBusiness(business); // el token vive en sessionStorage: es por pestaña
  await expect(business.getByRole('heading', { name: 'Nueva cotización' })).toBeVisible();
  await business.getByLabel('Nombre').fill('Lupita Hernández');
  await business.getByLabel('Celular (opcional)').fill('55 1234 5678');
  await business.getByLabel('¿Qué se va a hacer?').fill(title);
  const first = business.getByRole('group', { name: 'Concepto 1' });
  await first.getByLabel('Descripción').fill('Calentador de paso 6 L');
  await first.getByLabel('Precio ($)').fill('3200');
  await business.getByRole('button', { name: '+ Agregar concepto' }).click();
  const second = business.getByRole('group', { name: 'Concepto 2' });
  await second.getByLabel('Descripción').fill('Instalación y conexiones');
  await second.getByLabel('Precio ($)').fill('800');
  await business.getByText('30%').click();
  await expect(business.getByRole('definition').first()).toHaveText(/4,000\.00/);
  await business.getByRole('button', { name: 'Crear cotización y enlace' }).click();

  await expect(business.getByRole('heading', { name: 'Cotización lista' })).toBeFocused();
  await expect(business.getByRole('link', { name: 'Enviar por WhatsApp' })).toHaveAttribute(
    'href',
    /^https:\/\/wa\.me\/525512345678\?text=/,
  );
  const link = await business.getByLabel('Enlace para el cliente').inputValue();

  // El cliente abre el enlace (como desde WhatsApp) y paga el anticipo con QR.
  const customer = await context.newPage();
  await customer.goto(link);
  await expect(customer.getByRole('heading', { level: 1 })).toHaveText(title);
  await expect(customer.getByRole('heading', { name: /Pagar anticipo: \$1,200\.00/ })).toBeVisible();
  await customer.getByRole('button', { name: 'Pagar con QR CoDi' }).click();
  await expect(customer.getByRole('img', { name: /Código QR CoDi para pagar \$1,200\.00/ })).toBeVisible();

  // El banco confirma (simulador firmado → webhook real → confirmación → cumplimiento).
  await customer.getByRole('button', { name: 'Simular pago del banco (demo)' }).click();

  // La pantalla del cliente cambia sola…
  await expect(customer.getByRole('heading', { name: '¡Tu trabajo arrancó!' })).toBeVisible();
  await expect(customer.getByTestId('status-sentence')).toContainText(/Cuadrilla \w+ ya está asignada/);
  await expect(customer.getByText('Anticipo del 30% (completado)')).toBeAttached();
  await expect(customer.getByRole('heading', { name: /Pagar saldo: \$2,800\.00/ })).toBeVisible();
  // …y se anuncia a lectores de pantalla.
  await expect(customer.getByTestId('announcer')).toContainText('Pago recibido');

  // El tablero del equipo recibe el trabajo sin recargar.
  const job = board.getByTestId('jobs').getByRole('listitem').filter({ hasText: title });
  await expect(job).toBeVisible();
  await expect(job).toContainText(/Cuadrilla/);
  await expect(board.getByText(/Pago CoDi de \$1,200\.00 \(QR\)/)).toBeVisible();

  // Al entregar: el saldo con notificación al celular liquida la cotización.
  await customer.getByRole('button', { name: 'Cóbrame en mi celular' }).click();
  await customer.getByLabel('Tu celular').fill('5512345678');
  await customer.getByRole('button', { name: /Enviar solicitud de \$2,800\.00/ }).click();
  await expect(customer.getByText(/a ••• ••• 5678/)).toBeVisible();
  await customer.getByRole('button', { name: 'Simular pago del banco (demo)' }).click();
  await expect(customer.getByRole('heading', { name: '¡Todo pagado!' })).toBeVisible();
  await expect(customer.getByText('Saldo al entregar (completado)')).toBeAttached();

  await context.close();
});
