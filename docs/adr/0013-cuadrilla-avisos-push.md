# 0013 · La cuadrilla se entera y confirma: Web Push y confirmación

- Estado: aceptada · 2026-12-08

## Contexto

El reto dice que un pago confirmado puede «activar un equipo». Hasta la iteración 6 la cuadrilla
solo aparecía en un tablero que alguien debía estar mirando. Del lado del cliente, «cuadrilla
asignada» no decía si de verdad alguien se había enterado.

## Decisión

- **Aviso Web Push** (Push API + service worker, VAPID RFC 8292, payload cifrado RFC 8291, librería
  `web-push`). Cuando se publica `JobDispatched`, después del commit, `CrewDispatch.notify` manda un
  aviso a los celulares suscritos a esa cuadrilla.
  - Va en segundo plano: no retrasa la respuesta al webhook de Pey y, si falla, no deshace ni el
    pago ni el trabajo.
  - `urgency: high` y TTL de 1 h. Un `tag` por trabajo evita avisos duplicados.
  - Las suscripciones que el servicio push da por muertas (404/410) se borran.
- **Solo servicios push conocidos.** El servidor le hace POST al `endpoint` que manda el navegador.
  Para no convertirlo en un proxy hacia direcciones internas (SSRF), se aceptan solo endpoints
  HTTPS, sin puerto, de FCM, Mozilla, Apple y Windows (`isAllowedPushEndpoint`).
- **Vista de cuadrilla** (`/cuadrilla`, con el token del negocio): elegir la cuadrilla (se recuerda
  en el celular), «Activar avisos en este celular» (el permiso se pide solo tras el gesto) y la
  lista de trabajos con **«Confirmar: vamos en camino»**.
  - La confirmación es idempotente en la base (`UPDATE … WHERE acknowledged_at IS NULL`) y publica
    `CrewAcknowledged`.
  - El cliente lo ve en vivo («La cuadrilla va en camino», anunciado) y el tablero también.
- **Mejora progresiva:** sin Push (o en iPhone sin instalar la app en la pantalla de inicio) la
  vista sigue en vivo por SSE mientras está abierta, y lo dice. El service worker no guarda caché:
  solo muestra el aviso y abre `/cuadrilla` al tocarlo. Un manifiesto (`start_url: /cuadrilla`)
  permite instalarla.
- **Llaves VAPID:** `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY` (y `VAPID_SUBJECT` opcional). En el
  simulador se generan efímeras; en `live` sin llaves los avisos quedan apagados sin romper nada.

## Consecuencias

- El aviso lleva el título del trabajo y el nombre del cliente, cifrados de extremo a extremo hasta
  el celular.
- La cuadrilla usa el mismo token que el negocio. Para un hackatón basta; en producción habría un
  acceso por cuadrilla.
- Las pruebas usan un doble de `PushSender`. El envío real a FCM, Apple o Mozilla se prueba a mano
  con un celular.
