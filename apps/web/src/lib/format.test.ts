import { describe, expect, it } from 'vitest';
import { formatMoney, phoneDigits, previewTotals, statusSentence, whatsappLink } from './format';

describe('format', () => {
  it('calcula total y anticipo en centavos', () => {
    expect(previewTotals([{ quantity: 3, unitPrice: 0.1 }], 50)).toEqual({ total: 0.3, deposit: 0.15 });
    expect(
      previewTotals(
        [
          { quantity: 1, unitPrice: 3200 },
          { quantity: 1, unitPrice: 800 },
        ],
        40,
      ),
    ).toEqual({
      total: 4000,
      deposit: 1600,
    });
    expect(previewTotals([], 50)).toEqual({ total: 0, deposit: 0 });
  });

  it('normaliza celulares mexicanos', () => {
    expect(phoneDigits('+52 1 55-1234-5678')).toBe('5512345678');
    expect(phoneDigits('(55) 1234 5678')).toBe('5512345678');
  });

  it('arma el enlace de WhatsApp con o sin número', () => {
    expect(whatsappLink('55 1234 5678', 'Lupita', 'https://x/c/1')).toMatch(
      /^https:\/\/wa\.me\/525512345678\?text=Hola%20Lupita/,
    );
    expect(whatsappLink(undefined, 'Lupita', 'https://x')).toMatch(/^https:\/\/wa\.me\/\?text=/);
  });

  it('resume el estado en una frase', () => {
    const base = { title: 'Calentador', due: { amount: 1600 }, job: null };
    expect(statusSentence({ ...base, status: 'AWAITING_DEPOSIT' })).toContain(formatMoney(1600));
    expect(statusSentence({ ...base, status: 'IN_PROGRESS', job: { crew: 'Cuadrilla Norte' } })).toContain(
      'Cuadrilla Norte',
    );
    expect(statusSentence({ ...base, status: 'PAID_IN_FULL' })).toContain('Todo pagado');
  });
});
