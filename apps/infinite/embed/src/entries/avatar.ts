/**
 * `dist/embed/m/avatar.js` — the bloub face, fetched only by a site whose settings ask for one.
 *
 * The fourth lazy module, and the smallest reason for one: `src/avatars/bloub/engine/` is ~50 KB of
 * vendored animation and the loader's whole budget is 60 KB gzipped. A site on the default
 * pixel face — which is a handful of `<rect>`s in `src/mini/brand.ts` — never fetches this file, and
 * a site that chose a bloub fetches it once, edge-cached, while the panel is already usable.
 *
 * The panel reaches it through `panel/avatar-seam.ts`, which falls back to the pixel face when it
 * does not arrive: a widget on somebody else's website must never be a blank square.
 */

export { mountBloub } from "../avatar/bloub-dom.js";
export type { BloubHandle, BloubMountOptions } from "../avatar/bloub-dom.js";
