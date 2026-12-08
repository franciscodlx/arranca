import { describe, expect, it } from 'vitest';
import { DraftUnavailableError } from '../../../src/application/errors.js';
import type { QuoteDraft, QuoteDrafter } from '../../../src/application/ports.js';
import { DraftQuote, sanitize } from '../../../src/application/use-cases/draft-quote.js';

const base: QuoteDraft = {
  title: '',
  customerName: null,
  customerPhone: null,
  items: [],
  depositPercent: null,
  notes: [],
};

const fixed = (name: QuoteDrafter['name'], draft: QuoteDraft): QuoteDrafter => ({
  name,
  draft: () => Promise.resolve(draft),
});
const failing: QuoteDrafter = {
  name: 'claude',
  draft: () => Promise.reject(new DraftUnavailableError('sin red')),
};

describe('sanitize (la salida del modelo no es confiable)', () => {
  it('recorta, redondea y descarta lo inválido', () => {
    const d = sanitize({
      ...base,
      customerPhone: '+52 55-1234-5678',
      depositPercent: 150,
      items: [
        { description: '  Calentador   de paso ', quantity: 1.6, unitPrice: 3200.456 },
        { description: '   ', quantity: 1, unitPrice: 10 },
        { description: 'Traslado', quantity: -3, unitPrice: -5 },
      ],
    });
    expect(d.customerPhone).toBe('5512345678');
    expect(d.depositPercent).toBeNull();
    expect(d.title).toBe('Calentador de paso');
    expect(d.items).toEqual([
      { description: 'Calentador de paso', quantity: 2, unitPrice: 3200.46 },
      { description: 'Traslado', quantity: 1, unitPrice: 0 },
    ]);
    expect(d.notes.join(' ')).toContain('sin precio');
  });

  it('avisa si el celular no tiene 10 dígitos', () => {
    const d = sanitize({ ...base, customerPhone: '1234' });
    expect(d.customerPhone).toBeNull();
    expect(d.notes[0]).toContain('10 dígitos');
  });
});

describe('DraftQuote', () => {
  it('usa el redactor principal cuando responde', async () => {
    const draft = {
      ...base,
      title: 'Pintar fachada',
      items: [{ description: 'Pintura', quantity: 1, unitPrice: 900 }],
    };
    const r = await new DraftQuote(fixed('claude', draft), fixed('reglas', base)).execute(' pintar ');
    expect(r.source).toBe('claude');
    expect(r.draft.title).toBe('Pintar fachada');
  });

  it('si la IA falla cae al lector por reglas y lo dice', async () => {
    let reported: unknown;
    const r = await new DraftQuote(failing, fixed('reglas', base), (e) => (reported = e)).execute('x');
    expect(r.source).toBe('reglas');
    expect(r.draft.notes[0]).toContain('lector básico');
    expect(reported).toBeInstanceOf(DraftUnavailableError);
  });

  it('sin respaldo propaga DraftUnavailableError', async () => {
    await expect(new DraftQuote(failing).execute('x')).rejects.toBeInstanceOf(DraftUnavailableError);
  });
});
