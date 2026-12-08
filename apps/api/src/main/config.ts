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
    CREWS: z.string().default('Cuadrilla Norte,Cuadrilla Centro,Cuadrilla Sur'),
    PAYMENT_EXPIRATION_SECONDS: z.coerce.number().int().min(360).default(900),
    MAX_REQUESTS_PER_QUOTE: z.coerce.number().int().min(1).default(10),
    // 0 desactiva la conciliación periódica (sigue disponible el botón «Conciliar ahora»).
    RECONCILE_INTERVAL_SECONDS: z.coerce.number().int().min(0).default(30),
    RECONCILE_GRACE_SECONDS: z.coerce.number().int().min(0).default(600),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    LOG_PRETTY: boolish.default(false),
    WEB_DIST: z.string().optional(),
  })
  .superRefine((env, ctx) => {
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
  crews: string[];
  paymentExpirationSeconds: number;
  maxRequestsPerQuote: number;
  reconcileIntervalSeconds: number;
  reconcileGraceSeconds: number;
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
    crews: e.CREWS.split(',')
      .map((c) => c.trim())
      .filter(Boolean),
    paymentExpirationSeconds: e.PAYMENT_EXPIRATION_SECONDS,
    maxRequestsPerQuote: e.MAX_REQUESTS_PER_QUOTE,
    reconcileIntervalSeconds: e.RECONCILE_INTERVAL_SECONDS,
    reconcileGraceSeconds: e.RECONCILE_GRACE_SECONDS,
    logLevel: e.LOG_LEVEL,
    logPretty: e.LOG_PRETTY,
    ...(e.WEB_DIST ? { webDist: resolve(e.WEB_DIST) } : {}),
  };
}
