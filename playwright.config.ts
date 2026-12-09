import { defineConfig, devices } from '@playwright/test';

const PORT = 7259;
export const ADMIN_TOKEN = 'e2e-token-arranca-123456';

/**
 * E2E contra la app real (API + web compilada) en modo simulador con base en memoria.
 * El simulador firma los webhooks igual que Pey: se prueba la ruta de producción completa.
 */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'es-MX',
    timezoneId: 'America/Mexico_City',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'escritorio', use: { ...devices['Desktop Chrome'] } },
    { name: 'celular', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'pnpm --filter @arranca/web build && pnpm --filter @arranca/api exec tsx src/main/server.ts',
    url: `http://localhost:${PORT}/healthz`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      PEY_MODE: 'simulator',
      DATABASE_PATH: ':memory:',
      PORT: String(PORT),
      PUBLIC_BASE_URL: `http://localhost:${PORT}`,
      ADMIN_TOKEN,
      WEB_DIST: '../web/dist',
      BUSINESS_NAME: 'Plomería Lupe',
      LOG_LEVEL: 'warn',
      // Las pruebas disparan la conciliación a mano (botón «Conciliar ahora»).
      RECONCILE_INTERVAL_SECONDS: '0',
      // Borradores deterministas y sin costo: el lector por reglas, nunca Muse.
      QUOTE_AI: 'reglas',
      LOYALTY_GOAL: '3',
      // Todas las pruebas piden desde la misma IP.
      ORDERS_PER_IP: '100',
      BUSINESS_WHATSAPP: '5511112222',
    },
  },
});
