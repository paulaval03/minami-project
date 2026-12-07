/* Utilidades compartidas del área de alumnos y del panel */
(function () {
  "use strict";
  const DATA = JSON.parse(document.getElementById("portal-data").textContent);

  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // Solo enlaces http(s); cualquier otra cosa se anula
  const safeUrl = (u) => { try { const x = new URL(u); return x.protocol === "https:" || x.protocol === "http:" ? x.href : "#"; } catch { return "#"; } };
  // Texto con saltos de línea y enlaces clicables, siempre escapado
  const richText = (t) => esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>').replace(/\n/g, "<br>");

  async function api(path, opts = {}) {
    const init = { method: opts.method || "GET", credentials: "same-origin", headers: {} };
    if (opts.json !== undefined) { init.body = JSON.stringify(opts.json); init.headers["content-type"] = "application/json"; }
    if (opts.file) {
      init.body = opts.file;
      init.headers["content-type"] = opts.file.type || "application/octet-stream";
      init.headers["x-filename"] = encodeURIComponent(opts.file.name);
    }
    const r = await fetch(path, init);
    let data = {};
    try { data = await r.json(); } catch {}
    if (!r.ok) { const e = new Error(data.error || "http_" + r.status); e.status = r.status; e.code = data.error; throw e; }
    return data;
  }

  const fmtSize = (n) => !n ? "" : n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + " KB" : (n / 1048576).toFixed(1).replace(".", ",") + " MB";
  const fmtDate = (d, lang) => {
    if (!d) return "";
    const date = typeof d === "number" ? new Date(d) : new Date(d + "T12:00:00");
    return date.toLocaleDateString(lang === "en" ? "en-GB" : "es-ES", { day: "numeric", month: "long", year: "numeric" });
  };
  const program = (id) => DATA.programs.find((p) => p.id === id) || { id, level: "", name: id };
  const programLabel = (id, lang) => {
    if (id === "private") return lang === "en" ? "Private classes" : "Clases privadas";
    const p = program(id);
    const l = p.lang === "ja" ? (lang === "en" ? "Japanese" : "Japonés") : (lang === "en" ? "Spanish" : "Español");
    return `${l} ${p.level} · ${p.name}`;
  };
  const MAX_FILE = 20 * 1024 * 1024;

  window.MP = { DATA, esc, safeUrl, richText, api, fmtSize, fmtDate, program, programLabel, MAX_FILE };
})();
