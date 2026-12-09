/**
 * Comprobación de producción SIN mover dinero (correr antes de la demo):
 *   pnpm smoke:live                         # https://arranca.franciscodlx.dev
 *   SMOKE_URL=http://localhost:7250 pnpm smoke:live
 *
 * Verifica lo que Pey necesita para notificarnos: que el webhook llegue a NUESTRA app a través de
 * Cloudflare (401 JSON nuestro, no una página del WAF), que el SSE no se quede en un buffer y que
 * la seguridad esté puesta. Con ADMIN_TOKEN (del .env) revisa también las últimas entregas.
 */
const base = (process.env['SMOKE_URL'] ?? 'https://arranca.franciscodlx.dev').replace(/\/$/, '');
const token = process.env['ADMIN_TOKEN'] ?? '';
let failures = 0;

function report(ok: boolean, label: string, detail = '') {
  if (!ok) failures += 1;
  console.log(`${ok ? '✓' : '✗'} ${label}${detail ? ` — ${detail}` : ''}`);
}

async function check(label: string, fn: () => Promise<[boolean, string?]>) {
  try {
    const [ok, detail] = await fn();
    report(ok, label, detail);
  } catch (error) {
    report(false, label, error instanceof Error ? error.message : String(error));
  }
}

console.log(`Smoke de ${base}\n`);

await check('API arriba (/healthz)', async () => {
  const res = await fetch(`${base}/healthz`, { signal: AbortSignal.timeout(10_000) });
  const body = (await res.json()) as { ok: boolean; mode: string; businessName: string };
  return [res.ok && body.ok, `modo ${body.mode}, negocio «${body.businessName}»`];
});

await check('CSP estricta y HSTS', async () => {
  const res = await fetch(`${base}/`, { signal: AbortSignal.timeout(10_000) });
  const csp = res.headers.get('content-security-policy') ?? '';
  const hsts = res.headers.get('strict-transport-security') ?? '';
  return [
    csp.includes("script-src 'self'") && (base.startsWith('http://') || hsts !== ''),
    csp ? 'presente' : 'sin CSP',
  ];
});

await check('Webhook alcanzable a través de Cloudflare (sin firma → 401 de la app)', async () => {
  const res = await fetch(`${base}/webhooks/pey`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'smoke.test' }),
    signal: AbortSignal.timeout(10_000),
  });
  const text = await res.text();
  if (res.status === 401 && text.includes('INVALID_SIGNATURE')) return [true, '401 INVALID_SIGNATURE'];
  return [
    false,
    `HTTP ${res.status}${text.startsWith('<') ? ' con HTML: ¿WAF/Bot Fight Mode de Cloudflare?' : ''}`,
  ];
});

await check('La web se sirve en rutas del cliente', async () => {
  const res = await fetch(`${base}/c/00000000-0000-4000-8000-000000000000`, {
    signal: AbortSignal.timeout(10_000),
  });
  return [res.ok && (res.headers.get('content-type') ?? '').includes('text/html'), `HTTP ${res.status}`];
});

if (!token) {
  console.log('\n(Sin ADMIN_TOKEN: se omiten SSE y entregas recientes)');
} else {
  await check('SSE atraviesa el túnel sin buffer (primer evento < 5 s)', async () => {
    const started = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      ctrl.abort();
    }, 5_000);
    try {
      // fetch sí manda encabezados (EventSource no): el token nunca va en la URL.
      const res = await fetch(`${base}/api/board/stream`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) return [false, `HTTP ${res.status}`];
      const reader = res.body.getReader();
      const { value } = await reader.read();
      const first = new TextDecoder().decode(value);
      return [first.includes('event: jobs'), `${Date.now() - started} ms`];
    } finally {
      clearTimeout(timer);
      ctrl.abort();
    }
  });

  await check('Entregas recientes del webhook de Pey', async () => {
    const res = await fetch(`${base}/api/ops/payments`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok)
      return [
        false,
        `HTTP ${res.status}${res.status === 401 ? ': el ADMIN_TOKEN local no es el del servidor' : ''}`,
      ];
    const body = (await res.json()) as {
      deliveries: { outcome: string; eventType: string; receivedAt: string }[];
      lastReconcile: { at: string; checked: number } | null;
    };
    const last = body.deliveries[0];
    const summary = last
      ? `${body.deliveries.length} recientes; la última: ${last.eventType} → ${last.outcome} (${last.receivedAt})`
      : 'todavía ninguna: haz un cobro de $1 para probar';
    return [true, summary];
  });
}

console.log(failures === 0 ? '\nTodo listo para la demo.' : `\n${failures} comprobación(es) fallaron.`);
process.exit(failures === 0 ? 0 : 1);
