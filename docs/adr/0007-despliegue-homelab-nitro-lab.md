# 0007 · Despliegue en el homelab nitro-lab detrás de su Cloudflare Tunnel

- Estado: aceptada · 2026-12-07

## Contexto

Pey necesita una URL HTTPS pública y estable para los webhooks (uno por API key). El homelab
`nitro-lab` ya publica match3 con su propio túnel (cloudflared en el host), administrado desde
el panel de Cloudflare.

## Decisión

- Imagen Docker multi-etapa (`node:22-bookworm-slim`). better-sqlite3 se compila en etapas con toolchain; la final no lleva compiladores y corre como `node` con `HEALTHCHECK`.
- Compose `arranca` en `~/arranca`, publicado solo en `127.0.0.1:7250`, con un volumen `arranca_data` para SQLite.
- Ruta del túnel `arranca.franciscodlx.dev → http://localhost:7250`, creada en el panel como la de match3.
- `deploy/deploy.sh` (patrón de match3): tar por SSH, build en el servidor, espera de `/healthz`. Los secretos viven solo en `~/arranca/.env` (`--sync-env` los copia con permisos 600).

## Consecuencias

- No se abre ningún puerto a la red de la casa; TLS y DNS los pone Cloudflare.
- El túnel sigue fuera de `infra/franciscodlx` (deuda que ya existía con match3: importarlo a OpenTofu).
- SSE a través del túnel: latido cada 25 s (por debajo de los 100 s de inactividad de Cloudflare) y `X-Accel-Buffering: no`.
