/**
 * INTER, ALWAYS, FROM OUR OWN ORIGIN.
 *
 * The chat is Inter for body and headings, on the chat links and here; the workspace's branding font
 * is for generated assets and is never applied. The files are the chat links' own (the variable font,
 * weights 100 to 900, latin and latin-ext subsets, from `@fontsource-variable/inter`), vendored into
 * `apps/infinite/public/fonts/` and served by the Mini site, the origin `e.js` itself comes from. Never
 * Google Fonts: a visitor's address is nobody else's business.
 *
 * WHY THE FACE IS REGISTERED IN THE HOST DOCUMENT. `@font-face` inside a shadow root is ignored by some
 * engines, so the face goes into the page's `<head>` ONCE, under a family name no page will have
 * ("Mini Inter", so we never take over or get taken over by a host's own "Inter"), and the shadow root
 * uses it by name. That one `<style>` is the only thing the widget adds to the host document's head.
 *
 * WHY THE LATIN FACE HAS NO RANGE. Faces of one family are tried last-declared first, so latin-ext is
 * declared second with its range and is fetched only for a character in it, and latin (declared first,
 * no range) answers everything else: a glyph it lacks falls through to the next family in the stack,
 * as it would anyway. Its range string would be a hundred bytes of `e.js` for the same behaviour.
 *
 * The font is FETCHED, never bundled: `e.js` carries these few lines and the budget test stays green.
 */

/** The family the shadow root asks for. Unique on purpose: see above. */
export const MINI_FONT_FAMILY = "Mini Inter";

/** `--mini-font` on the embed's `.mini`: Inter first, the platform's own sans after it. */
export const MINI_FONT_STACK = `"${MINI_FONT_FAMILY}",-apple-system,"Segoe UI",system-ui,sans-serif`;

/** The latin-ext subset's unicode range, as `@fontsource-variable/inter` states it (the chat links' own). */
export const LATIN_EXT_RANGE =
  "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF";

/** The two faces, served from `productHost` (the origin `e.js` came from). `font-display: swap`. */
export function fontFaceCss(productHost: string): string {
  const face = (subset: string, range: string): string =>
    `@font-face{font-family:"${MINI_FONT_FAMILY}";font-style:normal;font-weight:100 900;font-display:swap;src:url(${productHost}/fonts/inter-${subset}-wght-normal.woff2) format("woff2")${range}}`;
  return face("latin", "") + face("latin-ext", `;unicode-range:${LATIN_EXT_RANGE}`);
}

/** Put the faces in the host document, once per page, however many panels or rebuilds there are. */
export function registerMiniFont(doc: Document, productHost: string): void {
  if (doc.querySelector("style[data-mini-font]")) return;
  const style = doc.createElement("style");
  style.setAttribute("data-mini-font", "");
  style.textContent = fontFaceCss(productHost);
  (doc.head ?? doc.documentElement).append(style);
}
