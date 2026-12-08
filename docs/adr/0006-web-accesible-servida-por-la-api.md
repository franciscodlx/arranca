# 0006 · Web accesible servida por la misma API

- Estado: aceptada · 2026-12-07

## Contexto

El reto pide una experiencia «innovadora y accesible, fácil de manejar». Los usuarios son
oficios (plomería, electricidad, talleres) y sus clientes: gente que paga desde el celular, con
o sin experiencia digital, y quizá con lector de pantalla o baja visión.

## Decisión

- **React 19 + Vite**, sin enrutador externo: son tres pantallas, y la History API alcanza. La API compila la web y la sirve (un solo origen, un solo contenedor, CSP `default-src 'self'`).
- **Tiempo real con SSE** (`EventSource`), no WebSockets. El flujo va en un solo sentido (servidor → pantalla), atraviesa el túnel de Cloudflare y reconecta solo.
- **Accesibilidad como criterio de aceptación**, verificada por Playwright + axe (WCAG 2.2 AA) en modo claro y oscuro, en escritorio y celular:
  - Una sola región `aria-live="polite"` por página para anunciar «Pago recibido, tu trabajo arrancó».
  - Errores de formulario sincronizados con `:user-invalid` y `aria-invalid`/`aria-describedby`: solo aparecen después de interactuar.
  - Botón **Escuchar**, que lee el estado en voz alta (Web Speech API, es-MX). Sirve a quien no lee bien o no puede mirar la pantalla.
  - Objetivos táctiles de al menos 48 px; foco visible; `prefers-reduced-motion`; `forced-colors`; `light-dark()` con un respaldo por media query.
  - El estado nunca se comunica solo con color (las marcas ✓ llevan texto «completado» para lectores de pantalla).
- **Compartir sin fricción:** botón de WhatsApp (`wa.me`) con el mensaje listo y QR del enlace para mostrarlo en persona.

## Consecuencias

- Un solo artefacto que desplegar. La caché se separa así: assets con hash e inmutables, `index.html` con `no-cache`.
- Las animaciones no usan opacidad, para no bajar el contraste a medio camino (axe lo detectó en el tablero).
