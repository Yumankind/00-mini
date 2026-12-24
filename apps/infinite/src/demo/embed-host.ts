/**
 * RUNNING THE SHIPPED `e.js` ON `/demo`, POINTED AT THE DEMO'S OWN REGISTRY.
 *
 * ── THE PROBLEM THIS SOLVES, WRITTEN DOWN BECAUSE IT IS THE ROUND'S ONE REAL TRICK ─────────────
 *
 * Three roads were possible and two are worse:
 *
 *  1. Set the variable. It would point the WHOLE PRODUCT at the demo's fake — the app's own Website
 *     pane included — and change `e.js` byte for byte, which the release gate compares.
 *  2. Feed the owner view from the demo page's own watcher instead of from the embed. Then the
 *     "journey" on screen would be the demo's re-implementation of a journey, and the one thing the
 *     page claims to prove — *this is the widget, and this is what the widget sends you* — would be
 *     the one thing it did not do.
 *  3. **Fetch the shipped bundle and replace that one string before running it.** The bytes on disk
 *     and in the release are untouched; what runs in this tab is the real bundle with the demo's own
 *     base. This is what the site Worker does in production for a different reason — it serves the
 *     same file for every ref — so a per-page transformation of `e.js` is not a new idea here, only a
 *     new reason.
 *
 * Road 3, and it FAILS HONESTLY: when the placeholder is not in the bundle (a build that already
 * carries a real base) the tag is injected plain, the widget runs at level 0, and the caller is told
 * `wired: false` so the page can say the owner view will stay empty.
 *
 * ── HOW THE LOADER STILL FINDS ITS REF ─────────────────────────────────────────────────────────
 *
 * `ownScript()` (`embed/src/loader.ts`) takes the ref out of its own `<script src>`, falling back to
 * the first `script[src]` in the document that has a ref-shaped URL. Our patched copy runs from a blob
 * URL, which carries no ref — so a MARKER element is appended first: a `<script src="/e/<ref>.js">`
 * with a type no browser executes, which therefore never fetches anything and exists only to be
 * found. `productHost` is read off that same element, so the lazy modules (`/m/*.js`) resolve against
 * this origin exactly as they would for a real site.
 */

import { infiniteApiBase } from "../../embed/src/registry/api-base.js";

/** The string the shipped bundle carries, and the first of the two things this module rewrites. */
export const PLACEHOLDER_BASE = "https://infinite-registry.invalid/infinite";

/**
 * ── AND THE SECOND: THE LAZY REGISTRY MODULE (phase D) ─────────────────────────────────────────
 *
 * `e.js` is not the only thing that carries the compiled-in host. The registry CLIENT is
 * `m/registry.js`, which the loader reaches with `import(url)` (`embed/src/modules.ts`) — not a
 * `fetch`, so not interceptable — and which imports sibling chunks by RELATIVE path, so running it
 * from a blob URL would resolve those against the blob and fail. It has to be patched where it is
 * SERVED, and until phase D the only server that did was the dev middleware. In production `/demo`
 * therefore had a widget that could draw a launcher and could not register: the owner view was empty
 * and the slide-over said so rather than pretending.
 *
 * The road is a SECOND NAME for the same module. `apps/infinite-site/src/demo-module.ts` serves
 * `/m/<name>.demo.js` as `/m/<name>.js` with the host replaced by this origin's `/infinite-demo`,
 * with the same headers `/m/*` gets; the dev middleware answers the same name the same way. All this
 * module has to do is make the patched `e.js` ASK for that name — which is one more string
 * substitution in a bundle it is already rewriting.
 *
 * Why not rewrite `/m/registry.js` itself on the server: it is loaded by every registered site on the
 * web and is identical for all of them, and an answer that depended on who was asking is one CDN hit
 * away from handing a stranger's site a registry pointed at their own origin.
 */
export const REGISTRY_MODULE_PATH = "/m/registry.js";
/** The demo's twin of it, served by the site Worker and by the dev middleware under the same rule. */
export const DEMO_REGISTRY_MODULE_PATH = "/m/registry.demo.js";

/** A type the HTML spec does not consider a script: the element is parsed, never fetched, never run. */
const MARKER_TYPE = "application/vnd.00mini.embed-ref";

export interface EmbedHost {
  /** True when the bundle was patched and the widget can reach the demo's registry. */
  wired: boolean;
  /** Take the widget off the page — the marker, the blob, and whatever the loader mounted. */
  stop(): void;
}

export interface StartEmbedOptions {
  origin: string;
  ref: string;
  /** Where the demo's registry answers. Substituted for the placeholder inside the bundle. */
  apiBase: string;
  fetchImpl?: typeof fetch;
}

/**
 * Replace the compiled-in registry base. Pure, so a test can check the substitution without a DOM.
 *
 * `null` when the placeholder is not there: the caller must be able to tell "patched" from "the string
 * happened to be absent and nothing changed", and a function that returned the input unchanged would
 * make those two the same answer.
 */
export function patchEmbedBase(source: string, apiBase: string, compiled: readonly string[] = compiledBases()): string | null {
  const targets = [...new Set(compiled)].filter((t) => t && t !== apiBase && source.includes(t));
  if (!targets.length) return null;
  // The base is a URL the demo built from `location.origin`; JSON-quoting it is what keeps a string
  // with a quote in it from ending the literal it is being spliced into.
  const replacement = JSON.stringify(apiBase).slice(1, -1);
  let out = source;
  for (const target of targets) out = out.split(target).join(replacement);
  return out;
}

/** What a shipped bundle can carry as its registry: the placeholder, or this build's real base. */
export function compiledBases(): string[] {
  return [PLACEHOLDER_BASE, infiniteApiBase()];
}

/**
 * Point the loader's lazy registry import at the demo's twin of that module. Pure, and separate from
 * `patchEmbedBase` because the two substitutions answer two different questions — where the registry
 * ANSWERS, and which file the registry client is READ from — and because a build could reasonably
 * have one and not the other.
 *
 * `false` when the specifier is not in the bundle: a loader that reached its modules some other way
 * would make the demo's registry unreachable, and `/demo` says which of the two happened rather than
 * showing an owner view with nothing in it and no reason.
 */
export function patchRegistryModule(source: string): { source: string; changed: boolean } {
  if (!source.includes(REGISTRY_MODULE_PATH)) return { source, changed: false };
  return { source: source.split(REGISTRY_MODULE_PATH).join(DEMO_REGISTRY_MODULE_PATH), changed: true };
}

/**
 * Put the widget on the page. Resolves once the bundle has been fetched and started, or immediately
 * with `wired: false` when it could not be patched.
 */
export async function startEmbed(opts: StartEmbedOptions): Promise<EmbedHost> {
  const doFetch = opts.fetchImpl ?? fetch.bind(globalThis);
  const src = `${opts.origin}/e/${opts.ref}.js`;

  const marker = document.createElement("script");
  marker.type = MARKER_TYPE;
  marker.src = src;
  marker.dataset.demoEmbedMarker = "";
  document.body.append(marker);

  let blobUrl: string | null = null;
  let tag: HTMLScriptElement | null = null;
  let wired = false;

  try {
    const res = await doFetch(src, { credentials: "same-origin" });
    const source = res.ok ? await res.text() : "";
    const based = source ? patchEmbedBase(source, opts.apiBase) : null;
    // Both substitutions, or neither: a bundle pointed at the demo's registry whose CLIENT still came
    // from `/m/registry.js` would register against the unroutable host on the first lazy call, which
    // is the half-patched state that made `wired` a lie before phase D.
    const patched = based === null ? null : patchRegistryModule(based);
    if (patched) {
      blobUrl = URL.createObjectURL(new Blob([patched.source], { type: "text/javascript" }));
      wired = patched.changed;
    }
    tag = document.createElement("script");
    tag.async = true;
    // No patch, no blob: run the real file from its own URL. The widget works; the owner view is empty
    // and the page says so, which is the truth rather than a silent nothing.
    tag.src = blobUrl ?? src;
    document.body.append(tag);
  } catch {
    // The bundle has not been built (`vite build --config vite.embed.config.ts` writes it, and the dev
    // middleware 404s until it has). The demo still renders; there is simply no companion, which is
    // visible and honest — see `DemoPage.vue`.
  }

  return {
    wired,
    stop() {
      tag?.remove();
      marker.remove();
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      // The loader mounts its own root OUTSIDE this component's tree — `<div data-infinite-agent="root">`
      // with a closed shadow root on it (`embed/src/loader.ts`) — so leaving the page has to take it:
      // a launcher left floating over `/app` would be a second agent on the screen. It is also how
      // Customise restarts the widget: remove the root, run the bundle again, read the new site file.
      for (const root of document.querySelectorAll('[data-infinite-agent="root"]')) root.remove();
      delete (globalThis as { InfiniteAgent?: unknown }).InfiniteAgent;
    },
  };
}
