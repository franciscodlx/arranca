# 0014 · Cobro al entregar: la cuadrilla termina y el saldo se cobra solo

- Estado: aceptada · 2026-12-08

## Contexto

El caso 05 del reto es «cobro al entregar». Hasta la iteración 7, el saldo se cobraba solo si el
cliente entraba a su enlace y lo pedía. En la obra, quien sabe que el trabajo terminó es la
cuadrilla, y el cliente está ahí mismo con su celular.

## Decisión

- **«Terminamos: cobrar saldo»** en `/cuadrilla` (`POST /api/jobs/:id/complete`). `CompleteJob`:
  1. marca el trabajo como terminado, de forma idempotente en la base
     (`UPDATE … WHERE completed_at IS NULL`). Si nadie había confirmado «en camino», la
     confirmación queda con la misma hora, porque terminar implica haber llegado;
  2. publica `JobCompleted`;
  3. si hay saldo y la cotización tiene celular, emite la **solicitud CoDi del saldo** a ese celular
     con el mismo `RequestPayment` de siempre (y la cuenta CLABE del negocio si está activa).
- **El pago del saldo no tiene un camino especial.** Entra por webhook o conciliación a
  `PaymentApplier`, que liquida la cotización y pone el sello de lealtad una sola vez.
- **Solo se cobra al marcar como terminado.** Pulsar dos veces no manda dos solicitudes
  (`already-completed`).
- **Nunca se deshace el «terminado».** Si la solicitud falla (Pey caído, tope de cobros) o no hay
  celular, el trabajo queda terminado y la respuesta dice qué pasó (`failed`, `no-phone`,
  `nothing-due`). La cuadrilla le explica al cliente que pague desde su enlace.
- **El cliente lo ve en vivo.** La línea de avance suma «La cuadrilla va en camino» y «Trabajo
  terminado». Su sección de pago se reinicia cuando aparece un cobro nuevo, para que la solicitud
  del saldo se vea sin recargar.
- **Un solo anuncio por cambio** en la región viva del cliente: «todo pagado» y «ganaste un sello»
  llegan juntos, y dos anuncios seguidos hacían que el segundo tapara al primero.

## Consecuencias

- El recorrido completo de los casos 03, 04 y 05 ocurre sin que el cliente tenga que buscar nada:
  cotización → anticipo → cuadrilla avisada → en camino → terminado → saldo → liquidado + sello.
- La cuadrilla dispara un cobro real al cliente. Está protegida con el mismo token del negocio; en
  producción tendría su propio acceso.
