import { DraftUnavailableError } from '../errors.js';
import type { QuoteDraft, QuoteDrafter } from '../ports.js';

export interface DraftResult {
  draft: QuoteDraft;
  /** Quién armó el borrador: la IA o el lector por reglas (respaldo sin red). */
  source: QuoteDrafter['name'];
}

const MAX_ITEMS = 50;

/**
 * «Cotizar hablando»: convierte lo que el negocio dicta en un borrador de cotización.
 * Nunca crea nada: el borrador llena el formulario y el negocio lo revisa (humano en el circuito).
 * Si la IA falla, cae al lector por reglas para que el flujo no se detenga en plena demo.
 */
export class DraftQuote {
  constructor(
    private readonly primary: QuoteDrafter,
    private readonly fallback?: QuoteDrafter,
    private readonly onFallback?: (error: unknown) => void,
  ) {}

  async execute(text: string): Promise<DraftResult> {
    const input = text.trim();
    try {
      return { draft: sanitize(await this.primary.draft(input)), source: this.primary.name };
    } catch (error) {
      if (!this.fallback) throw toUnavailable(error);
      this.onFallback?.(error);
      const draft = sanitize(await this.fallback.draft(input));
      return {
        draft: {
          ...draft,
          notes: ['La IA no respondió; usé el lector básico. Revisa los conceptos.', ...draft.notes],
        },
        source: this.fallback.name,
      };
    }
  }
}

function toUnavailable(error: unknown): DraftUnavailableError {
  if (error instanceof DraftUnavailableError) return error;
  return new DraftUnavailableError(error instanceof Error ? error.message : 'error desconocido');
}

const clip = (s: string, max: number) => s.trim().replace(/\s+/g, ' ').slice(0, max);

/** La salida de un modelo se trata como entrada no confiable: se recorta y valida aquí. */
export function sanitize(raw: QuoteDraft): QuoteDraft {
  const notes = raw.notes
    .map((n) => clip(n, 200))
    .filter(Boolean)
    .slice(0, 5);
  const items = raw.items
    .map((i) => ({
      description: clip(i.description, 200),
      quantity: Number.isFinite(i.quantity) ? Math.min(10_000, Math.max(1, Math.round(i.quantity))) : 1,
      unitPrice:
        Number.isFinite(i.unitPrice) && i.unitPrice > 0
          ? Math.min(1_000_000, Math.round(i.unitPrice * 100) / 100)
          : 0,
    }))
    .filter((i) => i.description.length > 0)
    .slice(0, MAX_ITEMS);
  if (items.some((i) => i.unitPrice === 0))
    notes.push('Hay conceptos sin precio: complétalos antes de crear.');

  let customerPhone: string | null = null;
  if (raw.customerPhone) {
    const digits = raw.customerPhone.replace(/\D/g, '');
    const national = digits.length === 12 && digits.startsWith('52') ? digits.slice(2) : digits;
    if (national.length === 10) customerPhone = national;
    else notes.push('El celular no tiene 10 dígitos; revísalo.');
  }

  const deposit = raw.depositPercent;
  const title = clip(raw.title, 120) || (items[0]?.description.slice(0, 120) ?? '');
  const customerName = raw.customerName ? clip(raw.customerName, 120) || null : null;
  return {
    title,
    customerName,
    customerPhone,
    items,
    depositPercent:
      deposit !== null && Number.isInteger(deposit) && deposit >= 1 && deposit <= 100 ? deposit : null,
    notes,
  };
}
