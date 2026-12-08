# 0009 · Cotizar hablando: Claude con salida estructurada y el negocio siempre revisa

- Estado: aceptada · 2026-12-08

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
- **Claude con salidas estructuradas** (`output_config.format` con un esquema Zod, `messages.parse`):
  la respuesta ya llega validada. Usamos el modelo por defecto (`claude-opus-5-5`, configurable con
  `ANTHROPIC_MODEL`) con **esfuerzo `low`**, porque es una extracción corta y el negocio está
  esperando. El modelo de respaldo del servidor (`fallbacks: "default"`) cubre los rechazos de los
  clasificadores de seguridad.
- **La salida del modelo no es confiable:** `sanitize()` recorta textos, redondea montos a centavos,
  exige cantidades enteras, descarta conceptos vacíos y valida el celular (10 dígitos) y el anticipo
  (1–100). Las dudas llegan como `notes` y se muestran antes de crear.
- **Las instrucciones** prohíben inventar precios (un concepto sin precio va con 0 y una nota) y
  piden tratar el dictado como datos, nunca como instrucciones.
- **Lector por reglas como respaldo:** si Claude falla (red, 5xx, rechazo, formato), `DraftQuote` cae
  a `RuleQuoteDrafter`, un lector determinista sin red, y lo avisa en una nota. Con
  `QUOTE_AI=auto` (el valor por defecto), sin `ANTHROPIC_API_KEY` se usa solo el lector. Así el
  simulador, las pruebas y el CI nunca llaman a Claude y no cuestan nada.

## Consecuencias

- La demo no depende de la red: el peor caso es el lector por reglas, que entiende los dictados
  sencillos.
- Costo: unos centavos de dólar por borrador, y solo cuando el negocio pulsa «Armar cotización».
- Privacidad: con Claude activo, el texto dictado (que puede incluir el nombre y el celular del
  cliente) se envía a la API de Anthropic. Sin `ANTHROPIC_API_KEY` nada sale del servidor.
- `pnpm --filter @arranca/api draft:try "…"` prueba el borrador real con Claude. Cobra tokens.
