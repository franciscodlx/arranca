# 0011 · Métricas del recorrido y modo presentador

- Estado: aceptada · 2026-12-08

## Contexto

En la demo hay tres minutos para demostrar que un pago CoDi arranca un trabajo. El jurado tiene que
ver el recorrido completo en una pantalla y creerle a los números. Además queremos medir lo que
importa: cuánto tarda Arranca en reaccionar al pago y cuánto tarda el ciclo comercial completo.

## Decisión

- **Las métricas salen de los datos guardados, no de analítica externa.** Cada trabajo guarda la
  hora del banco del pago que lo arrancó (`paid_at`), cuándo se creó la cotización (`quoted_at`) y
  por dónde llegó el pago (`via`: `webhook` o `conciliacion`). `GET /api/metrics` (solo el
  negocio) calcula con funciones puras del dominio (`summarizeJobs`): mediana y p95 de pago →
  arranque y de cotización → arranque, trabajos, cobrado (suma del libro de cargos) y cargos
  repetidos bloqueados. Sobreviven a un reinicio y no salen datos del servidor.
- **Cargos repetidos bloqueados** = reenvíos del mismo webhook-id (`webhook_inbox.redeliveries`)
  - entregas distintas del mismo cargo (`outcome = duplicate`). Es la prueba visible de la
    idempotencia (ADR 0002).
- **Precisión honesta:** Pey manda `datePaid` en segundos. Pago → arranque se mide contra esa hora
  (nunca negativo), así que lleva hasta 1 s de más. La web la muestra como «menos de 1 s» o en
  segundos enteros, nunca con decimales. Cotización → arranque usa solo nuestro reloj.
- **Eventos nuevos** `QuoteCreated` y `PaymentRequested`, publicados después del commit como los
  demás. `JobDispatched` lleva `paymentToStartMs` y `via`. Así el presentador avanza paso a paso
  sin consultar nada.
- **Modo presentador** (`/presentador`, solo el negocio): el número grande «Del pago al arranque»,
  las métricas y un recorrido de cinco pasos que se marcan solos con el SSE del tablero, cada uno
  con hora y «+N s» desde el anterior. El reductor del recorrido (`lib/journey.ts`) es puro y
  tiene pruebas.
  - `?cotizacion=<id>` **fija** la pantalla a una cotización: ignora las demás (el público puede
    estar creando cobros) y, al recargar, retoma lo que ya pasó desde `GET /api/quotes/:id`. Lo
    retomado sin hora exacta no muestra «+N s».
  - Un QR con el enlace del cliente deja que el público siga el recorrido en su celular.
  - _Screen Wake Lock_ mantiene encendido el proyector, como mejora progresiva.
  - Solo se anuncian (región viva única) los eventos del recorrido en pantalla.
- **Guion** de tres minutos con plan B en [`docs/GUION-DEMO.md`](../GUION-DEMO.md).

## Consecuencias

- Los trabajos anteriores a la migración 3 no tienen `paid_at`: cuentan como trabajos pero no como
  muestras de latencia.
- El QR del presentador muestra un enlace de cliente en público. Es una cotización de demo; en un
  negocio real no se proyectaría.
- Medir la latencia del banco a Pey (antes de que Pey nos avise) no es posible con lo que expone su
  API; lo que medimos empieza en la hora de pago que reporta Pey.
