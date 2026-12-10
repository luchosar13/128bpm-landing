# 128BPM Trips — Landing, reserva y cuotas propias en USD

El viaje se cotiza en **dólares** y se paga de una de dos formas:

- **Cuotas propias sin interés** (1, 3, 6 o 9), que tienen que estar pagas 30 días antes de la salida. Cada cuota se cobra con Mercado Pago **en 1 pago, en pesos**, convertida con el **dólar oficial BNA vendedor del momento del pago**.
- **Tarjeta de crédito en cuotas**: el viajero paga **el total al reservar**, en pesos al BNA del momento, con su tarjeta de crédito, en las cuotas que ofrezca Mercado Pago para esa tarjeta. **El interés lo paga el viajero** y 128BPM cobra el total en ese momento. Es la opción para quien quiere más cuotas de las que llegan a tiempo. No se combina con cuotas propias, y un viajero con cuotas propias no puede pasar el saldo a tarjeta. Solo en la web.

## Estructura y deploy

- `server.js` y los módulos de la raíz: servidor Express (API, webhook de Mercado Pago, panel, recordatorios). Base SQLite local en `data/` (no se sube al repo) o en Turso.
- `public/`: lo que ve el navegador. `index.html` es la landing (diseño ES/EN, animación a 128 BPM) y `app.js` le carga los paquetes, la cotización y el formulario de reserva desde la API. `cuenta`, `pagar`, `resultado` y `panel` son las páginas internas. `/panel2` es una alternativa sobria del panel, con estética de backoffice: usa el mismo `panel.js` (misma API y mismas funciones) con otro HTML y su propia hoja de estilos, `panel2.css`.
- `/1` a `/5`: la misma landing (reservas, pagos, cuenta y panel incluidos) pero arrancando con la intro del logo con el video adentro, en las cinco versiones de los bocetos (A Inmersión, B Apertura, C Tarjeta, D Ecualizador limpio, E Ecualizador). No son archivos: `variantes.js` las arma desde `public/index.html`, reemplaza la animación de entrada y la portada (los bloques marcados `<!--@intro-->` y `<!--@hero-->`) por la intro de `intro-variantes/N.html`. El motor de la intro, el video y sus estilos están en `public/intro/`. `/4` y `/5` usan su propio video (`contraluz-1080.*`, Pexels 2022395, en 1080p); las demás, `fiesta-720.*`. Cualquier cambio en `index.html` aparece también en las tres.
- **Render** (`render.yaml`): el sitio completo (servidor, API, panel), con la base en Turso. Ver "Deploy en Render".
- Decisiones de producto: `docs/adr/`.

## Base de datos

El servidor usa el cliente de [Turso](https://turso.tech) (libSQL, compatible con SQLite):

- **Sin `TURSO_DATABASE_URL`**: un archivo SQLite local en `DB_PATH` (`data/128bpm.db`). Es lo de siempre para desarrollar.
- **Con `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN`**: la base en Turso. Las tablas y el catálogo de ejemplo se crean solos la primera vez.

Las escrituras se hacen de a una dentro del servidor (así dos personas no pueden quedarse con el último lugar), por eso tiene que correr **una sola instancia**. El catálogo se guarda en memoria y se recarga con cada cambio del panel: si editás paquetes o salidas directamente en la base, reiniciá el servidor.

Para subir una base local a Turso: Turso > Create Database > *Upload SQLite File* (antes cerrá el servidor para que el archivo quede completo).

## Deploy en Render (pruebas, plan gratuito)

El repo trae un blueprint (`render.yaml`): un servicio web Node **gratuito** en Virginia, con la base en Turso (`128bpm-pruebas`, también en Virginia). Cada push a `main` se despliega solo.

- El servicio se duerme después de ~15 minutos sin visitas: la primera visita tarda casi un minuto, y mientras duerme no corren las tareas automáticas (vencimiento de lugares, conciliación, recordatorios). Corren apenas se despierta.
- No hay Shell: el usuario del panel se crea solo al arrancar, con `ADMIN_EMAIL` y `ADMIN_PASSWORD`.

Pasos:

1. En Turso, entrá a la base `128bpm-pruebas` y tocá **Create Token** (permiso de lectura y escritura). Copiá el token.
2. En Render: **New > Blueprint**, elegí el repo `128bpm-landing` y confirmá.
3. Completá los valores que pide: `TURSO_AUTH_TOKEN` (el del paso 1), `MP_ACCESS_TOKEN` (el de **prueba**), `ADMIN_EMAIL` y `ADMIN_PASSWORD` (mínimo 12 caracteres). `MP_WEBHOOK_SECRET`, `RESEND_API_KEY`, `MAIL_FROM` y `TEAM_EMAIL` pueden quedar vacíos; sin Resend los emails (por ejemplo el enlace para crear la contraseña) solo aparecen en **Logs**. `SESSION_SECRET` se genera solo.
4. Cuando termine el deploy, abrí `https://<servicio>.onrender.com/healthz`: tiene que responder `{"ok":true}`. En Logs tiene que decir `Base de datos: Turso …`.
5. En Mercado Pago (*Tu app > Webhooks*, modo prueba), cargá `https://<servicio>.onrender.com/webhooks/mercadopago` con el evento "Order (Mercado Pago)" y copiá la clave en `MP_WEBHOOK_SECRET` (Render > Environment).

Si conectás un dominio propio, definí `PUBLIC_BASE_URL=https://tu-dominio` y actualizá el webhook. Los secretos que se agregan a `render.yaml` después de crear el servicio hay que cargarlos a mano en Environment.

## Correr

```bash
cp .env.example .env   # completá MP_ACCESS_TOKEN y SESSION_SECRET
npm install
npm run dev            # http://localhost:3000
```

Si el proyecto está en un disco de Windows abierto desde WSL (`/mnt/c`, `/mnt/d`…), `npm run dev` no detecta los cambios de archivos: reiniciá el servidor a mano después de editar.

Requiere Node 22.13 o superior. Sin Turso configurado, la base se crea sola en `data/128bpm.db` (ver "Base de datos").

## Flujo del cliente

1. **Landing** (`/`): el viaje, paquetes y salidas con cupo, cómo se paga y la cotización del día.
2. **Reserva**: elige paquete, salida y plan (pago único, 3, 6 o 9 cuotas, o tarjeta de crédito en cuotas). Las cuotas propias se ofrecen solo si la última vence 30 días antes de la salida. La tarjeta en cuotas está siempre disponible.
3. `POST /api/reservas` valida, retiene el cupo 30 minutos, arma las cuotas en USD y crea la orden de la **cuota 1** (`max_installments: 1`) con el monto en pesos ya calculado.
4. Mercado Pago vuelve a `/resultado.html?pago=…`, que consulta el estado real a la API.
5. Con el pago aprobado, la reserva queda **confirmada** y se **crea la cuenta** con el email de la reserva. Si vuelve en el mismo navegador, define su contraseña ahí mismo. Además le llega un email con un enlace que vale 7 días.
6. **Mi cuenta** (`/cuenta.html`): ve su paquete, las cuotas, lo pagado en pesos y la cotización usada. Paga la próxima cuota al dólar del momento.
7. **Recordatorios**: el día que vence una cuota le llega un email con un enlace para pagarla sin iniciar sesión (`/pagar.html`). Si 5 días después sigue impaga (la reserva pasa a "Con atraso" en el panel), le llega un segundo aviso. Ver "Recordatorios de cuotas".

## Recordatorios de cuotas

- El servidor revisa cada 30 minutos, desde las `REMINDER_HOUR` (9 por defecto, hora de Argentina). Cada cuota recibe cada aviso una sola vez, aunque el servidor se reinicie (tabla `reminders`). Si el servidor estuvo apagado y la cuota ya tiene más de 5 días de atraso, solo se manda el aviso de atraso.
- Se avisa solo la próxima cuota impaga de reservas confirmadas. Si hay un pago de Mercado Pago en curso para esa cuota, se espera a la próxima revisión.
- El enlace vale 30 días y sirve solo para pagar: no inicia sesión ni sirve para crear la contraseña. Muestra la cuota y el monto estimado. El cobro en pesos se crea recién al tocar "Pagar", con el dólar del momento (los filtros de correo abren los enlaces solos y no deben generar cobros).
- El enlace es de la reserva, no de una cuota: si se abre después de pagar, muestra la próxima cuota pendiente, o que ya está todo pago.
- Cada envío queda en el historial de la reserva ("Recordatorio de cuota enviado").

## Panel del equipo (`/panel.html`)

Cada integrante entra con su propio usuario. Se crean desde la consola (la contraseña se genera y se muestra una sola vez):

```bash
npm run admin -- crear equipo@tu-dominio.com "Nombre Apellido"
npm run admin -- clave equipo@tu-dominio.com      # nueva contraseña
npm run admin -- desactivar equipo@tu-dominio.com
npm run admin -- listar
```

- **Resumen**: dólar BNA del día, cobrado en el mes (pesos y dólares), ocupación por salida, reservas con atraso (cuota impaga hace más de 5 días) y alertas.
- **Reservas**: búsqueda por nombre, email, teléfono o código; filtros por estado y salida; descarga de pasajeros y cobranzas en CSV para Excel. Cada descarga queda registrada.
- **Detalle de una reserva**: datos del viajero (con enlace a WhatsApp), cuotas, pagos e historial. Desde ahí se puede:
  - **registrar un pago** de la próxima cuota, en efectivo o por transferencia, en dólares (el valor exacto de la cuota) o en pesos (con la cotización del día, editable; el monto se calcula solo);
  - **anular** un pago cargado por error, con motivo (no se borra);
  - **reenviar** el enlace de acceso;
  - **cancelar** la reserva con motivo (libera el lugar y le avisa al viajero; el reintegro se hace por fuera).
- **Venta en el local**: crea la reserva y registra la cuota 1 en el mismo paso. La cuenta del viajero se crea igual que en la web y le llega el email para definir su contraseña.
- **Paquetes**: crear y editar paquetes (nombre, precio en USD, duración, descripción, qué incluye, orden, destacado, publicado) y sus salidas (fechas y cupo). Los cambios se ven en la web al instante. Reglas: el cupo no baja de los lugares ocupados; una salida con reservas no cambia de fecha ni se borra (se oculta); un paquete con reservas no se borra (se despublica); cambiar el precio no modifica reservas existentes. Cada cambio queda en la auditoría con el antes y el después.
- **Alertas**: pagos que necesitan una decisión (pago después de liberado el lugar, pago duplicado, montos que no coinciden, firma inválida) y fallas de la cotización.

## Reglas de cobro

- El monto en USD de cada cuota no cambia nunca. El monto en pesos se calcula al crear el pago (redondeado hacia arriba al peso) y vale `PAYMENT_WINDOW_MINUTES` (30 por defecto). Después hay que generar otro con el dólar nuevo.
- Cada pago guarda la cotización, la fuente y el monto en pesos cobrado.
- Una cuota se marca pagada solo cuando la orden está `processed` en la API de Mercado Pago y el monto coincide. Cada pago se acredita una sola vez, venga del webhook, de la página de resultado o de la conciliación (cada 15 minutos).
- Cotización: `dolarapi.com/v1/dolares/oficial` (BNA). Si no responde, se usa el último valor guardado de las últimas 72 horas. Si no hay ninguno, no se cobra.
- Los movimientos quedan en la tabla `audit`, que no se puede editar ni borrar. Las alertas empiezan con `alerta_`.

## Tarjeta de crédito en cuotas

- La reserva queda con `payment_mode = 'tarjeta'` y una sola "cuota" por el total. La orden de Mercado Pago solo admite tarjeta de crédito, con `max_installments` = `CARD_MAX_INSTALLMENTS` (24 por defecto).
- Con el pago aprobado, la reserva pasa directo a `completada` y se guarda en cuántas cuotas pagó (`card_installments`). Eso se ve en la cuenta, en el panel, en el CSV y en el comprobante.
- La comisión de Mercado Pago la absorbe 128BPM: el precio en USD es el mismo en las dos formas de pago.
- Una cancelación se reintegra por fuera del sistema, como en las demás reservas.
- **Antes de producción, probar en el entorno de prueba de Mercado Pago:**
  1. que la cuenta tenga las cuotas con interés a cargo del comprador (si hay promociones de cuotas sin interés a cargo del vendedor activas, las paga 128BPM);
  2. que el `total_amount` de una orden pagada en cuotas siga siendo el monto sin interés. Si Mercado Pago informa el total con interés, cada pago en cuotas va a quedar como `alerta_monto_distinto` y la reserva no se confirma;
  3. que la cantidad de cuotas aparezca en `transactions.payments[0].payment_method.installments` (si no, el pago se acredita igual, pero sin el dato de las cuotas).
- Los Términos y la Política de Cancelación tienen que explicar esta opción (`TERMS_VERSION` pasó a `2026-12-v1`).

## Antes de producción

- Webhook en *Tu app > Webhooks* (evento "Order (Mercado Pago)") → `https://TU-DOMINIO/webhooks/mercadopago`, con la clave en `MP_WEBHOOK_SECRET`.
- `PUBLIC_BASE_URL` en HTTPS. En local, usá un túnel para que vuelva desde Mercado Pago.
- `SESSION_SECRET` fijo, `RESEND_API_KEY` + `MAIL_FROM` del dominio propio y `TEAM_EMAIL` para los avisos.
- El catálogo vive en la base. La primera vez se carga con los datos de `catalog.js`: Solo Ibiza, Solo Londres y todas las fechas y cupos son de ejemplo, hay que ajustarlos desde el panel.
- Las fotos de la landing son fijas: un paquete nuevo usa las mismas imágenes generales.

## Pruebas

Tarjetas de prueba: Visa crédito `4509 9535 6623 3704`, Visa débito `4002 7686 9439 5619`, CVV `123`, vto `11/30`, titular `APRO` (aprobado) / `OTHE` (rechazado), DNI `12345678`. Usá un comprador de prueba en una ventana de incógnito.
