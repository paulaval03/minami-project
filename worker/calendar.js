/* Calendario de clases: genera las sesiones a partir del horario fijo
   (días y horas en hora de España) y aplica los cambios sueltos. */

export const TZ = "Europe/Madrid";
const DAY_MS = 864e5;
const DAYS = {
  es: ["", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"],
  en: ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
};

/* Slots: [{ d: 1-7 (lunes=1), t: "HH:MM", m: minutos }] */
export function parseSlots(v, max = 7) {
  let a;
  try { a = typeof v === "string" ? JSON.parse(v || "[]") : v || []; } catch { return []; }
  if (!Array.isArray(a)) return [];
  return a
    .map((s) => ({ d: Number(s.d), t: String(s.t || ""), m: Number(s.m) || 60 }))
    .filter((s) => s.d >= 1 && s.d <= 7 && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.t) && s.m >= 15 && s.m <= 240)
    .slice(0, max)
    .sort((a, b) => a.d - b.d || a.t.localeCompare(b.t));
}

/* Texto del horario a partir de los slots: «lunes y miércoles a las 10:00 (hora de España)» */
export function slotsText(slots, lang = "es") {
  if (!slots.length) return "";
  const en = lang === "en";
  const byTime = new Map();
  slots.forEach((s) => { const k = s.t; if (!byTime.has(k)) byTime.set(k, []); byTime.get(k).push(DAYS[en ? "en" : "es"][s.d]); });
  const join = (arr) => arr.length < 2 ? arr[0] : arr.slice(0, -1).join(", ") + (en ? " and " : " y ") + arr.at(-1);
  const parts = [...byTime.entries()].map(([t, days]) => en ? `${join(days)} at ${t}` : `${join(days)} a las ${t}`);
  const txt = parts.join("; ");
  return (en ? txt : txt.charAt(0).toUpperCase() + txt.slice(1)) + (en ? " (Spain time)" : " (hora de España)");
}

/* Hora de España → instante UTC (tiene en cuenta horario de verano/invierno) */
const fmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
function tzOffsetMs(ms) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(ms / 6e4) * 6e4;
}
export function madridToUtc(local) { // "YYYY-MM-DDTHH:MM"
  const [d, t] = local.split("T");
  const [y, mo, da] = d.split("-").map(Number), [h, mi] = t.split(":").map(Number);
  const guess = Date.UTC(y, mo - 1, da, h, mi);
  let ms = guess - tzOffsetMs(guess);
  ms = guess - tzOffsetMs(ms);
  return ms;
}
export function todayMadrid(ms = Date.now()) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
const addDays = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * DAY_MS).toISOString().slice(0, 10);
const isoWeekday = (iso) => { const w = new Date(iso + "T00:00:00Z").getUTCDay(); return w === 0 ? 7 : w; };

/* Genera las sesiones de una fuente (grupo o clases privadas) entre dos fechas (inclusive).
   changes: Map orig -> {status, new_start} */
export function expand({ src, ref, slots, start, end, from, to, changes }) {
  const out = [];
  const a = start && start > from ? start : from;
  const b = end && end < to ? end : to;
  if (!slots.length) return out;
  const push = (orig, s, ch) => {
    const local = ch && ch.status === "moved" && ch.new_start ? ch.new_start : orig;
    out.push({ uid: `${src}${ref}-${orig.replace(/[-:]/g, "")}`, src, ref, orig, local, minutes: s.m,
      status: ch ? ch.status : "scheduled", startMs: madridToUtc(local) });
  };
  for (let day = a; day <= b; day = addDays(day, 1)) {
    const wd = isoWeekday(day);
    for (const s of slots) {
      if (s.d !== wd) continue;
      const orig = `${day}T${s.t}`;
      push(orig, s, changes?.get(orig));
    }
  }
  // Clases de otras fechas que se han cambiado a un día de este periodo (p. ej. la del mes que viene, adelantada a mañana)
  for (const [orig, ch] of changes || []) {
    const day = orig.slice(0, 10), nd = ch.new_start?.slice(0, 10);
    if (ch.status !== "moved" || !nd || nd < from || nd > to || (day >= a && day <= b)) continue;
    if ((start && day < start) || (end && day > end)) continue;
    const s = slots.find((x) => x.d === isoWeekday(day) && x.t === orig.slice(11));
    if (s) push(orig, s, ch);
  }
  return out;
}

/* ---------- iCalendar ---------- */
const icsEsc = (s) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsDate = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
function fold(line) {
  // Líneas de 75 octetos como máximo (RFC 5545)
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = []; let cur = "", len = 0;
  for (const ch of line) {
    const l = new TextEncoder().encode(ch).length;
    if (len + l > (out.length ? 74 : 75)) { out.push(cur); cur = ""; len = 0; }
    cur += ch; len += l;
  }
  out.push(cur);
  return out.join("\r\n ");
}
export function buildIcs(name, events) {
  const stamp = icsDate(Date.now());
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MINAMI PROJECT//Clases//ES", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEsc(name)}`, `X-WR-TIMEZONE:${TZ}`, "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H"];
  for (const e of events) {
    L.push("BEGIN:VEVENT", `UID:${e.uid}@minami-project.com`, `DTSTAMP:${stamp}`,
      `DTSTART:${icsDate(e.startMs)}`, `DTEND:${icsDate(e.startMs + e.minutes * 6e4)}`,
      `SUMMARY:${icsEsc(e.title)}`);
    if (e.description) L.push(`DESCRIPTION:${icsEsc(e.description)}`);
    if (e.url) L.push(`LOCATION:${icsEsc(e.url)}`, `URL:${icsEsc(e.url)}`);
    if (e.status === "cancelled") L.push("STATUS:CANCELLED");
    L.push("END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}

/* Packs de privadas: cada día de clase se da las 4 primeras semanas del mes (si un mes tiene un 5.º lunes, ese no).
   Así un pack de 4 con un día a la semana son 4 clases, y uno de 8 con dos días son 8. Es la misma regla que se
   manda a Google Calendar (mensual, «1.º, 2.º, 3.º y 4.º lunes»). */
export function capPerMonth(list, n) {
  if (!n) return { kept: list, dropped: [] };
  const kept = [], dropped = [];
  for (const x of list) (Math.ceil(Number(x.orig.slice(8, 10)) / 7) <= 4 ? kept : dropped).push(x);
  return { kept, dropped };
}

/* Instante (ms) → "YYYY-MM-DDTHH:MM" en hora de España */
export function madridLocal(ms) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
