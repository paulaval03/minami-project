/* Panel de Paula */
(function () {
  "use strict";
  const { DATA, esc, safeUrl, richText, api, fmtSize, fmtDate, programLabel, MAX_FILE } = window.MP;
  const main = document.getElementById("main");
  const tools = document.getElementById("pTools");
  document.getElementById("pArea").textContent = "Panel";

  let S = { students: [], groups: [], enrollments: [], pending: 0 };
  let tab = "alumnos", openStudent = null, openTask = null, editGroup = null, editTask = null, lastInvite = null;
  try { tab = sessionStorage.getItem("mp-tab") || tab; } catch {}

  const PROGS = DATA.programs.filter((p) => p.id !== "private");
  const MAX_GROUP = 6;
  const progOpts = (sel, withPrivate = false) =>
    [...PROGS, ...(withPrivate ? [{ id: "private" }] : [])]
      .map((p) => `<option value="${p.id}" ${p.id === sel ? "selected" : ""}>${esc(programLabel(p.id, "es"))}${p.soon ? " (próximamente)" : ""}</option>`).join("");
  const groupOpts = (program, sel) => `<option value="">— Sin grupo —</option>` +
    S.groups.filter((g) => !program || g.program === program).map((g) => { const n = S.enrollments.filter((e) => e.group_id === g.id).length; return `<option value="${g.id}" ${g.id === Number(sel) ? "selected" : ""}>${esc(g.name)} (${n}/${MAX_GROUP})${g.active ? "" : " · cerrado"}</option>`; }).join("");
  const studentOpts = (sel) => `<option value="">— Elige alumno —</option>` +
    S.students.filter((s) => s.active).map((s) => `<option value="${s.id}" ${s.id === Number(sel) ? "selected" : ""}>${esc(s.name)}</option>`).join("");
  const groupName = (id) => S.groups.find((g) => g.id === id)?.name || "";
  const studentName = (id) => S.students.find((s) => s.id === id)?.name || "";
  const inviteUrl = (tok, lang) => `${location.origin}/portal/?t=${encodeURIComponent(tok)}&lang=${lang}`;
  const msg = (el, text, ok) => { if (!el) return; el.textContent = text || ""; el.className = "p-msg" + (ok ? " ok-msg" : text ? " err-msg" : ""); };
  const ERR = {
    mc_date: "Elige un día y una hora a partir de ahora, como mucho a un año vista.", mc_minutes: "La duración va de 15 a 180 minutos y tiene que acabar el mismo día.",
    mc_seats: "Las plazas van de 1 a 30 y no pueden ser menos que las personas ya apuntadas.", mc_topic: "Elige un tema. Si es nuevo, escribe al menos el título en español.",
    email_exists: "Ya hay una cuenta con ese email.", invalid: "Revisa los campos obligatorios.", invalid_url: "El enlace no es válido (debe empezar por https://).",
    too_many_files: "Como máximo 10 archivos por tarea.", file_too_large: "El archivo pesa más de 20 MB.", empty_file: "El archivo está vacío.", weak_password: "La contraseña debe tener al menos 10 caracteres.",
    bad_key: "La clave de configuración no es correcta.", setup_disabled: "Falta la variable SETUP_KEY en Cloudflare.", bad_credentials: "Email o contraseña incorrectos.",
    too_many_attempts: "Demasiados intentos. Espera 15 minutos."
  };
  const errText = (e) => {
    // La sesión ya no es de la profesora (p. ej. se ha activado una cuenta de alumno en este navegador): volver a entrar
    if (e.code === "forbidden" || e.code === "unauthorized") { MP.cache.clear(); setTimeout(() => location.reload(), 2500); return "Tu sesión de profesora se ha cerrado en este navegador (probablemente has entrado como alumno). Vuelve a entrar…"; }
    return ERR[e.code] || `Algo ha fallado. Inténtalo de nuevo. (${e.code || e.message || "sin código"}${e.status ? ", " + e.status : ""})`;
  };
  const targetText = (x) => x.user_id ? `Solo ${esc(studentName(x.user_id))}` : `${esc(programLabel(x.program, "es"))}${x.group_id ? ` · ${esc(groupName(x.group_id))}` : " · todos los grupos"}`;

  /* ---------- Acceso ---------- */
  function renderTools(logged) {
    tools.innerHTML = logged ? `<a class="btn p-small p-web" href="/" target="_blank" rel="noopener">Ver la web</a><button type="button" class="btn p-small" id="logout">Salir</button>` : "";
  }

  function viewSetup() {
    main.innerHTML = `
      <section class="p-narrow">
        <h1 class="p-h1">Crear la cuenta de la profesora</h1>
        <p class="muted">Solo se hace una vez. La clave es la que pusiste en Cloudflare como <code>SETUP_KEY</code>.</p>
        <form id="setupForm" class="p-form" novalidate>
          <div><label for="sKey">Clave de configuración</label><input id="sKey" type="password" required></div>
          <div><label for="sName">Nombre</label><input id="sName" value="Paula Valiente" required></div>
          <div><label for="sEmail">Email para entrar</label><input id="sEmail" type="email" autocomplete="username" required></div>
          <div><label for="sPw">Contraseña</label><input id="sPw" type="password" autocomplete="new-password" minlength="10" required><p class="small muted p-hint">Mínimo 10 caracteres.</p></div>
          <p class="p-msg" role="alert"></p>
          <button class="btn btn-ink" type="submit">Crear cuenta</button>
        </form>
      </section>`;
    document.getElementById("setupForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const v = (id) => document.getElementById(id).value;
      try { await api("/api/setup", { method: "POST", json: { key: v("sKey"), name: v("sName"), email: v("sEmail"), password: v("sPw") } }); boot(); }
      catch (err) { msg(e.target.querySelector(".p-msg"), errText(err)); }
    });
  }

  function viewLogin() {
    main.innerHTML = `
      <section class="p-narrow">
        <h1 class="p-h1">Panel de la profesora</h1>
        <form id="loginForm" class="p-form" novalidate>
          <div><label for="lEmail">Email</label><input id="lEmail" type="email" autocomplete="username" required></div>
          <div><label for="lPw">Contraseña</label><input id="lPw" type="password" autocomplete="current-password" required></div>
          <p class="p-msg" role="alert"></p>
          <button class="btn btn-ink" type="submit">Entrar</button>
        </form>
      </section>`;
    document.getElementById("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const r = await api("/api/login", { method: "POST", json: { email: document.getElementById("lEmail").value, password: document.getElementById("lPw").value } });
        if (r.user.role !== "admin") { location.href = "/portal/"; return; }
        MP.cache.clear(); boot();
      } catch (err) { msg(e.target.querySelector(".p-msg"), errText(err)); }
    });
  }

  /* ---------- Panel ---------- */
  async function refresh(opts) { S = await api("/api/admin/overview", opts); MP.cache.set("ov", S); }
  // Pinta la pestaña al momento y pone los datos al día por detrás
  async function bgRefresh() {
    const before = JSON.stringify(S), k = tab;
    try { await refresh({ quiet: true }); } catch { return; }
    if (k !== tab || JSON.stringify(S) === before) return;
    if (["alumnos", "grupos", "ajustes"].includes(tab) && !MP.typing()) show(tab); else updateNav();
  }
  function navHtml() {
    const badge = (k) => k === "tareas" && S.pending ? ` <span class="p-count app-badge">${S.pending}</span>` : k === "alumnos" && S.proposals?.length ? ` <span class="p-count app-badge">${S.proposals.length}</span>` : k === "mensajes" ? ` <span class="p-count app-badge" id="msgBadge" ${S.unreadChat ? "" : "hidden"}>${S.unreadChat || ""}</span>` : "";
    const b = ([k, l, ic]) => `<button type="button" data-tab="${k}" ${k === tab ? 'aria-current="page"' : ""}>${MP.icon(ic)}<span>${l}</span>${badge(k)}</button>`;
    const main4 = [["alumnos", "Alumnos", "users"], ["mensajes", "Mensajes", "chat"], ["calendario", "Calendario", "cal"], ["tareas", "Tareas", "check"]];
    const more = [["grupos", "Grupos", "grid"], ["materiales", "Materiales", "folder"], ["ajustes", "Ajustes", "gear"]];
    const inMore = more.some(([k]) => k === tab);
    return `<nav class="app-nav" aria-label="Secciones">
        ${main4.map(b).join("")}
        <button type="button" class="app-more-btn" data-more ${inMore ? 'aria-current="page"' : ""} aria-expanded="false">${MP.icon("more")}<span>Más</span></button>
        <div class="app-more">${more.map(b).join("")}
          <a class="mob-only" href="/" target="_blank" rel="noopener">Ver la web</a>
          <button type="button" class="mob-only" id="logout2">Salir</button>
        </div>
      </nav>`;
  }
  function updateNav() { const n = main.querySelector(".app-nav"); if (n) n.outerHTML = navHtml(); }
  // Pestañas que piden datos: se ve la última copia al instante y se actualiza al llegar la nueva
  const paneCache = {};
  let showSeq = 0;
  async function fetchShow(key, path, render) {
    const my = ++showSeq, old = paneCache[key];
    shell(old ? render(old) : `<p class="muted p-loading">Cargando…</p>`);
    const r = await api(path, old ? { quiet: true } : {});
    paneCache[key] = r;
    if (my !== showSeq) return r;
    const changed = JSON.stringify(r) !== JSON.stringify(old);
    if (!old || (changed && !MP.typing())) shell(render(r));
    return r;
  }

  function shell(inner) {
    document.body.classList.add("has-app");
    main.innerHTML = `${navHtml()}
      <div id="pane">${inner}</div>`;
  }

  async function show(k) {
    tab = k;
    try { sessionStorage.setItem("mp-tab", k); } catch {}
    showSeq++;
    if (k === "alumnos") { shell(openStudent ? studentDetail(openStudent) : studentsList()); if (openStudent) loadHist(openStudent); return; }
    if (k === "grupos") return shell(groupsPane());
    if (k === "mensajes") {
      const my = showSeq;
      if (threads.length) { shell(chatPane()); if (chatUser) { renderConv(); loadConv(true); } }
      else shell(`<p class="muted p-loading">Cargando…</p>`);
      const r = await api("/api/admin/chats", threads.length ? { quiet: true } : {});
      const was = threads.length; threads = r.chats;
      if (my !== showSeq) return;
      if (!was) { shell(chatPane()); if (chatUser) loadConv(true); }
      return;
    }
    if (k === "ajustes") return shell(settingsPane());
    if (k === "calendario") return fetchShow("cal" + (calFrom || ""), "/api/admin/sessions" + (calFrom ? "?from=" + calFrom : ""), (r) => calendarPane(r));
    if (k === "materiales") return fetchShow("mat", "/api/admin/materials", (r) => materialsPane(r.materials));
    if (k === "tareas") {
      if (openTask) return fetchShow("sub" + openTask.id, `/api/admin/assignments/${openTask.id}/submissions`, (r) => submissionsPane(openTask, r.submissions));
      return fetchShow("tasks", "/api/admin/assignments", (r) => tasksPane(r.assignments));
    }
  }

  /* --- Alumnos --- */
  function enrSummary(uid) {
    const list = S.enrollments.filter((e) => e.user_id === uid);
    if (!list.length) return `<span class="muted">Nada asignado</span>`;
    return list.map((e) => esc(e.program === "private" ? `${e.private_n} privadas/mes` : `${programLabel(e.program, "es").split(" · ")[0]}${e.group_id ? " · " + groupName(e.group_id) : ""}${e.private_n ? ` + ${e.private_n} privadas` : ""}`) + (e.ends_at ? ` <span class="p-st p-st-off">Hasta el ${esc(new Date(e.ends_at - 1).toLocaleDateString("es-ES", { day: "numeric", month: "short", timeZone: "Europe/Madrid" }))}</span>` : "")).join("<br>");
  }
  const stateOf = (s) => !s.active ? `<span class="p-st p-st-off">Desactivado</span>` : s.activated ? `<span class="p-st p-st-done">Activo</span>` : `<span class="p-st p-st-todo">Sin activar</span>`;

  function inviteBox(inv) {
    if (!inv) return "";
    const url = inviteUrl(inv.token, inv.lang);
    const subject = inv.lang === "en" ? "Your MINAMI PROJECT student area" : "Tu área de alumno de MINAMI PROJECT";
    const bodyTxt = inv.lang === "en"
      ? `Hi ${inv.name},\n\nHere is your link to create your password and enter your student area (valid for 14 days):\n\n${url}\n\nPaula`
      : `Hola ${inv.name}:\n\nAquí tienes tu enlace para crear tu contraseña y entrar en tu área de alumno (vale 14 días):\n\n${url}\n\nPaula`;
    return `
      <div class="p-invite">
        ${inv.sent ? `<p><strong>Enviado por email a ${esc(inv.email)}.</strong> Si no le llega, cópiale este enlace:</p>` : `<p><strong>Enlace de acceso para ${esc(inv.name)}</strong> <span class="muted small">· vale 14 días y solo una vez</span></p>`}
        <input readonly value="${esc(url)}" aria-label="Enlace de acceso">
        <div class="btn-row p-row">
          <button type="button" class="btn btn-ink p-small" data-copy="${esc(url)}">Copiar enlace</button>
          <a class="btn p-small" href="mailto:${esc(inv.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyTxt)}">Enviar por email</a>
        </div>
      </div>`;
  }

  const propsBox = (list) => list.length ? `
      <section class="p-sec"><h2 class="p-h2">Propuestas de horario <span class="p-count">${list.length}</span></h2>
        ${list.map((p) => `<div class="p-prop"><span><strong>${esc(p.name)}</strong> · ${esc(p.text)}${p.note ? `<br><span class="muted small">Nota: ${esc(p.note)}</span>` : ""}</span>
          <span class="btn-row p-row"><button type="button" class="btn btn-ink p-small" data-prop-accept="${p.id}">Aceptar</button><button type="button" class="btn p-small" data-prop-reject="${p.id}">Rechazar</button><button type="button" class="link p-linkbtn" data-open-chat="${p.user_id}">Chat</button></span></div>`).join("")}
        <p class="small muted">Al aceptar, el horario o el cambio se aplican solos al calendario y al de Google, y el alumno lo ve en el chat. Al rechazar puedes escribirle el motivo.</p>
      </section>` : "";
  function studentsList() {
    return `
      ${propsBox(S.proposals || [])}
      ${inviteBox(lastInvite)}
      <section class="p-sec p-first">
        <h2 class="p-h2">Alumnos <span class="muted small">(${S.students.length})</span></h2>
        <details class="p-box" ${lastInvite || !S.students.length ? "open" : ""}><summary class="p-sum">+ Nuevo alumno</summary>
        <form id="newStudent" class="p-form p-grid" novalidate>
          <div><label for="nsName">Nombre y apellidos *</label><input id="nsName" name="name" required></div>
          <div><label for="nsEmail">Email * <span class="muted small">(el mismo con el que paga en Stripe)</span></label><input id="nsEmail" name="email" type="email" required></div>
          <div class="full"><label for="nsLearner">Si es menor: nombre del niño o niña</label><input id="nsLearner" name="learner" placeholder="Déjalo vacío si es adulto">
            <p class="small muted p-hint">Con menores, la cuenta es del padre o la madre: pon arriba su nombre y su email. Al activarla tendrá que dar su autorización.</p></div>
          <div><label for="nsLang">Idioma del portal</label><select id="nsLang" name="lang"><option value="es">Español</option><option value="en">Inglés</option></select></div>
          <div><label for="nsNotes">Notas (solo las ves tú)</label><input id="nsNotes" name="notes"></div>
          ${S.mailEnabled ? `<label class="check full"><input type="checkbox" name="send" checked> Enviarle ya por email el enlace de acceso</label>` : ""}
          <p class="p-msg full" role="alert"></p>
          <div class="full"><button class="btn btn-ink" type="submit">Crear y generar enlace</button></div>
        </form>
        </details>
        ${S.students.length ? `
        <div class="tbl-wrap"><table class="p-table">
          <thead><tr><th>Nombre</th><th>Contratado</th><th>Estado</th><th></th></tr></thead>
          <tbody>${S.students.map((s) => `
            <tr><td><strong>${esc(s.learner || s.name)}</strong>${s.learner ? `<span class="muted small"> · cuenta de ${esc(s.name)}</span>` : ""}<br><span class="muted small">${esc(s.email)}</span></td>
            <td class="small">${enrSummary(s.id)}</td><td>${stateOf(s)}</td>
            <td><button type="button" class="link p-linkbtn" data-student="${s.id}">Abrir</button></td></tr>`).join("")}
          </tbody></table></div>` : `<p class="muted">Aún no hay alumnos.</p>`}
      </section>`;
  }

  /* --- Editor de horario fijo (días y horas en hora de España) --- */
  const DAYN = ["", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
  const slotsTextEs = (v) => parseSl(v).map((x) => `${DAYN[x.d]} ${x.t}`).join(", ");
  const parseSl = (v) => { try { const a = typeof v === "string" ? JSON.parse(v || "[]") : v || []; return Array.isArray(a) ? a : []; } catch { return []; } };
  const slotRow = (sl, defMin) => `
    <div class="p-slot">
      <select name="sd" aria-label="Día">${DAYN.slice(1).map((n, i) => `<option value="${i + 1}" ${sl && sl.d === i + 1 ? "selected" : ""}>${n}</option>`).join("")}</select>
      <input name="st" type="time" value="${esc(sl?.t || "")}" aria-label="Hora" required>
      <span class="p-slot-m"><input name="sm" type="number" min="15" max="240" step="5" value="${esc(sl?.m || defMin)}" aria-label="Minutos"> min</span>
      <button type="button" class="link p-linkbtn" data-del-slot aria-label="Quitar">Quitar</button>
    </div>`;
  const slotsEditor = (slots, defMin, label) => `
    <div class="full p-slots" data-def="${defMin}">
      <span class="lbl">${label}</span>
      <div class="p-slot-list">${parseSl(slots).map((x) => slotRow(x, defMin)).join("")}</div>
      <button type="button" class="btn p-small" data-add-slot>+ Añadir día</button>
      <p class="small muted p-hint">En hora de España. Con esto se generan las clases del calendario de los alumnos y el tuyo.</p>
    </div>`;
  const readSlots = (f) => [...f.querySelectorAll(".p-slot")].map((r) => ({ d: Number(r.querySelector("[name=sd]").value), t: r.querySelector("[name=st]").value, m: Number(r.querySelector("[name=sm]").value) || 60 })).filter((x) => x.t);

  function enrForm(e, uid) {
    const prog = e ? e.program : "es-a1a2";
    return `
      <form class="p-form p-grid p-enr" data-enr="${e ? e.id : ""}" data-user="${uid}" novalidate>
        <div><label>Curso</label><select name="program">${progOpts(prog, true)}</select></div>
        <div class="p-if-course"><label>Grupo</label><select name="group_id">${groupOpts(prog, e?.group_id)}</select></div>
        <div><label>Clases privadas al mes</label><select name="private_n">
          ${[0, 4, 8].map((n) => `<option value="${n}" ${n === (e?.private_n ?? 0) ? "selected" : ""}>${n ? n + " clases" : "Ninguna"}</option>`).join("")}</select></div>
        <div class="p-if-priv full">${slotsEditor(e?.private_slots, 50, "Horario fijo de las privadas")}</div>
        <div class="p-if-priv"><label>Primera clase privada</label><input name="private_start" type="date" value="${esc(e?.private_start || "")}"></div>
        <div class="p-if-priv"><label class="check"><input type="checkbox" name="founder" ${e?.discount_c ? "checked" : ""}> Precio fundador</label><p class="small muted p-hint">Solo para privadas por separado, sin curso. El alumno lo ve en su plan. Si paga por la web con el cupón, se marca solo. Aquí no cambia lo que cobra Stripe.</p></div>
        <div><label>Último día con clases</label><input name="ends_on" type="date" value="${e?.ends_at ? new Date(e.ends_at - 1).toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" }) : ""}"><p class="small muted p-hint">Vacío = sin fecha de fin. Si se da de baja en Stripe, se rellena solo.</p></div>
        <div class="p-if-priv"><label>Texto del horario (opcional)</label><input name="private_schedule" value="${esc(e?.private_schedule || "")}" placeholder="Vacío = se genera solo"></div>
        <div class="p-if-course"><label>Unidad por la que va</label><input name="current_unit" type="number" min="1" max="99" value="${esc(e?.current_unit ?? "")}" placeholder="Vacío = sin indicar"></div>
        ${e?.stripe_sub ? `<p class="full small muted">Creado automáticamente al pagar en Stripe. Si cancela, se quita solo cuando termine la suscripción.</p>` : ""}
        <div class="p-if-priv full"><label>Enlace de Meet de las privadas</label><input name="private_meet" value="${esc(e?.private_meet || "")}" placeholder="https://meet.google.com/…"></div>
        <p class="p-msg full" role="alert"></p>
        <div class="full btn-row p-row">
          <button class="btn btn-ink p-small" type="submit">${e ? "Guardar" : "Añadir"}</button>
          ${e ? `<button class="btn p-small" type="button" data-del-enr="${e.id}">Quitar</button>` : ""}
        </div>
      </form>`;
  }

  function histHtml(r) {
    const h = r.history;
    if (!h.length) return `<p class="muted">Todavía no hay clases dadas en el último año.</p>`;
    const kind = (x) => x.kind === "group" ? "Grupo" : x.kind === "tutoring" ? "Tutoría" : "Privada";
    const day = (l) => new Date(l + ":00Z").toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
    const months = [];
    for (const x of h) { const k = x.local.slice(0, 7); if (!months.length || months.at(-1).k !== k) months.push({ k, items: [] }); months.at(-1).items.push(x); }
    const mName = (k) => { const v = new Date(k + "-15T12:00:00Z").toLocaleDateString("es-ES", { month: "long", year: "numeric", timeZone: "UTC" }); return v.charAt(0).toUpperCase() + v.slice(1); };
    return `<p><strong>${h.length} ${h.length === 1 ? "clase" : "clases"}</strong> en el último año · la última, el ${esc(day(h[0].local))} a las ${esc(h[0].local.slice(11))}</p>
      <details class="p-box"><summary class="p-sum">Ver por meses</summary>
        ${months.map((m) => `<p class="p-lbl">${esc(mName(m.k))} · ${m.items.length} ${m.items.length === 1 ? "clase" : "clases"}</p>
        <p class="small">${m.items.map((x) => `${esc(day(x.local))} ${esc(x.local.slice(11))} (${kind(x)})`).join(" · ")}</p>`).join("")}
      </details>`;
  }
  async function loadHist(id) {
    try {
      const r = await api(`/api/admin/students/${id}/history`, { quiet: true });
      paneCache["hist" + id] = r;
      const el = document.getElementById("stuHist");
      if (el && openStudent === id) el.innerHTML = histHtml(r);
    } catch {}
  }
  function studentDetail(id) {
    const s = S.students.find((x) => x.id === id);
    if (!s) { openStudent = null; return studentsList(); }
    const enr = S.enrollments.filter((e) => e.user_id === id);
    return `
      <p><button type="button" class="back" data-back>← Todos los alumnos</button></p>
      <h2 class="p-h2">${esc(s.learner || s.name)} ${stateOf(s)} <button type="button" class="btn p-small" data-open-chat="${id}">Chat</button></h2>
      ${propsBox((S.proposals || []).filter((p) => p.user_id === id))}
      ${s.tz && s.tz !== "Europe/Madrid" ? `<p class="muted">Zona horaria: <strong>${esc(s.tz.replace(/_/g, " "))}</strong>${(() => { try { const now = new Date(), off = (z) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: z, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(now).map((x) => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute); }; const h = Math.round((off(s.tz) - off("Europe/Madrid")) / 36e5 * 2) / 2; return h ? ` · ${Math.abs(h)} h ${h > 0 ? "más" : "menos"} que en España (ahora son las ${new Date().toLocaleTimeString("es-ES", { timeZone: s.tz, hour: "2-digit", minute: "2-digit" })})` : " · misma hora que España"; } catch { return ""; } })()}</p>` : ""}
      ${(() => { const av = parseSl(s.availability); return av.length ? `<p><strong>Disponibilidad para grupo:</strong> ${esc(av.map((x) => `${DAYN[x.d]} ${x.t}`).join(" · "))} <span class="muted small">(hora de España)</span></p>` : ""; })()}
      ${s.learner ? `<p class="muted">Cuenta de ${esc(s.name)} (padre/madre/tutor). ${s.consent_at ? `Autorización dada el ${esc(fmtDate(s.consent_at, "es"))}.` : "Aún no ha dado la autorización (se pide al activar la cuenta)."}</p>` : ""}
      ${inviteBox(lastInvite && lastInvite.id === id ? lastInvite : null)}
      <section class="p-sec">
        <h3 class="p-h3">Lo que tiene contratado</h3>
        <p class="small muted">Ponlo igual que en Stripe. El alumno lo ve en su área con el horario y el enlace de clase.</p>
        ${enr.map((e) => `<div class="p-box">${enrForm(e, id)}</div>`).join("")}
        <details class="p-box"><summary class="p-sum">+ Añadir curso o clases privadas</summary>${enrForm(null, id)}</details>
      </section>
      <section class="p-sec">
        <h3 class="p-h3">Clases dadas</h3>
        <div id="stuHist">${paneCache["hist" + id] ? histHtml(paneCache["hist" + id]) : `<p class="muted small">Cargando…</p>`}</div>
      </section>
      <section class="p-sec">
        <h3 class="p-h3">Datos</h3>
        <form id="editStudent" class="p-form p-grid" data-id="${id}" novalidate>
          <div><label>Nombre${s.learner ? " del padre/madre/tutor" : ""}</label><input name="name" value="${esc(s.name)}"></div>
          <div><label>Si es menor: nombre del niño o niña</label><input name="learner" value="${esc(s.learner || "")}"></div>
          <div><label>Email</label><input name="email" type="email" value="${esc(s.email)}">
            ${s.stripe_customer ? `<p class="small muted p-hint">Paga por Stripe. Si cambias el email aquí, cámbialo también en Stripe (Clientes → su ficha → Editar); si no, no podrá entrar en «Suscripción y facturas».</p>` : ""}</div>
          <div><label>Idioma del portal</label><select name="lang"><option value="es" ${s.lang === "es" ? "selected" : ""}>Español</option><option value="en" ${s.lang === "en" ? "selected" : ""}>Inglés</option></select></div>
          <div><label>Notas</label><input name="notes" value="${esc(s.notes || "")}"></div>
          <label class="check full"><input type="checkbox" name="active" ${s.active ? "checked" : ""}> Cuenta activa (si la desactivas, no puede entrar)</label>
          <p class="p-msg full" role="alert"></p>
          <div class="full btn-row p-row">
            <button class="btn btn-ink p-small" type="submit">Guardar</button>
            <button class="btn p-small" type="button" data-invite="${id}">${s.activated ? "Enlace para nueva contraseña" : "Nuevo enlace de acceso"}${S.mailEnabled ? " (se envía por email)" : ""}</button>
            <button class="btn p-small p-danger" type="button" data-del-student="${id}">Eliminar alumno</button>
          </div>
        </form>
      </section>`;
  }

  /* --- Mensajes --- */
  let threads = [], chatUser = null, convLast = 0, conv = [], convSeen = 0, convTimer = null;
  function chatPane() {
    const cur = threads.find((x) => x.user_id === chatUser);
    return `
      <div class="adm-chat ${chatUser ? "has-conv" : ""}">
        <nav class="adm-threads" aria-label="Conversaciones">
          ${threads.filter((x) => x.last_at || x.user_id === chatUser || x.active).map((x) => `
            <button type="button" class="adm-thread" data-thread="${x.user_id}" ${x.user_id === chatUser ? 'aria-current="true"' : ""}>
              <strong>${esc(x.learner || x.name)}</strong>${x.unread ? ` <span class="p-count">${x.unread}</span>` : ""}
              <span class="muted small">${x.last ? esc((x.last_sender === "teacher" ? "Tú: " : "") + x.last) : "Sin mensajes"}</span>
            </button>`).join("") || `<p class="muted" style="padding:1rem">Aún no hay alumnos.</p>`}
        </nav>
        <section class="adm-conv">
          ${cur ? `
            <header style="padding:.8rem 1rem;border-bottom:1px solid var(--line)"><button type="button" class="chat-x mob-only" data-conv-back aria-label="Volver">←</button><strong>${esc(cur.learner || cur.name)}</strong></header>
            <div class="chat-list" id="convList"></div>
            <form class="chat-form" id="convForm">${MP.chatAttach("Adjuntar archivo o foto")}<textarea id="convInput" rows="1" placeholder="Escribe una respuesta…" aria-label="Escribe una respuesta"></textarea><button class="chat-send" type="submit" aria-label="Enviar">${MP.icon("send")}</button></form>`
          : `<p class="muted" style="margin:auto;padding:2rem">Elige una conversación.</p>`}
        </section>
      </div>`;
  }
  function renderConv() {
    const list = document.getElementById("convList");
    if (!list) return;
    list.innerHTML = conv.length ? MP.chatList(conv, { mine: "teacher", lang: "es", seen: convSeen, seenTxt: "Visto", sending: "Enviando…", failed: "No se ha enviado. Vuelve a intentarlo.", today: "Hoy", yesterday: "Ayer" })
      : `<p class="muted small chat-empty">Todavía no hay mensajes. Escríbele tú el primero.</p>`;
    list.scrollTop = list.scrollHeight;
  }
  async function loadConv(reset) {
    clearTimeout(convTimer);
    if (tab !== "mensajes" || !chatUser) return;
    if (reset) { convLast = 0; conv = []; }
    try {
      const who = chatUser;
      const r = await api(`/api/admin/chat/${chatUser}?after=${convLast}`, { quiet: true });
      if (who !== chatUser) return;
      if (r.messages.length) { conv = conv.filter((x) => x.state !== "sending"); conv.push(...r.messages); convLast = r.messages.at(-1).id; }
      convSeen = r.seenByOther || 0;
      renderConv();
      if (r.messages.length) {
        const th = threads.find((x) => x.user_id === chatUser); if (th) th.unread = 0;
        main.querySelector(`[data-thread="${chatUser}"] .p-count`)?.remove();
        const left = threads.reduce((a, x) => a + (x.unread || 0), 0), b = document.getElementById("msgBadge");
        if (b) { b.hidden = !left; b.textContent = left || ""; }
        S.unreadChat = left;
      }
    } catch {}
    if (!document.hidden) convTimer = setTimeout(() => loadConv(), 5000);
  }
  // Contador de mensajes sin leer, aunque estés en otra pestaña
  setInterval(async () => {
    if (document.hidden || !S.students) return;
    try {
      const r = await api("/api/admin/chats", { quiet: true });
      threads = r.chats;
      const n = r.chats.reduce((a, x) => a + (x.user_id === chatUser && tab === "mensajes" ? 0 : x.unread), 0);
      const b = document.getElementById("msgBadge"); if (b) { b.hidden = !n; b.textContent = n || ""; }
      if (tab === "mensajes") main.querySelectorAll("[data-thread]").forEach((el) => {
        const th = threads.find((x) => x.user_id === Number(el.dataset.thread));
        const c = el.querySelector(".p-count");
        if (th && th.unread && th.user_id !== chatUser && !c) el.querySelector("strong").insertAdjacentHTML("afterend", ` <span class="p-count">${th.unread}</span>`);
      });
    } catch {}
  }, 30000);

  /* --- Calendario --- */
  let calFrom = null, moving = null, noting = null, mcEdit = null; // mcEdit: "new" o la masterclass que se está cambiando
  const sessKey = (x) => `${x.src}|${x.ref}|${x.orig}`;
  function noteForm(x) {
    const n = x.note || {};
    return `
      <form class="p-note full" data-src="${esc(x.src)}" data-ref="${x.ref}" data-orig="${esc(x.orig)}">
        <div><label>Lo que habéis visto</label><textarea name="summary" rows="3" placeholder="Ej.: Pretérito perfecto, cómo pedir en un restaurante…">${esc(n.summary || "")}</textarea></div>
        <div><label>Vocabulario nuevo <span class="muted small">(una palabra o frase por línea)</span></label><textarea name="vocab" rows="4" placeholder="la cuenta – the bill&#10;¿Me pone…? – Could I have…?">${esc(n.vocab || "")}</textarea></div>
        <div><label>Para practicar</label><textarea name="practice" rows="2" placeholder="Ej.: Escribe 5 frases sobre tu fin de semana">${esc(n.practice || "")}</textarea></div>
        ${S.mailEnabled ? `<label class="check"><input type="checkbox" name="notify" ${n.mailed_at ? "" : "checked"}> ${n.mailed_at ? "Volver a enviarlo por email (ya se envió)" : "Enviarlo por email a los alumnos de esta clase"}</label>` : ""}
        <p class="p-msg" role="alert"></p>
        <div class="btn-row p-row"><button class="btn btn-ink p-small" type="submit">Guardar resumen</button><button class="btn p-small" type="button" data-note-cancel>Cerrar</button></div>
        <p class="small muted">El alumno lo ve en su área (Clases → Clases dadas) y el vocabulario se le suma a su lista. Para borrarlo, vacía los tres campos y guarda.</p>
      </form>`;
  }
  const noteBtn = (x) => x.kind !== "masterclass" && x.status !== "cancelled" && x.startMs <= Date.now()
    ? `<button type="button" class="link p-linkbtn" data-sess-note="${esc(sessKey(x))}">${x.note ? "✓ Resumen" : "Escribir resumen"}</button>` : "";
  const calLinks = (u) => {
    const webcal = u.replace(/^https?:/, "webcal:");
    return `
      <div class="btn-row p-row">
        <a class="btn btn-ink p-small" href="https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}" target="_blank" rel="noopener">Añadir a Google Calendar</a>
        <a class="btn p-small" href="${esc(webcal)}">Apple / Outlook</a>
        <button type="button" class="btn p-small" data-copy="${esc(u)}">Copiar enlace</button>
      </div>`;
  };
  const mcButtons = (x) => `<button type="button" class="link p-linkbtn" data-mc-edit="${esc(x.id)}">Cambiar</button> · <button type="button" class="link p-linkbtn" data-mc-del="${esc(x.id)}" data-people="${x.people.length}">Eliminar</button>`;
  const mcPeople = (x) => `<details class="full p-mc" data-mc-open="${esc(x.id)}"><summary class="small">${x.people.length} de ${x.seats} apuntados</summary><p class="small muted">${esc(x.title)}${x.meet ? ` · <a class="link" href="${esc(safeUrl(x.meet))}" target="_blank" rel="noopener">Meet</a>` : ""}</p>
            ${x.people.length ? `<ul class="small">${x.people.map((p) => `<li>${esc(p.name)} · <a href="mailto:${esc(p.email)}">${esc(p.email)}</a> · ${p.lang === "en" ? "inglés" : "español"}${p.tz && p.tz !== "Europe/Madrid" ? " · " + esc(MP.tzCity(p.tz, "es")) : ""} · <button type="button" class="link p-linkbtn" data-mc-drop="${esc(x.id)}" data-id="${p.id}">Quitar</button></li>`).join("")}</ul>` : `<p class="small muted">Todavía nadie.</p>`}</details>`;
  function mcFormHtml(M, x) {
    const own = x?.own || null, sel = own ? "own:" + M.own.findIndex((o) => o.title.es === own.title.es) : x ? x.topic : M.topics[0].id;
    const op = (v, t) => `<option value="${esc(v)}" ${v === sel ? "selected" : ""}>${esc(t)}</option>`, o = own || { lang: "es", scope: "", title: {}, take: {} };
    return `
      <form class="p-form p-grid" id="mcEditForm" data-id="${esc(x?.id || "")}" novalidate>
        <div><label for="mfStart">Día y hora (hora de España)</label><input id="mfStart" name="start" type="datetime-local" value="${esc(x?.start || "")}" required></div>
        <div class="p-two"><div><label for="mfMin">Minutos</label><input id="mfMin" name="minutes" type="number" min="15" max="180" step="5" value="${x?.minutes || M.minutes}"></div>
          <div><label for="mfSeats">Plazas</label><input id="mfSeats" name="seats" type="number" min="1" max="30" value="${x?.seats || M.seats}"></div></div>
        <div class="full"><label for="mfTopic">Tema</label><select id="mfTopic" name="topic">${M.topics.map((t) => op(t.id, `${t.scope} · ${t.title}`)).join("")}${M.own.map((t, i) => op("own:" + i, `${t.scope} · ${t.title.es}`)).join("")}${op("new", "+ Otro tema…")}</select></div>
        <div class="full p-grid p-mcown" ${own ? "" : "hidden"}>
          <div><label for="mfLang">Idioma que se enseña</label><select id="mfLang" name="lang"><option value="es">Español</option><option value="ja" ${o.lang === "ja" ? "selected" : ""}>Japonés</option></select></div>
          <div><label for="mfScope">Nivel</label><input id="mfScope" name="scope" maxlength="20" placeholder="Ej.: A1–A2" value="${esc(o.scope)}"></div>
          <div><label for="mfTes">Título en español *</label><input id="mfTes" name="t_es" maxlength="120" value="${esc(o.title.es || "")}"></div>
          <div><label for="mfTen">Título en inglés</label><input id="mfTen" name="t_en" maxlength="120" value="${esc(o.title.en || "")}"></div>
          <div><label for="mfKes">Qué se llevan, en español</label><textarea id="mfKes" name="k_es" rows="2" maxlength="300" placeholder="Sales sabiendo…">${esc(o.take.es || "")}</textarea></div>
          <div><label for="mfKen">Qué se llevan, en inglés</label><textarea id="mfKen" name="k_en" rows="2" maxlength="300" placeholder="You leave able to…">${esc(o.take.en || "")}</textarea></div>
          <p class="small muted full p-hint">Si dejas el inglés vacío, en la web en inglés saldrá el texto en español.</p>
        </div>
        ${x?.people.length ? `<p class="small full">Hay ${x.people.length === 1 ? "1 persona apuntada" : x.people.length + " personas apuntadas"}. Si cambias la fecha, la hora o el tema, se les avisa por email.</p>` : ""}
        <p class="p-msg full" role="alert"></p>
        <div class="btn-row p-row full"><button class="btn btn-ink p-small" type="submit">${x ? "Guardar cambios" : "Publicar masterclass"}</button><button class="btn p-small" type="button" data-mc-close>Cerrar</button></div>
      </form>`;
  }
  let mcData = null, mcOpen = false;
  main.addEventListener("toggle", (e) => { if (e.target.id === "mcBox") mcOpen = e.target.open; }, true);
  function mcBox(r) {
    const M = r.masterclass; if (!M) return "";
    mcData = M;
    const when = (x) => { const t = new Date(x.start + ":00").toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long", ...(x.start.slice(0, 4) !== String(new Date().getFullYear()) ? { year: "numeric" } : {}) }); return t.charAt(0).toUpperCase() + t.slice(1) + ", " + x.start.slice(11); };
    // También se puede cambiar una automática de más adelante, desde su día en el calendario
    const far = mcEdit && mcEdit !== "new" && !M.list.some((x) => x.id === mcEdit) ? r.sessions.find((x) => x.mc?.id === mcEdit)?.mc : null;
    return `
      <details class="p-box" id="mcBox" ${mcOpen || mcEdit ? "open" : ""}><summary class="p-sum">Masterclass gratuitas (${M.list.length}): añadir, cambiar o eliminar</summary>
        <p class="small muted">Estas son las que se ven ahora en la web para apuntarse.</p>
        ${M.list.length || far ? `<ul class="p-sesslist">${[...M.list, ...(far ? [far] : [])].map((x) => `
          <li class="p-sess p-mcrow"><span class="p-sess-n"><strong>${esc(when(x))}</strong><br><span class="small muted">${esc(x.scope)} · ${esc(x.title)} · ${x.minutes} min</span></span>
            <span class="p-nowrap">${mcButtons(x)}</span>${mcEdit === x.id ? `<div class="full">${mcFormHtml(M, x)}</div>` : mcPeople(x)}</li>`).join("")}</ul>` : `<p class="muted">Ahora no hay ninguna publicada.</p>`}
        ${mcEdit === "new" ? `<div class="p-mcnew"><strong>Nueva masterclass</strong>${mcFormHtml(M, null)}</div>` : `<div class="btn-row p-row"><button type="button" class="btn btn-ink p-small" data-mc-edit="new">+ Añadir masterclass</button></div>`}
        <label class="check p-mcauto"><input type="checkbox" id="mcAuto" ${M.auto ? "checked" : ""}> Publicar solas las de los miércoles a las 20:00 (cuatro al mes)</label>
        <p class="small muted p-hint">${M.auto ? "Van saliendo con mes y medio de antelación. Si lo quitas, las que ya están publicadas se quedan y no salen más." : "Está parado: solo salen las que ya estaban publicadas y las que añadas tú."}</p>
      </details>`;
  }
  function calendarPane(r) {
    const recent = r.recent || [];
    const inRecent = recent.some((x) => sessKey(x) === noting);
    const byDay = new Map();
    r.sessions.forEach((x) => { const d = x.local.slice(0, 10); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(x); });
    const dayLabel = (d) => { const t = new Date(d + "T12:00:00").toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" }); return t.charAt(0).toUpperCase() + t.slice(1); };
    const shift = (n) => new Date(Date.parse(r.from + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
    const row = (x) => {
      const key = `${x.src}|${x.ref}|${x.orig}`;
      const st = x.status === "cancelled" ? '<span class="p-st p-st-off">Cancelada</span>' : x.status === "moved" ? `<span class="p-st p-st-sent">Cambiada · era ${esc(x.orig.slice(8, 10) + "/" + x.orig.slice(5, 7) + " " + x.orig.slice(11))}</span>` : "";
      return `
        <li class="p-sess ${x.status === "cancelled" ? "is-off" : ""}">
          <span class="p-sess-t">${esc(x.local.slice(11))}</span>
          <span class="p-sess-n">${esc(x.title)} <span class="muted small">· ${x.minutes} min</span> ${st}</span>
          <span class="p-nowrap">
            ${x.kind === "masterclass" ? (x.startMs > Date.now() ? mcButtons(x.mc) : "") : x.kind === "tutoring" ? `<button type="button" class="link p-linkbtn" data-sess-cancel="${esc(key)}">Cancelar</button>` : x.status === "scheduled" ? `<button type="button" class="link p-linkbtn" data-sess-cancel="${esc(key)}">Cancelar</button> · <button type="button" class="link p-linkbtn" data-sess-move="${esc(key)}">Mover</button>`
              : `<button type="button" class="link p-linkbtn" data-sess-restore="${esc(key)}">Deshacer</button>`}
            ${noteBtn(x) ? " · " + noteBtn(x) : ""}
          </span>
          ${x.kind === "masterclass" ? mcPeople(x.mc) : ""}
          ${noting === key && !inRecent ? noteForm(x) : ""}
          ${moving === key ? `
            <form class="p-move full" data-key="${esc(key)}">
              <label>Nueva fecha y hora (hora de España)</label>
              <div class="inline-form"><input name="when" type="datetime-local" value="${esc(x.local)}" required><button class="btn btn-ink p-small" type="submit">Mover</button><button class="btn p-small" type="button" data-move-cancel>Cerrar</button></div>
            </form>` : ""}
        </li>`;
    };
    return `
      <details class="p-box"><summary class="p-sum">${S.google?.connected ? "Tu Google Calendar está conectado" : "Ver las clases en tu calendario del móvil"}</summary>
        ${S.google?.connected
          ? `<p class="muted small">Las clases están en tu Google Calendar${S.google.account ? ` (${esc(S.google.account)})` : ""} y los alumnos las reciben como invitaciones. Lo que canceles o muevas aquí se cambia allí al momento y Google avisa a los alumnos.</p>`
          : `<p class="muted small">Suscríbete una vez y verás todas las clases (grupos y privadas) en tu calendario. Los cambios que hagas aquí se actualizan solos, aunque Google puede tardar unas horas en reflejarlos. Para que sea al momento, conecta Google Calendar en Ajustes.</p>
        ${calLinks(r.calendar)}`}
      </details>
      ${mcBox(r)}
      ${recent.length ? `
      <section class="p-sec p-first">
        <h2 class="p-h2">Últimas clases <span class="muted small">(7 días)</span>${recent.filter((x) => !x.note).length ? ` <span class="p-count">${recent.filter((x) => !x.note).length}</span>` : ""}</h2>
        <p class="small muted">Escribe un resumen corto al terminar cada clase: lo que habéis visto, el vocabulario nuevo y algo para practicar. Le llega al alumno por email y lo tiene en su área.</p>
        <ul class="p-sesslist">${recent.map((x) => `
          <li class="p-sess">
            <span class="p-sess-t">${esc(x.local.slice(8, 10) + "/" + x.local.slice(5, 7))}</span>
            <span class="p-sess-n">${esc(x.local.slice(11))} · ${esc(x.title)}</span>
            <span class="p-nowrap">${noteBtn(x)}</span>
            ${noting === sessKey(x) ? noteForm(x) : ""}
          </li>`).join("")}</ul>
      </section>` : ""}
      <section class="p-sec">
        <div class="p-calnav">
          <button type="button" class="btn p-small" data-cal-from="${shift(-42)}">← Anteriores</button>
          <span class="muted small">Del ${esc(dayLabel(r.from))} al ${esc(dayLabel(r.to))}</span>
          <button type="button" class="btn p-small" data-cal-from="${shift(42)}">Siguientes →</button>
        </div>
        ${S.mailEnabled && !S.google?.connected ? `<label class="check" style="margin-top:1rem"><input type="checkbox" id="calNotify" checked> Avisar por email a los alumnos cuando cancele o mueva una clase</label>` : ""}
        ${r.sessions.length ? [...byDay.entries()].map(([d, list]) => `<h3 class="p-h3 p-day">${esc(dayLabel(d))}</h3><ul class="p-sesslist">${list.map(row).join("")}</ul>`).join("")
          : `<p class="muted">No hay clases en estas fechas. Pon el horario fijo en cada grupo (pestaña Grupos) y en las privadas de cada alumno.</p>`}
      </section>`;
  }

  /* --- Ajustes --- */
  function settingsPane() {
    const st = S.settings || {};
    const on = (x) => x ? '<span class="p-st p-st-done">Conectado</span>' : '<span class="p-st p-st-todo">Sin conectar</span>';
    return `
      <section class="p-sec"><h2 class="p-h2">Ajustes</h2>
        <form id="settingsForm" class="p-form p-grid" novalidate>
          ${slotsEditor(st.tutor_slots, 30, "Huecos para tutorías (30 min cada uno)")}
          <p class="full small muted p-hint" style="margin-top:-.6rem">Cada hueco es una tutoría de 30 min que se repite cada semana. Los alumnos de curso reservan desde su área, como máximo 2 al mes por curso y con 24 h de antelación; los huecos que coincidan con una clase tuya no se ofrecen. Vacío = no hay reserva de tutorías.</p>
          <input type="hidden" name="booking_url" value="${esc(st.booking_url || "")}">
          <div class="full"><label>Email donde recibes los avisos</label><input name="notify_email" type="email" value="${esc(st.notify_email || "")}">
            <p class="small muted p-hint">Entregas nuevas, tutorías reservadas o canceladas, matrículas, cambios de plan, bajas y pagos fallidos.</p></div>
          <div class="full"><label>Email para avisos técnicos</label><input name="alert_email" type="email" value="${esc(st.alert_email || "")}">
            <p class="small muted p-hint">Si algo falla (Google Calendar, el envío de emails o un error del servidor), llega un aviso aquí. Como mucho uno cada 6 horas por cada tipo de fallo.</p></div>
          <p class="p-msg full" role="alert"></p>
          <div class="full"><button class="btn btn-ink" type="submit">Guardar</button></div>
        </form>
      </section>
      ${MP.installHtml({ title: "Instala el panel en tu móvil", lead: "Se abre a pantalla completa desde un icono, como una app.", btn: "Instalar", ios: "En el iPhone: pulsa Compartir (el cuadrado con la flecha) y después «Añadir a pantalla de inicio».", other: "Abre el menú del navegador y elige «Instalar aplicación» o «Añadir a pantalla de inicio».", later: "Ahora no" })}
      <section class="p-sec"><h2 class="p-h2">Copia de seguridad</h2>
        <p class="small muted">Descarga en Excel (CSV) los datos del portal. Los archivos subidos no van incluidos.</p>
        <div class="btn-row p-row">
          <a class="btn p-small" href="/api/admin/export/alumnos" download>Alumnos y lo contratado</a>
          <a class="btn p-small" href="/api/admin/export/entregas" download>Tareas, entregas y correcciones</a>
          <a class="btn p-small" href="/api/admin/export/grupos" download>Grupos y horarios</a>
        </div>
      </section>
      <section class="p-sec"><h2 class="p-h2">Conexiones</h2>
        <table class="p-table"><tbody>
          <tr><td><strong>Emails (Brevo)</strong><br><span class="muted small">Enlaces de acceso, avisos de tareas y correcciones, recuperar contraseña</span></td><td>${on(S.mailEnabled)}</td></tr>
          <tr><td><strong>Pagos (Stripe)</strong><br><span class="muted small">Alta automática al pagar y baja al terminar la suscripción</span></td><td>${on(S.stripeEnabled)}</td></tr>
          <tr><td><strong>Google Calendar</strong><br><span class="muted small">Las clases aparecen en tu calendario y los alumnos reciben invitaciones con Meet</span></td><td>${on(S.google?.connected)}</td></tr>
        </tbody></table>
      </section>
      ${googleBox()}`;
  }
  function googleBox() {
    const g = S.google || {};
    if (!g.configured) return `<section class="p-sec"><h2 class="p-h2">Google Calendar</h2><p class="muted">Falta configurar en Cloudflare los Secrets <code>GOOGLE_CLIENT_ID</code> y <code>GOOGLE_CLIENT_SECRET</code>.</p></section>`;
    return `
      <section class="p-sec"><h2 class="p-h2">Google Calendar</h2>
        ${g.connected ? `
          <p>Conectado${g.account ? ` con <strong>${esc(g.account)}</strong>` : ""}.${g.lastSync ? ` Última sincronización: ${esc(new Date(g.lastSync).toLocaleString("es-ES"))}.` : ""}</p>
          <p class="small muted">Cada grupo y las privadas de cada alumno son una serie de eventos en tu calendario. Los alumnos van como invitados (no ven a los demás) y Google les avisa de cada cambio. Si no pones enlace de Meet, se crea uno solo.</p>
          ${g.error ? `<p class="err-msg small">Último error: ${esc(g.error)}</p>` : ""}
          <p class="p-msg" id="gMsg" role="status"></p>
          <div class="btn-row p-row">
            <button type="button" class="btn btn-ink p-small" data-gsync>Sincronizar todo ahora</button>
            <button type="button" class="btn p-small p-danger" data-gdisconnect>Desconectar</button>
          </div>`
        : `<p>Conecta tu cuenta de Google Workspace para que las clases se creen en tu Google Calendar y los alumnos reciban las invitaciones.</p>
          <div class="btn-row p-row"><button type="button" class="btn btn-ink" data-gconnect>Conectar con Google Calendar</button></div>`}
      </section>`;
  }

  /* --- Grupos --- */
  function groupForm(g) {
    return `
      <form id="groupForm" class="p-form p-grid" data-id="${g ? g.id : ""}" novalidate>
        <div><label>Nombre del grupo *</label><input name="name" value="${esc(g?.name || "")}" placeholder="Ej.: A1–A2 Mañana enero" required></div>
        <div><label>Curso *</label><select name="program">${progOpts(g?.program || "es-a1a2")}</select></div>
        ${slotsEditor(g?.slots, 60, "Horario fijo de clases")}
        <div><label>Fecha de inicio</label><input name="start_date" type="date" value="${esc(g?.start_date || "")}"></div>
        <div><label>Fecha de fin (opcional)</label><input name="end_date" type="date" value="${esc(g?.end_date || "")}"></div>
        <div class="full"><label>Enlace fijo de Meet</label><input name="meet_url" value="${esc(g?.meet_url || "")}" placeholder="https://meet.google.com/…"></div>
        <details class="full"><summary class="p-sum small">Texto del horario personalizado (opcional)</summary>
          <div class="p-grid" style="margin-top:.8rem">
            <div><label>En español</label><input name="schedule_es" value="${esc(g?.schedule_es || "")}" placeholder="Vacío = se genera solo"></div>
            <div><label>En inglés</label><input name="schedule_en" value="${esc(g?.schedule_en || "")}" placeholder="Empty = generated"></div>
          </div></details>
        <label class="check full"><input type="checkbox" name="active" ${!g || g.active ? "checked" : ""}> Grupo abierto</label>
        <label class="check full"><input type="checkbox" name="listed" ${!g || g.listed !== 0 ? "checked" : ""}> Mostrar en la web (horario y plazas libres en la página del curso)</label>
        <p class="p-msg full" role="alert"></p>
        <div class="full btn-row p-row"><button class="btn btn-ink p-small" type="submit">${g ? "Guardar cambios" : "Crear grupo"}</button>
        ${g ? `<button class="btn p-small" type="button" data-cancel-group>Cancelar</button>` : ""}</div>
      </form>`;
  }
  function groupsPane() {
    const g = editGroup ? S.groups.find((x) => x.id === editGroup) : null;
    return `
      <section class="p-sec"><h2 class="p-h2">${g ? "Editar grupo" : "Nuevo grupo"}</h2>${groupForm(g)}</section>
      <section class="p-sec"><h2 class="p-h2">Grupos</h2>
        ${S.groups.length ? `<div class="tbl-wrap"><table class="p-table"><thead><tr><th>Grupo</th><th>Horario</th><th>Alumnos</th><th></th></tr></thead><tbody>
        ${S.groups.map((x) => `<tr><td><strong>${esc(x.name)}</strong>${x.active ? "" : ' <span class="p-st p-st-off">Cerrado</span>'}<br><span class="muted small">${esc(programLabel(x.program, "es"))}${x.start_date ? " · empieza " + esc(fmtDate(x.start_date, "es")) : ""}</span></td>
          <td class="small">${esc(x.schedule_es || slotsTextEs(x.slots) || "—")}</td>
          <td>${((n) => n >= MAX_GROUP ? `<strong>${n}/${MAX_GROUP}</strong> <span class="p-st p-st-todo">Completo</span>` : `${n}/${MAX_GROUP}`)(S.enrollments.filter((e) => e.group_id === x.id).length)}</td>
          <td class="p-nowrap"><button type="button" class="link p-linkbtn" data-edit-group="${x.id}">Editar</button> · <button type="button" class="link p-linkbtn" data-del-group="${x.id}">Borrar</button></td></tr>`).join("")}
        </tbody></table></div>` : `<p class="muted">Aún no hay grupos.</p>`}
      </section>`;
  }

  /* --- Destino (curso/grupo o alumno) para materiales y tareas --- */
  function targetFields(x) {
    const mode = x?.user_id ? "user" : "course";
    return `
      <div class="full"><span class="lbl">Para quién</span><div class="radio-row">
        <label><input type="radio" name="mode" value="course" ${mode === "course" ? "checked" : ""}> Un curso o grupo</label>
        <label><input type="radio" name="mode" value="user" ${mode === "user" ? "checked" : ""}> Un alumno concreto</label></div></div>
      <div class="p-if-mode-course"><label>Curso</label><select name="program">${progOpts(x?.program || "es-a1a2", true)}</select></div>
      <div class="p-if-mode-course"><label>Grupo</label><select name="group_id">${groupOpts(x?.program || "es-a1a2", x?.group_id).replace("— Sin grupo —", "Todos los grupos del curso")}</select></div>
      <div class="p-if-mode-user"><label>Alumno</label><select name="user_id">${studentOpts(x?.user_id)}</select></div>
      <div><label>Unidad (número)</label><input name="unit" type="number" min="1" max="99" value="${esc(x?.unit ?? "")}" placeholder="Vacío = general"></div>`;
  }
  const readTarget = (f) => {
    const mode = f.querySelector("[name=mode]:checked").value;
    return mode === "user"
      ? { user_id: f.elements.user_id.value || null, program: "private", unit: f.elements.unit.value }
      : { program: f.elements.program.value, group_id: f.elements.group_id.value || null, unit: f.elements.unit.value };
  };

  /* --- Materiales --- */
  function materialsPane(list) {
    return `
      <section class="p-sec"><h2 class="p-h2">Subir material</h2>
        <form id="matForm" class="p-form p-grid" novalidate>
          ${targetFields(null)}
          <div><label>Título *</label><input name="title" placeholder="Ej.: Vocabulario del restaurante" required></div>
          <div class="full"><span class="lbl">Tipo</span><div class="radio-row">
            <label><input type="radio" name="kind" value="file" checked> Archivo</label>
            <label><input type="radio" name="kind" value="link"> Enlace (vídeo, web, Drive…)</label></div></div>
          <div class="full p-if-kind-file"><label>Archivo (máx. 20 MB)</label><input name="file" type="file"></div>
          <div class="full p-if-kind-link"><label>Enlace</label><input name="url" placeholder="https://…"></div>
          <p class="p-msg full" role="alert"></p>
          <div class="full"><button class="btn btn-ink" type="submit">Publicar</button></div>
        </form>
      </section>
      <section class="p-sec"><h2 class="p-h2">Materiales publicados <span class="muted small">(${list.length})</span></h2>
        ${list.length ? `<div class="tbl-wrap"><table class="p-table"><thead><tr><th>Material</th><th>Para</th><th>Unidad</th><th></th></tr></thead><tbody>
        ${list.map((m) => `<tr><td><strong>${esc(m.title)}</strong><br><span class="muted small">${m.kind === "link" ? "Enlace" : esc((m.filename || "archivo") + " · " + fmtSize(m.size))}</span></td>
          <td class="small">${targetText(m)}</td><td>${m.unit ?? "General"}</td>
          <td class="p-nowrap">${m.kind === "link" ? `<a class="link" href="${esc(safeUrl(m.url))}" target="_blank" rel="noopener">Abrir</a>` : `<a class="link" href="/api/files/material/${m.id}">Descargar</a>`} · <button type="button" class="link p-linkbtn" data-del-mat="${m.id}">Borrar</button></td></tr>`).join("")}
        </tbody></table></div>` : `<p class="muted">Aún no hay materiales.</p>`}
      </section>`;
  }

  /* --- Tareas --- */
  const MAX_TASK_FILES = 10;
  const taskFile = (x) => `<a class="link" href="/api/files/task/${x.id}">${esc(x.name)}</a> <span class="muted">${esc(fmtSize(x.size))}</span>`;
  function taskForm(a) {
    return `
      <form id="taskForm" class="p-form p-grid" data-id="${a ? a.id : ""}" novalidate>
        ${targetFields(a)}
        <div><label>Título *</label><input name="title" value="${esc(a?.title || "")}" required></div>
        <div><label>Fecha límite</label><input name="due" type="date" value="${esc(a?.due || "")}"></div>
        <div class="full"><label>Instrucciones</label><textarea name="instructions">${esc(a?.instructions || "")}</textarea></div>
        ${a?.files?.length ? `<div class="full"><span class="lbl">Archivos de la tarea</span>${a.files.map((x) => `<p class="small">${taskFile(x)} <label class="check p-rmf"><input type="checkbox" name="rmf" value="${x.id}"> Quitar</label></p>`).join("")}</div>` : ""}
        <div class="full"><label>${a?.files?.length ? "Añadir archivos" : "Adjuntar archivos (opcional)"}</label><input name="files" type="file" multiple><p class="small muted p-hint">Puedes elegir varios a la vez: hasta ${MAX_TASK_FILES}, de 20 MB cada uno como máximo.</p></div>
        ${!a && S.mailEnabled ? `<label class="check full"><input type="checkbox" name="notify" checked> Avisar por email a los alumnos</label>` : ""}
        <p class="p-msg full" role="alert"></p>
        <div class="full btn-row p-row"><button class="btn btn-ink" type="submit">${a ? "Guardar cambios" : "Publicar tarea"}</button>
        ${a ? `<button class="btn" type="button" data-cancel-task>Cancelar</button>` : ""}</div>
      </form>`;
  }
  let taskCache = [];
  function tasksPane(list) {
    taskCache = list;
    const a = editTask ? list.find((x) => x.id === editTask) : null;
    return `
      <section class="p-sec"><h2 class="p-h2">${a ? "Editar tarea" : "Nueva tarea"}</h2>${taskForm(a)}</section>
      <section class="p-sec"><h2 class="p-h2">Tareas</h2>
        ${list.length ? `<div class="tbl-wrap"><table class="p-table"><thead><tr><th>Tarea</th><th>Para</th><th>Entregas</th><th></th></tr></thead><tbody>
        ${list.map((x) => `<tr><td><strong>${esc(x.title)}</strong><br><span class="muted small">${x.unit ? "Unidad " + x.unit : "General"}${x.due ? " · entrega " + esc(fmtDate(x.due, "es")) : ""}${x.files?.length ? ` · ${x.files.length === 1 ? "1 archivo" : x.files.length + " archivos"}` : ""}</span></td>
          <td class="small">${targetText(x)}</td>
          <td>${x.n_sub}${x.n_pending ? ` <span class="p-st p-st-todo">${x.n_pending} por corregir</span>` : ""}</td>
          <td class="p-nowrap"><button type="button" class="link p-linkbtn" data-open-task="${x.id}">Entregas</button> · <button type="button" class="link p-linkbtn" data-edit-task="${x.id}">Editar</button> · <button type="button" class="link p-linkbtn" data-del-task="${x.id}">Borrar</button></td></tr>`).join("")}
        </tbody></table></div>` : `<p class="muted">Aún no hay tareas.</p>`}
      </section>`;
  }
  function submissionsPane(a, subs) {
    return `
      <p><button type="button" class="back" data-back-task>← Todas las tareas</button></p>
      <h2 class="p-h2">${esc(a.title)}</h2>
      <p class="muted small">${targetText(a)}${a.due ? " · entrega " + esc(fmtDate(a.due, "es")) : ""}</p>
      ${a.instructions ? `<div class="p-instr">${richText(a.instructions)}</div>` : ""}
      ${(a.files || []).map((x) => `<p class="small">${taskFile(x)}</p>`).join("")}
      <section class="p-sec">
        ${subs.length ? subs.map((s) => `
          <article class="p-box p-subm">
            <p><strong>${esc(s.name)}</strong> <span class="muted small">· entregada ${esc(fmtDate(s.submitted_at, "es"))}</span> ${s.corrected_at ? '<span class="p-st p-st-done">Corregida</span>' : '<span class="p-st p-st-todo">Por corregir</span>'}</p>
            ${s.text ? `<div class="p-quote">${richText(s.text)}</div>` : ""}
            ${s.filename ? `<p><a class="link" href="/api/files/submission/${s.id}">Archivo: ${esc(s.filename)}</a> <span class="muted small">${esc(fmtSize(s.size))}</span></p>` : ""}
            <form class="p-form p-fbform" data-sub="${s.id}" novalidate>
              <div><label for="fb${s.id}">Corrección</label><textarea id="fb${s.id}" name="feedback">${esc(s.feedback || "")}</textarea></div>
              ${s.fb_filename ? `<p class="small"><a class="link" href="/api/files/feedback/${s.id}">Archivo corregido: ${esc(s.fb_filename)}</a></p>` : ""}
              <div><label for="ff${s.id}">Adjuntar archivo corregido (opcional)</label><input id="ff${s.id}" name="file" type="file"></div>
              <p class="p-msg" role="alert"></p>
              <div class="btn-row p-row"><button class="btn btn-ink p-small" type="submit">${s.corrected_at ? "Actualizar corrección" : "Enviar corrección"}</button>
              ${s.corrected_at ? `<button class="btn p-small" type="button" data-reopen="${s.id}">Dejar que la repita</button>` : ""}</div>
            </form>
          </article>`).join("") : `<p class="muted">Nadie la ha entregado todavía.</p>`}
      </section>`;
  }

  /* ---------- Interacción ---------- */
  function syncForm(f) {
    if (!f) return;
    const prog = f.elements.program?.value;
    const mode = f.querySelector("[name=mode]:checked")?.value;
    const kind = f.querySelector("[name=kind]:checked")?.value;
    const priv = f.elements.private_n ? Number(f.elements.private_n.value) > 0 : false;
    f.querySelectorAll(".p-if-course").forEach((el) => (el.hidden = prog === "private"));
    f.querySelectorAll(".p-if-priv").forEach((el) => (el.hidden = !priv));
    f.querySelectorAll(".p-if-mode-course").forEach((el) => (el.hidden = mode !== "course"));
    f.querySelectorAll(".p-if-mode-user").forEach((el) => (el.hidden = mode !== "user"));
    f.querySelectorAll(".p-if-kind-file").forEach((el) => (el.hidden = kind !== "file"));
    f.querySelectorAll(".p-if-kind-link").forEach((el) => (el.hidden = kind !== "link"));
  }
  const syncAll = () => main.querySelectorAll("form").forEach(syncForm);
  new MutationObserver(syncAll).observe(main, { childList: true, subtree: false });

  main.addEventListener("change", (e) => {
    if (e.target.id === "mcAuto") { api("/api/admin/masterclass/auto", { method: "POST", json: { on: e.target.checked } }).then(() => show("calendario")).catch((err) => { e.target.checked = !e.target.checked; alert(errText(err)); }); return; }
    const f = e.target.form;
    if (!f) return;
    if (e.target.id === "mfTopic") {
      const v = e.target.value, el = f.elements, o = v.startsWith("own:") ? mcData.own[Number(v.slice(4))] : { lang: "es", scope: "", title: { es: "", en: "" }, take: { es: "", en: "" } };
      f.querySelector(".p-mcown").hidden = !(v === "new" || v.startsWith("own:"));
      el.lang.value = o.lang; el.scope.value = o.scope; el.t_es.value = o.title.es; el.t_en.value = o.title.en; el.k_es.value = o.take.es; el.k_en.value = o.take.en;
      return;
    }
    if (e.target.name === "program" && f.elements.group_id) {
      const keepLabel = f.id === "matForm" || f.id === "taskForm";
      f.elements.group_id.innerHTML = keepLabel ? groupOpts(e.target.value).replace("— Sin grupo —", "Todos los grupos del curso") : groupOpts(e.target.value);
    }
    syncForm(f);
  });

  main.addEventListener("change", async (e) => {
    if (!e.target.matches("#convForm .chat-fin")) return;
    const file = e.target.files[0]; e.target.value = "";
    if (!file || !chatUser) return;
    if (file.size > MAX_FILE) { alert("El archivo pesa más de 20 MB."); return; }
    const i = document.getElementById("convInput"), caption = i.value.trim(); i.value = "";
    const tmp = { id: "tmp" + Date.now(), sender: "teacher", body: caption || "📎 " + file.name, at: Date.now(), state: "sending", file: { name: file.name, local: true } };
    conv.push(tmp); renderConv();
    try { await api(`/api/admin/chat/${chatUser}/file`, { method: "POST", file, quiet: true, headers: { "x-caption": encodeURIComponent(caption) } }); loadConv(); }
    catch { tmp.state = "failed"; renderConv(); if (caption && !i.value) i.value = caption; }
  });
  main.addEventListener("keydown", (e) => {
    if (e.target.id === "convInput" && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.target.form.requestSubmit(); }
  });

  document.addEventListener("click", (e) => {
    const nav = main.querySelector(".app-nav");
    if (nav && nav.classList.contains("more-open") && !e.target.closest("[data-more]")) nav.classList.remove("more-open");
  });
  main.addEventListener("click", async (e) => {
    const b = e.target.closest("button, a");
    if (!b) return;
    const d = b.dataset;
    if ("more" in d) { const nav = b.closest(".app-nav"); nav.classList.toggle("more-open"); b.setAttribute("aria-expanded", nav.classList.contains("more-open")); return; }
    if (b.id === "logout2") { MP.cache.clear(); await api("/api/logout", { method: "POST" }).catch(() => {}); location.href = "/portal/admin/"; return; }
    if ("convBack" in d) { chatUser = null; clearTimeout(convTimer); shell(chatPane()); return; }
    try {
      if (d.thread) { chatUser = Number(d.thread); shell(chatPane()); document.getElementById("msgBadge")?.setAttribute("hidden", ""); return loadConv(true); }
      if (d.openChat) { chatUser = Number(d.openChat); openStudent = null; await refresh(); return show("mensajes"); }
      if (d.propAccept || d.propReject) {
        const pid = d.propAccept || d.propReject;
        let reply = "";
        if (d.propReject) { reply = prompt("Motivo o alternativa para el alumno (opcional):", ""); if (reply === null) return; }
        else if (!confirm("¿Aceptar esta propuesta? Se aplicará al calendario y se avisará al alumno.")) return;
        try { await api(`/api/admin/proposals/${pid}`, { method: "POST", json: { action: d.propAccept ? "accept" : "reject", reply } }); }
        catch (err) { alert(err.code === "slot_taken" ? "Ese hueco ya no está libre (otra clase lo ocupa). Recházala y proponle otro por el chat." : errText(err)); }
        await refresh(); return show("alumnos");
      }
      if (d.tab) { openStudent = null; openTask = null; editGroup = null; editTask = null; lastInvite = null; calFrom = null; moving = null; noting = null; bgRefresh(); return show(d.tab); }
      if ("gconnect" in d) { const r = await api("/api/admin/google/connect", { method: "POST" }); location.href = r.url; return; }
      if ("gdisconnect" in d) {
        if (!confirm("¿Desconectar Google Calendar? Las clases que ya están en tu calendario se quedan, pero dejarán de actualizarse.")) return;
        await api("/api/admin/google/disconnect", { method: "POST" }); await refresh(); return show("ajustes");
      }
      if ("gsync" in d) {
        const m = document.getElementById("gMsg"); b.disabled = true;
        const { sources } = await api("/api/admin/google/sources");
        let i = 0, fails = 0;
        for (const x of sources) {
          i++; msg(m, `Sincronizando ${i} de ${sources.length}…`, true);
          try { await api("/api/admin/google/sync", { method: "POST", json: x }); } catch { fails++; }
        }
        await refresh(); show("ajustes");
        setTimeout(() => msg(document.getElementById("gMsg"), fails ? `Terminado con ${fails} error(es). Mira el último error arriba.` : `Listo: ${sources.length} horarios sincronizados.`, !fails), 50);
        return;
      }
      if ("addSlot" in d) { const box = b.closest(".p-slots"); box.querySelector(".p-slot-list").insertAdjacentHTML("beforeend", slotRow(null, Number(box.dataset.def))); return; }
      if ("delSlot" in d) { b.closest(".p-slot").remove(); return; }
      if (d.calFrom) { calFrom = d.calFrom; moving = null; return show("calendario"); }
      if (d.sessNote) { noting = d.sessNote; moving = null; const k = "cal" + (calFrom || ""); return paneCache[k] ? shell(calendarPane(paneCache[k])) : show("calendario"); }
      if ("noteCancel" in d) { noting = null; const k = "cal" + (calFrom || ""); return paneCache[k] ? shell(calendarPane(paneCache[k])) : show("calendario"); }
      const calRe = () => { const k = "cal" + (calFrom || ""); return paneCache[k] ? shell(calendarPane(paneCache[k])) : show("calendario"); };
      if (d.mcEdit) { mcEdit = d.mcEdit; await calRe(); const f = document.getElementById("mcEditForm"); f?.scrollIntoView({ block: "center" }); return f?.elements.start.focus({ preventScroll: true }); }
      if ("mcClose" in d) { mcEdit = null; return calRe(); }
      if (d.mcDel) {
        const n = Number(d.people);
        if (!confirm(`¿Eliminar esta masterclass? Desaparece de la web y de tu calendario.${n ? ` Se avisará por email a ${n === 1 ? "la persona apuntada" : `las ${n} personas apuntadas`}.` : ""} No se puede deshacer.`)) return;
        await api("/api/admin/masterclass/" + encodeURIComponent(d.mcDel), { method: "DELETE" });
        mcEdit = null; return show("calendario");
      }
      if (d.mcDrop) {
        if (!confirm("¿Quitar a esta persona de la lista? Su plaza queda libre y no se le avisa.")) return;
        await api(`/api/admin/masterclass/${encodeURIComponent(d.mcDrop)}/people/${d.id}`, { method: "DELETE" });
        return show("calendario");
      }
      if (d.sessMove) { moving = d.sessMove; return show("calendario"); }
      if ("moveCancel" in d) { moving = null; return show("calendario"); }
      if (d.sessCancel || d.sessRestore) {
        const [src, ref, orig] = (d.sessCancel || d.sessRestore).split("|");
        if (d.sessCancel && !confirm("¿Cancelar esta clase?")) return;
        const notify = !!document.getElementById("calNotify")?.checked;
        await api("/api/admin/sessions", { method: "POST", json: { src, ref, orig, action: d.sessCancel ? "cancel" : "restore", notify } });
        return show("calendario");
      }
      if (d.copy) { await navigator.clipboard.writeText(d.copy).catch(() => {}); b.textContent = "Copiado"; return; }
      if (d.student) { openStudent = Number(d.student); lastInvite = null; return show("alumnos"); }
      if ("back" in d) { openStudent = null; lastInvite = null; return show("alumnos"); }
      if (d.invite) {
        const s = S.students.find((x) => x.id === Number(d.invite));
        const r = await api(`/api/admin/students/${d.invite}/invite`, { method: "POST", json: { send: S.mailEnabled } });
        lastInvite = { id: s.id, token: r.invite, name: s.name.split(" ")[0], email: s.email, lang: s.lang, sent: r.sent };
        return show("alumnos");
      }
      if (d.delStudent) {
        if (!confirm("¿Eliminar este alumno y todas sus entregas? No se puede deshacer.")) return;
        await api(`/api/admin/students/${d.delStudent}`, { method: "DELETE" });
        openStudent = null; await refresh(); return show("alumnos");
      }
      if (d.delEnr) { await api(`/api/admin/enrollments/${d.delEnr}`, { method: "DELETE" }); await refresh(); return show("alumnos"); }
      if (d.editGroup) { editGroup = Number(d.editGroup); show("grupos"); return scrollTo({ top: 0, behavior: "smooth" }); }
      if ("cancelGroup" in d) { editGroup = null; return show("grupos"); }
      if (d.delGroup) {
        if (!confirm("¿Borrar este grupo? Sus alumnos se quedan sin grupo asignado.")) return;
        await api(`/api/admin/groups/${d.delGroup}`, { method: "DELETE" }); await refresh(); return show("grupos");
      }
      if (d.delMat) { if (!confirm("¿Borrar este material?")) return; await api(`/api/admin/materials/${d.delMat}`, { method: "DELETE" }); return show("materiales"); }
      if (d.openTask) { openTask = taskCache.find((x) => x.id === Number(d.openTask)); return show("tareas"); }
      if ("backTask" in d) { openTask = null; await refresh(); return show("tareas"); }
      if (d.editTask) { editTask = Number(d.editTask); show("tareas"); return scrollTo({ top: 0, behavior: "smooth" }); }
      if ("cancelTask" in d) { editTask = null; return show("tareas"); }
      if (d.delTask) { if (!confirm("¿Borrar esta tarea y todas sus entregas?")) return; await api(`/api/admin/assignments/${d.delTask}`, { method: "DELETE" }); await refresh(); return show("tareas"); }
      if (d.reopen) { await api(`/api/admin/submissions/${d.reopen}/feedback`, { method: "POST", json: { feedback: b.form.elements.feedback.value, reopen: true } }); await refresh(); return show("tareas"); }
    } catch (err) { alert(errText(err)); }
  });

  main.addEventListener("submit", async (e) => {
    const f = e.target;
    e.preventDefault();
    const m = f.querySelector(".p-msg"), btn = f.querySelector("button[type=submit]");
    const el = f.elements;
    btn.disabled = true; msg(m, "");
    try {
      if (f.id === "newStudent") {
        const r = await api("/api/admin/students", { method: "POST", json: { name: el.name.value, email: el.email.value, learner: el.learner.value, lang: el.lang.value, notes: el.notes.value, send: !!el.send?.checked } });
        lastInvite = { id: r.id, token: r.invite, name: el.name.value.trim().split(" ")[0], email: el.email.value.trim(), lang: el.lang.value, sent: r.sent };
        await refresh(); openStudent = r.id; return show("alumnos");
      }
      if (f.id === "editStudent") {
        const cur = S.students.find((x) => x.id === Number(f.dataset.id));
        if (cur?.stripe_customer && el.email.value.trim().toLowerCase() !== cur.email && !confirm("Este alumno paga por Stripe. Recuerda cambiar también el email en Stripe. ¿Guardar el email nuevo?")) { btn.disabled = false; return; }
        await api(`/api/admin/students/${f.dataset.id}`, { method: "PUT", json: { name: el.name.value, email: el.email.value, learner: el.learner.value, lang: el.lang.value, notes: el.notes.value, active: el.active.checked } });
        await refresh(); show("alumnos"); return;
      }
      if (f.classList.contains("p-enr")) {
        const payload = { user_id: f.dataset.user, program: el.program.value, group_id: el.program.value === "private" ? null : el.group_id.value, private_n: el.private_n.value, private_schedule: el.private_schedule.value, private_meet: el.private_meet.value, private_slots: readSlots(f), private_start: el.private_start.value, ends_on: el.ends_on.value, founder: el.founder.checked, current_unit: el.program.value === "private" ? null : el.current_unit.value };
        if (payload.program === "private" && payload.private_n === "0") { msg(m, "Para clases privadas sueltas elige 4 u 8 clases."); btn.disabled = false; return; }
        if (payload.group_id) {
          const others = S.enrollments.filter((x) => x.group_id === Number(payload.group_id) && x.id !== Number(f.dataset.enr || 0)).length;
          if (others >= MAX_GROUP && !confirm(`Este grupo ya tiene ${others} alumnos (el máximo anunciado es ${MAX_GROUP}). ¿Añadirlo igualmente?`)) { btn.disabled = false; return; }
        }
        await api(f.dataset.enr ? `/api/admin/enrollments/${f.dataset.enr}` : "/api/admin/enrollments", { method: f.dataset.enr ? "PUT" : "POST", json: payload });
        await refresh(); return show("alumnos");
      }
      if (f.id === "convForm") {
        const i = document.getElementById("convInput"), body = i.value.trim();
        btn.disabled = false;
        if (!body) return;
        i.value = "";
        const tmp = { id: "tmp" + Date.now(), sender: "teacher", body, at: Date.now(), state: "sending" };
        conv.push(tmp); renderConv();
        try { await api(`/api/admin/chat/${chatUser}`, { method: "POST", json: { body }, quiet: true }); }
        catch { tmp.state = "failed"; renderConv(); if (!i.value) i.value = body; return; }
        return loadConv();
      }
      if (f.classList.contains("p-note")) {
        const r = await api("/api/admin/notes", { method: "POST", json: { src: f.dataset.src, ref: Number(f.dataset.ref), orig: f.dataset.orig,
          summary: el.summary.value, vocab: el.vocab.value, practice: el.practice.value, notify: !!el.notify?.checked } });
        noting = null; delete paneCache["cal" + (calFrom || "")];
        await show("calendario");
        if (r.sent) alert(`Resumen guardado y enviado a ${r.sent} ${r.sent === 1 ? "alumno" : "alumnos"}.`);
        return;
      }
      if (f.id === "mcEditForm") {
        const v = el.topic.value;
        const json = { start: el.start.value, minutes: el.minutes.value, seats: el.seats.value,
          topic: v === "new" || v.startsWith("own:") ? { lang: el.lang.value, scope: el.scope.value, title: { es: el.t_es.value, en: el.t_en.value }, take: { es: el.k_es.value, en: el.k_en.value } } : v };
        const send = (force) => api("/api/admin/masterclass" + (f.dataset.id ? "/" + encodeURIComponent(f.dataset.id) : ""), { method: f.dataset.id ? "PUT" : "POST", json: { ...json, force } });
        try { await send(false); }
        catch (err) {
          if (err.code !== "clash") throw err;
          if (!confirm(`A esa hora ya tienes «${err.data?.title}» (${err.data?.at}). ¿Guardarla igualmente?`)) { btn.disabled = false; return; }
          await send(true);
        }
        mcEdit = null; return show("calendario");
      }
      if (f.classList.contains("p-move")) {
        const [src, ref, orig] = f.dataset.key.split("|");
        const notify = !!document.getElementById("calNotify")?.checked;
        await api("/api/admin/sessions", { method: "POST", json: { src, ref, orig, action: "move", new_start: el.when.value.slice(0, 16), notify } });
        moving = null; return show("calendario");
      }
      if (f.id === "settingsForm") {
        await api("/api/admin/settings", { method: "PUT", json: { booking_url: el.booking_url.value, notify_email: el.notify_email.value, alert_email: el.alert_email.value, tutor_slots: readSlots(f) } });
        await refresh(); show("ajustes"); return;
      }
      if (f.id === "groupForm") {
        const payload = { name: el.name.value, program: el.program.value, schedule_es: el.schedule_es.value, schedule_en: el.schedule_en.value, meet_url: el.meet_url.value, start_date: el.start_date.value, end_date: el.end_date.value, slots: readSlots(f), active: el.active.checked, listed: el.listed.checked };
        await api(f.dataset.id ? `/api/admin/groups/${f.dataset.id}` : "/api/admin/groups", { method: f.dataset.id ? "PUT" : "POST", json: payload });
        editGroup = null; await refresh(); return show("grupos");
      }
      if (f.id === "matForm") {
        const kind = f.querySelector("[name=kind]:checked").value, file = el.file.files[0];
        const tgt = readTarget(f);
        if (tgt.user_id === null && f.querySelector("[name=mode]:checked").value === "user") throw { code: "invalid" };
        if (kind === "file" && !file) { msg(m, "Elige un archivo."); btn.disabled = false; return; }
        if (file && file.size > MAX_FILE) throw { code: "file_too_large" };
        msg(m, "Subiendo…", true);
        const r = await api("/api/admin/materials", { method: "POST", json: { ...tgt, title: el.title.value, kind, url: el.url.value } });
        if (kind === "file") {
          try { await api(`/api/admin/materials/${r.id}/file`, { method: "PUT", file }); }
          catch (err2) { await api(`/api/admin/materials/${r.id}`, { method: "DELETE" }).catch(() => {}); throw err2; }
        }
        return show("materiales");
      }
      if (f.id === "taskForm") {
        const tgt = readTarget(f);
        if (tgt.user_id === null && f.querySelector("[name=mode]:checked").value === "user") throw { code: "invalid" };
        const files = [...el.files.files], rm = [...f.querySelectorAll("[name=rmf]:checked")].map((x) => x.value);
        if (files.some((x) => x.size > MAX_FILE)) throw { code: "file_too_large" };
        const kept = f.querySelectorAll("[name=rmf]").length - rm.length;
        if (kept + files.length > MAX_TASK_FILES) throw { code: "too_many_files" };
        const r = await api(f.dataset.id ? `/api/admin/assignments/${f.dataset.id}` : "/api/admin/assignments", { method: f.dataset.id ? "PUT" : "POST", json: { ...tgt, title: el.title.value, due: el.due.value, instructions: el.instructions.value } });
        try {
          for (const x of rm) await api(`/api/admin/assignments/${r.id}/file/${x}`, { method: "DELETE" });
          for (const [i, file] of files.entries()) {
            msg(m, files.length > 1 ? `Subiendo archivo ${i + 1} de ${files.length}…` : "Subiendo archivo…", true);
            await api(`/api/admin/assignments/${r.id}/file`, { method: "POST", file });
          }
        } catch (err2) {
          // Tarea nueva a medias: se quita para poder volver a publicarla. Si se estaba editando, se vuelve a cargar tal como ha quedado
          if (!f.dataset.id) { await api(`/api/admin/assignments/${r.id}`, { method: "DELETE" }).catch(() => {}); throw err2; }
          alert("La tarea se ha guardado, pero no todos los archivos. " + errText(err2)); return show("tareas");
        }
        // El email sale al final, con los archivos ya subidos
        if (el.notify?.checked) await api(`/api/admin/assignments/${r.id}/notify`, { method: "POST", json: {} }).catch(() => alert("La tarea está publicada, pero no se ha podido enviar el aviso por email."));
        editTask = null; return show("tareas");
      }
      if (f.classList.contains("p-fbform")) {
        const file = el.file.files[0];
        if (file && file.size > MAX_FILE) throw { code: "file_too_large" };
        if (file) await api(`/api/admin/submissions/${f.dataset.sub}/feedback-file`, { method: "PUT", file });
        await api(`/api/admin/submissions/${f.dataset.sub}/feedback`, { method: "POST", json: { feedback: el.feedback.value } });
        await refresh(); return show("tareas");
      }
    } catch (err) { msg(m, errText(err)); btn.disabled = false; }
  });

  tools.addEventListener("click", async (e) => {
    if (e.target.closest("#logout")) { MP.cache.clear(); await api("/api/logout", { method: "POST" }).catch(() => {}); location.href = "/portal/admin/"; }
  });

  async function boot() {
    const gq = new URLSearchParams(location.search).get("google");
    const cached = MP.cache.get("ov");
    if (cached?.me?.role === "admin" && !gq) { S = cached; renderTools(true); show(tab); }
    let fresh = null;
    try { fresh = await api("/api/admin/overview", cached ? { quiet: true } : {}); } catch (e) { MP.cache.clear(); }
    if (fresh) {
      const changed = JSON.stringify(fresh) !== JSON.stringify(cached);
      S = fresh; MP.cache.set("ov", S);
      if (!cached || gq) renderTools(true);
      if (gq) {
        history.replaceState(null, "", "/portal/admin/");
        await show("ajustes");
        const texts = { ok: "Google Calendar conectado. Se están creando las clases en tu calendario.", denied: "No se ha dado permiso en Google.", state: "El enlace de conexión caducó. Vuelve a pulsar «Conectar».", token: "Google no ha devuelto el permiso. Vuelve a intentarlo." };
        alert(texts[gq] || texts.token);
        return;
      }
      if (!cached) return show(tab);
      if (changed) { if (["alumnos", "grupos", "ajustes"].includes(tab) && !MP.typing()) show(tab); else updateNav(); }
      return;
    }
    let me = null;
    try { me = (await api("/api/me")).user; } catch {}
    if (me) { location.href = "/portal/"; return; }
    renderTools(false);
    const st = await api("/api/status").catch(() => ({}));
    st.needsSetup ? viewSetup() : viewLogin();
  }
  boot();
})();
