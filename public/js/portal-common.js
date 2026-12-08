/* Utilidades compartidas del área de alumnos y del panel */
(function () {
  "use strict";
  const DATA = JSON.parse(document.getElementById("portal-data").textContent);

  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // Solo enlaces http(s); cualquier otra cosa se anula
  const safeUrl = (u) => { try { const x = new URL(u); return x.protocol === "https:" || x.protocol === "http:" ? x.href : "#"; } catch { return "#"; } };
  // Texto con saltos de línea y enlaces clicables, siempre escapado
  const richText = (t) => esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>').replace(/\n/g, "<br>");

  // Respuesta visual inmediata: el botón pulsado gira y arriba aparece una barra de carga
  let lastHit = null, pending = 0;
  const hit = (el) => { if (el) lastHit = { el, t: performance.now() }; };
  document.addEventListener("click", (e) => hit(e.target.closest("button, a.btn, [data-tab]")), true);
  document.addEventListener("submit", (e) => hit(e.submitter || e.target.querySelector("button[type=submit]")), true);
  function busy(on, el) {
    pending += on ? 1 : -1;
    document.body.classList.toggle("mp-loading", pending > 0);
    if (!el) return;
    const n = (Number(el.dataset.busy) || 0) + (on ? 1 : -1);
    el.dataset.busy = n > 0 ? n : "";
    el.classList.toggle("is-busy", n > 0);
    if (n > 0) el.setAttribute("aria-busy", "true"); else el.removeAttribute("aria-busy");
  }

  async function api(path, opts = {}) {
    if (!opts.quiet) {
      const el = lastHit && performance.now() - lastHit.t < 500 && lastHit.el.isConnected ? lastHit.el : null;
      busy(true, el);
      try { return await call(path, opts); } finally { busy(false, el); }
    }
    return call(path, opts);
  }
  async function call(path, opts) {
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

  // Copia de la última pantalla para pintar al instante al volver (solo en esta pestaña del navegador)
  const cache = {
    get(k) { try { return JSON.parse(sessionStorage.getItem("mpc:" + k) || "null"); } catch { return null; } },
    set(k, v) { try { sessionStorage.setItem("mpc:" + k, JSON.stringify(v)); } catch {} },
    clear() { try { Object.keys(sessionStorage).filter((k) => k.startsWith("mpc:")).forEach((k) => sessionStorage.removeItem(k)); } catch {} }
  };
  // ¿Está la persona escribiendo en algo? Entonces no se repinta debajo de ella
  const typing = () => { const a = document.activeElement; return !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !a.closest(".chat-panel, .adm-conv"); };

  // Iconos de la barra de navegación (trazo simple, heredan el color del texto)
  const P = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
    cal: '<rect x="3" y="4.5" width="18" height="16.5" rx="2"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
    book: '<path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H20v15H5.5A1.5 1.5 0 0 0 4 19.5zM4 19.5A1.5 1.5 0 0 0 5.5 21H20"/><path d="M8 7.5h8"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14a6.5 6.5 0 0 1 3.5 6"/>',
    check: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="m8 12 3 3 5-6"/>',
    more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
    folder: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/>',
    grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1"/><rect x="13.5" y="3.5" width="7" height="7" rx="1"/><rect x="3.5" y="13.5" width="7" height="7" rx="1"/><rect x="13.5" y="13.5" width="7" height="7" rx="1"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>'
  };
  const icon = (k) => `<svg class="ico" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[k] || ""}</svg>`;

  window.MP = { cache, typing, icon, DATA, esc, safeUrl, richText, api, fmtSize, fmtDate, program, programLabel, MAX_FILE };
})();
