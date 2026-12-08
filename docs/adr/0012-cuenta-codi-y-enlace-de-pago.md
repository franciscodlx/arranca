# 0012 · Cuenta CLABE del negocio para CoDi y enlace de pago de Pey

- Estado: aceptada · 2026-12-08

## Contexto

En producción, Pey rechaza los QR y las notificaciones con `400 INVALID_STATE «API key does not have
CoDi enabled»`. Según su API, cada cobro CoDi va a la cuenta indicada en `bankAccountId` o, si se
omite, a la cuenta CoDi ligada a la API key. Si la key no tiene una cuenta ligada, no hay a dónde
cobrar. La propia API permite registrar la CLABE del negocio (`POST /bank-account`). Pey la da de
alta en Banxico en hasta 5 días hábiles y avisa con el webhook `bank.account.updated` cuando queda
`ACTIVE`.

Pey también ofrece **enlaces de pago** (`POST /payment-link/create`): una página de Pey donde el
cliente paga con los métodos de la cuenta (el ejemplo de su documentación es con tarjeta). Llega con
su propio webhook, `payment_link.status_updated`, que puede traer varias transacciones.

## Decisión

- **Cuenta del negocio** (`/cuenta`, solo el negocio): se capturan alias, titular, CLABE, tipo
  (empresa o persona) y RFC opcional. La CLABE se valida antes de llamar a Pey (dígito verificador
  3-7-1, módulo 10, en el dominio y también en el navegador para dar aviso inmediato). Solo se
  guarda **enmascarada** (`•••• 7899`) junto con el banco: la CLABE completa vive en Pey.
  - El estado (`PENDING`, `PROCESSING`, `ACTIVE`, `ERROR`) se actualiza por el webhook
    (confirmado con `GET /bank-account/{id}` si `PEY_CONFIRM_TRANSACTIONS=true`) o con el botón
    «Revisar estado ahora», porque Pey solo manda webhook al pasar a `ACTIVE`.
  - Al quedar `ACTIVE`, `RequestPayment` manda su `bankAccountId` en cada QR y notificación.
    Mientras tanto se omite y Pey usa la cuenta de la key, si existe.
  - El evento `CodiAccountActivated` (sin cotización) avisa al tablero.
- **Enlace de pago** como tercer canal (`PAYMENT_LINK`): «Pagar con tarjeta u otro método» crea un
  enlace por cobro (sin propina ni pagos parciales), con `clientReferenceId` igual al id del cobro y
  la misma metadata que los cobros CoDi. El cliente se va a la página de Pey y vuelve a
  `/c/:id?pago=enviado`.
  - El webhook pasa por la misma ruta: firma, bandeja de entrada, confirmación con
    `GET /transaction/{id}` (que reconoce `PAYMENT_LINK`) y `PaymentApplier`. Cada transacción del
    enlace entra al libro por su `transactionId`, así que un reenvío no cumple dos veces.
  - Se usa `amountBreakdown.base`, lo que recibe el negocio, sin propina ni comisión.
  - La conciliación pregunta con `GET /payment-link/{id}`, que trae sus transacciones.
- **Simulador:** registra cuentas (`PENDING`), las activa con `POST /dev/pey/bank-account/:id/activate`
  (que manda el webhook firmado) y sirve una página de pago propia en `/dev/pey/enlace/:id` (HTML sin
  scripts, compatible con la CSP) que paga y redirige como lo haría Pey.

## Consecuencias

- Registrar la cuenta puede ser lo que desbloquee CoDi en producción, pero tarda hasta 5 días
  hábiles: hay que hacerlo cuanto antes.
- El enlace de pago depende de los métodos que Pey tenga habilitados para la cuenta. Si incluye
  tarjeta, es un plan B real para la demo mientras CoDi se activa.
- Se suma el índice único `payment_requests.payment_link_id` y la tabla `business_account`, de una
  sola fila (migración 4).
- Lo que el negocio ve como CLABE es la versión enmascarada; para cambiar de cuenta hay que
  registrar otra (fuera del alcance del hackatón).
