import { CONFIG, PROGRAMS, MASTERCLASS, MC_SCHEDULE, mcSessions, pageUrl } from "../src/data/site.js";
import { parseSlots, slotsText, expand, buildIcs, todayMadrid, capPerMonth, madridToUtc, madridLocal } from "./calendar.js";
import { GOOGLE_SCHEMA, googleConfigured, googleStatus, googleStatusFrom, googleConnectUrl, googleCallback, googleDisconnect, syncSource, syncSessionChange, allSources, recordError, onGoogleError, createBookingEvent, updateBookingEvent, deleteBookingEvent, pollGoogleChanges } from "./google.js";
/* MINAMI PROJECT — Worker del área de alumnos.
   Sirve la web estática (env.ASSETS) y la API del portal en /api/*.
   Datos: D1 (env.DB). Archivos: Workers KV (env.FILES). */

const SESSION_DAYS = 30;
const INVITE_DAYS = 14;
const MAX_FILE = 20 * 1024 * 1024;           // 20 MB por archivo
const PBKDF2_ITER = 100000;
const PROGRAM_IDS = [...PROGRAMS.map((p) => p.id), "private"];

/* ---------- Esquema ---------- */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
     role TEXT NOT NULL DEFAULT 'student', lang TEXT NOT NULL DEFAULT 'es', pw TEXT, active INTEGER NOT NULL DEFAULT 1,
     notes TEXT, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS invites (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS login_fails (email TEXT NOT NULL, ts INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS groups_ (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, program TEXT NOT NULL,
     schedule_es TEXT, schedule_en TEXT, meet_url TEXT, start_date TEXT, active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS enrollments (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, program TEXT NOT NULL,
     group_id INTEGER, private_n INTEGER NOT NULL DEFAULT 0, private_schedule TEXT, private_meet TEXT, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS materials (id INTEGER PRIMARY KEY AUTOINCREMENT, program TEXT NOT NULL, group_id INTEGER, user_id INTEGER,
     unit INTEGER, title TEXT NOT NULL, kind TEXT NOT NULL, url TEXT, filename TEXT, mime TEXT, size INTEGER, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS assignments (id INTEGER PRIMARY KEY AUTOINCREMENT, program TEXT NOT NULL, group_id INTEGER, user_id INTEGER,
     unit INTEGER, title TEXT NOT NULL, instructions TEXT, due TEXT, created_at INTEGER NOT NULL)`,
  // Masterclass: una fila por fecha (evento de Google, enlace, cancelada) y los apuntados
  `CREATE TABLE IF NOT EXISTS mc_events (date TEXT PRIMARY KEY, start TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'on', gcal_id TEXT, meet TEXT, notified INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS mc_signups (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, lang TEXT NOT NULL, tz TEXT, created_at INTEGER NOT NULL, reminded_at INTEGER)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ux_mc ON mc_signups(date, email)`,
  // Archivos que la profesora adjunta a una tarea (en KV: t:<id>)
  `CREATE TABLE IF NOT EXISTS task_files (id INTEGER PRIMARY KEY AUTOINCREMENT, assignment_id INTEGER NOT NULL, filename TEXT NOT NULL, mime TEXT, size INTEGER)`,
  `CREATE INDEX IF NOT EXISTS ix_tf ON task_files(assignment_id)`,
  `CREATE TABLE IF NOT EXISTS submissions (id INTEGER PRIMARY KEY AUTOINCREMENT, assignment_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
     text TEXT, filename TEXT, mime TEXT, size INTEGER, submitted_at INTEGER NOT NULL,
     feedback TEXT, fb_filename TEXT, fb_mime TEXT, fb_size INTEGER, corrected_at INTEGER, UNIQUE(assignment_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`,
  `CREATE TABLE IF NOT EXISTS session_changes (src TEXT NOT NULL, ref_id INTEGER NOT NULL, orig TEXT NOT NULL, status TEXT NOT NULL,
     new_start TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (src, ref_id, orig))`,
  ...GOOGLE_SCHEMA,
  `CREATE TABLE IF NOT EXISTS bookings (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, start TEXT NOT NULL,
     minutes INTEGER NOT NULL DEFAULT 30, status TEXT NOT NULL DEFAULT 'booked', cancelled_by TEXT, gcal_id TEXT, meet TEXT, created_at INTEGER NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ux_book_start ON bookings(start) WHERE status = 'booked'`,
  `CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, sender TEXT NOT NULL,
     body TEXT NOT NULL, body_es TEXT, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS ix_msg_user ON messages(user_id, id)`,
  `CREATE TABLE IF NOT EXISTS chat_state (user_id INTEGER PRIMARY KEY, teacher_seen INTEGER NOT NULL DEFAULT 0, student_seen INTEGER NOT NULL DEFAULT 0,
     teacher_mailed_at INTEGER NOT NULL DEFAULT 0, student_mailed_at INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS proposals (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, enrollment_id INTEGER, kind TEXT NOT NULL,
     data TEXT NOT NULL, note TEXT, status TEXT NOT NULL DEFAULT 'pending', reply TEXT, created_at INTEGER NOT NULL, decided_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS class_notes (src TEXT NOT NULL, ref INTEGER NOT NULL, orig TEXT NOT NULL, summary TEXT, vocab TEXT, practice TEXT,
     created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, mailed_at INTEGER, PRIMARY KEY (src, ref, orig))`,
  // Clases ya dadas, una fila por alumno. Se apuntan al terminar, para que cambiar un horario no altere el pasado
  `CREATE TABLE IF NOT EXISTS class_log (user_id INTEGER NOT NULL, src TEXT NOT NULL, ref INTEGER NOT NULL, orig TEXT NOT NULL, local TEXT NOT NULL,
     minutes INTEGER NOT NULL, kind TEXT NOT NULL, program TEXT, title TEXT, start_ms INTEGER NOT NULL, PRIMARY KEY (user_id, src, ref, orig))`,
  `CREATE INDEX IF NOT EXISTS ix_log_start ON class_log(start_ms)`,
  `CREATE TABLE IF NOT EXISTS leads (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, name TEXT, lang TEXT, site_lang TEXT, program TEXT, addon TEXT,
     who TEXT, message TEXT, created_at INTEGER NOT NULL, notified_at INTEGER, converted_at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS ix_leads_email ON leads(email, created_at)`,
  `CREATE TABLE IF NOT EXISTS reminders (k TEXT NOT NULL, user_id INTEGER NOT NULL, sent_at INTEGER NOT NULL, PRIMARY KEY (k, user_id))`,
  `CREATE INDEX IF NOT EXISTS ix_enr_user ON enrollments(user_id)`,
  `CREATE INDEX IF NOT EXISTS ix_sess_user ON sessions(user_id)`,
  `CREATE INDEX IF NOT EXISTS ix_fail ON login_fails(email, ts)`
];
// Columnas añadidas después de la primera versión (se crean solas en bases ya existentes)
const COLUMNS = {
  users: { learner: "TEXT", consent_at: "INTEGER", stripe_customer: "TEXT", cal_token: "TEXT", availability: "TEXT", tz: "TEXT" },
  enrollments: { current_unit: "INTEGER", stripe_sub: "TEXT", private_slots: "TEXT", private_start: "TEXT", ends_at: "INTEGER", discount_c: "INTEGER NOT NULL DEFAULT 0" },
  groups_: { slots: "TEXT", end_date: "TEXT", listed: "INTEGER NOT NULL DEFAULT 1" },
  mc_events: { custom: "INTEGER NOT NULL DEFAULT 0", extra: "INTEGER NOT NULL DEFAULT 0", minutes: "INTEGER", seats: "INTEGER", topic: "TEXT", g_sig: "TEXT", moved_from: "TEXT" },
  messages: { file_key: "TEXT", file_name: "TEXT", file_mime: "TEXT", file_size: "INTEGER" }
};
// Súbelo cada vez que cambie SCHEMA o COLUMNS: así la comprobación completa solo se hace una vez por versión
const SCHEMA_V = "2026-12-23e";
let schemaReady = false;
/* Cada petición hace su propia comprobación. No se puede compartir la promesa entre peticiones: en Cloudflare, si la que
   la empezó termina antes, las demás se quedan esperando y fallan. Varias a la vez no molestan: migrate() se puede repetir. */
const ensureSchema = (db) => schemaReady ? Promise.resolve() : migrate(db);
async function migrate(db) {
  try {
    const r = await db.prepare(`SELECT value FROM settings WHERE key = 'schema_v'`).first();
    if (r?.value === SCHEMA_V) { schemaReady = true; return; }
  } catch {}
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  for (const [table, cols] of Object.entries(COLUMNS)) {
    const { results } = await db.prepare(`PRAGMA table_info(${table})`).all();
    const have = new Set(results.map((r) => r.name));
    for (const [c, type] of Object.entries(cols)) {
      if (have.has(c)) continue;
      // Varias peticiones a la vez pueden intentar crear la misma columna: si otra ya la creó, no es un error
      try { await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${c} ${type}`).run(); }
      catch (e) { if (!/duplicate column/i.test(String(e.message || e))) throw e; }
    }
  }
  await db.prepare(`CREATE INDEX IF NOT EXISTS ix_enr_sub ON enrollments(stripe_sub)`).run();
  await db.prepare(`INSERT INTO settings (key, value) VALUES ('schema_v', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(SCHEMA_V).run();
  schemaReady = true;
}

/* ---------- Ajustes (los edita la profesora en el panel) ---------- */
const settingsQ = (env) => env.DB.prepare(`SELECT key, value FROM settings`);
const settingsMap = (res) => Object.fromEntries(res.results.map((r) => [r.key, r.value]));
async function getSettings(env, o) {
  o = o || settingsMap(await settingsQ(env).all());
  return { booking_url: o.booking_url || "", notify_email: o.notify_email || env.NOTIFY_EMAIL || "hola@minami-project.com",
    alert_email: o.alert_email ?? DEFAULT_ALERT, tutor_slots: parseSlots(o.tutor_slots || "[]", MAX_TUTOR_SLOTS) };
}

/* ---------- Avisos técnicos (a quien mantiene la web) ---------- */
const MAX_TUTOR_SLOTS = 60, MAX_AVAIL = 40;
const DEFAULT_ALERT = "admin@minami-project.com", ALERT_GAP = 6 * 3600e3;
// Como mucho un email cada 6 h por tipo de fallo. Si el que falla es Brevo, el aviso puede no llegar.
async function alertTech(env, kind, title, lines) {
  try {
    if (!mailEnabled(env)) return;
    const st = await getSettings(env);
    if (!st.alert_email) return;
    const key = "alert:" + kind.slice(0, 80);
    const last = await env.DB.prepare(`SELECT value FROM settings WHERE key = ?`).bind(key).first();
    if (last && Date.now() - Number(last.value) < ALERT_GAP) return;
    await env.DB.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(key, String(Date.now())).run();
    await sendMail(env, { to: st.alert_email, name: "MINAMI PROJECT", subject: `[Aviso técnico] ${title}`, noAlert: true,
      lines: [...lines, `Hora: ${new Date().toLocaleString("es-ES", { timeZone: "Europe/Madrid" })} (España).`, "No se enviará otro aviso de este mismo fallo en las próximas 6 horas. Más detalle en Cloudflare → Workers → minami-project → Logs."] });
  } catch (e) { console.error("alert", e); }
}
onGoogleError((env, e) => alertTech(env, "google", "Fallo con Google Calendar", ["La sincronización con Google Calendar ha dado un error:", String(e.message || e).slice(0, 500), "Si se repite, mira en el panel → Ajustes → Google Calendar. Puede que haya que volver a conectar la cuenta."]));

/* ---------- Utilidades ---------- */
const enc = new TextEncoder();
const now = () => Date.now();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const randomToken = () => b64u(crypto.getRandomValues(new Uint8Array(32)));
const sha256 = async (s) => b64u(await crypto.subtle.digest("SHA-256", enc.encode(s)));

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a[i] ^ b[i];
  return r === 0;
}
async function pbkdf2(password, salt, iter = PBKDF2_ITER) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, key, 256));
}
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${PBKDF2_ITER}$${b64u(salt)}$${b64u(await pbkdf2(password, salt))}`;
}
async function verifyPassword(password, stored) {
  if (!stored) { await pbkdf2(password, new Uint8Array(16)); return false; } // mismo tiempo exista o no la cuenta
  const [, iter, salt, hash] = stored.split("$");
  return safeEqual(await pbkdf2(password, fromB64u(salt), Number(iter)), fromB64u(hash));
}

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const err = (status, code) => json({ error: code }, status);

function cookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
function readCookie(req, name) {
  const m = (req.headers.get("cookie") || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]+)"));
  return m ? m[1] : null;
}
async function body(req) {
  try { return await req.json(); } catch { return {}; }
}
const str = (v, max = 2000) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const intOrNull = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : null);
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const validUrl = (u) => { try { const x = new URL(u); return x.protocol === "https:" || x.protocol === "http:"; } catch { return false; } };
const cleanName = (n) => str(n, 180).replace(/[\r\n"\\/]/g, "_") || "archivo";

/* ---------- Sesión ---------- */
const SESSION_COOKIE = "mp_s";
async function currentUser(req, env) {
  const tok = readCookie(req, SESSION_COOKIE);
  if (!tok) return null;
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.role, u.lang, u.active, u.learner, u.tz, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`
  ).bind(await sha256(tok)).first();
  if (!row || row.expires_at < now() || !row.active) return null;
  return row;
}
async function startSession(env, userId) {
  const tok = randomToken();
  await env.DB.prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)`)
    .bind(await sha256(tok), userId, now() + SESSION_DAYS * 864e5).run();
  return cookie(SESSION_COOKIE, tok, SESSION_DAYS * 86400);
}
async function newInvite(env, userId) {
  const tok = randomToken();
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM invites WHERE user_id = ?`).bind(userId),
    env.DB.prepare(`INSERT INTO invites (token, user_id, expires_at) VALUES (?, ?, ?)`).bind(await sha256(tok), userId, now() + INVITE_DAYS * 864e5)
  ]);
  return tok;
}
const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, lang: u.lang, learner: u.learner || "", tz: u.tz || "" });

/* ---------- Archivos (KV) ---------- */
async function putFile(req, env, key) {
  const len = Number(req.headers.get("content-length") || 0);
  if (!len) return { error: "empty_file" };
  if (len > MAX_FILE) return { error: "file_too_large" };
  await env.FILES.put(key, req.body);
  return {
    filename: cleanName(decodeURIComponent(req.headers.get("x-filename") || "archivo")),
    mime: str(req.headers.get("content-type") || "application/octet-stream", 120),
    size: len
  };
}
async function sendFile(env, key, filename, mime) {
  const obj = await env.FILES.get(key, { type: "stream" });
  if (!obj) return err(404, "not_found");
  return new Response(obj, {
    headers: {
      "content-type": mime || "application/octet-stream",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename || "archivo")}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff"
    }
  });
}

/* ---------- Correo (Brevo) ---------- */
const mailEnabled = (env) => !!env.BREVO_API_KEY;
const escHtml = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function sendMail(env, { to, name, subject, lines, button, noAlert }) {
  if (!mailEnabled(env) || !to) return false;
  const from = env.MAIL_FROM || "hola@minami-project.com";
  const text = lines.join("\n\n") + (button ? `\n\n${button.label}: ${button.url}` : "") + "\n\n— MINAMI PROJECT";
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#1c1b19;max-width:560px">
    ${lines.map((l) => `<p style="margin:0 0 14px">${escHtml(l).replace(/\n/g, "<br>")}</p>`).join("")}
    ${button ? `<p style="margin:22px 0"><a href="${escHtml(button.url)}" style="background:#1c1b19;color:#f1ede5;padding:12px 20px;text-decoration:none;display:inline-block">${escHtml(button.label)}</a></p>
    <p style="font-size:13px;color:#6c685f;margin:0 0 14px">${escHtml(button.url)}</p>` : ""}
    <p style="margin:24px 0 0;font-size:14px;color:#6c685f">MINAMI PROJECT · minami-project.com</p></div>`;
  try {
    const r = await fetch(env.BREVO_API_URL || "https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { name: "MINAMI PROJECT", email: from }, replyTo: { email: from, name: "MINAMI PROJECT" },
        to: [{ email: to, name: name || to }], subject, htmlContent: html, textContent: text
      })
    });
    if (!r.ok) {
      const detail = (await r.text()).slice(0, 300);
      console.error("brevo", r.status, detail);
      if (!noAlert) await alertTech(env, "brevo", "Fallo al enviar emails (Brevo)", [`Brevo ha rechazado un email a ${to} («${subject}») con el código ${r.status}:`, detail, "Revisa en Brevo que la clave API sigue activa y que no se ha superado el límite diario."]);
    }
    return r.ok;
  } catch (e) {
    console.error("brevo", e);
    if (!noAlert) await alertTech(env, "brevo", "Fallo al enviar emails (Brevo)", [`No se ha podido conectar con Brevo para enviar «${subject}» a ${to}:`, String(e.message || e).slice(0, 300)]);
    return false;
  }
}

const MAIL = {
  invite: (lang, name, url) => lang === "en"
    ? { subject: "Your MINAMI PROJECT student area", lines: [`Hi ${name},`, "Here is your link to create your password and enter your student area, where you'll find your schedule, class link, materials and homework. It is valid for 14 days."], button: { label: "Create my password", url } }
    : { subject: "Tu área de alumno de MINAMI PROJECT", lines: [`Hola, ${name}:`, "Aquí tienes tu enlace para crear tu contraseña y entrar en tu área de alumno, donde verás tu horario, el enlace de clase, los materiales y las tareas. Vale 14 días."], button: { label: "Crear mi contraseña", url } },
  reset: (lang, name, url) => lang === "en"
    ? { subject: "Reset your MINAMI PROJECT password", lines: [`Hi ${name},`, "Use this link to choose a new password. It is valid for 14 days and can only be used once. If you didn't ask for it, ignore this email."], button: { label: "Choose a new password", url } }
    : { subject: "Nueva contraseña de MINAMI PROJECT", lines: [`Hola, ${name}:`, "Usa este enlace para elegir una contraseña nueva. Vale 14 días y solo una vez. Si no lo has pedido tú, ignora este correo."], button: { label: "Elegir contraseña nueva", url } },
  task: (lang, name, title, due, url) => lang === "en"
    ? { subject: `New homework: ${title}`, lines: [`Hi ${name},`, `You have new homework in your student area: “${title}”${due ? `, due by ${due}` : ""}.`], button: { label: "See homework", url } }
    : { subject: `Nueva tarea: ${title}`, lines: [`Hola, ${name}:`, `Tienes una tarea nueva en tu área de alumno: «${title}»${due ? `, para entregar antes del ${due}` : ""}.`], button: { label: "Ver la tarea", url } },
  corrected: (lang, name, title, url) => lang === "en"
    ? { subject: `Your homework has been corrected: ${title}`, lines: [`Hi ${name},`, `Your teacher has corrected “${title}”. You'll find her notes in your student area.`], button: { label: "See correction", url } }
    : { subject: `Tarea corregida: ${title}`, lines: [`Hola, ${name}:`, `Tu profesora ha corregido «${title}». Tienes sus comentarios en tu área de alumno.`], button: { label: "Ver la corrección", url } }
};
const firstName = (u) => (u.name || "").split(" ")[0] || u.name;
const portalUrl = (origin, lang) => `${origin}/portal/?lang=${lang === "en" ? "en" : "es"}`;
const inviteUrl = (origin, tok, lang) => `${origin}/portal/?t=${encodeURIComponent(tok)}&lang=${lang === "en" ? "en" : "es"}`;
async function notifyTeacher(env, subject, lines, origin) {
  const st = await getSettings(env);
  return sendMail(env, { to: st.notify_email, name: "Paula", subject, lines, button: { label: "Abrir el panel", url: `${origin}/portal/admin/` } });
}

async function notifyStudents(env, t, title, due, origin) {
  let rows;
  if (t.user_id) rows = (await env.DB.prepare(`SELECT * FROM users WHERE id = ? AND active = 1`).bind(t.user_id).all()).results;
  else {
    const progSql = t.program === "private" ? `e.private_n > 0` : `e.program = ?`;
    const args = t.program === "private" ? [] : [t.program];
    const grp = t.group_id ? ` AND e.group_id = ?` : "";
    if (t.group_id) args.push(t.group_id);
    rows = (await env.DB.prepare(`SELECT DISTINCT u.* FROM users u JOIN enrollments e ON e.user_id = u.id WHERE u.active = 1 AND u.pw IS NOT NULL AND ${progSql}${grp}`).bind(...args).all()).results;
  }
  for (const u of rows) {
    const dueTxt = due ? new Date(due + "T12:00:00").toLocaleDateString(u.lang === "en" ? "en-GB" : "es-ES", { day: "numeric", month: "long" }) : "";
    await sendMail(env, { to: u.email, name: u.name, ...MAIL.task(u.lang, firstName(u), title, dueTxt, portalUrl(origin, u.lang)) });
  }
}

/* ---------- Visibilidad para un alumno ---------- */
const enrQ = (env, userId) => env.DB.prepare(
  `SELECT e.*, g.name AS g_name, g.schedule_es, g.schedule_en, g.meet_url, g.start_date, g.slots AS g_slots
   FROM enrollments e LEFT JOIN groups_ g ON g.id = e.group_id WHERE e.user_id = ? ORDER BY e.id`).bind(userId);
// Lo que ve un alumno: lo suyo, más lo de sus cursos y grupos (resuelto dentro de la propia consulta)
function scopeSql(userId, alias = "") {
  const a = alias ? alias + "." : "";
  return {
    sql: `(${a}user_id = ? OR (${a}user_id IS NULL AND ${a}program IN (SELECT program FROM enrollments WHERE user_id = ? UNION SELECT 'private' FROM enrollments WHERE user_id = ? AND private_n > 0)
      AND (${a}group_id IS NULL OR ${a}group_id IN (SELECT group_id FROM enrollments WHERE user_id = ? AND group_id IS NOT NULL))))`,
    args: [userId, userId, userId, userId]
  };
}
// Reparte los archivos entre sus tareas
const withFiles = (list, files) => list.map((a) => ({ ...a, files: files.filter((f) => f.assignment_id === a.id && f.filename).map((f) => ({ id: f.id, name: f.filename, size: f.size })) }));
const MAX_TASK_FILES = 10;
async function dropTaskFiles(env, where, ...args) {
  const { results } = await env.DB.prepare(`SELECT id FROM task_files WHERE ${where}`).bind(...args).all();
  await Promise.all(results.map((f) => env.FILES.delete(`t:${f.id}`)));
  await env.DB.prepare(`DELETE FROM task_files WHERE ${where}`).bind(...args).run();
}
async function canSeeItem(env, table, id, userId) {
  const s = scopeSql(userId);
  return env.DB.prepare(`SELECT * FROM ${table} WHERE id = ? AND ${s.sql}`).bind(id, ...s.args).first();
}

/* ---------- Calendario de clases ---------- */
const langName = (p, lang) => p.lang === "ja" ? (lang === "en" ? "Japanese" : "Japonés") : (lang === "en" ? "Spanish" : "Español");
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

// Devuelve las sesiones (grupo y privadas) de un alumno, o de todos si userId es null
/* Matrícula con fecha de fin (baja pedida en Stripe o puesta a mano): solo cuentan las clases que tocaban antes de ese momento.
   ends_at en milisegundos; NULL = sin fecha de fin. */
const endDay = (ms) => ms ? madridLocal(ms - 1).slice(0, 10) : null; // último día con clases
const beforeEnd = (e, x) => !e.ends_at || madridToUtc(x.orig) < e.ends_at;
async function loadSessions(env, userId, from, to) {
  const groupsQ = userId
    ? env.DB.prepare(`SELECT DISTINCT g.* FROM groups_ g JOIN enrollments e ON e.group_id = g.id WHERE e.user_id = ? AND g.active = 1`).bind(userId)
    : env.DB.prepare(`SELECT * FROM groups_ WHERE active = 1`);
  const privQ = userId
    ? env.DB.prepare(`SELECT e.*, u.name AS u_name, u.learner FROM enrollments e JOIN users u ON u.id = e.user_id WHERE e.user_id = ? AND e.private_n > 0`).bind(userId)
    : env.DB.prepare(`SELECT e.*, u.name AS u_name, u.learner FROM enrollments e JOIN users u ON u.id = e.user_id WHERE u.active = 1 AND e.private_n > 0`);
  const bq = userId
    ? env.DB.prepare(`SELECT b.*, u.name AS u_name, u.learner FROM bookings b JOIN users u ON u.id = b.user_id WHERE b.user_id = ? AND b.status = 'booked' AND b.start >= ? AND b.start <= ?`).bind(userId, from, to + "T23:59")
    : env.DB.prepare(`SELECT b.*, u.name AS u_name, u.learner FROM bookings b JOIN users u ON u.id = b.user_id WHERE b.status = 'booked' AND b.start >= ? AND b.start <= ?`).bind(from, to + "T23:59");
  const [g, pr, ch, bk, en] = await env.DB.batch([groupsQ, privQ, env.DB.prepare(`SELECT * FROM session_changes`), bq,
    ...(userId ? [env.DB.prepare(`SELECT group_id, ends_at FROM enrollments WHERE user_id = ? AND group_id IS NOT NULL`).bind(userId)] : [])]);
  const changes = new Map();
  for (const c of ch.results) {
    const k = c.src + c.ref_id;
    if (!changes.has(k)) changes.set(k, new Map());
    changes.get(k).set(c.orig, c);
  }
  const out = [];
  for (const grp of g.results) {
    const ss = expand({ src: "g", ref: grp.id, slots: parseSlots(grp.slots), start: grp.start_date || null, end: grp.end_date || null, from, to, changes: changes.get("g" + grp.id) });
    ss.filter((x) => !userId || en.results.some((e) => e.group_id === grp.id && beforeEnd(e, x))).forEach((x) => out.push({ ...x, kind: "group", group: grp, program: grp.program, meet: grp.meet_url }));
  }
  for (const e of pr.results) {
    const start = e.private_start || isoDay(e.created_at);
    // Se cuenta desde el día 1 del mes para respetar el límite mensual del pack
    const monthStart = from.slice(0, 8) + "01";
    const all = expand({ src: "e", ref: e.id, slots: parseSlots(e.private_slots), start, end: null, from: monthStart, to, changes: changes.get("e" + e.id) });
    const ss = capPerMonth(all, e.private_n).kept.filter((x) => x.orig.slice(0, 10) >= from || x.local.slice(0, 10) >= from);
    ss.filter((x) => beforeEnd(e, x)).forEach((x) => out.push({ ...x, kind: "private", enr: e, program: e.program, meet: e.private_meet, who: e.learner || e.u_name }));
  }
  // Tutorías reservadas
  for (const b of bk.results) {
    out.push({ uid: `b${b.id}`, src: "b", ref: b.id, orig: b.start, local: b.start, minutes: b.minutes, status: "scheduled",
      startMs: madridToUtc(b.start), kind: "tutoring", program: null, meet: b.meet || "", who: b.learner || b.u_name });
  }
  // Masterclass: ocupan la hora de la profesora (en el calendario del panel y para no ofrecer esa hora a otros)
  if (!userId) {
    for (const m of await mcAll(env, from, to)) {
      out.push({ uid: `m${m.date}`, src: "m", ref: 0, orig: m.start, local: m.start, minutes: m.minutes, status: "scheduled",
        startMs: m.startMs, kind: "masterclass", program: null, meet: m.ev?.meet || "", mcs: m, date: m.date });
    }
  }
  return out.sort((a, b) => a.startMs - b.startMs);
}
/* ---------- Próximas clases e historial ---------- */
const HISTORY_DAYS = 365;
const ended = (x, ms) => x.startMs + x.minutes * 6e4 <= ms;
function upcomingOf(list, enr) {
  // En los grupos solo cuenta desde que el alumno entró en el grupo
  const joined = new Map(enr.filter((e) => e.group_id).map((e) => [e.group_id, isoDay(e.created_at)]));
  return list.filter((x) => (x.kind !== "group" || x.orig.slice(0, 10) >= (joined.get(x.ref) || "9999")) && !ended(x, Date.now())).slice(0, 6);
}
/* Apunta en class_log las clases que han terminado desde la última vez. Se llama cada 15 minutos y justo antes de
   cualquier cambio de horario, de grupo o de matrícula. La primera vez recupera el último año. */
async function logClasses(env) {
  const nowMs = Date.now();
  const last = Number((await env.DB.prepare(`SELECT value FROM settings WHERE key = 'class_log_until'`).first())?.value) || 0;
  const since = last || nowMs - HISTORY_DAYS * 864e5;
  const [list, [enrR, bkR]] = await Promise.all([
    loadSessions(env, null, isoDay(since - 864e5), todayMadrid()),
    env.DB.batch([
      env.DB.prepare(`SELECT e.id, e.user_id, e.group_id, e.created_at, e.ends_at FROM enrollments e JOIN users u ON u.id = e.user_id WHERE u.active = 1`),
      env.DB.prepare(`SELECT id, user_id FROM bookings WHERE status = 'booked'`)
    ])
  ]);
  const rows = [];
  for (const x of list) {
    if (x.status === "cancelled" || !ended(x, nowMs) || ended(x, since)) continue;
    const ids = x.kind === "group" ? enrR.results.filter((e) => e.group_id === x.ref && isoDay(e.created_at) <= x.orig.slice(0, 10) && beforeEnd(e, x)).map((e) => e.user_id)
      : x.kind === "private" ? [x.enr.user_id] : bkR.results.filter((b) => b.id === x.ref).map((b) => b.user_id);
    for (const u of new Set(ids)) rows.push([u, x.src, x.ref, x.orig, x.local, x.minutes, x.kind, x.program || null, sessionTitle(x, "es", true), x.startMs]);
  }
  // Primera vez: resúmenes de clases que un cambio de horario anterior había dejado sin su clase
  if (!last) {
    const { results } = await env.DB.prepare(`SELECT n.src, n.ref, n.orig, e.user_id, e.program, e.group_id, e.created_at, g.name AS g_name, coalesce(u.learner, u.name) AS who
      FROM class_notes n JOIN enrollments e ON (n.src = 'e' AND e.id = n.ref) OR (n.src = 'g' AND e.group_id = n.ref) JOIN users u ON u.id = e.user_id LEFT JOIN groups_ g ON g.id = e.group_id`).all();
    const have = new Set(rows.map((r) => r.slice(0, 4).join("|")));
    for (const n of results) {
      const ms = madridToUtc(n.orig);
      if (have.has([n.user_id, n.src, n.ref, n.orig].join("|")) || ms > nowMs || (n.src === "g" && isoDay(n.created_at) > n.orig.slice(0, 10))) continue;
      rows.push([n.user_id, n.src, n.ref, n.orig, n.orig, n.src === "g" ? 60 : 50, n.src === "g" ? "group" : "private", n.program, n.src === "g" ? `${n.g_name} (grupo)` : `Privada · ${n.who}`, ms]);
    }
  }
  const stmts = [];
  for (let i = 0; i < rows.length; i += 300) {
    stmts.push(env.DB.prepare(`INSERT OR REPLACE INTO class_log (user_id, src, ref, orig, local, minutes, kind, program, title, start_ms)
      SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'),
             json_extract(value, '$[5]'), json_extract(value, '$[6]'), json_extract(value, '$[7]'), json_extract(value, '$[8]'), json_extract(value, '$[9]') FROM json_each(?)`).bind(JSON.stringify(rows.slice(i, i + 300))));
  }
  stmts.push(env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('class_log_until', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(String(nowMs)));
  await env.DB.batch(stmts);
}
// Si apuntar las clases falla, el cambio que se estaba haciendo sigue adelante
const logFirst = (env) => logClasses(env).catch((e) => { console.error(e); return alertTech(env, "class_log", "No se han podido apuntar las clases dadas", [String(e.stack || e).slice(0, 600)]); });
/* Clases dadas, de la más reciente a la más antigua. userId null = todas (sin repetir las de grupo) */
async function loadHistory(env, userId, sinceMs) {
  const q = () => env.DB.batch([
    env.DB.prepare(`SELECT value FROM settings WHERE key = 'class_log_until'`),
    env.DB.prepare(`SELECT l.*, c.status AS ch, c.new_start FROM class_log l LEFT JOIN session_changes c ON c.src = l.src AND c.ref_id = l.ref AND c.orig = l.orig
      WHERE l.start_ms >= ? ${userId ? "AND l.user_id = ?" : ""} ${userId ? "" : "GROUP BY l.src, l.ref, l.orig"}`).bind(sinceMs, ...(userId ? [userId] : []))
  ]);
  let [u, l] = await q();
  if (!u.results.length) { await logFirst(env); [u, l] = await q(); }
  const until = Number(u.results[0]?.value) || 0, nowMs = Date.now();
  // Lo terminado en los últimos minutos, que aún no se ha apuntado
  const [fresh, enrR] = await Promise.all([loadSessions(env, userId, isoDay(Math.max(until, sinceMs) - 864e5), todayMadrid()), userId ? enrQ(env, userId).all() : null]);
  const joined = enrR && new Map(enrR.results.filter((e) => e.group_id).map((e) => [e.group_id, isoDay(e.created_at)]));
  const out = new Map();
  for (const r of l.results) {
    if (r.ch === "cancelled") continue;
    const local = r.ch === "moved" && r.new_start ? r.new_start : r.local;
    out.set(`${r.src}|${r.ref}|${r.orig}`, { src: r.src, ref: r.ref, orig: r.orig, local, minutes: r.minutes, kind: r.kind, program: r.program, title: r.title, startMs: madridToUtc(local), status: r.ch || "scheduled" });
  }
  for (const x of fresh) {
    if (x.kind === "masterclass") continue;
    if (x.status === "cancelled" || ended(x, until) || (joined && x.kind === "group" && x.orig.slice(0, 10) < (joined.get(x.ref) || "9999"))) continue;
    out.set(`${x.src}|${x.ref}|${x.orig}`, { ...x, title: sessionTitle(x, "es", true) });
  }
  return [...out.values()].filter((x) => ended(x, nowMs)).sort((a, b) => b.startMs - a.startMs);
}
function sessionTitle(x, lang, forTeacher, learner) {
  const en = lang === "en";
  if (x.kind === "masterclass") return `Masterclass · ${x.mcs.t.scope}`;
  if (x.kind === "tutoring") return forTeacher ? `Tutoría · ${x.who}` : (learner ? learner + " · " : "") + (en ? "One-to-one tutorial" : "Tutoría individual");
  if (forTeacher) return x.kind === "group" ? `${x.group.name} (grupo)` : `Privada · ${x.who}`;
  const p = PROGRAMS.find((q) => q.id === x.program) || {};
  const base = x.kind === "group"
    ? `${langName(p, lang)} ${p.level || ""} · ${en ? "group class" : "clase en grupo"}`
    : (en ? "Private Spanish class" : "Clase privada de español");
  return (learner ? learner + " · " : "") + base;
}
async function calToken(env, userId) {
  const u = await env.DB.prepare(`SELECT cal_token FROM users WHERE id = ?`).bind(userId).first();
  if (u?.cal_token) return u.cal_token;
  const tok = randomToken();
  await env.DB.prepare(`UPDATE users SET cal_token = ? WHERE id = ?`).bind(tok, userId).run();
  return tok;
}
const calUrl = (origin, tok) => `${origin}/api/cal/${tok}.ics`;
async function calendarFeed(env, url, token) {
  const u = await env.DB.prepare(`SELECT * FROM users WHERE cal_token = ? AND active = 1`).bind(token).first();
  if (!u) return new Response("Not found", { status: 404 });
  const today = todayMadrid();
  const from = isoDay(Date.parse(today) - 30 * 864e5), to = isoDay(Date.parse(today) + 180 * 864e5);
  const teacher = u.role === "admin";
  const list = (await loadSessions(env, teacher ? null : u.id, from, to)).filter((x) => x.status !== "cancelled");
  const portal = `${url.origin}/portal/${teacher ? "admin/" : `?lang=${u.lang}`}`;
  const en = u.lang === "en" && !teacher;
  const events = list.map((x) => ({
    ...x,
    title: sessionTitle(x, teacher ? "es" : u.lang, teacher, u.learner),
    url: x.meet ? x.meet : "",
    description: [x.meet ? `Google Meet: ${x.meet}` : "", x.status === "moved" ? (en ? `Rescheduled (originally ${x.orig.replace("T", " ")} Spain time).` : `Clase cambiada (era el ${x.orig.replace("T", " ")}, hora de España).`) : "",
      (en ? "Student area: " : teacher ? "Panel: " : "Área de alumnos: ") + portal].filter(Boolean).join("\n")
  }));
  const name = teacher ? "MINAMI · Clases" : (u.learner ? `MINAMI · ${u.learner}` : (en ? "MINAMI · My classes" : "MINAMI · Mis clases"));
  return new Response(buildIcs(name, events), { headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "no-store", "content-disposition": "inline; filename=minami.ics" } });
}
/* Una fecha y hora de clase (en hora de España) contada en la zona horaria del alumno, si es otra */
// Nombre de la ciudad de la zona horaria; en español, las más habituales
const CITY_ES = { Madrid: "Madrid", London: "Londres", Paris: "París", Berlin: "Berlín", Rome: "Roma", Brussels: "Bruselas", Lisbon: "Lisboa", Dublin: "Dublín", Zurich: "Zúrich", Vienna: "Viena", Warsaw: "Varsovia", Prague: "Praga", Athens: "Atenas", Stockholm: "Estocolmo", Copenhagen: "Copenhague", Moscow: "Moscú", Istanbul: "Estambul", Amsterdam: "Ámsterdam", Tokyo: "Tokio", Seoul: "Seúl", Shanghai: "Shanghái", Hong_Kong: "Hong Kong", Singapore: "Singapur", Dubai: "Dubái", Amman: "Amán", Cairo: "El Cairo", Kolkata: "Calcuta", Calcutta: "Calcuta", Sydney: "Sídney", New_York: "Nueva York", Los_Angeles: "Los Ángeles", Mexico_City: "Ciudad de México", Sao_Paulo: "São Paulo", Bogota: "Bogotá", Havana: "La Habana", Canary: "Canarias" };
const tzCity = (tz, lang) => { const c = tz.split("/").pop() || tz; return (lang !== "en" && CITY_ES[c]) || c.replace(/_/g, " "); };
function tzWhen(local, lang, tz) {
  const en = lang === "en", L = en ? "en-GB" : "es-ES";
  if (!tz || tz === "Europe/Madrid") {
    return new Date(local + ":00Z").toLocaleDateString(L, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }) + (en ? ` at ${local.slice(11)} (Spain time)` : ` a las ${local.slice(11)} (hora de España)`);
  }
  const ms = madridToUtc(local);
  const day = new Date(ms).toLocaleDateString(L, { weekday: "long", day: "numeric", month: "long", timeZone: tz });
  const hm = new Date(ms).toLocaleTimeString(L, { hour: "2-digit", minute: "2-digit", timeZone: tz });
  return en ? `${day} at ${hm} your time (${tzCity(tz, lang)}), ${local.slice(11)} in Spain` : `${day} a las ${hm} en tu hora (${tzCity(tz, lang)}), ${local.slice(11)} en España`;
}
/* Un horario semanal (días y horas de España) contado en la zona horaria del alumno */
function tzSlots(slots, lang, tz) {
  const en = lang === "en", L = en ? "en-GB" : "es-ES";
  if (!tz || tz === "Europe/Madrid") return slots.map((x) => `${(en ? DAYS_EN : DAYS_ES)[x.d]} ${x.t}`).join(en ? " and " : " y ") + (en ? " (Spain time)" : " (hora de España)");
  const today = todayMadrid();
  return slots.map((x) => {
    let day = today; for (let i = 0; i < 7 && (new Date(day + "T00:00:00Z").getUTCDay() || 7) !== x.d; i++) day = isoDay(Date.parse(day) + 864e5);
    const ms = madridToUtc(`${day}T${x.t}`);
    return new Date(ms).toLocaleString(L, { weekday: "long", hour: "2-digit", minute: "2-digit", timeZone: tz });
  }).join(en ? " and " : " y ") + (en ? ` your time (${tzCity(tz, lang)})` : ` en tu hora (${tzCity(tz, lang)})`);
}
const fmtWhen = (local, lang, tz) => tzWhen(local, lang, tz);
MAIL.session = (lang, name, status, orig, moved, tz) => {
  const en = lang === "en";
  const lines = status === "cancelled"
    ? [en ? `Hi ${name},` : `Hola, ${name}:`, en ? `The class on ${fmtWhen(orig, lang, tz)} is cancelled.` : `La clase del ${fmtWhen(orig, lang, tz)} queda cancelada.`]
    : status === "moved"
      ? [en ? `Hi ${name},` : `Hola, ${name}:`, en ? `The class on ${fmtWhen(orig, lang, tz)} has been moved to ${fmtWhen(moved, lang, tz)}.` : `La clase del ${fmtWhen(orig, lang, tz)} se ha cambiado al ${fmtWhen(moved, lang, tz)}.`]
      : [en ? `Hi ${name},` : `Hola, ${name}:`, en ? `The class on ${fmtWhen(orig, lang, tz)} goes ahead as usual.` : `La clase del ${fmtWhen(orig, lang, tz)} se mantiene en su horario de siempre.`];
  return { subject: status === "cancelled" ? (en ? "Class cancelled" : "Clase cancelada") : status === "moved" ? (en ? "Class rescheduled" : "Cambio de hora de clase") : (en ? "Class back on" : "Clase restablecida"), lines };
};

/* ---------- Reservas que no llegaron a pagarse ---------- */
const LEAD_WAIT = 60 * 60e3;
const GROUP_MAX = 6; // plazas por grupo (también en public/js/admin.js → MAX_GROUP)
async function processLeads(env, origin) {
  const { results } = await env.DB.prepare(`SELECT * FROM leads WHERE notified_at IS NULL AND converted_at IS NULL AND created_at < ? ORDER BY id LIMIT 20`).bind(now() - LEAD_WAIT).all();
  for (const l of results) {
    const paid = await env.DB.prepare(`SELECT 1 FROM users u JOIN enrollments e ON e.user_id = u.id WHERE u.email = ? AND e.created_at >= ? LIMIT 1`).bind(l.email, l.created_at - 10 * 60e3).first();
    if (paid) { await env.DB.prepare(`UPDATE leads SET converted_at = ? WHERE id = ?`).bind(now(), l.id).run(); continue; }
    await env.DB.prepare(`UPDATE leads SET notified_at = ? WHERE id = ?`).bind(now(), l.id).run();
    await notifyTeacher(env, `Reserva sin terminar: ${l.name}`, [
      `${l.name} (${l.email}) empezó a reservar ${comboText(l.program, Number(l.addon) || 0)}${l.who === "child" ? " para su hijo o hija" : ""} y fue a la página de pago, pero no ha completado el pago en la última hora.`,
      l.message ? `Su mensaje: ${l.message}` : "",
      `Idioma de la web: ${l.site_lang === "en" ? "inglés" : "español"}. Puede que solo tuviera una duda o un problema con la tarjeta: si quieres, escríbele a ${l.email}.`
    ].filter(Boolean), origin);
  }
  await env.DB.prepare(`DELETE FROM leads WHERE created_at < ?`).bind(now() - 365 * 864e5).run();
}

/* ---------- Alumnos de una clase concreta (grupo, privada o tutoría) ---------- */
async function classRecipients(env, src, ref, orig) {
  const q = src === "g"
    ? env.DB.prepare(`SELECT DISTINCT u.id, u.email, u.name, u.lang, u.tz, u.learner FROM enrollments e JOIN users u ON u.id = e.user_id
        WHERE e.group_id = ? AND u.active = 1 AND u.pw IS NOT NULL AND date(e.created_at / 1000, 'unixepoch') <= ? AND (e.ends_at IS NULL OR e.ends_at > ?)`).bind(ref, orig.slice(0, 10), madridToUtc(orig))
    : src === "e"
      ? env.DB.prepare(`SELECT u.id, u.email, u.name, u.lang, u.tz, u.learner FROM enrollments e JOIN users u ON u.id = e.user_id WHERE e.id = ? AND u.active = 1 AND u.pw IS NOT NULL`).bind(ref)
      : env.DB.prepare(`SELECT u.id, u.email, u.name, u.lang, u.tz, u.learner FROM bookings b JOIN users u ON u.id = b.user_id WHERE b.id = ? AND u.active = 1 AND u.pw IS NOT NULL`).bind(ref);
  // Más quien asistió aunque después haya cambiado de grupo
  const logged = env.DB.prepare(`SELECT u.id, u.email, u.name, u.lang, u.tz, u.learner FROM class_log l JOIN users u ON u.id = l.user_id
    WHERE l.src = ? AND l.ref = ? AND l.orig = ? AND u.active = 1 AND u.pw IS NOT NULL`).bind(src, ref, orig);
  const [a, b] = await env.DB.batch([q, logged]);
  return [...new Map([...a.results, ...b.results].map((u) => [u.id, u])).values()];
}

/* ---------- Resumen de la clase (lo escribe la profesora al terminar) ---------- */
const noteKey = (x) => `${x.src}|${x.ref}|${x.orig}`;
const vocabLines = (v) => String(v || "").split("\n").map((l) => l.trim()).filter(Boolean);
MAIL.note = (lang, name, when, n, learner) => {
  const en = lang === "en";
  const lines = [en ? `Hi ${name},` : `Hola, ${name}:`, en ? `Here is the summary of ${learner ? learner + "'s" : "your"} class on ${when}.` : `Aquí tienes el resumen de ${learner ? "la clase de " + learner : "tu clase"} del ${when}.`];
  if (n.summary) lines.push((en ? "What we covered:\n" : "Lo que hemos visto:\n") + n.summary);
  if (vocabLines(n.vocab).length) lines.push((en ? "New vocabulary:\n" : "Vocabulario nuevo:\n") + vocabLines(n.vocab).map((l) => "• " + l).join("\n"));
  if (n.practice) lines.push((en ? "To practise:\n" : "Para practicar:\n") + n.practice);
  return { subject: en ? "Your class summary" : "Resumen de tu clase", lines };
};

/* ---------- Recordatorio por email el día antes de cada clase ---------- */
const REMIND_H = 24, REMIND_MIN_H = 2;
MAIL.reminder = (lang, name, kind, when, meet, learner) => {
  const en = lang === "en";
  const what = kind === "group" ? (en ? "group class" : "clase en grupo") : kind === "tutoring" ? (en ? "tutorial" : "tutoría") : (en ? "private class" : "clase privada");
  return {
    subject: en ? `Reminder: your ${what}` : `Recordatorio: tu ${what}`,
    lines: [en ? `Hi ${name},` : `Hola, ${name}:`,
      en ? `Just a reminder that ${learner ? learner + " has a " : "you have a "}${what} on ${when}.` : `Te recuerdo que ${learner ? learner + " tiene" : "tienes"} una ${what} el ${when}.`,
      meet ? `Google Meet: ${meet}` : (en ? "You'll find the class link in your student area." : "Tienes el enlace en tu área de alumno."),
      en ? "If you can't make it, let me know through the chat in your student area." : "Si no puedes asistir, avísame por el chat de tu área de alumno."]
  };
};
async function sendReminders(env, origin) {
  if (!mailEnabled(env)) return 0;
  const nowMs = Date.now(), today = todayMadrid();
  const list = (await loadSessions(env, null, today, isoDay(Date.parse(today) + 2 * 864e5)))
    .filter((x) => x.status !== "cancelled" && x.startMs - nowMs <= REMIND_H * 3600e3 && x.startMs - nowMs > REMIND_MIN_H * 3600e3);
  if (!list.length) return 0;
  const [usersR, enrR, bkR] = await env.DB.batch([
    env.DB.prepare(`SELECT id, email, name, lang, tz, learner FROM users WHERE role = 'student' AND active = 1 AND pw IS NOT NULL`),
    env.DB.prepare(`SELECT id, user_id, group_id, created_at, ends_at FROM enrollments`),
    env.DB.prepare(`SELECT id, user_id FROM bookings WHERE status = 'booked' AND start >= ?`).bind(today)
  ]);
  const users = new Map(usersR.results.map((u) => [u.id, u]));
  let sent = 0;
  for (const x of list) {
    let ids = [];
    if (x.kind === "group") ids = enrR.results.filter((e) => e.group_id === x.ref && isoDay(e.created_at) <= x.orig.slice(0, 10) && beforeEnd(e, x)).map((e) => e.user_id);
    else if (x.kind === "private") ids = [x.enr.user_id];
    else ids = bkR.results.filter((b) => b.id === x.ref).map((b) => b.user_id);
    const key = `${x.uid}@${x.local}`;
    for (const id of [...new Set(ids)]) {
      const u = users.get(id);
      if (!u) continue;
      // Se apunta antes de enviar: si dos ejecuciones coinciden, solo una manda el email
      const ins = await env.DB.prepare(`INSERT OR IGNORE INTO reminders (k, user_id, sent_at) VALUES (?, ?, ?)`).bind(key, id, nowMs).run();
      if (!ins.meta?.changes) continue;
      await sendMail(env, { to: u.email, name: u.name, ...MAIL.reminder(u.lang, firstName(u), x.kind, tzWhen(x.local, u.lang, u.tz), x.meet, u.learner),
        button: { label: u.lang === "en" ? "Open student area" : "Abrir el área de alumnos", url: portalUrl(origin, u.lang) } });
      sent++;
    }
  }
  await env.DB.prepare(`DELETE FROM reminders WHERE sent_at < ?`).bind(nowMs - 30 * 864e5).run();
  return sent;
}

/* ---------- Masterclass gratuitas ---------- */
const validTz = (z) => { if (typeof z !== "string" || !z || z.length > 63) return null; try { new Intl.DateTimeFormat("en", { timeZone: z }); return z; } catch { return null; } };
const mcTopic = (id) => MASTERCLASS.find((m) => m.id === id) || { scope: "", title: { es: "", en: "" }, take: { es: "", en: "" }, taught: { es: "", en: "" } };
const MC_DAYS = 45, MC_CLOSE = 30 * 60e3; // las automáticas se publican con 45 días de antelación; se cierra media hora antes
/* Todas las masterclass que empiezan entre dos días: las automáticas de MC_SCHEDULE y las que se añaden o cambian en el
   panel. `date` es el identificador: el día previsto en las automáticas y "x…" en las añadidas. Con custom = 1 manda la
   fila de la base; las canceladas no salen. */
async function mcAll(env, from, to) {
  const [ev, n, st] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM mc_events`),
    env.DB.prepare(`SELECT date, COUNT(*) AS n FROM mc_signups GROUP BY date`),
    env.DB.prepare(`SELECT value FROM settings WHERE key = 'mc_until'`)
  ]);
  const E = new Map(ev.results.map((r) => [r.date, r])), N = new Map(n.results.map((r) => [r.date, r.n])), until = st.results[0]?.value;
  const list = mcSessions(from, until && until < to ? until : to).filter((s) => !E.get(s.date)?.custom).concat(ev.results.filter((e) => e.custom).map((e) => {
    const base = e.extra ? null : mcSessions(e.date, e.date)[0];
    return { date: e.date, start: e.start, minutes: e.minutes || base?.minutes || MC_SCHEDULE.minutes, mc: base?.mc };
  }));
  return list.map((s) => {
    const e = E.get(s.date) || null, seats = e?.seats || MC_SCHEDULE.seats, count = N.get(s.date) || 0;
    let own = null;
    if (e?.topic) { try { own = e.topic.startsWith("{") ? JSON.parse(e.topic) : null; } catch {} if (!own) s = { ...s, mc: e.topic }; }
    return { ...s, ...(own ? { mc: null } : {}), own, t: own || mcTopic(s.mc), startMs: madridToUtc(s.start), ev: e, seats, n: count, left: Math.max(0, seats - count) };
  }).filter((s) => s.ev?.status !== "cancelled" && s.start.slice(0, 10) >= from && s.start.slice(0, 10) <= to).sort((a, b) => a.startMs - b.startMs);
}
// Las que se ofrecen en la web: las añadidas o cambiadas a mano salen aunque falte más de mes y medio
async function mcUpcoming(env) {
  const today = todayMadrid(), auto = isoDay(Date.parse(today) + MC_DAYS * 864e5);
  return (await mcAll(env, today, isoDay(Date.parse(today) + 365 * 864e5))).filter((s) => (s.ev?.custom || s.start.slice(0, 10) <= auto) && s.startMs - Date.now() > MC_CLOSE);
}
// Deja el evento de Google (con su Meet) igual que en el panel: lo crea si falta y lo cambia si no coincide
async function mcSync(env, s, origin) {
  const title = `MINAMI · Masterclass · ${s.t.scope}`, sig = `${s.start}|${s.minutes}|${s.t.title.es}`;
  if (s.ev?.gcal_id && (s.ev.g_sig ? s.ev.g_sig === sig : s.ev.start === s.start && !s.ev.custom)) return false;
  const d = { start: s.start, minutes: s.minutes, title, origin, description: `${s.t.title.es}\nApuntados: ${origin.replace(/^https?:\/\//, "")}/portal/admin (Calendario)` };
  let ev = s.ev?.gcal_id ? await updateBookingEvent(env, s.ev.gcal_id, d) : null;
  if (!ev || ev.gone) ev = await createBookingEvent(env, d);
  if (!ev.id) throw new Error("masterclass_event");
  await env.DB.prepare(`INSERT INTO mc_events (date, start, gcal_id, meet, g_sig) VALUES (?, ?, ?, ?, ?) ON CONFLICT(date) DO UPDATE SET start = CASE WHEN custom = 1 THEN start ELSE excluded.start END,
    gcal_id = excluded.gcal_id, meet = CASE WHEN excluded.meet <> '' THEN excluded.meet ELSE meet END, g_sig = excluded.g_sig`).bind(s.date, s.start, ev.id, ev.hangoutLink || "", sig).run();
  return true;
}
async function mcPrepare(env, origin) {
  if (!(await googleStatus(env)).connected) return;
  let made = 0;
  for (const s of await mcUpcoming(env)) if (await mcSync(env, s, origin) && ++made >= 6) return; // pocas por vez
}
const mcButton = (origin, lang) => ({ label: lang === "en" ? "See classes and prices" : "Ver clases y precios", url: origin + pageUrl("programas", lang) });
function mcMail(kind, u, s, meet) {
  const en = u.lang === "en", L = en ? "en" : "es", t = s.t, when = tzWhen(s.start, u.lang, u.tz), name = u.name.split(" ")[0];
  const hi = en ? `Hi ${name},` : `Hola, ${name}:`;
  if (kind === "cancelled") return { subject: en ? "Masterclass cancelled" : "Masterclass cancelada", lines: [hi, en ? `I'm sorry, I have to cancel the masterclass on ${when}.` : `Lo siento, tengo que cancelar la masterclass del ${when}.`, en ? "You can pick another date on the website." : "Puedes elegir otra fecha en la web."] };
  const link = meet ? `Google Meet: ${meet}` : (en ? "I'll send you the Google Meet link the day before." : "Te envío el enlace de Google Meet el día antes.");
  if (kind === "reminder") return { subject: en ? "Reminder: your free masterclass" : "Recordatorio: tu masterclass gratuita", lines: [hi, en ? `Your masterclass “${t.title.en}” is on ${when}.` : `Tu masterclass «${t.title.es}» es el ${when}.`, meet ? link : (en ? "Reply to this email and I'll send you the link." : "Responde a este email y te mando el enlace."), en ? "If you can't come, just reply so someone else can have your place." : "Si no puedes venir, respóndeme y dejo tu plaza a otra persona."] };
  if (kind === "changed") return { subject: en ? "Your masterclass has changed" : "Tu masterclass ha cambiado", lines: [hi, en ? `The masterclass you signed up for has changed. This is the new one: “${t.title.en}”, ${when}.` : `La masterclass a la que te apuntaste ha cambiado. Queda así: «${t.title.es}», el ${when}.`,
    `${en ? "Before, it was on" : "Antes era el"} ${tzWhen(s.was, u.lang, u.tz)}.`, link, en ? "Your place is still saved. If you can't make it now, just reply." : "Tu plaza sigue guardada. Si ahora no te viene bien, respóndeme."] };
  return { subject: en ? "Your place in the free masterclass" : "Tu plaza en la masterclass gratuita", lines: [hi, en ? `Your place is saved: “${t.title.en}”, ${when}.` : `Tienes la plaza guardada: «${t.title.es}», el ${when}.`, ...(t.take[L] ? [t.take[L]] : []), link, en ? `It lasts ${s.minutes} minutes. You only need a pen and paper.` : `Dura ${s.minutes} minutos. Solo necesitas papel y boli.`, en ? "If you can't come, just reply so someone else can have your place." : "Si no puedes venir, respóndeme y dejo tu plaza a otra persona."] };
}
// Avisos de cancelación pendientes y recordatorio del día antes. Lo llama el cron, y el panel al cancelar
async function mcNotices(env, origin) {
  if (!mailEnabled(env)) return;
  const { results: off } = await env.DB.prepare(`SELECT * FROM mc_events WHERE status = 'cancelled' AND notified = 0 AND start >= ?`).bind(todayMadrid()).all();
  for (const e of off) {
    const c = await env.DB.prepare(`UPDATE mc_events SET notified = 1 WHERE date = ? AND notified = 0`).bind(e.date).run();
    if (!c.meta.changes) continue;
    const { results: us } = await env.DB.prepare(`SELECT * FROM mc_signups WHERE date = ?`).bind(e.date).all();
    const s = { start: e.start, t: mcTopic() };
    for (const u of us) await sendMail(env, { to: u.email, name: u.name, ...mcMail("cancelled", u, s), button: { label: u.lang === "en" ? "Pick another date" : "Elegir otra fecha", url: origin + pageUrl("masterclass", u.lang) } });
  }
  // Cambios de hora o de tema hechos en el panel o en Google
  const all = await mcAll(env, todayMadrid(), isoDay(Date.parse(todayMadrid()) + 365 * 864e5));
  for (const s of all.filter((x) => x.ev?.moved_from && x.startMs > Date.now())) {
    const c = await env.DB.prepare(`UPDATE mc_events SET moved_from = NULL WHERE date = ? AND moved_from IS NOT NULL`).bind(s.date).run();
    if (!c.meta.changes) continue;
    await env.DB.prepare(`UPDATE mc_signups SET reminded_at = ? WHERE date = ?`).bind(s.startMs - Date.now() <= REMIND_H * 3600e3 ? now() : null, s.date).run();
    const { results: us } = await env.DB.prepare(`SELECT * FROM mc_signups WHERE date = ?`).bind(s.date).all();
    for (const u of us) await sendMail(env, { to: u.email, name: u.name, ...mcMail("changed", u, { ...s, was: s.ev.moved_from }, s.ev.meet), button: { label: u.lang === "en" ? "See other dates" : "Ver otras fechas", url: origin + pageUrl("masterclass", u.lang) } });
  }
  for (const s of all.filter((x) => x.startMs - Date.now() <= REMIND_H * 3600e3 && x.startMs > Date.now())) {
    const e = s.ev;
    // A quien se apuntó hace nada ya le ha llegado la confirmación con el enlace
    const { results: us } = await env.DB.prepare(`SELECT * FROM mc_signups WHERE date = ? AND reminded_at IS NULL AND created_at < ?`).bind(s.date, now() - 3 * 3600e3).all();
    if (us.length && !e?.meet) await alertTech(env, "mc_meet", "La próxima masterclass no tiene enlace de Meet", [`Es el ${s.start.replace("T", " a las ")} y hay ${us.length} apuntados. Mira la conexión con Google en Ajustes.`]);
    for (const u of us) {
      const c = await env.DB.prepare(`UPDATE mc_signups SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL`).bind(now(), u.id).run();
      if (c.meta.changes) await sendMail(env, { to: u.email, name: u.name, ...mcMail("reminder", u, s, e?.meet) });
    }
  }
  await env.DB.prepare(`DELETE FROM mc_signups WHERE created_at < ?`).bind(now() - 365 * 864e5).run();
}

/* ---------- Tutorías: huecos libres y cupo mensual ---------- */
const TUTOR_PER_COURSE = 2, TUTOR_DAYS = 21, TUTOR_NOTICE_H = 24;
async function tutorQuota(env, userId) {
  const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM enrollments WHERE user_id = ? AND program != 'private'`).bind(userId).first();
  return r.n * TUTOR_PER_COURSE;
}
async function tutorUsed(env, userId) {
  const { results } = await env.DB.prepare(`SELECT substr(start, 1, 7) AS mo, COUNT(*) AS n FROM bookings WHERE user_id = ? AND status = 'booked' GROUP BY mo`).bind(userId).all();
  return Object.fromEntries(results.map((r) => [r.mo, r.n]));
}
// Hasta cuándo puede reservar tutorías: el fin de su último curso (null = sin límite)
async function tutorUntil(env, userId) {
  const { results } = await env.DB.prepare(`SELECT ends_at FROM enrollments WHERE user_id = ? AND program != 'private'`).bind(userId).all();
  return results.length && results.every((e) => e.ends_at) ? Math.max(...results.map((e) => e.ends_at)) : null;
}
const tutorRange = () => { const today = todayMadrid(); return [today, isoDay(Date.parse(today) + TUTOR_DAYS * 864e5)]; };
function tutorFreeFrom(st, sessions) {
  if (!st.tutor_slots.length) return [];
  const [today, to] = tutorRange();
  const minMs = Date.now() + TUTOR_NOTICE_H * 3600e3;
  const cands = expand({ src: "t", ref: 0, slots: st.tutor_slots, start: null, end: null, from: today, to, changes: null }).filter((x) => x.startMs >= minMs);
  const busy = sessions.filter((x) => x.status !== "cancelled");
  return cands.filter((c) => {
    const a = c.startMs, b = c.startMs + c.minutes * 6e4;
    return !busy.some((x) => a < x.startMs + x.minutes * 6e4 && x.startMs < b);
  }).map((c) => ({ start: c.orig, startMs: c.startMs, minutes: c.minutes }));
}
async function tutorFree(env) {
  const st = await getSettings(env);
  if (!st.tutor_slots.length) return [];
  const [today, to] = tutorRange();
  return tutorFreeFrom(st, await loadSessions(env, null, today, to));
}
// Tutorías que aún no se han dado: se cancelan (también en Google) al terminar la suscripción o eliminar al alumno
async function cancelFuture(env, ctx, url, userId, by) {
  const { results } = await env.DB.prepare(`SELECT * FROM bookings WHERE user_id = ? AND status = 'booked' AND start >= ?`).bind(userId, madridLocal(Date.now())).all();
  for (const b of results) await cancelBooking(env, ctx, url, b, by);
}
async function cancelBooking(env, ctx, url, b, by) {
  await env.DB.prepare(`UPDATE bookings SET status = 'cancelled', cancelled_by = ? WHERE id = ?`).bind(by, b.id).run();
  if (b.gcal_id) ctx.waitUntil(deleteBookingEvent(env, b.gcal_id).catch((e) => recordError(env, e)));
}
MAIL.tutoring = (lang, name, kind, start, meet, tz) => {
  const en = lang === "en";
  const when = tzWhen(start, lang, tz);
  if (kind === "booked") return { subject: en ? "Tutorial booked" : "Tutoría reservada", lines: [en ? `Hi ${name},` : `Hola, ${name}:`, en ? `Your 30-minute tutorial is booked for ${when}.` : `Tu tutoría de 30 minutos está reservada para el ${when}.`, meet ? `Google Meet: ${meet}` : (en ? "You'll find the class link in your student area." : "Tienes el enlace en tu área de alumno.")] };
  return { subject: en ? "Tutorial cancelled" : "Tutoría cancelada", lines: [en ? `Hi ${name},` : `Hola, ${name}:`, en ? `Your teacher has cancelled the tutorial on ${when}. It doesn't count towards your monthly tutorials: you can book another one in your student area.` : `Tu profesora ha cancelado la tutoría del ${when}. No cuenta para tus tutorías del mes: puedes reservar otra en tu área de alumno.`] };
};

/* ---------- Chat profesora–alumno ---------- */
const CHAT_MAIL_GAP = 30 * 60e3; // como mucho un email de aviso cada 30 min por conversación
const chatInit = (env, userId) => env.DB.prepare(`INSERT OR IGNORE INTO chat_state (user_id) VALUES (?)`).bind(userId);
const chatStateQ = (env, userId) => env.DB.prepare(`SELECT * FROM chat_state WHERE user_id = ?`).bind(userId);
// Guarda el mensaje y responde enseguida; marcar como leído y los avisos por email van en segundo plano
async function addMessage(env, ctx, url, userId, sender, body, bodyEs, mailStudent = true, forceMail = false, file = null) {
  const [ins, , stR] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO messages (user_id, sender, body, body_es, created_at, file_key, file_name, file_mime, file_size) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, created_at`)
      .bind(userId, sender, body, bodyEs || null, now(), file?.key || null, file?.filename || null, file?.mime || null, file?.size || null),
    chatInit(env, userId),
    chatStateQ(env, userId)
  ]);
  const r = ins.results[0], st = stR.results[0];
  ctx.waitUntil((async () => {
    if (sender === "student") {
      await env.DB.prepare(`UPDATE chat_state SET student_seen = MAX(student_seen, ?) WHERE user_id = ?`).bind(r.id, userId).run();
      if (now() - st.teacher_mailed_at > CHAT_MAIL_GAP && mailEnabled(env)) {
        await env.DB.prepare(`UPDATE chat_state SET teacher_mailed_at = ? WHERE user_id = ?`).bind(now(), userId).run();
        const u = await env.DB.prepare(`SELECT name, learner FROM users WHERE id = ?`).bind(userId).first();
        await notifyTeacher(env, `Mensaje de ${u.learner || u.name}`, [`${u.name}${u.learner ? ` (${u.learner})` : ""} te ha escrito:`, body.slice(0, 500)], url.origin);
      }
    } else {
      if (sender === "teacher") await env.DB.prepare(`UPDATE chat_state SET teacher_seen = MAX(teacher_seen, ?) WHERE user_id = ?`).bind(r.id, userId).run();
      if (sender === "system" && !mailStudent) await env.DB.prepare(`UPDATE chat_state SET student_seen = MAX(student_seen, ?) WHERE user_id = ?`).bind(r.id, userId).run();
      if (mailStudent && (forceMail || now() - st.student_mailed_at > CHAT_MAIL_GAP) && mailEnabled(env)) {
        await env.DB.prepare(`UPDATE chat_state SET student_mailed_at = ? WHERE user_id = ?`).bind(now(), userId).run();
        const u = await env.DB.prepare(`SELECT * FROM users WHERE id = ? AND active = 1 AND pw IS NOT NULL`).bind(userId).first();
        if (u) await sendMail(env, { to: u.email, name: u.name, ...MAIL.chat(u.lang, firstName(u), body), button: { label: u.lang === "en" ? "Open the chat" : "Abrir el chat", url: portalUrl(url.origin, u.lang) + "#chat" } });
      }
    }
  })().catch((e) => console.error(e)));
  return r.id;
}
MAIL.chat = (lang, name, body) => lang === "en"
  ? { subject: "New message from your teacher", lines: [`Hi ${name},`, "You have a new message in your student area:", body.slice(0, 500)] }
  : { subject: "Nuevo mensaje de tu profesora", lines: [`Hola, ${name}:`, "Tienes un mensaje nuevo en tu área de alumno:", body.slice(0, 500)] };
async function readChat(env, ctx, userId, after, viewer) {
  const col = viewer === "teacher" ? "teacher_seen" : "student_seen";
  const [, msgR, stR] = await env.DB.batch([
    chatInit(env, userId),
    // Los 300 más recientes (no los 300 primeros), en orden
    env.DB.prepare(`SELECT * FROM (SELECT id, sender, body, body_es, created_at, file_name, file_mime, file_size FROM messages WHERE user_id = ? AND id > ? ORDER BY id DESC LIMIT 300) ORDER BY id`).bind(userId, after || 0),
    chatStateQ(env, userId)
  ]);
  const results = msgR.results, st = stR.results[0];
  const last = results.length ? results.at(-1).id : 0;
  if (last && last > st[col]) ctx.waitUntil(env.DB.prepare(`UPDATE chat_state SET ${col} = MAX(${col}, ?) WHERE user_id = ?`).bind(last, userId).run().catch((e) => console.error(e)));
  return {
    messages: results.map((x) => ({ id: x.id, sender: x.sender, body: viewer === "teacher" && x.body_es ? x.body_es : x.body, at: x.created_at,
      file: x.file_name ? { name: x.file_name, mime: x.file_mime, size: x.file_size, url: `/api/files/chat/${x.id}` } : null })),
    seenByOther: viewer === "teacher" ? st.student_seen : st.teacher_seen
  };
}

// Archivo en el chat: se guarda primero el archivo y después el mensaje que lo lleva
async function chatFile(req, env, ctx, url, userId, sender) {
  const key = `c:${randomToken()}`;
  const f = await putFile(req, env, key);
  if (f.error) return err(400, f.error);
  const caption = str(decodeURIComponent(req.headers.get("x-caption") || ""), 1000);
  const id = await addMessage(env, ctx, url, userId, sender, caption || `📎 ${f.filename}`, null, true, false, { key, ...f });
  return json({ ok: true, id });
}

/* ---------- Propuestas de horario ---------- */
const WORK = { from: 8 * 60, to: 22 * 60, days: [1, 2, 3, 4, 5], step: 60 };
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const fromMin = (x) => `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
// Horario fijo semanal ya ocupado (grupos abiertos, privadas de otros, huecos de tutoría)
async function weeklyBusy(env, excludeEnr) {
  const [g, e] = await env.DB.batch([
    env.DB.prepare(`SELECT slots FROM groups_ WHERE active = 1`),
    env.DB.prepare(`SELECT e.id, e.private_slots FROM enrollments e JOIN users u ON u.id = e.user_id WHERE u.active = 1 AND e.private_n > 0`)
  ]);
  const busy = [];
  g.results.forEach((r) => parseSlots(r.slots).forEach((x) => busy.push(x)));
  e.results.filter((r) => r.id !== excludeEnr).forEach((r) => parseSlots(r.private_slots).forEach((x) => busy.push(x)));
  (await getSettings(env)).tutor_slots.forEach((x) => busy.push(x));
  const until = (await env.DB.prepare(`SELECT value FROM settings WHERE key = 'mc_until'`).first())?.value;
  if (!until) busy.push({ d: MC_SCHEDULE.day, t: MC_SCHEDULE.time, m: MC_SCHEDULE.minutes });
  return busy;
}
async function weeklyFree(env, excludeEnr, minutes) {
  const busy = await weeklyBusy(env, excludeEnr);
  const out = [];
  for (const d of WORK.days) for (let t = WORK.from; t + minutes <= WORK.to; t += WORK.step) {
    const clash = busy.some((b) => b.d === d && t < toMin(b.t) + b.m && toMin(b.t) < t + minutes);
    if (!clash) out.push({ d, t: fromMin(t), m: minutes });
  }
  return out;
}
// Huecos para mover una clase concreta en los próximos 14 días
async function moveFree(env, userId, origToSkip, minutes, until = null) {
  const today = todayMadrid(), to = isoDay(Date.parse(today) + 14 * 864e5);
  const busy = (await loadSessions(env, null, today, to)).filter((x) => x.status !== "cancelled" && !(x.src === "e" && x.orig === origToSkip));
  const minMs = Date.now() + 24 * 3600e3, out = [];
  for (let day = today; day <= to; day = isoDay(Date.parse(day) + 864e5)) {
    const wd = new Date(day + "T00:00:00Z").getUTCDay() || 7;
    if (!WORK.days.includes(wd)) continue;
    for (let t = WORK.from; t + minutes <= WORK.to; t += WORK.step) {
      const local = `${day}T${fromMin(t)}`, ms = madridToUtc(local);
      if (ms < minMs || (until && ms >= until)) continue;
      if (busy.some((x) => ms < x.startMs + x.minutes * 6e4 && x.startMs < ms + minutes * 6e4)) continue;
      out.push({ start: local, startMs: ms });
    }
  }
  return out;
}
const DAYS_ES = ["", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"], DAYS_EN = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const slotsLabel = (slots, lang, tz) => tzSlots(slots, lang, tz);
const whenLabel = (local, lang, tz) => tzWhen(local, lang, tz);
function proposalText(p, lang, tz) {
  const d = JSON.parse(p.data);
  const en = lang === "en";
  if (p.kind === "weekly") return en ? `Proposed fixed schedule for private classes: ${slotsLabel(d.slots, "en", tz)}.` : `Propuesta de horario fijo para las privadas: ${slotsLabel(d.slots, "es", tz)}.`;
  if (p.kind === "move") return en ? `Proposed change: move the class on ${whenLabel(d.orig, "en", tz)} to ${whenLabel(d.new_start, "en", tz)}.` : `Propuesta de cambio: pasar la clase del ${whenLabel(d.orig, "es", tz)} al ${whenLabel(d.new_start, "es", tz)}.`;
  return en ? `Availability for a group: ${slotsLabel(d.slots, "en", tz)}.` : `Disponibilidad para el grupo: ${slotsLabel(d.slots, "es", tz)}.`;
}

/* ---------- Google Calendar: lanzar sincronizaciones en segundo plano ---------- */
// Títulos cortos de los eventos de Google (los lee tanto la profesora como el alumno)
const gTitle = (x) => {
  const first = (x.who || "").split(" ")[0];
  if (x.kind === "private") return `MINAMI · ${x.lang === "en" ? "Private class" : "Clase privada"} · ${first}`;
  const p = PROGRAMS.find((q) => q.id === x.program) || {};
  // Un grupo comparte un solo evento: en el idioma de sus alumnos, o en los dos si hay de ambos
  const ls = new Set(x.langs?.length ? x.langs : ["es"]);
  const name = [ls.has("es") ? langName(p, "es") : "", ls.has("en") ? langName(p, "en") : ""].filter(Boolean).join(" / ");
  return `MINAMI · ${name} ${p.level || ""}`.trim();
};
function gsync(ctx, env, url, sources) {
  const list = sources.filter((x) => x && x.ref);
  if (!list.length) return;
  ctx.waitUntil((async () => {
    try {
      for (const x of list) await syncSource(env, x.src, x.ref, url.origin, gTitle);
      await recordError(env, null);
    } catch (e) { console.error(e); await recordError(env, e); }
  })());
}
async function userSources(env, userId) {
  const { results } = await env.DB.prepare(`SELECT id, group_id, private_n FROM enrollments WHERE user_id = ?`).bind(userId).all();
  return results.flatMap((e) => [e.group_id ? { src: "g", ref: e.group_id } : null, e.private_n ? { src: "e", ref: e.id } : null]);
}

/* ---------- Stripe (webhook) ---------- */
// Precio mensual esperado de cada combinación, en céntimos (sale de CONFIG.prices de la web)
function expectedCents(program, n) {
  const p = PROGRAMS.find((x) => x.id === program);
  const base = program === "private" ? 0 : p ? CONFIG.prices[p.price] : null;
  const extra = n ? CONFIG.prices["priv" + n] : 0;
  if (base === null || base === undefined || extra === undefined) return null;
  return Math.round((base + extra) * 100);
}
// Descuento mensual del precio fundador en céntimos (0 si ese pack no lo tiene)
const founderCents = (n) => { const f = CONFIG.founder?.prices?.[n], p = CONFIG.prices["priv" + n]; return f && p > f ? Math.round((p - f) * 100) : 0; };
const FOUNDER_SEATS = Number(CONFIG.founder?.seats) || 0;
async function founderLeft(env) {
  if (!CONFIG.founder?.enabled) return 0;
  const r = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'founder_used'`).first();
  return Math.max(0, FOUNDER_SEATS - (Number(r?.value) || 0));
}
function parseRef(ref) {
  // Formato: <curso>_<privadas>_<idioma>, p. ej. "es-a1a2_4_en" o "private_8_es"
  const m = /^([a-z0-9-]+)_(0|4|8)_(es|en)$/.exec(ref || "");
  if (!m || !PROGRAM_IDS.includes(m[1])) return null;
  const n = Number(m[2]);
  if (m[1] === "private" && !n) return null;
  if (m[1].startsWith("ja-") && n) return null;
  return { program: m[1], n, lang: m[3] };
}
async function verifyStripe(req, secret) {
  const sig = req.headers.get("stripe-signature") || "";
  const raw = await req.text();
  let t = null; const v1 = [];
  for (const kv of sig.split(",")) { const [k, v] = kv.split("="); if (k === "t") t = v; if (k === "v1") v1.push(v); }
  if (!t || !v1.length || Math.abs(Date.now() / 1000 - Number(t)) > 300) return null;
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`${t}.${raw}`)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (!v1.some((x) => x.length === hex.length && safeEqual(enc.encode(x), enc.encode(hex)))) return null;
  try { return JSON.parse(raw); } catch { return null; }
}
const fmtDay = (sec) => sec ? new Date(sec * 1000).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Madrid" }) : "";
// Qué tiene una suscripción según los IDs de precio (CONFIG.stripePrices)
function comboFromItems(items) {
  if (!Array.isArray(items) || !items.length) return null;
  let program = null, n = 0;
  for (const it of items) {
    const m = CONFIG.stripePrices?.[it.price?.id];
    if (!m) return null;
    if (m.program) { if (program) return null; program = m.program; }
    if (m.pack) n += m.pack;
  }
  if (![0, 4, 8].includes(n)) return null;
  if (!program && !n) return null;
  if (program && program.startsWith("ja-") && n) return null;
  return { program: program || "private", n };
}
const comboText = (program, n) => program === "private" ? `${n} clases privadas/mes` : `${PROGRAMS.find((p) => p.id === program)?.level || program}${n ? ` + ${n} privadas/mes` : ""}`;

async function stripeWebhook(req, env, url, ctx) {
  if (!env.STRIPE_WEBHOOK_SECRET) return err(503, "stripe_disabled");
  const ev = await verifyStripe(req, env.STRIPE_WEBHOOK_SECRET);
  if (!ev) return err(400, "bad_signature");
  await ensureSchema(env.DB);
  const o = ev.data?.object || {};
  const later = (p) => ctx.waitUntil(p.catch((e) => console.error(e)));

  if (ev.type === "checkout.session.completed" && o.mode === "subscription" && o.subscription) {
    const email = str(o.customer_details?.email || o.customer_email, 200).toLowerCase();
    if (!validEmail(email)) return json({ ok: true, skipped: "no_email" });
    const dup = await env.DB.prepare(`SELECT id FROM enrollments WHERE stripe_sub = ?`).bind(o.subscription).first();
    if (dup) return json({ ok: true, duplicate: true });
    const ref = parseRef(o.client_reference_id);
    const amountOk = ref && o.amount_subtotal === expectedCents(ref.program, ref.n);
    const discountC = Math.max(0, Math.round(Number(o.total_details?.amount_discount) || 0)); // cupón aplicado al pagar
    const isFounder = ref?.program === "private" && discountC > 0 && discountC === founderCents(ref.n); // otros cupones no se guardan: pueden valer solo un mes
    const lang = ref ? ref.lang : (String(o.locale || "").startsWith("es") ? "es" : "en");
    let u = await env.DB.prepare(`SELECT * FROM users WHERE email = ?`).bind(email).first();
    if (u && u.role !== "student") return json({ ok: true, skipped: "not_student" });
    if (!u) {
      u = await env.DB.prepare(`INSERT INTO users (email, name, lang, stripe_customer, created_at) VALUES (?, ?, ?, ?, ?) RETURNING *`)
        .bind(email, str(o.customer_details?.name, 120) || email, lang, str(o.customer, 100), now()).first();
    } else {
      await env.DB.prepare(`UPDATE users SET active = 1, stripe_customer = ? WHERE id = ?`).bind(str(o.customer, 100), u.id).run();
    }
    if (amountOk) {
      await env.DB.prepare(`INSERT INTO enrollments (user_id, program, private_n, stripe_sub, discount_c, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
        .bind(u.id, ref.program, ref.n, o.subscription, isFounder ? discountC : 0, now()).run();
      if (isFounder) await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('founder_used', '1') ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)`).run();
    } else {
      // No sabemos con certeza qué ha comprado: se guarda la suscripción en una nota y la profesora lo revisa
      await env.DB.prepare(`UPDATE users SET notes = trim(coalesce(notes, '') || ' [Stripe ' || ? || ': revisar lo contratado]') WHERE id = ?`).bind(o.subscription, u.id).run();
    }
    // Lo que escribió en el formulario de reserva, si pasó por él
    const lead = await env.DB.prepare(`SELECT who, message FROM leads WHERE email = ? AND created_at > ? ORDER BY id DESC LIMIT 1`).bind(email, now() - 7 * 864e5).first();
    await env.DB.prepare(`UPDATE leads SET converted_at = ? WHERE email = ? AND converted_at IS NULL`).bind(now(), email).run();
    let invited = false;
    if (!u.pw) {
      const tok = await newInvite(env, u.id);
      const m = MAIL.invite(u.lang || lang, firstName(u), inviteUrl(url.origin, tok, u.lang || lang));
      invited = await sendMail(env, { to: email, name: u.name, ...m });
    }
    later(notifyTeacher(env, `Nueva matrícula: ${u.name}`, [
      `${u.name} (${email}) acaba de pagar en Stripe.`,
      amountOk ? `Lo contratado: ${comboText(ref.program, ref.n)}${discountC ? `, con ${isFounder ? "el precio fundador" : "un descuento"} (−${discountC / 100} €${isFounder ? "/mes" : ""})` : ""}. Ya está en su ficha; solo falta asignarle grupo${ref.n ? " y el horario de las privadas" : ""}.`
               : "No he podido saber con seguridad qué ha contratado (pagó sin pasar por el formulario de la web o el importe no coincide). Revísalo en Stripe y añádelo en su ficha.",
      isFounder && amountOk ? `Plazas de precio fundador que quedan: ${await founderLeft(env)} de ${FOUNDER_SEATS}.` : "",
      lead?.who === "child" ? "En el formulario indicó que las clases son para su hijo o hija: pon el nombre del niño o la niña en su ficha («Si es menor»)." : "",
      lead?.message ? `Su mensaje en el formulario: ${lead.message}` : "",
      invited ? "Le ha llegado por email su enlace para crear la contraseña." : u.pw ? "Ya tenía cuenta en el área de alumnos." : "No se ha podido enviar el email de acceso: genera el enlace desde su ficha y envíaselo."
    ].filter(Boolean), url.origin));
    return json({ ok: true });
  }

  if (ev.type === "customer.subscription.updated") {
    const was = ev.data?.previous_attributes || {};
    // Cambio de plan hecho en Stripe (curso distinto, añadir o quitar privadas)
    if (was.items) {
      const now_ = comboFromItems(o.items?.data);
      const before = comboFromItems(was.items?.data);
      const enr = await env.DB.prepare(`SELECT e.*, u.name, u.email FROM enrollments e JOIN users u ON u.id = e.user_id WHERE e.stripe_sub = ?`).bind(o.id).first();
      if (enr && now_ && (now_.program !== enr.program || now_.n !== enr.private_n)) {
        await logFirst(env);
        const grp = enr.group_id ? await env.DB.prepare(`SELECT program FROM groups_ WHERE id = ?`).bind(enr.group_id).first() : null;
        const keepGroup = now_.program !== "private" && grp && grp.program === now_.program;
        await env.DB.prepare(`UPDATE enrollments SET program = ?, private_n = ?, group_id = ?, private_slots = CASE WHEN ? = 0 THEN '[]' ELSE private_slots END WHERE id = ?`)
          .bind(now_.program, now_.n, keepGroup ? enr.group_id : null, now_.n, enr.id).run();
        gsync(ctx, env, url, [{ src: "e", ref: enr.id }, enr.group_id ? { src: "g", ref: enr.group_id } : null]);
        const todo = [];
        if (!keepGroup && now_.program !== "private") todo.push("asignarle grupo del curso nuevo");
        if (now_.n && !enr.private_n) todo.push("ponerle el horario de las privadas");
        later(notifyTeacher(env, `Cambio de plan: ${enr.name}`, [
          `La suscripción de ${enr.name} (${enr.email}) ha cambiado en Stripe.`,
          `Antes: ${comboText(enr.program, enr.private_n)}. Ahora: ${comboText(now_.program, now_.n)}. Ya está actualizado en su ficha.`,
          todo.length ? `Falta ${todo.join(" y ")}.` : "No hace falta hacer nada más."
        ], url.origin));
      } else if (!enr || !now_) {
        later(notifyTeacher(env, "Cambio de suscripción por revisar", [
          `Una suscripción ha cambiado en Stripe (${o.id})${enr ? ` de ${enr.name}` : ""}, pero no he podido saber qué tiene ahora.`,
          "Revísalo en Stripe y actualiza su ficha a mano. Si has creado un precio nuevo en Stripe, hay que añadir su ID a la web."
        ], url.origin));
      }
    }
    const enr = await env.DB.prepare(`SELECT e.id, e.ends_at, u.name, u.email FROM enrollments e JOIN users u ON u.id = e.user_id WHERE e.stripe_sub = ?`).bind(o.id).first();
    const end = o.cancel_at || o.current_period_end || o.items?.data?.[0]?.current_period_end;
    // Según la versión de la API, la baja llega como cancel_at_period_end o como cancel_at
    const nowCancelling = !!(o.cancel_at_period_end || o.cancel_at);
    const wasCancelling = ("cancel_at_period_end" in was ? was.cancel_at_period_end : o.cancel_at_period_end) || ("cancel_at" in was ? !!was.cancel_at : !!o.cancel_at);
    const changed = "cancel_at_period_end" in was || "cancel_at" in was;
    // Se guarda hasta cuándo tiene pagado, para que las clases dejen de salir a partir de ese momento (y se quita si anula la baja)
    const endsAt = nowCancelling && end ? end * 1000 : null;
    if (enr && (nowCancelling || changed) && endsAt !== enr.ends_at) {
      await logFirst(env);
      await env.DB.prepare(`UPDATE enrollments SET ends_at = ? WHERE id = ?`).bind(endsAt, enr.id).run();
      gsync(ctx, env, url, [{ src: "e", ref: enr.id }]);
    }
    if (enr && changed && nowCancelling && !wasCancelling) {
      later(notifyTeacher(env, `Baja solicitada: ${enr.name}`, [`${enr.name} (${enr.email}) ha cancelado su suscripción.`, `Sigue teniendo acceso hasta el ${fmtDay(end)}; ese día su cuenta se desactiva sola. Sus clases posteriores ya no aparecen en los calendarios.`], url.origin));
    }
    if (enr && changed && !nowCancelling && wasCancelling) {
      later(notifyTeacher(env, `Baja anulada: ${enr.name}`, [`${enr.name} (${enr.email}) ha anulado la cancelación. Su suscripción sigue activa.`], url.origin));
    }
    return json({ ok: true });
  }

  if (ev.type === "customer.subscription.deleted") {
    const enr = await env.DB.prepare(`SELECT e.id, e.user_id, e.group_id, u.name, u.email FROM enrollments e JOIN users u ON u.id = e.user_id WHERE e.stripe_sub = ?`).bind(o.id).first();
    if (!enr) {
      // Suscripción que no está enlazada a ninguna ficha (p. ej. un curso añadido a mano): se avisa para quitarlo a mano
      const who = o.customer ? await env.DB.prepare(`SELECT name, email FROM users WHERE stripe_customer = ?`).bind(str(o.customer, 100)).first() : null;
      later(notifyTeacher(env, `Suscripción terminada por revisar${who ? `: ${who.name}` : ""}`, [
        who ? `La suscripción de ${who.name} (${who.email}) ha terminado en Stripe, pero su curso se añadió a mano y no se quita solo.` : `Ha terminado en Stripe una suscripción (${o.id}) que no está enlazada a ningún alumno.`,
        who ? "Quítale el curso en su ficha o desactiva su cuenta." : "Mira en Stripe de quién es y, si tiene cuenta, quítale el curso en su ficha."
      ], url.origin));
      return json({ ok: true, skipped: "unknown_sub" });
    }
    await logFirst(env);
    const before = await userSources(env, enr.user_id);
    await env.DB.prepare(`DELETE FROM enrollments WHERE stripe_sub = ?`).bind(o.id).run();
    const left = await env.DB.prepare(`SELECT COUNT(*) AS n FROM enrollments WHERE user_id = ?`).bind(enr.user_id).first();
    if (!left.n) {
      await cancelFuture(env, ctx, url, enr.user_id, "teacher");
      await env.DB.batch([
        env.DB.prepare(`DELETE FROM invites WHERE user_id = ?`).bind(enr.user_id),
        env.DB.prepare(`UPDATE users SET active = 0 WHERE id = ?`).bind(enr.user_id),
        env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(enr.user_id)
      ]);
    }
    gsync(ctx, env, url, [...before, { src: "e", ref: enr.id }]);
    later(notifyTeacher(env, `Suscripción terminada: ${enr.name}`, [
      `La suscripción de ${enr.name} (${enr.email}) ha terminado.`,
      left.n ? "Le he quitado ese curso de su ficha; conserva lo demás que tiene contratado." : "Su cuenta del área de alumnos está desactivada. Sus entregas se conservan; si quieres borrarlo del todo, hazlo desde su ficha."
    ], url.origin));
    return json({ ok: true });
  }

  if (ev.type === "invoice.payment_failed") {
    const email = str(o.customer_email, 200);
    later(notifyTeacher(env, `Pago fallido: ${o.customer_name || email}`, [`Stripe no ha podido cobrar la cuota de ${o.customer_name || ""} (${email}).`, "Stripe reintentará el cobro y le avisará. Si al final no paga, la suscripción se cancelará y su cuenta se desactivará sola."], url.origin));
    return json({ ok: true });
  }

  return json({ ok: true, ignored: ev.type });
}

/* ---------- Rutas ---------- */
async function api(req, env, url, ctx) {
  const path = url.pathname.replace(/\/+$/, "");
  const m = req.method;
  const seg = path.split("/").slice(2); // tras /api

  // Suscripción de calendario: el enlace secreto hace de llave
  const calM = /^\/api\/cal\/([A-Za-z0-9_-]{20,})\.ics$/.exec(path);
  if (calM && m === "GET") { await ensureSchema(env.DB); return calendarFeed(env, url, calM[1]); }

  // Webhook de Stripe: va firmado y no viene de nuestra web
  if (path === "/api/stripe/webhook" && m === "POST") return stripeWebhook(req, env, url, ctx);

  // Protección CSRF: toda escritura debe venir de nuestra propia web
  if (m !== "GET" && m !== "HEAD") {
    const origin = req.headers.get("origin");
    if (!origin || origin !== url.origin) return err(403, "bad_origin");
  }

  await ensureSchema(env.DB);

  /* --- Públicas --- */
  if (path === "/api/status" && m === "GET") {
    const admin = await env.DB.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).first();
    return json({ needsSetup: !admin, setupEnabled: !!env.SETUP_KEY, mailEnabled: mailEnabled(env) });
  }

  if (path === "/api/setup" && m === "POST") {
    const b = await body(req);
    if (!env.SETUP_KEY) return err(403, "setup_disabled");
    const admin = await env.DB.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).first();
    if (admin) return err(403, "already_setup");
    if (str(b.key, 200) !== env.SETUP_KEY) return err(403, "bad_key");
    const email = str(b.email, 200).toLowerCase(), name = str(b.name, 120), password = typeof b.password === "string" ? b.password : "";
    if (!validEmail(email) || !name) return err(400, "invalid");
    if (password.length < 10) return err(400, "weak_password");
    const r = await env.DB.prepare(`INSERT INTO users (email, name, role, lang, pw, created_at) VALUES (?, ?, 'admin', 'es', ?, ?)
      ON CONFLICT(email) DO UPDATE SET role = 'admin', name = excluded.name, pw = excluded.pw, active = 1 RETURNING id`)
      .bind(email, name, await hashPassword(password), now()).first();
    return json({ ok: true }, 200, { "set-cookie": await startSession(env, r.id) });
  }

  // Reserva desde la web justo antes de ir al pago. No se avisa a Paula al momento:
  // si el pago se completa le llega «Nueva matrícula»; si no, a la hora le llega «Reserva sin terminar».
  // Grupos abiertos para la web pública: horario y plazas libres. Sin nombres de grupo ni enlaces de clase.
  if (path === "/api/public/masterclass" && m === "GET") {
    const list = (await mcUpcoming(env)).slice(0, 12).map((s) => ({ date: s.date, startMs: s.startMs, minutes: s.minutes, mc: s.mc, left: s.left, ...(s.own ? { own: s.own } : {}) }));
    return new Response(JSON.stringify({ sessions: list }), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=30" } });
  }
  if (path === "/api/masterclass" && m === "POST") {
    const b = await body(req);
    if (b.website) return json({ ok: true }); // campo trampa: solo lo rellenan los robots
    const email = str(b.email, 200).toLowerCase(), name = str(b.name, 120), lang = b.lang === "en" ? "en" : "es", tz = validTz(b.tz);
    if (!validEmail(email) || !name) return err(400, "invalid");
    const s = (await mcUpcoming(env)).find((x) => x.date === b.date);
    if (!s) return err(409, "not_available");
    const busy = await env.DB.prepare(`SELECT COUNT(*) AS n FROM mc_signups WHERE created_at > ?`).bind(now() - 10 * 60e3).first();
    if (busy.n > 30) return err(429, "too_many");
    if (await env.DB.prepare(`SELECT 1 FROM mc_signups WHERE date = ? AND email = ?`).bind(s.date, email).first()) return json({ ok: true, already: true });
    // La plaza se comprueba dentro de la propia inserción: dos personas a la vez no pueden pasar del máximo
    const r = await env.DB.prepare(`INSERT OR IGNORE INTO mc_signups (date, name, email, lang, tz, created_at) SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM mc_signups WHERE date = ?) < ?`)
      .bind(s.date, name, email, lang, tz, now(), s.date, s.seats).run();
    if (!r.meta.changes) return err(409, "full");
    const u = { name, email, lang, tz };
    ctx.waitUntil((async () => {
      await sendMail(env, { to: email, name, ...mcMail("saved", u, s, s.ev?.meet), button: mcButton(url.origin, lang) });
      const n = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM mc_signups WHERE date = ?`).bind(s.date).first()).n;
      await notifyTeacher(env, `Masterclass: se ha apuntado ${name}`, [`${name} (${email}) se ha apuntado a la masterclass del ${s.start.replace("T", " a las ")} (${s.t.scope}). Van ${n} de ${s.seats}.`, "Ya le ha llegado la confirmación. La lista está en el panel, en Calendario."], url.origin);
    })());
    return json({ ok: true });
  }
  // Plazas de precio fundador que quedan, sumando los dos packs. Se cuentan los pagos hechos con el descuento
  if (path === "/api/public/founder" && m === "GET") {
    return new Response(JSON.stringify({ left: await founderLeft(env) }), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=30" } });
  }
  if (path === "/api/public/groups" && m === "GET") {
    const { results } = await env.DB.prepare(
      `SELECT g.id, g.program, g.start_date, g.end_date, g.slots,
              (SELECT COUNT(*) FROM enrollments e JOIN users u ON u.id = e.user_id WHERE e.group_id = g.id AND u.active = 1) AS taken
       FROM groups_ g WHERE g.active = 1 AND g.listed = 1 AND (g.end_date IS NULL OR g.end_date >= ?) ORDER BY g.start_date IS NULL, g.start_date, g.id`).bind(todayMadrid()).all();
    const groups = results.map((g) => ({ id: g.id, program: g.program, start_date: g.start_date, slots: parseSlots(g.slots), seats: Math.max(0, GROUP_MAX - g.taken), max: GROUP_MAX }))
      .filter((g) => g.slots.length);
    return new Response(JSON.stringify({ groups }), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=120" } });
  }

  if (path === "/api/lead" && m === "POST") {
    const b = await body(req);
    const email = str(b.email, 200).toLowerCase(), name = str(b.name, 120);
    if (!validEmail(email) || !name || !PROGRAM_IDS.includes(b.program)) return err(400, "invalid");
    const busy = await env.DB.prepare(`SELECT COUNT(*) AS n FROM leads WHERE created_at > ?`).bind(now() - 10 * 60e3).first();
    if (busy.n > 40) return err(429, "too_many");
    const vals = [name, b.lang === "ja" ? "ja" : "es", b.site_lang === "en" ? "en" : "es", b.program, ["0", "4", "8"].includes(String(b.addon)) ? String(b.addon) : "0",
      ["me", "child"].includes(b.who) ? b.who : "", str(b.message, 2000)];
    // El mismo email que vuelve a intentarlo en las 2 últimas horas actualiza su reserva en vez de crear otra
    const prev = await env.DB.prepare(`SELECT id FROM leads WHERE email = ? AND notified_at IS NULL AND converted_at IS NULL AND created_at > ? ORDER BY id DESC LIMIT 1`).bind(email, now() - 2 * 3600e3).first();
    if (prev) await env.DB.prepare(`UPDATE leads SET name = ?, lang = ?, site_lang = ?, program = ?, addon = ?, who = ?, message = ?, created_at = ? WHERE id = ?`).bind(...vals, now(), prev.id).run();
    else await env.DB.prepare(`INSERT INTO leads (name, lang, site_lang, program, addon, who, message, email, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(...vals, email, now()).run();
    return json({ ok: true });
  }

  if (path === "/api/login" && m === "POST") {
    const b = await body(req);
    const email = str(b.email, 200).toLowerCase(), password = typeof b.password === "string" ? b.password.slice(0, 500) : "";
    const since = now() - 15 * 60e3;
    const fails = await env.DB.prepare(`SELECT COUNT(*) AS n FROM login_fails WHERE email = ? AND ts > ?`).bind(email, since).first();
    if (fails.n >= 5) return err(429, "too_many_attempts");
    const u = await env.DB.prepare(`SELECT * FROM users WHERE email = ?`).bind(email).first();
    const ok = await verifyPassword(password, u && u.active ? u.pw : null);
    if (!ok) {
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO login_fails (email, ts) VALUES (?, ?)`).bind(email, now()),
        env.DB.prepare(`DELETE FROM login_fails WHERE ts < ?`).bind(now() - 864e5)
      ]);
      return err(401, "bad_credentials");
    }
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM login_fails WHERE email = ?`).bind(email),
      env.DB.prepare(`DELETE FROM sessions WHERE expires_at < ?`).bind(now())
    ]);
    return json({ ok: true, user: publicUser(u) }, 200, { "set-cookie": await startSession(env, u.id) });
  }

  if (path === "/api/logout" && m === "POST") {
    const tok = readCookie(req, SESSION_COOKIE);
    if (tok) await env.DB.prepare(`DELETE FROM sessions WHERE token = ?`).bind(await sha256(tok)).run();
    return json({ ok: true }, 200, { "set-cookie": cookie(SESSION_COOKIE, "", 0) });
  }

  if (path === "/api/forgot" && m === "POST") {
    const b = await body(req);
    const email = str(b.email, 200).toLowerCase();
    if (!mailEnabled(env)) return err(503, "mail_disabled");
    if (!validEmail(email)) return err(400, "invalid");
    const key = "forgot:" + email;
    const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM login_fails WHERE email = ? AND ts > ?`).bind(key, now() - 3600e3).first();
    if (n.n < 3) {
      await env.DB.prepare(`INSERT INTO login_fails (email, ts) VALUES (?, ?)`).bind(key, now()).run();
      const u = await env.DB.prepare(`SELECT * FROM users WHERE email = ? AND active = 1`).bind(email).first();
      if (u) {
        const tok = await newInvite(env, u.id);
        const m2 = (u.pw ? MAIL.reset : MAIL.invite)(u.lang, firstName(u), inviteUrl(url.origin, tok, u.lang));
        ctx.waitUntil(sendMail(env, { to: u.email, name: u.name, ...m2 }));
      }
    }
    // Siempre la misma respuesta: no revela si el email tiene cuenta
    return json({ ok: true });
  }

  if (path === "/api/invite" && m === "GET") {
    const tok = url.searchParams.get("t") || "";
    const row = await env.DB.prepare(`SELECT u.name, u.email, u.lang, u.learner, u.pw IS NOT NULL AS has_pw, i.expires_at FROM invites i JOIN users u ON u.id = i.user_id WHERE i.token = ? AND u.active = 1`)
      .bind(await sha256(tok)).first();
    if (!row || row.expires_at < now()) return err(404, "invite_invalid");
    return json({ name: row.name, email: row.email, lang: row.lang, learner: row.learner || "", reset: !!row.has_pw });
  }

  if (path === "/api/activate" && m === "POST") {
    const b = await body(req);
    const password = typeof b.password === "string" ? b.password : "";
    if (password.length < 10 || password.length > 500) return err(400, "weak_password");
    const th = await sha256(str(b.token, 200));
    const row = await env.DB.prepare(`SELECT i.*, u.learner, u.consent_at FROM invites i JOIN users u ON u.id = i.user_id WHERE i.token = ? AND u.active = 1`).bind(th).first();
    if (!row || row.expires_at < now()) return err(404, "invite_invalid");
    // Cuenta de un menor: el padre, la madre o el tutor legal debe dar su consentimiento
    if (row.learner && !row.consent_at && b.consent !== true) return err(400, "consent_required");
    await env.DB.batch([
      env.DB.prepare(`UPDATE users SET pw = ?, consent_at = coalesce(consent_at, ?) WHERE id = ?`).bind(await hashPassword(password), row.learner ? now() : null, row.user_id),
      env.DB.prepare(`DELETE FROM invites WHERE user_id = ?`).bind(row.user_id),
      env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(row.user_id)
    ]);
    return json({ ok: true }, 200, { "set-cookie": await startSession(env, row.user_id) });
  }

  /* --- Con sesión --- */
  const user = await currentUser(req, env);
  if (!user) return err(401, "unauthorized");

  if (path === "/api/me" && m === "GET") return json({ user: publicUser(user) });

  if (path === "/api/google/callback" && m === "GET") {
    if (user.role !== "admin") return err(403, "forbidden");
    const r = await googleCallback(env, url.origin, url.searchParams);
    if (r === "ok") gsync(ctx, env, url, await allSources(env));
    return new Response(null, { status: 302, headers: { location: `/portal/admin/?google=${r}` } });
  }

  if (path === "/api/calendar" && m === "GET") return json({ url: calUrl(url.origin, await calToken(env, user.id)) });
  if (path === "/api/calendar/reset" && m === "POST") {
    await env.DB.prepare(`UPDATE users SET cal_token = NULL WHERE id = ?`).bind(user.id).run();
    return json({ url: calUrl(url.origin, await calToken(env, user.id)) });
  }

  if (path === "/api/me" && m === "PUT") {
    const b = await body(req);
    if (b.lang === "es" || b.lang === "en") await env.DB.prepare(`UPDATE users SET lang = ? WHERE id = ?`).bind(b.lang, user.id).run();
    if (typeof b.tz === "string" && b.tz.length < 64) {
      try { new Intl.DateTimeFormat("en", { timeZone: b.tz }); await env.DB.prepare(`UPDATE users SET tz = ? WHERE id = ?`).bind(b.tz, user.id).run(); } catch {}
    }
    if (b.newPassword !== undefined) {
      const full = await env.DB.prepare(`SELECT pw FROM users WHERE id = ?`).bind(user.id).first();
      if (!(await verifyPassword(String(b.password || ""), full.pw))) return err(401, "bad_credentials");
      if (String(b.newPassword).length < 10) return err(400, "weak_password");
      await env.DB.prepare(`UPDATE users SET pw = ? WHERE id = ?`).bind(await hashPassword(String(b.newPassword)), user.id).run();
      // Cierra la sesión en los demás dispositivos
      await env.DB.prepare(`DELETE FROM sessions WHERE user_id = ? AND token != ?`).bind(user.id, await sha256(readCookie(req, SESSION_COOKIE))).run();
    }
    return json({ ok: true });
  }

  /* --- Alumno --- */
  if (path === "/api/student" && m === "GET") {
    const s = scopeSql(user.id), sa = scopeSql(user.id, "a");
    const t = todayMadrid();
    // Todo en paralelo: un solo viaje a la base de datos para los datos y otro (a la vez) para las clases
    const [[enrR, matR, asgR, setR, notesR, tfR], sessions, history] = await Promise.all([
      env.DB.batch([
        enrQ(env, user.id),
        env.DB.prepare(`SELECT id, program, unit, title, kind, url, filename, size, created_at FROM materials WHERE ${s.sql} ORDER BY unit IS NULL, unit, id`).bind(...s.args),
        env.DB.prepare(
          `SELECT a.id, a.program, a.unit, a.title, a.instructions, a.due, a.created_at,
                  s.id AS sub_id, s.text AS sub_text, s.filename AS sub_filename, s.submitted_at,
                  s.feedback, s.fb_filename, s.corrected_at
           FROM assignments a LEFT JOIN submissions s ON s.assignment_id = a.id AND s.user_id = ?
           WHERE ${sa.sql} ORDER BY a.due IS NULL, a.due, a.id`).bind(user.id, ...sa.args),
        settingsQ(env),
        env.DB.prepare(`SELECT * FROM class_notes WHERE (src = 'e' AND ref IN (SELECT id FROM enrollments WHERE user_id = ?))
          OR (src = 'g' AND ref IN (SELECT group_id FROM enrollments WHERE user_id = ? AND group_id IS NOT NULL))
          OR (src = 'b' AND ref IN (SELECT id FROM bookings WHERE user_id = ?))
          OR EXISTS (SELECT 1 FROM class_log l WHERE l.user_id = ? AND l.src = class_notes.src AND l.ref = class_notes.ref AND l.orig = class_notes.orig)`).bind(user.id, user.id, user.id, user.id),
        env.DB.prepare(`SELECT id, assignment_id, filename, size FROM task_files WHERE assignment_id IN (SELECT id FROM assignments WHERE ${s.sql}) ORDER BY id`).bind(...s.args)
      ]),
      loadSessions(env, user.id, isoDay(Date.parse(t) - 864e5), isoDay(Date.parse(t) + 28 * 864e5)),
      loadHistory(env, user.id, Date.now() - HISTORY_DAYS * 864e5)
    ]);
    const enr = enrR.results, set = settingsMap(setR);
    const notes = new Map(notesR.results.map((n) => [noteKey(n), n]));
    const upcoming = upcomingOf(sessions, enr);
    const pick = (x) => ({ kind: x.kind, src: x.src, ref: x.ref, program: x.program, local: x.local, orig: x.orig, status: x.status, minutes: x.minutes, startMs: x.startMs, meet: x.meet || "" });
    return json({
      me: publicUser(user),
      booking_url: (await getSettings(env, set)).booking_url,
      googleInvites: googleStatusFrom(env, set).connected,
      upcoming: upcoming.map(pick),
      history: history.map((x) => { const n = notes.get(noteKey(x)); return { kind: x.kind, program: x.program, local: x.local, minutes: x.minutes, startMs: x.startMs,
        note: n ? { summary: n.summary || "", vocab: vocabLines(n.vocab), practice: n.practice || "" } : null }; }),
      historyDays: HISTORY_DAYS,
      enrollments: enr.map((e) => ({
        id: e.id, ends_on: endDay(e.ends_at), renewable: !!e.stripe_sub, discount: (e.discount_c || 0) / 100, program: e.program, private_n: e.private_n, private_meet: e.private_meet, current_unit: e.current_unit,
        // En los dos idiomas: el alumno puede cambiar de idioma sin recargar
        private_schedule_es: e.private_schedule || slotsText(parseSlots(e.private_slots), "es"), private_schedule_en: e.private_schedule || slotsText(parseSlots(e.private_slots), "en"),
        private_slots: parseSlots(e.private_slots),
        group: e.group_id ? { name: e.g_name, schedule_es: e.schedule_es || slotsText(parseSlots(e.g_slots), "es"), schedule_en: e.schedule_en || slotsText(parseSlots(e.g_slots), "en"), meet_url: e.meet_url, start_date: e.start_date, slots: parseSlots(e.g_slots) } : null
      })),
      materials: matR.results, assignments: withFiles(asgR.results, tfR.results)
    });
  }

  /* --- Chat (alumno) --- */
  if (path === "/api/chat" && m === "GET") {
    if (user.role !== "student") return err(403, "forbidden");
    return json({ ...(await readChat(env, ctx, user.id, Number(url.searchParams.get("after")) || 0, "student")), unread: 0 });
  }
  if (path === "/api/chat/unread" && m === "GET") {
    const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM messages WHERE user_id = ? AND sender != 'student' AND id > COALESCE((SELECT student_seen FROM chat_state WHERE user_id = ?), 0)`).bind(user.id, user.id).first();
    return json({ unread: r.n });
  }
  if (path === "/api/chat/file" && m === "POST") {
    if (user.role !== "student") return err(403, "forbidden");
    const recent = await env.DB.prepare(`SELECT COUNT(*) AS n FROM messages WHERE user_id = ? AND sender = 'student' AND file_key IS NOT NULL AND created_at > ?`).bind(user.id, now() - 3600e3).first();
    if (recent.n >= 30) return err(429, "too_many");
    return chatFile(req, env, ctx, url, user.id, "student");
  }
  if (path === "/api/chat" && m === "POST") {
    if (user.role !== "student") return err(403, "forbidden");
    const text = str((await body(req)).body, 4000);
    if (!text) return err(400, "invalid");
    const recent = await env.DB.prepare(`SELECT COUNT(*) AS n FROM messages WHERE user_id = ? AND sender = 'student' AND created_at > ?`).bind(user.id, now() - 60e3).first();
    if (recent.n >= 20) return err(429, "too_many");
    return json({ ok: true, id: await addMessage(env, ctx, url, user.id, "student", text) });
  }

  /* --- Propuestas de horario (alumno) --- */
  if (path === "/api/proposals" && m === "GET") {
    const [{ results }, uR] = await env.DB.batch([
      env.DB.prepare(`SELECT * FROM proposals WHERE user_id = ? AND status != 'cancelled' ORDER BY id DESC LIMIT 20`).bind(user.id),
      env.DB.prepare(`SELECT availability FROM users WHERE id = ?`).bind(user.id)
    ]);
    const u = uR.results[0];
    return json({ proposals: results.map((p) => ({ id: p.id, kind: p.kind, enrollment_id: p.enrollment_id, data: JSON.parse(p.data), note: p.note, status: p.status, reply: p.reply, created_at: p.created_at })),
      availability: parseSlots(u?.availability || "[]", MAX_AVAIL) });
  }
  if (path === "/api/proposals/options" && m === "GET") {
    const kind = url.searchParams.get("kind"), enrId = Number(url.searchParams.get("enr"));
    if (kind === "availability") {
      const out = [];
      for (const d of WORK.days) for (let t = WORK.from; t + 60 <= WORK.to; t += 60) out.push({ d, t: fromMin(t), m: 60 });
      return json({ options: out });
    }
    const enr = await env.DB.prepare(`SELECT * FROM enrollments WHERE id = ? AND user_id = ? AND private_n > 0`).bind(enrId, user.id).first();
    if (!enr) return err(404, "not_found");
    if (kind === "weekly") return json({ options: await weeklyFree(env, enr.id, 50), perWeek: enr.private_n / 4, current: parseSlots(enr.private_slots) });
    if (kind === "move") return json({ options: await moveFree(env, user.id, str(url.searchParams.get("orig"), 16), 50, enr.ends_at) });
    return err(400, "invalid");
  }
  if (path === "/api/proposals" && m === "POST") {
    const b = await body(req);
    const note = str(b.note, 1000);
    let enr = null, data, kind = b.kind;
    if (kind === "availability") {
      const slots = parseSlots(b.slots, MAX_AVAIL).filter((x) => WORK.days.includes(x.d));
      if (!slots.length) return err(400, "invalid");
      await env.DB.prepare(`UPDATE users SET availability = ? WHERE id = ?`).bind(JSON.stringify(slots), user.id).run();
      data = { slots };
    } else {
      enr = await env.DB.prepare(`SELECT * FROM enrollments WHERE id = ? AND user_id = ? AND private_n > 0`).bind(intOrNull(b.enrollment_id), user.id).first();
      if (!enr) return err(404, "not_found");
      if (kind === "weekly") {
        const want = parseSlots((b.slots || []).map((x) => ({ ...x, m: 50 })));
        if (want.length !== enr.private_n / 4) return err(400, "invalid_count");
        const free = await weeklyFree(env, enr.id, 50);
        if (!want.every((w) => free.some((f) => f.d === w.d && f.t === w.t))) return err(409, "slot_taken");
        data = { slots: want };
      } else if (kind === "move") {
        const orig = str(b.orig, 16), ns = str(b.new_start, 16);
        const mine = (await loadSessions(env, user.id, todayMadrid(), isoDay(Date.parse(todayMadrid()) + 28 * 864e5))).find((x) => x.src === "e" && x.ref === enr.id && x.orig === orig && x.status !== "cancelled");
        if (!mine) return err(404, "not_found");
        if (!(await moveFree(env, user.id, orig, 50, enr.ends_at)).some((x) => x.start === ns)) return err(409, "slot_taken");
        data = { orig, new_start: ns };
      } else return err(400, "invalid");
      // Una sola propuesta pendiente de cada tipo (la nueva sustituye a la anterior)
      await env.DB.prepare(`UPDATE proposals SET status = 'cancelled' WHERE user_id = ? AND enrollment_id = ? AND kind = ? AND status = 'pending' ${kind === "move" ? "AND json_extract(data, '$.orig') = ?" : ""}`)
        .bind(...[user.id, enr.id, kind, ...(kind === "move" ? [data.orig] : [])]).run();
    }
    const p = await env.DB.prepare(`INSERT INTO proposals (user_id, enrollment_id, kind, data, note, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`)
      .bind(user.id, enr ? enr.id : null, kind, JSON.stringify(data), note, kind === "availability" ? "info" : "pending", now()).first();
    const txt = proposalText(p, user.lang, user.tz) + (note ? ` ${note}` : ""), txtEs = proposalText(p, "es") + (note ? ` Nota: ${note}` : "");
    await addMessage(env, ctx, url, user.id, "system", txt, txtEs, false);
    if (kind !== "availability") ctx.waitUntil(notifyTeacher(env, `Propuesta de horario: ${user.learner || user.name}`, [`${user.name} propone un horario.`, txtEs, "Acéptala o recházala en el panel, pestaña Alumnos."], url.origin));
    return json({ ok: true, id: p.id });
  }
  if (seg[0] === "proposals" && seg[2] === "cancel" && m === "POST") {
    const r = await env.DB.prepare(`UPDATE proposals SET status = 'cancelled' WHERE id = ? AND user_id = ? AND status = 'pending'`).bind(Number(seg[1]), user.id).run();
    return r.meta.changes ? json({ ok: true }) : err(404, "not_found");
  }

  if (path === "/api/tutorias" && m === "GET") {
    const [today, to] = tutorRange();
    const [[setR, qR, mineR, usedR], sessions, until] = await Promise.all([
      env.DB.batch([
        settingsQ(env),
        env.DB.prepare(`SELECT COUNT(*) AS n FROM enrollments WHERE user_id = ? AND program != 'private'`).bind(user.id),
        env.DB.prepare(`SELECT id, start, minutes, meet FROM bookings WHERE user_id = ? AND status = 'booked' AND start >= ? ORDER BY start`).bind(user.id, today),
        env.DB.prepare(`SELECT substr(start, 1, 7) AS mo, COUNT(*) AS n FROM bookings WHERE user_id = ? AND status = 'booked' GROUP BY mo`).bind(user.id)
      ]),
      loadSessions(env, null, today, to),
      tutorUntil(env, user.id)
    ]);
    const st = await getSettings(env, settingsMap(setR));
    const quota = qR.results[0].n * TUTOR_PER_COURSE;
    return json({ enabled: st.tutor_slots.length > 0 && quota > 0, quota, used: Object.fromEntries(usedR.results.map((r) => [r.mo, r.n])), noticeHours: TUTOR_NOTICE_H,
      mine: mineR.results.map((b) => ({ ...b, startMs: madridToUtc(b.start), canCancel: madridToUtc(b.start) - Date.now() >= TUTOR_NOTICE_H * 3600e3 })),
      free: quota > 0 ? tutorFreeFrom(st, sessions).filter((x) => !until || x.startMs < until) : [] });
  }
  if (path === "/api/tutorias" && m === "POST") {
    const b = await body(req);
    const start = str(b.start, 16);
    const quota = await tutorQuota(env, user.id);
    if (!quota) return err(403, "no_tutorials");
    const until = await tutorUntil(env, user.id);
    const free = (await tutorFree(env)).filter((x) => !until || x.startMs < until);
    const slot = free.find((x) => x.start === start);
    if (!slot) return err(409, "slot_taken");
    const used = (await tutorUsed(env, user.id))[start.slice(0, 7)] || 0;
    if (used >= quota) return err(409, "quota_full");
    let id;
    try {
      id = (await env.DB.prepare(`INSERT INTO bookings (user_id, start, minutes, created_at) VALUES (?, ?, ?, ?) RETURNING id`).bind(user.id, start, slot.minutes, now()).first()).id;
    } catch { return err(409, "slot_taken"); }
    const google = (await googleStatus(env)).connected;
    ctx.waitUntil((async () => {
      let meet = "";
      if (google) {
        try {
          const ev = await createBookingEvent(env, { start, minutes: slot.minutes, email: user.email, title: `MINAMI · ${user.lang === "en" ? "Tutorial" : "Tutoría"} · ${(user.learner || user.name).split(" ")[0]}`, origin: url.origin });
          meet = ev.hangoutLink || "";
          await env.DB.prepare(`UPDATE bookings SET gcal_id = ?, meet = ? WHERE id = ?`).bind(ev.id, meet, id).run();
        } catch (e) { await recordError(env, e); }
      } else {
        await sendMail(env, { to: user.email, name: user.name, ...MAIL.tutoring(user.lang, firstName(user), "booked", start, "", user.tz), button: { label: user.lang === "en" ? "Open student area" : "Abrir el área de alumnos", url: portalUrl(url.origin, user.lang) } });
      }
      await notifyTeacher(env, `Tutoría reservada: ${user.learner || user.name}`, [`${user.name}${user.learner ? ` (${user.learner})` : ""} ha reservado una tutoría el ${start.replace("T", " a las ")} (hora de España).`, meet ? `Google Meet: ${meet}` : ""].filter(Boolean), url.origin);
    })());
    return json({ ok: true, id });
  }
  if (seg[0] === "tutorias" && seg[2] === "cancel" && m === "POST") {
    const bk = await env.DB.prepare(`SELECT * FROM bookings WHERE id = ? AND user_id = ? AND status = 'booked'`).bind(Number(seg[1]), user.id).first();
    if (!bk) return err(404, "not_found");
    if (madridToUtc(bk.start) - Date.now() < TUTOR_NOTICE_H * 3600e3) return err(409, "too_late");
    await cancelBooking(env, ctx, url, bk, "student");
    ctx.waitUntil(notifyTeacher(env, `Tutoría cancelada: ${user.learner || user.name}`, [`${user.name} ha cancelado su tutoría del ${bk.start.replace("T", " a las ")} (hora de España). Ese hueco vuelve a estar libre.`], url.origin));
    return json({ ok: true });
  }

  if (seg[0] === "assignments" && seg[2] === "submit" && m === "POST") {
    const a = await canSeeItem(env, "assignments", Number(seg[1]), user.id);
    if (!a) return err(404, "not_found");
    const prev = await env.DB.prepare(`SELECT id, corrected_at FROM submissions WHERE assignment_id = ? AND user_id = ?`).bind(a.id, user.id).first();
    if (prev && prev.corrected_at) return err(409, "already_corrected");
    const b = await body(req);
    const r = await env.DB.prepare(
      `INSERT INTO submissions (assignment_id, user_id, text, submitted_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(assignment_id, user_id) DO UPDATE SET text = excluded.text, submitted_at = excluded.submitted_at RETURNING id`
    ).bind(a.id, user.id, str(b.text, 20000), now()).first();
    if (!prev) ctx.waitUntil(notifyTeacher(env, `Nueva entrega: ${a.title}`, [`${user.name}${user.learner ? ` (${user.learner})` : ""} ha entregado «${a.title}».`], url.origin));
    return json({ ok: true, id: r.id });
  }

  if (seg[0] === "submissions" && seg[2] === "file" && m === "PUT") {
    const sub = await env.DB.prepare(`SELECT * FROM submissions WHERE id = ? AND user_id = ?`).bind(Number(seg[1]), user.id).first();
    if (!sub) return err(404, "not_found");
    if (sub.corrected_at) return err(409, "already_corrected");
    const f = await putFile(req, env, `s:${sub.id}`);
    if (f.error) return err(400, f.error);
    await env.DB.prepare(`UPDATE submissions SET filename = ?, mime = ?, size = ? WHERE id = ?`).bind(f.filename, f.mime, f.size, sub.id).run();
    return json({ ok: true });
  }

  if (seg[0] === "files" && m === "GET") {
    const id = Number(seg[2]);
    if (seg[1] === "chat") {
      const msg = await env.DB.prepare(`SELECT user_id, file_key, file_name, file_mime FROM messages WHERE id = ?`).bind(id).first();
      if (!msg || !msg.file_key || (user.role !== "admin" && msg.user_id !== user.id)) return err(404, "not_found");
      return sendFile(env, msg.file_key, msg.file_name, msg.file_mime);
    }
    if (seg[1] === "material") {
      const mat = user.role === "admin"
        ? await env.DB.prepare(`SELECT * FROM materials WHERE id = ?`).bind(id).first()
        : await canSeeItem(env, "materials", id, user.id);
      if (!mat || mat.kind !== "file") return err(404, "not_found");
      return sendFile(env, `m:${id}`, mat.filename, mat.mime);
    }
    if (seg[1] === "task") {
      const f = await env.DB.prepare(`SELECT * FROM task_files WHERE id = ?`).bind(id).first();
      if (!f || (user.role !== "admin" && !(await canSeeItem(env, "assignments", f.assignment_id, user.id)))) return err(404, "not_found");
      return sendFile(env, `t:${id}`, f.filename, f.mime);
    }
    if (seg[1] === "submission" || seg[1] === "feedback") {
      const sub = await env.DB.prepare(`SELECT * FROM submissions WHERE id = ?`).bind(id).first();
      if (!sub || (user.role !== "admin" && sub.user_id !== user.id)) return err(404, "not_found");
      return seg[1] === "submission"
        ? sendFile(env, `s:${id}`, sub.filename, sub.mime)
        : sendFile(env, `f:${id}`, sub.fb_filename, sub.fb_mime);
    }
    return err(404, "not_found");
  }

  /* --- Panel de Paula --- */
  if (seg[0] !== "admin") return err(404, "not_found");
  if (user.role !== "admin") return err(403, "forbidden");
  const R = seg.slice(1); // tras /api/admin
  const id = Number(R[1]);

  if (R[0] === "overview" && m === "GET") {
    const [users, groups, enr, counts, propR, unreadR, setR] = await env.DB.batch([
      env.DB.prepare(`SELECT id, email, name, learner, lang, tz, active, notes, consent_at, stripe_customer, availability, pw IS NOT NULL AS activated, created_at FROM users WHERE role = 'student' ORDER BY name COLLATE NOCASE`),
      env.DB.prepare(`SELECT * FROM groups_ ORDER BY active DESC, program, name`),
      env.DB.prepare(`SELECT * FROM enrollments ORDER BY id`),
      env.DB.prepare(`SELECT (SELECT COUNT(*) FROM submissions WHERE corrected_at IS NULL) AS pending`),
      env.DB.prepare(`SELECT p.*, u.name, u.learner FROM proposals p JOIN users u ON u.id = p.user_id WHERE p.status = 'pending' ORDER BY p.id`),
      env.DB.prepare(`SELECT COUNT(*) AS n FROM messages m2 WHERE m2.sender != 'teacher' AND m2.id > COALESCE((SELECT teacher_seen FROM chat_state WHERE user_id = m2.user_id), 0)`),
      settingsQ(env)
    ]);
    const set = settingsMap(setR);
    return json({ me: publicUser(user), students: users.results, groups: groups.results, enrollments: enr.results, pending: counts.results[0].pending,
      proposals: propR.results.map((p) => ({ id: p.id, user_id: p.user_id, name: p.learner || p.name, kind: p.kind, text: proposalText(p, "es"), note: p.note, created_at: p.created_at })),
      unreadChat: unreadR.results[0].n,
      settings: await getSettings(env, set), mailEnabled: mailEnabled(env), stripeEnabled: !!env.STRIPE_WEBHOOK_SECRET, google: googleStatusFrom(env, set) });
  }

  /* Chat (profesora) */
  if (R[0] === "chats" && m === "GET") {
    const { results } = await env.DB.prepare(`
      SELECT u.id AS user_id, u.name, u.learner, u.active,
        (SELECT body_es FROM messages WHERE user_id = u.id ORDER BY id DESC LIMIT 1) AS last_es,
        (SELECT body FROM messages WHERE user_id = u.id ORDER BY id DESC LIMIT 1) AS last_body,
        (SELECT sender FROM messages WHERE user_id = u.id ORDER BY id DESC LIMIT 1) AS last_sender,
        (SELECT MAX(created_at) FROM messages WHERE user_id = u.id) AS last_at,
        (SELECT COUNT(*) FROM messages m2 WHERE m2.user_id = u.id AND m2.sender != 'teacher' AND m2.id > COALESCE((SELECT teacher_seen FROM chat_state WHERE user_id = u.id), 0)) AS unread
      FROM users u WHERE u.role = 'student' ORDER BY last_at IS NULL, last_at DESC, u.name`).all();
    return json({ chats: results.map((r) => ({ ...r, last: r.last_es || r.last_body })) });
  }
  if (R[0] === "chat" && R[1]) {
    const uid = Number(R[1]);
    const uQ = env.DB.prepare(`SELECT id FROM users WHERE id = ? AND role = 'student'`).bind(uid).first();
    if (m === "GET") {
      const [u, r] = await Promise.all([uQ, readChat(env, ctx, uid, Number(url.searchParams.get("after")) || 0, "teacher")]);
      return u ? json(r) : err(404, "not_found");
    }
    if (!(await uQ)) return err(404, "not_found");
    if (m === "POST" && R[2] === "file") return chatFile(req, env, ctx, url, uid, "teacher");
    if (m === "POST") {
      const text = str((await body(req)).body, 4000);
      if (!text) return err(400, "invalid");
      return json({ ok: true, id: await addMessage(env, ctx, url, uid, "teacher", text) });
    }
  }

  /* Propuestas de horario: aceptar o rechazar */
  if (R[0] === "proposals" && R[1] && m === "POST") {
    const p = await env.DB.prepare(`SELECT p.*, u.name, u.email, u.lang, u.learner, u.tz FROM proposals p JOIN users u ON u.id = p.user_id WHERE p.id = ? AND p.status = 'pending'`).bind(id).first();
    if (!p) return err(404, "not_found");
    const b = await body(req), reply = str(b.reply, 1000), d = JSON.parse(p.data);
    const en = p.lang === "en";
    if (b.action === "accept") {
      const enr = await env.DB.prepare(`SELECT * FROM enrollments WHERE id = ?`).bind(p.enrollment_id).first();
      if (!enr) return err(404, "not_found");
      if (p.kind === "weekly") {
        await logFirst(env);
        const free = await weeklyFree(env, enr.id, 50);
        if (!d.slots.every((w) => free.some((f) => f.d === w.d && f.t === w.t))) return err(409, "slot_taken");
        const start = enr.private_start && enr.private_start > todayMadrid() ? enr.private_start : isoDay(Date.parse(todayMadrid()) + 864e5);
        await env.DB.prepare(`UPDATE enrollments SET private_slots = ?, private_start = ? WHERE id = ?`).bind(JSON.stringify(d.slots), start, enr.id).run();
        gsync(ctx, env, url, [{ src: "e", ref: enr.id }]);
      } else if (p.kind === "move") {
        if (!(await moveFree(env, p.user_id, d.orig, 50)).some((x) => x.start === d.new_start)) return err(409, "slot_taken");
        await env.DB.prepare(`INSERT INTO session_changes (src, ref_id, orig, status, new_start, created_at) VALUES ('e', ?, ?, 'moved', ?, ?)
          ON CONFLICT(src, ref_id, orig) DO UPDATE SET status = 'moved', new_start = excluded.new_start`).bind(enr.id, d.orig, d.new_start, now()).run();
        ctx.waitUntil(syncSessionChange(env, "e", enr.id, d.orig, "moved", d.new_start).catch((e) => recordError(env, e)));
      }
    } else if (b.action !== "reject") return err(400, "invalid");
    await env.DB.prepare(`UPDATE proposals SET status = ?, reply = ?, decided_at = ? WHERE id = ?`).bind(b.action === "accept" ? "accepted" : "rejected", reply, now(), id).run();
    const head = b.action === "accept" ? (en ? "Accepted: " : "Aceptada: ") : (en ? "Not possible: " : "No es posible: ");
    const msgTxt = head + proposalText(p, p.lang, p.tz) + (reply ? ` ${reply}` : "");
    const msgEs = (b.action === "accept" ? "Aceptada: " : "Rechazada: ") + proposalText(p, "es") + (reply ? ` ${reply}` : "");
    await addMessage(env, ctx, url, p.user_id, "system", msgTxt, msgEs, true, true);
    return json({ ok: true });
  }

  if (R[0] === "export" && m === "GET") {
    const cell = (v) => { let t = v === null || v === undefined ? "" : String(v); if (/^[=+\-@\t]/.test(t)) t = "'" + t; /* que Excel no lo tome por una fórmula */ return /[";\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const csv = (head, rows) => "\uFEFF" + [head, ...rows].map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n";
    const day = (ms) => ms ? new Date(ms).toISOString().slice(0, 10) : "";
    const prog = (id) => id === "private" ? "Clases privadas" : (PROGRAMS.find((p) => p.id === id)?.level || id);
    let name, out;
    if (R[1] === "alumnos") {
      const { results } = await env.DB.prepare(`SELECT u.*, e.program, e.private_n, e.current_unit, e.stripe_sub, g.name AS g_name
        FROM users u LEFT JOIN enrollments e ON e.user_id = u.id LEFT JOIN groups_ g ON g.id = e.group_id WHERE u.role = 'student' ORDER BY u.name, e.id`).all();
      name = "alumnos";
      out = csv(["Nombre", "Alumno menor", "Email", "Idioma", "Activo", "Cuenta activada", "Alta", "Curso", "Grupo", "Privadas/mes", "Unidad", "Stripe", "Notas"],
        results.map((r) => [r.name, r.learner, r.email, r.lang, r.active ? "sí" : "no", r.pw ? "sí" : "no", day(r.created_at), r.program ? prog(r.program) : "", r.g_name, r.private_n || "", r.current_unit, r.stripe_sub ? "sí" : "", r.notes]));
    } else if (R[1] === "entregas") {
      const { results } = await env.DB.prepare(`SELECT a.title, a.program, a.unit, a.due, u.name, u.email, s.text, s.filename, s.submitted_at, s.feedback, s.fb_filename, s.corrected_at
        FROM submissions s JOIN assignments a ON a.id = s.assignment_id JOIN users u ON u.id = s.user_id ORDER BY a.created_at, u.name`).all();
      name = "entregas";
      out = csv(["Tarea", "Curso", "Unidad", "Fecha límite", "Alumno", "Email", "Respuesta", "Archivo", "Entregada", "Corrección", "Archivo corregido", "Corregida"],
        results.map((r) => [r.title, prog(r.program), r.unit, r.due, r.name, r.email, r.text, r.filename, day(r.submitted_at), r.feedback, r.fb_filename, day(r.corrected_at)]));
    } else if (R[1] === "grupos") {
      const { results } = await env.DB.prepare(`SELECT g.*, (SELECT COUNT(*) FROM enrollments e WHERE e.group_id = g.id) AS n FROM groups_ g ORDER BY g.program, g.name`).all();
      name = "grupos";
      out = csv(["Grupo", "Curso", "Horario", "Inicio", "Fin", "Meet", "Alumnos", "Abierto"],
        results.map((g) => [g.name, prog(g.program), g.schedule_es || slotsText(parseSlots(g.slots), "es"), g.start_date, g.end_date, g.meet_url, g.n, g.active ? "sí" : "no"]));
    } else return err(404, "not_found");
    return new Response(out, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="minami-${name}-${todayMadrid()}.csv"`, "cache-control": "no-store" } });
  }

  if (R[0] === "google") {
    if (R[1] === "connect" && m === "POST") {
      if (!googleConfigured(env)) return err(503, "google_not_configured");
      return json({ url: await googleConnectUrl(env, url.origin) });
    }
    if (R[1] === "disconnect" && m === "POST") { await googleDisconnect(env); return json({ ok: true }); }
    if (R[1] === "sources" && m === "GET") return json({ sources: await allSources(env) });
    if (R[1] === "sync" && m === "POST") {
      const b = await body(req);
      try { await syncSource(env, b.src === "e" ? "e" : "g", intOrNull(b.ref), url.origin, gTitle); await recordError(env, null); return json({ ok: true }); }
      catch (e) { await recordError(env, e); return err(502, "google_error"); }
    }
  }

  if (R[0] === "settings" && m === "PUT") {
    const b = await body(req);
    const booking = str(b.booking_url, 500), notify = str(b.notify_email, 200).toLowerCase();
    const tslots = JSON.stringify(parseSlots(b.tutor_slots, MAX_TUTOR_SLOTS).map((x) => ({ ...x, m: 30 })));
    if (booking && !validUrl(booking)) return err(400, "invalid_url");
    if (notify && !validEmail(notify)) return err(400, "invalid");
    const alertE = str(b.alert_email, 200).toLowerCase();
    if (alertE && !validEmail(alertE)) return err(400, "invalid");
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('alert_email', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(alertE),
      env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('booking_url', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(booking),
      env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('notify_email', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(notify),
      env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('tutor_slots', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(tslots)
    ]);
    return json({ ok: true });
  }

  /* Alumnos */
  if (R[0] === "students" && !R[1] && m === "POST") {
    const b = await body(req);
    const email = str(b.email, 200).toLowerCase(), name = str(b.name, 120);
    if (!validEmail(email) || !name) return err(400, "invalid");
    const exists = await env.DB.prepare(`SELECT id FROM users WHERE email = ?`).bind(email).first();
    if (exists) return err(409, "email_exists");
    const lang = b.lang === "en" ? "en" : "es";
    const u = await env.DB.prepare(`INSERT INTO users (email, name, learner, lang, notes, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING *`)
      .bind(email, name, str(b.learner, 120) || null, lang, str(b.notes, 2000), now()).first();
    const tok = await newInvite(env, u.id);
    const sent = b.send ? await sendMail(env, { to: email, name, ...MAIL.invite(lang, firstName(u), inviteUrl(url.origin, tok, lang)) }) : false;
    return json({ ok: true, id: u.id, invite: tok, sent });
  }
  if (R[0] === "students" && R[1] && !R[2] && m === "PUT") {
    const b = await body(req);
    const email = str(b.email, 200).toLowerCase(), name = str(b.name, 120);
    if (!validEmail(email) || !name) return err(400, "invalid");
    const clash = await env.DB.prepare(`SELECT id FROM users WHERE email = ? AND id != ?`).bind(email, id).first();
    if (clash) return err(409, "email_exists");
    const active = b.active === false ? 0 : 1;
    if (!active) await logFirst(env);
    const stmts = [env.DB.prepare(`UPDATE users SET email = ?, name = ?, learner = ?, lang = ?, notes = ?, active = ? WHERE id = ? AND role = 'student'`)
      .bind(email, name, str(b.learner, 120) || null, b.lang === "en" ? "en" : "es", str(b.notes, 2000), active, id)];
    if (!active) stmts.push(env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(id), env.DB.prepare(`DELETE FROM invites WHERE user_id = ?`).bind(id));
    await env.DB.batch(stmts);
    gsync(ctx, env, url, await userSources(env, id));
    return json({ ok: true });
  }
  if (R[0] === "students" && R[1] && R[2] === "history" && m === "GET") {
    const history = await loadHistory(env, id, Date.now() - HISTORY_DAYS * 864e5);
    return json({ days: HISTORY_DAYS, history: history.map((x) => ({ kind: x.kind, local: x.local, minutes: x.minutes })) });
  }
  if (R[0] === "students" && R[1] && R[2] === "invite" && m === "POST") {
    const u = await env.DB.prepare(`SELECT * FROM users WHERE id = ? AND role = 'student'`).bind(id).first();
    if (!u) return err(404, "not_found");
    const tok = await newInvite(env, id), b = await body(req);
    const sent = b.send ? await sendMail(env, { to: u.email, name: u.name, ...(u.pw ? MAIL.reset : MAIL.invite)(u.lang, firstName(u), inviteUrl(url.origin, tok, u.lang)) }) : false;
    return json({ ok: true, invite: tok, sent });
  }
  if (R[0] === "students" && R[1] && !R[2] && m === "DELETE") {
    const srcBefore = await userSources(env, id);
    await cancelFuture(env, ctx, url, id, "teacher");
    await dropTaskFiles(env, "assignment_id IN (SELECT id FROM assignments WHERE user_id = ?)", id);
    const { results: subs } = await env.DB.prepare(`SELECT id FROM submissions WHERE user_id = ?`).bind(id).all();
    const { results: mats } = await env.DB.prepare(`SELECT id FROM materials WHERE user_id = ? AND kind = 'file'`).bind(id).all();
    const { results: cfiles } = await env.DB.prepare(`SELECT file_key FROM messages WHERE user_id = ? AND file_key IS NOT NULL`).bind(id).all();
    await Promise.all([
      ...subs.flatMap((s) => [env.FILES.delete(`s:${s.id}`), env.FILES.delete(`f:${s.id}`)]),
      ...mats.map((x) => env.FILES.delete(`m:${x.id}`)),
      ...cfiles.map((x) => env.FILES.delete(x.file_key))
    ]);
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM submissions WHERE user_id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM class_notes WHERE (src = 'e' AND ref IN (SELECT id FROM enrollments WHERE user_id = ?)) OR (src = 'b' AND ref IN (SELECT id FROM bookings WHERE user_id = ?))
        OR (src != 'g' AND EXISTS (SELECT 1 FROM class_log l WHERE l.user_id = ? AND l.src = class_notes.src AND l.ref = class_notes.ref))`).bind(id, id, id),
      env.DB.prepare(`DELETE FROM session_changes WHERE src = 'e' AND ref_id IN (SELECT id FROM enrollments WHERE user_id = ?)`).bind(id),
      env.DB.prepare(`DELETE FROM class_log WHERE user_id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM bookings WHERE user_id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM reminders WHERE user_id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM leads WHERE email = (SELECT email FROM users WHERE id = ?)`).bind(id),
      env.DB.prepare(`DELETE FROM mc_signups WHERE email = (SELECT email FROM users WHERE id = ?)`).bind(id),
      env.DB.prepare(`DELETE FROM materials WHERE user_id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM assignments WHERE user_id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM enrollments WHERE user_id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM invites WHERE user_id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM messages WHERE user_id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM chat_state WHERE user_id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM proposals WHERE user_id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM users WHERE id = ? AND role = 'student'`).bind(id)
    ]);
    gsync(ctx, env, url, srcBefore);
    return json({ ok: true });
  }

  /* Matrículas (lo que tiene contratado) */
  if (["enrollments", "groups"].includes(R[0]) && (m === "PUT" || m === "DELETE")) await logFirst(env);
  if (R[0] === "enrollments") {
    if (m === "DELETE" && R[1]) {
      const old = await env.DB.prepare(`SELECT group_id FROM enrollments WHERE id = ?`).bind(id).first();
      await env.DB.prepare(`DELETE FROM enrollments WHERE id = ?`).bind(id).run();
      gsync(ctx, env, url, [{ src: "e", ref: id }, old?.group_id ? { src: "g", ref: old.group_id } : null]);
      return json({ ok: true });
    }
    if ((m === "POST" && !R[1]) || (m === "PUT" && R[1])) {
      const b = await body(req);
      if (!PROGRAM_IDS.includes(b.program)) return err(400, "invalid");
      const oldEnr = R[1] ? await env.DB.prepare(`SELECT group_id, ends_at, private_n, discount_c FROM enrollments WHERE id = ?`).bind(id).first() : null;
      const privateN = [0, 4, 8].includes(Number(b.private_n)) ? Number(b.private_n) : 0;
      if (b.program === "private" && !privateN) return err(400, "invalid");
      const meet = str(b.private_meet, 500);
      if (meet && !validUrl(meet)) return err(400, "invalid_url");
      const unit = intOrNull(b.current_unit);
      const pstart = /^\d{4}-\d{2}-\d{2}$/.test(b.private_start || "") ? b.private_start : null;
      const vals = [b.program, intOrNull(b.group_id), privateN, str(b.private_schedule, 500), meet, unit && unit > 0 && unit < 100 ? unit : null,
        privateN ? JSON.stringify(parseSlots(b.private_slots)) : "[]", pstart];
      // Último día con clases. Si no se ha tocado, se conserva la hora exacta que dio Stripe
      let endsAt = oldEnr?.ends_at || null;
      if (b.ends_on !== undefined) {
        const day = /^\d{4}-\d{2}-\d{2}$/.test(b.ends_on || "") ? b.ends_on : null;
        if (day !== (endDay(endsAt))) endsAt = day ? madridToUtc(isoDay(Date.parse(day) + 864e5) + "T00:00") : null;
      }
      // Precio fundador: si ya tenía un descuento de Stripe y el pack no cambia, se respeta el importe
      let disc = oldEnr?.discount_c || 0;
      if (b.founder !== undefined) disc = b.founder ? (disc && oldEnr.private_n === privateN ? disc : founderCents(privateN)) : 0;
      if (b.program !== "private") disc = 0; // las privadas sumadas a un curso no llevan descuento
      if (m === "POST") {
        const u = await env.DB.prepare(`SELECT id FROM users WHERE id = ? AND role = 'student'`).bind(intOrNull(b.user_id)).first();
        if (!u) return err(400, "invalid");
        const r = await env.DB.prepare(`INSERT INTO enrollments (program, group_id, private_n, private_schedule, private_meet, current_unit, private_slots, private_start, ends_at, discount_c, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
          .bind(...vals, endsAt, disc, u.id, now()).first();
        gsync(ctx, env, url, [{ src: "e", ref: r.id }, vals[1] ? { src: "g", ref: vals[1] } : null]);
      } else {
        await env.DB.prepare(`UPDATE enrollments SET program = ?, group_id = ?, private_n = ?, private_schedule = ?, private_meet = ?, current_unit = ?, private_slots = ?, private_start = ?, ends_at = ?, discount_c = ? WHERE id = ?`)
          .bind(...vals, endsAt, disc, id).run();
        gsync(ctx, env, url, [{ src: "e", ref: id }, vals[1] ? { src: "g", ref: vals[1] } : null,
          oldEnr?.group_id && oldEnr.group_id !== vals[1] ? { src: "g", ref: oldEnr.group_id } : null]);
      }
      return json({ ok: true });
    }
  }

  /* Grupos */
  if (R[0] === "groups") {
    if (m === "DELETE" && R[1]) {
      await env.DB.batch([
        env.DB.prepare(`UPDATE enrollments SET group_id = NULL WHERE group_id = ?`).bind(id),
        env.DB.prepare(`DELETE FROM groups_ WHERE id = ?`).bind(id)
      ]);
      gsync(ctx, env, url, [{ src: "g", ref: id }]);
      return json({ ok: true });
    }
    if ((m === "POST" && !R[1]) || (m === "PUT" && R[1])) {
      const b = await body(req);
      const name = str(b.name, 120), meet = str(b.meet_url, 500);
      if (!name || !PROGRAM_IDS.includes(b.program) || b.program === "private") return err(400, "invalid");
      if (meet && !validUrl(meet)) return err(400, "invalid_url");
      const day = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : null;
      const vals = [name, b.program, str(b.schedule_es, 500), str(b.schedule_en, 500), meet, day(b.start_date), b.active === false ? 0 : 1, JSON.stringify(parseSlots(b.slots)), day(b.end_date), b.listed === false ? 0 : 1];
      let gid = id;
      if (m === "POST") gid = (await env.DB.prepare(`INSERT INTO groups_ (name, program, schedule_es, schedule_en, meet_url, start_date, active, slots, end_date, listed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`).bind(...vals).first()).id;
      else await env.DB.prepare(`UPDATE groups_ SET name = ?, program = ?, schedule_es = ?, schedule_en = ?, meet_url = ?, start_date = ?, active = ?, slots = ?, end_date = ?, listed = ? WHERE id = ?`).bind(...vals, id).run();
      gsync(ctx, env, url, [{ src: "g", ref: gid }]);
      return json({ ok: true });
    }
  }

  /* Calendario: sesiones y cambios sueltos */
  if (R[0] === "sessions" && m === "GET") {
    const t = todayMadrid();
    const from = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("from") || "") ? url.searchParams.get("from") : t;
    const to = isoDay(Date.parse(from) + 42 * 864e5);
    const rFrom = isoDay(Date.parse(t) - 7 * 864e5);
    const [list, tok, recentAll, live, notesR, suR, mcUp, ownT, mcUntil] = await Promise.all([loadSessions(env, null, from, to), calToken(env, user.id), loadHistory(env, null, Date.now() - 7 * 864e5), loadSessions(env, null, isoDay(Date.parse(t) - 864e5), t),
      env.DB.prepare(`SELECT * FROM class_notes WHERE orig >= ? AND orig <= ?`).bind(from < rFrom ? from : rFrom, to + "T23:59").all(),
      env.DB.prepare(`SELECT id, date, name, email, lang, tz FROM mc_signups ORDER BY id`).all(), mcUpcoming(env), env.DB.prepare(`SELECT topic FROM mc_events WHERE topic LIKE '{%' ORDER BY start DESC`).all(),
      env.DB.prepare(`SELECT value FROM settings WHERE key = 'mc_until'`).first()]);
    const notes = new Map(notesR.results.map((n) => [noteKey(n), n]));
    const mcRow = (s) => ({ id: s.date, start: s.start, startMs: s.startMs, minutes: s.minutes, seats: s.seats, topic: s.own ? "own" : s.mc, title: s.t.title.es, scope: s.t.scope, own: s.own, extra: !!s.ev?.extra, meet: s.ev?.meet || "",
      people: suR.results.filter((p) => p.date === s.date).map(({ id, name, email, lang, tz }) => ({ id, name, email, lang, tz })) });
    const owns = new Map();
    for (const o of ownT.results) { try { const t = JSON.parse(o.topic); if (!owns.has(t.title.es)) owns.set(t.title.es, t); } catch {} }
    const pick = (x) => {
      const n = notes.get(noteKey(x));
      return { src: x.src, ref: x.ref, orig: x.orig, local: x.local, status: x.status, minutes: x.minutes, kind: x.kind, program: x.program, startMs: x.startMs,
        title: x.title || sessionTitle(x, "es", true), meet: x.meet || "", ...(x.kind === "masterclass" ? { mc: mcRow(x.mcs) } : {}),
        note: n ? { summary: n.summary || "", vocab: n.vocab || "", practice: n.practice || "", mailed_at: n.mailed_at } : null };
    };
    // También la clase que está en marcha, para poder ir escribiendo el resumen
    const inClass = live.filter((x) => x.kind !== "masterclass" && x.status !== "cancelled" && x.startMs <= Date.now() && !ended(x, Date.now()));
    const recent = [...inClass.reverse(), ...recentAll].map(pick);
    return json({ from, to, calendar: calUrl(url.origin, tok), recent, sessions: list.map(pick),
      masterclass: { list: mcUp.map(mcRow), topics: MASTERCLASS.map((t) => ({ id: t.id, scope: t.scope, title: t.title.es })), own: [...owns.values()].slice(0, 20), auto: !mcUntil?.value, seats: MC_SCHEDULE.seats, minutes: MC_SCHEDULE.minutes } });
  }
  /* Masterclass: añadir, cambiar, eliminar, quitar a alguien y activar o parar las automáticas */
  if (R[0] === "masterclass") {
    const key = R[1] ? decodeURIComponent(R[1]) : "";
    if (key === "auto" && m === "POST") {
      const b = await body(req);
      // Al pararlas, las que ya están publicadas se quedan: puede haber gente apuntada
      if (b.on) await env.DB.prepare(`DELETE FROM settings WHERE key = 'mc_until'`).run();
      else await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('mc_until', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(isoDay(Date.parse(todayMadrid()) + MC_DAYS * 864e5)).run();
      return json({ ok: true });
    }
    // Se busca también más allá de lo publicado: en el calendario se ven las automáticas de los meses siguientes
    const cur = key ? (await mcAll(env, todayMadrid(), isoDay(Date.parse(todayMadrid()) + 730 * 864e5))).find((x) => x.date === key) : null;
    if (key && !cur) return err(404, "not_found");
    if (m === "DELETE" && R[2] === "people") {
      await env.DB.prepare(`DELETE FROM mc_signups WHERE id = ? AND date = ?`).bind(intOrNull(R[3]), key).run();
      return json({ ok: true });
    }
    if (m === "DELETE" && cur) {
      await env.DB.prepare(`INSERT INTO mc_events (date, start, status) VALUES (?, ?, 'cancelled') ON CONFLICT(date) DO UPDATE SET status = 'cancelled'`).bind(cur.date, cur.start).run();
      ctx.waitUntil((async () => {
        if (cur.ev?.gcal_id) { try { await deleteBookingEvent(env, cur.ev.gcal_id); } catch (e) { await recordError(env, e); } }
        await mcNotices(env, url.origin);
      })());
      return json({ ok: true });
    }
    if (m === "POST" || (m === "PUT" && cur)) {
      const b = await body(req), start = str(b.start, 16), minutes = intOrNull(b.minutes), seats = intOrNull(b.seats);
      if (!/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(start) || isNaN(Date.parse(start + ":00Z")) || new Date(start + ":00Z").toISOString().slice(0, 16) !== start) return err(400, "mc_date");
      const ms = madridToUtc(start), endMin = Number(start.slice(11, 13)) * 60 + Number(start.slice(14)) + minutes;
      if (ms - Date.now() <= MC_CLOSE || ms - Date.now() > 365 * 864e5) return err(400, "mc_date");
      if (!(minutes >= 15 && minutes <= 180) || endMin > 1439) return err(400, "mc_minutes");
      if (!(seats >= 1 && seats <= 30) || seats < (cur?.n || 0)) return err(400, "mc_seats");
      let topic = null;
      if (typeof b.topic === "string") topic = MASTERCLASS.some((t) => t.id === b.topic) ? b.topic : null;
      else if (b.topic) {
        const o = b.topic, L = o.lang === "ja" ? "ja" : "es", es = str(o.title?.es, 120), tk = str(o.take?.es, 300);
        if (es) topic = JSON.stringify({ lang: L, scope: str(o.scope, 20) || (L === "ja" ? "Japonés" : "Español"), title: { es, en: str(o.title?.en, 120) || es }, take: { es: tk, en: str(o.take?.en, 300) || tk }, taught: { es: "", en: "" } });
      }
      if (!topic) return err(400, "mc_topic");
      if (!b.force) {
        const clash = (await loadSessions(env, null, start.slice(0, 10), start.slice(0, 10))).find((x) => x.status !== "cancelled" && !(cur && x.kind === "masterclass" && x.date === cur.date) && x.startMs < ms + minutes * 6e4 && ms < x.startMs + x.minutes * 6e4);
        if (clash) return json({ error: "clash", title: clash.title || sessionTitle(clash, "es", true), at: clash.local.slice(11) }, 409);
      }
      const date = cur ? cur.date : `x${start.slice(0, 10)}-${crypto.randomUUID().slice(0, 8)}`;
      const oldTitle = cur?.t.title.es, newTitle = topic.startsWith("{") ? JSON.parse(topic).title.es : mcTopic(topic).title.es;
      const moved = cur && cur.n && (cur.start !== start || oldTitle !== newTitle) ? cur.start : null;
      await env.DB.prepare(`INSERT INTO mc_events (date, start, custom, extra, minutes, seats, topic, moved_from) VALUES (?, ?, 1, ?, ?, ?, ?, ?)
        ON CONFLICT(date) DO UPDATE SET start = excluded.start, custom = 1, minutes = excluded.minutes, seats = excluded.seats, topic = excluded.topic, moved_from = COALESCE(moved_from, excluded.moved_from)`)
        .bind(date, start, cur ? (cur.ev?.extra || 0) : 1, minutes, seats, topic, moved).run();
      ctx.waitUntil((async () => {
        try {
          if ((await googleStatus(env)).connected) await mcSync(env, (await mcAll(env, start.slice(0, 10), start.slice(0, 10))).find((x) => x.date === date), url.origin);
        } catch (e) { await recordError(env, e); }
        await mcNotices(env, url.origin);
      })());
      return json({ ok: true, notified: moved ? cur.n : 0 });
    }
  }
  if (R[0] === "notes" && m === "POST") {
    const b = await body(req);
    const src = ["g", "e", "b"].includes(b.src) ? b.src : null, ref = intOrNull(b.ref), orig = str(b.orig, 16);
    if (!src || !ref || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(orig)) return err(400, "invalid");
    const n = { summary: str(b.summary, 4000), vocab: str(b.vocab, 4000), practice: str(b.practice, 2000) };
    if (!n.summary && !n.vocab && !n.practice) {
      await env.DB.prepare(`DELETE FROM class_notes WHERE src = ? AND ref = ? AND orig = ?`).bind(src, ref, orig).run();
      return json({ ok: true, deleted: true });
    }
    await env.DB.prepare(`INSERT INTO class_notes (src, ref, orig, summary, vocab, practice, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(src, ref, orig) DO UPDATE SET summary = excluded.summary, vocab = excluded.vocab, practice = excluded.practice, updated_at = excluded.updated_at`)
      .bind(src, ref, orig, n.summary, n.vocab, n.practice, now(), now()).run();
    let sent = 0;
    if (b.notify && mailEnabled(env)) {
      const users = await classRecipients(env, src, ref, orig);
      // Si la clase se movió, en el email va la hora a la que se dio de verdad
      const ch = await env.DB.prepare(`SELECT new_start FROM session_changes WHERE src = ? AND ref_id = ? AND orig = ? AND status = 'moved'`).bind(src, ref, orig).first();
      const local = ch?.new_start || orig;
      ctx.waitUntil(Promise.all(users.map((u) => sendMail(env, { to: u.email, name: u.name, ...MAIL.note(u.lang, firstName(u), tzWhen(local, u.lang, u.tz), n, u.learner),
        button: { label: u.lang === "en" ? "Open student area" : "Abrir el área de alumnos", url: portalUrl(url.origin, u.lang) + "#clases" } }))));
      sent = users.length;
      await env.DB.prepare(`UPDATE class_notes SET mailed_at = ? WHERE src = ? AND ref = ? AND orig = ?`).bind(now(), src, ref, orig).run();
    }
    return json({ ok: true, sent });
  }
  if (R[0] === "sessions" && m === "POST") {
    const b = await body(req);
    if (b.src === "b") {
      if (b.action !== "cancel") return err(400, "invalid");
      const bk = await env.DB.prepare(`SELECT b.*, u.email, u.name, u.lang, u.tz FROM bookings b JOIN users u ON u.id = b.user_id WHERE b.id = ? AND b.status = 'booked'`).bind(intOrNull(b.ref)).first();
      if (!bk) return err(404, "not_found");
      await cancelBooking(env, ctx, url, bk, "teacher");
      if (!bk.gcal_id && mailEnabled(env)) ctx.waitUntil(sendMail(env, { to: bk.email, name: bk.name, ...MAIL.tutoring(bk.lang, firstName(bk), "cancelled", bk.start, "", bk.tz), button: { label: bk.lang === "en" ? "Open student area" : "Abrir el área de alumnos", url: portalUrl(url.origin, bk.lang) } }));
      return json({ ok: true });
    }
    const src = b.src === "g" || b.src === "e" ? b.src : null, ref = intOrNull(b.ref), orig = str(b.orig, 16);
    const okLocal = (v) => /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(v || "");
    if (!src || !ref || !okLocal(orig) || !["cancel", "move", "restore"].includes(b.action)) return err(400, "invalid");
    if (b.action === "move" && !okLocal(b.new_start)) return err(400, "invalid");
    if (b.action === "restore") await env.DB.prepare(`DELETE FROM session_changes WHERE src = ? AND ref_id = ? AND orig = ?`).bind(src, ref, orig).run();
    else await env.DB.prepare(`INSERT INTO session_changes (src, ref_id, orig, status, new_start, created_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(src, ref_id, orig) DO UPDATE SET status = excluded.status, new_start = excluded.new_start, created_at = excluded.created_at`)
      .bind(src, ref, orig, b.action === "cancel" ? "cancelled" : "moved", b.action === "move" ? b.new_start : null, now()).run();
    ctx.waitUntil(syncSessionChange(env, src, ref, orig, b.action === "cancel" ? "cancelled" : b.action === "move" ? "moved" : "restored", b.new_start)
      .then(() => recordError(env, null)).catch((e) => recordError(env, e)));
    let notified = 0;
    // Con Google conectado, Google ya avisa a los invitados: no se duplica el email
    if (b.notify && mailEnabled(env) && !(await googleStatus(env)).connected) {
      const q = src === "g"
        ? env.DB.prepare(`SELECT DISTINCT u.* FROM users u JOIN enrollments e ON e.user_id = u.id WHERE e.group_id = ? AND u.active = 1 AND (e.ends_at IS NULL OR e.ends_at > ?)`).bind(ref, madridToUtc(orig))
        : env.DB.prepare(`SELECT u.* FROM users u JOIN enrollments e ON e.user_id = u.id WHERE e.id = ? AND u.active = 1`).bind(ref);
      const { results } = await q.all();
      const status = b.action === "cancel" ? "cancelled" : b.action === "move" ? "moved" : "restored";
      ctx.waitUntil(Promise.all(results.map((u) => sendMail(env, { to: u.email, name: u.name, ...MAIL.session(u.lang, firstName(u), status, orig, b.new_start, u.tz), button: { label: u.lang === "en" ? "Open student area" : "Abrir el área de alumnos", url: portalUrl(url.origin, u.lang) } }))));
      notified = results.length;
    }
    return json({ ok: true, notified });
  }

  /* Materiales y tareas: destino = curso (+ grupo opcional) o un alumno concreto */
  const target = (b) => {
    const user_id = intOrNull(b.user_id), group_id = user_id ? null : intOrNull(b.group_id);
    const program = user_id ? (PROGRAM_IDS.includes(b.program) ? b.program : "private") : b.program;
    if (!PROGRAM_IDS.includes(program)) return null;
    return { program, group_id, user_id, unit: intOrNull(b.unit) };
  };

  if (R[0] === "materials") {
    if (m === "GET" && !R[1]) {
      const { results } = await env.DB.prepare(`SELECT * FROM materials ORDER BY program, unit IS NULL, unit, id`).all();
      return json({ materials: results });
    }
    if (m === "POST" && !R[1]) {
      const b = await body(req), t = target(b), title = str(b.title, 200);
      if (!t || !title || !["file", "link"].includes(b.kind)) return err(400, "invalid");
      const link = b.kind === "link" ? str(b.url, 1000) : null;
      if (b.kind === "link" && !validUrl(link)) return err(400, "invalid_url");
      const r = await env.DB.prepare(`INSERT INTO materials (program, group_id, user_id, unit, title, kind, url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
        .bind(t.program, t.group_id, t.user_id, t.unit, title, b.kind, link, now()).first();
      return json({ ok: true, id: r.id });
    }
    if (m === "PUT" && R[1] && R[2] === "file") {
      const mat = await env.DB.prepare(`SELECT id FROM materials WHERE id = ? AND kind = 'file'`).bind(id).first();
      if (!mat) return err(404, "not_found");
      const f = await putFile(req, env, `m:${id}`);
      if (f.error) return err(400, f.error);
      await env.DB.prepare(`UPDATE materials SET filename = ?, mime = ?, size = ? WHERE id = ?`).bind(f.filename, f.mime, f.size, id).run();
      return json({ ok: true });
    }
    if (m === "DELETE" && R[1]) {
      await env.FILES.delete(`m:${id}`);
      await env.DB.prepare(`DELETE FROM materials WHERE id = ?`).bind(id).run();
      return json({ ok: true });
    }
  }

  if (R[0] === "assignments") {
    if (m === "GET" && !R[1]) {
      const [{ results }, tf] = await env.DB.batch([env.DB.prepare(
        `SELECT a.*, (SELECT COUNT(*) FROM submissions s WHERE s.assignment_id = a.id) AS n_sub,
                (SELECT COUNT(*) FROM submissions s WHERE s.assignment_id = a.id AND s.corrected_at IS NULL) AS n_pending
         FROM assignments a ORDER BY a.created_at DESC`), env.DB.prepare(`SELECT id, assignment_id, filename, size FROM task_files ORDER BY id`)]);
      return json({ assignments: withFiles(results, tf.results) });
    }
    if ((m === "POST" && !R[1]) || (m === "PUT" && R[1] && !R[2])) {
      const b = await body(req), t = target(b), title = str(b.title, 200);
      if (!t || !title) return err(400, "invalid");
      const vals = [t.program, t.group_id, t.user_id, t.unit, title, str(b.instructions, 20000), str(b.due, 10) || null];
      let newId = null;
      if (m === "POST") {
        newId = (await env.DB.prepare(`INSERT INTO assignments (program, group_id, user_id, unit, title, instructions, due, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`).bind(...vals, now()).first()).id;
        if (b.notify && mailEnabled(env)) ctx.waitUntil(notifyStudents(env, t, title, vals[6], url.origin));
      }
      else await env.DB.prepare(`UPDATE assignments SET program = ?, group_id = ?, user_id = ?, unit = ?, title = ?, instructions = ?, due = ? WHERE id = ?`).bind(...vals, id).run();
      return json({ ok: true, id: newId || id });
    }
    // Archivos de la tarea. El aviso por email va aparte, cuando ya están todos subidos
    if (m === "POST" && R[1] && ["file", "notify"].includes(R[2])) {
      const a = await env.DB.prepare(`SELECT a.*, (SELECT COUNT(*) FROM task_files f WHERE f.assignment_id = a.id) AS nf FROM assignments a WHERE a.id = ?`).bind(id).first();
      if (!a) return err(404, "not_found");
      if (R[2] === "notify") {
        if (mailEnabled(env)) ctx.waitUntil(notifyStudents(env, a, a.title, a.due, url.origin));
        return json({ ok: true });
      }
      if (a.nf >= MAX_TASK_FILES) return err(400, "too_many_files");
      const fid = (await env.DB.prepare(`INSERT INTO task_files (assignment_id, filename) VALUES (?, '') RETURNING id`).bind(id).first()).id;
      let f;
      try { f = await putFile(req, env, `t:${fid}`); } catch (e) { await dropTaskFiles(env, "id = ?", fid); throw e; }
      if (f.error) { await dropTaskFiles(env, "id = ?", fid); return err(400, f.error); }
      await env.DB.prepare(`UPDATE task_files SET filename = ?, mime = ?, size = ? WHERE id = ?`).bind(f.filename, f.mime, f.size, fid).run();
      return json({ ok: true, id: fid });
    }
    if (m === "DELETE" && R[1] && R[2] === "file" && R[3]) {
      await dropTaskFiles(env, "id = ? AND assignment_id = ?", Number(R[3]), id);
      return json({ ok: true });
    }
    if (m === "DELETE" && R[1] && !R[2]) {
      await dropTaskFiles(env, "assignment_id = ?", id);
      const { results: subs } = await env.DB.prepare(`SELECT id FROM submissions WHERE assignment_id = ?`).bind(id).all();
      await Promise.all(subs.flatMap((s) => [env.FILES.delete(`s:${s.id}`), env.FILES.delete(`f:${s.id}`)]));
      await env.DB.batch([
        env.DB.prepare(`DELETE FROM submissions WHERE assignment_id = ?`).bind(id),
        env.DB.prepare(`DELETE FROM assignments WHERE id = ?`).bind(id)
      ]);
      return json({ ok: true });
    }
    if (m === "GET" && R[1] && R[2] === "submissions") {
      const { results } = await env.DB.prepare(
        `SELECT s.*, u.name, u.email FROM submissions s JOIN users u ON u.id = s.user_id WHERE s.assignment_id = ? ORDER BY s.submitted_at`
      ).bind(id).all();
      return json({ submissions: results });
    }
  }

  if (R[0] === "submissions" && R[1]) {
    const sub = await env.DB.prepare(`SELECT id FROM submissions WHERE id = ?`).bind(id).first();
    if (!sub) return err(404, "not_found");
    if (R[2] === "feedback" && m === "POST") {
      const b = await body(req);
      const before = await env.DB.prepare(`SELECT s.corrected_at, a.title, u.email, u.name, u.lang FROM submissions s JOIN assignments a ON a.id = s.assignment_id JOIN users u ON u.id = s.user_id WHERE s.id = ?`).bind(id).first();
      await env.DB.prepare(`UPDATE submissions SET feedback = ?, corrected_at = ? WHERE id = ?`)
        .bind(str(b.feedback, 20000), b.reopen ? null : now(), id).run();
      if (!b.reopen && !before.corrected_at) ctx.waitUntil(sendMail(env, { to: before.email, name: before.name, ...MAIL.corrected(before.lang, firstName(before), before.title, portalUrl(url.origin, before.lang)) }));
      return json({ ok: true });
    }
    if (R[2] === "feedback-file" && m === "PUT") {
      const f = await putFile(req, env, `f:${id}`);
      if (f.error) return err(400, f.error);
      await env.DB.prepare(`UPDATE submissions SET fb_filename = ?, fb_mime = ?, fb_size = ? WHERE id = ?`).bind(f.filename, f.mime, f.size, id).run();
      return json({ ok: true });
    }
  }

  return err(404, "not_found");
}

function slowDb(db, ms, c) {
  const wait = () => new Promise((r) => setTimeout(r, ms));
  const wrap = (st) => new Proxy(st, { get(t, k) {
    if (k === "__raw") return t;
    const v = t[k];
    if (k === "bind") return (...a) => wrap(v.apply(t, a));
    if (["first", "all", "run", "raw"].includes(k)) return async (...a) => { c.n++; await wait(); return v.apply(t, a); };
    return typeof v === "function" ? v.bind(t) : v;
  } });
  return new Proxy(db, { get(t, k) {
    const v = t[k];
    if (k === "prepare") return (q) => wrap(v.call(t, q));
    if (k === "batch") return async (list) => { c.n++; await wait(); return v.call(t, list.map((x) => x.__raw || x)); };
    return typeof v === "function" ? v.bind(t) : v;
  } });
}

export default {
  // Cada 15 minutos: trae las clases que se hayan cancelado o movido directamente en Google Calendar
  async scheduled(event, env, ctx) {
    try { await ensureSchema(env.DB); } catch (e) { console.error(e); await alertTech(env, "schema", "La base de datos no responde", [String(e.stack || e.message || e).slice(0, 800)]); return; }
    try {
      if ((await googleStatus(env)).connected) await pollGoogleChanges(env);
    } catch (e) { console.error(e); await recordError(env, e); }
    await logFirst(env);
    try { await processLeads(env, env.SITE_URL || "https://minami-project.com"); }
    catch (e) { console.error(e); await alertTech(env, "leads", "Fallo al revisar las reservas sin pagar", [String(e.stack || e.message || e).slice(0, 800)]); }
    try { await mcPrepare(env, env.SITE_URL || "https://minami-project.com"); }
    catch (e) { console.error(e); await recordError(env, e); }
    try { await mcNotices(env, env.SITE_URL || "https://minami-project.com"); }
    catch (e) { console.error(e); await alertTech(env, "masterclass", "Fallo en los avisos de masterclass", [String(e.stack || e.message || e).slice(0, 800)]); }
    // Después de traer los cambios de Google, para no recordar una clase que se acaba de cancelar allí
    try { await sendReminders(env, env.SITE_URL || "https://minami-project.com"); }
    catch (e) { console.error(e); await alertTech(env, "reminders", "Fallo en los recordatorios de clase", [String(e.stack || e.message || e).slice(0, 800)]); }
  },
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        if (env.DB_DELAY) { // solo pruebas locales: simula una base de datos lejana y cuenta los viajes
          const c = { n: 0 }, t0 = Date.now();
          const res = await api(req, { ...env, DB: slowDb(env.DB, Number(env.DB_DELAY), c) }, url, ctx);
          const h = new Headers(res.headers); h.set("x-db-trips", String(c.n)); h.set("x-ms", String(Date.now() - t0));
          return new Response(res.body, { status: res.status, headers: h });
        }
        return await api(req, env, url, ctx);
      } catch (e) {
        console.error(e);
        const where = `${req.method} ${url.pathname.replace(/\/\d+/g, "/:id").replace(/[A-Za-z0-9_-]{20,}/g, ":token")}`;
        // Un mismo fallo en varias pantallas a la vez = un solo aviso (se agrupa por el mensaje de error)
        const sig = String(e.message || e).replace(/\d+/g, "#").slice(0, 60);
        ctx.waitUntil(alertTech(env, "500 " + sig, "Error en el servidor", [`Ha fallado ${where}:`, String(e.stack || e.message || e).slice(0, 800)]));
        return err(500, "server_error");
      }
    }
    return env.ASSETS.fetch(req);
  }
};
