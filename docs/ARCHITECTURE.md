# Arquitectura

Arquitectura limpia (hexagonal). Las dependencias apuntan hacia dentro y ESLint lo verifica
(`apps/api/eslint.config.mjs`):

```
main ──▶ presentation ──▶ application ──▶ domain
  └────▶ infrastructure ──┘
```

| Capa             | Carpeta                 | Contenido                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `domain`         | `src/domain`            | `Money` (centavos enteros), `MxPhone`, agregado `Quote` (máquina de estados, idempotencia por `transactionId` y descuento), `LoyaltyCard` (sellos idempotentes por cotización), `PaymentRequest`, `Job` (con hora del banco y vía del pago), `summarizeJobs` (métricas puras), eventos.                                                                                                                                                                                                                                                    |
| `application`    | `src/application`       | Puertos (`ports.ts`) y casos de uso: `CreateQuote` (con canje de recompensa), `RequestPayment`, `HandlePaymentNotification`, `PaymentApplier`, `ReconcilePayments`, `DraftQuote` (IA con respaldo), `GetLoyaltySummary`, `GetQuoteView`, `ListJobs`, `GetDemoMetrics` (métricas del recorrido, ADR 0011), `ManageBusinessAccount` (CLABE del negocio en Pey, ADR 0012), `CrewDispatch` (aviso push y confirmación de la cuadrilla, ADR 0013), `CompleteJob` (cobro al entregar, ADR 0014), `Orders` (pedidos por QR o WhatsApp, ADR 0015). |
| `infrastructure` | `src/infrastructure`    | `PeyHttpGateway` (API real), `PeySimulator`, `MuseQuoteDrafter` (Meta Model API por `fetch`, `response_format` json_schema + Zod), `RuleQuoteDrafter` (sin red), `StandardWebhooks`, `PeyNotificationReader`, repositorios SQLite, bus de eventos en memoria, reloj e ids.                                                                                                                                                                                                                                                                 |
| `presentation`   | `src/presentation/http` | Express 5: rutas, validación con zod, SSE, autenticación del negocio y mapeo de errores a HTTP.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `main`           | `src/main`              | Configuración validada y raíz de composición (`container.ts`): el único lugar que conoce todas las piezas concretas.                                                                                                                                                                                                                                                                                                                                                                                                                       |

## Máquina de estados de la cotización

```
AWAITING_DEPOSIT ──anticipo cubierto──▶ IN_PROGRESS ──saldo cubierto──▶ PAID_IN_FULL
        │                                    ▲
        └──── anticipo del 100 % ────────────┴──▶ (arranca y se liquida en el mismo pago)
```

`amountDueNow()` decide qué se cobra: primero el anticipo y después el saldo. Los pagos parciales
se acumulan; un QR puede pagarse más de una vez, y cada pago trae su propio `transactionId`.

## Flujo del webhook (el camino crítico)

```
POST /webhooks/pey  (cuerpo crudo)
 │
 ├─ PeyNotificationReader
 │    ├─ StandardWebhooks.verify  → 401 si la firma no coincide o tiene más de 5 min
 │    └─ zod: codi.qr|pn.payment_received → VerifiedNotification   (otros tipos → «other»)
 │
 ├─ inbox.has(webhook-id)?               → 200 duplicate
 ├─ gateway.getTransaction(id) ≠ PAID     → 503 Retry-After (sin registrar: el reintento vuelve a confirmar)
 │
 └─ UnitOfWork (BEGIN IMMEDIATE)
      ├─ inbox.has otra vez (por si hay carrera)
      ├─ casar el cobro: metadata.paymentRequestId → codiQrId → transactionId
      ├─ ledger.recordOnce(transactionId)  ← la PK impide aplicar dos veces
      ├─ quote.applyPayment(...)           ← idempotente también en el dominio
      ├─ WorkStarted → Job (UNIQUE quote_id) + cuadrilla por turnos
      ├─ QuoteFullyPaid + celular → sello en la LoyaltyCard (idempotente por quoteId)
      └─ inbox.record(webhook-id, outcome)
   COMMIT ──▶ publish(events) ──▶ SSE del cliente y del tablero
```

Los eventos se publican **después** del commit. Así una pantalla nunca muestra un arranque que
la base de datos revirtió.

## Cotizar hablando (IA)

```
navegador: Web Speech (es-MX) ──texto──▶ POST /api/quotes/draft
                                          └─ DraftQuote
                                               ├─ MuseQuoteDrafter (chat/completions + json_schema, Zod, effort minimal)
                                               │     └─ si falla → RuleQuoteDrafter (+ nota)
                                               └─ sanitize()  ← la salida del modelo no es confiable
   borrador ──▶ llena el formulario ──▶ el negocio revisa ──▶ POST /api/quotes
```

Ver [ADR 0009](adr/0009-cotizar-hablando-con-muse.md) y [ADR 0010](adr/0010-lealtad-propia.md).

## Persistencia

SQLite (better-sqlite3), con migraciones versionadas por `PRAGMA user_version`. Tablas: `quotes`
(snapshot JSON), `payment_requests` (índices únicos por `codi_qr_id` y `provider_tx_id`),
`payment_ledger` (PK `transaction_id`), `jobs` (UNIQUE `quote_id`; desde la migración 3 también
`paid_at`, `quoted_at` y `via` para las métricas), `webhook_inbox` (PK `delivery_id`, con el conteo
de `redeliveries`) y `loyalty_cards` (PK el celular del cliente). Ver [ADR 0003](adr/0003-sqlite-embebido.md)
y [ADR 0011](adr/0011-metricas-y-modo-presentador.md). La migración 4 agrega
`payment_requests.payment_link_id` (índice único) y `business_account` (una fila, CLABE enmascarada;
[ADR 0012](adr/0012-cuenta-codi-y-enlace-de-pago.md)).

## Seguridad

- **Secretos:** `.env` fuera de git. pino oculta el token del negocio, la API key y el secreto del webhook en los logs.
- **Enlace del cliente:** UUID v4 inadivinable. Lo que muestra no expone el celular (aparece enmascarado).
- **Rutas del negocio:** `Bearer ADMIN_TOKEN`, comparado en tiempo constante.
- **Abuso del endpoint público de cobro:** como máximo `MAX_REQUESTS_PER_QUOTE` cobros por cotización. Evita usarlo para mandar notificaciones a celulares ajenos.
- **Anti-replay:** ventana de 5 minutos y deduplicación por `webhook-id`.
