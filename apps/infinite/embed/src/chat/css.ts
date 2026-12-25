/**
 * THE CHAT MODULE'S OWN STYLES, injected into the panel's closed shadow root when `m/chat.js` mounts.
 *
 * Not in `src/mini/mini-css.ts`, which is `e.js`'s and the app's: everything here is drawn by this module
 * alone (the cards, the guide, the thinking shimmer on top of `e.js`'s plain "Thinking…"), and a rule for
 * an element that is never built is bytes every page load would carry for nothing. The tokens are the
 * widget's own (`--mini-*`, set on `.mini`), so a site's colours and dark mode reach all of it. No
 * backticks anywhere in the sheet: it is one template literal.
 *
 * THE GUIDE'S TWO ELEMENTS are fixed children of `.mini`, whose stacking context sits above the page: the
 * ring at z-index -1 goes UNDER the panel (a spotlight must not dim the chat that is explaining it) and the
 * face at 2 goes over it. `pointer-events` is pinned with `!important` because the positions that span an
 * edge hand pointer events back to every child of `.mini` (`.mini[data-pos] > *`), and a spotlight that
 * took them would be a sheet of glass over somebody's website.
 */
import { MD_CSS } from "../../../src/mini/md-css.js";

export const CHAT_CSS = `${MD_CSS}
.mini-row[data-wait]::after {
  display: block; font-size: 12.5px;
  background: linear-gradient(90deg, var(--mini-dim) 30%, var(--mini-ink) 50%, var(--mini-dim) 70%) 0 0 / 250% 100%;
  -webkit-background-clip: text; background-clip: text; color: transparent;
  animation: mini-shimmer 1.6s linear infinite;
}
.mini-row[data-wait] .mini-md:not(:empty) { margin-bottom: 4px; }
@keyframes mini-shimmer { from { background-position: 100% 0 } to { background-position: 0 0 } }

/* CODE IN AN ANSWER (2026-12-25). The renderer writes a head with the language and a Copy button; the app's own
   sheet dressed it and the chat's never did. Only the text scrolls, so there is one scrollbar and not two. */
.mini-md .md-code { padding: 0; overflow: hidden; max-height: none; border: 1px solid var(--mini-line); }
.mini-md .md-code-head {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 4px 6px 4px 10px; border-bottom: 1px solid var(--mini-line); direction: ltr;
}
.mini-md .md-lang { font: 400 11px/1.4 var(--mini-mono); color: var(--mini-dim); }
.mini-md .md-copy {
  border: 0; background: transparent; color: var(--mini-dim); cursor: pointer; border-radius: 7px;
  padding: 5px 8px; font: 600 11.5px/1.2 var(--mini-font); white-space: nowrap;
}
.mini-md .md-copy:hover { background: var(--mini-panel-2); color: var(--mini-ink); }
.mini-md .md-code pre { margin: 0; background: transparent; border-radius: 0; }
.mini-md pre { scrollbar-width: thin; scrollbar-color: var(--mini-line) transparent; }
@media (pointer: coarse) { .mini-md .md-copy { padding: 9px 10px; } }

.mini-conn {
  display: flex; align-items: center; gap: 8px; padding: 7px 12px; font-size: 12px;
  color: var(--mini-ink); background: var(--mini-card); border-top: 1px solid var(--mini-line);
}
.mini-conn span { flex: 1; min-width: 0; }
.mini-conn[data-busy] span {
  background: linear-gradient(90deg, var(--mini-dim) 30%, var(--mini-ink) 50%, var(--mini-dim) 70%) 0 0 / 250% 100%;
  -webkit-background-clip: text; background-clip: text; color: transparent;
  animation: mini-shimmer 1.6s linear infinite;
}
.mini-conn button {
  flex: none; border: 1px solid var(--mini-line); background: transparent; color: var(--mini-ink);
  border-radius: 8px; padding: 4px 10px; cursor: pointer; font: 600 11.5px/1 var(--mini-font);
}

.mini-tcard {
  align-self: stretch; border: 1px solid var(--mini-line); border-radius: var(--mini-r-md);
  background: var(--mini-card); padding: 10px 12px; display: flex; flex-direction: column; gap: 6px;
}
@media (prefers-reduced-motion: no-preference) {
  .mini-row[data-in], .mini-ask[data-in] { animation: mini-say .22s cubic-bezier(.2, .8, .2, 1); }
  .mini-row.me[data-in] { transform-origin: 100% 100%; animation: mini-send .24s cubic-bezier(.2, 1.1, .3, 1); }
  [dir="rtl"] .mini-row.me[data-in] { transform-origin: 0 100%; }
  .mini-tcard[data-in] { animation: mini-card .3s cubic-bezier(.2, 1.1, .3, 1); }
  .mini-tcard-done[data-in] .mini-tcard-head::before { animation: mini-tick .42s .12s cubic-bezier(.2, 1.6, .4, 1) backwards; }
  .mini-tcard[data-in] :is(.mini-tcard-row, .mini-titem) { animation: mini-say .24s ease-out backwards; }
  .mini-tcard[data-in] :is(.mini-tcard-row, .mini-titem):nth-child(2) { animation-delay: .04s; }
  .mini-tcard[data-in] :is(.mini-tcard-row, .mini-titem):nth-child(3) { animation-delay: .08s; }
  .mini-tcard[data-in] :is(.mini-tcard-row, .mini-titem):nth-child(n+4) { animation-delay: .12s; }
  .mini button, .mini-tcard-link, .mini-promo-go { transition: transform .1s ease-out, background-color .12s ease-out, opacity .12s ease-out; }
  .mini button:not(:disabled):active, .mini-tcard-link:active, .mini-promo-go:active { transform: scale(.96); }
}
@keyframes mini-say { from { transform: translateY(8px); opacity: 0 } }
@keyframes mini-send { from { transform: translateY(12px) scale(.94); opacity: 0 } }
@keyframes mini-tick { from { transform: scale(0); opacity: 0 } }
@keyframes mini-card { from { transform: translateY(10px) scale(.98); opacity: 0 } }
.mini-tcard-head { font: 600 10.5px/1.3 var(--mini-font); letter-spacing: .04em; text-transform: uppercase; color: var(--mini-dim); }
.mini-tcard-done .mini-tcard-head::before { content: "✓"; display: inline-grid; place-items: center; width: 15px; height: 15px; margin-inline-end: 6px; border-radius: 50%; background: var(--mini-accent); color: var(--mini-void); font: 700 10px/1 var(--mini-font); }
.mini-tcard-title { font-weight: 600; font-size: 13.5px; }
.mini-tcard-rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.mini-tcard-row { display: flex; justify-content: space-between; gap: 12px; padding: 5px 0; border-top: 1px solid var(--mini-line); font-size: 12.5px; }
.mini-tcard-row:first-child { border-top: 0; }
.mini-tcard-label { min-width: 0; overflow-wrap: anywhere; }
.mini-tcard-value { flex: 0 1 auto; max-width: 62%; text-align: end; font-variant-numeric: tabular-nums; color: var(--mini-ink); font-weight: 600; }
/* AN ITEM OF THE PRICE LIST: the row is the button. One item alone wears its picture wide. */
.mini-titem + .mini-titem { border-top: 1px solid var(--mini-line); }
.mini .mini-titem-hit { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 44px; margin: 0; padding: 7px 0; border: 0; border-radius: var(--mini-r-md); background: none; box-shadow: none; color: inherit; font: 400 13px/1.35 var(--mini-font); text-align: start; }
.mini button.mini-titem-hit { cursor: pointer; }
.mini button.mini-titem-hit:not(:disabled):active { transform: scale(.985); }
.mini .mini-titem-hit:focus-visible, .mini button.mini-tcard-more:focus-visible { outline: 2px solid var(--mini-accent); outline-offset: 2px; }
.mini-titem-pic { flex: none; width: 48px; height: 48px; border-radius: 8px; overflow: hidden; background: var(--mini-line); }
.mini-titem-pic img { display: block; width: 100%; height: 100%; object-fit: cover; opacity: 0; transition: opacity .25s ease; }
.mini-titem-pic img[data-on] { opacity: 1; }
.mini-titem-words { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.mini-titem-words .mini-tcard-label { font-weight: 600; }
.mini-titem-text { font-size: 12px; color: var(--mini-dim); display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }
.mini-titem-go { flex: none; width: 7px; height: 7px; margin-inline-end: 2px; border: solid var(--mini-dim); border-width: 1.5px 1.5px 0 0; transform: rotate(45deg); }
[dir="rtl"] .mini-titem-go { transform: rotate(-135deg); }
.mini-titem:only-child .mini-titem-hit { flex-wrap: wrap; }
.mini-titem:only-child .mini-titem-pic { flex: 0 0 100%; height: 150px; border-radius: 10px; }
.mini-titem:only-child .mini-titem-pic:empty { display: none; }
.mini-titem:only-child .mini-titem-text { -webkit-line-clamp: 2; }
.mini button.mini-tcard-more { align-self: flex-start; min-height: 36px; padding: 0 2px; border: 0; background: none; box-shadow: none; color: var(--mini-ink); font: 600 12px/1.2 var(--mini-font); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.mini-tcard-more, .mini-tcard-note { margin: 0; font-size: 11.5px; color: var(--mini-dim); }
.mini-tcard-link {
  align-self: flex-start; margin-top: 2px; padding: 7px 14px; border-radius: var(--mini-pill);
  background: var(--mini-ink); color: var(--mini-void); text-decoration: none; font: 600 12.5px/1.2 var(--mini-font);
}

/* ── our own sites: "Add a chat like this to your website" (promo.ts) ───────────────────────── */
.mini-promo {
  position: relative; display: flex; align-items: flex-start; gap: 10px; margin: 2px 0 10px;
  padding: 11px 34px 11px 11px; border-radius: 12px; border: 1px solid var(--mini-line);
  background:
    linear-gradient(135deg, color-mix(in srgb, var(--mini-accent) 14%, transparent), transparent 70%),
    var(--mini-void);
  box-shadow: 0 1px 2px rgba(0,0,0,.06);
}
.mini-promo-mark {
  flex: none; display: grid; place-items: center; width: 30px; height: 30px; border-radius: 9px;
  color: var(--mini-accent); background: color-mix(in srgb, var(--mini-accent) 16%, var(--mini-void));
}
.mini-promo-mark svg { display: block; width: 18px; height: 18px; }
.mini-promo-text { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.mini-promo-text b { font: 650 13px/1.3 var(--mini-font); color: var(--mini-ink); letter-spacing: -.005em; }
.mini-promo-text span { font: 400 12px/1.4 var(--mini-font); color: var(--mini-dim); }
.mini-promo-go {
  align-self: flex-start; margin-top: 5px; padding: 6px 12px; border-radius: var(--mini-pill);
  background: var(--mini-ink); color: var(--mini-void); text-decoration: none;
  font: 600 12px/1.2 var(--mini-font);
}
.mini-promo-go::after { content: " →"; }
.mini-promo-go:hover { opacity: .9; }
.mini-promo-x {
  position: absolute; top: 8px; right: 8px; display: grid; place-items: center; width: 22px; height: 22px;
  padding: 0; margin: 0; border: 0; border-radius: 50%; background: transparent; color: var(--mini-faint); cursor: pointer;
}
.mini-promo-x:hover { color: var(--mini-ink); background: color-mix(in srgb, var(--mini-ink) 8%, transparent); }
.mini-promo-x svg { display: block; width: 9px; height: 9px; }
[dir="rtl"] .mini-promo { padding: 11px 11px 11px 34px; }
[dir="rtl"] .mini-promo-x { right: auto; left: 8px; }
[dir="rtl"] .mini-promo-go::after { content: " ←"; }
/* No entrance of its own since 2026-10-15: it arrives with everything else in the first open's one frame
   (panel.ts, hold), and the panel's own rise is the only motion an open has. */

.mini .mini-guide-ring, .mini .mini-guide-pal { position: fixed; pointer-events: none !important; }
.mini .mini-guide-ring {
  z-index: -1; border: 2px solid var(--mini-accent); border-radius: 10px;
  box-shadow: 0 0 0 100vmax rgba(0, 0, 0, .16);
}
.mini .mini-guide-pal { z-index: 2; left: 0; top: 0; width: 0; height: 0; color: var(--mini-ink); }
.mini .mini-guide-pal[data-flying] { transition: transform .56s cubic-bezier(.2, .8, .2, 1); }
/* THE POINTER: the accent-coloured dart, its tip at the pal's origin (the point it shows). */
.mini-guide-cursor {
  position: absolute; left: -3.5px; top: -3px; color: var(--mini-accent); transform-origin: 3.5px 3px;
  filter: drop-shadow(0 2px 3px rgba(0,0,0,.28));
}
.mini-guide-cursor svg { display: block; }
.mini-guide-tap {
  position: absolute; left: 3.5px; top: 3px; width: 28px; height: 28px; margin: -14px 0 0 -14px;
  border-radius: 50%; border: 2px solid var(--mini-accent); opacity: 0; pointer-events: none;
}
.mini-guide-card {
  position: absolute; left: 18px; top: 22px; display: flex; align-items: flex-start; gap: 8px;
  width: max-content; max-width: min(280px, calc(100vw - 32px));
}
.mini-guide-pal[data-flip-x] .mini-guide-card { left: auto; right: 8px; flex-direction: row-reverse; }
.mini-guide-pal[data-flip-y] .mini-guide-card { top: auto; bottom: 10px; }
.mini-guide-face {
  flex: none; width: 34px; height: 34px; padding: 2px; border-radius: 50%;
  background: var(--mini-void); box-shadow: var(--mini-shadow); border: 1px solid var(--mini-line);
}
/* A pixel face: a light rounded square just 2 px larger than its dark plate on every side, for contrast
   with whatever the page is. The plate's own corners are about 6.6 px at 30 px. */
.mini-guide-face[data-pixel] {
  border: 0; border-radius: 9px; background: #fbfcfd;
  box-shadow: 0 0 0 .5px rgba(0,0,0,.10), 0 2px 6px rgba(0,0,0,.18);
}
.mini-guide-face svg { display: block; }
.mini-guide-say, .mini-guide-x { pointer-events: auto; }
/* THE BUBBLE: a speech bubble whose corner nearest the face is tight, so it reads as the face speaking. */
.mini-guide-say {
  display: flex; flex-direction: column; align-items: flex-start; gap: 8px;
  padding: 10px 13px; border-radius: 4px 14px 14px 14px; background: var(--mini-void); color: var(--mini-ink);
  border: 1px solid var(--mini-line); font: 500 13.5px/1.45 var(--mini-font); letter-spacing: -.005em;
  box-shadow: 0 10px 28px rgba(0,0,0,.14), 0 2px 6px rgba(0,0,0,.08);
}
.mini-guide-pal[data-flip-x] .mini-guide-say { border-radius: 14px 4px 14px 14px; }
.mini-guide-pal[data-flip-y] .mini-guide-say { border-radius: 14px 14px 14px 4px; }
.mini-guide-pal[data-flip-x][data-flip-y] .mini-guide-say { border-radius: 14px 14px 4px 14px; }
.mini-guide-back {
  border: 0; border-radius: var(--mini-pill); padding: 6px 12px; cursor: pointer;
  background: var(--mini-ink); color: var(--mini-void); font: 600 12px/1.2 var(--mini-font);
}
.mini-guide-x {
  flex: none; display: grid; place-items: center; width: 24px; height: 24px; padding: 0; margin: 0;
  border-radius: 50%; border: 1px solid var(--mini-line); cursor: pointer;
  background: var(--mini-void); color: var(--mini-dim); box-shadow: var(--mini-shadow);
}
.mini-guide-x svg { display: block; width: 10px; height: 10px; }
.mini-guide-x:hover { color: var(--mini-ink); }
@media (prefers-reduced-motion: no-preference) {
  /* In flight the dart leans into the move; on landing it taps, the ripple spreads and it settles into
     a slow bob. The bubble and the face open a beat after the tap, so the eye goes pointer, then words. */
  .mini-guide-cursor { transition: transform .3s cubic-bezier(.2, .8, .2, 1); }
  .mini-guide-pal[data-flying]:not([data-arrived]) .mini-guide-cursor { transform: rotate(-14deg) scale(1.08); }
  .mini-guide-pal[data-arrived] .mini-guide-cursor {
    animation: mini-guide-tap-in .36s cubic-bezier(.3, 1.4, .5, 1) both, mini-guide-bob 2.4s ease-in-out .5s infinite;
  }
  .mini-guide-pal[data-arrived] .mini-guide-tap { animation: mini-guide-ripple .7s ease-out both; }
  .mini-guide-card { opacity: 0; transform: translateY(4px) scale(.94); transform-origin: 0 0; }
  .mini-guide-pal[data-flip-x] .mini-guide-card { transform-origin: 100% 0; }
  .mini-guide-pal[data-arrived] .mini-guide-card {
    transition: opacity .22s ease-out .12s, transform .32s cubic-bezier(.2, 1.2, .4, 1) .12s;
    opacity: 1; transform: none;
  }
  @keyframes mini-guide-tap-in { 0% { transform: scale(1) } 40% { transform: scale(.78) } 100% { transform: scale(1) } }
  @keyframes mini-guide-bob { 0%, 100% { transform: translate(0, 0) } 50% { transform: translate(1px, -2px) } }
  @keyframes mini-guide-ripple { 0% { opacity: .75; transform: scale(.2) } 100% { opacity: 0; transform: scale(1.6) } }
}
@media (prefers-reduced-motion: no-preference) {
  .mini .mini-guide-ring { animation: mini-guide-in .5s ease-out; }
  @keyframes mini-guide-in { from { box-shadow: 0 0 0 100vmax rgba(0,0,0,0); transform: scale(1.06); opacity: 0 } to { opacity: 1 } }
}
@media (prefers-reduced-motion: reduce) {
  .mini-row[data-wait]::after, .mini-conn[data-busy] span { animation: none; background: none; color: var(--mini-dim); }
}

@media (max-width: 480px) {
  /* A thumb-sized close button on the whole-screen sheet: the one way out is the easiest thing to hit. */
  .mini-panel .mini-header .mini-icon { width: 44px; height: 44px; font-size: 18px; }
}
/* 16 px on a touch screen, every field the panel draws (a form, the lead card, the email box): under that,
   iOS zooms the whole page on focus. */
@media (pointer: coarse) {
  .mini input, .mini textarea, .mini select { font-size: 16px !important; }
}
`;
