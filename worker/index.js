/* MINAMI PROJECT — Worker del área de alumnos.
   Sirve la web estática (env.ASSETS) y la API del portal en /api/*.
   Datos: D1 (env.DB). Archivos: Workers KV (env.FILES). */

const SESSION_DAYS = 30;
const INVITE_DAYS = 14;
const MAX_FILE = 20 * 1024 * 1024;           // 20 MB por archivo
const PBKDF2_ITER = 100000;
const PROGRAM_IDS = ["es-a1a2", "es-b11", "es-b12", "es-b2", "ja-n5", "ja-n4", "private"];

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
  `CREATE INDEX IF NOT EXISTS ix_enr_user ON enrollments(user_id)`,
  `CREATE INDEX IF NOT EXISTS ix_sess_user ON sessions(user_id)`,
  `CREATE INDEX IF NOT EXISTS ix_fail ON login_fails(email, ts)`
];
let schemaReady = false;
async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch(SCHEMA.map((s) => db.prepare(s)));
  schemaReady = true;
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
    `SELECT u.id, u.email, u.name, u.role, u.lang, u.active, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`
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
const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, lang: u.lang });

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

/* ---------- Visibilidad para un alumno ---------- */
async function studentScope(env, userId) {
  const { results: enr } = await env.DB.prepare(
    `SELECT e.*, g.name AS g_name, g.schedule_es, g.schedule_en, g.meet_url, g.start_date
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

/* ---------- Rutas ---------- */
async function api(req, env, url) {
  const path = url.pathname.replace(/\/+$/, "");
  const m = req.method;
  const seg = path.split("/").slice(2); // tras /api

  // Protección CSRF: toda escritura debe venir de nuestra propia web
  if (m !== "GET" && m !== "HEAD") {
    const origin = req.headers.get("origin");
    if (!origin || origin !== url.origin) return err(403, "bad_origin");
  }

  await ensureSchema(env.DB);

  /* --- Públicas --- */
  if (path === "/api/status" && m === "GET") {
    const admin = await env.DB.prepare(`SELECT id FROM users WHERE role = 'admin' LIMIT 1`).first();
    return json({ needsSetup: !admin, setupEnabled: !!env.SETUP_KEY });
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

  if (path === "/api/invite" && m === "GET") {
    const tok = url.searchParams.get("t") || "";
    const row = await env.DB.prepare(`SELECT u.name, u.email, u.lang, i.expires_at FROM invites i JOIN users u ON u.id = i.user_id WHERE i.token = ?`)
      .bind(await sha256(tok)).first();
    if (!row || row.expires_at < now()) return err(404, "invite_invalid");
    return json({ name: row.name, email: row.email, lang: row.lang });
  }

  if (path === "/api/activate" && m === "POST") {
    const b = await body(req);
    const password = typeof b.password === "string" ? b.password : "";
    if (password.length < 10 || password.length > 500) return err(400, "weak_password");
    const th = await sha256(str(b.token, 200));
    const row = await env.DB.prepare(`SELECT * FROM invites WHERE token = ?`).bind(th).first();
    if (!row || row.expires_at < now()) return err(404, "invite_invalid");
    await env.DB.batch([
      env.DB.prepare(`UPDATE users SET pw = ?, active = 1 WHERE id = ?`).bind(await hashPassword(password), row.user_id),
      env.DB.prepare(`DELETE FROM invites WHERE user_id = ?`).bind(row.user_id),
      env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(row.user_id)
    ]);
    return json({ ok: true }, 200, { "set-cookie": await startSession(env, row.user_id) });
  }

  /* --- Con sesión --- */
  const user = await currentUser(req, env);
  if (!user) return err(401, "unauthorized");

  if (path === "/api/me" && m === "GET") return json({ user: publicUser(user) });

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
      enrollments: scope.enr.map((e) => ({
        id: e.id, program: e.program, private_n: e.private_n, private_schedule: e.private_schedule, private_meet: e.private_meet,
        group: e.group_id ? { name: e.g_name, schedule_es: e.schedule_es, schedule_en: e.schedule_en, meet_url: e.meet_url, start_date: e.start_date } : null
      })),
      materials, assignments
    });
  }

  if (seg[0] === "assignments" && seg[2] === "submit" && m === "POST") {
    const a = await canSeeItem(env, "assignments", Number(seg[1]), user.id);
    if (!a) return err(404, "not_found");
    const prev = await env.DB.prepare(`SELECT corrected_at FROM submissions WHERE assignment_id = ? AND user_id = ?`).bind(a.id, user.id).first();
    if (prev && prev.corrected_at) return err(409, "already_corrected");
    const b = await body(req);
    const r = await env.DB.prepare(
      `INSERT INTO submissions (assignment_id, user_id, text, submitted_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(assignment_id, user_id) DO UPDATE SET text = excluded.text, submitted_at = excluded.submitted_at RETURNING id`
    ).bind(a.id, user.id, str(b.text, 20000), now()).first();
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
      env.DB.prepare(`SELECT id, email, name, lang, active, notes, pw IS NOT NULL AS activated, created_at FROM users WHERE role = 'student' ORDER BY name COLLATE NOCASE`),
      env.DB.prepare(`SELECT * FROM groups_ ORDER BY active DESC, program, name`),
      env.DB.prepare(`SELECT * FROM enrollments ORDER BY id`),
      env.DB.prepare(`SELECT (SELECT COUNT(*) FROM submissions WHERE corrected_at IS NULL) AS pending`)
    ]);
    return json({ students: users.results, groups: groups.results, enrollments: enr.results, pending: counts.results[0].pending });
  }

  /* Alumnos */
  if (R[0] === "students" && !R[1] && m === "POST") {
    const b = await body(req);
    const email = str(b.email, 200).toLowerCase(), name = str(b.name, 120);
    if (!validEmail(email) || !name) return err(400, "invalid");
    const exists = await env.DB.prepare(`SELECT id FROM users WHERE email = ?`).bind(email).first();
    if (exists) return err(409, "email_exists");
    const u = await env.DB.prepare(`INSERT INTO users (email, name, lang, notes, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id`)
      .bind(email, name, b.lang === "en" ? "en" : "es", str(b.notes, 2000), now()).first();
    return json({ ok: true, id: u.id, invite: await newInvite(env, u.id) });
  }
  if (R[0] === "students" && R[1] && !R[2] && m === "PUT") {
    const b = await body(req);
    const email = str(b.email, 200).toLowerCase(), name = str(b.name, 120);
    if (!validEmail(email) || !name) return err(400, "invalid");
    const clash = await env.DB.prepare(`SELECT id FROM users WHERE email = ? AND id != ?`).bind(email, id).first();
    if (clash) return err(409, "email_exists");
    const active = b.active === false ? 0 : 1;
    const stmts = [env.DB.prepare(`UPDATE users SET email = ?, name = ?, lang = ?, notes = ?, active = ? WHERE id = ? AND role = 'student'`)
      .bind(email, name, b.lang === "en" ? "en" : "es", str(b.notes, 2000), active, id)];
    if (!active) stmts.push(env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(id));
    await env.DB.batch(stmts);
    return json({ ok: true });
  }
  if (R[0] === "students" && R[1] && R[2] === "invite" && m === "POST") {
    const u = await env.DB.prepare(`SELECT id FROM users WHERE id = ? AND role = 'student'`).bind(id).first();
    if (!u) return err(404, "not_found");
    return json({ ok: true, invite: await newInvite(env, id) });
  }
  if (R[0] === "students" && R[1] && !R[2] && m === "DELETE") {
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
    return json({ ok: true });
  }

  /* Matrículas (lo que tiene contratado) */
  if (R[0] === "enrollments") {
    if (m === "DELETE" && R[1]) {
      await env.DB.prepare(`DELETE FROM enrollments WHERE id = ?`).bind(id).run();
      return json({ ok: true });
    }
    if ((m === "POST" && !R[1]) || (m === "PUT" && R[1])) {
      const b = await body(req);
      if (!PROGRAM_IDS.includes(b.program)) return err(400, "invalid");
      const privateN = [0, 4, 8].includes(Number(b.private_n)) ? Number(b.private_n) : 0;
      if (b.program === "private" && !privateN) return err(400, "invalid");
      const meet = str(b.private_meet, 500);
      if (meet && !validUrl(meet)) return err(400, "invalid_url");
      const vals = [b.program, intOrNull(b.group_id), privateN, str(b.private_schedule, 500), meet];
      if (m === "POST") {
        const u = await env.DB.prepare(`SELECT id FROM users WHERE id = ? AND role = 'student'`).bind(intOrNull(b.user_id)).first();
        if (!u) return err(400, "invalid");
        await env.DB.prepare(`INSERT INTO enrollments (program, group_id, private_n, private_schedule, private_meet, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
          .bind(...vals, u.id, now()).run();
      } else {
        await env.DB.prepare(`UPDATE enrollments SET program = ?, group_id = ?, private_n = ?, private_schedule = ?, private_meet = ? WHERE id = ?`)
          .bind(...vals, id).run();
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
      return json({ ok: true });
    }
    if ((m === "POST" && !R[1]) || (m === "PUT" && R[1])) {
      const b = await body(req);
      const name = str(b.name, 120), meet = str(b.meet_url, 500);
      if (!name || !PROGRAM_IDS.includes(b.program) || b.program === "private") return err(400, "invalid");
      if (meet && !validUrl(meet)) return err(400, "invalid_url");
      const vals = [name, b.program, str(b.schedule_es, 500), str(b.schedule_en, 500), meet, str(b.start_date, 10), b.active === false ? 0 : 1];
      if (m === "POST") await env.DB.prepare(`INSERT INTO groups_ (name, program, schedule_es, schedule_en, meet_url, start_date, active) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(...vals).run();
      else await env.DB.prepare(`UPDATE groups_ SET name = ?, program = ?, schedule_es = ?, schedule_en = ?, meet_url = ?, start_date = ?, active = ? WHERE id = ?`).bind(...vals, id).run();
      return json({ ok: true });
    }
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
      if (m === "POST") await env.DB.prepare(`INSERT INTO assignments (program, group_id, user_id, unit, title, instructions, due, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(...vals, now()).run();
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
      await env.DB.prepare(`UPDATE submissions SET feedback = ?, corrected_at = ? WHERE id = ?`)
        .bind(str(b.feedback, 20000), b.reopen ? null : now(), id).run();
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
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await api(req, env, url);
      } catch (e) {
        console.error(e);
        return err(500, "server_error");
      }
    }
    return env.ASSETS.fetch(req);
  }
};
