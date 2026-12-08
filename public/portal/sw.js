/* Service worker mínimo del área de alumnos y del panel.
   No guarda datos ni páginas: todo va siempre a la red (así nunca se ven versiones viejas).
   Solo, si no hay conexión, enseña un aviso en vez de la pantalla de error del navegador. */
const OFFLINE = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sin conexión · MINAMI PROJECT</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f1ede5;color:#1c1b19;font:16px/1.5 system-ui,sans-serif;text-align:center;padding:2rem}
b{display:block;font:600 3rem serif;margin-bottom:1rem}button{margin-top:1.4rem;padding:.8rem 1.4rem;border:0;border-radius:10px;background:#1c1b19;color:#f1ede5;font:inherit}</style></head>
<body><div><b>南</b><p>No hay conexión a internet.<br>No internet connection.</p><button onclick="location.reload()">Reintentar · Retry</button></div></body></html>`;
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { "content-type": "text/html; charset=utf-8" } })));
});
