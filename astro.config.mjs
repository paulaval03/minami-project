import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import { SITE_URL } from "./src/data/site.js";

export default defineConfig({
  site: SITE_URL,
  trailingSlash: "always",
  // Las fuentes van siempre como archivo aparte (no incrustadas en el CSS): así el CSS pesa menos y se cachean por separado
  vite: { build: { assetsInlineLimit: 0 } },
  integrations: [sitemap({ filter: (page) => !page.endsWith(".com/") && !page.includes("/portal/") })]
});
