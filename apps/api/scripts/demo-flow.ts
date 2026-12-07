/**
 * Recorrido de punta a punta contra un servidor en marcha (modo simulador):
 *   pnpm dev   # en otra terminal
 *   pnpm demo
 * Escucha el stream del cliente mientras el «banco» confirma el pago, y repite el webhook
 * tres veces para demostrar que el trabajo arranca UNA sola vez.
 */
const base = process.env['DEMO_BASE_URL'] ?? `http://localhost:${process.env['PORT'] ?? '7250'}`;
const envToken = process.env['ADMIN_TOKEN'] ?? '';
const token = envToken.length > 0 ? envToken : 'dev-admin-token-arranca';

async function api<T>(path: string, init: { method?: string; body?: string } = {}): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
  });
  const body = (await res.json()) as T;
  if (!res.ok) throw new Error(`${path} → ${res.status} ${JSON.stringify(body)}`);
  return body;
}

/** Lee el stream SSE del cliente e imprime cada cambio de estado en vivo. */
async function watch(quoteId: string, signal: AbortSignal) {
  const res = await fetch(`${base}/api/quotes/${quoteId}/stream`, { signal });
  if (!res.body) return;
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for await (const chunk of res.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let cut: number;
      while ((cut = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        const event = /^event: (.+)$/m.exec(frame)?.[1];
        const data = /^data: (.+)$/m.exec(frame)?.[1];
        if (event === 'domain' && data) {
          const e = JSON.parse(data) as { type: string; crew?: string; amountCents?: number };
          const extra = e.crew ? ` → ${e.crew}` : e.amountCents ? ` ($${e.amountCents / 100})` : '';
          console.log(`   📡 en vivo: ${e.type}${extra}`);
        }
      }
    }
  } catch {
    /* abortado */
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const health = await api<{ mode: string }>('/healthz');
if (health.mode !== 'simulator')
  throw new Error('La demo solo corre en modo simulador (no mueve dinero real).');

console.log('1) El negocio cotiza');
const { quote, customerUrl } = await api<{
  quote: { id: string; total: number; deposit: number };
  customerUrl: string;
}>('/api/quotes', {
  method: 'POST',
  body: JSON.stringify({
    title: 'Cambio de calentador',
    customerName: 'Lupita Hernández',
    customerPhone: '5512345678',
    items: [
      { description: 'Calentador de paso 6 L', quantity: 1, unitPrice: 3200 },
      { description: 'Instalación y conexiones', quantity: 1, unitPrice: 800 },
    ],
    depositPercent: 40,
  }),
});
console.log(`   total $${quote.total}, anticipo $${quote.deposit}\n   enlace del cliente: ${customerUrl}`);

const stop = new AbortController();
const watching = watch(quote.id, stop.signal);
await sleep(200);

console.log('2) El cliente pide el QR CoDi del anticipo');
const qr = await api<{ id: string; amount: number }>(`/api/quotes/${quote.id}/payment-requests`, {
  method: 'POST',
  body: JSON.stringify({ channel: 'qr' }),
});
console.log(`   QR por $${qr.amount}`);

console.log('3) El banco confirma… y Pey reintenta el MISMO webhook 3 veces');
const sim = await api<{ statuses: number[] }>('/dev/pey/simulate', {
  method: 'POST',
  body: JSON.stringify({ paymentRequestId: qr.id, deliveries: 3 }),
});
console.log(`   respuestas del webhook: ${sim.statuses.join(', ')}`);
await sleep(300);

console.log('4) Al entregar, se cobra el saldo con notificación al celular');
const pn = await api<{ id: string; amount: number; phoneMasked: string }>(
  `/api/quotes/${quote.id}/payment-requests`,
  {
    method: 'POST',
    body: JSON.stringify({ channel: 'push' }),
  },
);
console.log(`   notificación por $${pn.amount} a ${pn.phoneMasked}`);
await api('/dev/pey/simulate', { method: 'POST', body: JSON.stringify({ paymentRequestId: pn.id }) });
await sleep(300);

const final = await api<{ status: string; paid: number; payments: unknown[]; job: { crew: string } }>(
  `/api/quotes/${quote.id}`,
);
const jobs = await api<{ jobs: { quoteId: string }[] }>('/api/jobs');
console.log(
  `5) Resultado: ${final.status}, pagado $${final.paid} en ${final.payments.length} cargos, ` +
    `cuadrilla ${final.job.crew}, trabajos de esta cotización: ${jobs.jobs.filter((j) => j.quoteId === quote.id).length}`,
);
stop.abort();
await watching;
