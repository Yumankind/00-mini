/**
 * `/m/<name>.demo.js` — the lazy modules, served once more with their registry pointed at the page.
 *
 * ── WHY THIS ROUTE EXISTS, WHICH IS THE WHOLE OF IT ────────────────────────────────────────────
 *
 * `/demo` on the PWA is a fictional website with the SHIPPED widget standing on it, and the owner's
 * side of that widget on the same screen. The owner's side is fed by an in-page fake of this
 * product's registry (`apps/infinite/src/demo/fake-registry.ts`): a `fetch` interceptor answering the
 * shapes the worker answers, in memory, in one tab. Nothing leaves the browser.
 *
 * For the widget to talk to it, the widget has to be pointed at it — and the registry host is
 * COMPILED IN, from `VITE_INFINITE_API_BASE`, which is unset in every build this repo makes. `e.js`
 * the demo can handle itself: it fetches the bundle and replaces that one string before running it
 * (`apps/infinite/src/demo/embed-host.ts` argues the three roads and why that is the least dishonest
 * one). The registry CLIENT cannot be handled that way. It is `m/registry.js`, a lazy module the
 * loader reaches with `import(url)` — not a `fetch`, so not interceptable — and it imports sibling
 * chunks by relative path, so a blob URL would resolve them against the blob and fail.
 *
 * So it has to be patched WHERE IT IS SERVED, which is here. In dev the vite middleware does the
 * same thing (`apps/infinite/vite.config.ts`, `devEmbedRoute`) with the same function's rule, so the
 * demo behaves identically in both places — before this route existed, `/demo` in production had a
 * widget that registered with an unroutable host and an owner view that stayed empty for ever, and
 * the slide-over had to say so.
 *
 * ── WHY A SEPARATE PATH AND NOT A HEADER, A QUERY OR A REWRITE OF `/m/registry.js` ─────────────
 *
 * `/m/registry.js` is loaded by EVERY site that has registered, from every origin on the web, and it
 * is cacheable and identical for all of them. A route that rewrote it conditionally would be a route
 * whose answer depends on who is asking — the one thing this Worker does not do (src/index.ts's
 * header: "no request that knows who is asking") — and one CDN hit away from serving a stranger's
 * site a registry that points at their own origin. A second NAME is a second resource: it is asked
 * for by the demo and by nothing else, and what it carries is visible in its URL.
 *
 * ── AND WHY THE PREFIX IS `/infinite-demo` AND NOT `/infinite` ─────────────────────────────────
 *
 * The fake intercepts what the widget calls. If that were `<origin>/infinite`, the demo's fake would
 * be sitting on the path the REAL registry would answer on if this origin ever grew one, and the two
 * would be indistinguishable in a log, in a network panel and in a bug report. `-demo` is in the
 * request line, and a request on it that ever reached a server would be a plain 404 rather than a
 * call that half worked.
 */

/**
 * The registry host compiled into the shipped bundles when `VITE_INFINITE_API_BASE` is unset
 * (`apps/infinite/embed/src/registry/api-base.ts`). Unroutable ON PURPOSE: every registry road inside
 * the widget answers `not_connected` before it makes a call, rather than reaching a host somebody
 * else owns.
 *
 * Spelled out here rather than imported: this folder has no `node_modules` and no build step, and
 * wrangler bundles only what is under `src/`. `apps/infinite/test/demo-module.test.ts` imports both
 * copies and holds them equal, which is the check a shared import would have been.
 */
export const PLACEHOLDER_BASE = "https://infinite-registry.invalid/infinite";

/** The path the demo's fake answers on, under the page's own origin. Never `/infinite`. */
export const DEMO_API_PREFIX = "/infinite-demo";

/** `/m/registry.demo.js` → `registry`. `null` for anything that is not one of these. */
const DEMO_MODULE = /^\/m\/([A-Za-z0-9_-]{1,64})\.demo\.js$/;

/**
 * The real module behind a `.demo.js` name, as a path this Worker can ask its own asset layer for.
 * `null` when the name is not one of ours — a dot-segment, a slash, an extension we do not serve.
 */
export function demoModuleSource(pathname: string): string | null {
  const match = DEMO_MODULE.exec(pathname);
  if (!match) return null;
  const name = match[1]!;
  // The shape already excludes `.` and `/`, so there is no traversal to refuse; this is the second
  // door for a reader rather than for the regex.
  if (name.includes("..")) return null;
  return `/m/${name}.js`;
}

/**
 * POINT ONE MODULE AT THE PAGE'S OWN ORIGIN. Pure — a string and an origin in, a string out — so the
 * substitution is a unit test rather than a deploy and a network panel.
 *
 * `origin` is the origin of the request that asked for it, so the demo works on `0-0.chat`, on a
 * workers.dev preview and on a self-hosted copy without any of them being named here.
 *
 * When the placeholder is ABSENT the source comes back unchanged and `changed` is false: a build
 * carrying a real registry base has nothing to rewrite, and the caller has to be able to tell that
 * from "it was rewritten" — `/demo` says which of the two happened rather than showing an empty
 * owner view and no reason.
 */
export function rewriteForDemo(source: string, origin: string): { source: string; changed: boolean } {
  if (!source.includes(PLACEHOLDER_BASE)) return { source, changed: false };
  const base = `${origin.replace(/\/+$/, "")}${DEMO_API_PREFIX}`;
  // JSON-quoting and then unwrapping: the base is spliced into a string literal in minified JS, and
  // an origin with a quote or a backslash in it would otherwise end that literal early.
  const replacement = JSON.stringify(base).slice(1, -1);
  return { source: source.split(PLACEHOLDER_BASE).join(replacement), changed: true };
}
