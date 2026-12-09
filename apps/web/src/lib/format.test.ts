import { describe, expect, it } from 'vitest';
import {
  businessWhatsappLink,
  formatBankLatency,
  formatDuration,
  formatMoney,
  phoneDigits,
  previewTotals,
  statusSentence,
  whatsappLink,
} from './format';

describe('format', () => {
  it('arma el chat de WhatsApp con el negocio con un saludo listo', () => {
    expect(businessWhatsappLink('5511112222', 'Plomería Lupe')).toBe(
      'https://wa.me/525511112222?text=Hola%20Plomer%C3%ADa%20Lupe%2C%20quiero%20pedir%20un%20servicio.',
    );
  });

  it('formatea duraciones para el público', () => {
    expect(formatDuration(850)).toBe('0.9 s');
    expect(formatDuration(-20)).toBe('0.0 s');
    expect(formatDuration(125_000)).toBe('2 min 05 s');
    expect(formatDuration(4_800_000)).toBe('1 h 20 min');
  });

  it('no inventa decimales en la latencia contra el reloj del banco (resolución de 1 s)', () => {
    expect(formatBankLatency(300)).toBe('menos de 1 s');
    expect(formatBankLatency(1400)).toBe('1 s');
    expect(formatBankLatency(125_000)).toBe('2 min 05 s');
  });

  it('calcula total y anticipo en centavos', () => {
    expect(previewTotals([{ quantity: 3, unitPrice: 0.1 }], 50)).toMatchObject({ total: 0.3, deposit: 0.15 });
    expect(
      previewTotals(
        [
          { quantity: 1, unitPrice: 3200 },
          { quantity: 1, unitPrice: 800 },
        ],
        40,
      ),
    ).toMatchObject({
      total: 4000,
      deposit: 1600,
    });
    expect(previewTotals([], 50)).toMatchObject({ total: 0, deposit: 0 });
  });

  it('aplica el descuento de lealtad antes del anticipo (igual que el servidor)', () => {
    expect(previewTotals([{ quantity: 1, unitPrice: 4000 }], 50, 10)).toEqual({
      subtotal: 4000,
      discount: 400,
      total: 3600,
      deposit: 1800,
    });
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
