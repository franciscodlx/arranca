import { describe, expect, it } from 'vitest';
import { RuleQuoteDrafter } from '../../../src/infrastructure/ai/rule-quote-drafter.js';

const drafter = new RuleQuoteDrafter();

describe('RuleQuoteDrafter (respaldo sin IA)', () => {
  it('entiende el dictado del README', async () => {
    const d = await drafter.draft('cambiar calentador de 6 litros, 3200 más 800 de instalación');
    expect(d.items).toEqual([
      { description: 'Cambiar calentador de 6 litros', quantity: 1, unitPrice: 3200 },
      { description: 'Instalación', quantity: 1, unitPrice: 800 },
    ]);
    expect(d.title).toBe('Cambiar calentador de 6 litros');
  });

  it('saca cliente, celular, anticipo, «mil» y cantidades', async () => {
    const d = await drafter.draft(
      'Impermeabilizar azotea para Lupita Hernández 55 1234 5678, material 3 mil, 2 cubetas de sellador $450 y mano de obra 2,500, anticipo del 30%',
    );
    expect(d.customerName).toBe('Lupita Hernández');
    expect(d.customerPhone).toBe('5512345678');
    expect(d.depositPercent).toBe(30);
    expect(d.title).toBe('Impermeabilizar azotea');
    expect(d.items).toEqual([
      { description: 'Material', quantity: 1, unitPrice: 3000 },
      { description: 'Cubetas de sellador', quantity: 2, unitPrice: 450 },
      { description: 'Mano de obra', quantity: 1, unitPrice: 2500 },
    ]);
  });

  it('sin precios deja el concepto en 0 y avisa', async () => {
    const d = await drafter.draft('revisar fuga en la cocina');
    expect(d.items).toEqual([{ description: 'Revisar fuga en la cocina', quantity: 1, unitPrice: 0 }]);
  });
});
