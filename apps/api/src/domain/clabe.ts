import { DomainError } from './errors.js';

/** Algunos bancos por su clave (primeros 3 dígitos de la CLABE), para mostrar a quién se registra. */
const BANKS: Record<string, string> = {
  '002': 'Banamex',
  '012': 'BBVA',
  '014': 'Santander',
  '021': 'HSBC',
  '030': 'Bajío',
  '036': 'Inbursa',
  '044': 'Scotiabank',
  '058': 'Banregio',
  '072': 'Banorte',
  '127': 'Azteca',
  '137': 'BanCoppel',
  '638': 'Nu',
  '646': 'STP',
  '722': 'Mercado Pago',
};

const WEIGHTS = [3, 7, 1] as const;

/** Dígito verificador de la CLABE (Banxico): pesos 3-7-1, módulo 10. */
export function clabeCheckDigit(first17: string): number {
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += (Number(first17[i]) * (WEIGHTS[i % 3] ?? 0)) % 10;
  return (10 - (sum % 10)) % 10;
}

/** CLABE interbancaria de 18 dígitos con dígito verificador válido. */
export class Clabe {
  private constructor(readonly digits: string) {}

  static parse(input: string): Clabe {
    const digits = input.replace(/[\s-]/g, '');
    if (!/^\d{18}$/.test(digits)) throw new DomainError('INVALID_CLABE', 'La CLABE debe tener 18 dígitos');
    if (clabeCheckDigit(digits.slice(0, 17)) !== Number(digits[17])) {
      throw new DomainError('INVALID_CLABE', 'La CLABE no es válida: revisa los dígitos');
    }
    return new Clabe(digits);
  }

  get bankName(): string | null {
    return BANKS[this.digits.slice(0, 3)] ?? null;
  }

  /** Para mostrar sin exponer la cuenta completa: •••• 7899. */
  masked(): string {
    return `•••• ${this.digits.slice(-4)}`;
  }
}

export type AccountEntity = 'BUSINESS' | 'PERSON';

/** RFC opcional: 12 caracteres para persona moral, 13 para persona física. */
export function parseTaxId(input: string | undefined, entity: AccountEntity): string | undefined {
  const value = input?.trim().toUpperCase();
  if (!value) return undefined;
  const expected = entity === 'BUSINESS' ? 12 : 13;
  if (value.length !== expected || !/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(value)) {
    throw new DomainError(
      'INVALID_TAX_ID',
      `El RFC de ${entity === 'BUSINESS' ? 'una empresa' : 'una persona'} tiene ${String(expected)} caracteres`,
    );
  }
  return value;
}
