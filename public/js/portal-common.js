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
    const init = { method: opts.method || "GET", credentials: "same-origin", headers: { ...(opts.headers || {}) } };
    if (opts.json !== undefined) { init.body = JSON.stringify(opts.json); init.headers["content-type"] = "application/json"; }
    if (opts.file) {
      init.body = opts.file;
      init.headers["content-type"] = opts.file.type || "application/octet-stream";
      init.headers["x-filename"] = encodeURIComponent(opts.file.name);
    }
    const r = await fetch(path, init);
    let data = {};
    try { data = await r.json(); } catch {}
    if (!r.ok) { const e = new Error(data.error || "http_" + r.status); e.status = r.status; e.code = data.error; e.data = data; throw e; }
    return data;
  }

  const fmtSize = (n) => !n ? "" : n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + " KB" : (document.documentElement.lang === "en" ? (n / 1048576).toFixed(1) : (n / 1048576).toFixed(1).replace(".", ",")) + " MB";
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
  const CITY_ES = { Madrid: "Madrid", London: "Londres", Paris: "París", Berlin: "Berlín", Rome: "Roma", Brussels: "Bruselas", Lisbon: "Lisboa", Dublin: "Dublín", Zurich: "Zúrich", Vienna: "Viena", Warsaw: "Varsovia", Prague: "Praga", Athens: "Atenas", Stockholm: "Estocolmo", Copenhagen: "Copenhague", Moscow: "Moscú", Istanbul: "Estambul", Amsterdam: "Ámsterdam", Tokyo: "Tokio", Seoul: "Seúl", Shanghai: "Shanghái", Hong_Kong: "Hong Kong", Singapore: "Singapur", Dubai: "Dubái", Amman: "Amán", Cairo: "El Cairo", Kolkata: "Calcuta", Calcutta: "Calcuta", Sydney: "Sídney", New_York: "Nueva York", Los_Angeles: "Los Ángeles", Mexico_City: "Ciudad de México", Sao_Paulo: "São Paulo", Bogota: "Bogotá", Havana: "La Habana", Canary: "Canarias" };
  const tzCity = (tz, lang) => { const c = String(tz || "").split("/").pop(); return (lang !== "en" && CITY_ES[c]) || c.replace(/_/g, " "); };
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
    clip: '<path d="m20.5 11.5-8.3 8.3a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/>',
    send: '<path d="M4 12 20 4l-6 16-3-7z"/><path d="m11 13 9-9"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>'
  };
  const icon = (k) => `<svg class="ico" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[k] || ""}</svg>`;

  // Instalar como app: Android/ordenador con el aviso del navegador; iPhone con «Añadir a pantalla de inicio»
  let deferred = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; document.dispatchEvent(new Event("mp-installable")); });
  window.addEventListener("appinstalled", () => { deferred = null; document.dispatchEvent(new Event("mp-installable")); });
  const install = {
    standalone: () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true,
    ios: () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1),
    can: () => !!deferred,
    async prompt() { if (!deferred) return false; deferred.prompt(); const r = await deferred.userChoice.catch(() => ({})); deferred = null; return r.outcome === "accepted"; }
  };
  // Bloque «Instala la app». T: textos {title, lead, btn, ios, other, later}. banner: versión que se puede cerrar
  const installHtml = (T, banner) => {
    if (install.standalone()) return "";
    if (banner) { try { if (localStorage.getItem("mp-inst-x")) return ""; } catch {} if (!(install.can() || install.ios()) || innerWidth > 760) return ""; }
    const how = install.can() ? `<button type="button" class="btn btn-ink p-small" data-install>${esc(T.btn)}</button>` : `<p class="small">${esc(install.ios() ? T.ios : T.other)}</p>`;
    return `<div class="p-install ${banner ? "is-banner" : ""}"><img src="/icons/icon-192.png" alt="" width="44" height="44"><div><strong>${esc(T.title)}</strong><p class="small muted">${esc(T.lead)}</p>${how}</div>
      ${banner ? `<button type="button" class="chat-x" data-install-x aria-label="${esc(T.later)}">×</button>` : ""}</div>`;
  };
  document.addEventListener("click", async (e) => {
    if (e.target.closest("[data-install]")) { await install.prompt(); document.querySelectorAll(".p-install").forEach((x) => x.remove()); }
    if (e.target.closest("[data-install-x]")) { try { localStorage.setItem("mp-inst-x", "1"); } catch {} e.target.closest(".p-install")?.remove(); }
  });
  if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("/portal/sw.js", { scope: "/portal/" }).catch(() => {}));

  // Contenido de un mensaje del chat: texto, imagen o archivo adjunto
  const chatBody = (x) => {
    const f = x.file;
    if (!f) return `<div class="chat-b">${richText(x.body)}</div>`;
    const auto = x.body === "📎 " + f.name;
    const att = f.local ? `<span class="chat-file">${icon("folder")}<span>${esc(f.name)}</span></span>`
      : /^image\/(png|jpe?g|gif|webp|heic)$/i.test(f.mime || "") ? `<a class="chat-imgl" href="${esc(f.url)}" target="_blank" rel="noopener"><img class="chat-img" src="${esc(f.url)}" alt="${esc(f.name)}" loading="lazy"></a>`
      : `<a class="chat-file" href="${esc(f.url)}">${icon("folder")}<span>${esc(f.name)}<small>${esc(fmtSize(f.size))}</small></span></a>`;
    const img = att.indexOf("chat-imgl") > -1;
    return `<div class="chat-b chat-hasfile${img ? " is-img" : ""}">${att}${auto ? "" : `<div class="chat-cap">${richText(x.body)}</div>`}</div>`;
  };
  // El cuadro de texto del chat crece con lo que escribes (hasta unas 5 líneas)
  document.addEventListener("input", (e) => {
    const ta = e.target;
    if (!ta.matches || !ta.matches("#chatInput, #convInput")) return;
    ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight + 2, 140) + "px";
    // La barra de desplazamiento solo aparece si el texto ya no cabe
    ta.style.overflowY = ta.scrollHeight > 140 ? "auto" : "hidden";
    const list = ta.closest(".chat-panel, .adm-conv")?.querySelector(".chat-list");
    if (list) list.scrollTop = list.scrollHeight;
  });
  document.addEventListener("submit", () => setTimeout(() => document.querySelectorAll("#chatInput, #convInput").forEach((ta) => { if (!ta.value) ta.style.height = ""; }), 0), true);
  // Lista de mensajes: separadores por día, mensajes seguidos agrupados y la hora solo al final de cada grupo
  function chatList(msgs, o) {
    const L = o.lang === "en" ? "en-GB" : "es-ES";
    const dayKey = (ms) => new Date(ms).toDateString();
    const today = dayKey(Date.now()), yest = dayKey(Date.now() - 864e5);
    const dayLabel = (ms) => { const k = dayKey(ms); if (k === today) return o.today; if (k === yest) return o.yesterday; const v = new Date(ms).toLocaleDateString(L, { weekday: "long", day: "numeric", month: "long" }); return v.charAt(0).toUpperCase() + v.slice(1); };
    const hm = (ms) => new Date(ms).toLocaleTimeString(L, { hour: "2-digit", minute: "2-digit" });
    const lastMine = [...msgs].reverse().find((x) => x.sender === o.mine && !x.state);
    let out = "", prevDay = "";
    msgs.forEach((x, i) => {
      const d = dayKey(x.at);
      if (d !== prevDay) { out += `<div class="chat-day"><span>${esc(dayLabel(x.at))}</span></div>`; prevDay = d; }
      const next = msgs[i + 1], prev = msgs[i - 1];
      const same = (a, b) => a && b && a.sender === b.sender && dayKey(a.at) === dayKey(b.at) && Math.abs(a.at - b.at) < 5 * 60e3;
      const endOfGroup = !same(x, next), startOfGroup = !same(prev, x);
      const meta = x.state === "sending" ? o.sending : x.state === "failed" ? o.failed
        : endOfGroup ? `${hm(x.at)}${lastMine && x.id === lastMine.id && o.seen >= x.id ? " · " + o.seenTxt : ""}` : "";
      out += `<div class="chat-msg chat-${x.sender}${x.sender === o.mine ? " is-mine" : " is-other"}${x.state ? " is-" + x.state : ""}${startOfGroup ? " g-start" : ""}${endOfGroup ? " g-end" : ""}">
        ${chatBody(x)}${meta ? `<div class="chat-t">${esc(meta)}</div>` : ""}</div>`;
    });
    return out;
  }
  const chatAttach = (label) => `<label class="chat-att" title="${esc(label)}" aria-label="${esc(label)}"><input type="file" class="chat-fin" hidden>${icon("clip")}</label>`;

  window.MP = { cache, typing, icon, install, installHtml, chatBody, chatAttach, chatList, DATA, esc, safeUrl, richText, api, fmtSize, fmtDate, program, programLabel, tzCity, MAX_FILE };
})();
