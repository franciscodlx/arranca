import { describe, expect, it } from 'vitest';
import { buildConcept, CONCEPT_MAX } from '../../../src/application/use-cases/request-payment.js';

describe('buildConcept', () => {
  it('arma el concepto con el propósito y la referencia', () => {
    expect(buildConcept('Taller Arranca', 'DEPOSIT', '1234567')).toBe('Taller Arranca Anticipo #1234567');
    expect(buildConcept('Taller Arranca', 'BALANCE', '1234567')).toBe('Taller Arranca Saldo #1234567');
  });

  it('nunca pasa de 40 caracteres (límite de CoDi) y conserva la referencia', () => {
    const concept = buildConcept('Plomería y Electricidad Integral de Coyoacán', 'DEPOSIT', '7654321');
    expect(concept.length).toBeLessThanOrEqual(CONCEPT_MAX);
    expect(concept.endsWith('Anticipo #7654321')).toBe(true);
  });
});
