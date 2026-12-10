# Arranca

> **El pago confirma, el trabajo arranca.**
> Hackatón México 2026 · CoDi + API de Pey · cubre los **cinco casos** del reto «Negocios que cobran
> y entregan».

**En 30 segundos.** Un plomero, una electricista o un taller reciben pedidos por su QR o por
WhatsApp, cotizan dictando y cobran el anticipo con **CoDi**. Cuando el banco confirma el pago, sin
que nadie toque nada:

1. **arranca el trabajo,**
2. **se activa a la cuadrilla:** le llega un aviso push al celular y confirma que va en camino,
3. **cambia la pantalla del cliente en vivo:** «¡Tu trabajo arrancó!».

Al terminar, la cuadrilla pulsa un botón y al cliente le llega el cobro del saldo a su app del
banco. Todo con el pago **confirmado en el servidor** y **cumplido una sola vez**, aunque el banco
avise dos veces.

## El recorrido en capturas

|                1 · El cliente pide por el QR                 |                             2 · El negocio cotiza con IA                              |                 3 · Paga el anticipo con CoDi                 |                            4 · El trabajo arranca solo                            |
| :----------------------------------------------------------: | :-----------------------------------------------------------------------------------: | :-----------------------------------------------------------: | :-------------------------------------------------------------------------------: |
| ![Formulario público de pedidos](docs/capturas/01-pedir.png) | ![Pedido convertido en borrador de cotización](docs/capturas/02-negocio-borrador.png) | ![QR CoDi del anticipo](docs/capturas/03-cliente-qr-codi.png) | ![Pantalla del cliente: tu trabajo arrancó](docs/capturas/04-cliente-arranco.png) |

|                            5 · La cuadrilla confirma                            |                      6 · Modo presentador: del pago al arranque                       |
| :-----------------------------------------------------------------------------: | :-----------------------------------------------------------------------------------: |
| ![Vista de cuadrilla con el botón de confirmar](docs/capturas/05-cuadrilla.png) | ![Modo presentador con el recorrido y las métricas](docs/capturas/06-presentador.png) |

Las capturas se regeneran con `pnpm capturas` (Playwright contra el simulador).

## Los cinco casos del reto

| Caso                                     | Cómo lo resuelve Arranca                                                                                                                                             |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **01** Del QR a la solicitud de pago     | Cartel imprimible con el QR de `/pedir`. El pedido llega en vivo y se convierte en cotización con cobro CoDi. [ADR 0015](docs/adr/0015-pedidos-por-qr-y-whatsapp.md) |
| **02** Pedidos por WhatsApp              | El mismo `/pedir` compartido por WhatsApp. La cotización vuelve al cliente con «Enviar por WhatsApp». [ADR 0015](docs/adr/0015-pedidos-por-qr-y-whatsapp.md)         |
| **03** Cotización que arranca el trabajo | El anticipo confirmado arranca el trabajo, activa la cuadrilla y cambia la pantalla del cliente. [ADR 0001](docs/adr/0001-caso-de-uso-cotizacion-que-arranca.md)     |
| **04** Anticipo que confirma una cita    | Anticipo de 30, 50 o 100 %. La cuadrilla recibe el aviso y confirma que va en camino. [ADR 0013](docs/adr/0013-cuadrilla-avisos-push.md)                             |
| **05** Cobro al entregar                 | «Terminamos: cobrar saldo» manda la solicitud CoDi del saldo al celular del cliente. [ADR 0014](docs/adr/0014-cobro-al-entregar.md)                                  |

## Lo que lo hace distinto

- **Cotizar hablando** con Muse (Meta) y respaldo por reglas sin red: el negocio dicta y revisa. [ADR 0009](docs/adr/0009-cotizar-hablando-con-muse.md)
- **Tres barreras contra cumplir dos veces** y **conciliación** con la API de Pey si un webhook se pierde. [ADR 0002](docs/adr/0002-confirmacion-e-idempotencia.md) · [ADR 0008](docs/adr/0008-conciliacion-con-pey.md)
- **Cliente frecuente:** un sello por trabajo pagado y descuento en el siguiente. [ADR 0010](docs/adr/0010-lealtad-propia.md)
- **Cuenta CoDi del negocio** (registro de la CLABE en Pey) y **enlace de pago** como tercer canal. [ADR 0012](docs/adr/0012-cuenta-codi-y-enlace-de-pago.md)
- **Modo presentador** que mide del pago al arranque, con la precisión real que da Pey. [ADR 0011](docs/adr/0011-metricas-y-modo-presentador.md) · [Guion de 3 minutos](docs/GUION-DEMO.md) · [Pitch](docs/PITCH.md)
- **Accesible de verdad:** cada pantalla pasa axe WCAG 2.2 AA en escritorio y celular, claro y oscuro; lectura en voz alta y anuncios para lector de pantalla.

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
- **`/cuadrilla`**: la cuadrilla activa los avisos, confirma que va en camino y termina el trabajo.
- **`/presentador`**: el recorrido en vivo para proyectar en la demo.
- **`/cuenta`**: la cuenta CLABE del negocio y el cartel con el QR de pedidos.
- **`/pedir`**: el formulario público de pedidos (sin token).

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
| POST   | `/api/board/session`                 | negocio               | Cookie HttpOnly para abrir el SSE del tablero (el token nunca va en la URL).            |
| GET    | `/api/board/stream`                  | negocio               | SSE del tablero (cookie de sesión o Bearer).                                            |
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
pnpm capturas         # regenera docs/capturas
```

**Hoy:** 129 pruebas de API (unitarias e integración), 16 de web y 46 E2E con axe. `pnpm audit --prod`
sin vulnerabilidades conocidas.

- **Arquitectura limpia** (dominio → aplicación → infraestructura/presentación → main), con fronteras
  verificadas por ESLint. Ver [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- **Husky:** `pre-commit` formatea lo que está en stage, `commit-msg` exige Conventional Commits y
  `pre-push` corre `pnpm check`.
- **ADRs** en [docs/adr](docs/adr).
- **Seguridad:** firma Standard Webhooks sobre el cuerpo crudo y confirmación con Pey; tokens y
  firmas comparados en tiempo constante; el token del negocio nunca viaja en la URL (el SSE usa una
  cookie HttpOnly derivada); tope de intentos fallidos y de pedidos públicos por IP; CSP estricta;
  la CLABE se guarda enmascarada; los avisos push solo van a servicios push conocidos (anti-SSRF).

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
| 10  | Pulido para la entrega          | Revisión de seguridad: el token del negocio fuera de la URL (cookie HttpOnly del SSE) y tope de intentos fallidos; `pnpm audit` limpio. Capturas reales generadas con Playwright (`pnpm capturas`) y README para el jurado con los cinco casos del reto. ADR 0016.                                                  | ✅ hecha                             |
