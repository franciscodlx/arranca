# 0005 · Verificación Standard Webhooks implementada en casa

- Estado: aceptada · 2026-12-07

## Contexto

Pey firma con Standard Webhooks y recomienda los SDK oficiales. El algoritmo es pequeño:
`v1,base64(HMAC-SHA256(base64decode(secret sin "whsec_"), "{id}.{timestamp}.{body}"))`.

## Decisión

Lo implementamos en `StandardWebhooks` (unas 50 líneas, con `node:crypto`):

- `sign` y `verify` simétricos, para que el simulador y la verificación compartan el código.
- Comparación en tiempo constante (`timingSafeEqual`).
- Varias firmas en el encabezado, separadas por espacio, para soportar la rotación de secretos.
- Tolerancia de ±5 minutos (anti-replay), igual que el SDK.
- Validado con el **vector oficial de la especificación** (`test/unit/infrastructure/standard-webhooks.test.ts`).

## Consecuencias

- Sin dependencias extra y con control total del error que se reporta (401 con el motivo en el log).
- Si Pey cambiara de esquema, el vector de prueba lo detecta y el puerto `NotificationReader` aísla el cambio.
