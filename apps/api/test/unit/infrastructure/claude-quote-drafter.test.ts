import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { DraftUnavailableError } from '../../../src/application/errors.js';
import { ClaudeQuoteDrafter } from '../../../src/infrastructure/ai/claude-quote-drafter.js';

/** Doble del SDK: solo implementa beta.messages.parse y guarda la petición. */
function fakeClient(reply: () => Promise<unknown>) {
  const calls: Record<string, unknown>[] = [];
  const client = {
    beta: {
      messages: {
        parse: (params: Record<string, unknown>) => {
          calls.push(params);
          return reply();
        },
      },
    },
  } as unknown as Anthropic;
  return { client, calls };
}

const parsed = {
  title: 'Cambio de calentador',
  customerName: null,
  customerPhone: null,
  items: [{ description: 'Calentador 6 L', quantity: 1, unitPrice: 3200 }],
  depositPercent: null,
  notes: [],
};

describe('ClaudeQuoteDrafter', () => {
  it('pide salida estructurada con esfuerzo bajo y respaldo ante rechazos', async () => {
    const { client, calls } = fakeClient(() =>
      Promise.resolve({ stop_reason: 'end_turn', parsed_output: parsed }),
    );
    const drafter = new ClaudeQuoteDrafter({ model: 'claude-opus-5-5', client });
    expect(await drafter.draft('calentador 3200')).toEqual(parsed);
    const params = calls[0] as {
      model: string;
      fallbacks: string;
      output_config: { effort: string; format: unknown };
      messages: { content: string }[];
    };
    expect(params.model).toBe('claude-opus-5-5');
    expect(params.fallbacks).toBe('default');
    expect(params.output_config.effort).toBe('low');
    expect(params.output_config.format).toBeDefined();
    expect(params.messages[0]?.content).toContain('<dictado>\ncalentador 3200\n</dictado>');
  });

  it('un rechazo o una respuesta sin formato no llegan como borrador', async () => {
    const refusal = new ClaudeQuoteDrafter({
      model: 'm',
      client: fakeClient(() => Promise.resolve({ stop_reason: 'refusal', parsed_output: null })).client,
    });
    await expect(refusal.draft('x')).rejects.toBeInstanceOf(DraftUnavailableError);
    const empty = new ClaudeQuoteDrafter({
      model: 'm',
      client: fakeClient(() => Promise.resolve({ stop_reason: 'end_turn', parsed_output: null })).client,
    });
    await expect(empty.draft('x')).rejects.toBeInstanceOf(DraftUnavailableError);
  });

  it('un fallo de red se traduce a DraftUnavailableError', async () => {
    const down = new ClaudeQuoteDrafter({
      model: 'm',
      client: fakeClient(() => Promise.reject(new Error('ECONNRESET'))).client,
    });
    await expect(down.draft('x')).rejects.toThrow('ECONNRESET');
  });
});
