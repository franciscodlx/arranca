import { describe, expect, it } from 'vitest';
import { isValidClabe } from './clabe';

describe('isValidClabe', () => {
  it('valida longitud y dígito verificador', () => {
    expect(isValidClabe('012180001234567899')).toBe(true);
    expect(isValidClabe('012 180 001234567899')).toBe(true);
    expect(isValidClabe('012180001234567890')).toBe(false);
    expect(isValidClabe('01218000123456789')).toBe(false);
  });
});
