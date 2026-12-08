import { describe, expect, it } from 'vitest';
import { Clabe, clabeCheckDigit, parseTaxId } from '../../../src/domain/clabe.js';
import { DomainError } from '../../../src/domain/errors.js';

describe('Clabe', () => {
  it('acepta una CLABE con dígito verificador válido (ejemplo de la documentación de Pey)', () => {
    const clabe = Clabe.parse('012 180 00123456789 9');
    expect(clabe.digits).toBe('012180001234567899');
    expect(clabe.bankName).toBe('BBVA');
    expect(clabe.masked()).toBe('•••• 7899');
    expect(clabeCheckDigit('07218000987654321')).toBe(3);
  });

  it('rechaza longitudes y dígitos verificadores equivocados', () => {
    expect(() => Clabe.parse('0121800012345678')).toThrow('18 dígitos');
    expect(() => Clabe.parse('012180001234567890')).toThrow('no es válida');
    expect(() => Clabe.parse('01218000123456789X')).toThrow(DomainError);
  });

  it('banco desconocido: sin nombre, sin error', () => {
    const first17 = '99918000123456789';
    expect(Clabe.parse(first17 + String(clabeCheckDigit(first17))).bankName).toBeNull();
  });
});

describe('RFC', () => {
  it('es opcional y se valida por tipo de titular', () => {
    expect(parseTaxId(undefined, 'BUSINESS')).toBeUndefined();
    expect(parseTaxId('  ', 'PERSON')).toBeUndefined();
    expect(parseTaxId('xaxx010101000', 'PERSON')).toBe('XAXX010101000');
    expect(parseTaxId('ABC010101AB1', 'BUSINESS')).toBe('ABC010101AB1');
    expect(() => parseTaxId('XAXX010101000', 'BUSINESS')).toThrow('12 caracteres');
  });
});
