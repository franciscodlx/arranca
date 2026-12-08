import type { QuoteDraft, QuoteDrafter } from '../../application/ports.js';

/**
 * Lector por reglas, sin red ni IA. Entiende dictados sencillos como
 * «cambiar calentador de 6 litros, 3200 más 800 de instalación, para Lupita 55 1234 5678, anticipo 50%».
 * Es el respaldo de Claude y lo que usan el simulador y las pruebas (deterministas y gratis).
 */
export class RuleQuoteDrafter implements QuoteDrafter {
  readonly name = 'reglas' as const;

  draft(text: string): Promise<QuoteDraft> {
    let rest = ` ${text} `;
    const notes: string[] = [];

    const phoneMatch = /(?:\+?52[\s-]*)?(?:\d[\s-]*){10}/.exec(rest);
    const customerPhone = phoneMatch ? phoneMatch[0].replace(/\D/g, '').slice(-10) : null;
    if (phoneMatch) rest = rest.replace(phoneMatch[0], ' ');

    let depositPercent: number | null = null;
    const depositMatch =
      /anticipo\s+(?:del?\s+)?(\d{1,3})\s*(?:%|por\s*ciento)|(\d{1,3})\s*(?:%|por\s*ciento)\s+de\s+anticipo/i.exec(
        rest,
      );
    if (depositMatch) {
      depositPercent = Number(depositMatch[1] ?? depositMatch[2]);
      rest = rest.replace(depositMatch[0], ' ');
    }

    let customerName: string | null = null;
    const nameMatch = /\b(?:para|cliente:?)\s+((?:\p{Lu}[\p{L}]+)(?:\s+\p{Lu}[\p{L}]+){0,3})/u.exec(rest);
    if (nameMatch?.[1]) {
      customerName = nameMatch[1];
      rest = rest.replace(nameMatch[0], ' ');
    }

    const items: QuoteDraft['items'] = [];
    let title = '';
    let pending = '';
    // Comas de miles («2,500») no separan conceptos.
    for (const segment of rest.split(/;|\.\s|,(?!\d{3}(?!\d))|\bm[aá]s\b/i)) {
      const prices = findPrices(segment);
      let cursor = 0;
      prices.forEach((price, i) => {
        let description = cleanDescription(segment.slice(cursor, price.start));
        cursor = price.end;
        if (!description && pending) {
          description = pending;
          pending = '';
        } else if (!description) {
          // «800 de instalación»: la descripción viene después del precio.
          const until = prices[i + 1]?.start ?? segment.length;
          description = cleanDescription(segment.slice(cursor, until));
          cursor = until;
        } else if (pending) {
          // Texto sin precio antes de un concepto con descripción propia: es el título del trabajo.
          if (!title) title = capitalize(pending);
          pending = '';
        }
        const { quantity, description: what } = splitQuantity(description);
        items.push({ description: capitalize(what || 'Concepto'), quantity, unitPrice: price.value });
      });
      const remainder = cleanDescription(segment.slice(cursor));
      if (remainder) pending = pending ? `${pending}, ${remainder}` : remainder;
    }
    if (pending && items.length === 0) {
      items.push({ description: capitalize(pending), quantity: 1, unitPrice: 0 });
    }
    if (items.length === 0) notes.push('No encontré conceptos; escríbelos a mano.');

    return Promise.resolve({
      title: title || (items[0]?.description ?? ''),
      customerName,
      customerPhone,
      items,
      depositPercent,
      notes,
    });
  }
}

interface PriceMatch {
  value: number;
  start: number;
  end: number;
}

function findPrices(segment: string): PriceMatch[] {
  const out: PriceMatch[] = [];
  for (const m of segment.matchAll(
    /\$?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d{1,2})?)\s*(mil\b)?\s*(?:pesos\b|mxn\b)?/gi,
  )) {
    if (!m[1]) continue;
    const base = Number(m[1].replace(/,/g, ''));
    const value = m[2] ? base * 1000 : base;
    // Números chicos sin «$» ni «mil» son medidas o cantidades («6 litros», «2 llaves»).
    if (!m[0].includes('$') && !m[2] && value < 50) continue;
    out.push({ value, start: m.index, end: m.index + m[0].length });
  }
  return out;
}

function splitQuantity(description: string): { quantity: number; description: string } {
  const m = /^(\d{1,4})\s*(?:x\s+|piezas?\s+(?:de\s+)?|pzas?\s+)?(.+)$/i.exec(description);
  if (m?.[1] && m[2] && !/^(litros?|metros?|m2|kg|cm|mm|pulgadas?)\b/i.test(m[2])) {
    return { quantity: Number(m[1]), description: m[2] };
  }
  return { quantity: 1, description };
}

function cleanDescription(s: string): string {
  return s
    .replace(/^\s*(?:y|de|por|la|el|en|con)\s+/i, '')
    .replace(/\s+(?:de|por|con)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
