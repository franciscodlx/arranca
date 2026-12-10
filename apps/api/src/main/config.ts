import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { z } from 'zod';

const boolish = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

const schema = z
  .object({
    PEY_MODE: z.enum(['simulator', 'live']).default('simulator'),
    PEY_API_KEY: z.string().optional(),
    PEY_WEBHOOK_SECRET: z.string().optional(),
    PEY_BASE_URL: z.url().default('https://api.pey.mx'),
    PEY_CONFIRM_TRANSACTIONS: boolish.default(true),
    PORT: z.coerce.number().int().min(1).max(65_535).default(7250),
    PUBLIC_BASE_URL: z.url().default('http://localhost:7250'),
    ADMIN_TOKEN: z.string().optional(),
    DATABASE_PATH: z.string().default('.data/arranca.db'),
    BUSINESS_NAME: z.string().min(1).max(60).default('Taller Arranca'),
    // Iteración 9: WhatsApp del negocio (10 dígitos) para el botón «Escríbenos» de /pedir. Opcional.
    BUSINESS_WHATSAPP: z
      .string()
      .transform((v) => v.replace(/\D/g, '').replace(/^52(?=\d{10}$)/, ''))
      .pipe(z.string().regex(/^\d{10}$/, '10 dígitos'))
      .optional(),
    // Pedidos públicos por IP en 10 minutos (anti-spam del formulario /pedir).
    ORDERS_PER_IP: z.coerce.number().int().min(1).max(100).default(5),
    CREWS: z.string().default('Cuadrilla Norte,Cuadrilla Centro,Cuadrilla Sur'),
    PAYMENT_EXPIRATION_SECONDS: z.coerce.number().int().min(360).default(900),
    MAX_REQUESTS_PER_QUOTE: z.coerce.number().int().min(1).default(10),
    // 0 desactiva la conciliación periódica (sigue disponible el botón «Conciliar ahora»).
    RECONCILE_INTERVAL_SECONDS: z.coerce.number().int().min(0).default(30),
    RECONCILE_GRACE_SECONDS: z.coerce.number().int().min(0).default(600),
    // Iteración 4: cotizar hablando. «auto» usa Muse si hay MUSE_API_KEY y si no, el lector por reglas.
    QUOTE_AI: z.enum(['auto', 'muse', 'reglas']).default('auto'),
    MUSE_API_KEY: z.string().optional(),
    MUSE_BASE_URL: z.url().default('https://api.meta.ai/v1'),
    MUSE_MODEL: z.string().min(1).default('muse-spark-1.3'),
    MUSE_REASONING_EFFORT: z.enum(['minimal', 'low', 'medium', 'high']).default('minimal'),
    LOYALTY_GOAL: z.coerce.number().int().min(2).max(20).default(5),
    LOYALTY_REWARD_PERCENT: z.coerce.number().int().min(1).max(50).default(10),
    // Iteración 7: avisos push a la cuadrilla. `npx web-push generate-vapid-keys`.
    VAPID_PUBLIC_KEY: z.string().optional(),
    VAPID_PRIVATE_KEY: z.string().optional(),
    // https: o mailto: del dueño del servidor; por defecto PUBLIC_BASE_URL si es https.
    VAPID_SUBJECT: z.string().optional(),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    LOG_PRETTY: boolish.default(false),
    WEB_DIST: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.QUOTE_AI === 'muse' && !env.MUSE_API_KEY) {
      ctx.addIssue({ code: 'custom', path: ['MUSE_API_KEY'], message: 'requerida con QUOTE_AI=muse' });
    }
    if (env.PEY_MODE !== 'live') return;
    if (!env.PEY_API_KEY)
      ctx.addIssue({ code: 'custom', path: ['PEY_API_KEY'], message: 'requerida en modo live' });
    if (!env.PEY_WEBHOOK_SECRET?.startsWith('whsec_')) {
      ctx.addIssue({
        code: 'custom',
        path: ['PEY_WEBHOOK_SECRET'],
        message: 'requerido en modo live (whsec_...)',
      });
    }
    if (!env.ADMIN_TOKEN || env.ADMIN_TOKEN.length < 16) {
      ctx.addIssue({ code: 'custom', path: ['ADMIN_TOKEN'], message: 'mínimo 16 caracteres en modo live' });
    }
  });

export interface AppConfig {
  peyMode: 'simulator' | 'live';
  peyApiKey: string;
  peyWebhookSecret: string;
  peyBaseUrl: string;
  confirmTransactions: boolean;
  port: number;
  publicBaseUrl: string;
  adminToken: string;
  databasePath: string;
  businessName: string;
  businessWhatsapp: string | null;
  ordersPerIp: number;
  crews: string[];
  paymentExpirationSeconds: number;
  maxRequestsPerQuote: number;
  reconcileIntervalSeconds: number;
  reconcileGraceSeconds: number;
  quoteAi: 'muse' | 'reglas';
  muse: {
    apiKey: string;
    baseUrl: string;
    model: string;
    reasoningEffort: 'minimal' | 'low' | 'medium' | 'high';
  };
  loyaltyGoal: number;
  /** null: avisos push desactivados (live sin llaves). En simulador se generan efímeras. */
  vapid: { publicKey: string; privateKey: string; subject: string } | 'ephemeral' | null;
  loyaltyRewardPercent: number;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  logPretty: boolean;
  webDist?: string;
}

/** Lee y valida el entorno. En simulador genera secretos efímeros si faltan (nunca en live). */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const blankToUndefined = Object.fromEntries(
    Object.entries(env).map(([k, v]) => [k, v === '' ? undefined : v]),
  );
  const e = schema.parse(blankToUndefined);
  const simulator = e.PEY_MODE === 'simulator';
  return {
    peyMode: e.PEY_MODE,
    peyApiKey: e.PEY_API_KEY ?? '',
    peyWebhookSecret: e.PEY_WEBHOOK_SECRET ?? `whsec_${randomBytes(24).toString('base64')}`,
    peyBaseUrl: e.PEY_BASE_URL.replace(/\/$/, ''),
    confirmTransactions: e.PEY_CONFIRM_TRANSACTIONS,
    port: e.PORT,
    publicBaseUrl: e.PUBLIC_BASE_URL.replace(/\/$/, ''),
    adminToken: e.ADMIN_TOKEN ?? (simulator ? 'dev-admin-token-arranca' : ''),
    databasePath: e.DATABASE_PATH,
    businessName: e.BUSINESS_NAME,
    businessWhatsapp: e.BUSINESS_WHATSAPP ?? null,
    ordersPerIp: e.ORDERS_PER_IP,
    crews: e.CREWS.split(',')
      .map((c) => c.trim())
      .filter(Boolean),
    paymentExpirationSeconds: e.PAYMENT_EXPIRATION_SECONDS,
    maxRequestsPerQuote: e.MAX_REQUESTS_PER_QUOTE,
    reconcileIntervalSeconds: e.RECONCILE_INTERVAL_SECONDS,
    reconcileGraceSeconds: e.RECONCILE_GRACE_SECONDS,
    quoteAi: e.QUOTE_AI === 'auto' ? (e.MUSE_API_KEY ? 'muse' : 'reglas') : e.QUOTE_AI,
    muse: {
      apiKey: e.MUSE_API_KEY ?? '',
      baseUrl: e.MUSE_BASE_URL,
      model: e.MUSE_MODEL,
      reasoningEffort: e.MUSE_REASONING_EFFORT,
    },
    loyaltyGoal: e.LOYALTY_GOAL,
    vapid: vapidFrom(e, simulator),
    loyaltyRewardPercent: e.LOYALTY_REWARD_PERCENT,
    logLevel: e.LOG_LEVEL,
    logPretty: e.LOG_PRETTY,
    ...(e.WEB_DIST ? { webDist: resolve(e.WEB_DIST) } : {}),
  };
}

function vapidFrom(
  e: {
    VAPID_PUBLIC_KEY?: string;
    VAPID_PRIVATE_KEY?: string;
    VAPID_SUBJECT?: string;
    PUBLIC_BASE_URL: string;
  },
  simulator: boolean,
): AppConfig['vapid'] {
  if (e.VAPID_PUBLIC_KEY && e.VAPID_PRIVATE_KEY) {
    // Un VAPID_SUBJECT vacío en el .env cuenta como no definido: web-push lo rechaza.
    const configured = e.VAPID_SUBJECT?.trim() === '' ? undefined : e.VAPID_SUBJECT?.trim();
    const subject =
      configured ??
      (e.PUBLIC_BASE_URL.startsWith('https://') ? e.PUBLIC_BASE_URL : 'https://arranca.invalid');
    return { publicKey: e.VAPID_PUBLIC_KEY, privateKey: e.VAPID_PRIVATE_KEY, subject };
  }
  return simulator ? 'ephemeral' : null;
}
