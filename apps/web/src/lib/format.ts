const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const time = new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit' });

export const formatMoney = (pesos: number): string => money.format(pesos);
export const formatTime = (iso: string): string => time.format(new Date(iso));

/** Total que se verá antes de guardar; mismo redondeo que el servidor (centavos). */
export function previewTotals(
  items: { quantity: number; unitPrice: number }[],
  depositPercent: number,
  discountPercent = 0,
) {
  const subtotalCents = items.reduce((sum, i) => sum + Math.round(i.unitPrice * 100) * (i.quantity || 0), 0);
  const discountCents = Math.round((subtotalCents * discountPercent) / 100);
  const totalCents = subtotalCents - discountCents;
  const depositCents = Math.max(1, Math.round((totalCents * depositPercent) / 100));
  return {
    subtotal: subtotalCents / 100,
    discount: discountCents / 100,
    total: totalCents / 100,
    deposit: totalCents === 0 ? 0 : depositCents / 100,
  };
}

/** Valor de texto de un FormData (los File se ignoran). */
export function formText(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

/** Solo los dígitos de un celular mexicano (quita +52 / 521). */
export function phoneDigits(input: string): string {
  let d = input.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('52')) d = d.slice(2);
  if (d.length === 13 && d.startsWith('521')) d = d.slice(3);
  return d;
}

/** Enlace de WhatsApp con el mensaje listo para el cliente. */
export function whatsappLink(phone: string | undefined, customerName: string, url: string): string {
  const text = `Hola ${customerName}, aquí está tu cotización. Al pagar el anticipo con CoDi arrancamos el trabajo: ${url}`;
  const digits = phone ? phoneDigits(phone) : '';
  const to = digits.length === 10 ? `52${digits}` : '';
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

/** Frase que resume el estado, para pantalla y para leer en voz alta. */
export function statusSentence(q: {
  status: 'AWAITING_DEPOSIT' | 'IN_PROGRESS' | 'PAID_IN_FULL';
  due: { amount: number };
  title: string;
  job: { crew: string } | null;
}): string {
  switch (q.status) {
    case 'AWAITING_DEPOSIT':
      return `Para arrancar «${q.title}» falta el anticipo de ${formatMoney(q.due.amount)}.`;
    case 'IN_PROGRESS':
      return `${q.job ? `${q.job.crew} ya está asignada. ` : ''}Al entregar se cobra el saldo de ${formatMoney(q.due.amount)}.`;
    case 'PAID_IN_FULL':
      return `Todo pagado. Gracias por tu confianza.`;
  }
}
