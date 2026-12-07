# 0004 · Simulador de Pey que firma de verdad

- Estado: aceptada · 2026-12-07

## Contexto

Pey **no tiene sandbox**: su recomendación es probar en producción con montos pequeños. Para
desarrollar, correr pruebas automatizadas (unitarias y Playwright) y ensayar la demo, necesitamos
cobros y confirmaciones sin dinero real.

## Decisión

Agregamos `PeySimulator`, que implementa el mismo puerto `PaymentGateway` que `PeyHttpGateway`.
Al «pagar» construye el payload con la forma documentada (`codi.qr|pn.payment_received`), lo
**firma con Standard Webhooks** usando el mismo secreto y lo entrega por HTTP al endpoint
`/webhooks/pey` de la app. También responde `getTransaction` como `PAID`.

La ruta `/dev/pey/simulate` solo existe con `PEY_MODE=simulator`.

## Consecuencias

- El simulador ejercita sin atajos el camino de producción: firma, bandeja, confirmación, libro y SSE.
- Puede «pagar» varias veces la misma entrega (`deliveries`) para demostrar la deduplicación.
- No sustituye la prueba real: antes de la demo hay que hacer un cargo de $1 en `live` (iteración 3).
