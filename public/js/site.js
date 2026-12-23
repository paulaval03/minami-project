/* MINAMI PROJECT — interactividad del navegador.
   Precios, cursos y enlaces de pago llegan desde src/data/site.js (bloque #site-data). */
(function () {
  "use strict";
  var D = JSON.parse(document.getElementById("site-data").textContent);
  var ES = D.lang === "es";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var eur = function (n) { return ES ? n + "\u00a0€" : "€" + n; };
  var perMonth = function (n) { return eur(n) + D.labels.perMonth; };
  var prog = function (id) { return D.programs.filter(function (p) { return p.id === id; })[0]; };
  var isActive = function (id) { var p = prog(id); return !!p && !p.soon; };
  var priceOf = function (id) { var p = prog(id); return p ? D.prices[p.price] : 0; };
  var addonPrice = function (a) { return a === "4" ? D.prices.priv4 : a === "8" ? D.prices.priv8 : 0; };
  var contactUrl = function (q) { return D.contactUrl + "?" + new URLSearchParams(q).toString(); };
  try { localStorage.setItem("minami-lang", D.lang); } catch (e) {}

  /* ---------- Cabecera y menú ---------- */
  var burger = $("#burger"), nav = $("#nav");
  if (burger) burger.addEventListener("click", function () {
    var o = !nav.classList.contains("open");
    nav.classList.toggle("open", o); burger.setAttribute("aria-expanded", String(o));
  });
  addEventListener("scroll", function () { $("#hdr").classList.toggle("scrolled", scrollY > 8); }, { passive: true });

  /* ---------- Precio fundador: se ofrece mientras queden plazas ---------- */
  var founderLeft = null; // null = aún no se sabe; se trata como disponible
  function founderOff(a) { // descuento mensual en euros de ese pack (0 si no hay o ya se han cubierto las plazas). Solo para las privadas por separado: sumadas a un curso no llevan descuento
    var F_ = D.founder;
    if (!F_ || !F_.enabled || founderLeft === 0 || !F_.prices || !F_.prices[a] || !F_.codes || !F_.codes[a]) return 0;
    return Math.max(0, addonPrice(a) - F_.prices[a]);
  }
  if (D.founder && D.founder.enabled && window.fetch && ($("#contactForm") || $(".founder-note") || $("[data-fp]") || $("[data-addp]"))) {
    fetch("/api/public/founder").then(function (r) { return r.ok ? r.json() : null; }).then(function (r) {
      if (!r || typeof r.left !== "number") return;
      founderLeft = r.left;
      if (!founderLeft) $$(".founder-note").forEach(function (n) { n.hidden = true; });
      if ($("#contactForm")) { drawPlans(); updateForm(); }
      drawFounderPrices();
    }).catch(function () {});
  }

  // Fichas de clases privadas: el precio con el descuento, mientras queden plazas
  function drawFounderPrices() {
    $$("[data-fp]").forEach(function (el) {
      var n = el.dataset.fp, off = founderOff(n), full = addonPrice(n);
      el.innerHTML = (off ? "<s>" + esc(eur(full)) + "</s> " : "") + esc(perMonth(full - off)) + (off ? ' <span class="badge">' + (ES ? "Precio fundador" : "Founding price") + "</span>" : "");
    });
    // Precios sueltos de las privadas en los textos
    $$("[data-addp]").forEach(function (el) {
      var n = el.dataset.addp, off = founderOff(n), full = addonPrice(n);
      el.innerHTML = (off ? "<s>" + esc(eur(full)) + "</s> " : "") + esc(perMonth(full - off));
    });
  }
  drawFounderPrices();

  /* ---------- Filtros de la página de precios ---------- */
  function setFilter(f) {
    $$("[data-f]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.f === f)); });
    $$("[data-group]").forEach(function (g) { g.hidden = !(f === "all" || g.dataset.group === f); });
  }
  $$("[data-f]").forEach(function (b) { b.addEventListener("click", function () { setFilter(b.dataset.f); }); });
  var qf = new URLSearchParams(location.search).get("f");
  if (qf && $("[data-f='" + qf + "']")) setFilter(qf);

  /* ---------- Fichas: sumar clases privadas al curso ---------- */
  document.addEventListener("change", function (e) {
    var r = e.target.closest && e.target.closest(".addon input");
    if (!r) return;
    var card = r.closest("[data-course]");
    $("[data-total]", card).textContent = perMonth(Number(card.dataset.base) + addonPrice(r.value));
    $("[data-buy]", card).href = contactUrl({ lang: "es", program: card.dataset.course, addon: r.value, intent: "book" });
  });

  /* ---------- Grupos abiertos en la página de cada curso: horario en la hora del visitante y plazas libres ---------- */
  var gSec = $("[data-groups]");
  if (gSec && window.fetch) {
    fetch("/api/public/groups").then(function (r) { return r.ok ? r.json() : { groups: [] }; }).then(function (res) {
      var list = res.groups.filter(function (g) { return g.program === gSec.dataset.groups; });
      if (!list.length) return;
      var L = ES ? "es-ES" : "en-GB", myTz = "";
      try { myTz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
      var offAt = function (tz, ms) {
        var o = {}; new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
          .formatToParts(new Date(ms)).forEach(function (x) { o[x.type] = x.value; });
        return Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour % 24, +o.minute) - Math.floor(ms / 6e4) * 6e4;
      };
      // Próxima vez que toca ese día y hora en España, en milisegundos UTC
      var nextUtc = function (slot, fromDay) {
        var base = new Date(fromDay + "T00:00:00Z"), add = ((slot.d % 7) - base.getUTCDay() + 7) % 7;
        var hm = slot.t.split(":"), local = Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + add, +hm[0], +hm[1]);
        var utc = local - offAt("Europe/Madrid", local); return local - offAt("Europe/Madrid", utc);
      };
      var today = new Date().toISOString().slice(0, 10);
      var fmt = function (ms, tz, o) { o.timeZone = tz; return new Date(ms).toLocaleString(L, o); };
      var join = function (a) { return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + (ES ? " y " : " and ") + a[a.length - 1]; };
      // «martes y jueves, 18:00–19:00»; si cada día va a una hora distinta, «martes 18:00–19:00 · jueves 19:00–20:00»
      var describe = function (g, tz) {
        var from = g.start_date && g.start_date > today ? g.start_date : today;
        var items = g.slots.map(function (sl) {
          var a = nextUtc(sl, from), b = a + sl.m * 6e4;
          return { day: fmt(a, tz, { weekday: "long" }), time: fmt(a, tz, { hour: "2-digit", minute: "2-digit" }) + "–" + fmt(b, tz, { hour: "2-digit", minute: "2-digit" }) };
        });
        var same = items.every(function (x) { return x.time === items[0].time; });
        return same ? join(items.map(function (x) { return x.day; })) + ", " + items[0].time : items.map(function (x) { return x.day + " " + x.time; }).join(" · ");
      };
      var CITY_ES = { Madrid: "Madrid", London: "Londres", Paris: "París", Berlin: "Berlín", Rome: "Roma", Brussels: "Bruselas", Lisbon: "Lisboa", Dublin: "Dublín", Zurich: "Zúrich", Vienna: "Viena", Warsaw: "Varsovia", Prague: "Praga", Athens: "Atenas", Stockholm: "Estocolmo", Copenhagen: "Copenhague", Moscow: "Moscú", Istanbul: "Estambul", Amsterdam: "Ámsterdam", Tokyo: "Tokio", Seoul: "Seúl", Shanghai: "Shanghái", Hong_Kong: "Hong Kong", Singapore: "Singapur", Dubai: "Dubái", Amman: "Amán", Cairo: "El Cairo", Kolkata: "Calcuta", Calcutta: "Calcuta", Sydney: "Sídney", New_York: "Nueva York", Los_Angeles: "Los Ángeles", Mexico_City: "Ciudad de México", Sao_Paulo: "São Paulo", Bogota: "Bogotá", Havana: "La Habana", Canary: "Canarias" };
      var city = myTz.split("/").pop(); city = (ES && CITY_ES[city]) || city.replace(/_/g, " ");
      var html = list.map(function (g) {
        var spain = describe(g, "Europe/Madrid"), mine = myTz ? describe(g, myTz) : spain;
        var started = !g.start_date || g.start_date <= today;
        var startTxt = started ? (ES ? "Ya ha empezado: puedes unirte" : "Already running: you can join")
          : (ES ? "Empieza el " : "Starts on ") + new Date(g.start_date + "T12:00:00Z").toLocaleDateString(L, { day: "numeric", month: "long", timeZone: "UTC" });
        var seats = g.seats <= 0 ? (ES ? "Completo" : "Full") : g.seats === 1 ? (ES ? "Queda 1 plaza" : "1 place left") : (ES ? "Quedan " + g.seats + " plazas" : g.seats + " places left");
        var dots = ""; for (var i = 0; i < g.max; i++) dots += '<span class="' + (i < g.max - g.seats ? "on" : "") + '"></span>';
        var note = (ES ? "Me interesa el grupo de los " : "I'm interested in the group on ") + spain + (ES ? " (hora de España)" : " (Spain time)") + (started ? "." : ", " + startTxt.toLowerCase() + ".");
        var url = new URL(gSec.dataset.book, location.href);
        url.searchParams.set("grupo", note);
        if (g.seats <= 0) url.searchParams.set("intent", "waitlist");
        return '<article class="grp' + (g.seats <= 0 ? " is-full" : "") + '">' +
          '<p class="grp-when"><strong>' + esc(cap(spain)) + "</strong> <span>" + (ES ? "hora de España" : "Spain time") + "</span></p>" +
          (mine !== spain ? '<p class="grp-local">' + (ES ? "En tu hora" : "Your time") + (city ? " (" + esc(city) + ")" : "") + ": <strong>" + esc(mine) + "</strong></p>" : "") +
          '<p class="grp-start">' + esc(startTxt) + "</p>" +
          '<div class="grp-seats"><span class="grp-dots" aria-hidden="true">' + dots + "</span> " + esc(seats) + "</div>" +
          '<a class="btn ' + (g.seats <= 0 ? "" : "btn-ink") + '" href="' + esc(url.pathname + url.search) + '">' + (g.seats <= 0 ? (ES ? "Apuntarme a la lista de espera" : "Join the waiting list") : (ES ? "Reservar en este grupo" : "Book this group")) + "</a></article>";
      }).join("");
      $(".grp-list", gSec).innerHTML = html;
      gSec.hidden = false;
    }).catch(function () {});
  }
  function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }

  /* ---------- Envío de formularios (Formspree / Tally) ---------- */
  function send(endpoint, data) {
    if (!endpoint) return Promise.resolve({ test: true });
    return fetch(endpoint, { method: "POST", headers: { Accept: "application/json" }, body: data })
      .then(function (r) { if (!r.ok) throw new Error("send"); return {}; });
  }
  function validEmail(f) { return f.email.value && f.email.validity.valid; }

  /* ---------- Masterclass: próximas fechas y apuntarse ---------- */
  var mcForm = $("#mcForm"), mcList = [];
  function mcWhen(x, tz, o) { o.timeZone = tz; return new Date(x.startMs).toLocaleString(ES ? "es-ES" : "en-GB", o); }
  var MY_TZ = ""; try { MY_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
  function mcLocal(x) { // «Tokio: jueves 04:00», solo si vive en otra zona horaria
    var o = function () { return { weekday: "long", hour: "2-digit", minute: "2-digit" }; };
    return MY_TZ && mcWhen(x, MY_TZ, o()) !== mcWhen(x, "Europe/Madrid", o()) ? mcWhen(x, MY_TZ, o()) : "";
  }
  function mcDay(x) { return cap(mcWhen(x, "Europe/Madrid", { weekday: "long", day: "numeric", month: "long" })); }
  var mcHour = function (x) { return mcWhen(x, "Europe/Madrid", { hour: "2-digit", minute: "2-digit" }); };
  var mcInfo = function (x) { // tema de la lista o escrito en el panel
    var o = x.own, l = ES ? "es" : "en";
    return o ? { lang: o.lang, scope: o.scope, title: o.title[l], take: o.take[l] } : D.mc.filter(function (m) { return m.id === x.mc; })[0] || {};
  };
  function drawMc(sel) {
    var box = $("#mcDates"); if (!box) return;
    box.innerHTML = mcList.map(function (x) {
      var m = mcInfo(x), full = x.left <= 0, loc = mcLocal(x);
      return '<label class="bk-plan"><input type="radio" name="date" value="' + esc(x.date) + '"' + (full ? " disabled" : x.date === sel ? " checked" : "") + '><span class="mc-day">' + esc(mcDay(x)) + '</span><span class="bk-kick">' + esc(mcHour(x)) + (ES ? " (hora de España)" : " (Spain time)") + (loc ? "<br>" + (ES ? "En tu hora: " : "Your time: ") + "<b>" + esc(loc) + "</b>" : "") + '</span><span class="bk-title">' + esc(m.title) + '</span><span class="bk-desc">' + esc((m.lang === "es" ? (ES ? "Español " : "Spanish ") : (ES ? "Japonés " : "Japanese ")) + (/^(Español|Japonés)$/.test(m.scope) ? "" : m.scope) + (x.minutes !== 60 ? " · " + x.minutes + " min" : "")) + '</span><span class="small muted">' +
        (full ? (ES ? "Completa" : "Full") : ES ? (x.left === 1 ? "Queda 1 plaza" : "Quedan " + x.left + " plazas") : x.left === 1 ? "1 place left" : x.left + " places left") + "</span></label>";
    }).join("");
  }
  function mcFail() { var b = $("#mcDates"); if (b) b.innerHTML = '<p class="full">' + (ES ? "Ahora mismo no puedo enseñarte las fechas. Recarga la página o escríbeme a " : "I can't show the dates right now. Reload the page or write to me at ") + '<a href="mailto:hola@minami-project.com">hola@minami-project.com</a>.</p>'; }
  function loadMc(sel) {
    return fetch("/api/public/masterclass", sel === undefined ? {} : { cache: "reload" }).then(function (r) { if (!r.ok) throw new Error("mc"); return r.json(); }).then(function (r) {
      mcList = r.sessions;
      if (!mcList.length) {
        var b = $("#mcDates"); if (b) b.innerHTML = '<p class="full">' + (ES ? "Ahora mismo no hay fechas abiertas. Escríbeme a " : "There are no open dates right now. Write to me at ") + '<a href="mailto:hola@minami-project.com">hola@minami-project.com</a>' + (ES ? " y te aviso de la próxima.</p>" : " and I'll let you know about the next one.</p>");
        return;
      }
      var n = mcList.filter(function (x) { return x.left > 0; })[0];
      if (n) $$("[data-mc-next]").forEach(function (el) { el.textContent = ES ? "Próxima: " + mcDay(n).toLowerCase() + ", " + mcHour(n) + " (hora de España)" : "Next: " + mcDay(n) + ", " + mcHour(n) + " (Spain time)"; });
      if (n) $$("[data-mc-date]").forEach(function (el) {
        var part = function (o) { return esc(cap(mcWhen(n, "Europe/Madrid", o))); }, loc = mcLocal(n);
        el.innerHTML = "<b>" + part({ day: "numeric" }) + "</b><span><strong>" + part({ month: "long" }) + "</strong>" + part({ weekday: "long" }) + ", " + esc(mcHour(n)) + (ES ? " (hora de España)" : " (Spain time)") + (loc ? "<br>" + (ES ? "En tu hora: " : "Your time: ") + esc(loc) : "") + "</span>";
      });
      drawMc(sel);
    }).catch(mcFail);
  }
  if (window.fetch && (mcForm || $("[data-mc-next]"))) loadMc();
  if (mcForm) mcForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var err = $("#mcError"), r = mcForm.querySelector('[name="date"]:checked'), btn = $("#mcSubmit");
    if (!r) { err.textContent = ES ? "Elige un día." : "Pick a date."; $("#mcDates").scrollIntoView({ behavior: "smooth", block: "center" }); return; }
    if (!mcForm.name.value.trim()) { err.textContent = ES ? "Escribe tu nombre." : "Enter your name."; mcForm.name.focus(); return; }
    if (!validEmail(mcForm)) { err.textContent = ES ? "Escribe un email válido, por ejemplo nombre@correo.com." : "Enter a valid email, e.g. name@mail.com."; mcForm.email.focus(); return; }
    if (!mcForm.privacy.checked) { err.textContent = ES ? "Acepta la política de privacidad para continuar." : "Accept the privacy policy to continue."; return; }
    err.textContent = ""; if (btn.disabled) return; btn.disabled = true;
    var x = mcList.filter(function (y) { return y.date === r.value; })[0], email = mcForm.email.value.trim();
    fetch("/api/masterclass", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: r.value, name: mcForm.name.value.trim(), email: email, lang: D.lang, tz: MY_TZ, website: mcForm.website.value }) })
      .then(function (res) { return res.json().then(function (j) { if (!res.ok) throw new Error(j.error || "send"); }); })
      .then(function () {
        var m = mcInfo(x), loc = mcLocal(x), z = function (ms) { return new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, ""); };
        $("#mcOkTxt").textContent = (ES ? "Nos vemos el " + mcDay(x).toLowerCase() + " a las " + mcHour(x) + " (hora de España)" : "See you on " + mcDay(x) + " at " + mcHour(x) + " (Spain time)") + (loc ? (ES ? ", " + loc + " en tu hora" : ", " + loc + " your time") : "") + ". " +
          (ES ? "Te he enviado los detalles a " + email + ". Si no lo ves, mira en spam." : "I've sent the details to " + email + ". If you can't see it, check your spam folder.");
        $("#mcCal").href = "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent("MINAMI PROJECT · " + m.title) + "&dates=" + z(x.startMs) + "/" + z(x.startMs + x.minutes * 6e4) + "&details=" + encodeURIComponent(ES ? "El enlace de Google Meet está en el email de confirmación." : "The Google Meet link is in the confirmation email.");
        mcForm.hidden = true; var ok = $("#mcOk"); ok.classList.add("show"); ok.setAttribute("tabindex", "-1"); ok.focus();
      }).catch(function (e2) {
        btn.disabled = false;
        if (e2.message === "full" || e2.message === "not_available") { err.textContent = ES ? "Esa fecha acaba de completarse. Elige otra." : "That date has just filled up. Pick another one."; loadMc(null); return; }
        err.textContent = ES ? "No se ha podido enviar. Inténtalo de nuevo en un momento." : "It couldn't be sent. Please try again in a moment.";
      });
  });

  $$("[data-mini]").forEach(function (f) {
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var fd = new FormData(f); fd.append("lang", D.lang); fd.append("form", "newsletter");
      send(D.forms.newsletter, fd).then(function () { f.hidden = true; f.nextElementSibling.hidden = false; })
        .catch(function () { alert(ES ? "No se ha podido enviar. Inténtalo de nuevo en un momento." : "It couldn't be sent. Please try again in a moment."); });
    });
  });

  /* ---------- Formulario de reserva y contacto ---------- */
  var form = $("#contactForm");
  function formLang() { var r = form && form.querySelector('input[name="lang"]:checked'); return r ? r.value : ""; }
  /* Las opciones se eligen en tarjetas; #f-intent, #f-program y #f-addon guardan el valor */
  function priceHtml(full, off) { return (off ? "<s>" + esc(eur(full)) + "</s> " : "") + "<b>" + esc(eur(full - off)) + "</b>" + esc(D.labels.perMonth); }
  function drawPlans() {
    var lang = formLang(), cur = $("#f-program").value, ad = $("#f-addon").value, list = [];
    $("#bkPlanWrap").hidden = !lang;
    if (!lang) return;
    if (lang === "es") ["4", "8"].forEach(function (n) {
      var full = addonPrice(n), off = founderOff(n), per = (full - off) / Number(n), perTxt = Number.isInteger(per) ? String(per) : per.toFixed(2);
      list.push({ v: "private:" + n, kick: ES ? "Solo tú y la profesora" : "Just you and your teacher", title: ES ? n + " clases privadas al mes" : n + " private classes a month",
        desc: ES ? "Cualquier nivel, a tu ritmo. Sale a " + perTxt.replace(".", ",") + "\u00a0€ la clase de 50 min." : "Any level, at your pace. That's €" + perTxt + " per 50-min class.",
        price: priceHtml(full, off), on: cur === "private" && ad === n });
    });
    D.programs.forEach(function (p) {
      if (p.soon || p.lang !== lang) return; // «Próximamente» nunca se puede elegir
      list.push({ v: p.id + ":", kick: (ES ? "Curso en grupo · " : "Group course · ") + p.level, title: p.name, desc: p.tag, price: priceHtml(D.prices[p.price], 0), on: cur === p.id });
    });
    $("#bkPlans").innerHTML = list.map(function (x) {
      return '<label class="bk-plan"><input type="radio" name="plan" value="' + esc(x.v) + '"' + (x.on ? " checked" : "") + '><span class="bk-kick">' + esc(x.kick) + '</span><span class="bk-title">' + esc(x.title) + '</span><span class="bk-desc">' + esc(x.desc) + '</span><span class="bk-price">' + x.price + "</span></label>";
    }).join("");
    var f = $("#bkFounder"), show = lang === "es" && (founderOff("4") || founderOff("8"));
    f.hidden = !show;
    if (show) f.innerHTML = "<b>" + (ES ? "Precio fundador." : "Founding price.") + "</b> " + esc(founderLeft
      ? (ES ? (founderLeft === 1 ? "Queda 1" : "Quedan " + founderLeft) + " de " + D.founder.seats + " plazas en clases privadas por separado. Lo mantienes mientras sigas suscrito."
            : founderLeft + " of " + D.founder.seats + " places left on private classes on their own. You keep it for as long as you stay subscribed.")
      : (ES ? "En clases privadas por separado, para las " + D.founder.seats + " primeras personas. Lo mantienes mientras sigas suscrito." : "On private classes on their own, for the first " + D.founder.seats + " people. You keep it for as long as you stay subscribed."));
    drawExtras();
  }
  function drawExtras() {
    var ad = $("#f-addon").value;
    $("#bkExtras").innerHTML = ["0", "4", "8"].map(function (n) {
      return '<label><input type="radio" name="extra" value="' + n + '"' + (ad === n ? " checked" : "") + "> <span>" + (n === "0" ? (ES ? "Solo el curso" : "Course only") : (ES ? "+ " + n + " clases · " : "+ " + n + " classes · ") + priceHtml(addonPrice(n), 0)) + "</span></label>";
    }).join("");
  }
  function setMode(m) {
    $("#f-intent").value = m;
    $$("[data-mode]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.mode === m)); });
    $$("[data-only]").forEach(function (el) { el.hidden = el.dataset.only !== m; });
    if (m !== "book") { $("#f-program").value = ""; $("#f-addon").value = "0"; }
    openMsg(m !== "book" || !!form.message.value);
    drawPlans(); updateForm();
  }
  function openMsg(o) { $("#bkMsg").hidden = !o; $("#bkMsgOpen").hidden = o || $("#f-intent").value !== "book"; $("#bkMsgBtn").setAttribute("aria-expanded", String(o)); }
  function updateForm() {
    var lang = formLang(), p = $("#f-program").value, ad = $("#f-addon"), intent = $("#f-intent").value;
    var pr = prog(p);
    if (intent !== "book" || !lang || (pr && pr.lang !== lang) || (p === "private" && lang !== "es")) { p = $("#f-program").value = ""; pr = null; ad.value = "0"; }
    if (p === "private" && ad.value === "0") ad.value = "4";
    if (pr && pr.lang !== "es") ad.value = "0";
    $("#addonRow").hidden = !(intent === "book" && pr && pr.lang === "es");
    if ($("#bkPlanWrap")) $("#bkPlanWrap").hidden = intent !== "book" || !lang;
    var lines = [];
    if (intent === "book" && p) {
      if (p !== "private" && pr) lines.push([(ES ? "Curso " : "Course ") + pr.level, D.prices[pr.price]]);
      if (ad.value === "4") lines.push([ES ? "4 clases privadas de español" : "4 private Spanish classes", D.prices.priv4]);
      if (ad.value === "8") lines.push([ES ? "8 clases privadas de español" : "8 private Spanish classes", D.prices.priv8]);
    }
    var sum = $("#f-summary"), total = 0;
    if (lines.length) {
      total = lines.reduce(function (a, l) { return a + l[1]; }, 0);
      var off = p === "private" ? founderOff(ad.value) : 0, full = total;
      if (off) { lines.push([ES ? "Precio fundador" : "Founding price", -off]); total -= off; }
      sum.innerHTML = '<p class="lbl">' + (ES ? "Tu suscripción mensual" : "Your monthly subscription") + "</p><ul>" +
        lines.map(function (l) { return "<li" + (l[1] < 0 ? ' class="sum-off"' : "") + "><span>" + esc(l[0]) + "</span><span>" + (l[1] < 0 ? "−" : "") + esc(perMonth(Math.abs(l[1]))) + "</span></li>"; }).join("") +
        '</ul><p class="sum-total"><span>Total</span><span>' + (off ? "<s>" + esc(eur(full)) + "</s> " : "") + esc(perMonth(total)) + "</span></p>" +
        (off ? '<p class="small">' + (ES ? "Por ser de las " + esc(D.founder.seats) + " primeras personas, pagas este precio mientras mantengas la suscripción. El descuento se aplica solo al pagar." : "As one of the first " + esc(D.founder.seats) + " people, you pay this price for as long as you keep your subscription. The discount is applied automatically at checkout.") + "</p>" : "") + '<p class="small muted">' +
        (ES ? "Un solo cargo al mes, sin permanencia. El pago se hace en la página segura de Stripe." : "One monthly charge, no lock-in. Payment is made on Stripe's secure page.") + "</p>";
      sum.hidden = false;
    } else { sum.hidden = true; sum.innerHTML = ""; }
    var btn = $("#f-submit");
    btn.textContent = intent !== "book" ? (ES ? "Enviar" : "Send")
      : lines.length ? (ES ? "Continuar al pago · " : "Continue to payment · ") + perMonth(total) : (ES ? "Continuar al pago" : "Continue to payment");
  }
  function toggleMinor() {
    var r = form.querySelector('input[name="who"]:checked');
    $("#minorNote").hidden = !r || r.value !== "child";
  }
  if (form) {
    var q = new URLSearchParams(location.search);
    if (q.get("lang")) { var rl = form.querySelector('input[name="lang"][value="' + q.get("lang") + '"]'); if (rl) rl.checked = true; }
    var mode = ["book", "waitlist", "question"].indexOf(q.get("intent")) > -1 ? q.get("intent") : "book";
    var qp = q.get("program");
    if (qp && (qp === "private" || isActive(qp))) $("#f-program").value = qp;
    if (q.get("addon") && formLang() === "es") $("#f-addon").value = q.get("addon");
    if (q.get("who")) { var rw = form.querySelector('input[name="who"][value="' + q.get("who") + '"]'); if (rw) rw.checked = true; }
    if (q.get("grupo") && !form.message.value) form.message.value = q.get("grupo").slice(0, 300);
    if (q.get("addon") && !/^(0|4|8)$/.test(q.get("addon"))) $("#f-addon").value = "0";
    if (q.get("waitlist")) form.message.value = ES ? "Avísame cuando abra el curso " + q.get("waitlist") + "." : "Let me know when the " + q.get("waitlist") + " course opens.";
    toggleMinor(); setMode(mode); drawPlans();
    $$("[data-mode]").forEach(function (b) { b.addEventListener("click", function () { setMode(b.dataset.mode); }); });
    $("#bkMsgBtn").addEventListener("click", function () { openMsg(true); form.message.focus(); });

    form.addEventListener("change", function (e) {
      $("#formError").textContent = "";
      if (e.target.name === "lang") { updateForm(); drawPlans(); }
      if (e.target.name === "who") { toggleMinor(); if (e.target.value === "child") openMsg(true); }
      if (e.target.name === "plan") { var v = e.target.value.split(":"); $("#f-program").value = v[0]; $("#f-addon").value = v[1] || "0"; updateForm(); drawExtras(); }
      if (e.target.name === "extra") { $("#f-addon").value = e.target.value; updateForm(); }
    });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var err = $("#formError");
      if (form.intent.value === "book" && !form.program.value) { err.textContent = ES ? "Elige primero las clases que quieres." : "First choose the classes you want."; ($("#bkPlanWrap").hidden ? form : $("#bkPlanWrap")).scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      if (!form.name.value.trim()) { err.textContent = ES ? "Escribe tu nombre." : "Enter your name."; form.name.focus(); return; }
      if (!validEmail(form)) { err.textContent = ES ? "Escribe un email válido, por ejemplo nombre@correo.com." : "Enter a valid email, e.g. name@mail.com."; form.email.focus(); return; }
      if (!formLang()) { err.textContent = ES ? "Elige qué idioma quieres aprender." : "Choose which language you want to learn."; return; }
      var p = form.program.value, a = form.addon.value, intent = form.intent.value;
      if (p && p !== "private" && !isActive(p)) { err.textContent = ES ? "Ese nivel aún no está abierto." : "That level isn't open yet."; return; }
      if (formLang() !== "es" && (p === "private" || a !== "0")) { err.textContent = ES ? "Las clases privadas son solo de español." : "Private classes are Spanish only."; return; }
      if (!form.privacy.checked) { err.textContent = ES ? "Acepta la política de privacidad para enviar la solicitud." : "Accept the privacy policy to send your request."; return; }
      err.textContent = "";
      var fd = new FormData(form); fd.delete("plan"); fd.delete("extra"); fd.append("site_lang", D.lang); fd.append("form", "contacto");
      var key = p + ":" + (p === "private" ? a : a || "0");
      var link = intent === "book" && p ? D.paymentLinks[key] : "";
      var btn = $("#f-submit"); if (btn.disabled) return; btn.disabled = true;
      // Reserva: se guarda en nuestra web (no por Formspree). La profesora solo recibe un email: «Nueva matrícula» si paga
      // o «Reserva sin terminar» si al cabo de una hora no ha pagado. Consultas y lista de espera siguen yendo por Formspree.
      var sending = link
        ? fetch("/api/lead", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: form.name.value.trim(), email: form.email.value.trim(), lang: formLang(), site_lang: D.lang, program: p, addon: a, who: (form.querySelector('input[name="who"]:checked') || {}).value || "", message: form.message.value }) })
            .then(function (r) { if (!r.ok) throw new Error("lead"); }).catch(function () { return send(D.forms.contact, fd); })
        : send(D.forms.contact, fd);
      sending.then(function () {
        if (link) {
          // Stripe Payment Link: una sola suscripción con el curso y, si las hay, las clases privadas
          location.href = link + (link.indexOf("?") > -1 ? "&" : "?") + "prefilled_email=" + encodeURIComponent(form.email.value) +
            "&client_reference_id=" + encodeURIComponent(key.replace(":", "_") + "_" + D.lang) +
            "&locale=" + D.lang + // la página de pago, en el idioma de la web
            // Precio fundador (solo privadas por separado): el código se aplica solo (Stripe lo rechaza si ya se agotó)
            (key.indexOf("private:") === 0 && founderOff(a) ? "&prefilled_promo_code=" + encodeURIComponent(D.founder.codes[a]) : "");
          return;
        }
        form.hidden = true;
        var ok = $("#formOk"); ok.classList.add("show"); ok.setAttribute("tabindex", "-1"); ok.focus();
      }).catch(function () { btn.disabled = false; err.textContent = ES ? "No se ha podido enviar. Inténtalo de nuevo en un momento." : "It couldn't be sent. Please try again in a moment."; });
    });
    // Si vuelve atrás desde la página de pago, el botón tiene que estar activo otra vez
    window.addEventListener("pageshow", function () { var b = $("#f-submit"); if (b) b.disabled = false; });
  }

  /* ---------- Orientador de nivel ---------- */
  var finder = $("#finder"), F = { step: 0, lang: null, prog: null, addon: "0", who: null };
  function opt(v, title, desc) { return '<button type="button" class="opt" data-v="' + v + '"><b>' + esc(title) + "</b>" + (desc ? esc(desc) : "") + "</button>"; }
  function nextAfterWho() { return F.lang === "es" && isActive(F.prog) ? 3 : 4; }
  function back() { return '<button type="button" class="back" data-back>' + (ES ? "Volver" : "Back") + "</button>"; }
  function draw() {
    var h = "";
    $("#finderBar").style.width = (Math.min(F.step, 4) / 4 * 100) + "%";
    if (F.step === 0) {
      h = '<h2 id="finderTitle" style="font-size:1.8rem">' + (ES ? "¿Qué quieres aprender?" : "What do you want to learn?") + '</h2><div class="opts">' +
        opt("es", ES ? "Español" : "Spanish", ES ? "Para hablar, vivir o trabajar en español" : "To speak, live or work in Spanish") +
        opt("ja", ES ? "Japonés" : "Japanese", ES ? "Desde cero" : "From zero") + "</div>";
    } else if (F.step === 1) {
      var o = F.lang === "es"
        ? [["es-a1a2", ES ? "Empiezo desde cero o casi" : "I'm starting from zero, or nearly", ES ? "Me cuesta pedir un café o presentarme" : "Ordering a coffee or introducing myself is hard"],
           ["es-b11", ES ? "Entiendo bastante, pero me bloqueo al hablar" : "I understand a lot but freeze when speaking", ES ? "Traduzco mentalmente y me pierdo si hablan rápido" : "I translate in my head and get lost when people speak fast"],
           ["private", ES ? "Ya me defiendo bien o tengo un objetivo concreto" : "I already get by well, or I have a specific goal", ES ? "Nivel B1.2 o superior, un examen, el trabajo…" : "B1.2 or above, an exam, work…"]]
        : [["ja-n5", ES ? "Nunca he estudiado japonés" : "I've never studied Japanese", ES ? "O todavía no leo hiragana con soltura" : "Or I can't read hiragana comfortably yet"],
           ["ja-n4", ES ? "Leo kana y conozco lo básico" : "I read kana and know the basics", ES ? "He estudiado N5 o algo equivalente" : "I've done N5 or similar"]];
      h = '<h2 id="finderTitle" style="font-size:1.8rem">' + (ES ? "¿Qué frase te describe mejor?" : "Which sentence describes you best?") + '</h2><div class="opts">' +
        o.map(function (x) { return opt(x[0], x[1], x[2]); }).join("") + "</div>" + back();
    } else if (F.step === 2) {
      h = '<h2 id="finderTitle" style="font-size:1.8rem">' + (ES ? "¿Para quién es?" : "Who is it for?") + '</h2><div class="opts">' +
        opt("me", ES ? "Para mí" : "For me") + opt("child", ES ? "Para mi hijo o hija" : "For my child") + "</div>" + back();
    } else if (F.step === 3) {
      var c = priceOf(F.prog);
      h = '<h2 id="finderTitle" style="font-size:1.8rem">' + (ES ? "¿Cómo prefieres aprender?" : "How would you like to learn?") + '</h2><div class="opts">' +
        opt("0", (ES ? "En grupo · " : "In a group · ") + perMonth(c), ES ? "Hasta 6 personas de tu nivel, con conversación semanal y tutorías" : "Up to 6 people at your level, with weekly conversation and tutorials") +
        opt("p", (ES ? "Clases privadas · desde " : "Private classes · from ") + perMonth(addonPrice("4") - founderOff("4")), ES ? "Solo para ti, a tu ritmo y con temario a medida" : "Just you, at your own pace, with a syllabus made for you") +
        opt("4", (ES ? "Grupo + 4 privadas al mes · " : "Group + 4 private a month · ") + perMonth(c + addonPrice("4")), ES ? "Avanza con el grupo y resuelve tus dudas a solas" : "Move forward with the group and work on your own doubts one to one") +
        opt("8", (ES ? "Grupo + 8 privadas al mes · " : "Group + 8 private a month · ") + perMonth(c + addonPrice("8")), ES ? "Lo más intensivo" : "The most intensive option") + "</div>" + back();
    } else {
      var lv, name, desc, price, cta, q, soon = false;
      if (F.prog === "private" || F.addon === "p") {
        lv = F.addon === "p" ? prog(F.prog).level : "A1–C2"; name = ES ? "Clases privadas de español" : "Private Spanish classes";
        desc = ES ? "Temario 100 % personalizado según tus objetivos. Cualquier nivel." : "A fully personalised syllabus built around your goals. Any level.";
        price = [4, 8].map(function (n) { return n + (ES ? " clases: " : " classes: ") + perMonth(addonPrice(String(n)) - founderOff(String(n))); }).join(" · ");
        cta = ES ? "Reserva tus clases" : "Book your classes";
        q = { lang: "es", program: "private", addon: "4", intent: "book", who: F.who };
      } else {
        var p = prog(F.prog); lv = p.level; name = p.name; desc = p.for; soon = p.soon;
        if (soon) {
          cta = ES ? "Avísame cuando abra" : "Tell me when it opens";
          q = { lang: F.lang, intent: "waitlist", waitlist: p.level, who: F.who };
        } else {
          price = perMonth(priceOf(p.id) + addonPrice(F.addon)) + (F.addon !== "0" ? (ES ? " (curso + " + F.addon + " clases privadas)" : " (course + " + F.addon + " private classes)") : "");
          cta = ES ? "Reserva tu plaza" : "Book your place";
          q = { lang: F.lang, program: p.id, addon: F.addon, intent: "book", who: F.who };
        }
      }
      h = '<div class="result"><p class="muted" style="margin:0 0 .5rem">' + (ES ? "Tu punto de partida" : "Your starting point") + '</p><span class="lv">' + esc(lv) + "</span>" +
        (soon ? ' <span class="badge">' + esc(D.labels.soon) + "</span>" : "") +
        '<h2 id="finderTitle" style="font-size:1.6rem;margin:.4rem 0">' + esc(name) + "</h2><p>" + esc(desc) + "</p>" +
        (soon ? "<p>" + (ES ? "Este curso aún no está abierto. Te aviso en cuanto abra." : "This course isn't open yet. I'll let you know as soon as it opens.") + "</p>"
              : '<p class="price" style="font-family:var(--serif);font-weight:600">' + esc(price) + "</p>") +
        '<p class="small muted">' + (ES ? "Es una orientación. Confirmamos tu nivel en la masterclass o antes de empezar." : "This is a guide. We confirm your level in the masterclass or before you start.") + "</p>" +
        '<div class="btn-row"><a class="btn btn-ink" href="' + esc(contactUrl(q)) + '">' + esc(cta) + '</a><a class="btn" href="' + esc(D.freeUrl) + '">' + (ES ? "Probar gratis primero" : "Try it free first") + "</a></div>" +
        '<button type="button" class="back" data-restart>' + (ES ? "Empezar de nuevo" : "Start again") + "</button></div>";
    }
    var body = $("#finderBody"); body.innerHTML = h;
    var first = body.querySelector(".opt, .btn-ink"); if (first) first.focus({ preventScroll: true });
  }
  function openFinder(lang) {
    F = { step: lang ? 1 : 0, lang: lang, prog: null, addon: "0", who: null };
    draw();
    if (typeof finder.showModal === "function") finder.showModal(); else finder.setAttribute("open", "");
  }
  document.addEventListener("click", function (e) {
    var fb = e.target.closest && e.target.closest("[data-finder]");
    if (fb) { e.preventDefault(); openFinder(fb.dataset.finder || null); }
  });
  $("#finderClose").addEventListener("click", function () { finder.close(); });
  finder.addEventListener("click", function (e) { if (e.target === finder) finder.close(); });
  $("#finderBody").addEventListener("click", function (e) {
    var o = e.target.closest(".opt");
    if (o) {
      var v = o.dataset.v;
      if (F.step === 0) { F.lang = v; F.step = 1; }
      else if (F.step === 1) { F.prog = v; F.addon = "0"; F.step = 2; }
      else if (F.step === 2) { F.who = v; F.step = nextAfterWho(); }
      else if (F.step === 3) { F.addon = v; F.step = 4; }
      return draw();
    }
    if (e.target.closest("[data-back]")) { F.step = F.step === 4 && nextAfterWho() === 4 ? 2 : Math.max(0, F.step - 1); return draw(); }
    if (e.target.closest("[data-restart]")) { F.step = 0; return draw(); }
  });
})();
