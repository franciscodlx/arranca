/** Mismo cálculo que el dominio del servidor: pesos 3-7-1, módulo 10 (Banxico). */
export function isValidClabe(input: string): boolean {
  const digits = input.replace(/[\s-]/g, '');
  if (!/^\d{18}$/.test(digits)) return false;
  const weights = [3, 7, 1];
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += (Number(digits[i]) * (weights[i % 3] ?? 0)) % 10;
  return (10 - (sum % 10)) % 10 === Number(digits[17]);
}
