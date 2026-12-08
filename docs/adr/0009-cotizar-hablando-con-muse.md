# 0009 · Cotizar hablando: Muse con salida estructurada y el negocio siempre revisa

- Estado: aceptada · 2026-12-08 (revisada el mismo día: Claude → Meta Muse)

## Contexto

Llenar la cotización concepto por concepto en el celular, a pie de obra, es el paso más lento del
recorrido. Un plomero lo diría en una frase: «cambiar calentador de 6 litros, 3200 más 800 de
instalación, para Lupita, anticipo del 50 %». Queremos que esa frase arme la cotización.

Riesgos: que la IA invente precios, que su respuesta no tenga el formato esperado, que el servicio
no responda en plena demo y que el dictado (datos del cliente) salga del servidor.

## Decisión

- **El dictado es una mejora progresiva.** La Web Speech API (`es-MX`) convierte voz en texto en el
  navegador. Si no está disponible, no aparece el micrófono y el texto se escribe a mano.
- **`POST /api/quotes/draft`** (solo el negocio) devuelve un **borrador** que llena el formulario. No
  crea nada: el negocio lo revisa, lo corrige y lo crea. Hay un humano en el circuito, porque el
  borrador se convierte en un cobro.
- **Meta Muse por la Meta Model API** (`POST https://api.meta.ai/v1/chat/completions`, compatible
  con OpenAI), con `fetch` nativo y sin SDK, igual que `ai/muse-mcp-agent`. Modelo `muse-spark-1.3`
  (`MUSE_MODEL`) con **`reasoning_effort: low`** (`MUSE_REASONING_EFFORT`): Muse siempre razona y su
  valor por defecto (`high`) retrasa la respuesta varios segundos mientras el negocio espera.
- **Salida estructurada con una función forzada:** el esquema Zod del borrador se convierte a JSON
  Schema (`z.toJSONSchema`) y se declara como la herramienta `armar_cotizacion` con
  `tool_choice` forzado. Los argumentos se validan con el mismo esquema Zod; si el modelo contesta
  en texto, se intenta leer el JSON del texto. Lo que no cumple el esquema no llega como borrador.
  Un rechazo (`refusal`) o un corte (`finish_reason: length`) también cuentan como fallo.
- **La salida del modelo no es confiable:** `sanitize()` recorta textos, redondea montos a centavos,
  exige cantidades enteras, descarta conceptos vacíos y valida el celular (10 dígitos) y el anticipo
  (1–100). Las dudas llegan como `notes` y se muestran antes de crear.
- **Las instrucciones** prohíben inventar precios (un concepto sin precio va con 0 y una nota) y
  piden tratar el dictado como datos, nunca como instrucciones.
- **Lector por reglas como respaldo:** si Muse falla (red, timeout de 20 s, HTTP no 2xx, rechazo, formato), `DraftQuote` cae
  a `RuleQuoteDrafter`, un lector determinista sin red, y lo avisa en una nota. Con
  `QUOTE_AI=auto` (el valor por defecto), sin `MUSE_API_KEY` se usa solo el lector. Así el
  simulador, las pruebas y el CI nunca llaman a Muse y no cuestan nada.
- **Por qué Muse y no Claude:** decisión del equipo para el hackatón. El puerto `QuoteDrafter`
  aísla al proveedor: cambiarlo es un adaptador nuevo en `infrastructure/ai` y una línea en `main`.

## Consecuencias

- La demo no depende de la red: el peor caso es el lector por reglas, que entiende los dictados
  sencillos.
- Costo: los tokens de Muse de un borrador, y solo cuando el negocio pulsa «Armar cotización».
- Privacidad: con Muse activo, el texto dictado (que puede incluir el nombre y el celular del
  cliente) se envía a la Meta Model API. Sin `MUSE_API_KEY` nada sale del servidor.
- `pnpm --filter @arranca/api draft:try "…"` prueba el borrador real con Muse (sin respaldo, para ver el error real). Consume tokens.
