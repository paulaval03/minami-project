/* Convierte el contenido bilingüe de cada página en HTML final de un solo idioma.
   Todo esto ocurre al compilar: el HTML publicado ya lleva fichas, precios y FAQ. */
import { parse } from "node-html-parser";
import { CONFIG, INCLUDES, PROGRAMS, PRIVATE, MASTERCLASS, STEPS, FAQ, pageUrl } from "../data/site.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const t = (o, lang) => (o == null ? "" : typeof o === "string" ? o : (o[lang] ?? o.es));
const ph = (s) => (s ? ` <span class="ph">${esc(s)}</span>` : "");

export const eur = (n, lang) => (lang === "es" ? `${n} €` : `€${n}`);
export const perMonth = (n, lang) => eur(n, lang) + (lang === "es" ? "/mes" : "/month");
export const priceText = (key, lang) => (CONFIG.prices[key] == null ? "" : perMonth(CONFIG.prices[key], lang));
export const soonLabel = (lang) => (lang === "es" ? "Próximamente" : "Coming soon");
export const addonLabel = (n, lang) => {
  const p = CONFIG.prices[n === 4 ? "priv4" : "priv8"];
  return lang === "es" ? `${n} clases privadas · +${eur(p, lang)}/mes` : `${n} private classes · +${eur(p, lang)}/month`;
};
export const contactUrl = (lang, q) => pageUrl("contacto", lang) + (q && Object.keys(q).length ? "?" + new URLSearchParams(q).toString() : "");

let seq = 0;
function courseCards(lang, which) {
  const es = lang === "es";
  return PROGRAMS.filter((p) => p.lang === which).map((p) => {
    if (p.soon) {
      return `<article class="pcard soon">
        <span class="lv">${esc(p.level)}</span>
        <span class="badge">${soonLabel(lang)}</span>
        <h4>${esc(p.name)}</h4>
        <p class="tag">${esc(t(p.tag, lang))}</p>
        <p class="for">${esc(t(p.for, lang))}</p>
        <a class="btn" href="${esc(contactUrl(lang, { lang: p.lang, intent: "waitlist", waitlist: p.level }))}">${es ? "Avísame cuando abra" : "Tell me when it opens"}</a>
      </article>`;
    }
    const inc = INCLUDES[p.lang];
    const n = ++seq;
    const base = CONFIG.prices[p.price];
    const addon = p.lang === "es" ? `<fieldset class="addon">
          <legend>${es ? "Añade clases privadas" : "Add private classes"}</legend>
          <label><input type="radio" name="addon-${n}" value="0" checked> ${es ? "Solo el curso" : "Course only"}</label>
          <label><input type="radio" name="addon-${n}" value="4"> ${esc(addonLabel(4, lang))}</label>
          <label><input type="radio" name="addon-${n}" value="8"> ${esc(addonLabel(8, lang))}</label>
        </fieldset>` : "";
    return `<article class="pcard" data-course="${p.id}" data-base="${base}">
        <span class="lv">${esc(p.level)}</span>
        <h4>${esc(p.name)}</h4>
        <p class="tag">${esc(t(p.tag, lang))}</p>
        <p class="for">${esc(t(p.for, lang))}</p>
        <ul>${t(p.learn, lang).map((i) => `<li>${esc(i)}</li>`).join("")}</ul>
        <dl>
          <dt>${es ? "Formato" : "Format"}</dt><dd>${esc(t(inc.format, lang))}</dd>
          <dt>${es ? "Duración" : "Length"}</dt><dd>${es ? "16 semanas" : "16 weeks"}</dd>
          <dt>${es ? "Modalidad" : "Mode"}</dt><dd>${es ? "Online, en directo" : "Online, live"}</dd>
          <dt>${es ? "Precio" : "Price"}</dt><dd class="price">${esc(priceText(p.price, lang))}</dd>
        </dl>
        <p class="inc-h">${es ? "La suscripción mensual incluye" : "Your monthly subscription includes"}</p>
        <ul class="inc">${t(inc.items, lang).map((i) => `<li>${esc(i)}</li>`).join("")}</ul>
        ${addon}
        <p class="total">Total: <b data-total>${esc(perMonth(base, lang))}</b></p>
        <a class="btn btn-ink" data-buy href="${esc(contactUrl(lang, { lang: p.lang, program: p.id, addon: "0", intent: "book" }))}">${es ? "Reserva tu plaza" : "Book your place"}</a>
      </article>`;
  }).join("");
}

function privateCards(lang) {
  const es = lang === "es";
  return PRIVATE.map((pk) => `<article class="pcard">
      <span class="lv">${pk.n}</span>
      <h4>${es ? `${pk.n} clases al mes` : `${pk.n} classes a month`}</h4>
      <p class="tag">${es ? "Clases privadas de español" : "Private Spanish classes"}</p>
      <dl>
        <dt>${es ? "Niveles" : "Levels"}</dt><dd>${es ? "Todos" : "All"}</dd>
        <dt>${es ? "Temario" : "Syllabus"}</dt><dd>${es ? "100 % personalizado" : "Fully personalised"}</dd>
        <dt>${es ? "Duración" : "Length"}</dt><dd>50 min</dd>
        <dt>${es ? "Modalidad" : "Mode"}</dt><dd>${es ? "Online, en directo" : "Online, live"}</dd>
        <dt>${es ? "Precio" : "Price"}</dt><dd class="price">${esc(priceText(pk.price, lang))}</dd>
      </dl>
      <a class="btn btn-ink" href="${esc(contactUrl(lang, { lang: "es", program: "private", addon: String(pk.n), intent: "book" }))}">${es ? "Reserva tus clases" : "Book your classes"}</a>
    </article>`).join("");
}

const steps = (lang, long) => STEPS.map((s) => `<li><span class="n" aria-hidden="true">${s.n}</span><div><b>${esc(t(s.t, lang))}</b><p>${esc(t(long ? s.l : s.s, lang))}</p></div></li>`).join("");

function faq(lang) {
  return FAQ.map((f) => {
    let a = f.a ? esc(t(f.a, lang)) : "";
    a += ph(f.ph);
    if (f.finder) a += ` <button type="button" class="back" style="margin:0;padding:0" data-finder>${lang === "es" ? "Abrir el orientador" : "Open the level finder"}</button>`;
    return `<details><summary>${esc(t(f.q, lang))}</summary><div class="a"><p>${a.trim()}</p></div></details>`;
  }).join("");
}

export function mcDate(m, lang) {
  if (!m.date) return { label: lang === "es" ? "Sin fecha todavía" : "No date yet", waiting: true };
  const d = new Date(m.date);
  const loc = lang === "es" ? "es-ES" : "en-GB";
  const f = d.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Madrid" });
  const h = d.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
  return { label: f.charAt(0).toUpperCase() + f.slice(1) + ", " + h + " (hora de España)", waiting: false };
}

function masterclassCards(lang) {
  const es = lang === "es";
  return MASTERCLASS.map((m) => {
    const d = mcDate(m, lang);
    return `<article class="pcard${d.waiting ? " soon" : ""}">
      <span class="lv">${esc(m.scope)}</span>
      <h4>${esc(t(m.title, lang))}</h4>
      <p class="tag">${m.lang === "es" ? (es ? "Español" : "Spanish") : (es ? "Japonés" : "Japanese")} · ${esc(d.label)}</p>
      <p class="for">${esc(t(m.take, lang))}</p>
      <dl>
        <dt>${es ? "Idioma" : "Language"}</dt><dd>${esc(t(m.taught, lang))}</dd>
        <dt>${es ? "Duración" : "Length"}</dt><dd>60 min</dd>
        <dt>${es ? "Plazas" : "Places"}</dt><dd>${es ? "Limitadas" : "Limited"}</dd>
      </dl>
      <button type="button" class="btn ${d.waiting ? "" : "btn-ink"}" data-mc="${m.id}">${d.waiting ? (es ? "Avísame de la próxima" : "Tell me about the next one") : (es ? "Guarda tu plaza" : "Save your place")}</button>
    </article>`;
  }).join("");
}

import { existsSync } from "node:fs";
const PHOTO = "/img/paula.jpg"; // sube la foto a public/img/paula.jpg

export function renderPage(html, lang) {
  const root = parse(html, { comment: false });
  const other = lang === "es" ? "en" : "es";

  // 1. Quitar el idioma que no toca
  root.querySelectorAll("." + other).forEach((el) => el.remove());

  // 2. Bloques generados desde los datos
  root.querySelectorAll("[data-cards]").forEach((el) => el.set_content(courseCards(lang, el.getAttribute("data-cards"))));
  root.querySelectorAll("[data-private]").forEach((el) => el.set_content(privateCards(lang)));
  root.querySelectorAll("[data-steps]").forEach((el) => el.set_content(steps(lang, el.getAttribute("data-steps") === "long")));
  const fl = root.querySelector("#faqList"); if (fl) fl.set_content(faq(lang));
  const mc = root.querySelector("#mcList"); if (mc) mc.set_content(masterclassCards(lang));
  const ms = root.querySelector("#m-session");
  if (ms) ms.set_content(MASTERCLASS.map((m) => `<option value="${m.id}">${esc(m.scope)} · ${esc(t(m.title, lang))} — ${esc(mcDate(m, lang).label)}</option>`).join(""));
  const mcs = root.querySelector("#mcSubmit");
  if (mcs) mcs.set_content(mcDate(MASTERCLASS[0], lang).waiting ? (lang === "es" ? "Apúntame a la lista de espera" : "Add me to the waiting list") : (lang === "es" ? "Guarda mi plaza" : "Save my place"));

  // Foto de la fundadora: se usa si existe public/img/paula.jpg
  if (existsSync("public" + PHOTO)) {
    root.querySelectorAll("[data-photo]").forEach((el) => { el.classList.add("has-img"); el.set_content(`<img src="${PHOTO}" alt="Paula Valiente" loading="lazy" width="800" height="1000">`); });
  }
  root.querySelectorAll("[data-photo]").forEach((el) => el.removeAttribute("data-photo"));

  // Placeholders por idioma (data-ph-es / data-ph-en)
  root.querySelectorAll("[data-ph-es]").forEach((el) => {
    el.setAttribute("placeholder", el.getAttribute("data-ph-" + lang) || el.getAttribute("data-ph-es"));
    el.removeAttribute("data-ph-es"); el.removeAttribute("data-ph-en");
  });

  // Textos de opciones guardados por idioma (data-es / data-en)
  root.querySelectorAll("[data-es]").forEach((el) => {
    el.set_content(esc(el.getAttribute("data-" + lang) || el.getAttribute("data-es")));
    el.removeAttribute("data-es"); el.removeAttribute("data-en");
  });

  // Páginas legales: anclas en cada apartado e índice lateral
  const art = root.querySelector("article.legal"), toc = root.querySelector(".legal-toc");
  if (art && toc) {
    const items = art.querySelectorAll("h2").map((h, i) => {
      const id = "s" + (i + 1); h.setAttribute("id", id);
      return `<li><a href="#${id}">${h.text.replace(/^\d+\.\s*/, "")}</a></li>`;
    });
    toc.set_content(`<p class="legal-toc-h">Índice</p><ol>${items.join("")}</ol>`);
  }

  // 3. Precios y precio fundador
  root.querySelectorAll("[data-p]").forEach((el) => el.set_content(esc(priceText(el.getAttribute("data-p"), lang))));
  root.querySelectorAll("[data-pricetext]").forEach((el) => el.set_content(esc(priceText(el.getAttribute("data-pricetext"), lang))));
  root.querySelectorAll("[data-seats]").forEach((el) => el.set_content(esc(CONFIG.founder.seats)));
  if (!CONFIG.founder.enabled) root.querySelectorAll("[data-founder]").forEach((el) => el.remove());

  // 4. Niveles «Próximamente» en listados escritos a mano (data-prog)
  root.querySelectorAll("[data-prog]").forEach((el) => {
    const p = PROGRAMS.find((x) => x.id === el.getAttribute("data-prog"));
    if (p && p.soon) {
      el.classList.add("soon");
      (el.querySelector("[data-badge]") || el).insertAdjacentHTML("beforeend", ` <span class="badge">${soonLabel(lang)}</span>`);
      el.querySelectorAll("[data-detail]").forEach((d) => d.remove());
    }
    el.removeAttribute("data-prog"); el.removeAttribute("data-badge");
  });
  root.querySelectorAll("[data-badge]").forEach((el) => el.removeAttribute("data-badge"));

  // 5. Enlaces: rutas internas, anclas y accesos al formulario
  root.querySelectorAll("a[href]").forEach((a) => {
    const scroll = a.getAttribute("data-scroll");
    const contact = a.getAttribute("data-contact");
    if (scroll) { a.setAttribute("href", "#" + scroll); a.removeAttribute("data-scroll"); return; }
    if (contact) {
      let q = {}; try { q = JSON.parse(contact); } catch {}
      a.setAttribute("href", contactUrl(lang, q)); a.removeAttribute("data-contact"); return;
    }
    const href = a.getAttribute("href");
    const m = href && href.match(/^#\/([a-z-]+)$/);
    if (m) {
      let url = pageUrl(m[1], lang);
      const f = a.getAttribute("data-filter");
      if (f) { url += "?f=" + f; a.removeAttribute("data-filter"); }
      a.setAttribute("href", url);
    }
  });

  return root.toString();
}
