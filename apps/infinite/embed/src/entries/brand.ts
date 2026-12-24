/**
 * `dist/embed/m/brand.js` — THE WORKSPACE'S BRAND, COMPUTED BEFORE THE FIRST OPEN (2026-10-15).
 *
 * Fetched by `loader.ts` only when the worker's site-config carries the workspace's `branding` and this browser
 * holds no copy computed from the same inputs (`panel/brand-wear.ts`): a first visit, or a brand the workspace
 * changed. The rule is `visitor/brand.ts`'s, the same one `m/visitor.js` reconciles with when `/info` lands, so
 * the two never disagree; the contrast walk is a chunk the two modules share.
 */

export { brandFor } from "../visitor/brand.js";
