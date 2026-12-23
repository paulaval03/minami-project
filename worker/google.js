/* Sincronización con el Google Calendar de la profesora (Google Workspace).
   Cada horario fijo (grupo o privadas de un alumno) es un evento recurrente en su calendario,
   con los alumnos como invitados. Las clases sueltas canceladas o movidas son excepciones. */

import { TZ, parseSlots, madridToUtc, todayMadrid, expand, capPerMonth, madridLocal } from "./calendar.js";

const SCOPE = "https://www.googleapis.com/auth/calendar.events";
const API = (env) => (env.GOOGLE_API_BASE || "https://www.googleapis.com") + "/calendar/v3/calendars/primary/events";
const TOKEN_URL = (env) => env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token";
const AUTH_URL = (env) => env.GOOGLE_AUTH_URL || "https://accounts.google.com/o/oauth2/v2/auth";
const BYDAY = ["", "MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const enc = new TextEncoder();

export const googleConfigured = (env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

export const GOOGLE_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS gcal_events (src TEXT NOT NULL, ref_id INTEGER NOT NULL, slot TEXT NOT NULL, event_id TEXT NOT NULL,
     spec TEXT, PRIMARY KEY (src, ref_id, slot))`
];

/* ---------- Ajustes guardados ---------- */
async function getS(env, key) { return (await env.DB.prepare(`SELECT value FROM settings WHERE key = ?`).bind(key).first())?.value ?? null; }
async function setS(env, key, value) {
  if (value === null) return env.DB.prepare(`DELETE FROM settings WHERE key = ?`).bind(key).run();
  return env.DB.prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(key, value).run();
}

/* ---------- Token cifrado (AES-GCM con una clave derivada del secreto de cliente) ---------- */
async function aesKey(env) {
  const raw = await crypto.subtle.digest("SHA-256", enc.encode("minami-gcal:" + env.GOOGLE_CLIENT_SECRET));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function encrypt(env, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(env), enc.encode(text)));
  return b64(iv) + "." + b64(ct);
}
async function decrypt(env, s) {
  const [iv, ct] = s.split(".");
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await aesKey(env), unb64(ct)));
}

/* ---------- OAuth ---------- */
// Una sola consulta (o ninguna, si ya se tienen los ajustes cargados)
export function googleStatusFrom(env, o) {
  return { configured: googleConfigured(env), connected: !!o.google_token, account: o.google_account || "", error: o.google_error || "", lastSync: Number(o.google_last_sync) || 0 };
}
export async function googleStatus(env) {
  const { results } = await env.DB.prepare(`SELECT key, value FROM settings WHERE key IN ('google_token', 'google_account', 'google_error', 'google_last_sync')`).all();
  return googleStatusFrom(env, Object.fromEntries(results.map((r) => [r.key, r.value])));
}
export async function googleConnectUrl(env, origin) {
  const state = b64(crypto.getRandomValues(new Uint8Array(18))).replace(/[+/=]/g, "x");
  await setS(env, "google_state", `${state}|${Date.now() + 15 * 60e3}`);
  const p = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: `${origin}/api/google/callback`, response_type: "code",
    scope: "openid email " + SCOPE, access_type: "offline", prompt: "consent", include_granted_scopes: "true", state
  });
  return `${AUTH_URL(env)}?${p}`;
}
export async function googleCallback(env, origin, params) {
  const saved = (await getS(env, "google_state")) || "";
  const [st, exp] = saved.split("|");
  await setS(env, "google_state", null);
  if (!st || st !== params.get("state") || Date.now() > Number(exp)) return "state";
  if (params.get("error") || !params.get("code")) return "denied";
  const r = await fetch(TOKEN_URL(env), {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code: params.get("code"), client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: `${origin}/api/google/callback`, grant_type: "authorization_code" })
  });
  const tok = await r.json().catch(() => ({}));
  if (!r.ok || !tok.refresh_token) return "token";
  await setS(env, "google_token", await encrypt(env, tok.refresh_token));
  // Email de la cuenta conectada (viene en el id_token)
  try {
    const payload = JSON.parse(atob(tok.id_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    await setS(env, "google_account", payload.email || "");
  } catch { await setS(env, "google_account", ""); }
  await setS(env, "google_error", null);
  cachedAccess = null;
  return "ok";
}
export async function googleDisconnect(env) {
  const t = await getS(env, "google_token");
  if (t) {
    try { await fetch("https://oauth2.googleapis.com/revoke?token=" + encodeURIComponent(await decrypt(env, t)), { method: "POST" }); } catch {}
  }
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM settings WHERE key IN ('google_token', 'google_account', 'google_error', 'google_last_sync')`),
    env.DB.prepare(`DELETE FROM gcal_events`)
  ]);
  cachedAccess = null;
}

let cachedAccess = null; // { token, exp }
async function accessToken(env) {
  if (cachedAccess && cachedAccess.exp > Date.now() + 60e3) return cachedAccess.token;
  const stored = await getS(env, "google_token");
  if (!stored) throw new Error("not_connected");
  const r = await fetch(TOKEN_URL(env), {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ refresh_token: await decrypt(env, stored), client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, grant_type: "refresh_token" })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    if (j.error === "invalid_grant") await setS(env, "google_token", null); // revocado: hay que volver a conectar
    throw new Error("token_" + (j.error || r.status));
  }
  cachedAccess = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return cachedAccess.token;
}
async function gfetch(env, path, init = {}) {
  const r = await fetch(API(env) + path, {
    ...init, headers: { authorization: "Bearer " + (await accessToken(env)), "content-type": "application/json", ...(init.headers || {}) }
  });
  if (r.status === 404 || r.status === 410) return { gone: true };
  const j = r.status === 204 ? {} : await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`google_${r.status}: ${j.error?.message || ""}`.slice(0, 300));
  return j;
}

/* ---------- Qué debe haber en el calendario para cada fuente ---------- */
const addMinutes = (t, m) => { const x = Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) + m; return `${String(Math.floor(x / 60) % 24).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`; };
const addDays = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const isoWeekday = (iso) => { const w = new Date(iso + "T00:00:00Z").getUTCDay(); return w === 0 ? 7 : w; };
const compactUtc = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
function firstDate(from, d) { let x = from; for (let i = 0; i < 7; i++, x = addDays(x, 1)) if (isoWeekday(x) === d) return x; return from; }
function randomId() { // IDs de evento de Google: base32hex (0-9, a-v)
  const a = "0123456789abcdefghijklmnopqrstuv";
  return "mp" + [...crypto.getRandomValues(new Uint8Array(24))].map((b) => a[b % 32]).join("");
}

async function describeSource(env, src, ref, origin, titleFor) {
  if (src === "g") {
    const g = await env.DB.prepare(`SELECT * FROM groups_ WHERE id = ?`).bind(ref).first();
    if (!g || !g.active) return null;
    const { results } = await env.DB.prepare(`SELECT DISTINCT u.email, u.lang FROM users u JOIN enrollments e ON e.user_id = u.id WHERE e.group_id = ? AND u.active = 1 ORDER BY u.email`).bind(ref).all();
    return { slots: parseSlots(g.slots), start: g.start_date || null, end: g.end_date || null, meet: g.meet_url || "",
      title: titleFor({ kind: "group", group: g, program: g.program, langs: results.map((r) => (r.lang === "en" ? "en" : "es")) }), attendees: results.map((r) => r.email), row: g };
  }
  const e = await env.DB.prepare(`SELECT e.*, u.email, u.name AS u_name, u.learner, u.lang, u.active AS u_active FROM enrollments e JOIN users u ON u.id = e.user_id WHERE e.id = ?`).bind(ref).first();
  if (!e || !e.private_n || !e.u_active) return null;
  return { slots: parseSlots(e.private_slots), start: e.private_start || new Date(e.created_at).toISOString().slice(0, 10), end: null, until: e.ends_at || null, meet: e.private_meet || "",
    title: titleFor({ kind: "private", who: e.learner || e.u_name, program: e.program, lang: e.lang }), attendees: [e.email], row: e, n: e.private_n };
}

/* Sincroniza una fuente (g = grupo, e = privadas de una matrícula). Devuelve el número de llamadas hechas.
   Un cerrojo por fuente evita que dos guardados seguidos creen la misma serie dos veces. */
export async function syncSource(env, src, ref, origin, titleFor) {
  if (!(await getS(env, "google_token"))) return 0;
  const lock = `lock:${src}${ref}`;
  for (let i = 0; ; i++) {
    await env.DB.prepare(`DELETE FROM settings WHERE key = ? AND CAST(value AS INTEGER) < ?`).bind(lock, Date.now() - 25e3).run();
    const r = await env.DB.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`).bind(lock, String(Date.now())).run();
    if (r.meta.changes) break;
    if (i >= 20) throw new Error("sync_busy");
    await new Promise((res) => setTimeout(res, 1000));
  }
  try { return await syncSourceLocked(env, src, ref, origin, titleFor); }
  finally { await env.DB.prepare(`DELETE FROM settings WHERE key = ?`).bind(lock).run(); }
}
async function syncSourceLocked(env, src, ref, origin, titleFor) {
  const want = await describeSource(env, src, ref, origin, titleFor);
  const { results: have } = await env.DB.prepare(`SELECT * FROM gcal_events WHERE src = ? AND ref_id = ?`).bind(src, ref).all();
  const today = todayMadrid();
  const from = want ? (want.start && want.start > today ? want.start : today) : today;
  const description = () => `${origin.replace(/^https?:\/\//, "")}/portal`;
  const structure = (s) => JSON.stringify({ d: s.d, t: s.t, m: s.m, end: want?.end || null, start: want?.start || null, rule: src === "e" ? "m4" : "w" });
  const untilOf = (h) => JSON.parse(h.spec || "{}").until || null;
  const wantSlots = new Map((want ? want.slots : []).map((s) => [`${s.d}-${s.t}`, s]));
  // Privadas: serie mensual con las 4 primeras semanas (sin la 5.ª), igual que el portal
  const monthly = src === "e";
  const recurrence = (key, s) => {
    const until = want.until ? `;UNTIL=${compactUtc(want.until - 1000)}` : want.end ? `;UNTIL=${compactUtc(madridToUtc(want.end + "T23:59"))}` : "";
    return monthly
      ? [`RRULE:FREQ=MONTHLY;BYDAY=${[1, 2, 3, 4].map((k) => k + BYDAY[s.d]).join(",")}${until}`]
      : [`RRULE:FREQ=WEEKLY;BYDAY=${BYDAY[s.d]}${until}`];
  };
  let calls = 0;

  // 1) Quitar series que ya no existen o cuyo horario ha cambiado
  for (const h of have) {
    const s = wantSlots.get(h.slot);
    const spec = h.spec ? JSON.parse(h.spec) : {};
    if (!s || spec.structure !== structure(s)) {
      await gfetch(env, `/${h.event_id}?sendUpdates=all`, { method: "DELETE" }); calls++;
      await env.DB.prepare(`DELETE FROM gcal_events WHERE src = ? AND ref_id = ? AND slot = ?`).bind(src, ref, h.slot).run();
    }
  }
  if (!want) return calls;
  const kept = new Map(have.filter((h) => { const s = wantSlots.get(h.slot); return s && JSON.parse(h.spec || "{}").structure === structure(s); }).map((h) => [h.slot, h]));

  // 2) Crear o actualizar cada serie
  let meet = want.meet;
  for (const [key, s] of wantSlots) {
    const body = {
      summary: want.title, description: description(),
      attendees: want.attendees.map((email) => ({ email })),
      guestsCanSeeOtherGuests: false, guestsCanInviteOthers: false, guestsCanModify: false
    };
    const h = kept.get(key);
    const light = JSON.stringify({ title: want.title, meet, attendees: want.attendees, desc: 2 });
    if (h) {
      const old = JSON.parse(h.spec || "{}");
      if (untilOf(h) !== (want.until || null)) {
        // Baja pedida o anulada: se acorta o se alarga la misma serie, sin cancelar y volver a invitar
        const res = await gfetch(env, `/${h.event_id}?sendUpdates=all`, { method: "PATCH", body: JSON.stringify({ recurrence: recurrence(key, s) }) }); calls++;
        if (res.gone) { await env.DB.prepare(`DELETE FROM gcal_events WHERE src = ? AND ref_id = ? AND slot = ?`).bind(src, ref, key).run(); continue; }
        old.until = want.until || null;
        await env.DB.prepare(`UPDATE gcal_events SET spec = ? WHERE src = ? AND ref_id = ? AND slot = ?`).bind(JSON.stringify(old), src, ref, key).run();
        // Las clases sueltas canceladas o movidas que vuelven a existir
        const { results: ch } = await env.DB.prepare(`SELECT * FROM session_changes WHERE src = ? AND ref_id = ? AND orig >= ?`).bind(src, ref, today).all();
        for (const c of ch) if (isoWeekday(c.orig.slice(0, 10)) === s.d && c.orig.slice(11) === s.t && (!want.until || madridToUtc(c.orig) < want.until)) calls += await applyChange(env, h.event_id, s, c.orig, c.status, c.new_start);
      }
      if (old.light !== light) {
        const patch = { ...body };
        const res = await gfetch(env, `/${h.event_id}?sendUpdates=all`, { method: "PATCH", body: JSON.stringify(patch) }); calls++;
        // Alguien borró la serie en Google: se olvida y se vuelve a crear en la próxima sincronización
        if (res.gone) { await env.DB.prepare(`DELETE FROM gcal_events WHERE src = ? AND ref_id = ? AND slot = ?`).bind(src, ref, key).run(); continue; }
        await env.DB.prepare(`UPDATE gcal_events SET spec = ? WHERE src = ? AND ref_id = ? AND slot = ?`).bind(JSON.stringify({ structure: structure(s), light, day: old.day, until: want.until || null }), src, ref, key).run();
      }
      continue;
    }
    let day = firstDate(from, s.d);
    while (monthly && Math.ceil(Number(day.slice(8, 10)) / 7) > 4) day = addDays(day, 7);
    if (want.end && day > want.end) continue;
    if (want.until && madridToUtc(`${day}T${s.t}`) >= want.until) continue;
    const id = randomId();
    const ev = {
      id, ...body,
      start: { dateTime: `${day}T${s.t}:00`, timeZone: TZ }, end: { dateTime: `${day}T${addMinutes(s.t, s.m)}:00`, timeZone: TZ },
      recurrence: recurrence(key, s),
      reminders: { useDefault: true }
    };
    // Sin enlace propio: Google crea el Meet (sale como botón). Con enlace propio: va en «Ubicación»
    if (!meet) ev.conferenceData = { createRequest: { requestId: id, conferenceSolutionKey: { type: "hangoutsMeet" } } };
    else ev.location = meet;
    const created = await gfetch(env, `?sendUpdates=all&conferenceDataVersion=1`, { method: "POST", body: JSON.stringify(ev) }); calls++;
    // Si Google ha creado el Meet, se guarda como enlace fijo de la clase
    if (!meet && created.hangoutLink) {
      meet = created.hangoutLink;
      if (src === "g") await env.DB.prepare(`UPDATE groups_ SET meet_url = ? WHERE id = ? AND (meet_url IS NULL OR meet_url = '')`).bind(meet, ref).run();
      else await env.DB.prepare(`UPDATE enrollments SET private_meet = ? WHERE id = ? AND (private_meet IS NULL OR private_meet = '')`).bind(meet, ref).run();
    }
    await env.DB.prepare(`INSERT INTO gcal_events (src, ref_id, slot, event_id, spec) VALUES (?, ?, ?, ?, ?)`)
      .bind(src, ref, key, id, JSON.stringify({ structure: structure(s), day, until: want.until || null, light: JSON.stringify({ title: want.title, meet, attendees: want.attendees, desc: 2 }) })).run();
    // Volver a aplicar las clases sueltas canceladas o movidas de esta serie
    const { results: ch } = await env.DB.prepare(`SELECT * FROM session_changes WHERE src = ? AND ref_id = ? AND orig >= ?`).bind(src, ref, day).all();
    for (const c of ch) {
      if (isoWeekday(c.orig.slice(0, 10)) !== s.d || c.orig.slice(11) !== s.t) continue;
      calls += await applyChange(env, id, s, c.orig, c.status, c.new_start);
    }
  }
  await setS(env, "google_last_sync", String(Date.now()));
  return calls;
}

async function applyChange(env, eventId, slot, orig, status, newStart) {
  const q = new URLSearchParams({ originalStart: new Date(madridToUtc(orig)).toISOString().replace(/\.\d{3}Z$/, "Z"), showDeleted: "true" });
  const inst = await gfetch(env, `/${eventId}/instances?${q}`);
  const it = inst.items?.[0];
  if (!it) return 1;
  let patch;
  if (status === "cancelled") patch = { status: "cancelled" };
  else if (status === "moved") patch = { status: "confirmed", start: { dateTime: `${newStart}:00`, timeZone: TZ }, end: { dateTime: `${newStart.slice(0, 10)}T${addMinutes(newStart.slice(11), slot.m)}:00`, timeZone: TZ } };
  else patch = { status: "confirmed", start: { dateTime: `${orig}:00`, timeZone: TZ }, end: { dateTime: `${orig.slice(0, 10)}T${addMinutes(orig.slice(11), slot.m)}:00`, timeZone: TZ } };
  await gfetch(env, `/${it.id}?sendUpdates=all`, { method: "PATCH", body: JSON.stringify(patch) });
  return 2;
}

/* Cambio de una clase suelta: busca la serie de ese día y hora y aplica la excepción */
export async function syncSessionChange(env, src, ref, orig, status, newStart) {
  if (!(await getS(env, "google_token"))) return;
  const wd = isoWeekday(orig.slice(0, 10)), t = orig.slice(11);
  const row = await env.DB.prepare(`SELECT * FROM gcal_events WHERE src = ? AND ref_id = ? AND slot = ?`).bind(src, ref, `${wd}-${t}`).first();
  if (!row) return;
  const slot = { d: wd, t, m: 60 };
  const srcRow = src === "g" ? await env.DB.prepare(`SELECT slots FROM groups_ WHERE id = ?`).bind(ref).first() : await env.DB.prepare(`SELECT private_slots AS slots FROM enrollments WHERE id = ?`).bind(ref).first();
  const s = parseSlots(srcRow?.slots).find((x) => x.d === wd && x.t === t);
  if (s) slot.m = s.m;
  await applyChange(env, row.event_id, slot, orig, status, newStart);
}

/* Lista de fuentes con horario, para «Sincronizar todo» */
export async function allSources(env) {
  const [g, e, have] = await env.DB.batch([
    env.DB.prepare(`SELECT id FROM groups_`),
    env.DB.prepare(`SELECT id FROM enrollments WHERE private_n > 0`),
    env.DB.prepare(`SELECT DISTINCT src, ref_id FROM gcal_events`)
  ]);
  const set = new Set([...g.results.map((r) => "g" + r.id), ...e.results.map((r) => "e" + r.id), ...have.results.map((r) => r.src + r.ref_id)]);
  return [...set].map((k) => ({ src: k[0], ref: Number(k.slice(1)) }));
}
// Quien quiera enterarse de los errores de Google (el aviso técnico por email) se apunta aquí
let errorHook = null;
export const onGoogleError = (f) => { errorHook = f; };
export async function recordError(env, e) {
  await setS(env, "google_error", e ? `${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC · ${String(e.message || e).slice(0, 250)}` : null);
  if (e && errorHook) await errorHook(env, e).catch(() => {});
}

/* ---------- Tutorías: un evento suelto por reserva ---------- */
export async function createBookingEvent(env, { start, minutes, email, title, origin, description }) {
  const id = randomId();
  return gfetch(env, `?sendUpdates=all&conferenceDataVersion=1`, { method: "POST", body: JSON.stringify({
    id, summary: title, description: description || `${origin.replace(/^https?:\/\//, "")}/portal`,
    start: { dateTime: `${start}:00`, timeZone: TZ }, end: { dateTime: `${start.slice(0, 10)}T${addMinutes(start.slice(11), minutes)}:00`, timeZone: TZ },
    attendees: email ? [{ email }] : [], guestsCanSeeOtherGuests: false, guestsCanInviteOthers: false, guestsCanModify: false,
    conferenceData: { createRequest: { requestId: id, conferenceSolutionKey: { type: "hangoutsMeet" } } }, reminders: { useDefault: true }
  }) });
}
// Cambia un evento ya creado sin tocar su enlace de Meet
export async function updateBookingEvent(env, eventId, { start, minutes, title, description }) {
  return gfetch(env, `/${eventId}?sendUpdates=all`, { method: "PATCH", body: JSON.stringify({ summary: title, description,
    start: { dateTime: `${start}:00`, timeZone: TZ }, end: { dateTime: `${start.slice(0, 10)}T${addMinutes(start.slice(11), minutes)}:00`, timeZone: TZ } }) });
}
export async function deleteBookingEvent(env, eventId) {
  if (!(await getS(env, "google_token"))) return;
  await gfetch(env, `/${eventId}?sendUpdates=all`, { method: "DELETE" });
}

/* ---------- De Google al panel: clases canceladas o movidas directamente en Google Calendar ---------- */
const toLocal = (t) => t?.dateTime ? madridLocal(Date.parse(t.dateTime)) : null;
export async function pollGoogleChanges(env) {
  const since = Number(await getS(env, "google_poll")) || Date.now() - 864e5;
  const startedAt = Date.now();
  const { results: series } = await env.DB.prepare(`SELECT src, ref_id, slot, event_id FROM gcal_events`).all();
  const bySeries = new Map(series.map((r) => [r.event_id, r]));
  // Todas las tutorías de una vez: preguntar por cada evento del calendario agotaría el límite de consultas
  const byBooking = new Map((await env.DB.prepare(`SELECT * FROM bookings WHERE status = 'booked' AND gcal_id IS NOT NULL`).all()).results.map((b) => [b.gcal_id, b]));
  const byMc = new Map((await env.DB.prepare(`SELECT e.*, (SELECT COUNT(*) FROM mc_signups s WHERE s.date = e.date) AS n FROM mc_events e WHERE status = 'on' AND gcal_id IS NOT NULL`).all()).results.map((x) => [x.gcal_id, x]));
  let pageToken = "", pages = 0, changes = 0;
  do {
    const q = new URLSearchParams({ updatedMin: new Date(since - 120e3).toISOString(), showDeleted: "true", singleEvents: "false", maxResults: "250" });
    if (pageToken) q.set("pageToken", pageToken);
    const res = await gfetch(env, `?${q}`);
    for (const it of res.items || []) {
      // Una clase suelta de una serie (grupo o privadas)
      const ser = it.recurringEventId && bySeries.get(it.recurringEventId);
      if (ser && it.originalStartTime) {
        const orig = toLocal(it.originalStartTime);
        if (!orig) continue;
        const now_ = toLocal(it.start);
        if (it.status === "cancelled") {
          await env.DB.prepare(`INSERT INTO session_changes (src, ref_id, orig, status, new_start, created_at) VALUES (?, ?, ?, 'cancelled', NULL, ?)
            ON CONFLICT(src, ref_id, orig) DO UPDATE SET status = 'cancelled', new_start = NULL`).bind(ser.src, ser.ref_id, orig, Date.now()).run();
        } else if (now_ && now_ !== orig) {
          await env.DB.prepare(`INSERT INTO session_changes (src, ref_id, orig, status, new_start, created_at) VALUES (?, ?, ?, 'moved', ?, ?)
            ON CONFLICT(src, ref_id, orig) DO UPDATE SET status = 'moved', new_start = excluded.new_start`).bind(ser.src, ser.ref_id, orig, now_, Date.now()).run();
        } else {
          await env.DB.prepare(`DELETE FROM session_changes WHERE src = ? AND ref_id = ? AND orig = ?`).bind(ser.src, ser.ref_id, orig).run();
        }
        changes++;
        continue;
      }
      // Una masterclass borrada en Google: se cancela también en la web (el cron avisa a los apuntados)
      const mc = byMc.get(it.id);
      if (mc) {
        const st = toLocal(it.start);
        if (it.status === "cancelled") { await env.DB.prepare(`UPDATE mc_events SET status = 'cancelled' WHERE date = ?`).bind(mc.date).run(); changes++; }
        // Movida en Google. Si el panel aún no ha pasado allí su último cambio, manda el panel
        else if (st && st !== mc.start && (!mc.g_sig || mc.g_sig.startsWith(mc.start + "|"))) {
          await env.DB.prepare(`UPDATE mc_events SET start = ?, custom = 1, g_sig = CASE WHEN g_sig IS NULL THEN NULL ELSE ? || substr(g_sig, 17) END, moved_from = COALESCE(moved_from, ?) WHERE date = ?`).bind(st, st, mc.n ? mc.start : null, mc.date).run();
          changes++;
        }
        continue;
      }
      // Una tutoría borrada o movida en Google
      const bk = byBooking.get(it.id);
      if (bk) {
        if (it.status === "cancelled") await env.DB.prepare(`UPDATE bookings SET status = 'cancelled', cancelled_by = 'teacher' WHERE id = ?`).bind(bk.id).run();
        else { const st = toLocal(it.start); if (st && st !== bk.start) await env.DB.prepare(`UPDATE bookings SET start = ? WHERE id = ?`).bind(st, bk.id).run().catch(() => {}); }
        changes++;
      }
    }
    pageToken = res.nextPageToken || "";
  } while (pageToken && ++pages < 10);
  await setS(env, "google_poll", String(startedAt));
  return changes;
}
