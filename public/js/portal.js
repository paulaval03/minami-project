/* Área de alumnos */
(function () {
  "use strict";
  const { DATA, esc, safeUrl, richText, api, fmtSize, fmtDate, programLabel, program, MAX_FILE } = window.MP;
  const main = document.getElementById("main");
  const tools = document.getElementById("pTools");
  const params = new URLSearchParams(location.search);

  let lang = params.get("lang") === "en" ? "en" : params.get("lang") === "es" ? "es" : null;
  try { lang = lang || localStorage.getItem("mp-lang"); } catch {}
  if (lang !== "en") lang = lang === "es" ? "es" : (navigator.language || "").toLowerCase().startsWith("es") ? "es" : "en";

  const T = {
    es: {
      area: "Área de alumnos", login: "Entrar", email: "Email", password: "Contraseña", logout: "Salir",
      loginHelp: `¿Aún no tienes acceso o has olvidado tu contraseña? Escribe a <a href="mailto:${DATA.email}">${DATA.email}</a> y te mando un enlace nuevo.`,
      badLogin: "Email o contraseña incorrectos.", tooMany: "Demasiados intentos. Espera 15 minutos y vuelve a probar.",
      hello: (n) => `Hola, ${n}`, actTitle: (n) => `Hola, ${n}. Crea tu contraseña`,
      actLead: "Con ella entrarás a tu área de alumno: tus clases, materiales y tareas.",
      pw2: "Repite la contraseña", pwRule: "Mínimo 10 caracteres.", pwMismatch: "Las contraseñas no coinciden.", weak: "La contraseña debe tener al menos 10 caracteres.",
      save: "Guardar", create: "Crear contraseña y entrar", inviteBad: "Este enlace ya se ha usado o ha caducado. Pide uno nuevo a tu profesora.",
      contracted: "Lo que tienes contratado", noEnr: "Todavía no tienes ningún curso asignado. Si acabas de reservar, tu profesora lo activará en breve.",
      perMonth: "/mes", founder: "Precio fundador", offTxt: (x) => `Ahorras ${x} al mes mientras mantengas la suscripción.`, endsOnly: (d) => `Tienes clases hasta el ${d}.`, endsOn: (d) => `Has cancelado la renovación: tienes clases hasta el ${d}.`, endsHelp: "Si cambias de idea, puedes reactivarla antes de esa fecha en «Suscripción y facturas».", group: "Grupo", schedule: "Horario", starts: "Empieza el", joinClass: "Entrar a clase", joinPrivate: "Entrar a la clase privada",
      privN: (n) => `${n} clases privadas de 50 min al mes`, privAddon: (n) => `+ ${n} clases privadas de 50 min al mes`, privSchedule: "Horario de tus clases privadas",
      tbd: "Tu profesora te confirmará el horario.", manage: "Suscripción y facturas", manageHelp: "Cambia tu tarjeta, descarga facturas o cancela tu suscripción.",
      tasks: "Tareas", taskFiles: "Archivos de la tarea", noTasks: "No tienes tareas por ahora.", unit: (n) => `Unidad ${n}`, general: "General", due: "Entrega antes del",
      st_todo: "Pendiente", st_sent: "Entregada", st_done: "Corregida", yourAnswer: "Tu respuesta", attach: "Adjuntar archivo (opcional, máx. 20 MB)",
      send: "Entregar", resend: "Volver a entregar", sent: "Entregada. Tu profesora la corregirá en la próxima tutoría o antes.",
      yourFile: "Tu archivo", feedback: "Corrección de tu profesora", fbFile: "Archivo corregido", correctedOn: "Corregida el",
      materials: "Materiales", noMat: "Aún no hay materiales.", open: "Abrir", download: "Descargar", account: "Tu cuenta",
      changePw: "Cambiar contraseña", currentPw: "Contraseña actual", newPw: "Nueva contraseña", pwChanged: "Contraseña cambiada.",
      tooBig: "El archivo pesa más de 20 MB.", error: "Algo ha fallado. Inténtalo de nuevo.", sending: "Enviando…",
      emptyTask: "Escribe tu respuesta o adjunta un archivo.", locked: "Esta tarea ya está corregida.",
      forgot: "¿Has olvidado tu contraseña?", forgotTitle: "Recuperar contraseña", forgotLead: "Escribe el email con el que te diste de alta y te enviaremos un enlace para elegir una contraseña nueva.",
      sendLink: "Enviar enlace", forgotSent: "Si hay una cuenta con ese email, te acabamos de enviar el enlace. Revisa también la carpeta de spam.", backLogin: "← Volver a entrar",
      resetTitle: (n) => `Hola, ${n}. Elige una contraseña nueva`, resetBtn: "Guardar y entrar",
      inst: { title: "Instala la app de MINAMI", lead: "Tus clases a un toque, a pantalla completa y sin buscar la web.", btn: "Instalar", ios: "En el iPhone: pulsa Compartir (el cuadrado con la flecha) y después «Añadir a pantalla de inicio».", other: "Abre el menú del navegador y elige «Instalar aplicación» o «Añadir a pantalla de inicio».", later: "Ahora no" },
      notesT: "Resúmenes de tus clases", lastNote: "Resumen de tu última clase", vocabT: "Vocabulario", practiceT: "Para practicar", myVocab: "Tu vocabulario",
      myVocabLead: "Todo el vocabulario nuevo de tus clases, lo más reciente primero.", moreNotes: "Ver resúmenes anteriores", allNotes: "Ver todos los resúmenes", noteMark: "con resumen",
      attach: "Adjuntar archivo o foto", tooBig: "El archivo pesa más de 20 MB.",
      vHome: "Inicio", vClasses: "Clases", vStudy: "Estudio", vChat: "Chat", vAccount: "Cuenta", heroKick: "Tu próxima clase", heroNow: "Empieza ahora", heroLive: "En curso",
      inMin: (n) => `en ${n} min`, inH: (n) => `en ${n} h`, tomorrow: "mañana", inDays: (n) => `en ${n} días`, seeAll: "Ver todas tus clases", heroNone: "No tienes clases en las próximas semanas.",
      statDone: "Clases dadas", statTasks: "Tareas pendientes", statTut: "Tutorías libres", minShort: "min", tasksDue: (n) => n === 1 ? "Tienes 1 tarea pendiente" : `Tienes ${n} tareas pendientes`, openTasks: "Ver tareas", plan: "Tu plan",
      learnerOf: (n) => `Área de ${n}`, consent: (n) => `Soy el padre, la madre o el tutor legal de ${n} y autorizo que MINAMI PROJECT trate sus datos para darle las clases, según la política de privacidad.`,
      consentReq: "Para continuar, marca la casilla de autorización.", curUnit: "Vais por la", next: "Próximas clases", hist: "Clases dadas", histCount: (n) => n === 1 ? "1 clase en el último año" : `${n} clases en el último año`, histNone: "Aquí irán apareciendo las clases que vayas dando.", histSee: "Ver el historial", histMonth: (n) => n === 1 ? "1 clase" : `${n} clases`, sending: "Enviando…", sendFail: "No se ha enviado. Vuelve a intentarlo.", noNext: "No hay clases programadas en las próximas semanas.", cancelled: "Cancelada", movedTag: "Cambiada de hora",
      yourTime: "Horas en tu zona horaria", groupClass: "Clase en grupo", privClass: "Clase privada", addCal: "Añadir a tu calendario",
      addCalHelp: "Suscríbete una vez y tus clases aparecerán en tu calendario, con el enlace de Meet. Si una clase se cancela o cambia, se actualiza sola (Google puede tardar unas horas).",
      gcal: "Google Calendar", ical: "Apple / Outlook", copyLink: "Copiar enlace", copied: "Copiado", join: "Entrar", tutoringClass: "Tutoría", yourTimeShort: "tu hora", inSpain: "en España", dayN: ["", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"],
      chat: "Chat", chatTitle: "Chat con tu profesora", chatPh: "Escribe un mensaje…", chatSend: "Enviar", chatEmpty: "Escribe aquí tus dudas. Tu profesora te responde en menos de 24 horas.", chatClose: "Cerrar", chatSeen: "Visto", chatSub: "Suele responder en menos de 24 h", today: "Hoy", yesterday: "Ayer", chatTeacher: "Profesora", chatYou: "Tú",
      schTitle: "Tu horario", schWeekly: "Proponer horario fijo de las privadas", schAvail: "Indicar mi disponibilidad para el grupo", schMove: "Proponer otro horario",
      schPickWeekly: (n) => `Elige ${n === 1 ? "1 hueco" : n + " huecos"} a la semana para tus clases privadas (50 min).`, schPickAvail: "Marca las horas a las que podrías tener clase (puedes marcar varias).", schPickMove: "Elige la nueva fecha y hora para esa clase.",
      schNote: "Nota para tu profesora (opcional)", schSend: "Enviar propuesta", schCancel: "Cancelar", schSent: "Propuesta enviada. Tu profesora te responderá por el chat.", schAvailSaved: "Disponibilidad guardada.",
      schNone: "No hay huecos libres en esas fechas. Escríbele a tu profesora por el chat.", schYour: "Tus propuestas", schPending: "Pendiente", schAccepted: "Aceptada", schRejected: "No es posible", schTaken: "Ese hueco ya no está libre. Elige otro.",
      schCurrent: "Horario actual", schWithdraw: "Retirar", schMyAvail: "Tu disponibilidad",
      tutTitle: "Tutorías", tutLeft: (n, q, mo) => `Te quedan ${n} de ${q} tutorías en ${mo}.`, tutMine: "Tus tutorías reservadas", tutPick: "Elige un hueco",
      tutNone: "No hay huecos libres en las próximas 3 semanas. Escribe a tu profesora si lo necesitas.", tutBook: "Reservar", tutConfirm: (w) => `¿Reservar la tutoría del ${w}?`,
      tutCancel: "Cancelar", tutCancelQ: "¿Cancelar esta tutoría? El hueco quedará libre para otra persona.", tutTooLate: "Quedan menos de 24 horas: ya no se puede cancelar desde aquí. Escribe a tu profesora.",
      tutTaken: "Ese hueco acaba de reservarse. Elige otro.", tutFull: "Ya has reservado todas tus tutorías de ese mes.", tutRule: (h) => `Duración: 30 min. Puedes cancelar hasta ${h} horas antes.`,
      tutMonthFull: "completo", tutOk: "Tutoría reservada. Te llegará la invitación con el enlace de Meet.", invites: (e) => `Recibes las clases como invitaciones de calendario en ${e}. Acéptalas y aparecerán en tu calendario; si una clase cambia, se actualiza sola.`, curUnitMe: "Vas por la", book: "Reservar tutoría", bookHelp: "Reserva tus 2 tutorías de 30 min del mes."
    },
    en: {
      area: "Student area", login: "Sign in", email: "Email", password: "Password", logout: "Sign out",
      loginHelp: `No access yet or forgot your password? Write to <a href="mailto:${DATA.email}">${DATA.email}</a> and I'll send you a new link.`,
      badLogin: "Wrong email or password.", tooMany: "Too many attempts. Wait 15 minutes and try again.",
      hello: (n) => `Hi, ${n}`, actTitle: (n) => `Hi, ${n}. Create your password`,
      actLead: "You'll use it to enter your student area: your classes, materials and homework.",
      pw2: "Repeat password", pwRule: "At least 10 characters.", pwMismatch: "Passwords don't match.", weak: "Your password must be at least 10 characters.",
      save: "Save", create: "Create password and sign in", inviteBad: "This link has already been used or has expired. Ask your teacher for a new one.",
      contracted: "Your plan", noEnr: "You don't have a course assigned yet. If you've just booked, your teacher will activate it shortly.",
      perMonth: "/month", founder: "Founding price", offTxt: (x) => `You save ${x} a month for as long as you keep your subscription.`, endsOnly: (d) => `You have classes until ${d}.`, endsOn: (d) => `You have cancelled the renewal: you have classes until ${d}.`, endsHelp: "If you change your mind, you can reactivate it before that date in “Subscription and invoices”.", group: "Group", schedule: "Schedule", starts: "Starts on", joinClass: "Join class", joinPrivate: "Join private class",
      privN: (n) => `${n} private 50-min classes a month`, privAddon: (n) => `+ ${n} private 50-min classes a month`, privSchedule: "Your private class schedule",
      tbd: "Your teacher will confirm the schedule.", manage: "Subscription and invoices", manageHelp: "Change your card, download invoices or cancel your subscription.",
      tasks: "Homework", taskFiles: "Homework files", noTasks: "No homework for now.", unit: (n) => `Unit ${n}`, general: "General", due: "Due by",
      st_todo: "To do", st_sent: "Submitted", st_done: "Corrected", yourAnswer: "Your answer", attach: "Attach a file (optional, max. 20 MB)",
      send: "Submit", resend: "Submit again", sent: "Submitted. Your teacher will correct it in your next tutorial or sooner.",
      yourFile: "Your file", feedback: "Your teacher's correction", fbFile: "Corrected file", correctedOn: "Corrected on",
      materials: "Materials", noMat: "No materials yet.", open: "Open", download: "Download", account: "Your account",
      changePw: "Change password", currentPw: "Current password", newPw: "New password", pwChanged: "Password changed.",
      tooBig: "The file is larger than 20 MB.", error: "Something went wrong. Please try again.", sending: "Sending…",
      emptyTask: "Write your answer or attach a file.", locked: "This homework has already been corrected.",
      forgot: "Forgot your password?", forgotTitle: "Reset your password", forgotLead: "Enter the email you signed up with and we'll send you a link to choose a new password.",
      sendLink: "Send link", forgotSent: "If there's an account with that email, we've just sent you the link. Check your spam folder too.", backLogin: "← Back to sign in",
      resetTitle: (n) => `Hi, ${n}. Choose a new password`, resetBtn: "Save and sign in",
      inst: { title: "Install the MINAMI app", lead: "Your classes one tap away, full screen, no need to look for the website.", btn: "Install", ios: "On iPhone: tap Share (the square with the arrow), then “Add to Home Screen”.", other: "Open your browser menu and choose “Install app” or “Add to Home Screen”.", later: "Not now" },
      notesT: "Your class summaries", lastNote: "Summary of your last class", vocabT: "Vocabulary", practiceT: "To practise", myVocab: "Your vocabulary",
      myVocabLead: "All the new vocabulary from your classes, most recent first.", moreNotes: "See earlier summaries", allNotes: "See all summaries", noteMark: "with summary",
      attach: "Attach a file or photo", tooBig: "The file is larger than 20 MB.",
      vHome: "Home", vClasses: "Classes", vStudy: "Study", vChat: "Chat", vAccount: "Account", heroKick: "Your next class", heroNow: "Starting now", heroLive: "In progress",
      inMin: (n) => `in ${n} min`, inH: (n) => `in ${n} h`, tomorrow: "tomorrow", inDays: (n) => `in ${n} days`, seeAll: "See all your classes", heroNone: "No classes scheduled in the coming weeks.",
      statDone: "Classes taken", statTasks: "Tasks to do", statTut: "Tutorials left", minShort: "min", tasksDue: (n) => n === 1 ? "You have 1 task to do" : `You have ${n} tasks to do`, openTasks: "See tasks", plan: "Your plan",
      learnerOf: (n) => `${n}'s area`, consent: (n) => `I am ${n}'s parent or legal guardian and I authorise MINAMI PROJECT to process their data to teach the classes, as set out in the privacy policy.`,
      consentReq: "To continue, tick the authorisation box.", curUnit: "Currently on", next: "Upcoming classes", hist: "Classes taken", histCount: (n) => n === 1 ? "1 class in the last year" : `${n} classes in the last year`, histNone: "Your classes will appear here as you take them.", histSee: "See history", histMonth: (n) => n === 1 ? "1 class" : `${n} classes`, sending: "Sending…", sendFail: "Not sent. Please try again.", noNext: "No classes scheduled in the coming weeks.", cancelled: "Cancelled", movedTag: "Rescheduled",
      yourTime: "Times shown in your time zone", groupClass: "Group class", privClass: "Private class", addCal: "Add to your calendar",
      addCalHelp: "Subscribe once and your classes will appear in your calendar with the Meet link. If a class is cancelled or moved, it updates by itself (Google may take a few hours).",
      gcal: "Google Calendar", ical: "Apple / Outlook", copyLink: "Copy link", copied: "Copied", join: "Join", tutoringClass: "Tutorial", yourTimeShort: "your time", inSpain: "in Spain", dayN: ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
      chat: "Chat", chatTitle: "Chat with your teacher", chatPh: "Write a message…", chatSend: "Send", chatEmpty: "Write your questions here. Your teacher replies within 24 hours.", chatClose: "Close", chatSeen: "Seen", chatSub: "Usually replies within 24 h", today: "Today", yesterday: "Yesterday", chatTeacher: "Teacher", chatYou: "You",
      schTitle: "Your schedule", schWeekly: "Propose a fixed schedule for private classes", schAvail: "Tell us when you can attend a group", schMove: "Propose another time",
      schPickWeekly: (n) => `Pick ${n === 1 ? "1 time" : n + " times"} a week for your private classes (50 min).`, schPickAvail: "Tick the times when you could have class (you can tick several).", schPickMove: "Pick the new date and time for that class.",
      schNote: "Note for your teacher (optional)", schSend: "Send proposal", schCancel: "Cancel", schSent: "Proposal sent. Your teacher will reply in the chat.", schAvailSaved: "Availability saved.",
      schNone: "No free times on those dates. Write to your teacher in the chat.", schYour: "Your proposals", schPending: "Pending", schAccepted: "Accepted", schRejected: "Not possible", schTaken: "That time is no longer free. Pick another one.",
      schCurrent: "Current schedule", schWithdraw: "Withdraw", schMyAvail: "Your availability",
      tutTitle: "Tutorials", tutLeft: (n, q, mo) => `You have ${n} of ${q} tutorials left in ${mo}.`, tutMine: "Your booked tutorials", tutPick: "Pick a time",
      tutNone: "No free times in the next 3 weeks. Write to your teacher if you need one.", tutBook: "Book", tutConfirm: (w) => `Book the tutorial on ${w}?`,
      tutCancel: "Cancel", tutCancelQ: "Cancel this tutorial? The time will be free for someone else.", tutTooLate: "Less than 24 hours left: it can't be cancelled here. Write to your teacher.",
      tutTaken: "That time has just been booked. Pick another one.", tutFull: "You've already booked all your tutorials for that month.", tutRule: (h) => `Length: 30 min. You can cancel up to ${h} hours before.`,
      tutMonthFull: "full", tutOk: "Tutorial booked. You'll get the invitation with the Meet link.", invites: (e) => `You get your classes as calendar invitations at ${e}. Accept them and they'll appear in your calendar; if a class changes, it updates by itself.`, curUnitMe: "You're on", book: "Book a tutorial", bookHelp: "Book your two 30-min tutorials this month."
    }
  };
  const t = (k, ...a) => { const v = T[lang][k]; return typeof v === "function" ? v(...a) : v; };

  let lastLoad = 0, chatUnread = 0;
  let view = ["inicio", "clases", "estudio", "cuenta"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "inicio";
  function go(v) {
    if (v === "chat") return toggleChat(true);
    view = v;
    main.querySelectorAll(".app-view").forEach((el) => { el.hidden = el.dataset.v !== v; });
    main.querySelectorAll(".app-nav [data-view]").forEach((b) => b.toggleAttribute("aria-current", b.dataset.view === v));
    main.querySelectorAll(".app-nav [aria-current]").forEach((b) => b.setAttribute("aria-current", "page"));
    try { history.replaceState(null, "", v === "inicio" ? location.pathname + location.search : "#" + v); } catch {}
    window.scrollTo(0, 0);
  }
  let me = null, data = null, status = {}, calUrl = "", tut = null, tutPick = null, props = null, picker = null;

  function setLang(l, persist = true) {
    lang = l;
    document.documentElement.lang = l;
    try { localStorage.setItem("mp-lang", l); } catch {}
    if (persist && me) api("/api/me", { method: "PUT", json: { lang: l } }).catch(() => {});
    render();
    chatLabels();
  }

  function renderTools() {
    document.getElementById("pArea").textContent = t("area");
    document.documentElement.lang = lang;
    document.title = t("area") + " | MINAMI PROJECT";
    document.querySelector('link[rel="manifest"]').href = lang === "en" ? "/portal/manifest-en.webmanifest" : "/portal/manifest.webmanifest";
    tools.innerHTML = `
      <div class="langs" role="group" aria-label="Idioma / Language">
        ${["es", "en"].map((l) => l === lang ? `<span class="on" aria-current="true">${l.toUpperCase()}</span>` : `<button type="button" data-lang="${l}" lang="${l}">${l.toUpperCase()}</button>`).join("")}
      </div>
      ${me ? `<button type="button" class="btn p-small" id="logout">${t("logout")}</button>` : ""}`;
  }

  const msg = (el, text, ok) => { el.textContent = text || ""; el.className = "p-msg" + (ok ? " ok-msg" : text ? " err-msg" : ""); };

  /* ---- Vistas ---- */
  function viewLogin() {
    main.innerHTML = `
      <section class="p-narrow">
        <h1 class="p-h1">${t("area")}</h1>
        <form id="loginForm" class="p-form" novalidate>
          <div><label for="lEmail">${t("email")}</label><input id="lEmail" type="email" autocomplete="username" required></div>
          <div><label for="lPw">${t("password")}</label><input id="lPw" type="password" autocomplete="current-password" required></div>
          <p class="p-msg" id="lMsg" role="alert"></p>
          <button class="btn btn-ink" type="submit">${t("login")}</button>
        </form>
        ${status.mailEnabled ? `<p class="p-help"><button type="button" class="link p-linkbtn" id="forgotBtn">${t("forgot")}</button></p>` : `<p class="small muted p-help">${t("loginHelp")}</p>`}
      </section>`;
    document.getElementById("forgotBtn")?.addEventListener("click", viewForgot);
    document.getElementById("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const m = document.getElementById("lMsg"), btn = e.target.querySelector("button");
      btn.disabled = true; msg(m, "");
      try {
        const r = await api("/api/login", { method: "POST", json: { email: document.getElementById("lEmail").value, password: document.getElementById("lPw").value } });
        MP.cache.clear();
        if (r.user.role === "admin") { location.href = "/portal/admin/"; return; }
        await boot();
      } catch (err) {
        msg(m, err.status === 429 ? t("tooMany") : err.status === 401 ? t("badLogin") : t("error"));
        btn.disabled = false;
      }
    });
  }

  function viewForgot() {
    main.innerHTML = `
      <section class="p-narrow">
        <h1 class="p-h1">${t("forgotTitle")}</h1>
        <p class="muted">${t("forgotLead")}</p>
        <form id="forgotForm" class="p-form" novalidate>
          <div><label for="fEmail">${t("email")}</label><input id="fEmail" type="email" autocomplete="email" required></div>
          <p class="p-msg" role="alert"></p>
          <button class="btn btn-ink" type="submit">${t("sendLink")}</button>
        </form>
        <p class="p-help"><button type="button" class="back" id="backLogin">${t("backLogin")}</button></p>
      </section>`;
    document.getElementById("backLogin").addEventListener("click", viewLogin);
    document.getElementById("forgotForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const m = e.target.querySelector(".p-msg"), btn = e.target.querySelector("button");
      btn.disabled = true;
      try {
        await api("/api/forgot", { method: "POST", json: { email: document.getElementById("fEmail").value } });
        msg(m, t("forgotSent"), true);
      } catch { msg(m, t("error")); btn.disabled = false; }
    });
  }

  async function viewActivate(token) {
    let inv;
    try { inv = await api("/api/invite?t=" + encodeURIComponent(token)); }
    catch { main.innerHTML = `<section class="p-narrow"><h1 class="p-h1">${t("area")}</h1><p>${t("inviteBad")}</p><p class="small muted">${t("loginHelp")}</p></section>`; return; }
    if (!params.get("lang") && inv.lang && inv.lang !== lang) { lang = inv.lang; renderTools(); }
    main.innerHTML = `
      <section class="p-narrow">
        <h1 class="p-h1">${esc(t(inv.reset ? "resetTitle" : "actTitle", inv.name.split(" ")[0]))}</h1>
        ${inv.reset ? "" : `<p class="muted">${t("actLead")}</p>`}
        <form id="actForm" class="p-form" novalidate>
          <div><label for="aEmail">${t("email")}</label><input id="aEmail" type="email" value="${esc(inv.email)}" autocomplete="username" readonly></div>
          <div><label for="aPw">${t("password")}</label><input id="aPw" type="password" autocomplete="new-password" minlength="10" required><p class="small muted p-hint">${t("pwRule")}</p></div>
          <div><label for="aPw2">${t("pw2")}</label><input id="aPw2" type="password" autocomplete="new-password" required></div>
          ${inv.learner && !inv.reset ? `<label class="check"><input type="checkbox" id="aConsent"> <span>${esc(t("consent", inv.learner))} <a href="${lang === "en" ? "/en/privacy-policy/" : "/es/privacidad/"}" target="_blank" rel="noopener">${lang === "en" ? "Privacy policy" : "Política de privacidad"}</a></span></label>` : ""}
          <p class="p-msg" id="aMsg" role="alert"></p>
          <button class="btn btn-ink" type="submit">${t(inv.reset ? "resetBtn" : "create")}</button>
        </form>
      </section>`;
    document.getElementById("actForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const m = document.getElementById("aMsg"), p1 = document.getElementById("aPw").value, p2 = document.getElementById("aPw2").value;
      if (p1.length < 10) return msg(m, t("weak"));
      if (p1 !== p2) return msg(m, t("pwMismatch"));
      const c = document.getElementById("aConsent");
      if (c && !c.checked) return msg(m, t("consentReq"));
      try {
        await api("/api/activate", { method: "POST", json: { token, password: p1, consent: c ? c.checked : undefined } });
        params.delete("t");
        history.replaceState(null, "", "/portal/");
        await boot();
      } catch (err) { msg(m, err.code === "invite_invalid" ? t("inviteBad") : err.code === "consent_required" ? t("consentReq") : t("error")); }
    });
  }

  /* Zona horaria del alumno: el horario fijo (en hora de España) se muestra en su hora */
  const myTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  const isMadrid = () => !myTz || new Date().toLocaleString("en", { timeZone: myTz }) === new Date().toLocaleString("en", { timeZone: "Europe/Madrid" });
  const localSched = (slots) => {
    const parts = slots.map((x) => { const ms = weeklyMs(x.d, x.t); return `${wkLabel(ms)} ${hm(ms)}`; });
    const es = slots.map((x) => `${t("dayN")[x.d]} ${x.t}`);
    return `${esc(parts.join(" · "))} <span class="muted">(${esc(t("yourTimeShort"))})</span><br><span class="muted small">${esc(es.join(" · "))} ${esc(t("inSpain"))}</span>`;
  };

  function enrollmentCard(e) {
    const p = program(e.program);
    const price = e.program === "private" ? DATA.prices["priv" + e.private_n] : DATA.prices[p.price];
    const extra = e.program !== "private" && e.private_n ? DATA.prices["priv" + e.private_n] : 0;
    const eur = (n) => { const v = Number.isInteger(n) ? String(n) : n.toFixed(2); return lang === "en" ? "€" + v : v.replace(".", ",") + " €"; };
    const off = Math.min(e.discount || 0, (price || 0) + extra); // cupón aplicado en Stripe
    const inc = p.lang && DATA.includes[p.lang] && e.program !== "private" ? DATA.includes[p.lang].items[lang] : [];
    // Ya en HTML: en su hora (con la de España debajo) si vive en otra zona horaria
    const gTxt = e.group ? (lang === "en" ? e.group.schedule_en || e.group.schedule_es : e.group.schedule_es || e.group.schedule_en) : "";
    const sched = e.group && e.group.slots?.length && !isMadrid() ? localSched(e.group.slots) : (gTxt ? richText(gTxt) : "");
    const privSched = e.private_slots?.length && !isMadrid() ? localSched(e.private_slots) : richText(e["private_schedule_" + lang] || "");
    return `
      <article class="p-card">
        <p class="p-kick">${esc(e.program === "private" ? "" : (p.lang === "ja" ? (lang === "en" ? "Japanese" : "Japonés") : (lang === "en" ? "Spanish" : "Español")) + " " + p.level)}</p>
        <h3>${esc(e.program === "private" ? t("privN", e.private_n) : p.name)}</h3>
        ${price ? `<p class="p-price">${off ? `<s class="muted">${eur(price + extra)}</s> ` : ""}${eur(price + extra - off)}<span class="muted">${t("perMonth")}</span></p>${off ? `<p class="p-off"><span class="p-st p-st-done">${esc(t("founder"))}</span> <span class="small">${esc(t("offTxt", eur(off)))}</span></p>` : ""}` : ""}
        ${e.ends_on ? `<p class="p-ends"><strong>${esc(t(e.renewable ? "endsOn" : "endsOnly", fmtDate(e.ends_on, lang)))}</strong>${e.renewable ? ` <span class="muted small">${esc(t("endsHelp"))}</span>` : ""}</p>` : ""}
        ${e.program !== "private" && e.private_n ? `<p>${esc(t("privAddon", e.private_n))}</p>` : ""}
        ${inc.length ? `<ul class="p-inc">${inc.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : ""}
        ${e.program !== "private" ? `
          <dl class="p-dl">
            ${e.group ? `<dt>${t("group")}</dt><dd>${esc(e.group.name)}</dd>` : ""}
            <dt>${t("schedule")}</dt><dd>${sched || t("tbd")}</dd>
            ${e.group && e.group.start_date ? `<dt>${t("starts")}</dt><dd>${esc(fmtDate(e.group.start_date, lang))}</dd>` : ""}
          </dl>
          ${e.current_unit ? `<p class="p-unitnow">${t(me.learner ? "curUnit" : "curUnitMe")} <strong>${esc(t("unit", e.current_unit))}</strong></p>` : ""}
          <div class="btn-row p-row">
            ${e.group && e.group.meet_url ? `<a class="btn btn-ink" href="${esc(safeUrl(e.group.meet_url))}" target="_blank" rel="noopener">${t("joinClass")}</a>` : ""}
            ${data.booking_url && !(tut && tut.enabled) ? `<a class="btn" href="${esc(safeUrl(data.booking_url))}" target="_blank" rel="noopener" title="${esc(t("bookHelp"))}">${t("book")}</a>` : ""}
          </div>` : ""}
        ${e.private_n ? `
          <dl class="p-dl">
            <dt>${t("privSchedule")}</dt><dd>${privSched || t("tbd")}</dd>
          </dl>
          ${e.private_meet ? `<a class="btn ${e.program === "private" ? "btn-ink" : ""}" href="${esc(safeUrl(e.private_meet))}" target="_blank" rel="noopener">${t("joinPrivate")}</a>` : ""}` : ""}
      </article>`;
  }

  function taskItem(a) {
    const status = a.corrected_at ? "done" : a.sub_id ? "sent" : "todo";
    const overdue = status === "todo" && a.due && a.due < new Date().toISOString().slice(0, 10);
    return `
      <details class="p-task" data-status="${status}" ${status === "todo" ? "" : ""}>
        <summary>
          <span class="p-task-t">${esc(a.title)}<span class="muted small"> · ${a.unit ? esc(t("unit", a.unit)) : t("general")}${a.due ? ` · ${t("due")} ${esc(fmtDate(a.due, lang))}` : ""}</span></span>
          <span class="p-st p-st-${status}${overdue ? " p-late" : ""}">${t("st_" + status)}</span>
        </summary>
        <div class="p-task-b">
          ${a.instructions ? `<div class="p-instr">${richText(a.instructions)}</div>` : ""}
          ${a.files?.length ? `<p class="p-lbl">${t("taskFiles")}</p><ul class="p-files">${a.files.map((x) => `<li><a class="link" href="/api/files/task/${x.id}">${esc(x.name)}</a> <span class="muted small">${esc(fmtSize(x.size))}</span></li>`).join("")}</ul>` : ""}
          ${status === "done" ? `
            ${a.sub_text ? `<p class="p-lbl">${t("yourAnswer")}</p><div class="p-quote">${richText(a.sub_text)}</div>` : ""}
            ${a.sub_filename ? `<p><a class="link" href="/api/files/submission/${a.sub_id}">${t("yourFile")}: ${esc(a.sub_filename)}</a></p>` : ""}
            <div class="p-fb">
              <p class="p-lbl">${t("feedback")} <span class="muted small">· ${t("correctedOn")} ${esc(fmtDate(a.corrected_at, lang))}</span></p>
              ${a.feedback ? `<div>${richText(a.feedback)}</div>` : ""}
              ${a.fb_filename ? `<p><a class="link" href="/api/files/feedback/${a.sub_id}">${t("fbFile")}: ${esc(a.fb_filename)}</a></p>` : ""}
            </div>` : `
            <form class="p-form p-sub" data-task="${a.id}" novalidate>
              <div><label for="tx${a.id}">${t("yourAnswer")}</label><textarea id="tx${a.id}" name="text">${esc(a.sub_text || "")}</textarea></div>
              ${a.sub_filename ? `<p class="small"><a class="link" href="/api/files/submission/${a.sub_id}">${t("yourFile")}: ${esc(a.sub_filename)}</a></p>` : ""}
              <div><label for="tf${a.id}">${t("attach")}</label><input id="tf${a.id}" name="file" type="file"></div>
              <p class="p-msg" role="alert"></p>
              <button class="btn btn-ink" type="submit">${status === "sent" ? t("resend") : t("send")}</button>
            </form>`}
        </div>
      </details>`;
  }

  function materialsBlock(list) {
    if (!list.length) return `<p class="muted">${t("noMat")}</p>`;
    const byUnit = new Map();
    list.forEach((m) => { const k = m.unit ?? 0; if (!byUnit.has(k)) byUnit.set(k, []); byUnit.get(k).push(m); });
    const keys = [...byUnit.keys()].sort((a, b) => (a === 0) - (b === 0) || a - b);
    return keys.map((k) => `
      <div class="p-unit">
        <h3 class="p-h3">${k ? esc(t("unit", k)) : t("general")}</h3>
        <ul class="p-list">${byUnit.get(k).map((m) => `
          <li>
            <span>${esc(m.title)}${m.kind === "file" && m.size ? `<span class="muted small"> · ${esc(fmtSize(m.size))}</span>` : ""}</span>
            ${m.kind === "link"
              ? `<a class="link" href="${esc(safeUrl(m.url))}" target="_blank" rel="noopener">${t("open")}</a>`
              : `<a class="link" href="/api/files/material/${m.id}">${t("download")}</a>`}
          </li>`).join("")}
        </ul>
      </div>`).join("");
  }

  /* ---- Propuestas de horario ---- */
  const L = () => (lang === "en" ? "en-GB" : "es-ES");
  const MAD = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Madrid", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const madOffset = (ms) => { const p = Object.fromEntries(MAD.formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(ms / 6e4) * 6e4; };
  const madToMs = (local) => { const g = Date.parse(local + ":00Z"); let ms = g - madOffset(g); return g - madOffset(ms); };
  const madToday = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });
  // Próxima fecha (hora de España) de un día de la semana y hora, para mostrarlo en la hora del alumno
  const weeklyMs = (d, tm) => { let day = madToday(); for (let i = 0; i < 8; i++) { const wd = new Date(day + "T00:00:00Z").getUTCDay() || 7; if (wd === d && i > 0) break; day = new Date(Date.parse(day + "T00:00:00Z") + 864e5).toISOString().slice(0, 10); } return madToMs(`${day}T${tm}`); };
  const wkLabel = (ms) => new Date(ms).toLocaleDateString(L(), { weekday: "long" });
  const dayLabel = (ms) => new Date(ms).toLocaleDateString(L(), { weekday: "long", day: "numeric", month: "long" });
  const hm = (ms) => new Date(ms).toLocaleTimeString(L(), { hour: "2-digit", minute: "2-digit" });
  const propText = (p) => {
    if (p.kind === "move") return `${dayLabel(madToMs(p.data.orig))} ${hm(madToMs(p.data.orig))} → ${dayLabel(madToMs(p.data.new_start))} ${hm(madToMs(p.data.new_start))}`;
    return p.data.slots.map((x) => { const ms = weeklyMs(x.d, x.t); return `${wkLabel(ms)} ${hm(ms)}`; }).join(" · ");
  };
  function scheduleBlock() {
    const privs = data.enrollments.filter((e) => e.private_n > 0);
    const noGroup = data.enrollments.filter((e) => e.program !== "private" && !e.group);
    if (!privs.length && !noGroup.length) return "";
    const list = (props?.proposals || []).filter((p) => p.kind !== "availability").slice(0, 6);
    const st = (p) => p.status === "pending" ? `<span class="p-st p-st-todo">${t("schPending")}</span>` : p.status === "accepted" ? `<span class="p-st p-st-done">${t("schAccepted")}</span>` : `<span class="p-st p-st-off">${t("schRejected")}</span>`;
    let pick = "";
    if (picker) {
      const groups = new Map();
      picker.options.forEach((o) => {
        const ms = o.startMs ?? weeklyMs(o.d, o.t);
        const k = picker.kind === "move" ? dayLabel(ms) : wkLabel(ms);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push({ ...o, ms, key: o.start || `${o.d}|${o.t}` });
      });
      const help = picker.kind === "weekly" ? t("schPickWeekly", picker.perWeek) : picker.kind === "move" ? t("schPickMove") : t("schPickAvail");
      pick = `
        <div class="p-box p-picker">
          <p>${esc(help)} <span class="muted small">(${esc(t("yourTime"))})</span></p>
          ${picker.options.length ? [...groups.entries()].map(([g, os]) => `
            <div class="p-tutday"><span class="p-tutd">${esc(g)}</span><div class="p-tutslots">${os.map((o) =>
              `<button type="button" class="p-chip ${picker.sel.has(o.key) ? "is-on" : ""}" data-pick="${esc(o.key)}" aria-pressed="${picker.sel.has(o.key)}">${esc(hm(o.ms))}</button>`).join("")}</div></div>`).join("")
            : `<p class="muted">${t("schNone")}</p>`}
          ${picker.kind !== "availability" ? `<div style="margin-top:1rem"><label for="schNote">${t("schNote")}</label><textarea id="schNote" rows="2"></textarea></div>` : ""}
          <p class="p-msg" id="schMsg" role="alert"></p>
          <div class="btn-row p-row"><button type="button" class="btn btn-ink p-small" data-sch-send>${t("schSend")}</button><button type="button" class="btn p-small" data-sch-close>${t("schCancel")}</button></div>
        </div>`;
    }
    return `
      <section class="p-sec" id="horario">
        <h2 class="p-h2">${t("schTitle")}</h2>
        <p class="p-msg" id="schOk" role="status"></p>
        <div class="btn-row p-row">
          ${privs.map((e) => `<button type="button" class="btn p-small" data-sch="weekly" data-enr="${e.id}">${t("schWeekly")}</button>`).join("")}
          ${noGroup.length ? `<button type="button" class="btn p-small" data-sch="availability">${t("schAvail")}</button>` : ""}
        </div>
        ${props?.availability?.length && noGroup.length ? `<p class="small muted">${t("schMyAvail")}: ${esc(props.availability.map((x) => { const ms = weeklyMs(x.d, x.t); return `${wkLabel(ms)} ${hm(ms)}`; }).join(" · "))}</p>` : ""}
        ${pick}
        ${list.length ? `<p class="p-lbl" style="margin-top:1.2rem">${t("schYour")}</p><ul class="p-next">${list.map((p) => `
          <li><span>${esc(propText(p))}${p.reply ? `<br><span class="muted small">${esc(p.reply)}</span>` : ""}</span>
            <span>${st(p)}${p.status === "pending" ? ` · <button type="button" class="link p-linkbtn" data-sch-withdraw="${p.id}">${t("schWithdraw")}</button>` : ""}</span></li>`).join("")}</ul>` : ""}
      </section>`;
  }

  function tutBlock() {
    if (!tut || !tut.enabled) return "";
    const L = lang === "en" ? "en-GB" : "es-ES";
    const moKey = (ms) => { const d = new Date(ms); return d.toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" }).slice(0, 7); };
    const moName = (key) => new Date(key + "-15T12:00:00Z").toLocaleDateString(L, { month: "long" });
    const left = (key) => Math.max(0, tut.quota - (tut.used[key] || 0));
    const nowKey = moKey(Date.now());
    const dayKey = (ms) => new Date(ms).toLocaleDateString(L, { weekday: "long", day: "numeric", month: "long" });
    const time = (ms) => new Date(ms).toLocaleTimeString(L, { hour: "2-digit", minute: "2-digit" });
    const byDay = new Map();
    tut.free.forEach((x) => { const k = dayKey(x.startMs); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(x); });
    return `
      <section class="p-sec" id="tutorias">
        <h2 class="p-h2">${t("tutTitle")}</h2>
        <p>${esc(t("tutLeft", left(nowKey), tut.quota, moName(nowKey)))} <span class="muted small">${esc(t("tutRule", tut.noticeHours))}</span></p>
        <p class="p-msg" id="tutMsg" role="status"></p>
        ${tut.mine.length ? `<p class="p-lbl">${t("tutMine")}</p><ul class="p-next">${tut.mine.map((b) => `
          <li><span><strong>${esc(dayKey(b.startMs))} · ${esc(time(b.startMs))}</strong></span>
            <span>${b.meet ? `<a class="link" href="${esc(safeUrl(b.meet))}" target="_blank" rel="noopener">${t("join")}</a> · ` : ""}${b.canCancel ? `<button type="button" class="link p-linkbtn" data-tut-cancel="${b.id}">${t("tutCancel")}</button>` : ""}</span></li>`).join("")}</ul>` : ""}
        <p class="p-lbl" style="margin-top:1.4rem">${t("tutPick")} <span class="muted small">(${esc(t("yourTime"))})</span></p>
        ${byDay.size ? [...byDay.entries()].map(([d, list]) => `
          <div class="p-tutday"><span class="p-tutd">${esc(d)}</span><div class="p-tutslots">${list.map((x) => {
            const full = left(moKey(x.startMs)) <= 0;
            return `<button type="button" class="p-chip" data-tut-book="${esc(x.start)}" data-ms="${x.startMs}" ${full ? "disabled" : ""} title="${full ? esc(t("tutMonthFull")) : ""}">${esc(time(x.startMs))}</button>`;
          }).join("")}</div></div>`).join("") : `<p class="muted">${t("tutNone")}</p>`}
      </section>`;
  }

  const kindLabel = (x) => x.kind === "group" ? t("groupClass") : x.kind === "tutoring" ? t("tutoringClass") : t("privClass");
  const LL = () => (lang === "en" ? "en-GB" : "es-ES");
  function dateBadge(ms) {
    const d = new Date(ms);
    return `<span class="p-evd" aria-hidden="true"><span>${esc(d.toLocaleDateString(LL(), { weekday: "short" }).replace(".", ""))}</span><strong>${d.getDate()}</strong><span>${esc(d.toLocaleDateString(LL(), { month: "short" }).replace(".", ""))}</span></span>`;
  }
  function evRow(x) {
    const off = x.status === "cancelled";
    const full = new Date(x.startMs).toLocaleString(LL(), { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
    return `
      <li class="p-ev ${off ? "is-off" : ""}">
        ${dateBadge(x.startMs)}
        <span class="p-evb"><strong>${esc(new Date(x.startMs).toLocaleTimeString(LL(), { hour: "2-digit", minute: "2-digit" }))}</strong> · ${esc(kindLabel(x))} <span class="muted small">· ${x.minutes} ${t("minShort")}</span>
          <span class="sr-only">${esc(full)}</span>
          ${off ? ` <span class="p-st p-st-off">${t("cancelled")}</span>` : x.status === "moved" ? ` <span class="p-st p-st-sent">${t("movedTag")}</span>` : ""}
          ${x.kind === "private" && !off && x.startMs - Date.now() > 24 * 3600e3 ? `<br><button type="button" class="link p-linkbtn small" data-sch="move" data-enr="${x.ref}" data-orig="${esc(x.orig)}">${t("schMove")}</button>` : ""}</span>
        ${!off && x.meet ? `<a class="btn p-small p-evgo" href="${esc(safeUrl(x.meet))}" target="_blank" rel="noopener">${t("join")}</a>` : ""}
      </li>`;
  }
  const relTime = (ms, mins) => {
    const d = ms - Date.now();
    if (d <= 0) return Date.now() < ms + mins * 6e4 ? t("heroLive") : "";
    if (d < 15 * 6e4) return t("heroNow");
    if (d < 60 * 6e4) return t("inMin", Math.round(d / 6e4));
    if (d < 20 * 3600e3) return t("inH", Math.round(d / 3600e3));
    const days = Math.round((new Date(new Date(ms).toDateString()) - new Date(new Date().toDateString())) / 864e5);
    return days <= 1 ? t("tomorrow") : t("inDays", days);
  };
  function heroBlock() {
    const x = (data.upcoming || []).find((y) => y.status !== "cancelled");
    if (!x) return `<div class="p-hero is-empty"><p class="p-hero-k">${t("heroKick")}</p><p>${t("heroNone")}</p></div>`;
    const d = new Date(x.startMs);
    const day = d.toLocaleDateString(LL(), { weekday: "long", day: "numeric", month: "long" });
    return `
      <div class="p-hero">
        <p class="p-hero-k">${t("heroKick")} <span class="p-hero-rel">${esc(relTime(x.startMs, x.minutes))}</span></p>
        <p class="p-hero-d">${esc(day.charAt(0).toUpperCase() + day.slice(1))}</p>
        <p class="p-hero-t">${esc(d.toLocaleTimeString(LL(), { hour: "2-digit", minute: "2-digit" }))} · ${esc(kindLabel(x))} · ${x.minutes} ${t("minShort")}</p>
        <div class="p-hero-a">
          ${x.meet ? `<a class="btn btn-ink" href="${esc(safeUrl(x.meet))}" target="_blank" rel="noopener">${t("join")}</a>` : ""}
          <button type="button" class="btn" data-goto="clases">${t("seeAll")}</button>
        </div>
      </div>`;
  }
  function statsBlock() {
    const pending = data.assignments.filter((a) => !a.sub_id).length;
    const moKey = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" }).slice(0, 7);
    const tiles = [
      [t("statDone"), (data.history || []).length, "clases"],
      [t("statTasks"), pending, "estudio"],
      ...(tut && tut.enabled ? [[t("statTut"), `${Math.max(0, tut.quota - (tut.used[moKey] || 0))}/${tut.quota}`, "clases"]] : [])
    ];
    return `<div class="p-stats">${tiles.map(([l, n, v]) => `<button type="button" class="p-stat" data-goto="${v}"><strong>${esc(n)}</strong><span>${esc(l)}</span></button>`).join("")}</div>`;
  }
  function navBlock() {
    const items = [["inicio", "home", t("vHome")], ["clases", "cal", t("vClasses")], ["estudio", "book", t("vStudy")], ["chat", "chat", t("vChat")], ["cuenta", "user", t("vAccount")]];
    const pending = data.assignments.filter((a) => !a.sub_id).length;
    return `<nav class="app-nav" aria-label="${esc(t("area"))}">${items.map(([k, ic, l]) => `
      <button type="button" data-view="${k}" ${k === view ? 'aria-current="page"' : ""}>${MP.icon(ic)}<span>${esc(l)}</span>${k === "chat" ? `<span class="p-count app-badge" id="chatBadge" ${chatUnread ? "" : "hidden"}>${chatUnread || ""}</span>` : k === "estudio" && pending ? `<span class="p-count app-badge">${pending}</span>` : ""}</button>`).join("")}
    </nav>`;
  }

  function nextBlock() {
    const up = data.upcoming || [];
    const hasSlots = up.length > 0;
    const when = (ms) => new Date(ms).toLocaleString(lang === "en" ? "en-GB" : "es-ES", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
    const webcal = calUrl ? calUrl.replace(/^https?:/, "webcal:") : "";
    return `
      <section class="p-sec p-first">
        <h2 class="p-h2">${t("next")}</h2>
        ${hasSlots ? `<p class="small muted">${t("yourTime")} (${esc(MP.tzCity(Intl.DateTimeFormat().resolvedOptions().timeZone, lang))})</p>
        <ul class="p-evs">${up.map((x) => evRow(x)).join("")}</ul>` : `<p class="muted">${t("noNext")}</p>`}
        ${data.googleInvites && hasSlots ? `<p class="small muted p-subcal">${esc(t("invites", me.email))}</p>` : ""}
        ${calUrl && hasSlots && !data.googleInvites ? `
        <div class="p-subcal">
          <p class="p-lbl">${t("addCal")}</p>
          <p class="small muted">${t("addCalHelp")}</p>
          <div class="btn-row p-row">
            <a class="btn btn-ink p-small" href="https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}" target="_blank" rel="noopener">${t("gcal")}</a>
            <a class="btn p-small" href="${esc(webcal)}">${t("ical")}</a>
            <button type="button" class="btn p-small" data-copy="${esc(calUrl)}">${t("copyLink")}</button>
          </div>
        </div>` : ""}
      </section>`;
  }

  function noteCard(x) {
    const n = x.note, d = new Date(x.startMs);
    const kind = x.kind === "group" ? t("groupClass") : x.kind === "tutoring" ? t("tutoringClass") : t("privClass");
    return `
      <article class="p-notec">
        <p class="p-notec-h">${esc(d.toLocaleDateString(LL(), { weekday: "long", day: "numeric", month: "long" }))} · ${esc(kind)}</p>
        ${n.summary ? `<p>${richText(n.summary)}</p>` : ""}
        ${n.vocab.length ? `<p class="p-lbl">${t("vocabT")}</p><ul class="p-vocab">${n.vocab.map((v) => `<li>${esc(v)}</li>`).join("")}</ul>` : ""}
        ${n.practice ? `<p class="p-lbl">${t("practiceT")}</p><p>${richText(n.practice)}</p>` : ""}
      </article>`;
  }
  function notesBlock() {
    const withNote = (data.history || []).filter((x) => x.note);
    if (!withNote.length) return "";
    return `
      <section class="p-sec" id="resumenes">
        <h2 class="p-h2">${t("notesT")}</h2>
        ${withNote.slice(0, 3).map(noteCard).join("")}
        ${withNote.length > 3 ? `<details class="p-task"><summary><span class="p-task-t">${t("moreNotes")} (${withNote.length - 3})</span></summary><div class="p-task-b">${withNote.slice(3).map(noteCard).join("")}</div></details>` : ""}
      </section>`;
  }
  function lastNoteBlock() {
    const x = (data.history || [])[0];
    if (!x || !x.note || Date.now() - x.startMs > 14 * 864e5) return "";
    return `<section class="p-sec"><h2 class="p-h2">${t("lastNote")}</h2>${noteCard(x)}<p><button type="button" class="link p-linkbtn" data-goto="clases">${t("allNotes")}</button></p></section>`;
  }
  function vocabBlock() {
    const items = (data.history || []).filter((x) => x.note && x.note.vocab.length);
    if (!items.length) return "";
    const all = items.flatMap((x) => x.note.vocab.map((v) => ({ v, ms: x.startMs })));
    const row = (o) => `<li><span>${esc(o.v)}</span><span class="muted small">${esc(new Date(o.ms).toLocaleDateString(LL(), { day: "numeric", month: "short" }))}</span></li>`;
    return `
      <section class="p-sec" id="vocabulario">
        <h2 class="p-h2">${t("myVocab")} <span class="muted small">(${all.length})</span></h2>
        <p class="small muted">${t("myVocabLead")}</p>
        <ul class="p-next p-vlist">${all.slice(0, 30).map(row).join("")}</ul>
        ${all.length > 30 ? `<details class="p-task"><summary><span class="p-task-t">+ ${all.length - 30}</span></summary><ul class="p-next p-vlist">${all.slice(30).map(row).join("")}</ul></details>` : ""}
      </section>`;
  }

  function historyBlock() {
    const h = data.history || [];
    const L = lang === "en" ? "en-GB" : "es-ES";
    const months = [];
    for (const x of h) {
      const d = new Date(x.startMs), key = d.getFullYear() * 12 + d.getMonth();
      if (!months.length || months.at(-1).key !== key) months.push({ key, label: d.toLocaleDateString(L, { month: "long", year: "numeric" }), items: [] });
      months.at(-1).items.push(x);
    }
    const kind = (x) => x.kind === "group" ? t("groupClass") : x.kind === "tutoring" ? t("tutoringClass") : t("privClass");
    return `
      <section class="p-sec" id="historial">
        <h2 class="p-h2">${t("hist")}</h2>
        ${h.length ? `<p><strong>${esc(t("histCount", h.length))}</strong></p>
        <details class="p-task">
          <summary><span class="p-task-t">${t("histSee")}</span></summary>
          <div class="p-task-b">${months.map((m) => `
            <p class="p-lbl">${esc(m.label.charAt(0).toUpperCase() + m.label.slice(1))} · ${esc(t("histMonth", m.items.length))}</p>
            <ul class="p-next p-hist">${m.items.map((x) => `<li><span>${esc(new Date(x.startMs).toLocaleString(L, { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }))}</span><span class="muted">${esc(kind(x))}${x.note ? ` · ${esc(t("noteMark"))}` : ""}</span></li>`).join("")}</ul>`).join("")}
          </div>
        </details>` : `<p class="muted">${t("histNone")}</p>`}
      </section>`;
  }

  function viewDashboard() {
    MP.cache.set("dash", [data, { url: calUrl }, tut, props]);
    lastLoad = Date.now();
    const pending = data.assignments.filter((a) => !a.sub_id).length;
    const tasks = [...data.assignments].sort((a, b) => (!!a.sub_id - !!b.sub_id) || (!!a.corrected_at - !!b.corrected_at));
    const V = (k, html) => `<div class="app-view" data-v="${k}" ${k === view ? "" : "hidden"}>${html}</div>`;
    document.body.classList.add("has-app");
    main.innerHTML = `
      ${navBlock()}
      ${V("inicio", `
        <h1 class="p-h1">${esc(t("hello", me.name.split(" ")[0]))}</h1>
        ${me.learner ? `<p class="lead p-learner">${esc(t("learnerOf", me.learner))}</p>` : ""}
        <div class="js-inst-b">${MP.installHtml(t("inst"), true)}</div>
        ${heroBlock()}
        ${statsBlock()}
        ${pending ? `<button type="button" class="p-alert" data-goto="estudio"><span>${esc(t("tasksDue", pending))}</span><span aria-hidden="true">→</span></button>` : ""}
        ${lastNoteBlock()}
        ${(data.upcoming || []).filter((x) => x.status !== "cancelled").length > 1 ? `<section class="p-sec"><h2 class="p-h2">${t("next")}</h2><ul class="p-evs">${data.upcoming.filter((x) => x.status !== "cancelled").slice(1, 4).map(evRow).join("")}</ul></section>` : ""}`)}
      ${V("clases", `${nextBlock()}${notesBlock()}${tutBlock()}${scheduleBlock()}${historyBlock()}`)}
      ${V("estudio", `
        <section class="p-sec p-first">
          <h2 class="p-h2">${t("tasks")}${pending ? ` <span class="p-count">${pending}</span>` : ""}</h2>
          ${tasks.length ? tasks.map(taskItem).join("") : `<p class="muted">${t("noTasks")}</p>`}
        </section>
        ${vocabBlock()}
        <section class="p-sec">
          <h2 class="p-h2">${t("materials")}</h2>
          ${materialsBlock(data.materials)}
        </section>`)}
      ${V("cuenta", `
        <section class="p-sec p-first">
          <h2 class="p-h2">${t("contracted")}</h2>
          ${data.enrollments.length ? `<div class="p-cards">${data.enrollments.map(enrollmentCard).join("")}</div>` : `<p class="muted">${t("noEnr")}</p>`}
          ${DATA.stripePortal ? `<p class="p-manage"><a class="link" href="${esc(safeUrl(DATA.stripePortal))}" target="_blank" rel="noopener">${t("manage")}</a><span class="muted small"> · ${t("manageHelp")}</span></p>` : ""}
        </section>
      <section class="p-sec">
        <details class="p-task">
          <summary><span class="p-task-t">${t("changePw")}</span></summary>
          <form id="pwForm" class="p-form p-task-b" novalidate>
            <input type="email" value="${esc(me.email)}" autocomplete="username" hidden>
            <div><label for="cPw">${t("currentPw")}</label><input id="cPw" type="password" autocomplete="current-password"></div>
            <div><label for="nPw">${t("newPw")}</label><input id="nPw" type="password" autocomplete="new-password" minlength="10"><p class="small muted p-hint">${t("pwRule")}</p></div>
            <p class="p-msg" role="alert"></p>
            <button class="btn" type="submit">${t("save")}</button>
          </form>
        </details>
      </section>
        <section class="p-sec p-plain">
          <div class="js-inst">${MP.installHtml(t("inst"))}</div>
          <div class="btn-row p-row" style="margin-top:1.2rem"><button type="button" class="btn p-small" id="logout2">${t("logout")}</button></div>
        </section>`)}`;
  }

  const fetchAll = () => Promise.all([api("/api/student"), api("/api/calendar").catch(() => ({})), api("/api/tutorias").catch(() => null), api("/api/proposals").catch(() => null)]);
  function applyAll([d, c, tt, pp]) { data = d; me = d.me || me; calUrl = c.url || ""; tut = tt; props = pp; }
  async function loadDashboard() {
    const all = await fetchAll();
    applyAll(all); MP.cache.set("dash", all);
    initChat();
    viewDashboard();
  }
  // Pinta al instante con la última copia y actualiza por detrás sin mover nada si no ha cambiado
  async function refreshDashboard() {
    const all = await fetchAll();
    const changed = JSON.stringify(all) !== JSON.stringify(MP.cache.get("dash"));
    applyAll(all); MP.cache.set("dash", all);
    if (changed && !picker && !MP.typing() && !main.querySelector("details[open] form")) viewDashboard();
  }

  function render() {
    renderTools();
    if (me && data) viewDashboard();
    else if (params.get("t")) viewActivate(params.get("t"));
    else if (!me) viewLogin();
  }

  function startSession() {
    if (me.lang && !params.get("lang")) { lang = me.lang; document.documentElement.lang = lang; }
    renderTools();
  }
  async function boot() {
    if (params.get("t")) {
      try { me = (await api("/api/me")).user; } catch { me = null; }
      if (!me) status = await api("/api/status").catch(() => ({}));
      return render();
    }
    const cached = MP.cache.get("dash");
    if (cached && cached[0]?.me) { applyAll(cached); startSession(); initChat(); viewDashboard(); }
    let all;
    try { all = await fetchAll(); }
    catch (e) {
      MP.cache.clear(); me = null; data = null;
      if (e.status === 401) { status = await api("/api/status").catch(() => ({})); return render(); }
      main.innerHTML = `<p>${t("error")}</p>`; return;
    }
    if (all[0].me?.role === "admin") { location.href = "/portal/admin/"; return; }
    const changed = JSON.stringify(all) !== JSON.stringify(cached);
    applyAll(all); MP.cache.set("dash", all);
    // Guarda la zona horaria del alumno para que los emails le digan las horas en su hora
    const tzNow = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tzNow && tzNow !== me.tz) api("/api/me", { method: "PUT", json: { tz: tzNow }, quiet: true }).catch(() => {});
    if (!cached) { startSession(); initChat(); viewDashboard(); }
    else if (changed && !MP.typing()) { startSession(); viewDashboard(); }
  }

  // Al volver a la pestaña tras un rato, se ponen al día los datos sin recargar
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && me && data && Date.now() - lastLoad > 60e3) refreshDashboard().catch(() => {});
  });

  document.addEventListener("mp-installable", () => {
    main.querySelectorAll(".js-inst").forEach((el) => { el.innerHTML = MP.installHtml(t("inst")); });
    main.querySelectorAll(".js-inst-b").forEach((el) => { el.innerHTML = MP.installHtml(t("inst"), true); });
  });

  /* ---- Eventos ---- */
  tools.addEventListener("click", async (e) => {
    const l = e.target.closest("[data-lang]");
    if (l) return setLang(l.dataset.lang);
    if (e.target.closest("#logout")) {
      MP.cache.clear();
      await api("/api/logout", { method: "POST" }).catch(() => {});
      me = null; data = null; location.href = "/portal/";
    }
  });

  main.addEventListener("click", async (e) => {
    const nv = e.target.closest("[data-view], [data-goto]");
    if (nv) return go(nv.dataset.view || nv.dataset.goto);
    if (e.target.closest("#logout2")) { MP.cache.clear(); await api("/api/logout", { method: "POST" }).catch(() => {}); location.href = "/portal/"; return; }
    const sch = e.target.closest("[data-sch]"), pk = e.target.closest("[data-pick]");
    if (sch) {
      const kind = sch.dataset.sch, q = new URLSearchParams({ kind });
      if (sch.dataset.enr) q.set("enr", sch.dataset.enr);
      if (sch.dataset.orig) q.set("orig", sch.dataset.orig);
      try {
        const r = await api("/api/proposals/options?" + q);
        const sel = new Set(kind === "availability" ? (props?.availability || []).map((x) => `${x.d}|${x.t}`) : []);
        picker = { kind, enr: Number(sch.dataset.enr) || null, orig: sch.dataset.orig || null, options: r.options, perWeek: r.perWeek || 1, sel };
        viewDashboard(); document.getElementById("horario")?.scrollIntoView({ block: "start" });
      } catch { alert(t("error")); }
      return;
    }
    if (pk && picker) {
      const k = pk.dataset.pick;
      if (picker.sel.has(k)) picker.sel.delete(k);
      else {
        const max = picker.kind === "weekly" ? picker.perWeek : picker.kind === "move" ? 1 : 15;
        if (picker.sel.size >= max) { if (max === 1) picker.sel.clear(); else return; }
        picker.sel.add(k);
      }
      main.querySelectorAll("[data-pick]").forEach((b) => { const on = picker.sel.has(b.dataset.pick); b.classList.toggle("is-on", on); b.setAttribute("aria-pressed", on); });
      return;
    }
    if (e.target.closest("[data-sch-close]")) { picker = null; viewDashboard(); return; }
    if (e.target.closest("[data-sch-withdraw]")) {
      await api(`/api/proposals/${e.target.closest("[data-sch-withdraw]").dataset.schWithdraw}/cancel`, { method: "POST" }).catch(() => {});
      props = await api("/api/proposals").catch(() => props); viewDashboard(); return;
    }
    if (e.target.closest("[data-sch-send]") && picker) {
      const m = document.getElementById("schMsg");
      const need = picker.kind === "weekly" ? picker.perWeek : 1;
      if (picker.sel.size < need) return msg(m, picker.kind === "weekly" ? t("schPickWeekly", need) : picker.kind === "move" ? t("schPickMove") : t("schPickAvail"));
      const keys = [...picker.sel];
      const payload = { kind: picker.kind, enrollment_id: picker.enr, note: document.getElementById("schNote")?.value || "" };
      if (picker.kind === "move") { payload.orig = picker.orig; payload.new_start = keys[0]; }
      else payload.slots = keys.map((k) => { const [d, tm] = k.split("|"); return { d: Number(d), t: tm, m: picker.kind === "weekly" ? 50 : 60 }; });
      try {
        await api("/api/proposals", { method: "POST", json: payload });
        const wasAvail = picker.kind === "availability";
        picker = null; props = await api("/api/proposals").catch(() => props); viewDashboard();
        msg(document.getElementById("schOk"), wasAvail ? t("schAvailSaved") : t("schSent"), true);
        document.getElementById("horario")?.scrollIntoView({ block: "start" });
        chatPoll(true);
      } catch (err) { msg(m, err.code === "slot_taken" ? t("schTaken") : t("error")); }
      return;
    }
    const tb = e.target.closest("[data-tut-book]"), tc = e.target.closest("[data-tut-cancel]");
    if (tb || tc) {
      const L = lang === "en" ? "en-GB" : "es-ES";
      try {
        if (tb) {
          const w = new Date(Number(tb.dataset.ms)).toLocaleString(L, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
          if (!confirm(t("tutConfirm", w))) return;
          tb.disabled = true;
          await api("/api/tutorias", { method: "POST", json: { start: tb.dataset.tutBook } });
        } else {
          if (!confirm(t("tutCancelQ"))) return;
          await api(`/api/tutorias/${tc.dataset.tutCancel}/cancel`, { method: "POST" });
        }
        tut = await api("/api/tutorias"); viewDashboard();
        const m = document.getElementById("tutMsg"); if (tb && m) msg(m, t("tutOk"), true);
        document.getElementById("tutorias")?.scrollIntoView({ block: "start" });
      } catch (err) {
        tut = await api("/api/tutorias").catch(() => tut); viewDashboard();
        const m = document.getElementById("tutMsg");
        msg(m, err.code === "slot_taken" ? t("tutTaken") : err.code === "quota_full" ? t("tutFull") : err.code === "too_late" ? t("tutTooLate") : t("error"));
        document.getElementById("tutorias")?.scrollIntoView({ block: "start" });
      }
      return;
    }
    const b = e.target.closest("[data-copy]");
    if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copy); } catch {}
    b.textContent = t("copied");
  });

  main.addEventListener("submit", async (e) => {
    const f = e.target;
    if (f.classList.contains("p-sub")) {
      e.preventDefault();
      const m = f.querySelector(".p-msg"), btn = f.querySelector("button[type=submit]");
      const text = f.elements.text.value.trim(), file = f.elements.file.files[0];
      const hadFile = !!data.assignments.find((a) => a.id === Number(f.dataset.task))?.sub_filename;
      if (!text && !file && !hadFile) return msg(m, t("emptyTask"));
      if (file && file.size > MAX_FILE) return msg(m, t("tooBig"));
      btn.disabled = true; msg(m, t("sending"), true);
      try {
        const r = await api(`/api/assignments/${f.dataset.task}/submit`, { method: "POST", json: { text } });
        if (file) await api(`/api/submissions/${r.id}/file`, { method: "PUT", file });
        data = await api("/api/student");
        viewDashboard();
        const d = main.querySelector(`.p-sub[data-task="${f.dataset.task}"]`)?.closest("details");
        if (d) { d.open = true; msg(d.querySelector(".p-msg"), t("sent"), true); }
      } catch (err) {
        msg(m, err.code === "already_corrected" ? t("locked") : err.code === "file_too_large" ? t("tooBig") : t("error"));
        btn.disabled = false;
      }
    }
    if (f.id === "pwForm") {
      e.preventDefault();
      const m = f.querySelector(".p-msg"), np = document.getElementById("nPw").value;
      if (np.length < 10) return msg(m, t("weak"));
      try {
        await api("/api/me", { method: "PUT", json: { password: document.getElementById("cPw").value, newPassword: np } });
        f.reset(); msg(m, t("pwChanged"), true);
      } catch (err) { msg(m, err.status === 401 ? t("badLogin") : t("error")); }
    }
  });

  /* ---- Chat ---- */
  let chatOn = false, chatLast = 0, chatMsgs = [], chatTimer = null, chatSeenByTeacher = 0, chatReady = false;
  // Al cambiar de idioma, el panel del chat (que no se vuelve a crear) también cambia
  function chatLabels() {
    const p = document.getElementById("chatPanel");
    if (!p) return;
    const i = document.getElementById("chatInput"), att = p.querySelector(".chat-att");
    p.setAttribute("aria-label", t("chatTitle"));
    document.getElementById("chatTitle").textContent = t("chatTitle");
    p.querySelector(".chat-who small").textContent = t("chatSub");
    document.getElementById("chatClose").setAttribute("aria-label", t("chatClose"));
    p.querySelector(".chat-send").setAttribute("aria-label", t("chatSend"));
    att.title = t("attach"); att.setAttribute("aria-label", t("attach"));
    i.placeholder = t("chatPh"); i.setAttribute("aria-label", t("chatPh"));
    renderChat();
  }
  function initChat() {
    if (chatReady || !me || me.role !== "student") return;
    chatReady = true;
    document.body.insertAdjacentHTML("beforeend", `
      <section class="chat-panel" id="chatPanel" hidden aria-label="${esc(t("chatTitle"))}">
        <header><span class="chat-who"><img src="/icons/icon-192.png" alt="" width="36" height="36"><span><strong id="chatTitle">${esc(t("chatTitle"))}</strong><small>${esc(t("chatSub"))}</small></span></span><button type="button" class="chat-x" id="chatClose" aria-label="${esc(t("chatClose"))}">×</button></header>
        <div class="chat-list" id="chatList" aria-live="polite"></div>
        <form class="chat-form" id="chatForm">${MP.chatAttach(t("attach"))}<textarea id="chatInput" rows="1" placeholder="${esc(t("chatPh"))}" aria-label="${esc(t("chatPh"))}"></textarea><button class="chat-send" type="submit" aria-label="${esc(t("chatSend"))}">${MP.icon("send")}</button></form>
      </section>`);
    document.getElementById("chatClose").addEventListener("click", () => toggleChat(false));
    document.getElementById("chatForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const i = document.getElementById("chatInput"), body = i.value.trim();
      if (!body) return;
      i.value = "";
      // Se ve al momento; se confirma cuando llega del servidor
      const tmp = { id: "tmp" + Date.now(), sender: "student", body, at: Date.now(), state: "sending" };
      chatMsgs.push(tmp); renderChat();
      try { await api("/api/chat", { method: "POST", json: { body }, quiet: true }); await chatPoll(true); }
      catch { tmp.state = "failed"; renderChat(); if (!i.value) i.value = body; }
    });
    document.querySelector("#chatForm .chat-fin").addEventListener("change", async (e) => {
      const file = e.target.files[0]; e.target.value = "";
      if (!file) return;
      if (file.size > MAX_FILE) { alert(t("tooBig")); return; }
      const i = document.getElementById("chatInput"), caption = i.value.trim(); i.value = "";
      const tmp = { id: "tmp" + Date.now(), sender: "student", body: caption || "📎 " + file.name, at: Date.now(), state: "sending", file: { name: file.name, local: true } };
      chatMsgs.push(tmp); renderChat();
      try { await api("/api/chat/file", { method: "POST", file, quiet: true, headers: { "x-caption": encodeURIComponent(caption) } }); await chatPoll(true); }
      catch { tmp.state = "failed"; renderChat(); if (caption && !i.value) i.value = caption; }
    });
    document.getElementById("chatInput").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); document.getElementById("chatForm").requestSubmit(); } });
    document.addEventListener("visibilitychange", () => schedule());
    if (location.hash === "#chat") toggleChat(true); else chatPoll();
  }
  function toggleChat(open) {
    chatOn = open;
    document.getElementById("chatPanel").hidden = !open;
    main.querySelector('.app-nav [data-view="chat"]')?.setAttribute("aria-expanded", open);
    document.body.classList.toggle("chat-open", open);
    if (open) { chatPoll(true); setTimeout(() => document.getElementById("chatInput").focus(), 50); }
    schedule();
  }
  function schedule() {
    clearTimeout(chatTimer);
    if (document.hidden) return;
    chatTimer = setTimeout(() => chatPoll(), chatOn ? 5000 : 45000);
  }
  async function chatPoll(force) {
    try {
      if (chatOn || force === true) {
        const r = await api("/api/chat?after=" + chatLast, { quiet: true });
        if (r.messages.length) {
          chatMsgs = chatMsgs.filter((x) => x.state !== "sending");
          chatMsgs.push(...r.messages); chatLast = r.messages.at(-1).id;
        }
        chatSeenByTeacher = r.seenByOther || 0;
        if (chatOn) renderChat();
        badge(chatOn ? 0 : r.unread);
      } else {
        const r = await api("/api/chat/unread", { quiet: true });
        badge(r.unread);
      }
    } catch {}
    schedule();
  }
  function badge(n) { chatUnread = n || 0; const b = document.getElementById("chatBadge"); if (!b) return; b.hidden = !n; b.textContent = n || ""; }
  function renderChat() {
    const list = document.getElementById("chatList");
    list.innerHTML = chatMsgs.length ? MP.chatList(chatMsgs, { mine: "student", lang, seen: chatSeenByTeacher, seenTxt: t("chatSeen"), sending: t("sending"), failed: t("sendFail"), today: t("today"), yesterday: t("yesterday") })
      : `<p class="muted small chat-empty">${t("chatEmpty")}</p>`;
    list.scrollTop = list.scrollHeight;
  }

  document.documentElement.lang = lang;
  boot();
})();
