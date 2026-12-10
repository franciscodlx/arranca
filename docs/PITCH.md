# Pitch para el jurado

Presentación de 11 diapositivas (artifact privado de tu cuenta; compártela o expórtala a PowerPoint o
PDF desde ahí): https://claude.ai/artifact/ATQ3aVe9sjZGGerCNUnwKy

Antes de presentar, completa **[Nombre del equipo]** en la portada y el cierre. Las cifras salen del
proyecto: 131 pruebas en la API y 16 en la web (147), 46 E2E con axe, 16 ADRs, 10 iteraciones. Las
capturas son las de `docs/capturas` (`pnpm capturas`); si cambias una pantalla, vuelve a subirlas.

La demo en vivo detallada (qué abrir, qué tocar, plan B) está en [GUION-DEMO.md](GUION-DEMO.md).
Este documento dice qué decir en cada diapositiva.

## Versión de 3 minutos (con demo en vivo)

Ten listo: el proyector en las diapositivas, tu celular en `/` (negocio) y, si puedes, un segundo
celular en `/cuadrilla` con los avisos activados. Cotización de **$2 con 50 % de anticipo**: el cargo
real es de $1.

| Tiempo    | Diapositiva              | Qué decir                                                                                                                                                            | Qué hacer                                                                                                                 |
| --------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 0:00–0:10 | 1 · Portada              | «Arranca convierte un cobro CoDi confirmado en un trabajo que arranca solo.»                                                                                         | —                                                                                                                         |
| 0:10–0:25 | 2 · El problema          | «Un plomero cotiza, el cliente dice que sí… y nadie sabe cuándo pagó ni cuándo arrancar. Y automatizarlo mal es cobrar dos veces o entregar sin cobrar.»             | —                                                                                                                         |
| 0:25–0:35 | 3 · La idea              | «Cuando el banco confirma el anticipo, pasan tres cosas a la vez, sin que nadie toque nada.»                                                                         | —                                                                                                                         |
| 0:35–1:35 | 4 · El recorrido         | «Lo dicto, Muse arma los conceptos y yo los reviso. El cliente paga con su app del banco… y su pantalla cambia sola.»                                                | Cambia a `/presentador`. Dicta, crea la cotización y paga $1 con el QR. Espera «¡Tu trabajo arrancó!» y el número grande. |
| 1:35–1:55 | 5 · Cómo funciona        | «El aviso del banco no basta: verificamos la firma y le preguntamos a Pey por la transacción antes de cumplir. Si el aviso se pierde, la conciliación lo encuentra.» | Regresa a las diapositivas.                                                                                               |
| 1:55–2:10 | 6 · Nunca dos veces      | «El banco puede avisar tres veces; el trabajo arranca una. Tres barreras en la misma transacción.»                                                                   | —                                                                                                                         |
| 2:10–2:25 | 7 · La cuadrilla         | «El pago activa a un equipo de verdad: aviso en el celular, “vamos en camino”, y al terminar cobra el saldo con CoDi.»                                               | Si hay segundo celular: enseña el aviso y pulsa **Confirmar: vamos en camino**.                                           |
| 2:25–2:35 | 8 · Los cinco casos      | «No elegimos un caso: los cinco son etapas del mismo trabajo.»                                                                                                       | —                                                                                                                         |
| 2:35–2:45 | 9 · Cuando algo falla    | «Webhook perdido, IA caída o CoDi sin activar: cada falla tiene un camino que no pierde el pago.»                                                                    | —                                                                                                                         |
| 2:45–2:55 | 10 · Accesible y probado | «WCAG 2.2 AA verificado en cada pantalla, 147 pruebas más 46 de punta a punta, 16 decisiones documentadas.»                                                          | —                                                                                                                         |
| 2:55–3:00 | 11 · Cierre              | «El pago confirma. El trabajo arranca. Gracias.»                                                                                                                     | —                                                                                                                         |

**Si la demo en vivo se atora:** no esperes. Di «mientras llega el aviso…», avanza a la diapositiva 5
y vuelve al presentador al final: se actualiza solo. Si en 60 s no llegó, en `/tablero` pulsa
**Conciliar ahora**; el paso dirá «por conciliación», y eso también es demo (diapositiva 9).

## Versión de 1 minuto (sin demo)

| Tiempo    | Diapositiva         | Qué decir                                                                                                                                       |
| --------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00–0:12 | 2 · El problema     | «Entre “ya te pagué” y “ya vamos” se pierden horas: alguien revisa el banco a mano y reenvía mensajes a la cuadrilla.»                          |
| 0:12–0:25 | 3 · La idea         | «Con Arranca, el anticipo CoDi confirmado arranca el trabajo, avisa a la cuadrilla y cambia la pantalla del cliente. Sin que nadie toque nada.» |
| 0:25–0:40 | 6 · Nunca dos veces | «Verificamos la firma, confirmamos con Pey y llevamos un libro de cargos: tres avisos del banco, un solo arranque.»                             |
| 0:40–0:52 | 8 · Los cinco casos | «Del QR o el WhatsApp al cobro del saldo al entregar: los cinco casos del reto en un solo recorrido.»                                           |
| 0:52–1:00 | 11 · Cierre         | «El pago confirma, el trabajo arranca. Pruébenlo en arranca.franciscodlx.dev.»                                                                  |

## Preguntas probables del jurado

- **¿Qué pasa si el banco manda el mismo aviso varias veces?** Lo descarta la bandeja por su
  `webhook-id`. Si llega con otro id pero es el mismo cargo, lo detiene el libro por `transactionId`.
  Y la base no deja crear un segundo trabajo por cotización. El presentador cuenta los cargos
  repetidos bloqueados. [ADR 0002](adr/0002-confirmacion-e-idempotencia.md)
- **¿Y si alguien falsifica el aviso?** La firma (Standard Webhooks) se verifica sobre el cuerpo
  exacto y, además, antes de cumplir se consulta `GET /transaction/{id}` en Pey hasta ver `PAID`.
  [ADR 0005](adr/0005-standard-webhooks-propio.md)
- **¿Y si el aviso nunca llega?** La conciliación consulta a Pey cada 30 s (o al pulsar «Conciliar
  ahora») y aplica el pago por el mismo camino, sin riesgo de duplicar.
  [ADR 0008](adr/0008-conciliacion-con-pey.md)
- **¿Qué hace la IA y qué pasa si se equivoca?** Muse (Meta) convierte el dictado en conceptos y
  montos. El negocio siempre revisa el borrador antes de crear la cotización. Si Muse no responde en
  20 s, un lector por reglas sin red arma el borrador. [ADR 0009](adr/0009-cotizar-hablando-con-muse.md)
- **¿Por qué el “del pago al arranque” dice “menos de 1 s”?** Pey manda la hora del pago en segundos,
  sin milisegundos; no mostramos una precisión que no tenemos.
  [ADR 0011](adr/0011-metricas-y-modo-presentador.md)
- **¿Cómo cobra el negocio en su propia cuenta?** Registra su CLABE en `/cuenta` (con dígito
  verificador); Pey la da de alta y desde entonces los cobros CoDi llevan su cuenta. También hay
  enlace de pago con tarjeta. [ADR 0012](adr/0012-cuenta-codi-y-enlace-de-pago.md)
- **¿Es seguro el formulario público de pedidos?** Tiene tope por IP, campo trampa para bots y el
  token del negocio nunca viaja en la URL. [ADR 0015](adr/0015-pedidos-por-qr-y-whatsapp.md) ·
  [ADR 0016](adr/0016-sesion-del-stream-y-limites.md)
- **¿Por qué SQLite?** Una sola instalación por negocio, transacciones reales para las garantías de
  «una vez» y cero operación. La arquitectura hexagonal permite cambiarlo.
  [ADR 0003](adr/0003-sqlite-embebido.md)
- **¿Cómo lo probaron sin sandbox de Pey?** Con un simulador que firma igual que Pey y entrega al
  endpoint real, más un cargo de $1 en producción. [ADR 0004](adr/0004-simulador-de-pey.md)
