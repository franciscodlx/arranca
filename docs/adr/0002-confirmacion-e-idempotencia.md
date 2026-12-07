# 0002 · Confirmación en el servidor e idempotencia en tres capas

- Estado: aceptada · 2026-12-07

## Contexto

«Confirma el pago en el servidor y evita cumplir dos veces el mismo cargo.» Los webhooks pueden
llegar repetidos (reintentos), fuera de orden o falsificados. Pey firma con Standard Webhooks y
sugiere `webhook-id` como clave de idempotencia. No documenta su política de reintentos. Un QR
CoDi puede pagarse varias veces, y cada pago trae un `transactionId` distinto.

## Decisión

1. **Autenticidad:** se verifica la firma HMAC sobre el **cuerpo crudo**, con 5 minutos de tolerancia. Sin firma válida → 401 y no se toca nada.
2. **Confirmación con la fuente:** con `PEY_CONFIRM_TRANSACTIONS=true` (el valor por defecto), se consulta `GET /transaction/{id}` y se exige `status = PAID`. El monto que se acredita es `amountBreakdown.base`, lo que recibe el negocio. Si no está `PAID`, se responde `503 Retry-After` **sin** registrar la entrega, para que un reintento vuelva a confirmar.
3. **Exactamente una vez**, dentro de una sola transacción `BEGIN IMMEDIATE`:
   - **Bandeja** (`webhook_inbox`, PK `webhook-id`): descarta la misma entrega repetida.
   - **Libro** (`payment_ledger`, PK `transactionId`): descarta el mismo cargo aunque llegue con otro `webhook-id`.
   - **Dominio:** `Quote.applyPayment` es idempotente por `transactionId`, y `jobs.quote_id` es UNIQUE.
4. Los eventos se publican **después** del commit.

## Consecuencias

- Duplicados, pagos ajenos y eventos que no nos interesan responden 200, así Pey no reintenta sin fin. Solo la firma inválida (401), el contrato roto (400) y la falta de confirmación (503) devuelven error.
- La confirmación añade una llamada a Pey por pago. Es aceptable, porque es la diferencia entre «llegó un JSON» y «el dinero llegó».
- Probado: 3 entregas idénticas → 1 trabajo. Un reenvío con otro id → `duplicate`. `PENDING` → 503 y, después, `applied`.
