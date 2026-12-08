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

  window.MP = { cache, typing, DATA, esc, safeUrl, richText, api, fmtSize, fmtDate, program, programLabel, MAX_FILE };
})();
