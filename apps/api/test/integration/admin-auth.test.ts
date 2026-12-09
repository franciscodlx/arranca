import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/main/config.js';
import { buildContainer } from '../../src/main/container.js';

const ADMIN = 'token-de-prueba-arranca-123';
const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };

function boot() {
  const config = loadConfig({ PEY_MODE: 'simulator', DATABASE_PATH: ':memory:', ADMIN_TOKEN: ADMIN });
  return buildContainer(config, silent, { push: null, deliver: () => Promise.resolve({ status: 200 }) }).app;
}

/** Abre el SSE en un servidor real y devuelve solo el estado (corta la conexión enseguida). */
async function streamStatus(app: ReturnType<typeof boot>, init: { path: string; cookie?: string }) {
  const server = app.listen(0);
  try {
    const { port } = server.address() as AddressInfo;
    const controller = new AbortController();
    const res = await fetch(`http://127.0.0.1:${String(port)}${init.path}`, {
      headers: init.cookie ? { cookie: init.cookie } : {},
      signal: controller.signal,
    });
    controller.abort();
    return res.status;
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

describe('Acceso del negocio', () => {
  it('el SSE del tablero usa una cookie de sesión; el token en la URL ya no sirve', async () => {
    const app = boot();
    const session = await request(app).post('/api/board/session').set('Authorization', `Bearer ${ADMIN}`);
    expect(session.status).toBe(204);
    const cookie = session.headers['set-cookie']?.[0] ?? '';
    expect(cookie).toMatch(/^arranca_board=[\w-]+;/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/api/board');
    // El valor de la cookie no es el token.
    expect(cookie).not.toContain(ADMIN);

    expect(await streamStatus(app, { path: `/api/board/stream?token=${ADMIN}` })).toBe(401);
    expect(await streamStatus(app, { path: '/api/board/stream', cookie: 'arranca_board=falsa' })).toBe(401);
    expect(await streamStatus(app, { path: '/api/board/stream', cookie: cookie.split(';')[0] ?? '' })).toBe(
      200,
    );
    // La cookie solo abre el stream, no el resto de la API del negocio.
    expect(
      (
        await request(app)
          .get('/api/jobs')
          .set('Cookie', cookie.split(';')[0] ?? '')
      ).status,
    ).toBe(401);
  });

  it('limita los intentos fallidos del token por IP', async () => {
    const app = boot();
    for (let i = 0; i < 30; i++) {
      expect(
        (await request(app).get('/api/jobs').set('Authorization', 'Bearer intento-equivocado')).status,
      ).toBe(401);
    }
    const blocked = await request(app).get('/api/jobs').set('Authorization', `Bearer ${ADMIN}`);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    // Sin credenciales no cuenta como intento (las pantallas públicas no bloquean a nadie).
    expect((await request(boot()).get('/api/jobs')).status).toBe(401);
  });
});
