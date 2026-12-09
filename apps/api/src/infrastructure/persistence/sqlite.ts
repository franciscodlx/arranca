import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import type {
  BusinessAccountRepository,
  OrderRepository,
  PushSubscriptionData,
  PushSubscriptionRepository,
  WebhookDelivery,
  JobRepository,
  LoyaltyRepository,
  PaymentLedger,
  PaymentRequestRepository,
  QuoteRepository,
  UnitOfWork,
  WebhookInbox,
} from '../../application/ports.js';
import type { BusinessAccount } from '../../domain/business-account.js';
import type { Job } from '../../domain/job.js';
import type { Order } from '../../domain/order.js';
import { Money } from '../../domain/money.js';
import type { PaymentChannel, PaymentRequest } from '../../domain/payment-request.js';
import { LoyaltyCard, type LoyaltyPolicy, type LoyaltySnapshot } from '../../domain/loyalty.js';
import { Quote, type QuoteSnapshot } from '../../domain/quote.js';

type Db = Database.Database;

const MIGRATIONS: readonly string[] = [
  `CREATE TABLE quotes (
     id TEXT PRIMARY KEY,
     status TEXT NOT NULL,
     snapshot TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE TABLE payment_requests (
     id TEXT PRIMARY KEY,
     quote_id TEXT NOT NULL REFERENCES quotes(id),
     codi_qr_id TEXT UNIQUE,
     provider_tx_id TEXT UNIQUE,
     status TEXT NOT NULL,
     snapshot TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX payment_requests_quote ON payment_requests(quote_id, created_at);
   -- Libro de cargos: la PK sobre el transactionId de Pey es la garantía final de no cumplir dos veces.
   CREATE TABLE payment_ledger (
     transaction_id TEXT PRIMARY KEY,
     quote_id TEXT NOT NULL REFERENCES quotes(id),
     amount_cents INTEGER NOT NULL,
     channel TEXT NOT NULL,
     recorded_at TEXT NOT NULL
   );
   -- Un trabajo por cotización.
   CREATE TABLE jobs (
     id TEXT PRIMARY KEY,
     quote_id TEXT NOT NULL UNIQUE REFERENCES quotes(id),
     crew TEXT NOT NULL,
     title TEXT NOT NULL,
     customer_name TEXT NOT NULL,
     dispatched_at TEXT NOT NULL
   );
   CREATE TABLE webhook_inbox (
     delivery_id TEXT PRIMARY KEY,
     event_type TEXT NOT NULL,
     outcome TEXT NOT NULL,
     received_at TEXT NOT NULL
   );`,
  // Iteración 4: tarjeta de sellos por cliente.
  `CREATE TABLE loyalty_cards (
     customer_key TEXT PRIMARY KEY,
     snapshot TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );`,
  // Iteración 5: métricas del recorrido (pago → arranque) y reenvíos bloqueados.
  `ALTER TABLE jobs ADD COLUMN paid_at TEXT;
   ALTER TABLE jobs ADD COLUMN quoted_at TEXT;
   ALTER TABLE jobs ADD COLUMN via TEXT;
   ALTER TABLE webhook_inbox ADD COLUMN redeliveries INTEGER NOT NULL DEFAULT 0;`,
  // Iteración 6: enlace de pago de Pey y la cuenta CLABE del negocio (una sola fila).
  `ALTER TABLE payment_requests ADD COLUMN payment_link_id TEXT;
   CREATE UNIQUE INDEX payment_requests_link ON payment_requests(payment_link_id);
   CREATE TABLE business_account (
     id INTEGER PRIMARY KEY CHECK (id = 1),
     snapshot TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );`,
  // Iteración 7: la cuadrilla recibe avisos push y confirma que va en camino.
  `ALTER TABLE jobs ADD COLUMN acknowledged_at TEXT;
   CREATE TABLE push_subscriptions (
     endpoint TEXT PRIMARY KEY,
     crew TEXT NOT NULL,
     keys TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX push_subscriptions_crew ON push_subscriptions(crew);`,
  // Iteración 8: cobro al entregar (la cuadrilla marca el trabajo como terminado).
  `ALTER TABLE jobs ADD COLUMN completed_at TEXT;`,
  // Iteración 9: pedidos por QR o WhatsApp.
  `CREATE TABLE orders (
     id TEXT PRIMARY KEY,
     status TEXT NOT NULL,
     quote_id TEXT REFERENCES quotes(id),
     snapshot TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX orders_open ON orders(status, created_at);`,
];

export function openDatabase(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  migrate(db);
  return db;
}

function migrate(db: Db): void {
  const current = db.pragma('user_version', { simple: true }) as number;
  MIGRATIONS.slice(current).forEach((sql, i) => {
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${current + i + 1}`);
    })();
  });
}

export class SqliteUnitOfWork implements UnitOfWork {
  constructor(private readonly db: Db) {}

  run<T>(work: () => T): T {
    // IMMEDIATE: toma el candado de escritura al empezar; dos webhooks no se intercalan.
    return this.db.transaction(work).immediate();
  }
}

export class SqliteQuoteRepository implements QuoteRepository {
  constructor(private readonly db: Db) {}

  save(quote: Quote): void {
    const s = quote.toSnapshot();
    this.db
      .prepare(
        `INSERT INTO quotes (id, status, snapshot, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET status = excluded.status, snapshot = excluded.snapshot`,
      )
      .run(s.id, s.status, JSON.stringify(s), s.createdAt);
  }

  findById(id: string): Quote | null {
    const row = this.db.prepare('SELECT snapshot FROM quotes WHERE id = ?').get(id) as
      { snapshot: string } | undefined;
    return row ? Quote.fromSnapshot(JSON.parse(row.snapshot) as QuoteSnapshot) : null;
  }
}

interface RequestRow {
  snapshot: string;
}

interface StoredRequest extends Omit<PaymentRequest, 'amount' | 'createdAt' | 'expiresAt'> {
  amountCents: number;
  createdAt: string;
  expiresAt: string;
}

function toRequest(row: RequestRow | undefined): PaymentRequest | null {
  if (!row) return null;
  const { amountCents, createdAt, expiresAt, ...rest } = JSON.parse(row.snapshot) as StoredRequest;
  return {
    ...rest,
    amount: Money.ofCents(amountCents),
    createdAt: new Date(createdAt),
    expiresAt: new Date(expiresAt),
  };
}

export class SqlitePaymentRequestRepository implements PaymentRequestRepository {
  constructor(private readonly db: Db) {}

  save(r: PaymentRequest): void {
    const { amount, createdAt, expiresAt, ...rest } = r;
    const stored: StoredRequest = {
      ...rest,
      amountCents: amount.cents,
      createdAt: createdAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
    };
    this.db
      .prepare(
        `INSERT INTO payment_requests
           (id, quote_id, codi_qr_id, provider_tx_id, payment_link_id, status, snapshot, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET status = excluded.status, snapshot = excluded.snapshot`,
      )
      .run(
        r.id,
        r.quoteId,
        r.providerRef.codiQrId ?? null,
        r.providerRef.transactionId ?? null,
        r.providerRef.paymentLinkId ?? null,
        r.status,
        JSON.stringify(stored),
        stored.createdAt,
      );
  }

  findById(id: string): PaymentRequest | null {
    return toRequest(
      this.db.prepare('SELECT snapshot FROM payment_requests WHERE id = ?').get(id) as RequestRow,
    );
  }

  findByCodiQrId(codiQrId: string): PaymentRequest | null {
    return toRequest(
      this.db
        .prepare('SELECT snapshot FROM payment_requests WHERE codi_qr_id = ?')
        .get(codiQrId) as RequestRow,
    );
  }

  findByPaymentLinkId(paymentLinkId: string): PaymentRequest | null {
    return toRequest(
      this.db
        .prepare('SELECT snapshot FROM payment_requests WHERE payment_link_id = ?')
        .get(paymentLinkId) as RequestRow,
    );
  }

  findByProviderTransactionId(transactionId: string): PaymentRequest | null {
    return toRequest(
      this.db
        .prepare('SELECT snapshot FROM payment_requests WHERE provider_tx_id = ?')
        .get(transactionId) as RequestRow,
    );
  }

  listPendingSince(cutoff: Date): PaymentRequest[] {
    const rows = this.db
      .prepare(
        `SELECT snapshot FROM payment_requests
         WHERE status = 'PENDING' AND json_extract(snapshot, '$.expiresAt') >= ?
         ORDER BY created_at`,
      )
      .all(cutoff.toISOString()) as RequestRow[];
    return rows.flatMap((row) => toRequest(row) ?? []);
  }

  listByQuote(quoteId: string): PaymentRequest[] {
    const rows = this.db
      .prepare('SELECT snapshot FROM payment_requests WHERE quote_id = ? ORDER BY created_at, rowid')
      .all(quoteId) as RequestRow[];
    return rows.flatMap((row) => toRequest(row) ?? []);
  }
}

export class SqlitePaymentLedger implements PaymentLedger {
  constructor(private readonly db: Db) {}

  recordOnce(entry: {
    transactionId: string;
    quoteId: string;
    amount: Money;
    channel: PaymentChannel;
  }): boolean {
    const result = this.db
      .prepare(
        `INSERT INTO payment_ledger (transaction_id, quote_id, amount_cents, channel, recorded_at)
         VALUES (?, ?, ?, ?, ?) ON CONFLICT(transaction_id) DO NOTHING`,
      )
      .run(entry.transactionId, entry.quoteId, entry.amount.cents, entry.channel, new Date().toISOString());
    return result.changes === 1;
  }

  totals(): { count: number; amount: Money } {
    const row = this.db
      .prepare('SELECT COUNT(*) AS count, COALESCE(SUM(amount_cents), 0) AS cents FROM payment_ledger')
      .get() as { count: number; cents: number };
    return { count: row.count, amount: Money.ofCents(row.cents) };
  }
}

interface JobRow {
  id: string;
  quote_id: string;
  crew: string;
  title: string;
  customer_name: string;
  dispatched_at: string;
  paid_at: string | null;
  quoted_at: string | null;
  via: string | null;
  acknowledged_at: string | null;
  completed_at: string | null;
}

const toJob = (r: JobRow): Job => ({
  id: r.id,
  quoteId: r.quote_id,
  crew: r.crew,
  title: r.title,
  customerName: r.customer_name,
  dispatchedAt: new Date(r.dispatched_at),
  ...(r.paid_at ? { paidAt: new Date(r.paid_at) } : {}),
  ...(r.quoted_at ? { quotedAt: new Date(r.quoted_at) } : {}),
  ...(r.via === 'webhook' || r.via === 'conciliacion' ? { via: r.via } : {}),
  ...(r.acknowledged_at ? { acknowledgedAt: new Date(r.acknowledged_at) } : {}),
  ...(r.completed_at ? { completedAt: new Date(r.completed_at) } : {}),
});

export class SqliteJobRepository implements JobRepository {
  constructor(private readonly db: Db) {}

  insert(job: Job): void {
    this.db
      .prepare(
        `INSERT INTO jobs (id, quote_id, crew, title, customer_name, dispatched_at, paid_at, quoted_at, via)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        job.id,
        job.quoteId,
        job.crew,
        job.title,
        job.customerName,
        job.dispatchedAt.toISOString(),
        job.paidAt?.toISOString() ?? null,
        job.quotedAt?.toISOString() ?? null,
        job.via ?? null,
      );
  }

  findByQuoteId(quoteId: string): Job | null {
    const row = this.db.prepare('SELECT * FROM jobs WHERE quote_id = ?').get(quoteId) as JobRow | undefined;
    return row ? toJob(row) : null;
  }

  list(): Job[] {
    return (this.db.prepare('SELECT * FROM jobs ORDER BY dispatched_at DESC').all() as JobRow[]).map(toJob);
  }

  findById(id: string): Job | null {
    const row = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as JobRow | undefined;
    return row ? toJob(row) : null;
  }

  acknowledge(jobId: string, at: Date): boolean {
    return (
      this.db
        .prepare('UPDATE jobs SET acknowledged_at = ? WHERE id = ? AND acknowledged_at IS NULL')
        .run(at.toISOString(), jobId).changes === 1
    );
  }

  complete(jobId: string, at: Date): boolean {
    // Terminar implica haber llegado: si nadie confirmó antes, la confirmación queda en la misma hora.
    return (
      this.db
        .prepare(
          `UPDATE jobs SET completed_at = ?, acknowledged_at = COALESCE(acknowledged_at, ?)
           WHERE id = ? AND completed_at IS NULL`,
        )
        .run(at.toISOString(), at.toISOString(), jobId).changes === 1
    );
  }
}

export class SqliteWebhookInbox implements WebhookInbox {
  constructor(private readonly db: Db) {}

  has(deliveryId: string): boolean {
    return this.db.prepare('SELECT 1 FROM webhook_inbox WHERE delivery_id = ?').get(deliveryId) !== undefined;
  }

  record(deliveryId: string, eventType: string, outcome: string): void {
    this.db
      .prepare(
        `INSERT INTO webhook_inbox (delivery_id, event_type, outcome, received_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(delivery_id) DO NOTHING`,
      )
      .run(deliveryId, eventType, outcome, new Date().toISOString());
  }

  recordRedelivery(deliveryId: string): void {
    this.db
      .prepare('UPDATE webhook_inbox SET redeliveries = redeliveries + 1 WHERE delivery_id = ?')
      .run(deliveryId);
  }

  counts(): { byOutcome: Record<string, number>; redeliveries: number } {
    const rows = this.db
      .prepare('SELECT outcome, COUNT(*) AS n, SUM(redeliveries) AS r FROM webhook_inbox GROUP BY outcome')
      .all() as { outcome: string; n: number; r: number }[];
    return {
      byOutcome: Object.fromEntries(rows.map((row) => [row.outcome, row.n])),
      redeliveries: rows.reduce((sum, row) => sum + row.r, 0),
    };
  }

  recent(limit: number): WebhookDelivery[] {
    const rows = this.db
      .prepare(
        'SELECT delivery_id, event_type, outcome, received_at FROM webhook_inbox ORDER BY received_at DESC, rowid DESC LIMIT ?',
      )
      .all(limit) as { delivery_id: string; event_type: string; outcome: string; received_at: string }[];
    return rows.map((r) => ({
      deliveryId: r.delivery_id,
      eventType: r.event_type,
      outcome: r.outcome,
      receivedAt: r.received_at,
    }));
  }
}

export class SqliteLoyaltyRepository implements LoyaltyRepository {
  constructor(
    private readonly db: Db,
    private readonly policy: LoyaltyPolicy,
  ) {}

  find(customerKey: string): LoyaltyCard | null {
    const row = this.db
      .prepare('SELECT snapshot FROM loyalty_cards WHERE customer_key = ?')
      .get(customerKey) as { snapshot: string } | undefined;
    return row ? LoyaltyCard.fromSnapshot(JSON.parse(row.snapshot) as LoyaltySnapshot, this.policy) : null;
  }

  save(card: LoyaltyCard): void {
    this.db
      .prepare(
        `INSERT INTO loyalty_cards (customer_key, snapshot, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(customer_key) DO UPDATE SET snapshot = excluded.snapshot, updated_at = excluded.updated_at`,
      )
      .run(card.customerKey, JSON.stringify(card.toSnapshot()), new Date().toISOString());
  }
}

interface StoredAccount extends Omit<BusinessAccount, 'updatedAt'> {
  updatedAt: string;
}

export class SqliteBusinessAccountRepository implements BusinessAccountRepository {
  constructor(private readonly db: Db) {}

  current(): BusinessAccount | null {
    const row = this.db.prepare('SELECT snapshot FROM business_account WHERE id = 1').get() as
      { snapshot: string } | undefined;
    if (!row) return null;
    const stored = JSON.parse(row.snapshot) as StoredAccount;
    return { ...stored, updatedAt: new Date(stored.updatedAt) };
  }

  save(account: BusinessAccount): void {
    const stored: StoredAccount = { ...account, updatedAt: account.updatedAt.toISOString() };
    this.db
      .prepare(
        `INSERT INTO business_account (id, snapshot, updated_at) VALUES (1, ?, ?)
         ON CONFLICT(id) DO UPDATE SET snapshot = excluded.snapshot, updated_at = excluded.updated_at`,
      )
      .run(JSON.stringify(stored), stored.updatedAt);
  }
}

export class SqlitePushSubscriptionRepository implements PushSubscriptionRepository {
  constructor(private readonly db: Db) {}

  save(crew: string, subscription: PushSubscriptionData, at: Date): void {
    this.db
      .prepare(
        `INSERT INTO push_subscriptions (endpoint, crew, keys, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET crew = excluded.crew, keys = excluded.keys`,
      )
      .run(subscription.endpoint, crew, JSON.stringify(subscription.keys), at.toISOString());
  }

  listByCrew(crew: string): PushSubscriptionData[] {
    const rows = this.db
      .prepare('SELECT endpoint, keys FROM push_subscriptions WHERE crew = ? ORDER BY created_at')
      .all(crew) as { endpoint: string; keys: string }[];
    return rows.map((r) => ({
      endpoint: r.endpoint,
      keys: JSON.parse(r.keys) as PushSubscriptionData['keys'],
    }));
  }

  remove(endpoint: string): void {
    this.db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
  }
}

interface StoredOrder extends Omit<Order, 'createdAt'> {
  createdAt: string;
}

const toOrder = (snapshot: string): Order => {
  const s = JSON.parse(snapshot) as StoredOrder;
  return { ...s, createdAt: new Date(s.createdAt) };
};

export class SqliteOrderRepository implements OrderRepository {
  constructor(private readonly db: Db) {}

  save(order: Order): void {
    const stored: StoredOrder = { ...order, createdAt: order.createdAt.toISOString() };
    this.db
      .prepare(
        `INSERT INTO orders (id, status, quote_id, snapshot, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET status = excluded.status, quote_id = excluded.quote_id,
           snapshot = excluded.snapshot`,
      )
      .run(order.id, order.status, order.quoteId, JSON.stringify(stored), stored.createdAt);
  }

  findById(id: string): Order | null {
    const row = this.db.prepare('SELECT snapshot FROM orders WHERE id = ?').get(id) as
      { snapshot: string } | undefined;
    return row ? toOrder(row.snapshot) : null;
  }

  listOpen(limit: number): Order[] {
    const rows = this.db
      .prepare(
        `SELECT snapshot FROM orders WHERE status = 'NEW' ORDER BY created_at DESC, rowid DESC LIMIT ?`,
      )
      .all(limit) as { snapshot: string }[];
    return rows.map((r) => toOrder(r.snapshot));
  }

  markQuoted(orderId: string, quoteId: string): boolean {
    const order = this.findById(orderId);
    if (order?.status !== 'NEW') return false;
    this.save({ ...order, status: 'QUOTED', quoteId });
    return true;
  }
}
