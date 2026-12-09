# Guion de demo · 3 minutos

**Idea que debe quedar:** _el pago confirma, el trabajo arranca_. Un cobro CoDi real dispara tres
cosas a la vez (el trabajo, la cuadrilla y la pantalla del cliente) y no se cumple dos veces.

## Antes de subir (10 minutos antes)

| Qué                                                                       | Cómo                                                                                           |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Producción responde, el SSE no se queda en buffer y el webhook llega      | `pnpm smoke:live` → todo en ✓                                                                  |
| Notificaciones del banco probadas con dinero real                         | Un cargo de $1 ([DESPLIEGUE §5](DESPLIEGUE.md)); en el tablero, «Pago por QR → ✓ aplicado»     |
| Muse responde (si no, el lector por reglas toma su lugar solo)            | `pnpm --filter @arranca/api draft:try "pintar recámara 1800"` (consume tokens)                 |
| Tres pantallas abiertas                                                   | Proyector: `/presentador` · tu celular: `/` (negocio) · celular del «cliente»: su app bancaria |
| La pantalla del proyector no se apaga                                     | El presentador pide _Screen Wake Lock_; dice «La pantalla se mantiene encendida»               |
| Cotización de prueba de **$2 con 50 % de anticipo** (el cargo real es $1) | Se crea en vivo; no la prepares antes                                                          |

## El recorrido

| Tiempo    | Qué haces                                                                                                                                                                 | Qué ve el público                                                                                                                   | Qué dices                                                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 0:00–0:25 | Nada: el proyector muestra el presentador vacío.                                                                                                                          | «Del pago al trabajo, en vivo», cinco pasos pendientes.                                                                             | «Un plomero cotiza, el cliente dice que sí… y luego nadie sabe cuándo pagó ni cuándo arrancar. Con CoDi eso puede ser instantáneo.» |
| 0:25–0:55 | En el celular del negocio, **🎤 Dictar**: «cambiar llave de paso, un peso más un peso de mano de obra, anticipo del 50 %». **✨ Armar cotización** → revisar → **Crear**. | El paso 1 se marca solo; aparece el QR «Síguelo desde tu celular».                                                                  | «Lo dicté; Muse armó los conceptos y yo los revisé. La IA propone, el negocio decide.»                                              |
| 0:55–1:10 | **Proyectar recorrido** (fija la pantalla a esta cotización). Invita al público a escanear el QR del proyector.                                                           | Los celulares del público abren la pantalla del cliente.                                                                            | «Ustedes ahora ven lo mismo que el cliente.»                                                                                        |
| 1:10–1:40 | En la pantalla del cliente: **Pagar con QR CoDi** (o «cóbrame en mi celular»). Pagar $1 desde la app bancaria.                                                            | Paso 2 (cobro enviado, con la vigencia), luego paso 3 cuando cobra el banco.                                                        | «Esto es dinero real, sin tarjeta y sin comisión para el cliente. El banco avisa a Pey y Pey nos avisa a nosotros.»                 |
| 1:40–2:10 | Nada: esperar.                                                                                                                                                            | Paso 4 «Cuadrilla … activada», el número grande «Del pago al arranque», los celulares del público cambian a «¡Tu trabajo arrancó!». | «Nadie tocó nada: el pago confirmado arrancó el trabajo, activó la cuadrilla y cambió la pantalla del cliente.»                     |
| 2:10–2:35 | Señalar **Cargos repetidos bloqueados**.                                                                                                                                  | El contador (Pey reintenta los webhooks).                                                                                           | «Verificamos la firma, confirmamos el cargo con la API de Pey y cumplimos una sola vez, aunque el aviso llegue dos veces.»          |
| 2:35–3:00 | Cerrar con las métricas.                                                                                                                                                  | Trabajos arrancados, cobrado con CoDi, cotización → arranque.                                                                       | «De la cotización al trabajo en minutos, no en días. Accesible, probado con lector de pantalla, y desplegado en nuestro homelab.»   |

**Si tienes un segundo celular como cuadrilla** (con avisos activados): en 1:40–2:10 le llega la
notificación «Nuevo trabajo». Tócala, pulsa **Confirmar: vamos en camino** y los celulares del
público cambian a «La cuadrilla va en camino». Es el cierre más fuerte: el pago activó a un equipo
de verdad.

**Opcional si sobra tiempo:** en el celular de la cuadrilla, **Terminamos: cobrar saldo**. Al
cliente le llega la solicitud del saldo ($1) a su app del banco. Al pagarla, se marca el paso 5, se
liquida la cotización y gana un sello de cliente frecuente. Para esto la cotización necesita el
celular del cliente.

## Apertura alternativa: el pedido llega del público (casos 01 y 02)

En lugar de dictar la cotización en 0:25–0:55, proyecta el **cartel del QR de pedidos** (en
«Cuenta») y pide a alguien del público que lo escanee y escriba qué necesita. El pedido aparece en
vivo en «Cotizar». Pulsa **Armar cotización para…**, revisa los precios y créala. «Enviar por
WhatsApp» le manda la cotización a su número. De ahí sigue el recorrido igual. Pide que
escriban un precio (p. ej. «destapar coladera $1») para que el borrador salga con monto.

## Si algo falla en vivo

| Síntoma                                                  | Qué hacer sin detener la demo                                                                                                                               |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Muse tarda o falla                                       | Nada: a los 20 s el lector por reglas arma el borrador y avisa con una nota. O escribe los conceptos a mano.                                                |
| El banco cobró pero el paso 3 no llega (webhook perdido) | En `/tablero`, **Conciliar ahora**: pregunta a Pey y aplica el pago. El paso 4 dirá «(por conciliación)». Lo hace solo cada 30 s.                           |
| El banco o la red de la sala no responden                | Plan B: la misma demo en el simulador (`pnpm dev` + `pnpm --filter @arranca/web dev`, botón «Simular pago del banco (demo)»). Dilo: «esto es el simulador». |
| Alguien del público pulsa «Pagar» en su celular          | No pasa nada grave: cada cobro es por el anticipo de esta cotización y hay un tope de 10 cobros por cotización.                                             |
| CoDi aún no está activo en la cuenta                     | Cobra con **Pagar con tarjeta u otro método** (enlace de Pey): el recorrido y las métricas son los mismos.                                                  |
| Se recargó el proyector                                  | Vuelve a abrir `/presentador?cotizacion=<id>`: retoma los pasos que ya ocurrieron.                                                                          |

## Por qué el número grande dice «menos de 1 s»

Pey manda la hora del pago (`datePaid`) en **segundos**, sin milisegundos. «Del pago al arranque»
se mide contra esa hora, así que puede llevar hasta un segundo de más: por eso no mostramos
decimales que no existen. Ver [ADR 0011](adr/0011-metricas-y-modo-presentador.md).
