# 0010 · Lealtad propia: un sello por trabajo pagado, descuento en el siguiente

- Estado: aceptada · 2026-12-08

## Contexto

En el portal de Pey activamos el «Modo Avanzado», con Lealtad y Cashless, pero esas funciones no
tienen API pública. El reto pide que un pago confirmado «cambie una experiencia en vivo», y un
cliente que vuelve es el mejor negocio para un oficio.

## Decisión

- **Tarjeta de sellos propia** (`LoyaltyCard` en el dominio), identificada por el celular del cliente
  (sus 10 dígitos). Cada `LOYALTY_GOAL` trabajos pagados (5 por defecto) desbloquean un descuento de
  `LOYALTY_REWARD_PERCENT` (10 % por defecto) en el siguiente.
- **El sello lo pone el pago, no una persona.** Va en `PaymentApplier` cuando ocurre
  `QuoteFullyPaid`, dentro de la misma `UnitOfWork`. Así hereda las garantías del ADR 0002/0008: un
  webhook repetido, la conciliación o ambos nunca sellan dos veces. Además `stamp(quoteId)` es
  idempotente. El evento `LoyaltyStampEarned` se publica después del commit y actualiza en vivo al
  cliente y al tablero.
- **El canje se hace al cotizar** (`redeemReward: true`). En la misma transacción se marca la
  recompensa como usada y se crea la cotización con `discountPercent`. El descuento se aplica sobre
  el subtotal y el anticipo se calcula sobre el total con descuento. Las cotizaciones viejas, sin
  `discountPercent`, se leen con 0.
- Sin celular no hay tarjeta. El cliente ve la suya en su enlace y el negocio la consulta al
  capturar el celular (`GET /api/loyalty?phone=`).

## Consecuencias

- Si Pey publica una API de Lealtad, se cambia el adaptador y no el recorrido: el sello sigue
  naciendo del pago confirmado.
- El celular funciona como identidad, así que dos personas que comparten número comparten tarjeta.
  Es aceptable para un negocio de barrio.
- Cashless queda fuera, porque sin API no hay recorrido que demostrar.
