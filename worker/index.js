import { CONFIG, PROGRAMS } from "../src/data/site.js";
import { parseSlots, slotsText, expand, buildIcs, todayMadrid, capPerMonth, madridToUtc, madridLocal } from "./calendar.js";
import { GOOGLE_SCHEMA, googleConfigured, googleStatus, googleConnectUrl, googleCallback, googleDisconnect, syncSource, syncSessionChange, allSources, recordError, createBookingEvent, deleteBookingEvent, pollGoogleChanges } from "./google.js";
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
  `CREATE INDEX IF NOT EXISTS ix_enr_user ON enrollments(user_id)`,
  `CREATE INDEX IF NOT EXISTS ix_sess_user ON sessions(user_id)`,
  `CREATE INDEX IF NOT EXISTS ix_fail ON login_fails(email, ts)`
];
// Columnas añadidas después de la primera versión (se crean solas en bases ya existentes)
const COLUMNS = {
  users: { learner: "TEXT", consent_at: "INTEGER", stripe_customer: "TEXT", cal_token: "TEXT" },
  enrollments: { current_unit: "INTEGER", stripe_sub: "TEXT", private_slots: "TEXT", private_start: "TEXT" },
  groups_: { slots: "TEXT", end_date: "TEXT" }
};
let schemaReady = false;
async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  for (const [table, cols] of Object.entries(COLUMNS)) {
    const { results } = await db.prepare(`PRAGMA table_info(${table})`).all();
    const have = new Set(results.map((r) => r.name));
    for (const [c, type] of Object.entries(cols)) if (!have.has(c)) await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${c} ${type}`).run();
  }
  await db.prepare(`CREATE INDEX IF NOT EXISTS ix_enr_sub ON enrollments(stripe_sub)`).run();
  schemaReady = true;
}

/* ---------- Ajustes (los edita la profesora en el panel) ---------- */
async function getSettings(env) {
  const { results } = await env.DB.prepare(`SELECT key, value FROM settings`).all();
  const o = Object.fromEntries(results.map((r) => [r.key, r.value]));
  return { booking_url: o.booking_url || "", notify_email: o.notify_email || env.NOTIFY_EMAIL || "hola@minami-project.com",
    tutor_slots: parseSlots(o.tutor_slots || "[]") };
}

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
    `SELECT u.id, u.email, u.name, u.role, u.lang, u.active, u.learner, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`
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
const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, lang: u.lang, learner: u.learner || "" });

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

async function sendMail(env, { to, name, subject, lines, button }) {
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
    if (!r.ok) console.error("brevo", r.status, await r.text());
    return r.ok;
  } catch (e) { console.error("brevo", e); return false; }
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
async function studentScope(env, userId) {
  const { results: enr } = await env.DB.prepare(
    `SELECT e.*, g.name AS g_name, g.schedule_es, g.schedule_en, g.meet_url, g.start_date, g.slots AS g_slots
     FROM enrollments e LEFT JOIN groups_ g ON g.id = e.group_id WHERE e.user_id = ? ORDER BY e.id`
  ).bind(userId).all();
  const programs = new Set(enr.map((e) => e.program));
  if (enr.some((e) => e.private_n > 0)) programs.add("private");
  const groups = new Set(enr.map((e) => e.group_id).filter(Boolean));
  return { enr, programs: [...programs], groups: [...groups] };
}
function scopeSql(scope, userId, alias = "") {
  const a = alias ? alias + "." : "";
  const p = scope.programs.length ? scope.programs.map(() => "?").join(",") : "''";
  const g = scope.groups.length ? scope.groups.map(() => "?").join(",") : "NULL";
  return {
    sql: `(${a}user_id = ? OR (${a}user_id IS NULL AND ${a}program IN (${p}) AND (${a}group_id IS NULL OR ${a}group_id IN (${g}))))`,
    args: [userId, ...scope.programs, ...scope.groups]
  };
}
async function canSeeItem(env, table, id, userId) {
  const scope = await studentScope(env, userId);
  const s = scopeSql(scope, userId);
  return env.DB.prepare(`SELECT * FROM ${table} WHERE id = ? AND ${s.sql}`).bind(id, ...s.args).first();
}

/* ---------- Calendario de clases ---------- */
const langName = (p, lang) => p.lang === "ja" ? (lang === "en" ? "Japanese" : "Japonés") : (lang === "en" ? "Spanish" : "Español");
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

// Devuelve las sesiones (grupo y privadas) de un alumno, o de todos si userId es null
async function loadSessions(env, userId, from, to) {
  const groupsQ = userId
    ? env.DB.prepare(`SELECT DISTINCT g.* FROM groups_ g JOIN enrollments e ON e.group_id = g.id WHERE e.user_id = ?`).bind(userId)
    : env.DB.prepare(`SELECT * FROM groups_ WHERE active = 1`);
  const privQ = userId
    ? env.DB.prepare(`SELECT e.*, u.name AS u_name, u.learner FROM enrollments e JOIN users u ON u.id = e.user_id WHERE e.user_id = ? AND e.private_n > 0`).bind(userId)
    : env.DB.prepare(`SELECT e.*, u.name AS u_name, u.learner FROM enrollments e JOIN users u ON u.id = e.user_id WHERE u.active = 1 AND e.private_n > 0`);
  const [g, pr, ch] = await env.DB.batch([groupsQ, privQ, env.DB.prepare(`SELECT * FROM session_changes`)]);
  const changes = new Map();
  for (const c of ch.results) {
    const k = c.src + c.ref_id;
    if (!changes.has(k)) changes.set(k, new Map());
    changes.get(k).set(c.orig, c);
  }
  const out = [];
  for (const grp of g.results) {
    const ss = expand({ src: "g", ref: grp.id, slots: parseSlots(grp.slots), start: grp.start_date || null, end: grp.end_date || null, from, to, changes: changes.get("g" + grp.id) });
    ss.forEach((x) => out.push({ ...x, kind: "group", group: grp, program: grp.program, meet: grp.meet_url }));
  }
  for (const e of pr.results) {
    const start = e.private_start || isoDay(e.created_at);
    // Se cuenta desde el día 1 del mes para respetar el límite mensual del pack
    const monthStart = from.slice(0, 8) + "01";
    const all = expand({ src: "e", ref: e.id, slots: parseSlots(e.private_slots), start, end: null, from: monthStart, to, changes: changes.get("e" + e.id) });
    const ss = capPerMonth(all, e.private_n).kept.filter((x) => x.orig.slice(0, 10) >= from);
    ss.forEach((x) => out.push({ ...x, kind: "private", enr: e, program: e.program, meet: e.private_meet, who: e.learner || e.u_name }));
  }
  // Tutorías reservadas
  const bq = userId
    ? env.DB.prepare(`SELECT b.*, u.name AS u_name, u.learner FROM bookings b JOIN users u ON u.id = b.user_id WHERE b.user_id = ? AND b.status = 'booked' AND b.start >= ? AND b.start <= ?`).bind(userId, from, to + "T23:59")
    : env.DB.prepare(`SELECT b.*, u.name AS u_name, u.learner FROM bookings b JOIN users u ON u.id = b.user_id WHERE b.status = 'booked' AND b.start >= ? AND b.start <= ?`).bind(from, to + "T23:59");
  for (const b of (await bq.all()).results) {
    out.push({ uid: `b${b.id}`, src: "b", ref: b.id, orig: b.start, local: b.start, minutes: b.minutes, status: "scheduled",
      startMs: madridToUtc(b.start), kind: "tutoring", program: null, meet: b.meet || "", who: b.learner || b.u_name });
  }
  return out.sort((a, b) => a.startMs - b.startMs);
}
function sessionTitle(x, lang, forTeacher, learner) {
  const en = lang === "en";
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
const fmtWhen = (local, lang) => {
  const d = new Date(local + ":00Z");
  return d.toLocaleDateString(lang === "en" ? "en-GB" : "es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }) + (lang === "en" ? ` at ${local.slice(11)} (Spain time)` : ` a las ${local.slice(11)} (hora de España)`);
};
MAIL.session = (lang, name, status, orig, moved) => {
  const en = lang === "en";
  const lines = status === "cancelled"
    ? [en ? `Hi ${name},` : `Hola, ${name}:`, en ? `The class on ${fmtWhen(orig, lang)} is cancelled.` : `La clase del ${fmtWhen(orig, lang)} queda cancelada.`]
    : status === "moved"
      ? [en ? `Hi ${name},` : `Hola, ${name}:`, en ? `The class on ${fmtWhen(orig, lang)} has been moved to ${fmtWhen(moved, lang)}.` : `La clase del ${fmtWhen(orig, lang)} se ha cambiado al ${fmtWhen(moved, lang)}.`]
      : [en ? `Hi ${name},` : `Hola, ${name}:`, en ? `The class on ${fmtWhen(orig, lang)} goes ahead as usual.` : `La clase del ${fmtWhen(orig, lang)} se mantiene en su horario de siempre.`];
  return { subject: status === "cancelled" ? (en ? "Class cancelled" : "Clase cancelada") : status === "moved" ? (en ? "Class rescheduled" : "Cambio de hora de clase") : (en ? "Class back on" : "Clase restablecida"), lines };
};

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
async function tutorFree(env) {
  const st = await getSettings(env);
  if (!st.tutor_slots.length) return [];
  const today = todayMadrid(), to = isoDay(Date.parse(today) + TUTOR_DAYS * 864e5);
  const minMs = Date.now() + TUTOR_NOTICE_H * 3600e3;
  const cands = expand({ src: "t", ref: 0, slots: st.tutor_slots, start: null, end: null, from: today, to, changes: null }).filter((x) => x.startMs >= minMs);
  const busy = (await loadSessions(env, null, today, to)).filter((x) => x.status !== "cancelled");
  return cands.filter((c) => {
    const a = c.startMs, b = c.startMs + c.minutes * 6e4;
    return !busy.some((x) => a < x.startMs + x.minutes * 6e4 && x.startMs < b);
  }).map((c) => ({ start: c.orig, startMs: c.startMs, minutes: c.minutes }));
}
async function cancelBooking(env, ctx, url, b, by) {
  await env.DB.prepare(`UPDATE bookings SET status = 'cancelled', cancelled_by = ? WHERE id = ?`).bind(by, b.id).run();
  if (b.gcal_id) ctx.waitUntil(deleteBookingEvent(env, b.gcal_id).catch((e) => recordError(env, e)));
}
MAIL.tutoring = (lang, name, kind, start, meet) => {
  const en = lang === "en";
  const when = new Date(start + ":00Z").toLocaleDateString(en ? "en-GB" : "es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }) + (en ? ` at ${start.slice(11)} (Spain time)` : ` a las ${start.slice(11)} (hora de España)`);
  if (kind === "booked") return { subject: en ? "Tutorial booked" : "Tutoría reservada", lines: [en ? `Hi ${name},` : `Hola, ${name}:`, en ? `Your 30-minute tutorial is booked for ${when}.` : `Tu tutoría de 30 minutos está reservada para el ${when}.`, meet ? `Google Meet: ${meet}` : (en ? "You'll find the class link in your student area." : "Tienes el enlace en tu área de alumno.")] };
  return { subject: en ? "Tutorial cancelled" : "Tutoría cancelada", lines: [en ? `Hi ${name},` : `Hola, ${name}:`, en ? `Your teacher has cancelled the tutorial on ${when}. It doesn't count towards your monthly tutorials: you can book another one in your student area.` : `Tu profesora ha cancelado la tutoría del ${when}. No cuenta para tus tutorías del mes: puedes reservar otra en tu área de alumno.`] };
};

/* ---------- Google Calendar: lanzar sincronizaciones en segundo plano ---------- */
const gTitle = (x) => {
  if (x.kind === "private") return `MINAMI · Clase privada / Private class · ${x.who}`;
  const p = PROGRAMS.find((q) => q.id === x.program) || {};
  return `MINAMI · ${p.lang === "ja" ? "Japonés" : "Español"} ${p.level || ""} · clase en grupo / group class`;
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
      await env.DB.prepare(`INSERT INTO enrollments (user_id, program, private_n, stripe_sub, created_at) VALUES (?, ?, ?, ?, ?)`)
        .bind(u.id, ref.program, ref.n, o.subscription, now()).run();
    } else {
      // No sabemos con certeza qué ha comprado: se guarda la suscripción en una nota y la profesora lo revisa
      await env.DB.prepare(`UPDATE users SET notes = trim(coalesce(notes, '') || ' [Stripe ' || ? || ': revisar lo contratado]') WHERE id = ?`).bind(o.subscription, u.id).run();
    }
    let invited = false;
    if (!u.pw) {
      const tok = await newInvite(env, u.id);
      const m = MAIL.invite(u.lang || lang, firstName(u), inviteUrl(url.origin, tok, u.lang || lang));
      invited = await sendMail(env, { to: email, name: u.name, ...m });
    }
    later(notifyTeacher(env, `Nueva matrícula: ${u.name}`, [
      `${u.name} (${email}) acaba de pagar en Stripe.`,
      amountOk ? `Lo contratado: ${comboText(ref.program, ref.n)}. Ya está en su ficha; solo falta asignarle grupo${ref.n ? " y el horario de las privadas" : ""}.`
               : "No he podido saber con seguridad qué ha contratado (pagó sin pasar por el formulario de la web o el importe no coincide). Revísalo en Stripe y añádelo en su ficha.",
      invited ? "Le ha llegado por email su enlace para crear la contraseña." : u.pw ? "Ya tenía cuenta en el área de alumnos." : "No se ha podido enviar el email de acceso: genera el enlace desde su ficha y envíaselo."
    ], url.origin));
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
    const enr = await env.DB.prepare(`SELECT u.name, u.email FROM enrollments e JOIN users u ON u.id = e.user_id WHERE e.stripe_sub = ?`).bind(o.id).first();
    const end = o.cancel_at || o.current_period_end || o.items?.data?.[0]?.current_period_end;
    // Según la versión de la API, la baja llega como cancel_at_period_end o como cancel_at
    const nowCancelling = !!(o.cancel_at_period_end || o.cancel_at);
    const wasCancelling = ("cancel_at_period_end" in was ? was.cancel_at_period_end : o.cancel_at_period_end) || ("cancel_at" in was ? !!was.cancel_at : !!o.cancel_at);
    const changed = "cancel_at_period_end" in was || "cancel_at" in was;
    if (enr && changed && nowCancelling && !wasCancelling) {
      later(notifyTeacher(env, `Baja solicitada: ${enr.name}`, [`${enr.name} (${enr.email}) ha cancelado su suscripción.`, `Sigue teniendo acceso hasta el ${fmtDay(end)}; ese día su cuenta se desactiva sola.`], url.origin));
    }
    if (enr && changed && !nowCancelling && wasCancelling) {
      later(notifyTeacher(env, `Baja anulada: ${enr.name}`, [`${enr.name} (${enr.email}) ha anulado la cancelación. Su suscripción sigue activa.`], url.origin));
    }
    return json({ ok: true });
  }

  if (ev.type === "customer.subscription.deleted") {
    const enr = await env.DB.prepare(`SELECT e.id, e.user_id, e.group_id, u.name, u.email FROM enrollments e JOIN users u ON u.id = e.user_id WHERE e.stripe_sub = ?`).bind(o.id).first();
    if (!enr) return json({ ok: true, skipped: "unknown_sub" });
    const before = await userSources(env, enr.user_id);
    await env.DB.prepare(`DELETE FROM enrollments WHERE stripe_sub = ?`).bind(o.id).run();
    const left = await env.DB.prepare(`SELECT COUNT(*) AS n FROM enrollments WHERE user_id = ?`).bind(enr.user_id).first();
    if (!left.n) {
      await env.DB.batch([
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
    const row = await env.DB.prepare(`SELECT u.name, u.email, u.lang, u.learner, u.pw IS NOT NULL AS has_pw, i.expires_at FROM invites i JOIN users u ON u.id = i.user_id WHERE i.token = ?`)
      .bind(await sha256(tok)).first();
    if (!row || row.expires_at < now()) return err(404, "invite_invalid");
    return json({ name: row.name, email: row.email, lang: row.lang, learner: row.learner || "", reset: !!row.has_pw });
  }

  if (path === "/api/activate" && m === "POST") {
    const b = await body(req);
    const password = typeof b.password === "string" ? b.password : "";
    if (password.length < 10 || password.length > 500) return err(400, "weak_password");
    const th = await sha256(str(b.token, 200));
    const row = await env.DB.prepare(`SELECT i.*, u.learner, u.consent_at FROM invites i JOIN users u ON u.id = i.user_id WHERE i.token = ?`).bind(th).first();
    if (!row || row.expires_at < now()) return err(404, "invite_invalid");
    // Cuenta de un menor: el padre, la madre o el tutor legal debe dar su consentimiento
    if (row.learner && !row.consent_at && b.consent !== true) return err(400, "consent_required");
    await env.DB.batch([
      env.DB.prepare(`UPDATE users SET pw = ?, active = 1, consent_at = coalesce(consent_at, ?) WHERE id = ?`).bind(await hashPassword(password), row.learner ? now() : null, row.user_id),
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
    if (b.newPassword !== undefined) {
      const full = await env.DB.prepare(`SELECT pw FROM users WHERE id = ?`).bind(user.id).first();
      if (!(await verifyPassword(String(b.password || ""), full.pw))) return err(401, "bad_credentials");
      if (String(b.newPassword).length < 10) return err(400, "weak_password");
      await env.DB.prepare(`UPDATE users SET pw = ? WHERE id = ?`).bind(await hashPassword(String(b.newPassword)), user.id).run();
    }
    return json({ ok: true });
  }

  /* --- Alumno --- */
  if (path === "/api/student" && m === "GET") {
    const scope = await studentScope(env, user.id);
    const s = scopeSql(scope, user.id);
    const { results: materials } = await env.DB.prepare(
      `SELECT id, program, unit, title, kind, url, filename, size, created_at FROM materials WHERE ${s.sql} ORDER BY unit IS NULL, unit, id`
    ).bind(...s.args).all();
    const sa = scopeSql(scope, user.id, "a");
    const { results: assignments } = await env.DB.prepare(
      `SELECT a.id, a.program, a.unit, a.title, a.instructions, a.due, a.created_at,
              s.id AS sub_id, s.text AS sub_text, s.filename AS sub_filename, s.submitted_at,
              s.feedback, s.fb_filename, s.corrected_at
       FROM assignments a LEFT JOIN submissions s ON s.assignment_id = a.id AND s.user_id = ?
       WHERE ${sa.sql} ORDER BY a.due IS NULL, a.due, a.id`
    ).bind(user.id, ...sa.args).all();
    return json({
      booking_url: (await getSettings(env)).booking_url,
      googleInvites: (await googleStatus(env)).connected,
      upcoming: await (async () => {
        const t = todayMadrid();
        const list = await loadSessions(env, user.id, t, isoDay(Date.parse(t) + 28 * 864e5));
        return list.filter((x) => x.startMs > Date.now() - 2 * 3600e3).slice(0, 6).map((x) => ({
          kind: x.kind, program: x.program, local: x.local, orig: x.orig, status: x.status, minutes: x.minutes, startMs: x.startMs, meet: x.meet || "" }));
      })(),
      enrollments: scope.enr.map((e) => ({
        id: e.id, program: e.program, private_n: e.private_n, private_schedule: e.private_schedule, private_meet: e.private_meet, current_unit: e.current_unit,
        private_schedule: e.private_schedule || slotsText(parseSlots(e.private_slots), user.lang),
        group: e.group_id ? { name: e.g_name, schedule_es: e.schedule_es || slotsText(parseSlots(e.g_slots), "es"), schedule_en: e.schedule_en || slotsText(parseSlots(e.g_slots), "en"), meet_url: e.meet_url, start_date: e.start_date } : null
      })),
      materials, assignments
    });
  }

  if (path === "/api/tutorias" && m === "GET") {
    const st = await getSettings(env);
    const quota = await tutorQuota(env, user.id);
    const { results: mine } = await env.DB.prepare(`SELECT id, start, minutes, meet FROM bookings WHERE user_id = ? AND status = 'booked' AND start >= ? ORDER BY start`).bind(user.id, todayMadrid()).all();
    return json({ enabled: st.tutor_slots.length > 0 && quota > 0, quota, used: await tutorUsed(env, user.id), noticeHours: TUTOR_NOTICE_H,
      mine: mine.map((b) => ({ ...b, startMs: madridToUtc(b.start), canCancel: madridToUtc(b.start) - Date.now() >= TUTOR_NOTICE_H * 3600e3 })),
      free: quota > 0 ? await tutorFree(env) : [] });
  }
  if (path === "/api/tutorias" && m === "POST") {
    const b = await body(req);
    const start = str(b.start, 16);
    const quota = await tutorQuota(env, user.id);
    if (!quota) return err(403, "no_tutorials");
    const free = await tutorFree(env);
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
          const ev = await createBookingEvent(env, { start, minutes: slot.minutes, email: user.email, title: `MINAMI · Tutoría / Tutorial · ${user.learner || user.name}`, origin: url.origin });
          meet = ev.hangoutLink || "";
          await env.DB.prepare(`UPDATE bookings SET gcal_id = ?, meet = ? WHERE id = ?`).bind(ev.id, meet, id).run();
        } catch (e) { await recordError(env, e); }
      } else {
        await sendMail(env, { to: user.email, name: user.name, ...MAIL.tutoring(user.lang, firstName(user), "booked", start, ""), button: { label: user.lang === "en" ? "Open student area" : "Abrir el área de alumnos", url: portalUrl(url.origin, user.lang) } });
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
    if (seg[1] === "material") {
      const mat = user.role === "admin"
        ? await env.DB.prepare(`SELECT * FROM materials WHERE id = ?`).bind(id).first()
        : await canSeeItem(env, "materials", id, user.id);
      if (!mat || mat.kind !== "file") return err(404, "not_found");
      return sendFile(env, `m:${id}`, mat.filename, mat.mime);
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
    const [users, groups, enr, counts] = await env.DB.batch([
      env.DB.prepare(`SELECT id, email, name, learner, lang, active, notes, consent_at, stripe_customer, pw IS NOT NULL AS activated, created_at FROM users WHERE role = 'student' ORDER BY name COLLATE NOCASE`),
      env.DB.prepare(`SELECT * FROM groups_ ORDER BY active DESC, program, name`),
      env.DB.prepare(`SELECT * FROM enrollments ORDER BY id`),
      env.DB.prepare(`SELECT (SELECT COUNT(*) FROM submissions WHERE corrected_at IS NULL) AS pending`)
    ]);
    return json({ students: users.results, groups: groups.results, enrollments: enr.results, pending: counts.results[0].pending,
      settings: await getSettings(env), mailEnabled: mailEnabled(env), stripeEnabled: !!env.STRIPE_WEBHOOK_SECRET, google: await googleStatus(env) });
  }

  if (R[0] === "export" && m === "GET") {
    const cell = (v) => { const t = v === null || v === undefined ? "" : String(v); return /[";\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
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
    const tslots = JSON.stringify(parseSlots(b.tutor_slots).map((x) => ({ ...x, m: 30 })));
    if (booking && !validUrl(booking)) return err(400, "invalid_url");
    if (notify && !validEmail(notify)) return err(400, "invalid");
    await env.DB.batch([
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
    const stmts = [env.DB.prepare(`UPDATE users SET email = ?, name = ?, learner = ?, lang = ?, notes = ?, active = ? WHERE id = ? AND role = 'student'`)
      .bind(email, name, str(b.learner, 120) || null, b.lang === "en" ? "en" : "es", str(b.notes, 2000), active, id)];
    if (!active) stmts.push(env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(id));
    await env.DB.batch(stmts);
    gsync(ctx, env, url, await userSources(env, id));
    return json({ ok: true });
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
    const { results: subs } = await env.DB.prepare(`SELECT id FROM submissions WHERE user_id = ?`).bind(id).all();
    const { results: mats } = await env.DB.prepare(`SELECT id FROM materials WHERE user_id = ? AND kind = 'file'`).bind(id).all();
    await Promise.all([
      ...subs.flatMap((s) => [env.FILES.delete(`s:${s.id}`), env.FILES.delete(`f:${s.id}`)]),
      ...mats.map((x) => env.FILES.delete(`m:${x.id}`))
    ]);
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM submissions WHERE user_id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM materials WHERE user_id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM assignments WHERE user_id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM enrollments WHERE user_id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM invites WHERE user_id = ?`).bind(id),
      env.DB.prepare(`DELETE FROM users WHERE id = ? AND role = 'student'`).bind(id)
    ]);
    gsync(ctx, env, url, srcBefore);
    return json({ ok: true });
  }

  /* Matrículas (lo que tiene contratado) */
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
      const oldEnr = R[1] ? await env.DB.prepare(`SELECT group_id FROM enrollments WHERE id = ?`).bind(id).first() : null;
      const privateN = [0, 4, 8].includes(Number(b.private_n)) ? Number(b.private_n) : 0;
      if (b.program === "private" && !privateN) return err(400, "invalid");
      const meet = str(b.private_meet, 500);
      if (meet && !validUrl(meet)) return err(400, "invalid_url");
      const unit = intOrNull(b.current_unit);
      const pstart = /^\d{4}-\d{2}-\d{2}$/.test(b.private_start || "") ? b.private_start : null;
      const vals = [b.program, intOrNull(b.group_id), privateN, str(b.private_schedule, 500), meet, unit && unit > 0 && unit < 100 ? unit : null,
        privateN ? JSON.stringify(parseSlots(b.private_slots)) : "[]", pstart];
      if (m === "POST") {
        const u = await env.DB.prepare(`SELECT id FROM users WHERE id = ? AND role = 'student'`).bind(intOrNull(b.user_id)).first();
        if (!u) return err(400, "invalid");
        const r = await env.DB.prepare(`INSERT INTO enrollments (program, group_id, private_n, private_schedule, private_meet, current_unit, private_slots, private_start, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
          .bind(...vals, u.id, now()).first();
        gsync(ctx, env, url, [{ src: "e", ref: r.id }, vals[1] ? { src: "g", ref: vals[1] } : null]);
      } else {
        await env.DB.prepare(`UPDATE enrollments SET program = ?, group_id = ?, private_n = ?, private_schedule = ?, private_meet = ?, current_unit = ?, private_slots = ?, private_start = ? WHERE id = ?`)
          .bind(...vals, id).run();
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
      const vals = [name, b.program, str(b.schedule_es, 500), str(b.schedule_en, 500), meet, day(b.start_date), b.active === false ? 0 : 1, JSON.stringify(parseSlots(b.slots)), day(b.end_date)];
      let gid = id;
      if (m === "POST") gid = (await env.DB.prepare(`INSERT INTO groups_ (name, program, schedule_es, schedule_en, meet_url, start_date, active, slots, end_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`).bind(...vals).first()).id;
      else await env.DB.prepare(`UPDATE groups_ SET name = ?, program = ?, schedule_es = ?, schedule_en = ?, meet_url = ?, start_date = ?, active = ?, slots = ?, end_date = ? WHERE id = ?`).bind(...vals, id).run();
      gsync(ctx, env, url, [{ src: "g", ref: gid }]);
      return json({ ok: true });
    }
  }

  /* Calendario: sesiones y cambios sueltos */
  if (R[0] === "sessions" && m === "GET") {
    const t = todayMadrid();
    const from = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("from") || "") ? url.searchParams.get("from") : t;
    const to = isoDay(Date.parse(from) + 42 * 864e5);
    const list = await loadSessions(env, null, from, to);
    return json({ from, to, calendar: calUrl(url.origin, await calToken(env, user.id)), sessions: list.map((x) => ({
      src: x.src, ref: x.ref, orig: x.orig, local: x.local, status: x.status, minutes: x.minutes, kind: x.kind, program: x.program,
      title: sessionTitle(x, "es", true), meet: x.meet || "" })) });
  }
  if (R[0] === "sessions" && m === "POST") {
    const b = await body(req);
    if (b.src === "b") {
      if (b.action !== "cancel") return err(400, "invalid");
      const bk = await env.DB.prepare(`SELECT b.*, u.email, u.name, u.lang FROM bookings b JOIN users u ON u.id = b.user_id WHERE b.id = ? AND b.status = 'booked'`).bind(intOrNull(b.ref)).first();
      if (!bk) return err(404, "not_found");
      await cancelBooking(env, ctx, url, bk, "teacher");
      if (!bk.gcal_id && mailEnabled(env)) ctx.waitUntil(sendMail(env, { to: bk.email, name: bk.name, ...MAIL.tutoring(bk.lang, firstName(bk), "cancelled", bk.start), button: { label: bk.lang === "en" ? "Open student area" : "Abrir el área de alumnos", url: portalUrl(url.origin, bk.lang) } }));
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
        ? env.DB.prepare(`SELECT DISTINCT u.* FROM users u JOIN enrollments e ON e.user_id = u.id WHERE e.group_id = ? AND u.active = 1`).bind(ref)
        : env.DB.prepare(`SELECT u.* FROM users u JOIN enrollments e ON e.user_id = u.id WHERE e.id = ? AND u.active = 1`).bind(ref);
      const { results } = await q.all();
      const status = b.action === "cancel" ? "cancelled" : b.action === "move" ? "moved" : "restored";
      ctx.waitUntil(Promise.all(results.map((u) => sendMail(env, { to: u.email, name: u.name, ...MAIL.session(u.lang, firstName(u), status, orig, b.new_start), button: { label: u.lang === "en" ? "Open student area" : "Abrir el área de alumnos", url: portalUrl(url.origin, u.lang) } }))));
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
      const { results } = await env.DB.prepare(
        `SELECT a.*, (SELECT COUNT(*) FROM submissions s WHERE s.assignment_id = a.id) AS n_sub,
                (SELECT COUNT(*) FROM submissions s WHERE s.assignment_id = a.id AND s.corrected_at IS NULL) AS n_pending
         FROM assignments a ORDER BY a.created_at DESC`).all();
      return json({ assignments: results });
    }
    if ((m === "POST" && !R[1]) || (m === "PUT" && R[1] && !R[2])) {
      const b = await body(req), t = target(b), title = str(b.title, 200);
      if (!t || !title) return err(400, "invalid");
      const vals = [t.program, t.group_id, t.user_id, t.unit, title, str(b.instructions, 20000), str(b.due, 10) || null];
      if (m === "POST") {
        await env.DB.prepare(`INSERT INTO assignments (program, group_id, user_id, unit, title, instructions, due, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(...vals, now()).run();
        if (b.notify && mailEnabled(env)) ctx.waitUntil(notifyStudents(env, t, title, vals[6], url.origin));
      }
      else await env.DB.prepare(`UPDATE assignments SET program = ?, group_id = ?, user_id = ?, unit = ?, title = ?, instructions = ?, due = ? WHERE id = ?`).bind(...vals, id).run();
      return json({ ok: true });
    }
    if (m === "DELETE" && R[1]) {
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

export default {
  // Cada 15 minutos: trae las clases que se hayan cancelado o movido directamente en Google Calendar
  async scheduled(event, env, ctx) {
    try {
      await ensureSchema(env.DB);
      if (!(await googleStatus(env)).connected) return;
      await pollGoogleChanges(env);
    } catch (e) { console.error(e); await recordError(env, e); }
  },
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await api(req, env, url, ctx);
      } catch (e) {
        console.error(e);
        return err(500, "server_error");
      }
    }
    return env.ASSETS.fetch(req);
  }
};
