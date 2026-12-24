/**
 * THE ONE GLYPH IN THE EMBED THAT IS A DRAWING AND NOT A CHARACTER.
 *
 * Every other control in the panel is a text glyph (`↑`, `■`, `⚙`, `✕`) because a character costs two
 * bytes in a 60 KB script. The feedback pointer gets a real icon anyway for one reason: there is no
 * character that means "click on a thing on this page". `⌖` and `✛` are a position indicator and a
 * dingbat cross, both of them absent from enough system fonts to render as a box on somebody else's
 * website, and a button whose label is a box is a button nobody presses.
 *
 * THE PATH IS COPIED VERBATIM from @tabler/icons' `icons/outline/pointer.svg` (v1.76 of that icon),
 * fetched with `curl -L` on 2026-09-12. CLAUDE.md's rule: path data is fetched, never written from
 * memory — one typed `d` renders as nothing and a redirect body once pasted in as eight glyphs of
 * noise. If this needs replacing, read the file; do not write it.
 *
 * It is a STRING rather than the app's `TablerIcon.vue` for the same reason `mini/mini-css.ts` is a
 * string: there is no Vue in `e.js`, and there is not going to be.
 */
export const POINTER_SVG =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"' +
  ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M7.904 17.563a1.2 1.2 0 0 0 2.228 .308l2.09 -3.093l4.907 4.907a1.067 1.067 0 0 0 1.509 0l1.047 -1.047a1.067 1.067 0 0 0 0 -1.509l-4.907 -4.907l3.113 -2.09a1.2 1.2 0 0 0 -.309 -2.228l-13.582 -3.904l3.904 13.563" />' +
  "</svg>";
