# 0001 · Caso de uso: cotización que arranca el trabajo

- Estado: aceptada · 2026-12-07

## Contexto

El reto pide elegir un caso y demostrar el recorrido completo con CoDi y la API de Pey. El pago
confirmado debe «arrancar un trabajo, activar un equipo o cambiar una experiencia en vivo».
Hay cinco opciones: QR a solicitud, pedidos por WhatsApp, cotización que arranca el trabajo,
anticipo que confirma una cita y cobro al entregar.

## Decisión

Elegimos **03 · Cotización que arranca el trabajo**, modelado de forma que también cubre el
**04** (el anticipo es un porcentaje configurable de la cotización) y el **05** (el saldo se cobra
al entregar, con una notificación CoDi al celular).

Un solo pago confirmado dispara los **tres** efectos que menciona el reto: el trabajo arranca
(cambio de estado), se activa una cuadrilla (el `Job` aparece en el tablero) y la pantalla del
cliente cambia en vivo (SSE).

La «Lealtad» y el «Cashless» del Modo Avanzado del portal de Pey **no tienen API pública**: el
OpenAPI 2026-10-20 solo expone CoDi QR/PN, cuentas bancarias, payment links y transacciones.
La lealtad la implementamos nosotros como un efecto más del pago confirmado (iteración 4).

## Consecuencias

- El dominio gira en torno a una máquina de estados con dos cobros (anticipo y saldo) y pagos parciales.
- La demo cuenta una historia cotidiana y accesible (plomería, electricidad, talleres) en lugar de un e-commerce genérico.
- Si Pey abre una API de lealtad, se agrega como un adaptador más detrás de un puerto.
