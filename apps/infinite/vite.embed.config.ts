import { defineConfig, transformWithEsbuild, type Plugin } from "vite";

/**
 * The ONE plugin, and what it earns: `src/mini/mini-css.ts` is 24.7 KB of readable, commented CSS —
 * a quarter of everything a visitor downloads — and it is a STRING, so esbuild's JS minifier never
 * looks inside it. This runs esbuild's CSS minifier over the template literal at build time, in the
 * EMBED build only: 24.7 KB → 20.7 KB, and 6.3 KB → 4.7 KB gzipped, measured 2026-09-11.
 *
 * The file on disk keeps its comments and its indentation — it is the stylesheet two implementations
 * read (DESIGN.md), and the app's own build still takes it verbatim. Only the copy inlined into
 * `e.js` is squeezed, and only the TWO declarations are rewritten, so anything else that module
 * grows passes through untouched. A shape it cannot recognise is a hard error rather than a silent
 * 4 KB — which it has to be: the module exports the Looks row as `LOOKS_CSS` of its own (the app
 * injects that block into its own document, where there is no shadow root to read the widget's
 * sheet) and `MINI_CSS` ends `\` + LOOKS_CSS`. When that was ONE literal with the block interpolated
 * into it, this plugin's `JSON.stringify` froze the interpolation into a dead `${LOOKS_CSS}` that
 * esbuild's CSS minifier then dropped: the embed shipped with the whole row unstyled, and only a
 * live check on a real site found it (2026-09-11).
 */
function minifyMiniCss(): Plugin {
  return {
    name: "embed:minify-mini-css",
    enforce: "pre",
    async transform(code, id) {
      if (!id.replace(/\\/g, "/").endsWith("/src/mini/mini-css.ts")) return null;
      // Two literals, LOOKS_CSS and MINI_CORE_CSS; `MINI_CSS = MINI_CORE_CSS + LOOKS_CSS` is an
      // expression after them and survives untouched, so both halves arrive minified wherever used.
      const found = [...code.matchAll(/export const (LOOKS_CSS|MINI_CORE_CSS) = `([\s\S]*?)`/g)];
      if (found.length !== 2) {
        throw new Error("embed:minify-mini-css — LOOKS_CSS and MINI_CORE_CSS are no longer two plain template literals");
      }
      let out = code;
      for (const [whole, name, body] of found) {
        const minified = await transformWithEsbuild(body!, "mini-css.css", { loader: "css", minify: true });
        out = out.replace(whole, `export const ${name!} = ${JSON.stringify(minified.code)}`);
      }
      return { code: out, map: null };
    },
  };
}

/**
 * The embed is ONE self-contained IIFE at `dist/embed/e.js`.
 *
 * WHY these four settings (and the one plugin, which is below and earns its place in bytes):
 *  - `formats: ["iife"]` + `inlineDynamicImports` — the site Worker serves this one file for EVERY
 *    ref (`/e/<ref>.js`), so it must not reference a sibling chunk that the ref-shaped URL would
 *    never resolve. One file, one request, edge-cached for ever.
 *  - `cssCodeSplit: false` and no CSS entry — the panel's styles are a string in
 *    `embed/src/panel/styles.ts`, injected into the closed shadow root. A separate stylesheet would
 *    be a second request that could fail on somebody else's site.
 *  - `target: "es2020"` — the floor at which every browser that has `attachShadow({mode:"closed"})`
 *    and IndexedDB can parse the file without a transpile tax on the byte budget.
 *  - `modulePreload: false` — nothing to preload; this file is the whole product at level 0.
 *
 * The PWA is built by the sibling `vite.config.ts`, which belongs to apps/infinite/src.
 */
export default defineConfig({
  plugins: [minifyMiniCss()],
  // The PWA's `public/` (icons, the manifest, the service worker) belongs to the PWA build. Copying
  // it here would put a second app's files under `dist/embed/`, which the site Worker serves as `/e/`.
  publicDir: false,
  build: {
    outDir: "dist/embed",
    emptyOutDir: true,
    target: "es2020",
    cssCodeSplit: false,
    modulePreload: false,
    minify: "esbuild",
    reportCompressedSize: true,
    lib: {
      entry: "embed/src/loader.ts",
      name: "InfiniteAgentEmbed",
      formats: ["iife"],
      fileName: () => "e.js",
    },
    rollupOptions: {
      output: { inlineDynamicImports: true },
    },
  },
});
