import { formatMoney } from './format';

/** Eventos del tablero (SSE `domain`) que usa el modo presentador. */
export type BoardEvent =
  | { type: 'QuoteCreated'; quoteId: string; title: string; occurredAt: string }
  | {
      type: 'PaymentRequested';
      quoteId: string;
      channel: 'CODI_QR' | 'CODI_PUSH' | 'PAYMENT_LINK';
      purpose: 'DEPOSIT' | 'BALANCE';
      amountCents: number;
      occurredAt: string;
    }
  | { type: 'PaymentReceived'; quoteId: string; amountCents: number; channel: string; occurredAt: string }
  | {
      type: 'JobDispatched';
      quoteId: string;
      crew: string;
      paymentToStartMs: number | null;
      via: 'webhook' | 'conciliacion';
      occurredAt: string;
    }
  | { type: 'WorkStarted' | 'QuoteFullyPaid'; quoteId: string; occurredAt: string }
  | { type: 'CodiAccountActivated'; quoteId: null; bankAccountId: string; occurredAt: string }
  | {
      type: 'CrewAcknowledged' | 'JobCompleted';
      quoteId: string;
      jobId: string;
      crew: string;
      occurredAt: string;
    }
  | {
      type: 'LoyaltyStampEarned';
      quoteId: string;
      progress: number;
      goal: number;
      rewardUnlocked: boolean;
      occurredAt: string;
    };

export type StepId = 'quote' | 'charge' | 'paid' | 'started' | 'loyalty';

export const STEPS: readonly { id: StepId; label: string; pending: string }[] = [
  { id: 'quote', label: 'Cotización creada', pending: 'Crea una cotización (o díctala).' },
  { id: 'charge', label: 'Cobro CoDi enviado', pending: 'El cliente elige QR o «cóbrame en mi celular».' },
  { id: 'paid', label: 'El banco confirmó el pago', pending: 'El cliente paga desde su app bancaria.' },
  { id: 'started', label: 'Trabajo arrancado', pending: 'Arranca solo, sin que nadie toque nada.' },
  { id: 'loyalty', label: 'Saldo pagado y sello de lealtad', pending: 'Al entregar se cobra el saldo.' },
];

export interface StepState {
  at: string;
  detail: string;
  /** Hora aproximada (retomado tras recargar sin el dato exacto): no se calcula el «+N s». */
  approx?: boolean;
}

/** Un recorrido: la cotización que se está demostrando y los pasos que ya ocurrieron. */
export interface Journey {
  quoteId: string | null;
  title: string | null;
  /** Fijado a una cotización (`?cotizacion=`): ignora las demás, incluso las nuevas. */
  pinned: boolean;
  steps: Partial<Record<StepId, StepState>>;
}

export const emptyJourney: Journey = { quoteId: null, title: null, pinned: false, steps: {} };

/** Recorrido fijado a una cotización, retomando lo que ya pasó (al recargar a mitad de la demo). */
export function pinnedJourney(q: {
  id: string;
  title: string;
  createdAt: string;
  payments: { amount: number; paidAt: string }[];
  job: { crew: string; dispatchedAt: string } | null;
  activeRequest: {
    channel: 'CODI_QR' | 'CODI_PUSH' | 'PAYMENT_LINK';
    purpose: 'DEPOSIT' | 'BALANCE';
    amount: number;
    createdAt: string;
  } | null;
}): Journey {
  const steps: Journey['steps'] = { quote: { at: q.createdAt, detail: q.title } };
  const first = q.payments[0];
  const active = q.activeRequest;
  if (active?.purpose === 'DEPOSIT') {
    steps.charge = {
      at: active.createdAt,
      detail: `${channelLabel(active.channel)} por ${formatMoney(active.amount)}`,
    };
  } else if (first) {
    steps.charge = { at: first.paidAt, detail: 'Cobro CoDi enviado', approx: true };
  }
  if (first) steps.paid = { at: first.paidAt, detail: `${formatMoney(first.amount)} recibidos por CoDi` };
  if (q.job) steps.started = { at: q.job.dispatchedAt, detail: `${q.job.crew} activada` };
  return { quoteId: q.id, title: q.title, pinned: true, steps };
}

export function channelLabel(channel: 'CODI_QR' | 'CODI_PUSH' | 'PAYMENT_LINK'): string {
  if (channel === 'CODI_QR') return 'QR en pantalla';
  if (channel === 'CODI_PUSH') return 'Notificación al celular';
  return 'Enlace de pago de Pey';
}

function step(e: BoardEvent): { id: StepId; detail: string } | null {
  switch (e.type) {
    case 'QuoteCreated':
      return { id: 'quote', detail: e.title };
    case 'PaymentRequested':
      if (e.purpose !== 'DEPOSIT') return null;
      return {
        id: 'charge',
        detail: `${channelLabel(e.channel)} por ${formatMoney(e.amountCents / 100)}`,
      };
    case 'PaymentReceived':
      return {
        id: 'paid',
        detail: `${formatMoney(e.amountCents / 100)} recibidos ${e.channel === 'PAYMENT_LINK' ? 'con el enlace de Pey' : 'por CoDi'}`,
      };
    case 'JobDispatched':
      return {
        id: 'started',
        detail: `${e.crew} activada${e.via === 'conciliacion' ? ' (por conciliación)' : ''}`,
      };
    case 'LoyaltyStampEarned':
      return {
        id: 'loyalty',
        detail: e.rewardUnlocked
          ? '¡Recompensa desbloqueada!'
          : `Sello ${String(e.progress)} de ${String(e.goal)}`,
      };
    case 'QuoteFullyPaid':
      return { id: 'loyalty', detail: 'Cotización liquidada' };
    case 'WorkStarted':
    case 'CodiAccountActivated':
    case 'CrewAcknowledged':
    case 'JobCompleted':
      return null;
  }
}

/**
 * Avanza el recorrido con un evento del tablero. Una cotización nueva empieza otro recorrido; los
 * eventos de otras cotizaciones se ignoran. El primer registro de cada paso es el que cuenta.
 */
export function advance(journey: Journey, e: BoardEvent): Journey {
  const s = step(e);
  if (!s) return journey;
  if (journey.pinned && journey.quoteId !== e.quoteId) return journey;
  if (e.type === 'QuoteCreated') {
    return {
      quoteId: e.quoteId,
      title: e.title,
      pinned: journey.pinned,
      steps: { quote: { at: e.occurredAt, detail: s.detail } },
    };
  }
  if (journey.quoteId !== null && journey.quoteId !== e.quoteId) return journey;
  if (journey.steps[s.id] && s.id !== 'loyalty') return journey;
  return {
    ...journey,
    quoteId: e.quoteId,
    steps: { ...journey.steps, [s.id]: { at: e.occurredAt, detail: s.detail } },
  };
}

/** Milisegundos desde el paso anterior que ya ocurrió (para mostrar «+1.2 s»). */
export function sincePrevious(journey: Journey, id: StepId): number | null {
  const index = STEPS.findIndex((x) => x.id === id);
  const current = journey.steps[id];
  if (!current || current.approx) return null;
  for (let i = index - 1; i >= 0; i--) {
    const prev = journey.steps[STEPS[i]?.id ?? 'quote'];
    if (prev?.approx) return null;
    if (prev) return Math.max(0, new Date(current.at).getTime() - new Date(prev.at).getTime());
  }
  return null;
}
