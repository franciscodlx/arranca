# 0016 · El token del negocio fuera de la URL y tope de intentos

- Estado: aceptada · 2026-12-08 (revisión de seguridad para la entrega)

## Contexto

`EventSource` no permite encabezados, así que desde la iteración 1 el SSE del tablero recibía el
token del negocio en la URL (`/api/board/stream?token=…`). Una URL puede quedar en registros de
proxies, en el historial del navegador o en herramientas de monitoreo. Además, nada limitaba los
intentos de adivinar el token.

## Decisión

- **`POST /api/board/session`** (con `Authorization: Bearer`) pone la cookie `arranca_board`:
  `HttpOnly`, `SameSite=Strict`, `Secure` detrás de HTTPS, `Path=/api/board` y 12 h de vida. Su valor
  es `HMAC-SHA256(token, "arranca-board-stream-v1")`: no es el token y cambia si el token cambia.
- **La cookie solo abre el stream.** El resto de la API del negocio exige el encabezado `Bearer`, así
  que la cookie no sirve para CSRF contra rutas que cambian datos. El token en la URL ya no se acepta.
- **El hook `useBoardStream`** abre la sesión y después conecta el `EventSource`. Lo usan el tablero,
  el presentador, la vista de cuadrilla y la bandeja de pedidos. `smoke:live` usa `fetch` con
  `Bearer`.
- **Tope de intentos fallidos:** 30 por IP cada 10 minutos, después 429 con `Retry-After`. Solo
  cuentan los intentos que traen credenciales: las pantallas públicas no bloquean a nadie.

## Consecuencias

- Después de 12 h el stream deja de reconectar y hay que recargar la página.
- El tope vive en memoria (una sola instancia), igual que el de pedidos (ADR 0015).
