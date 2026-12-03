import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";

/** Static multi-page build. Every page is its own HTML file (no client-side routing) and every asset path is
 * relative (base "./"), so the same dist/ runs on Vercel and on TapeOut DeWeb. */
export const PAGES = ["index", "start/index", "limits/index", "wallet/index", "tilt-shield/index", "simulator/index", "agents/index", "docs/index", "install/index", "onboard/index", "intelligence/index", "wallets/index"];

/** The main domain. getfengce.vercel.app keeps serving the same pages (Safe{Wallet} custom app); each page names its
 * address on the main domain as canonical. */
export const SITE = "https://fengce.greyy.cc";

function canonical(): Plugin {
  return {
    name: "fengce-canonical",
    transformIndexHtml(html, ctx) {
      const page = ctx.path.replace(/^\//, "").replace(/index\.html$/, "");
      return html.replace("</head>", `    <link rel="canonical" href="${SITE}/${page}" />\n  </head>`);
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), canonical()],
  resolve: { alias: { "@fengce/sdk": resolve(__dirname, "../sdk/src/index.ts") } },
  server: { fs: { allow: [resolve(__dirname, "..")] } },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: Object.fromEntries(PAGES.map((p) => [p, resolve(__dirname, `${p}.html`)])),
      // Third-party code in one chunk whose name only changes when a dependency changes, so an app edit re-uploads
      // only the small app chunks to DeWeb.
      output: { manualChunks: (id) => (id.includes("node_modules") ? "vendor" : undefined) },
    },
  },
});
