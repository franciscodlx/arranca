# 0015 · Pedidos por QR o WhatsApp

- Estado: aceptada · 2026-12-08

## Contexto

Los casos 01 («Del QR a la solicitud de pago») y 02 («Pedidos por WhatsApp») empiezan antes de la
cotización: el cliente todavía no tiene un enlace, solo el QR del negocio en su camioneta o un
mensaje por WhatsApp. Integrar la API de WhatsApp Business exige una cuenta verificada de Meta, que
no es viable en el hackatón. El patrón que ya usan los negocios pequeños es «mándame un mensaje y
te cotizo».

## Decisión

- **Página pública `/pedir`**, la misma para el QR impreso y para el enlace que el negocio comparte
  en WhatsApp. El cliente deja nombre, WhatsApp y qué necesita (escrito o dictado), sin cuenta.
  Opcionalmente, un botón abre un chat de WhatsApp con el negocio (`BUSINESS_WHATSAPP`, por
  `wa.me`).
- **Defensas del formulario público:** validación (nombre, celular de 10 dígitos, descripción de 5
  a 1000 caracteres), un **campo trampa** invisible que, si viene lleno, descarta el pedido (bots) y
  un **tope por IP** en memoria (`ORDERS_PER_IP`, 5 cada 10 minutos, 429 con `Retry-After`).
  Detrás de Cloudflare, `trust proxy` da la IP real.
- **Bandeja en vivo del negocio:** el evento `OrderPlaced` (sin cotización) llega por el SSE del
  tablero. «Armar cotización» llena el formulario con el cliente del pedido y pasa la descripción
  por el mismo `DraftQuote` del dictado (Muse o lector por reglas). El negocio revisa y crea.
- **El pedido se liga a su cotización** (`orderId`) dentro de la misma transacción y sale de la
  bandeja. La cotización se manda con el botón «Enviar por WhatsApp» que ya existía, dirigido al
  número del pedido.
- **Cartel imprimible** con el QR de `/pedir` en «Cuenta». Una hoja de estilos de impresión deja
  solo el cartel.
- Con un token inválido, la bandeja no se muestra. El rechazo sigue ocurriendo al crear la
  cotización, como en el resto del formulario.

## Consecuencias

- Los cinco casos del reto quedan cubiertos con el mismo motor: 01 y 02 (`/pedir`), 03
  (cotización), 04 (anticipo) y 05 (cobro al entregar).
- El tope por IP vive en memoria: se reinicia con el proceso y no sirve con varias instancias
  (aquí hay una).
- El celular del cliente queda guardado en el pedido; lo ve solo el negocio con su token.
