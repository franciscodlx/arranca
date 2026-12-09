# CLAUDE.md — Arranca

Hackatón México 2026: cotización → anticipo CoDi (API de Pey) → trabajo arrancado, cuadrilla
activada y pantalla del cliente en vivo. Guía de usuario: `README.md`. Arquitectura:
`docs/ARCHITECTURE.md`. Decisiones: `docs/adr/`.

## Reglas

- **Nunca `git commit` ni `git push`**: el usuario hace los commits. Al cerrar cada iteración, entrega el mensaje (Conventional Commits, en español) y cómo probar.
- **Secretos:** `.env` en la raíz (`PEY_API_KEY`, `PEY_WEBHOOK_SECRET`, `ADMIN_TOKEN`). No lo leas ni imprimas valores; si necesitas comprobarlo, revisa solo que exista o su longitud.
- **Dinero real:** `PEY_MODE=live` cobra de verdad (Pey no tiene sandbox). No ejecutes cobros live sin que el usuario lo pida. Para todo lo demás usa el simulador.
- **Capas:** domain ← application ← (infrastructure | presentation) ← main. ESLint lo hace cumplir; no lo desactives.
- **Dinero en centavos** (`Money`) dentro del dominio. A pesos con decimales solo en los bordes (Pey, HTTP).
- **Idempotencia** (ADR 0002/0008): cualquier efecto nuevo de un pago va en `PaymentApplier` (lo usan el webhook y la conciliación), dentro de la `UnitOfWork`, y se publica después del commit.
- **IA (ADR 0009):** el borrador de Muse (Meta Model API) nunca crea nada; todo pasa por `sanitize()` y el negocio revisa. Pruebas, E2E y CI usan `QUOTE_AI=reglas` (sin red ni costo); para Muse en pruebas, inyecta un doble (`overrides.drafter` o `fetch`). `draft:try` cobra tokens: no lo corras sin que el usuario lo pida.
- **Lealtad (ADR 0010):** el sello va en `PaymentApplier` (en `QuoteFullyPaid`), nunca en otro lado.
- **Cuenta CoDi y enlace (ADR 0012):** la CLABE completa nunca se guarda ni se devuelve (solo `clabeMasked`). Todo pago nuevo, también los del enlace, pasa por `PaymentApplier` con su `transactionId`. Registrar una cuenta en `live` es una acción real en Pey/Banxico: no lo hagas sin que el usuario lo pida.
- **Cuadrilla (ADR 0013):** los avisos push salen de un oyente de `JobDispatched` (después del commit) y nunca lanzan. Solo se aceptan endpoints de servicios push conocidos (`isAllowedPushEndpoint`, anti-SSRF). En pruebas usa `overrides.push` con un doble; no mandes pushes reales.
- **Cobro al entregar (ADR 0014):** `CompleteJob` marca terminado una sola vez y solo entonces pide el saldo con `RequestPayment`; el pago del saldo entra por `PaymentApplier` como cualquier otro. La pantalla del cliente anuncia cada cambio en un solo mensaje.
- **Pedidos (ADR 0015):** `/pedir` y `POST /api/orders` son públicos: conserva la validación, el campo trampa `website` y el tope por IP. El pedido se liga a su cotización dentro de la `UnitOfWork` de `CreateQuote`.
- **Acceso (ADR 0016):** el token del negocio nunca va en la URL. El SSE del tablero usa `useBoardStream` (cookie de `POST /api/board/session`); el resto de la API exige `Bearer`. Si cambias pantallas, regenera las capturas con `pnpm capturas`.
- **Métricas (ADR 0011):** salen de los datos guardados (`summarizeJobs`, `GET /api/metrics`), nunca de analítica externa. Pey manda `datePaid` en segundos: la latencia pago → arranque se muestra con `formatBankLatency` (sin decimales). Guion de la demo: `docs/GUION-DEMO.md`.
- **Producción:** `pnpm smoke:live` es de solo lectura y se puede correr. Para consultar la base de nitro-lab, envía un script a `docker compose exec -T app node -` y saca solo conteos y estados, nunca datos de clientes.

## Comandos (desde la raíz)

- `pnpm dev` (API, puerto 7250) · `pnpm --filter @arranca/web dev` (web, 7251) · `pnpm demo` · `pnpm check` · `pnpm e2e` (Playwright en 7259, levanta su propio servidor).
- Despliegue: `deploy/deploy.sh [--sync-env]` → nitro-lab (`docs/DESPLIEGUE.md`). No lo ejecutes sin que el usuario lo pida.
- `pnpm --filter @arranca/api test:coverage`.

## Contexto

- Docs de Pey: https://docs.pey.mx (OpenAPI en /openapi.json). Webhooks: Standard Webhooks, encabezados `webhook-id`, `webhook-timestamp` y `webhook-signature`.
- Web (`apps/web`): accesibilidad verificada por axe en E2E. No metas animaciones de opacidad sobre texto ni regiones aria-live por componente (hay un anunciador único en `lib/announcer.ts`).
- better-sqlite3 está fijado en 12.4.1: la 13.x truena (SIGSEGV) con Node 22.12 en macOS.
