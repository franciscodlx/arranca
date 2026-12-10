import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../../src/main/config.js';

const base = {
  PEY_MODE: 'simulator',
  DATABASE_PATH: ':memory:',
  ADMIN_TOKEN: 'token-de-prueba-arranca-123',
  VAPID_PUBLIC_KEY: 'publica',
  VAPID_PRIVATE_KEY: 'privada',
};

describe('VAPID_SUBJECT', () => {
  it('vacío en el .env usa la URL pública (web-push rechaza un subject vacío)', () => {
    const config = loadConfig({
      ...base,
      VAPID_SUBJECT: '',
      PUBLIC_BASE_URL: 'https://arranca.example.mx',
    });
    expect(config.vapid).toMatchObject({ subject: 'https://arranca.example.mx' });
  });

  it('respeta el valor cuando sí está definido', () => {
    const config = loadConfig({ ...base, VAPID_SUBJECT: 'mailto:hola@example.mx' });
    expect(config.vapid).toMatchObject({ subject: 'mailto:hola@example.mx' });
  });
});
