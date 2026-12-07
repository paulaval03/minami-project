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
  const progOpts = (sel, withPrivate = false) =>
    [...PROGS, ...(withPrivate ? [{ id: "private" }] : [])]
      .map((p) => `<option value="${p.id}" ${p.id === sel ? "selected" : ""}>${esc(programLabel(p.id, "es"))}${p.soon ? " (próximamente)" : ""}</option>`).join("");
  const groupOpts = (program, sel) => `<option value="">— Sin grupo —</option>` +
    S.groups.filter((g) => !program || g.program === program).map((g) => `<option value="${g.id}" ${g.id === Number(sel) ? "selected" : ""}>${esc(g.name)}${g.active ? "" : " (cerrado)"}</option>`).join("");
  const studentOpts = (sel) => `<option value="">— Elige alumno —</option>` +
    S.students.filter((s) => s.active).map((s) => `<option value="${s.id}" ${s.id === Number(sel) ? "selected" : ""}>${esc(s.name)}</option>`).join("");
  const groupName = (id) => S.groups.find((g) => g.id === id)?.name || "";
  const studentName = (id) => S.students.find((s) => s.id === id)?.name || "";
  const inviteUrl = (tok, lang) => `${location.origin}/portal/?t=${encodeURIComponent(tok)}&lang=${lang}`;
  const msg = (el, text, ok) => { if (!el) return; el.textContent = text || ""; el.className = "p-msg" + (ok ? " ok-msg" : text ? " err-msg" : ""); };
  const ERR = {
    email_exists: "Ya hay una cuenta con ese email.", invalid: "Revisa los campos obligatorios.", invalid_url: "El enlace no es válido (debe empezar por https://).",
    file_too_large: "El archivo pesa más de 20 MB.", empty_file: "El archivo está vacío.", weak_password: "La contraseña debe tener al menos 10 caracteres.",
    bad_key: "La clave de configuración no es correcta.", setup_disabled: "Falta la variable SETUP_KEY en Cloudflare.", bad_credentials: "Email o contraseña incorrectos.",
    too_many_attempts: "Demasiados intentos. Espera 15 minutos."
  };
  const errText = (e) => {
    // La sesión ya no es de la profesora (p. ej. se ha activado una cuenta de alumno en este navegador): volver a entrar
    if (e.code === "forbidden" || e.code === "unauthorized") { setTimeout(() => location.reload(), 2500); return "Tu sesión de profesora se ha cerrado en este navegador (probablemente has entrado como alumno). Vuelve a entrar…"; }
    return ERR[e.code] || `Algo ha fallado. Inténtalo de nuevo. (${e.code || e.message || "sin código"}${e.status ? ", " + e.status : ""})`;
  };
  const targetText = (x) => x.user_id ? `Solo ${esc(studentName(x.user_id))}` : `${esc(programLabel(x.program, "es"))}${x.group_id ? ` · ${esc(groupName(x.group_id))}` : " · todos los grupos"}`;

  /* ---------- Acceso ---------- */
  function renderTools(logged) {
    tools.innerHTML = logged ? `<a class="btn p-small" href="/" target="_blank" rel="noopener">Ver la web</a><button type="button" class="btn p-small" id="logout">Salir</button>` : "";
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
        boot();
      } catch (err) { msg(e.target.querySelector(".p-msg"), errText(err)); }
    });
  }

  /* ---------- Panel ---------- */
  async function refresh() { S = await api("/api/admin/overview"); }

  function shell(inner) {
    const tabs = [["alumnos", "Alumnos"], ["grupos", "Grupos"], ["materiales", "Materiales"], ["tareas", "Tareas"], ["ajustes", "Ajustes"]];
    main.innerHTML = `
      <nav class="p-tabs" aria-label="Secciones">
        ${tabs.map(([k, l]) => `<button type="button" data-tab="${k}" ${k === tab ? 'aria-current="page"' : ""}>${l}${k === "tareas" && S.pending ? ` <span class="p-count">${S.pending}</span>` : ""}</button>`).join("")}
      </nav>
      <div id="pane">${inner}</div>`;
  }

  async function show(k) {
    tab = k;
    try { sessionStorage.setItem("mp-tab", k); } catch {}
    if (k === "alumnos") return shell(openStudent ? studentDetail(openStudent) : studentsList());
    if (k === "grupos") return shell(groupsPane());
    if (k === "ajustes") return shell(settingsPane());
    if (k === "materiales") { const r = await api("/api/admin/materials"); return shell(materialsPane(r.materials)); }
    if (k === "tareas") {
      if (openTask) { const r = await api(`/api/admin/assignments/${openTask.id}/submissions`); return shell(submissionsPane(openTask, r.submissions)); }
      const r = await api("/api/admin/assignments"); return shell(tasksPane(r.assignments));
    }
  }

  /* --- Alumnos --- */
  function enrSummary(uid) {
    const list = S.enrollments.filter((e) => e.user_id === uid);
    if (!list.length) return `<span class="muted">Nada asignado</span>`;
    return list.map((e) => esc(e.program === "private" ? `${e.private_n} privadas/mes` : `${programLabel(e.program, "es").split(" · ")[0]}${e.group_id ? " · " + groupName(e.group_id) : ""}${e.private_n ? ` + ${e.private_n} privadas` : ""}`)).join("<br>");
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

  function studentsList() {
    return `
      ${inviteBox(lastInvite)}
      <section class="p-sec">
        <h2 class="p-h2">Nuevo alumno</h2>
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
      </section>
      <section class="p-sec">
        <h2 class="p-h2">Alumnos <span class="muted small">(${S.students.length})</span></h2>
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

  function enrForm(e, uid) {
    const prog = e ? e.program : "es-a1a2";
    return `
      <form class="p-form p-grid p-enr" data-enr="${e ? e.id : ""}" data-user="${uid}" novalidate>
        <div><label>Curso</label><select name="program">${progOpts(prog, true)}</select></div>
        <div class="p-if-course"><label>Grupo</label><select name="group_id">${groupOpts(prog, e?.group_id)}</select></div>
        <div><label>Clases privadas al mes</label><select name="private_n">
          ${[0, 4, 8].map((n) => `<option value="${n}" ${n === (e?.private_n ?? 0) ? "selected" : ""}>${n ? n + " clases" : "Ninguna"}</option>`).join("")}</select></div>
        <div class="p-if-priv"><label>Horario de las privadas</label><input name="private_schedule" value="${esc(e?.private_schedule || "")}" placeholder="Ej.: martes y jueves 10:00 (hora de España)"></div>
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

  function studentDetail(id) {
    const s = S.students.find((x) => x.id === id);
    if (!s) { openStudent = null; return studentsList(); }
    const enr = S.enrollments.filter((e) => e.user_id === id);
    return `
      <p><button type="button" class="back" data-back>← Todos los alumnos</button></p>
      <h2 class="p-h2">${esc(s.learner || s.name)} ${stateOf(s)}</h2>
      ${s.learner ? `<p class="muted">Cuenta de ${esc(s.name)} (padre/madre/tutor). ${s.consent_at ? `Autorización dada el ${esc(fmtDate(s.consent_at, "es"))}.` : "Aún no ha dado la autorización (se pide al activar la cuenta)."}</p>` : ""}
      ${inviteBox(lastInvite && lastInvite.id === id ? lastInvite : null)}
      <section class="p-sec">
        <h3 class="p-h3">Lo que tiene contratado</h3>
        <p class="small muted">Ponlo igual que en Stripe. El alumno lo ve en su área con el horario y el enlace de clase.</p>
        ${enr.map((e) => `<div class="p-box">${enrForm(e, id)}</div>`).join("")}
        <details class="p-box"><summary class="p-sum">+ Añadir curso o clases privadas</summary>${enrForm(null, id)}</details>
      </section>
      <section class="p-sec">
        <h3 class="p-h3">Datos</h3>
        <form id="editStudent" class="p-form p-grid" data-id="${id}" novalidate>
          <div><label>Nombre${s.learner ? " del padre/madre/tutor" : ""}</label><input name="name" value="${esc(s.name)}"></div>
          <div><label>Si es menor: nombre del niño o niña</label><input name="learner" value="${esc(s.learner || "")}"></div>
          <div><label>Email</label><input name="email" type="email" value="${esc(s.email)}"></div>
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

  /* --- Ajustes --- */
  function settingsPane() {
    const st = S.settings || {};
    const on = (x) => x ? '<span class="p-st p-st-done">Conectado</span>' : '<span class="p-st p-st-todo">Sin conectar</span>';
    return `
      <section class="p-sec"><h2 class="p-h2">Ajustes</h2>
        <form id="settingsForm" class="p-form p-grid" novalidate>
          <div class="full"><label>Enlace para reservar tutorías</label><input name="booking_url" value="${esc(st.booking_url || "")}" placeholder="https://calendar.app.google/…">
            <p class="small muted p-hint">Tu página de citas de Google Calendar u otra. Los alumnos de curso verán el botón «Reservar tutoría». Vacío = no se muestra.</p></div>
          <div class="full"><label>Email donde recibes los avisos</label><input name="notify_email" type="email" value="${esc(st.notify_email || "")}">
            <p class="small muted p-hint">Entregas nuevas, matrículas, bajas y pagos fallidos.</p></div>
          <p class="p-msg full" role="alert"></p>
          <div class="full"><button class="btn btn-ink" type="submit">Guardar</button></div>
        </form>
      </section>
      <section class="p-sec"><h2 class="p-h2">Conexiones</h2>
        <table class="p-table"><tbody>
          <tr><td><strong>Emails (Brevo)</strong><br><span class="muted small">Enlaces de acceso, avisos de tareas y correcciones, recuperar contraseña</span></td><td>${on(S.mailEnabled)}</td></tr>
          <tr><td><strong>Pagos (Stripe)</strong><br><span class="muted small">Alta automática al pagar y baja al terminar la suscripción</span></td><td>${on(S.stripeEnabled)}</td></tr>
        </tbody></table>
      </section>`;
  }

  /* --- Grupos --- */
  function groupForm(g) {
    return `
      <form id="groupForm" class="p-form p-grid" data-id="${g ? g.id : ""}" novalidate>
        <div><label>Nombre del grupo *</label><input name="name" value="${esc(g?.name || "")}" placeholder="Ej.: A1–A2 Mañana enero" required></div>
        <div><label>Curso *</label><select name="program">${progOpts(g?.program || "es-a1a2")}</select></div>
        <div><label>Horario (español)</label><input name="schedule_es" value="${esc(g?.schedule_es || "")}" placeholder="Lunes y miércoles 10:00 (hora de España)"></div>
        <div><label>Horario (inglés)</label><input name="schedule_en" value="${esc(g?.schedule_en || "")}" placeholder="Mondays and Wednesdays 10:00 (Spain time)"></div>
        <div><label>Enlace fijo de Meet</label><input name="meet_url" value="${esc(g?.meet_url || "")}" placeholder="https://meet.google.com/…"></div>
        <div><label>Fecha de inicio</label><input name="start_date" type="date" value="${esc(g?.start_date || "")}"></div>
        <label class="check full"><input type="checkbox" name="active" ${!g || g.active ? "checked" : ""}> Grupo abierto</label>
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
          <td class="small">${esc(x.schedule_es || "—")}</td>
          <td>${S.enrollments.filter((e) => e.group_id === x.id).length}</td>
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
  function taskForm(a) {
    return `
      <form id="taskForm" class="p-form p-grid" data-id="${a ? a.id : ""}" novalidate>
        ${targetFields(a)}
        <div><label>Título *</label><input name="title" value="${esc(a?.title || "")}" required></div>
        <div><label>Fecha límite</label><input name="due" type="date" value="${esc(a?.due || "")}"></div>
        <div class="full"><label>Instrucciones</label><textarea name="instructions">${esc(a?.instructions || "")}</textarea></div>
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
        ${list.map((x) => `<tr><td><strong>${esc(x.title)}</strong><br><span class="muted small">${x.unit ? "Unidad " + x.unit : "General"}${x.due ? " · entrega " + esc(fmtDate(x.due, "es")) : ""}</span></td>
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
    const f = e.target.form;
    if (!f) return;
    if (e.target.name === "program" && f.elements.group_id) {
      const keepLabel = f.id === "matForm" || f.id === "taskForm";
      f.elements.group_id.innerHTML = keepLabel ? groupOpts(e.target.value).replace("— Sin grupo —", "Todos los grupos del curso") : groupOpts(e.target.value);
    }
    syncForm(f);
  });

  main.addEventListener("click", async (e) => {
    const b = e.target.closest("button, a");
    if (!b) return;
    const d = b.dataset;
    try {
      if (d.tab) { openStudent = null; openTask = null; editGroup = null; editTask = null; lastInvite = null; await refresh(); return show(d.tab); }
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
        await api(`/api/admin/students/${f.dataset.id}`, { method: "PUT", json: { name: el.name.value, email: el.email.value, learner: el.learner.value, lang: el.lang.value, notes: el.notes.value, active: el.active.checked } });
        await refresh(); show("alumnos"); return;
      }
      if (f.classList.contains("p-enr")) {
        const payload = { user_id: f.dataset.user, program: el.program.value, group_id: el.program.value === "private" ? null : el.group_id.value, private_n: el.private_n.value, private_schedule: el.private_schedule.value, private_meet: el.private_meet.value, current_unit: el.program.value === "private" ? null : el.current_unit.value };
        if (payload.program === "private" && payload.private_n === "0") { msg(m, "Para clases privadas sueltas elige 4 u 8 clases."); btn.disabled = false; return; }
        await api(f.dataset.enr ? `/api/admin/enrollments/${f.dataset.enr}` : "/api/admin/enrollments", { method: f.dataset.enr ? "PUT" : "POST", json: payload });
        await refresh(); return show("alumnos");
      }
      if (f.id === "settingsForm") {
        await api("/api/admin/settings", { method: "PUT", json: { booking_url: el.booking_url.value, notify_email: el.notify_email.value } });
        await refresh(); show("ajustes"); return;
      }
      if (f.id === "groupForm") {
        const payload = { name: el.name.value, program: el.program.value, schedule_es: el.schedule_es.value, schedule_en: el.schedule_en.value, meet_url: el.meet_url.value, start_date: el.start_date.value, active: el.active.checked };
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
        await api(f.dataset.id ? `/api/admin/assignments/${f.dataset.id}` : "/api/admin/assignments", { method: f.dataset.id ? "PUT" : "POST", json: { ...tgt, title: el.title.value, due: el.due.value, instructions: el.instructions.value, notify: !!el.notify?.checked } });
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
    if (e.target.closest("#logout")) { await api("/api/logout", { method: "POST" }).catch(() => {}); location.href = "/portal/admin/"; }
  });

  async function boot() {
    let me = null;
    try { me = (await api("/api/me")).user; } catch {}
    if (me && me.role === "admin") {
      renderTools(true);
      await refresh();
      return show(tab);
    }
    if (me) { location.href = "/portal/"; return; }
    renderTools(false);
    const st = await api("/api/status").catch(() => ({}));
    st.needsSetup ? viewSetup() : viewLogin();
  }
  boot();
})();
