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
      perMonth: "/mes", group: "Grupo", schedule: "Horario", starts: "Empieza el", joinClass: "Entrar a clase", joinPrivate: "Entrar a la clase privada",
      privN: (n) => `${n} clases privadas de 50 min al mes`, privAddon: (n) => `+ ${n} clases privadas de 50 min al mes`, privSchedule: "Horario de tus clases privadas",
      tbd: "Tu profesora te confirmará el horario.", manage: "Suscripción y facturas", manageHelp: "Cambia tu tarjeta, descarga facturas o cancela tu suscripción.",
      tasks: "Tareas", noTasks: "No tienes tareas por ahora.", unit: (n) => `Unidad ${n}`, general: "General", due: "Entrega antes del",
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
      learnerOf: (n) => `Área de ${n}`, consent: (n) => `Soy el padre, la madre o el tutor legal de ${n} y autorizo que MINAMI PROJECT trate sus datos para darle las clases, según la política de privacidad.`,
      consentReq: "Para continuar, marca la casilla de autorización.", curUnit: "Vais por la", next: "Próximas clases", noNext: "No hay clases programadas en las próximas semanas.", cancelled: "Cancelada", movedTag: "Cambiada de hora",
      yourTime: "Horas en tu zona horaria", groupClass: "Clase en grupo", privClass: "Clase privada", addCal: "Añadir a tu calendario",
      addCalHelp: "Suscríbete una vez y tus clases aparecerán en tu calendario, con el enlace de Meet. Si una clase se cancela o cambia, se actualiza sola (Google puede tardar unas horas).",
      gcal: "Google Calendar", ical: "Apple / Outlook", copyLink: "Copiar enlace", copied: "Copiado", join: "Entrar",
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
      perMonth: "/month", group: "Group", schedule: "Schedule", starts: "Starts on", joinClass: "Join class", joinPrivate: "Join private class",
      privN: (n) => `${n} private 50-min classes a month`, privAddon: (n) => `+ ${n} private 50-min classes a month`, privSchedule: "Your private class schedule",
      tbd: "Your teacher will confirm the schedule.", manage: "Subscription and invoices", manageHelp: "Change your card, download invoices or cancel your subscription.",
      tasks: "Homework", noTasks: "No homework for now.", unit: (n) => `Unit ${n}`, general: "General", due: "Due by",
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
      learnerOf: (n) => `${n}'s area`, consent: (n) => `I am ${n}'s parent or legal guardian and I authorise MINAMI PROJECT to process their data to teach the classes, as set out in the privacy policy.`,
      consentReq: "To continue, tick the authorisation box.", curUnit: "Currently on", next: "Upcoming classes", noNext: "No classes scheduled in the coming weeks.", cancelled: "Cancelled", movedTag: "Rescheduled",
      yourTime: "Times shown in your time zone", groupClass: "Group class", privClass: "Private class", addCal: "Add to your calendar",
      addCalHelp: "Subscribe once and your classes will appear in your calendar with the Meet link. If a class is cancelled or moved, it updates by itself (Google may take a few hours).",
      gcal: "Google Calendar", ical: "Apple / Outlook", copyLink: "Copy link", copied: "Copied", join: "Join",
      tutTitle: "Tutorials", tutLeft: (n, q, mo) => `You have ${n} of ${q} tutorials left in ${mo}.`, tutMine: "Your booked tutorials", tutPick: "Pick a time",
      tutNone: "No free times in the next 3 weeks. Write to your teacher if you need one.", tutBook: "Book", tutConfirm: (w) => `Book the tutorial on ${w}?`,
      tutCancel: "Cancel", tutCancelQ: "Cancel this tutorial? The time will be free for someone else.", tutTooLate: "Less than 24 hours left: it can't be cancelled here. Write to your teacher.",
      tutTaken: "That time has just been booked. Pick another one.", tutFull: "You've already booked all your tutorials for that month.", tutRule: (h) => `Length: 30 min. You can cancel up to ${h} hours before.`,
      tutMonthFull: "full", tutOk: "Tutorial booked. You'll get the invitation with the Meet link.", invites: (e) => `You get your classes as calendar invitations at ${e}. Accept them and they'll appear in your calendar; if a class changes, it updates by itself.`, curUnitMe: "You're on", book: "Book a tutorial", bookHelp: "Book your two 30-min tutorials this month."
    }
  };
  const t = (k, ...a) => { const v = T[lang][k]; return typeof v === "function" ? v(...a) : v; };

  let me = null, data = null, status = {}, calUrl = "", tut = null, tutPick = null;

  function setLang(l, persist = true) {
    lang = l;
    document.documentElement.lang = l;
    try { localStorage.setItem("mp-lang", l); } catch {}
    if (persist && me) api("/api/me", { method: "PUT", json: { lang: l } }).catch(() => {});
    render();
  }

  function renderTools() {
    document.getElementById("pArea").textContent = t("area");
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
          ${inv.learner && !inv.reset ? `<label class="check"><input type="checkbox" id="aConsent"> <span>${esc(t("consent", inv.learner))} <a href="/es/privacidad/" target="_blank" rel="noopener">${lang === "en" ? "Privacy policy (ES)" : "Política de privacidad"}</a></span></label>` : ""}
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

  function enrollmentCard(e) {
    const p = program(e.program);
    const price = e.program === "private" ? DATA.prices["priv" + e.private_n] : DATA.prices[p.price];
    const extra = e.program !== "private" && e.private_n ? DATA.prices["priv" + e.private_n] : 0;
    const inc = p.lang && DATA.includes[p.lang] && e.program !== "private" ? DATA.includes[p.lang].items[lang] : [];
    const sched = e.group ? (lang === "en" ? e.group.schedule_en || e.group.schedule_es : e.group.schedule_es || e.group.schedule_en) : "";
    return `
      <article class="p-card">
        <p class="p-kick">${esc(e.program === "private" ? "" : (p.lang === "ja" ? (lang === "en" ? "Japanese" : "Japonés") : (lang === "en" ? "Spanish" : "Español")) + " " + p.level)}</p>
        <h3>${esc(e.program === "private" ? t("privN", e.private_n) : p.name)}</h3>
        ${price ? `<p class="p-price">${price + extra} €<span class="muted">${t("perMonth")}</span></p>` : ""}
        ${e.program !== "private" && e.private_n ? `<p>${esc(t("privAddon", e.private_n))}</p>` : ""}
        ${inc.length ? `<ul class="p-inc">${inc.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : ""}
        ${e.program !== "private" ? `
          <dl class="p-dl">
            ${e.group ? `<dt>${t("group")}</dt><dd>${esc(e.group.name)}</dd>` : ""}
            <dt>${t("schedule")}</dt><dd>${sched ? richText(sched) : t("tbd")}</dd>
            ${e.group && e.group.start_date ? `<dt>${t("starts")}</dt><dd>${esc(fmtDate(e.group.start_date, lang))}</dd>` : ""}
          </dl>
          ${e.current_unit ? `<p class="p-unitnow">${t(me.learner ? "curUnit" : "curUnitMe")} <strong>${esc(t("unit", e.current_unit))}</strong></p>` : ""}
          <div class="btn-row p-row">
            ${e.group && e.group.meet_url ? `<a class="btn btn-ink" href="${esc(safeUrl(e.group.meet_url))}" target="_blank" rel="noopener">${t("joinClass")}</a>` : ""}
            ${data.booking_url && !(tut && tut.enabled) ? `<a class="btn" href="${esc(safeUrl(data.booking_url))}" target="_blank" rel="noopener" title="${esc(t("bookHelp"))}">${t("book")}</a>` : ""}
          </div>` : ""}
        ${e.private_n ? `
          <dl class="p-dl">
            <dt>${t("privSchedule")}</dt><dd>${e.private_schedule ? richText(e.private_schedule) : t("tbd")}</dd>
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

  function nextBlock() {
    const up = data.upcoming || [];
    const hasSlots = up.length > 0;
    const when = (ms) => new Date(ms).toLocaleString(lang === "en" ? "en-GB" : "es-ES", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
    const webcal = calUrl ? calUrl.replace(/^https?:/, "webcal:") : "";
    return `
      <section class="p-sec">
        <h2 class="p-h2">${t("next")}</h2>
        ${hasSlots ? `<p class="small muted">${t("yourTime")} (${esc(Intl.DateTimeFormat().resolvedOptions().timeZone || "")})</p>
        <ul class="p-next">${up.map((x) => `
          <li class="${x.status === "cancelled" ? "is-off" : ""}">
            <span><strong>${esc(when(x.startMs))}</strong> · ${x.kind === "group" ? t("groupClass") : t("privClass")}</span>
            <span>${x.status === "cancelled" ? `<span class="p-st p-st-off">${t("cancelled")}</span>` : x.status === "moved" ? `<span class="p-st p-st-sent">${t("movedTag")}</span>` : ""}
              ${x.status !== "cancelled" && x.meet ? `<a class="link" href="${esc(safeUrl(x.meet))}" target="_blank" rel="noopener">${t("join")}</a>` : ""}</span>
          </li>`).join("")}</ul>` : `<p class="muted">${t("noNext")}</p>`}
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

  function viewDashboard() {
    const pending = data.assignments.filter((a) => !a.sub_id).length;
    const tasks = [...data.assignments].sort((a, b) => (!!a.sub_id - !!b.sub_id) || (!!a.corrected_at - !!b.corrected_at));
    main.innerHTML = `
      <h1 class="p-h1">${esc(t("hello", me.name.split(" ")[0]))}</h1>
      ${me.learner ? `<p class="lead p-learner">${esc(t("learnerOf", me.learner))}</p>` : ""}
      <section class="p-sec">
        <h2 class="p-h2">${t("contracted")}</h2>
        ${data.enrollments.length ? `<div class="p-cards">${data.enrollments.map(enrollmentCard).join("")}</div>` : `<p class="muted">${t("noEnr")}</p>`}
        ${DATA.stripePortal ? `<p class="p-manage"><a class="link" href="${esc(safeUrl(DATA.stripePortal))}" target="_blank" rel="noopener">${t("manage")}</a><span class="muted small"> · ${t("manageHelp")}</span></p>` : ""}
      </section>
      ${nextBlock()}
      ${tutBlock()}
      <section class="p-sec">
        <h2 class="p-h2">${t("tasks")}${pending ? ` <span class="p-count">${pending}</span>` : ""}</h2>
        ${tasks.length ? tasks.map(taskItem).join("") : `<p class="muted">${t("noTasks")}</p>`}
      </section>
      <section class="p-sec">
        <h2 class="p-h2">${t("materials")}</h2>
        ${materialsBlock(data.materials)}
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
      </section>`;
  }

  async function loadDashboard() {
    const [d, c, tt] = await Promise.all([api("/api/student"), api("/api/calendar").catch(() => ({})), api("/api/tutorias").catch(() => null)]);
    data = d; calUrl = c.url || ""; tut = tt;
    viewDashboard();
  }

  function render() {
    renderTools();
    if (me && data) viewDashboard();
    else if (params.get("t")) viewActivate(params.get("t"));
    else if (!me) viewLogin();
  }

  async function boot() {
    try { me = (await api("/api/me")).user; } catch { me = null; }
    if (!me) status = await api("/api/status").catch(() => ({}));
    if (me && me.role === "admin" && !params.get("t")) { location.href = "/portal/admin/"; return; }
    if (me && !params.get("t")) {
      if (me.lang && !params.get("lang")) { lang = me.lang; document.documentElement.lang = lang; }
      renderTools();
      try { await loadDashboard(); } catch { main.innerHTML = `<p>${t("error")}</p>`; }
      return;
    }
    render();
  }

  /* ---- Eventos ---- */
  tools.addEventListener("click", async (e) => {
    const l = e.target.closest("[data-lang]");
    if (l) return setLang(l.dataset.lang);
    if (e.target.closest("#logout")) {
      await api("/api/logout", { method: "POST" }).catch(() => {});
      me = null; data = null; location.href = "/portal/";
    }
  });

  main.addEventListener("click", async (e) => {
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

  document.documentElement.lang = lang;
  boot();
})();
