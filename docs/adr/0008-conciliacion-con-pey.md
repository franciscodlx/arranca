# 0008 · Conciliación con Pey como red de seguridad del webhook

- Estado: aceptada · 2026-12-08

## Contexto

El webhook es la vía rápida, pero puede no llegar. Pey no documenta su política de reintentos;
el contenedor puede estar reiniciando durante un deploy; el WAF de Cloudflare podría bloquear
la entrega; o el secreto pudo rotarse. En cualquiera de esos casos el cliente ya pagó, pero el
trabajo no arranca. En una demo eso es fatal, y en un negocio real es peor.

La API de Pey permite preguntar: `GET /transaction/{id}` para las notificaciones (sabemos su
`transactionId` desde que las creamos) y `GET /transaction/codi/qr/{IDC}` para los pagos de un QR.

## Decisión

- `PaymentApplier` es **el único camino al cumplimiento**. Lo usan el webhook y la conciliación, así que las tres barreras del ADR 0002 (libro por `transactionId`, trabajo único por cotización, máquina de estados) valen para ambos.
- `ReconcilePayments` revisa los cobros `PENDING` cuya vigencia, más un margen (`RECONCILE_GRACE_SECONDS`, 600 por defecto), no ha vencido. Pregunta a Pey y aplica lo que esté `PAID`, cada transacción en su propia `UnitOfWork`, releyendo el cobro dentro de ella. Corre:
  - cada `RECONCILE_INTERVAL_SECONDS` (30 por defecto, 0 lo apaga), sin corridas superpuestas;
  - con el botón «Conciliar ahora» del tablero (`POST /api/ops/reconcile`).
- Un fallo de Pey con un cobro se cuenta y se registra, pero no detiene la corrida.
- `GET /api/ops/payments` y el panel «Notificaciones del banco» muestran las últimas entregas del webhook (bandeja) y la última conciliación.

## Consecuencias

- El orden de llegada ya no importa: si gana la conciliación, el webhook tardío responde `duplicate`, y si gana el webhook, la conciliación ya no ve el cobro como pendiente.
- Costo: unas cuantas llamadas a Pey cada 30 s, solo mientras haya cobros vigentes. Si Pey devuelve `429 CALL_LIMIT_REACHED`, sube el intervalo.
- Limitación: un QR ya pagado deja de estar `PENDING`, así que un _segundo_ pago al mismo QR solo entra por webhook. Es aceptable porque cada cobro se emite por el monto exacto.
