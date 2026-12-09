# Arranca

> **El pago confirma, el trabajo arranca.**
> Hackatón México 2026 · CoDi + API de Pey · caso **03 «Cotización que arranca el trabajo»**
> (que también cubre el **04, anticipo**, y el **05, cobro al entregar**).

Un plomero, una electricista o un taller cotizan desde el celular. El cliente abre un enlace, ve
la cotización y paga el anticipo con **CoDi**: escanea un QR o recibe la solicitud de pago directo
en su app bancaria. Cuando el banco confirma, pasan tres cosas a la vez, sin que nadie toque nada:

1. **Arranca el trabajo:** la cotización pasa a «en curso».
2. **Se activa un equipo:** se asigna una cuadrilla, que aparece en el tablero en vivo.
3. **Cambia la experiencia en vivo:** la pantalla del cliente pasa a «tu trabajo ya arrancó».

Al entregar, el saldo se cobra con una notificación CoDi al celular, y la cotización queda liquidada.

Además:

- **Cotizar hablando:** el negocio dicta «cambiar calentador de 6 litros, 3200 más 800 de
  instalación» y Muse (Meta) arma los conceptos. El negocio revisa el borrador antes de crear.
  [ADR 0009](docs/adr/0009-cotizar-hablando-con-muse.md)
- **Cliente frecuente:** cada trabajo pagado suma un sello. Al juntar 5, el siguiente trabajo lleva
  10 % de descuento. El sello lo pone el pago confirmado y nunca se otorga dos veces.
  [ADR 0010](docs/adr/0010-lealtad-propia.md)
- **Cuenta CoDi del negocio:** en `/cuenta` el negocio registra su CLABE en Pey (con el dígito
  verificador validado). Cuando Banxico la activa, cada cobro CoDi llega directo a esa cuenta.
  [ADR 0012](docs/adr/0012-cuenta-codi-y-enlace-de-pago.md)
- **Enlace de pago de Pey:** un tercer botón, «Pagar con tarjeta u otro método», lleva al cliente a
  la página de pago de Pey y lo regresa a su pantalla. Usa el mismo camino de confirmación e
  idempotencia que CoDi.
- **La cuadrilla se entera y confirma:** al confirmarse el pago, llega un aviso push al celular de
  la cuadrilla. En `/cuadrilla` pulsan «Confirmar: vamos en camino» y el cliente lo ve en vivo.
  [ADR 0013](docs/adr/0013-cuadrilla-avisos-push.md)
- **Cobro al entregar sin que el cliente busque nada:** la cuadrilla pulsa «Terminamos: cobrar
  saldo» y al cliente le llega la solicitud CoDi del saldo a su celular. Al pagarla se liquida la
  cotización y se gana el sello. [ADR 0014](docs/adr/0014-cobro-al-entregar.md)
- **Pedidos por QR o WhatsApp:** el negocio imprime su QR de pedidos o comparte `/pedir` en
  WhatsApp. El cliente pide sin cuenta, el pedido aparece en vivo y «Armar cotización» lo convierte
  en conceptos con la IA. [ADR 0015](docs/adr/0015-pedidos-por-qr-y-whatsapp.md)
- **Modo presentador:** `/presentador` proyecta el recorrido, que se marca solo paso a paso, y mide
  **del pago al arranque**, lo cobrado y los cargos repetidos bloqueados. Incluye un QR para que el
  público lo siga desde su celular. Guion de 3 minutos en [`docs/GUION-DEMO.md`](docs/GUION-DEMO.md).
  [ADR 0011](docs/adr/0011-metricas-y-modo-presentador.md)

```
Negocio ──cotiza──▶ Enlace del cliente ──QR / notificación CoDi──▶ Banco
                                                                 │
          Tablero del equipo ◀──SSE── Arranca ◀──webhook firmado──┘ (Pey)
          Pantalla del cliente ◀─SSE─┘   │
                                         ├─ verifica la firma (Standard Webhooks)
                                         ├─ confirma la transacción en la API de Pey
                                         └─ cumple UNA sola vez (bandeja + libro + máquina de estados)
```

## Lo que pide el reto y dónde está

| Criterio                                       | Cómo lo resolvemos                                                                                                                                                                                                 |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Una pantalla, un cobro, una acción comprobable | Enlace del cliente → anticipo CoDi → trabajo y cuadrilla en el tablero (`pnpm demo` lo recorre completo).                                                                                                          |
| Confirmar el pago en el servidor               | Firma verificada sobre el cuerpo crudo y re-consulta de `GET /transaction/{id}` hasta ver `PAID`. Si aún no está, responde `503 Retry-After` y no cumple. [ADR 0002](docs/adr/0002-confirmacion-e-idempotencia.md) |
| No cumplir dos veces el mismo cargo            | Tres barreras en una transacción SQLite: `webhook-id` en la bandeja, `transactionId` como PK del libro y un trabajo por cotización. Probado con 3 entregas del mismo webhook y con reenvíos que traen otro id.     |
| Probar las notificaciones antes de la demo     | Simulador que firma igual que Pey y entrega al endpoint real. En producción, `pnpm` + el túnel del homelab con un cargo de $1. [ADR 0004](docs/adr/0004-simulador-de-pey.md)                                       |

## Empezar en 1 minuto (simulador, sin dinero real)

```bash
pnpm install
cp .env.example .env        # PEY_MODE=simulator por defecto
pnpm dev                    # API en http://localhost:7250
pnpm --filter @arranca/web dev   # web con recarga en http://localhost:7251
pnpm demo                   # recorrido completo por consola con eventos en vivo
```

Pantallas (token del negocio de desarrollo: `dev-admin-token-arranca`):

- **`/`**: el negocio cotiza (conceptos, anticipo 30/50/100 %) y comparte el enlace por WhatsApp o con un QR.
- **`/c/:id`**: el cliente paga con **QR CoDi** o **«Cóbrame en mi celular»**, y la pantalla cambia sola al confirmarse. Botón 🔊 para escuchar el estado.
- **`/tablero`**: el equipo ve los trabajos arrancar en vivo y la actividad del banco.

## Dónde van tus credenciales de Pey

En **`.env` en la raíz del repo**. Está en `.gitignore`, así que nunca entra en un commit.

| Variable             | De dónde sale                                                                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `PEY_API_KEY`        | portal.pey.mx → Desarrollador → API Keys.                                                                                                  |
| `PEY_WEBHOOK_SECRET` | Engrane de la API key → «URL del Webhook» → **Crear Secreto de Webhook**. Se muestra **una sola vez** (`whsec_…`): cópialo en ese momento. |
| `ADMIN_TOKEN`        | Lo generas tú: `openssl rand -base64 24`.                                                                                                  |
| `PEY_MODE`           | `simulator` (desarrollo) o `live` (cobros reales).                                                                                         |
| `MUSE_API_KEY`       | Opcional (cotizar hablando con Muse). dev.meta.ai → API keys. Sin ella, el dictado usa el lector por reglas.                               |

**URL del webhook en el portal:** `https://arranca.franciscodlx.dev/webhooks/pey` (túnel del
homelab nitro-lab). Pey permite un webhook por API key. Pasos completos en
[docs/DESPLIEGUE.md](docs/DESPLIEGUE.md).

En `live`, la app no arranca si falta `PEY_API_KEY`, si `PEY_WEBHOOK_SECRET` no empieza con
`whsec_` o si `ADMIN_TOKEN` tiene menos de 16 caracteres. Pey **no tiene sandbox**: prueba en
producción con montos de $1.

## API

| Método | Ruta                                 | Quién                 | Qué hace                                                                                |
| ------ | ------------------------------------ | --------------------- | --------------------------------------------------------------------------------------- |
| POST   | `/api/quotes`                        | negocio (Bearer)      | Crea la cotización y devuelve el enlace del cliente.                                    |
| POST   | `/api/quotes/draft`                  | negocio               | `{ "text": "…" }` → borrador para revisar (Muse o reglas) .                             |
| GET    | `/api/loyalty?phone=`                | negocio               | Tarjeta de sellos del cliente.                                                          |
| GET    | `/api/jobs`                          | negocio               | Trabajos arrancados.                                                                    |
| GET    | `/api/metrics`                       | negocio               | Pago → arranque (mediana, p95), cobrado, duplicados bloqueados.                         |
| GET    | `/api/crews`                         | negocio               | Cuadrillas y llave pública VAPID (null si no hay avisos).                               |
| POST   | `/api/crews/subscriptions`           | negocio               | `{ crew, subscription }`: este celular recibe los avisos.                               |
| POST   | `/api/orders`                        | público (tope por IP) | Pedido del cliente: `{ customerName, customerPhone, description }`.                     |
| GET    | `/api/orders`                        | negocio               | Pedidos sin cotizar.                                                                    |
| POST   | `/api/jobs/:id/complete`             | negocio               | Trabajo terminado: manda la solicitud del saldo al celular.                             |
| POST   | `/api/jobs/:id/ack`                  | negocio               | La cuadrilla confirma que va en camino (idempotente).                                   |
| GET    | `/api/settings/bank-account`         | negocio               | Cuenta CLABE del negocio y su estado CoDi en Banxico.                                   |
| POST   | `/api/settings/bank-account`         | negocio               | Registra la CLABE en Pey (`alias`, `holderName`, `clabe`, `entity`, `taxId?`).          |
| POST   | `/api/settings/bank-account/refresh` | negocio               | Pregunta a Pey por el estado del alta.                                                  |
| GET    | `/api/board/stream?token=`           | negocio               | SSE del tablero del equipo.                                                             |
| GET    | `/api/quotes/:id`                    | cliente (enlace)      | Vista de la cotización: lo que toca pagar, pagos, cuadrilla.                            |
| POST   | `/api/quotes/:id/payment-requests`   | cliente               | `{ "channel": "qr" }`, `{ "channel": "push", "phone": "…" }` o `{ "channel": "link" }`. |
| GET    | `/api/quotes/:id/stream`             | cliente               | SSE: la pantalla cambia sola cuando llega el pago.                                      |
| POST   | `/webhooks/pey`                      | Pey                   | Webhook firmado (Standard Webhooks).                                                    |
| GET    | `/api/ops/payments`                  | negocio               | Últimas entregas del webhook y última conciliación.                                     |
| POST   | `/api/ops/reconcile`                 | negocio               | Concilia ya: pregunta a Pey por los cobros pendientes.                                  |
| POST   | `/dev/pey/simulate`                  | solo en simulador     | «Paga» un cobro: `{ paymentRequestId, amount?, deliveries? }`.                          |
| GET    | `/healthz`                           | —                     | Estado y modo.                                                                          |

## Calidad

```bash
pnpm check            # tipos + lint (fronteras de capas) + prettier + pruebas unitarias/integración
pnpm smoke:live       # producción sin mover dinero: túnel, webhook, SSE, CSP y entregas recientes
pnpm e2e              # Playwright: recorrido real, validación y axe WCAG 2.2 AA (escritorio y celular, claro y oscuro)
pnpm --filter @arranca/api test:coverage
```

- **Arquitectura limpia** (dominio → aplicación → infraestructura/presentación → main), con fronteras
  verificadas por ESLint. Ver [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- **Husky:** `pre-commit` formatea lo que está en stage, `commit-msg` exige Conventional Commits y
  `pre-push` corre `pnpm check`.
- **ADRs** en [docs/adr](docs/adr).

## Roadmap por iteraciones

| #   | Iteración                       | Contenido                                                                                                                                                                                                                                                                                                           | Estado                               |
| --- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| 1   | Núcleo y cobro verificable      | Dominio (dinero en centavos, máquina de estados), casos de uso, adaptador de Pey (QR, notificación, confirmación), Standard Webhooks, simulador, SQLite, SSE, 59 pruebas. ADR 0001–0005.                                                                                                                            | ✅ hecha                             |
| 2   | Experiencia accesible y homelab | Web React (negocio, cliente con QR y «cóbrame en mi celular», tablero en vivo), lectura en voz alta, WhatsApp, Playwright + axe (22 E2E), imagen Docker y `deploy/deploy.sh` para nitro-lab. ADR 0006–0007.                                                                                                         | ✅ hecha                             |
| 3   | Dinero real, conciliación y CI  | Conciliación con Pey si el webhook se pierde (`GET /transaction`, `/transaction/codi/qr`), panel «Notificaciones del banco» y «Conciliar ahora», vigencia del cobro visible, `pnpm smoke:live` contra producción, stub de CI en `franciscodlx/ci-projects`. ADR 0008.                                               | ✅ hecha (falta el cargo real de $1) |
| 4   | IA: cotizar hablando y lealtad  | Dictado por voz (Web Speech, es-MX) → Muse (Meta Model API) con salida JSON Schema (`response_format`) arma el borrador, que el negocio revisa. Respaldo por reglas sin red. Tarjeta de sellos por celular: un sello por trabajo pagado y descuento en el siguiente. ADR 0009–0010.                                 | ✅ hecha                             |
| 5   | Pulido de demo                  | Modo presentador (`/presentador`): recorrido que se marca solo, QR para el público y Screen Wake Lock. Métricas desde los datos guardados: pago → arranque (con la precisión de segundos de Pey), cotización → arranque, cobrado y cargos repetidos bloqueados. Guion de 3 minutos con plan B. ADR 0011.            | ✅ hecha                             |
| 6   | Cuenta CoDi y enlace de pago    | Registro de la CLABE del negocio en Pey (`POST /bank-account`, dígito verificador, CLABE enmascarada) y su activación por `bank.account.updated`; los cobros CoDi usan su `bankAccountId`. Enlace de pago de Pey como tercer canal (`payment_link.status_updated`, conciliación con `GET /payment-link`). ADR 0012. | ✅ hecha                             |
| 7   | La cuadrilla se entera          | Aviso Web Push (VAPID) al celular de la cuadrilla cuando el pago arranca el trabajo, solo a servicios push conocidos (anti-SSRF). Vista `/cuadrilla` con «Confirmar: vamos en camino», que el cliente ve en vivo. Service worker y manifiesto. ADR 0013.                                                            | ✅ hecha                             |
| 8   | Cobro al entregar               | «Terminamos: cobrar saldo» en la vista de cuadrilla: trabajo terminado (idempotente) y solicitud CoDi del saldo al celular del cliente, que la ve en vivo; al pagar se liquida y se sella. Un solo anuncio por cambio en la pantalla del cliente. ADR 0014.                                                         | ✅ hecha                             |
| 9   | Pedidos por QR o WhatsApp       | Página pública `/pedir` (escrita o dictada) con campo trampa y tope por IP; bandeja en vivo del negocio, «Armar cotización» con la IA y el pedido ligado a su cotización; cartel imprimible con el QR de pedidos. Cubre los casos 01 y 02. ADR 0015.                                                                | ✅ hecha                             |
