import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import { SITE_URL } from "./src/data/site.js";

export default defineConfig({
  site: SITE_URL,
  trailingSlash: "always",
  // Las fuentes van siempre como archivo aparte (no incrustadas en el CSS): así el CSS pesa menos y se cachean por separado
  vite: {
    build: { assetsInlineLimit: 0 },
    // Sin salto de letra: espera un instante a la fuente buena en vez de pintar antes otra distinta
    plugins: [{ name: "fuentes-sin-salto", enforce: "pre", transform: (code, id) => id.includes("@fontsource") && id.endsWith(".css") ? code.replace(/font-display:\s*swap/g, "font-display: fallback") : null }]
  },
  integrations: [sitemap({ filter: (page) => !page.endsWith(".com/") && !page.includes("/portal/") && !["/terms/", "/privacy/"].includes(new URL(page).pathname) })]
});
