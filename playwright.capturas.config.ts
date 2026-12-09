import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/**
 * Genera las capturas del README (`pnpm capturas` → docs/capturas). Usa el mismo servidor que las
 * E2E (simulador, base en memoria) y no corre con `pnpm e2e`.
 */
export default defineConfig({
  ...base,
  testDir: 'e2e-capturas',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  projects: [{ name: 'capturas', use: { ...devices['Desktop Chrome'], colorScheme: 'light' } }],
});
