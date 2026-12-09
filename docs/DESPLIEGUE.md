# Despliegue en el homelab (nitro-lab)

```
Cliente / Pey ──https──▶ Cloudflare (TLS, DNS) ──túnel nitro-lab──▶ cloudflared (host)
                                                        └──▶ 127.0.0.1:7250 → contenedor arranca → /data/arranca.db
```

Es el mismo patrón que match3: compose propio en `~/arranca` del servidor, que solo escucha en
`127.0.0.1:7250`. El túnel `nitro-lab` se administra en el **panel de Cloudflare**, no en
`infra/franciscodlx`.

## 1. Publicar la ruta en el túnel (una vez, en el panel)

Cloudflare → **Networks → Tunnels → nitro-lab → Routes → Add route → Published application**:

| Campo     | Valor                     |
| --------- | ------------------------- |
| Subdomain | `arranca`                 |
| Domain    | `franciscodlx.dev`        |
| Service   | `HTTP` · `localhost:7250` |

Debe quedar junto a `match3.franciscodlx.dev → http://localhost:8790`. Cloudflare crea solo el
CNAME y el certificado.

## 2. Desplegar en modo simulador (sin dinero real)

Desde tu Mac, conectado a la red donde se resuelve `nitro-lab`:

```bash
cd ~/Dev/hackathon/arranca
deploy/deploy.sh                 # o deploy/deploy.sh franciscodlx@<ip-de-nitro-lab>
```

El script hace esto:

1. Copia las fuentes a `~/arranca/src`.
2. La primera vez crea `~/arranca/.env` en modo simulador, con un `ADMIN_TOKEN` aleatorio.
3. Construye la imagen allá, levanta el contenedor y espera `/healthz`.

Para verlo: abre `https://arranca.franciscodlx.dev`. El token del negocio está en el servidor
(`grep ADMIN_TOKEN ~/arranca/.env`).

## 3. Registrar el webhook en Pey

portal.pey.mx → **Desarrollador** → engrane de la API key → **URL del Webhook**:

```
https://arranca.franciscodlx.dev/webhooks/pey
```

**Crear Secreto de Webhook** → copia el `whsec_…` en ese momento (Pey lo muestra una sola vez)
y pégalo en tu `.env` local como `PEY_WEBHOOK_SECRET`.

## 4. Pasar a dinero real

En tu `.env` local:

```dotenv
PEY_MODE=live
PEY_API_KEY=...                  # la que ya tienes
PEY_WEBHOOK_SECRET=whsec_...     # la del paso 3
ADMIN_TOKEN=...                  # openssl rand -base64 24
BUSINESS_NAME=Tu negocio
PEY_CONFIRM_TRANSACTIONS=true
```

```bash
deploy/deploy.sh --sync-env      # copia tu .env al servidor (permisos 600) y redepliega
```

En `live`, la app **no arranca** si falta la API key, si el secreto no empieza con `whsec_` o si
el token tiene menos de 16 caracteres. Revisa con
`ssh franciscodlx@nitro-lab 'cd ~/arranca && docker compose -f src/deploy/compose.yaml logs --tail 30 app'`.

## 4a. Registrar tu CLABE para recibir CoDi (si Pey responde «API key does not have CoDi enabled»)

Ese error significa que la API key no tiene una cuenta CoDi ligada. Regístrala desde la app:

1. Abre `https://arranca.franciscodlx.dev/cuenta` y entra con tu `ADMIN_TOKEN`.
2. Captura alias, titular, la **CLABE de tu banco** (debe tener CoDi) y si es empresa o persona.
3. Queda **Pendiente**: Pey la envía a Banxico. El alta tarda **hasta 5 días hábiles**.
4. Cuando quede activa, Pey manda `bank.account.updated` a tu mismo webhook y la pantalla dirá
   **Activa** (o pulsa «Revisar estado ahora»). Desde ese momento, cada QR y cada notificación
   cobran a esa cuenta.

Mientras tanto puedes probar el **enlace de pago** («Pagar con tarjeta u otro método»), si tu
cuenta de Pey tiene ese método habilitado. Usa el mismo webhook (`payment_link.status_updated`).

## 4c. Avisos push a la cuadrilla (opcional)

1. Genera las llaves una sola vez: `npx web-push generate-vapid-keys`.
2. Copia la pública y la privada a tu `.env` como `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY`, y
   redespliega con `deploy/deploy.sh --sync-env`. No las cambies después: invalidan las
   suscripciones de los celulares.
3. En el celular de la cuadrilla abre `https://arranca.franciscodlx.dev/cuadrilla`, entra con el
   token, elige la cuadrilla y pulsa **Activar avisos en este celular**. En iPhone, primero
   «Compartir → Agregar a inicio» y ábrela desde el ícono.

## 4b. Cotizar hablando con Muse (opcional)

Agrega `MUSE_API_KEY=...` (dev.meta.ai → API keys) a tu `.env` local y redepliega con `deploy/deploy.sh --sync-env`.
Sin la key, el dictado funciona igual con el lector por reglas. Antes, pruébala desde tu Mac:

```bash
pnpm --filter @arranca/api draft:try "cambiar calentador de 6 litros, 3200 más 800 de instalación"
```

## 5. Probar las notificaciones del banco antes de la demo

0. `pnpm smoke:live` desde tu Mac. Comprueba sin mover dinero que el webhook llega a la app a
   través de Cloudflare, que el SSE no se queda en un buffer y que la CSP está puesta.
1. Abre `/tablero` en una pestaña: ahí está el panel **Notificaciones del banco**.
2. Crea una cotización de **$2** con anticipo del 50 % y paga **$1** con el QR desde tu app bancaria.
3. Espera a que en el cliente aparezca «¡Tu trabajo arrancó!» y en el tablero la cuadrilla, con
   «Pago por QR → ✓ aplicado» en el panel.
4. En portal.pey.mx → engrane → **Webhook Logs** debe verse la entrega con respuesta `200 {"outcome":"applied"}`.
   Si Pey reintenta, las entregas siguientes deben responder `duplicate`.
5. Si el panel no muestra la entrega pero el banco sí cobró, pulsa **Conciliar ahora**. Si así
   arranca, el problema está en la entrega del webhook (tabla de abajo); el cobro está bien.
   La conciliación también corre sola cada 30 s (ADR 0008).

Diagnóstico rápido:

| Síntoma en Webhook Logs      | Causa probable                                                                                        |
| ---------------------------- | ----------------------------------------------------------------------------------------------------- |
| `401 INVALID_SIGNATURE`      | `PEY_WEBHOOK_SECRET` no corresponde al webhook actual (se rotó o se copió mal).                       |
| `503 unconfirmed`            | `GET /transaction/{id}` aún no da `PAID`. Pey reintenta y debería aplicarse.                          |
| `403` / página de Cloudflare | Bot Fight Mode o el WAF bloquea el POST de Pey. Agrega una regla _Skip_ para la ruta `/webhooks/pey`. |
| `200 unmatched`              | El pago no corresponde a ningún cobro de Arranca (por ejemplo, un QR creado en otro sistema).         |

Si al generar el cobro la app responde **424 `CODI_NOT_ENABLED`**, Pey contestó
`API key does not have CoDi enabled`: la cuenta o la API key aún no tienen CoDi habilitado en
portal.pey.mx. No es un problema de la app. Hasta que Pey lo active no se pueden crear QR ni
notificaciones al celular. (La app nunca responde 502/504, porque Cloudflare los reemplaza por su
página de error y se pierde el mensaje.)

## Operación

```bash
ssh franciscodlx@nitro-lab
cd ~/arranca
docker compose -f src/deploy/compose.yaml ps
docker compose -f src/deploy/compose.yaml logs -f app
docker compose -f src/deploy/compose.yaml down       # apagar (los datos quedan en el volumen arranca_data)
```

Respaldo de la base:

```bash
docker run --rm -v arranca_data:/data -v "$PWD":/out alpine cp /data/arranca.db /out/
```
