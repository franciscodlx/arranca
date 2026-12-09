/** Cliente HTTP de la API de Arranca. Las páginas solo hablan con el servidor a través de aquí. */

export type QuoteStatus = 'AWAITING_DEPOSIT' | 'IN_PROGRESS' | 'PAID_IN_FULL';
export type Channel = 'CODI_QR' | 'CODI_PUSH' | 'PAYMENT_LINK';

export interface PaymentRequestView {
  id: string;
  channel: Channel;
  purpose: 'DEPOSIT' | 'BALANCE';
  amount: number;
  status: 'PENDING' | 'PAID';
  qrString: string | null;
  phoneMasked: string | null;
  /** Página de pago de Pey (solo enlace). */
  linkUrl: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface QuoteView {
  id: string;
  numRef: string;
  title: string;
  customerName: string;
  status: QuoteStatus;
  items: { description: string; quantity: number; unitPrice: number; subtotal: number }[];
  subtotal: number;
  discountPercent: number;
  discount: number;
  total: number;
  depositPercent: number;
  deposit: number;
  paid: number;
  balance: number;
  due: { amount: number; purpose: 'DEPOSIT' | 'BALANCE' };
  payments: { amount: number; channel: Channel; paidAt: string }[];
  job: {
    crew: string;
    dispatchedAt: string;
    acknowledgedAt: string | null;
    completedAt: string | null;
  } | null;
  activeRequest: PaymentRequestView | null;
  startedAt: string | null;
  createdAt: string;
  loyalty: LoyaltyView | null;
}

export interface LoyaltyView {
  stamps: number;
  progress: number;
  goal: number;
  rewardsAvailable: number;
  rewardPercent: number;
}

export interface QuoteDraft {
  title: string;
  customerName: string | null;
  customerPhone: string | null;
  items: { description: string; quantity: number; unitPrice: number }[];
  depositPercent: number | null;
  notes: string[];
}

export interface JobView {
  id: string;
  quoteId: string;
  crew: string;
  title: string;
  customerName: string;
  dispatchedAt: string;
  /** Del cobro en el banco al arranque; null en trabajos viejos. */
  paymentToStartMs: number | null;
  via: 'webhook' | 'conciliacion' | null;
  /** Cuando la cuadrilla confirmó que va en camino. */
  acknowledgedAt: string | null;
  /** Cuando la cuadrilla terminó en la obra. */
  completedAt: string | null;
}

export interface CompleteJobResult {
  completed: boolean;
  balance: 'sent' | 'no-phone' | 'nothing-due' | 'failed' | 'already-completed';
  phoneMasked?: string;
  amount?: number;
}

export interface LatencyStats {
  samples: number;
  p50Ms: number | null;
  p95Ms: number | null;
  lastMs: number | null;
}

export interface DemoMetrics {
  jobsStarted: number;
  paymentToStart: LatencyStats;
  quoteToStart: LatencyStats;
  viaWebhook: number;
  viaReconcile: number;
  payments: number;
  collectedCents: number;
  duplicatesBlocked: number;
  generatedAt: string;
}

export type CodiStatus = 'PENDING' | 'PROCESSING' | 'ACTIVE' | 'ERROR';

export interface BusinessAccountView {
  bankAccountId: string;
  alias: string;
  clabeMasked: string;
  bankName: string | null;
  entity: 'BUSINESS' | 'PERSON';
  codiStatus: CodiStatus;
  errorMessage: string | null;
  updatedAt: string;
}

export interface BankAccountInput {
  alias: string;
  holderName: string;
  clabe: string;
  entity: 'BUSINESS' | 'PERSON';
  taxId?: string;
}

export interface NewQuoteInput {
  title: string;
  customerName: string;
  customerPhone?: string;
  items: { description: string; quantity: number; unitPrice: number }[];
  depositPercent: number;
  redeemReward?: boolean;
  orderId?: string;
}

export interface ServerInfo {
  ok: boolean;
  mode: 'simulator' | 'live';
  businessName: string;
  /** WhatsApp del negocio (10 dígitos) para «Escríbenos»; null si no se configuró. */
  whatsapp: string | null;
}

export interface OrderView {
  id: string;
  customerName: string;
  customerPhone: string;
  description: string;
  createdAt: string;
}

export interface NewOrderInput {
  customerName: string;
  customerPhone: string;
  description: string;
  /** Campo trampa: siempre vacío para personas. */
  website?: string;
}

export interface PaymentDiagnostics {
  mode: 'simulator' | 'live';
  deliveries: { deliveryId: string; eventType: string; outcome: string; receivedAt: string }[];
  lastReconcile: { at: string; checked: number; applied: number; failed: number } | null;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const TOKEN_KEY = 'arranca.adminToken';

export const session = {
  token: (): string | null => sessionStorage.getItem(TOKEN_KEY),
  save: (token: string) => {
    sessionStorage.setItem(TOKEN_KEY, token);
  },
  clear: () => {
    sessionStorage.removeItem(TOKEN_KEY);
  },
};

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown; admin?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const token = session.token();
  if (init.admin && token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(path, {
    method: init.method ?? 'GET',
    headers,
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  if (!res.ok) throw new ApiError(res.status, json?.error?.message ?? 'No pudimos completar la operación');
  return json as T;
}

export const api = {
  info: () => request<ServerInfo>('/healthz'),
  createQuote: (input: NewQuoteInput) =>
    request<{ quote: QuoteView; customerUrl: string }>('/api/quotes', {
      method: 'POST',
      body: input,
      admin: true,
    }),
  draftQuote: (text: string) =>
    request<{ draft: QuoteDraft; source: 'muse' | 'reglas' }>('/api/quotes/draft', {
      method: 'POST',
      body: { text },
      admin: true,
    }),
  loyalty: (phone: string) =>
    request<LoyaltyView>(`/api/loyalty?phone=${encodeURIComponent(phone)}`, { admin: true }),
  jobs: () => request<{ jobs: JobView[] }>('/api/jobs', { admin: true }),
  metrics: () => request<DemoMetrics>('/api/metrics', { admin: true }),
  crews: () => request<{ crews: string[]; pushPublicKey: string | null }>('/api/crews', { admin: true }),
  subscribeCrew: (crew: string, subscription: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
    request<{ crew: string }>('/api/crews/subscriptions', {
      method: 'POST',
      admin: true,
      body: { crew, subscription },
    }),
  placeOrder: (input: NewOrderInput) =>
    request<{ id: string; phoneMasked: string }>('/api/orders', { method: 'POST', body: input }),
  orders: () => request<{ orders: OrderView[] }>('/api/orders', { admin: true }),
  completeJob: (jobId: string) =>
    request<CompleteJobResult>(`/api/jobs/${encodeURIComponent(jobId)}/complete`, {
      method: 'POST',
      admin: true,
    }),
  acknowledgeJob: (jobId: string) =>
    request<{ acknowledged: boolean }>(`/api/jobs/${encodeURIComponent(jobId)}/ack`, {
      method: 'POST',
      admin: true,
    }),
  bankAccount: () =>
    request<{ account: BusinessAccountView | null }>('/api/settings/bank-account', { admin: true }),
  registerBankAccount: (input: BankAccountInput) =>
    request<{ account: BusinessAccountView }>('/api/settings/bank-account', {
      method: 'POST',
      admin: true,
      body: input,
    }),
  refreshBankAccount: () =>
    request<{ account: BusinessAccountView }>('/api/settings/bank-account/refresh', {
      method: 'POST',
      admin: true,
    }),
  paymentDiagnostics: () => request<PaymentDiagnostics>('/api/ops/payments', { admin: true }),
  reconcile: () =>
    request<{ checked: number; applied: number; failed: number }>('/api/ops/reconcile', {
      method: 'POST',
      admin: true,
    }),
  quote: (id: string) => request<QuoteView>(`/api/quotes/${encodeURIComponent(id)}`),
  requestPayment: (id: string, channel: 'qr' | 'push' | 'link', phone?: string) =>
    request<PaymentRequestView>(`/api/quotes/${encodeURIComponent(id)}/payment-requests`, {
      method: 'POST',
      body: phone ? { channel, phone } : { channel },
    }),
  simulatePayment: (paymentRequestId: string) =>
    request<{ statuses: number[] }>('/dev/pey/simulate', { method: 'POST', body: { paymentRequestId } }),
  quoteStreamUrl: (id: string) => `/api/quotes/${encodeURIComponent(id)}/stream`,
  /** Pone la cookie de sesión del SSE del tablero (el token nunca va en la URL). */
  openBoardSession: () => request<undefined>('/api/board/session', { method: 'POST', admin: true }),
  boardStreamUrl: '/api/board/stream',
};
