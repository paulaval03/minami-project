# MINAMI PROJECT — web

Web estática en Astro, en español (`/es/`) e inglés (`/en/`). Se publica en Cloudflare Workers. Incluye un área de alumnos en `/portal/` y el panel de la profesora en `/portal/admin/`.

## Dónde se cambia cada cosa

| Quiero cambiar… | Archivo |
|---|---|
| Precios, enlaces de pago, formularios, email | `src/data/site.js` → `CONFIG` |
| Abrir un nivel «Próximamente» (N4, B1.2, B2) | `src/data/site.js` → `PROGRAMS`, quitar `soon: true` |
| Fechas y temas de las masterclass | `src/data/site.js` → `MASTERCLASS` (`date: "2027-01-14T18:30"`) |
| Preguntas frecuentes | `src/data/site.js` → `FAQ` |
| Títulos y descripciones SEO, URLs | `src/data/site.js` → `PAGES` |
| Textos de cada página | `src/content/pages/<página>.html` (cada frase lleva `<span class="es">` y `<span class="en">`) |
| Colores y estilos | `src/styles/global.css` |

Al compilar, cada página sale solo en su idioma: el texto del otro idioma se elimina del HTML publicado.

## Antes de publicar

1. **Dominio**: `minami-project.com` (ya configurado en `SITE_URL` y en `public/robots.txt`). `minamiproject.es`, si se compra, solo redirige al principal.
2. **Corchetes amarillos** (`[NOMBRE]`, `[EMAIL]`, `[PLATAFORMA]`…): búscalos con `grep -rn "\[" src/content/pages` y rellénalos, incluidas las páginas legales.
3. **Formularios**: crea tres formularios en Formspree o Tally (contacto, masterclass y newsletter) y pega sus endpoints en `CONFIG.forms`. Vacío = modo prueba, no envía nada.
4. **Pagos**: crea en Stripe un Payment Link por combinación y pégalos en `CONFIG.paymentLinks`:
   - `es-a1a2:0`, `es-a1a2:4`, `es-a1a2:8` — curso A1–A2 solo, + 4 privadas, + 8 privadas
   - `es-b11:0`, `es-b11:4`, `es-b11:8` — lo mismo para B1.1
   - `ja-n5:0` — curso N5 (nunca lleva privadas)
   - `private:4`, `private:8` — clases privadas solas

   Cada Payment Link en modo suscripción mensual; los combinados llevan dos productos (curso + pack) en el mismo enlace, así que es una sola suscripción con dos líneas en la factura. Activa el portal de cliente para que puedan cancelar.
   Flujo: el alumno rellena el formulario de reserva → se envía al endpoint de contacto → se le lleva al Payment Link con su email ya escrito. Si el enlace está vacío, solo se envía la solicitud.

## Trabajar en local

```bash
npm install
npm run dev      # http://localhost:4321
npm run build    # genera dist/
```

## Publicar en Cloudflare Pages

1. Sube esta carpeta a un repositorio privado de GitHub.
2. Cloudflare → Workers & Pages → Create → Pages → Connect to Git → elige el repo.
3. Framework preset: **Astro**. Build command: `npm run build`. Output directory: `dist`.
4. Cuando la URL `*.pages.dev` esté bien, en **Custom domains** añade el dominio.

Cada cambio que subas a GitHub se publica solo.

## Pendiente (no bloquea publicar)

- Páginas propias por curso: se generan solas desde `PROGRAMS` (direcciones en `COURSE_SLUGS`).
- Páginas legales: en español (`<página>.html`) y en inglés (`<página>.en.html`).
- `docs/guia-interna-prototipo.html`: la guía del prototipo, solo como referencia; no se publica.

## Área de alumnos

- Código del servidor: `worker/index.js`. Páginas: `src/pages/portal/`. Scripts: `public/js/portal*.js` y `public/js/admin.js`.
- Datos en Cloudflare D1 (`minami-portal`) y archivos en Workers KV (máx. 20 MB por archivo). Se crean solos en el primer despliegue.
- Primera vez: en Cloudflare → el Worker → Settings → Variables and Secrets, crea un **Secret** `SETUP_KEY` con una clave larga. Entra en `/portal/admin/`, pon esa clave y crea la cuenta de la profesora. Después del alta, la clave ya no sirve para nada.
- Botón «Suscripción y facturas» del alumno: pega el enlace de inicio de sesión del portal de cliente de Stripe en `CONFIG.stripePortal`.
- Probar en local: crea `.dev.vars` con `SETUP_KEY=lo-que-quieras`, ejecuta `npm run build` y `npx wrangler dev`.

### Conexiones opcionales (Secrets del Worker en Cloudflare)

- `BREVO_API_KEY`: emails del área de alumnos (enlaces de acceso, recuperar contraseña, avisos). Sin ella, el portal funciona igual pero sin emails.
- `STRIPE_WEBHOOK_SECRET`: webhook de Stripe en `https://minami-project.com/api/stripe/webhook` con los eventos `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted` e `invoice.payment_failed`. Al pagar se crea el alumno con lo contratado; al terminar la suscripción se le quita y, si no le queda nada, se desactiva su cuenta.
- El formulario de la web añade `client_reference_id` al enlace de pago (`<curso>_<privadas>_<idioma>`). El Worker comprueba que el importe coincide con `CONFIG.prices`; si cambias precios en Stripe, cámbialos también allí.

### Calendario

- Cada grupo tiene un horario fijo (días y horas en hora de España), fecha de inicio y, opcionalmente, de fin. Las privadas de cada alumno tienen su propio horario fijo.
- Pestaña «Calendario» del panel: ver las próximas 6 semanas, cancelar o mover una clase suelta (con aviso por email opcional) y suscribirse al calendario de la profesora.
- Cada alumno tiene su enlace de suscripción (`/api/cal/<token>.ics`) en su área. El calendario incluye desde 30 días atrás hasta 6 meses adelante.

### Google Calendar (opcional)

- Secrets `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` (cliente OAuth de tipo «Aplicación web», público «Interno», URI de redirección `https://minami-project.com/api/google/callback`, API de Google Calendar activada).
- En el panel: Ajustes → «Conectar con Google Calendar». Cada horario fijo es un evento recurrente en el calendario principal de la cuenta conectada, con los alumnos como invitados (sin ver a los demás). Las clases sueltas canceladas o movidas se aplican como excepciones. Si un grupo no tiene enlace de Meet, Google crea uno y se guarda.
- Código: `worker/google.js`.

### Tutorías y sincronización con Google

- Huecos de tutoría: panel → Ajustes. Cada alumno de curso reserva como máximo 2 al mes por curso, con 24 h de antelación; los huecos que coinciden con una clase no se ofrecen. Tabla `bookings`.
- Tarea programada cada 15 min (`triggers.crons` en `wrangler.jsonc`): trae al panel las clases sueltas canceladas o movidas directamente en Google Calendar, y las tutorías borradas o movidas allí.
- Precio fundador: `CONFIG.founder` (precios y códigos promocionales de Stripe). La web añade `prefilled_promo_code` al enlace de pago solo en las privadas por separado; sumadas a un curso no llevan descuento.

### Chat y propuestas de horario

- Chat alumno–profesora: botón «Chat» en el área de alumnos y pestaña «Mensajes» en el panel. Se actualiza cada 5 s con la ventana abierta. Avisos por email como mucho uno cada 30 min por conversación. Tablas `messages` y `chat_state`.
- Propuestas de horario (tabla `proposals`): horario fijo de las privadas, mover una clase privada concreta y disponibilidad para grupo. Solo se ofrecen horas libres de lunes a viernes de 8:00 a 22:00 (hora de España). La profesora acepta o rechaza en Alumnos; al aceptar se aplica sola al calendario y a Google.

### Zonas horarias y eventos de Google

- Todo se guarda en hora de España. El área de alumnos muestra horarios, próximas clases, tutorías y propuestas en la hora del navegador del alumno; los emails y mensajes del chat usan la zona horaria que el portal guarda al entrar (`users.tz`). La ficha del alumno en el panel muestra su zona y la diferencia con España.
- Privadas: se dan las 4 primeras semanas de cada mes por cada día fijo (sin la 5.ª). En Google es una serie mensual `BYDAY=1MO,2MO,3MO,4MO`, sin excepciones en la invitación. Grupos: serie semanal.
- Títulos cortos: «MINAMI · Español A1–A2» (grupos) y «MINAMI · Clase privada · Nombre» (en el idioma del alumno).

### Velocidad
- `wrangler.jsonc` tiene `"placement": { "mode": "smart" }`: Cloudflare ejecuta el Worker cerca de la base de datos (D1) en vez de cerca del visitante, porque cada petición hace varias consultas. Tarda hasta 15 min en analizarse tras publicar.
- Las consultas de cada pantalla van agrupadas (`env.DB.batch` / `Promise.all`): 1 viaje para comprobar la sesión y 1 para los datos.
- No guardes promesas en variables globales del Worker para compartirlas entre peticiones: Cloudflare las corta cuando termina la petición que las creó.
- `ensureSchema` solo hace la revisión completa de tablas cuando cambia `SCHEMA_V`. **Si añades una tabla o columna, sube `SCHEMA_V`.**
- El navegador guarda en `sessionStorage` (claves `mpc:*`, se borran al salir) la última pantalla para pintarla al instante y actualizarla por detrás. El chat muestra el mensaje antes de que responda el servidor.
- Pruebas locales: `DB_DELAY=60` en `.dev.vars` simula una base de datos lejana y añade las cabeceras `x-db-trips` y `x-ms`. No lo pongas en Cloudflare.

### Archivos de las tareas
- `task_files` (varios por tarea, máx. 10; en KV `t:<id>`). El panel crea la tarea, sube los archivos uno a uno (`POST /api/admin/assignments/:id/file`) y, al final, pide el email (`…/notify`). Descarga: `/api/files/task/:id`, solo la profesora y los alumnos que ven esa tarea.

### Recordatorios e historial
- El cron de cada 15 min envía un email al alumno cuando falta 24 h o menos para cada clase (grupo, privada o tutoría), y nunca con menos de 2 h. Tabla `reminders` para no repetir; si la clase se mueve, se manda otro con la hora nueva. Se envía después de traer los cambios de Google.
- `class_log`: una fila por alumno y clase ya dada. La escribe `logClasses()` desde el cron y justo antes de cualquier cambio de horario, grupo o matrícula. **Si añades otra forma de cambiar un horario, llama antes a `logFirst(env)`**: las clases futuras se calculan con el horario actual, y sin esto el historial se perdería.
- Masterclass: `MC_SCHEDULE` genera las automáticas (4 al mes) y `mc_events` guarda las añadidas o cambiadas en el panel (`custom = 1`: manda la fila; `extra = 1`: no viene del calendario automático; `date` es el identificador, no la fecha). `mcAll()` junta las dos; `mcUpcoming()` son las que se ofrecen en `/api/public/masterclass` (automáticas a 45 días, manuales a un año). `/api/admin/masterclass` añade (POST), cambia (PUT), elimina (DELETE), quita a alguien (`/:id/people/:n`) y para las automáticas (`/auto`, `settings.mc_until`). `mcSync()` crea o cambia el evento de Google sin tocar el Meet; `moved_from` marca un cambio pendiente de avisar y lo envía `mcNotices()`. Tema: id de `MASTERCLASS` o un JSON escrito en el panel. Si se cambia la hora en `MC_SCHEDULE`, el cron cambia los eventos, pero no avisa a quien ya estuviera apuntado.
- Reserva guiada (`contacto.html` + `site.js`): tres modos (`book`, `question`, `waitlist`) y tarjetas dibujadas desde `PROGRAMS`; los campos ocultos `#f-intent`, `#f-program` y `#f-addon` guardan el valor. Los enlaces con `?lang=&program=&addon=&intent=` siguen valiendo. El botón de cabecera y de móvil es siempre reservar + probar gratis (`CTAS`).
- `/terms/` y `/privacy/`: direcciones únicas para Stripe; llevan a la versión en el idioma en que se veía la web.
- Plazas de precio fundador: `settings.founder_used` cuenta los pagos con el descuento (los dos packs juntos) y `/api/public/founder` devuelve las que quedan de `CONFIG.founder.seats`. A 0, el formulario deja de mostrarlo, no se añade el código al enlace de pago y se oculta el aviso de precios (la pregunta frecuente hay que quitarla a mano).
- Precio fundador: `enrollments.discount_c` (céntimos/mes). Lo pone el webhook del pago si son privadas por separado y el descuento coincide con el de `CONFIG.founder`, o la casilla de la ficha. Solo es informativo: lo que se cobra lo decide Stripe.
- Baja: `enrollments.ends_at` (ms; NULL = sin fin) lo pone el webhook `customer.subscription.updated` o la ficha («Último día con clases»). `beforeEnd()` quita las clases posteriores en todas partes; en Google se acorta la misma serie (UNTIL).
- `/api/student` devuelve `history` (clases dadas del último año, sin canceladas; sale de `class_log`; en grupos, desde que se creó la matrícula). La ficha del panel lo pide a `/api/admin/students/:id/history`.

### Resúmenes de clase, archivos en el chat, app instalable y avisos técnicos
- `class_notes` (src, ref, orig): resumen, vocabulario (una línea por palabra) y práctica. La profesora lo escribe en Calendario → «Últimas clases» (7 días). `POST /api/admin/notes` lo guarda y, con `notify`, lo envía a los alumnos de esa clase (`classRecipients`). El alumno lo ve en `/api/student` → `history[].note`.
- Chat con archivos: `POST /api/chat/file` (alumno) y `POST /api/admin/chat/:uid/file` (profesora), cuerpo = el archivo, cabeceras `x-filename` y opcional `x-caption`. Se guardan en KV con clave `c:<token>`; descarga en `/api/files/chat/:id` (solo el propio alumno o la profesora). Al eliminar un alumno se borra todo lo suyo: mensajes, archivos, tutorías (también en Google), resúmenes de sus privadas, historial y formulario de reserva.
- PWA: `public/portal/manifest.webmanifest`, `public/portal/admin/manifest.webmanifest`, iconos en `public/icons/`, `public/portal/sw.js` (no guarda nada en caché; solo una página «Sin conexión»).
- Avisos técnicos: `alertTech()` manda un email a Ajustes → «Email para avisos técnicos» (por defecto admin@minami-project.com) cuando falla Google, Brevo, un endpoint (500) o el cron. Como mucho uno cada 6 h por tipo (claves `alert:*` en `settings`).
- Reservas: el formulario de contacto con intención «book» ya no va a Formspree; hace `POST /api/lead` (tabla `leads`) y va a Stripe. El cron, si al cabo de 1 h no hay matrícula con ese email, manda a la profesora un único «Reserva sin terminar». El webhook de Stripe marca la reserva como convertida y añade a «Nueva matrícula» lo que escribió. Si `/api/lead` falla, se usa Formspree como respaldo. Consultas y lista de espera siguen en Formspree.

### Grupos en la web pública, estadísticas y fuentes
- `GET /api/public/groups` (sin sesión, caché 2 min): grupos activos con «Mostrar en la web» marcado (`groups_.listed`), su horario y plazas libres (`GROUP_MAX` = 6 menos alumnos activos). La página de cada curso (`#grupos`, en `site.js`) los muestra con la hora de España y la del visitante, y «Reservar en este grupo» rellena el mensaje del formulario.
- Estadísticas: `CONFIG.cfAnalytics` en `src/data/site.js` = token de Cloudflare Web Analytics (vacío = desactivado). Solo se carga en la web pública.
- Idiomas: los nombres de los cursos (`PROGRAMS[].name`) van en inglés en los dos idiomas, a propósito. El título de los eventos de Google de un grupo va en el idioma de sus alumnos (en los dos si hay de ambos). El enlace de pago lleva `locale` para que Stripe salga en el idioma de la web. `public/portal/manifest-en.webmanifest` es la app en inglés. Ciudades de zona horaria en español: `CITY_ES` (worker, `site.js` y `portal-common.js`).
- `public/_headers`: cabeceras de seguridad. `public/icons/og.png`: imagen al compartir un enlace de la web.
- Para que las letras no parpadeen al cambiar de página: `_headers` guarda `/_astro/*` y `/fonts/*` un año en el navegador (al cambiar un archivo de `/fonts`, cámbiale el nombre), las tres fuentes principales se precargan en los layouts y `astro.config.mjs` pone `font-display: fallback`.
- Fuentes servidas desde la web (paquetes `@fontsource/*`, solo latín) en vez de Google Fonts. Los caracteres japoneses que se usan están recortados en `public/fonts/` (Shippori Mincho: あなみ一三二五会南四道; Yuji Syuku: 南みな). Si se añade texto japonés nuevo, regenerar con `pyftsubset` desde `node_modules/@fontsource/shippori-mincho/files/shippori-mincho-japanese-<peso>-normal.woff2` y añadir los caracteres al `unicode-range` de `global.css`. Sin regenerar, esos caracteres se ven con la fuente del sistema.
