import { describe, expect, it } from 'vitest';
import { DraftUnavailableError } from '../../../src/application/errors.js';
import { MuseQuoteDrafter } from '../../../src/infrastructure/ai/muse-quote-drafter.js';

const parsed = {
  title: 'Cambio de calentador',
  customerName: null,
  customerPhone: null,
  items: [{ description: 'Calentador 6 L', quantity: 1, unitPrice: 3200 }],
  depositPercent: null,
  notes: [],
};

/** Doble de fetch: guarda la petición y responde lo que se le indique. */
function fakeFetch(reply: () => Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = ((url: string, init: RequestInit) => {
    calls.push({ url, init });
    return reply();
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

const reply = (draft: unknown) =>
  json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(draft) } }] });

const drafter = (fetch: typeof globalThis.fetch) =>
  new MuseQuoteDrafter({ apiKey: 'LLM_test', model: 'muse-spark-1.3', fetch });

describe('MuseQuoteDrafter', () => {
  it('pide JSON con el esquema del borrador, esfuerzo mínimo y el dictado como datos', async () => {
    const { fetch, calls } = fakeFetch(() => reply(parsed));
    expect(await drafter(fetch).draft('calentador 3200')).toEqual(parsed);

    const call = calls[0];
    expect(call?.url).toBe('https://api.meta.ai/v1/chat/completions');
    expect((call?.init.headers as Record<string, string>)['Authorization']).toBe('Bearer LLM_test');
    const body = JSON.parse(call?.init.body as string) as {
      model: string;
      reasoning_effort: string;
      tool_choice?: unknown;
      response_format: {
        type: string;
        json_schema: { strict: boolean; schema: { $schema?: string; properties: object } };
      };
      messages: { content: string }[];
    };
    expect(body.model).toBe('muse-spark-1.3');
    expect(body.reasoning_effort).toBe('minimal');
    // Muse rechaza (400) cualquier tool_choice distinto de «auto».
    expect(body.tool_choice).toBeUndefined();
    expect(body.response_format.type).toBe('json_schema');
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(body.response_format.json_schema.schema.$schema).toBeUndefined();
    expect(Object.keys(body.response_format.json_schema.schema.properties)).toContain('items');
    expect(body.messages[1]?.content).toBe('<dictado>\ncalentador 3200\n</dictado>');
  });

  it('tolera texto alrededor del JSON', async () => {
    const { fetch } = fakeFetch(() =>
      json({ choices: [{ message: { content: `Listo:\n${JSON.stringify(parsed)}` } }] }),
    );
    expect(await drafter(fetch).draft('x')).toEqual(parsed);
  });

  it('una respuesta fuera del esquema, un rechazo o un corte no llegan como borrador', async () => {
    const wrongShape = fakeFetch(() => reply({ title: 'x', items: 'no' })).fetch;
    await expect(drafter(wrongShape).draft('x')).rejects.toBeInstanceOf(DraftUnavailableError);

    const refusal = fakeFetch(() => json({ choices: [{ message: { refusal: 'no' } }] })).fetch;
    await expect(drafter(refusal).draft('x')).rejects.toBeInstanceOf(DraftUnavailableError);

    const cut = fakeFetch(() =>
      json({ choices: [{ finish_reason: 'length', message: { content: '{' } }] }),
    ).fetch;
    await expect(drafter(cut).draft('x')).rejects.toThrow('se cortó');
  });

  it('errores HTTP y de red se traducen a DraftUnavailableError', async () => {
    const http = fakeFetch(() => json({ error: { message: 'bad key' } }, 401)).fetch;
    await expect(drafter(http).draft('x')).rejects.toThrow('Muse respondió 401: bad key');

    const down = fakeFetch(() => Promise.reject(new TypeError('fetch failed'))).fetch;
    await expect(drafter(down).draft('x')).rejects.toThrow('error de red con Muse');
  });

  it('exige la API key', () => {
    expect(() => new MuseQuoteDrafter({ apiKey: '', model: 'm' })).toThrow('MUSE_API_KEY');
  });
});
