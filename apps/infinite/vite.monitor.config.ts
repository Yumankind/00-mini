import { defineConfig } from "vite";

/**
 * `dist/embed/w.js` — THE MONITORING LOADER.
 *
 * The site Worker serves it in place of `e.js` for a workspace app whose chat is off and whose
 * monitoring is on (`apps/infinite-site/src/embed-mode.ts`). ONE self-contained IIFE for the same
 * reasons `vite.embed.config.ts` gives: it is served for a ref-shaped URL, so it may not reference a
 * sibling chunk; the lazy modules it reaches (`m/telemetry.js`, `m/registry.js`) go through the one
 * computed-URL importer (`embed/src/modules.ts`).
 *
 * `emptyOutDir` is FALSE: `vite.embed.config.ts` empties `dist/embed` and runs FIRST; this runs second
 * and the lazy modules third (`pnpm build:embed`, `apps/infinite-site/scripts/build-site.sh`).
 * `scripts/check-embed-bundle.mjs` holds its gzip budget beside `e.js`'s.
 */
export default defineConfig({
  publicDir: false,
  build: {
    outDir: "dist/embed",
    emptyOutDir: false,
    target: "es2020",
    cssCodeSplit: false,
    modulePreload: false,
    minify: "esbuild",
    reportCompressedSize: true,
    lib: {
      entry: "embed/src/monitor-entry.ts",
      name: "InfiniteAgentMonitor",
      formats: ["iife"],
      fileName: () => "w.js",
    },
    rollupOptions: {
      output: { inlineDynamicImports: true },
    },
  },
});
