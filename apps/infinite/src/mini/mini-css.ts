/**
 * ONE STYLESHEET FOR TWO IMPLEMENTATIONS — the floating widget and the embed (DESIGN.md, "The
 * floating widget (and the embed)").
 *
 * The widget on our own landing page is Vue; the widget on somebody else's site is 400 lines of DOM
 * inside a closed shadow root. They are the SAME product, so they must be the same pixels, and the
 * only way to guarantee that is one stylesheet and one set of class names rather than two that drift.
 *
 * WHY A STRING, AND WHY THIS MODULE IMPORTS NOTHING. The embed ships as one self-contained IIFE
 * under 60 KB gz: a `.css` file would be a second request that can fail on a stranger's site,
 * and any import here would drag a module graph into that budget. So this is a string with no
 * dependencies, injected into the shadow root by the embed and into a `<style data-mini>` by the app.
 *
 * WHY IT CARRIES ITS OWN TOKENS. `src/style.css` owns the app's variables; this widget cannot depend
 * on them, because on somebody else's website there is no `style.css` and no `:root` to read. Every
 * colour below is a `--mini-*` variable declared on `.mini` itself. The values are DESIGN.md's
 * palette, light first, dark under `prefers-color-scheme` — plus `[data-theme]` overrides, which
 * match in the app's document (where the theme is a choice) and simply never match inside a shadow
 * root (where the host page's `html` is out of reach).
 *
 * EVERY SELECTOR IS UNDER `.mini`. In the shadow root that is belt and braces; in the app's own
 * document it is the rule that keeps a widget stylesheet from restyling the landing page behind it.
 */

/**
 * THE LOOKS ROW — the one block of this sheet that is ALSO used outside the widget.
 *
 * WHICH IS WHY EVERY SELECTOR HERE STANDS ALONE: no `.mini ` ancestor, because in the app there is
 * none. The colours go through `--looks-*`, which resolve in three steps — the widget's token if a
 * `.mini` is above (inside the shadow root it always is), then the APP's token of the same role
 * (`src/style.css`), then a literal. One row, two palettes, and nothing to keep in step by hand.
 *
 * Five slots and never a scroller: the centre at 96 px, its neighbours at 56 and a hint of the two
 * beyond at 34 — the two hints are what a 375 px phone drops (the media query at the foot of MINI_CSS).
 */
export const LOOKS_CSS = `
.mini-looks {
  --looks-void: var(--mini-void, var(--color-void, #ffffff));
  --looks-panel: var(--mini-panel, var(--color-panel, #f4f4f5));
  --looks-line: var(--mini-line, var(--color-line, #e4e4e7));
  --looks-ink: var(--mini-ink, var(--color-ink, #111113));
  --looks-dim: var(--mini-dim, var(--color-ink-dim, #6b6b74));
  --looks-faint: var(--mini-faint, var(--color-ink-faint, #9b9ba3));
  --looks-font: var(--mini-font, -apple-system, "Inter", "Segoe UI", system-ui, sans-serif);
  --looks-mono: var(--mini-mono, "JetBrains Mono", ui-monospace, "SF Mono", Menlo, monospace);
  display: flex; flex-direction: column; align-items: stretch; gap: 10px;
}
.mini-looks-row { display: flex; align-items: center; justify-content: center; gap: 4px; }
.mini-looks-arrow {
  flex: none; width: 28px; height: 28px; padding: 0; border-radius: 999px;
  border: 1px solid var(--looks-line); background: var(--looks-void); color: var(--looks-dim);
  cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
  font: 400 14px/1 var(--looks-font);
}
.mini-looks-arrow:hover { color: var(--looks-ink); border-color: var(--looks-dim); }
.mini-looks-track {
  flex: 1 1 auto; min-width: 0; display: flex; align-items: center; justify-content: center; gap: 4px;
}
.mini-looks-item {
  flex: none; display: inline-flex; flex-direction: column; align-items: center; justify-content: center;
  border: 1px solid transparent; background: transparent; color: var(--looks-ink);
  padding: 5px; border-radius: 18px; cursor: pointer; font: inherit;
}
/* Dimmed, not greyed: the faces beside the one you are on are the same faces, further away. */
.mini-looks-item[data-pos="far"] { opacity: .34; }
.mini-looks-item[data-pos="near"] { opacity: .62; }
.mini-looks-item[data-pos="near"]:hover, .mini-looks-item[data-pos="far"]:hover { opacity: 1; }
.mini-looks-item[data-pos="current"] { border-color: var(--looks-line); background: var(--looks-panel); }
.mini-looks-face { display: inline-flex; align-items: center; justify-content: center; }
.mini-looks-name { text-align: center; font: 600 12.5px/1.35 var(--looks-font); color: var(--looks-ink); }
.mini-looks-of { display: block; font: 400 11px/1.4 var(--looks-font); color: var(--looks-faint); }
/* The eighteen, plus one the person types. A ring inside each, so white on white is still a swatch. */
.mini-looks-swatches { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.mini-looks-swatch {
  flex: none; width: 22px; height: 22px; padding: 0; border-radius: 999px;
  border: 2px solid transparent; cursor: pointer;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 18%, transparent);
}
.mini-looks-swatch[data-on="1"] { border-color: var(--looks-ink); }
/* The custom one is a real <input type="color"> laid over a swatch: the browser's own picker, and the
   swatch shows what came back from it. The overflow rule is what keeps it round in Safari. */
.mini-looks-pick { position: relative; overflow: hidden; display: inline-block; }
.mini-looks-pick input[type="color"] {
  position: absolute; inset: 0; width: 100%; height: 100%; padding: 0; margin: 0;
  border: 0; background: transparent; opacity: 0; cursor: pointer;
}
.mini-looks-pick:focus-within { box-shadow: 0 0 0 2px color-mix(in srgb, var(--looks-ink) 18%, transparent); }
.mini-looks-hex { font: 400 11px/1.4 var(--looks-mono); color: var(--looks-dim); }
/* A phone: the hint of the two beyond is the first thing to go, so previous · current · next still
   fit side by side at 375 px with nothing scrolling sideways. */
/* The two "hint" slots go when the ROW is narrow, not when the viewport is: in the app the panel
   sits in a column beside the workspace, and at 800 px with the workspace open that column is
   300 px wide on a wide screen. Measured on the container, so the same rule serves the embed's
   400 px panel, the app's column and a phone. The media query stays as the fallback for a browser
   without container queries (a face row off by two hints, not a broken one). */
.mini-looks { container-type: inline-size; }
@media (max-width: 480px) {
  .mini-looks-item[data-pos="far"] { display: none; }
}
@container (max-width: 480px) {
  .mini-looks-item[data-pos="far"] { display: none; }
}
@media (prefers-reduced-motion: no-preference) {
  .mini-looks-item { transition: opacity .16s ease-out; }
  .mini-looks-item[data-pos="current"] .mini-looks-face { animation: mini-looks-in .16s ease-out; }
  @keyframes mini-looks-in { from { transform: scale(.92); opacity: .4 } to { transform: none; opacity: 1 } }
}
`;

/**
 * THE WIDGET WITHOUT THE LOOKS ROW — what the embed injects (`embed/src/panel/styles.ts`). The Looks row
 * is the owner's wizard's, and the wizard is `m/setup.js`: it injects `LOOKS_CSS` itself when it opens,
 * so a visitor's `e.js` does not carry two and a half kilobytes of a screen they will never see
 * (2026-09-25, the byte budget). The app's own widget takes `MINI_CSS`, both halves, as before.
 */
export const MINI_CORE_CSS = `
:host { all: initial; }
.mini, .mini *, .mini *::before, .mini *::after { box-sizing: border-box; }
/* The hidden attribute is how this widget hides a row it may show again, and every display rule
   below would otherwise out-specify the browser's own [hidden] { display: none }. */
.mini [hidden] { display: none !important; }
.mini {
  --mini-void: #ffffff; --mini-card: #fafafa; --mini-panel: #f4f4f5; --mini-panel-2: #ececee;
  --mini-line: #e4e4e7; --mini-ink: #111113; --mini-dim: #686871; --mini-faint: #9b9ba3;
  --mini-accent: #16a37a; --mini-red: #d64545; --mini-amber: #c98a12;
  --mini-shadow: 0 12px 40px rgba(0,0,0,.18);
  --mini-font: -apple-system, "Inter", "Segoe UI", system-ui, sans-serif;
  --mini-mono: "JetBrains Mono", ui-monospace, "SF Mono", Menlo, monospace;
  /* WHERE IT SITS AND WHAT SHAPE IT IS, as variables rather than as numbers in
     forty rules. The values here ARE the widget as it always was — the 'm' size, the round corners,
     16 px from the corner — so an element carrying none of the data-* attributes below (the app's own
     MiniWidget.vue) renders exactly what it rendered before any of this existed. */
  --mini-offset-x: 16px; --mini-offset-y: 16px;
  --mini-launcher-size: 48px; --mini-launcher-face: 22px;
  --mini-panel-w: 400px; --mini-drawer-w: 440px; --mini-type: 13px;
  --mini-r-lg: 18px; --mini-r-md: 14px; --mini-r-sm: 10px; --mini-pill: 999px;
  position: fixed; inset-inline-end: 16px; bottom: 16px; z-index: 2147483646;
  display: flex; flex-direction: column; align-items: flex-end; gap: 10px;
  font: 400 var(--mini-type)/1.55 var(--mini-font); color: var(--mini-ink);
  -webkit-font-smoothing: antialiased;
  /* Everything a host page could hand down by inheritance is pinned here, so the widget reads the
     same on a site with letter-spaced uppercase buttons and a 62.5% root font as it does on ours.
     Sizes below are px, never rem, for the same reason. */
  letter-spacing: normal; word-spacing: normal; text-transform: none; text-align: start;
  text-indent: 0; text-shadow: none; font-variant: normal; font-feature-settings: normal;
  line-height: 1.55; white-space: normal; direction: ltr; visibility: visible; opacity: 1;
  cursor: auto; pointer-events: auto; filter: none; transform: none;
}
/* RIGHT-TO-LEFT. The direction: ltr above is a defence against a host page handing its own direction
   down, and it out-specifies the browser's own [dir="rtl"] rule — so an Arabic, Hebrew, Persian or
   Urdu panel needs this one line to turn round, and every physical left/right below was moved to a
   logical property so that this is ALL it needs. The dir attribute is written on .mini itself by
   panel/panel.ts and MiniWidget.vue; the host page's own direction is never touched. */
.mini[dir="rtl"] { direction: rtl; }
@media (prefers-color-scheme: dark) {
  .mini {
    --mini-void: #0f0f10; --mini-card: #131315; --mini-panel: #18181b; --mini-panel-2: #212124;
    --mini-line: #2a2a2e; --mini-ink: #ededef; --mini-dim: #9a9aa3; --mini-faint: #64646c;
    --mini-accent: #4ade9b; --mini-red: #f0555f; --mini-amber: #ecc36b;
    --mini-shadow: 0 12px 40px rgba(0,0,0,.5);
  }
}
[data-theme="dark"] .mini, .mini[data-theme="dark"] {
  --mini-void: #0f0f10; --mini-card: #131315; --mini-panel: #18181b; --mini-panel-2: #212124;
  --mini-line: #2a2a2e; --mini-ink: #ededef; --mini-dim: #9a9aa3; --mini-faint: #64646c;
  --mini-accent: #4ade9b; --mini-red: #f0555f; --mini-amber: #ecc36b;
  --mini-shadow: 0 12px 40px rgba(0,0,0,.5);
}
[data-theme="light"] .mini, .mini[data-theme="light"] {
  --mini-void: #ffffff; --mini-card: #fafafa; --mini-panel: #f4f4f5; --mini-panel-2: #ececee;
  --mini-line: #e4e4e7; --mini-ink: #111113; --mini-dim: #686871; --mini-faint: #9b9ba3;
  --mini-accent: #16a37a; --mini-red: #d64545; --mini-amber: #c98a12;
  --mini-shadow: 0 12px 40px rgba(0,0,0,.18);
}
/* Only the family, and only where a browser would otherwise impose its own. A shorthand font or
   colour here would out-specify every .mini-* control below (element + class beats a bare class),
   which is how a white arrow on a black send button once came out black on black. */
.mini button, .mini input, .mini textarea, .mini select { font-family: inherit; }
/* No browser outline anywhere. Keyboard focus is a soft ink ring on buttons and
   links; a field marks focus with its border. Never the accent, never on a click. */
.mini :focus { outline: none; }
.mini button:focus-visible, .mini a:focus-visible, .mini [tabindex]:focus-visible {
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--mini-ink) 18%, transparent);
}
.mini input:focus, .mini textarea:focus, .mini select:focus {
  border-color: color-mix(in srgb, var(--mini-ink) 28%, transparent) !important; box-shadow: none !important;
}
.mini svg { display: block; }
@media (prefers-reduced-motion: reduce) { .mini * { transition: none !important; scroll-behavior: auto !important; } }

/* ── the launcher ─────────────────────────────────────────────────────────────────────────────── */
.mini-launcher {
  display: inline-flex; align-items: center; gap: 8px; cursor: pointer; position: relative;
  padding: 9px 16px; padding-inline-start: 10px; border-radius: var(--mini-pill); border: 1px solid var(--mini-line);
  background: var(--mini-void); color: var(--mini-ink);
  font: 600 var(--mini-type)/1 var(--mini-font); box-shadow: var(--mini-shadow);
}
.mini-launcher:hover { background: var(--mini-panel); }
.mini-launcher .mini-face { width: var(--mini-launcher-face); height: var(--mini-launcher-face); }
/* THE REPLY DOT: an owner answered while the panel was shut. The accent, because
   this is the one thing on the launcher that is news; cleared the moment the panel is opened. */
.mini-launcher[data-reply]::after {
  content: ""; position: absolute; top: -1px; right: -1px; width: 10px; height: 10px;
  border-radius: 50%; background: var(--mini-accent); box-shadow: 0 0 0 2px var(--mini-void);
}

/* ── the panel ────────────────────────────────────────────────────────────────────────────────── */
.mini-panel {
  display: none; flex-direction: column; width: var(--mini-panel-w); max-width: calc(100vw - 32px);
  height: 640px; max-height: calc(100vh - 32px);
  background: var(--mini-void); border: 1px solid var(--mini-line); border-radius: var(--mini-r-lg);
  box-shadow: var(--mini-shadow); overflow: hidden;
}
.mini-panel[data-open="1"] { display: flex; }
.mini-panel[data-open="1"] ~ .mini-launcher { display: none; }

/*
   THE POSITION IS PHYSICAL, and that is the one deliberate exception to this sheet's logical
   properties. An Arabic panel still turns its insides round ('[dir="rtl"]' above); the CORNER does
   not, because it is furniture on somebody else's page and an owner who said bottom-left meant the
   left of the screen in every language.

   AND NEVER A TRANSFORM ON '.mini', whatever a centred layout would prefer: the pick overlay is a
   'position: fixed' CHILD of it (see the note where 'transform: none' is pinned), and a transform
   here would shrink the overlay to the widget's own box. So a centred or an edge layout SPANS its
   axis instead, stops taking pointer events, and hands them back to its children — of which the
   overlay is one. */
.mini[data-pos^="bottom-"] { top: auto; bottom: var(--mini-offset-y); }
.mini[data-pos$="-edge"] { inset-inline: auto; top: 0; bottom: 0; justify-content: center; }
.mini[data-pos="bottom-right"] { inset-inline: auto; right: var(--mini-offset-x); align-items: flex-end; }
.mini[data-pos="bottom-left"] { inset-inline: auto; left: var(--mini-offset-x); align-items: flex-start; }
.mini[data-pos="bottom-center"] { inset-inline: 0; align-items: center; }
.mini[data-pos="right-edge"] { right: 0; align-items: flex-end; }
.mini[data-pos="left-edge"] { left: 0; align-items: flex-start; }
.mini[data-pos="bottom-center"], .mini[data-pos$="-edge"] { pointer-events: none; }
.mini[data-pos="bottom-center"] > *, .mini[data-pos$="-edge"] > * { pointer-events: auto; }
/* THE EDGE TAB: the same button with the same classes, turned ninety degrees and flat against the
   glass. A tab is a pill that ran out of horizontal room, not a second control. The flat side is a
   PHYSICAL corner for the same reason the position is. */
.mini[data-pos$="-edge"] .mini-launcher { flex-direction: column; gap: 7px; padding: 13px 7px; }
.mini[data-pos$="-edge"] .mini-launcher > span:not(.mini-face) { writing-mode: vertical-rl; }
.mini[data-pos="right-edge"] .mini-launcher { border-top-right-radius: 0; border-bottom-right-radius: 0; }
.mini[data-pos="left-edge"] .mini-launcher { border-top-left-radius: 0; border-bottom-left-radius: 0; }

/* THE THREE LAUNCHERS. 'face-label' is the pill exactly as it was and therefore has no rule at all;
   'face' is the round button (a face with no face falls back to the label — 'chrome.ts' decides that,
   not this sheet); 'label' is the pill with the word and nothing else. */
.mini[data-launcher="face"] .mini-launcher {
  width: var(--mini-launcher-size); height: var(--mini-launcher-size); padding: 0;
  border-radius: var(--mini-pill); justify-content: center;
}
.mini[data-launcher="face"] .mini-launcher > span:not(.mini-face) { display: none; }
.mini[data-launcher="label"] .mini-launcher .mini-face { display: none; }
.mini[data-launcher="label"] .mini-launcher { padding-inline-start: 16px; }
/* The pill's own height follows the size — and only where a size was CHOSEN, so the unsized widget
   keeps the height its padding has always given it. */
.mini[data-size] .mini-launcher { min-height: var(--mini-launcher-size); }

/* THE THREE SIZES, as five variables and no second rule anywhere in this file. 'm' is the block at
   the top of this sheet — 48/22, 400/440, 13 px — and therefore has no row here. */
.mini[data-size="s"] {
  --mini-launcher-size: 40px; --mini-launcher-face: 18px;
  --mini-panel-w: 360px; --mini-drawer-w: 400px; --mini-type: 12px;
}
.mini[data-size="l"] {
  --mini-launcher-size: 56px; --mini-launcher-face: 26px;
  --mini-panel-w: 440px; --mini-drawer-w: 480px; --mini-type: 14px;
}

/* THE CORNERS. 'round' is the base (18/14/10 and a 999 px pill) and needs no rule. */
.mini[data-radius="soft"] { --mini-r-lg: 10px; --mini-r-md: 8px; --mini-r-sm: 6px; --mini-pill: 10px; }
.mini[data-radius="square"] { --mini-r-lg: 4px; --mini-r-md: 3px; --mini-r-sm: 2px; --mini-pill: 4px; }

/* THE DRAWER: the same panel, full height against the launcher's own edge. 'position: fixed' on a
   child of '.mini' is viewport-relative for the same reason the pick overlay is — nothing here is
   ever given a transform — so the drawer needs no wrapper and no second stacking context. */
.mini[data-panel="drawer"] .mini-panel {
  position: fixed; top: 0; bottom: 0; right: 0; height: auto; max-height: none;
  width: var(--mini-drawer-w); max-width: 100vw; border-radius: 0; border-block: 0;
}
.mini[data-panel="drawer"][data-pos="bottom-left"] .mini-panel,
.mini[data-panel="drawer"][data-pos="left-edge"] .mini-panel { left: 0; right: auto; }

/* ── the nudge: one sentence beside the launcher, after a delay, while the panel is closed ─────
   NOT '.mini-bubble', which is fixed and anchored by JS to something on the host page. This one is
   in flow beside the launcher and is four declarations of its own rather than three overrides of
   somebody else's. The ✕ is the feedback bubble's ✕, to the pixel. */
.mini-nudge {
  display: flex; align-items: flex-start; gap: 8px; max-width: min(260px, calc(100vw - 32px));
  padding: 8px 10px; border-radius: var(--mini-r-md); border: 1px solid var(--mini-line);
  background: var(--mini-void); box-shadow: var(--mini-shadow); font-size: 12px; line-height: 1.4;
}
.mini-nudge-x {
  flex: none; border: 0; background: transparent; color: var(--mini-faint);
  cursor: pointer; padding: 0; font-size: 13px; line-height: 1.35;
}
.mini-nudge-x:hover { color: var(--mini-ink); }

.mini-header {
  display: flex; align-items: center; gap: 9px; padding: 11px 12px;
  border-bottom: 1px solid var(--mini-line); background: var(--mini-card);
}
.mini-face { width: 26px; height: 26px; flex: none; }
.mini-face svg { width: 100%; height: 100%; border-radius: 7px; }
/* THE TWO FACES THAT HAVE NO EXPRESSIONS (2026-09-12). A photograph and a chat bubble cannot smile,
   so a mood reaches them as a turning ring while the agent is busy and a corner dot when it needs
   the person (mini/brand.ts::badgeMarkup). Both are CSS and not a timer, so reduced motion stops
   them by itself: the ring holds still and the dot stops blinking, and both are still visible. */
.mini-face .mini-face-ring { opacity: .9; transform-origin: 50% 50%; }
.mini-face .mini-face-dot { opacity: 1; }
@media (prefers-reduced-motion: no-preference) {
  .mini-face .mini-face-ring { animation: mini-face-turn 1.1s linear infinite; }
  .mini-face .mini-face-dot { animation: mini-face-blink 1.2s ease-in-out infinite; }
  @keyframes mini-face-turn { to { transform: rotate(360deg) } }
  @keyframes mini-face-blink { 0%, 100% { opacity: 1 } 50% { opacity: .25 } }
}
.mini-head-logo{flex:none;width:26px;height:26px;border-radius:6px;object-fit:contain}
.mini-heading { min-width: 0; display: flex; flex-direction: column; }
/* A name is whatever script it is written in, and never the panel's. plaintext lets the title and
   the launcher's label take their direction from their own first strong character — so "00 Mini"
   stays "00 Mini" on an Arabic panel, and an owner who named their agent in Hebrew gets Hebrew. */
.mini-title { font: 600 13px/1.3 var(--mini-font); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; unicode-bidi: plaintext; }
.mini-launcher > span, .mini-nudge > span { unicode-bidi: plaintext; }
.mini-title.mini-wordmark{max-width:45%;font:700 15px/1.2 var(--mini-wordmark-font,var(--mini-font));color:var(--mini-accent-ink,var(--mini-ink))}
.mini-sub { font-size: 11px; color: var(--mini-dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mini-actions { margin-inline-start: auto; display: flex; align-items: center; gap: 2px; }
.mini-icon {
  border: 0; background: transparent; color: var(--mini-dim); cursor: pointer;
  width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center;
  border-radius: 8px; font: 400 15px/1 var(--mini-font);
}
.mini-icon:hover { background: var(--mini-panel-2); color: var(--mini-ink); }

/* ── the transcript ───────────────────────────────────────────────────────────────────────────── */
.mini-body {
  flex: 1; overflow-y: auto; overflow-x: hidden; padding: 14px 12px;
  display: flex; flex-direction: column; gap: 10px;
}
.mini-row { max-width: 100%; overflow-wrap: anywhere; }
.mini-row.me {
  align-self: flex-end; max-width: 85%; background: var(--mini-panel); border-radius: 14px; border-end-end-radius: 4px;
  padding: 7px 11px; white-space: pre-wrap;
}
/* A context line the widget added to the message is SHOWN — a person may read everything their
   agent was told — but it is two lines of it, not eight: the sentence they typed is the message. */
.mini-row.me .mini-note {
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
  overflow: hidden; margin-bottom: 4px; font-family: var(--mini-mono); font-size: 10.5px;
}
.mini-row.them { align-self: stretch; }
/* The wait, in words (embed/src/panel/panel.ts): an attribute, so it is never part of the answer. */
.mini-row[data-wait]::after { content: attr(data-wait); color: var(--mini-dim); }
.mini-row.status, .mini-row.tool {
  align-self: stretch; color: var(--mini-dim); font-size: 11.5px;
  display: flex; align-items: center; flex-wrap: wrap; gap: 5px 7px; font-family: var(--mini-mono);
}
.mini-row.tool .mini-dot {
  width: 5px; height: 5px; border-radius: 50%; background: var(--mini-faint); flex: none;
}
.mini-row.tool[data-state="running"] .mini-dot { background: var(--mini-accent); }
.mini-row.tool[data-state="failed"] .mini-dot { background: var(--mini-red); }
.mini-row.error {
  align-self: stretch; color: var(--mini-red); font-size: 12px;
  border: 1px solid color-mix(in srgb, var(--mini-red) 35%, transparent);
  border-radius: 12px; padding: 8px 10px;
}
.mini-row.error button, .mini-unsent button {
  display: block; margin-top: 6px; border: 1px solid var(--mini-line); background: transparent;
  border-radius: 8px; padding: 4px 9px; cursor: pointer; font: 600 11px/1 var(--mini-font);
  color: var(--mini-ink);
}
.mini-row.footer { color: var(--mini-faint); font-size: 11px; }
/* A LINE THAT DID NOT GO (embed/src/panel/send-state.ts): the bubble stays, dimmed, and under it the
   reason and Retry; offline is a bar under the header, a 429 a countdown above the composer. */
.mini-row.me[data-unsent] { opacity: .72; }
.mini-unsent { justify-content: flex-end; }
.mini-unsent button { display: inline-block; margin: 0; }
.mini-wait { padding: 7px 12px 0; font-size: 11.5px; color: var(--mini-dim); background: var(--mini-card); border-top: 1px solid var(--mini-line); }
.mini-offline { color: var(--mini-ink); }
/* The sponsor's links (components/SponsorLine.vue), which this shadow root would otherwise paint the
   browser's own blue: a receipt reads as a receipt, and the underline waits for the pointer. */
.mini-row.footer a { color: inherit; text-decoration: none; }
.mini-row.footer a:hover { text-decoration: underline; }
.mini-row.owner {
  align-self: stretch; border-inline-start: 3px solid var(--mini-accent); padding-inline-start: 9px;
}
.mini-row.owner b { display: block; font-size: 10.5px; color: var(--mini-dim); font-weight: 600; }
/* The bar takes what the line leaves, and never shrinks to a dot on a long download line. */
.mini-bar { height: 3px; border-radius: 999px; background: var(--mini-panel-2); overflow: hidden; flex: 1 0 72px; }
.mini-bar i { display: block; height: 100%; background: var(--mini-accent); transition: width .16s ease-out; }

/* ── rendered markdown ────────────────────────────────────────────────────────────────────────── */
.mini-md { font-size: 13px; line-height: 1.6; }
.mini-md > :first-child { margin-top: 0; }
.mini-md > :last-child { margin-bottom: 0; }
.mini-md p { margin: 0 0 8px; }
.mini-md h1, .mini-md h2, .mini-md h3, .mini-md h4 { margin: 14px 0 6px; font-size: 13.5px; font-weight: 650; }
.mini-md ul, .mini-md ol { margin: 0 0 8px; padding-inline-start: 20px; }
.mini-md li { margin: 2px 0; }
/* LINKS ARE INK, NOT PAINT: the mint accent is 3.2:1 on white, so a link is the accent mixed toward the
   ink (4.5:1 on every surface, both themes), or the workspace's own ink where a brand set one. */
.mini-md a { color: var(--mini-accent-ink, color-mix(in srgb, var(--mini-accent) 70%, var(--mini-ink))); }
.mini-md code {
  font: 400 12px/1.4 var(--mini-mono); background: var(--mini-panel); border-radius: 5px; padding: 1px 4px;
}
.mini-md pre, .mini-md .md-code {
  margin: 0 0 8px; padding: 9px 10px; background: var(--mini-panel); border-radius: 10px;
  overflow-x: auto; max-height: 260px;
}
.mini-md pre code { background: transparent; padding: 0; font-size: 12px; white-space: pre; }
/* CODE DOES NOT MIRROR. A snippet, a path and a six-word code read left to right in every language,
   so they are bidi islands of their own rather than lines the panel's direction gets to reorder. */
.mini-md pre, .mini-md code, .mini-pre {
  direction: ltr; unicode-bidi: isolate; text-align: left;
}
.mini-md blockquote {
  margin: 0 0 8px; padding-inline-start: 10px; border-inline-start: 2px solid var(--mini-line); color: var(--mini-dim);
}
.mini-md hr { border: 0; border-top: 1px solid var(--mini-line); margin: 12px 0; }
.mini-md img { max-width: 100%; height: auto; border-radius: 8px; }
.mini-md table { border-collapse: collapse; width: 100%; margin: 0 0 8px; font-size: 12px; display: block; overflow-x: auto; }
.mini-md th, .mini-md td { border: 1px solid var(--mini-line); padding: 4px 7px; text-align: start; }
.mini-md th { background: var(--mini-panel); font-weight: 600; }
/* A TOOL CALL, DRAWN AS ONE — the same chip the app draws (src/style.css, .md-toolcall), because a
   local model on the prompt-tool fallback writes its calls as JSON into the answer and the raw object
   streams into the bubble before the final message replaces it. Both themes come free: every colour
   here is a --mini-* token. The gear is a ::before, not an icon: the renderer returns a string. */
.mini-md .md-toolcall {
  display: inline-flex; align-items: baseline; gap: 5px; max-width: 100%; vertical-align: baseline;
  font: 400 11.5px/1.5 var(--mini-mono); background: var(--mini-panel);
  border: 1px solid var(--mini-line); border-radius: 8px; padding: 1px 7px; padding-inline-start: 5px;
  white-space: nowrap; overflow: hidden;
}
.mini-md .md-toolcall::before { content: "⚙"; flex: none; color: var(--mini-faint); font-size: 10px; }
.mini-md .md-toolcall-name { flex: none; color: var(--mini-ink); font-weight: 600; }
/* The arguments are the half that gives: a long note ellipses rather than pushing the name out. */
.mini-md .md-toolcall-args { min-width: 0; color: var(--mini-dim); overflow: hidden; text-overflow: ellipsis; }
.mini-md .md-toolcall-count { flex: none; color: var(--mini-faint); }
.mini-md .md-toolcall-typing { color: var(--mini-dim); }
@media (prefers-reduced-motion: no-preference) {
  .mini-md .md-toolcall-typing { animation: mini-pulse 1.4s ease-in-out infinite; }
}

/* ── the composer ─────────────────────────────────────────────────────────────────────────────── */
.mini-composer {
  display: flex; align-items: flex-end; gap: 7px; padding: 10px 12px;
  border-top: 1px solid var(--mini-line); background: var(--mini-card);
}
/* ONE LINE, LEVEL WITH THE BUTTONS (36 px: 7 + 20 + 7 + the two border pixels), growing with what is
   written (the panel sets the height from scrollHeight) up to 120 px, where it starts to scroll. The
   line-height is in pixels so the phone's 16 px font does not make the first line taller than a button. */
.mini-input {
  display: block; flex: 1; min-width: 0; resize: none; height: 36px; min-height: 36px; max-height: 120px;
  overflow-y: auto; padding: 7px 12px; border-radius: var(--mini-r-md); border: 1px solid var(--mini-line);
  background: var(--mini-void); color: var(--mini-ink); font: 400 var(--mini-type)/20px var(--mini-font);
}
.mini-input::placeholder { color: var(--mini-faint); }
/* 16 px on a touch screen: under that, iOS zooms the whole page on focus. */
@media (pointer: coarse) { .mini-input { font-size: 16px; } }
.mini-send, .mini-stop, .mini-attach, .mini-pick-point {
  flex: none; width: 36px; height: 36px; border-radius: var(--mini-pill); border: 0; cursor: pointer;
  display: inline-flex; align-items: center; justify-content: center;
  background: var(--mini-ink); color: var(--mini-void); font: 600 14px/1 var(--mini-font);
}
/* The attach button and the feedback pointer are the same control in the same clothes: a mode you
   enter, not the thing you came to do. Written once, on both selectors. */
.mini-attach, .mini-pick-point { background: transparent; color: var(--mini-dim); border: 1px solid var(--mini-line); }
.mini-attach:hover, .mini-pick-point:hover { color: var(--mini-ink); background: var(--mini-panel); }
.mini-send:disabled { opacity: .35; cursor: default; }
.mini-stop { background: var(--mini-red); color: #fff; }

/* THE FOOTER WRAPS AS A ROW OF ITEMS, not just inside its sentence (2026-09-12, the credit).
   Four things live here now — "Powered by 00 Mini", "Clear memory", the sentence about where this
   conversation goes, and a sponsor slot — and on a 375 px phone the panel is 343 px wide. Without
   wrap the fourth thing would push the third out of the box; with it the row becomes two lines, the
   credit and the control first, the sentence under them. The row gap is 4 and the column gap is
   still 8: 8 px between two lines of 10.5 px text reads as two paragraphs. */
.mini-footer {
  display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; padding: 7px 12px;
  border-top: 1px solid var(--mini-line); color: var(--mini-dim); font-size: 10.5px;
}
/* The one line of attribution (embed/src/panel/credit.ts): the footer's own type and colour, not a
   badge and not a second accent. Underlined on HOVER only — a permanently underlined link in a
   footer reads as a warning, and this is a signature. It refuses to wrap for the same reason the
   button does: "Powered by 00 / Mini" is the product's name broken in half. */
.mini-credit-sep { flex: none; white-space: nowrap; }
.mini-credit { color: inherit; text-decoration: none; }
.mini-credit:hover { color: var(--mini-dim); text-decoration: underline; }
.mini-footer button {
  border: 0; background: transparent; color: var(--mini-dim); text-decoration: underline;
  cursor: pointer; padding: 0; font: inherit;
}
/* "Clear memory" is TWO WORDS AND ONE CONTROL, and with telemetry on the sentence beside it is a
   whole sentence rather than four words (journey/consent.ts, footerNote) — so the button broke
   across two lines mid-phrase and the row read as four ragged fragments (live pass, 2026-09-12).
   The button refuses to wrap and the sentence is allowed to; a footer that is two lines on a long
   sentence is fine, a control split down the middle is not.
   (No backticks anywhere in this file: the whole sheet is one template literal.) */
.mini-footer > button { flex: none; white-space: nowrap; }
.mini-footer .mini-sponsor { margin-inline-start: auto; text-align: end; }

/* ── the embed's own furniture: the offer, the confirm, a search hit, the owner's setup ───────── */
.mini-offer, .mini-ask {
  border: 1px solid var(--mini-line); border-radius: var(--mini-r-md); padding: 10px;
  display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
}
.mini-offer { border-style: dashed; }
.mini-ask { border-color: var(--mini-accent); }
.mini-offer p, .mini-ask p { margin: 0; flex: 1; font-size: 12px; }
.mini-ask p { flex-basis: 100%; }
.mini-offer .mini-licence { flex-basis: 100%; font-size: 11px; color: var(--mini-dim); }
.mini-offer .mini-licence a { color: inherit; }
.mini-offer button, .mini-ask button {
  border: 1px solid var(--mini-line); background: transparent; color: var(--mini-ink);
  border-radius: var(--mini-r-sm); padding: 6px 12px; cursor: pointer; font: 600 12px/1.2 var(--mini-font);
}
.mini-ask button.yes { background: var(--mini-ink); color: var(--mini-void); border-color: var(--mini-ink); }
.mini-offer.is-alt { padding-block: 6px; opacity: 0.86; }
.mini-dl { flex-basis: 100%; display: grid; gap: 6px; font-size: 12px; }
.mini-dl .mini-bar { flex: none; height: 6px; }
.mini-offer.is-alt button { padding: 4px 10px; font-size: 11.5px; }
.mini-starters { display: flex; flex-wrap: wrap; gap: 6px; margin: 2px 0 4px; }
.mini-starter {
  border: 1px solid var(--mini-line); background: transparent; color: var(--mini-ink);
  border-radius: 999px; padding: 6px 11px; cursor: pointer; text-align: start;
  font: 500 12.5px/1.3 var(--mini-font);
}
.mini-starter:hover { border-color: var(--mini-accent, var(--mini-ink)); }
.mini-hit {
  border: 1px solid var(--mini-line); border-radius: var(--mini-r-md); padding: 9px 11px; background: transparent;
  text-align: start; cursor: pointer; width: 100%; color: inherit; font: inherit;
}
.mini-hit:hover { border-color: var(--mini-accent); }
.mini-hit b { display: block; font-weight: 600; }
.mini-hit span { color: var(--mini-dim); font-size: 11.5px; }
.mini-note { color: var(--mini-dim); font-size: 11px; }

/* ── is the owner there, and how to reach this visitor ──────────────────────────── */
/* The presence row wears the crawl bar's strip: one 11 px line on the card, under the header. */
.mini-presence {
  display: flex; align-items: center; gap: 6px; padding: 6px 12px 7px;
  border-bottom: 1px solid var(--mini-line); background: var(--mini-card);
  font-size: 11px; color: var(--mini-dim);
}
.mini-presence-dot { width: 6px; height: 6px; border-radius: 999px; background: var(--mini-faint); flex: none; }
.mini-presence[data-online] .mini-presence-dot { background: var(--mini-accent); }
.mini-lead { border: 1px solid var(--mini-accent); border-radius: var(--mini-r-md); padding: 10px; display: flex; flex-wrap: wrap; gap: 8px; }
.mini-lead > p { margin: 0; flex-basis: 100%; font-size: 12px; }
.mini-lead-head { font-weight: 600; }
.mini-lead-field {
  flex: 1 1 100%; min-width: 0; padding: 7px 9px; border-radius: 10px; border: 1px solid var(--mini-line);
  background: var(--mini-void); color: var(--mini-ink); font: inherit; font-size: 13px;
}
.mini-lead-error:empty { display: none; }
.mini-lead-error { color: var(--mini-red); font-size: 11px; }
.mini-lead button {
  border: 1px solid var(--mini-line); background: transparent; color: var(--mini-ink);
  border-radius: 10px; padding: 6px 12px; cursor: pointer; font: 600 12px/1.2 var(--mini-font);
}
.mini-lead button.yes { background: var(--mini-ink); color: var(--mini-void); border-color: var(--mini-ink); }
.mini-lead button[disabled] { opacity: .55; cursor: default; }

/* ── a phone: the panel is a sheet, the launcher stays out of the page's own buttons ──────────── */
@media (max-width: 480px) {
  /* A CHOSEN POSITION COLLAPSES TO THE BOTTOM SHEET HERE, and keeps only its own SIDE. A 44 px tab
     against the glass of a 375 px phone eats an edge a thumb needs, and a 400 px floating card has
     nowhere to float; what an owner's choice still decides on a phone is which side of the sheet the
     launcher stands on. The offsets give way to the SAFE-AREA INSETS, which are the phone's own
     answer to the same question — and on a screen with no notch env() is 0 and max() is the 10 px
     this rule has always been. ('.mini[data-pos]' matches all five and comes after them in this
     file, so the collapse wins on order rather than on weight.) */
  .mini, .mini[data-pos] {
    right: max(10px, env(safe-area-inset-right)); left: max(10px, env(safe-area-inset-left));
    top: auto; bottom: max(10px, env(safe-area-inset-bottom));
    align-items: stretch; justify-content: flex-end;
  }
  .mini[data-pos] { pointer-events: none; }
  .mini[data-pos] > * { pointer-events: auto; }
  .mini-launcher { align-self: flex-end; }
  .mini[data-pos$="-edge"] .mini-launcher {
    flex-direction: row; gap: 8px; padding: 9px 16px; padding-inline-start: 10px;
  }
  .mini[data-pos$="-edge"] .mini-launcher > span:not(.mini-face) { writing-mode: horizontal-tb; }
  .mini[data-pos="bottom-left"] .mini-launcher,
  .mini[data-pos="left-edge"] .mini-launcher { align-self: flex-start; }
  .mini[data-pos="bottom-center"] .mini-launcher { align-self: center; }
  .mini[data-launcher="face"] .mini-launcher { padding: 0; }
  .mini[data-typing] .mini-footer { display: none; }
  .mini-panel {
    position: fixed; inset: 0; width: auto; max-width: none; height: 100vh; height: 100dvh; max-height: none;
    border: 0; border-radius: 0;
    padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  }
  /* One line under the header, whatever the language: the sentence ends in dots when it is longer. */
  .mini-presence:not(.mini-offline) > span:last-child { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  /* The end of the transcript is the end: a flick past it does not scroll the page underneath. */
  .mini-body { overscroll-behavior: contain; }
}
@media (prefers-reduced-motion: no-preference) {
  .mini-panel[data-open="1"] { animation: mini-rise .16s ease-out; }
  /* The drawer comes in from ITS OWN edge rather than up from the floor, and is skipped whole where
     motion is not welcome — the panel is simply there, which is the same panel. */
  .mini[data-panel="drawer"] .mini-panel[data-open="1"] { animation: mini-slide .18s ease-out; }
  .mini[data-pos="bottom-left"], .mini[data-pos="left-edge"] { --mini-slide: -10%; }
  @keyframes mini-slide { from { transform: translateX(var(--mini-slide, 10%)); opacity: .4 } to { transform: none; opacity: 1 } }
  @keyframes mini-rise { from { transform: translateY(8px); opacity: 0 } to { transform: none; opacity: 1 } }
}

/* ── the crawl, made visible: a line and a bar under the header while the site is being read ──── */
.mini-crawl {
  display: flex; flex-direction: column; gap: 5px; padding: 7px 12px 8px;
  border-bottom: 1px solid var(--mini-line); background: var(--mini-card);
  font-size: 11px; color: var(--mini-dim);
}
.mini-crawl-line { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mini-crawl-bar { display: block; height: 3px; border-radius: 999px; background: var(--mini-line); overflow: hidden; }
.mini-crawl-fill { display: block; height: 100%; width: 0; border-radius: 999px; background: var(--mini-accent); transition: width .4s ease-out; }
.mini-crawl[data-done] .mini-crawl-fill { background: var(--mini-dim); }

/* ── the first open, before it is ready (2026-10-15): one designed loading state ─────────────────────
   The panel carries data-loading while the card, the workspace and the visitor's history are read
   (panel.ts, hold). What arrives meanwhile is drawn underneath and hidden; the skeleton stands in the
   body's place and the presence row keeps its own, so taking the attribute off is the whole swap, in one
   frame. The bars are the panel's own second surface, so a brand's theme is already theirs. */
.mini-skel { display: none; }
.mini-panel[data-loading] .mini-skel { display: flex; flex: 1; flex-direction: column; gap: 10px; padding: 14px 12px; }
.mini-panel[data-loading] .mini-body, .mini-panel[data-loading] .mini-tools, .mini-panel[data-loading] .mini-conn,
.mini-panel[data-loading] .mini-strip, .mini-panel[data-loading] .mini-head-extra { display: none !important; }
.mini-panel[data-loading] .mini-presence { display: flex !important; }
.mini-panel[data-loading] .mini-presence[hidden]::after, .mini-skel i, .mini-skel span, .mini-skel-chips span { background: var(--mini-panel-2); }
.mini-panel[data-loading] .mini-presence[hidden]::after { content: "."; color: transparent; width: 42%; border-radius: 6px; }
.mini-skel i { display: block; height: 68px; border-radius: var(--mini-r-md); }
.mini-skel p { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; }
/* The chips' places, also kept in the transcript while the page's questions are still being made (panel.ts). */
.mini-skel span, .mini-skel-chips span { height: 29px; width: 46%; border-radius: 999px; }
.mini-skel span + span, .mini-skel-chips span + span { width: 34%; }
.mini-skel span + span + span, .mini-skel-chips span + span + span { width: 58%; }
@media (prefers-reduced-motion: no-preference) {
  .mini-skel i, .mini-skel span, .mini-skel-chips span, .mini-panel[data-loading] .mini-presence[hidden]::after { animation: mini-pulse 1.4s ease-in-out infinite; }
}
/* The launcher no longer pulses while the site is read (2026-10-15): the crawl is nothing the visitor asked
   for, and its progress is the bar above, inside the panel. The keyframe stays for the tool line's typing. */
@media (prefers-reduced-motion: no-preference) {
  @keyframes mini-pulse { 0%, 100% { opacity: 1 } 50% { opacity: .45 } }
}

/* iOS Safari zooms a focused field whose font is under 16px. The floor is set for iOS only — the
   property exists on no other engine — so a desk keeps the 13px fields. */
@supports (-webkit-touch-callout: none) {
  .mini input:not([type="checkbox"]):not([type="radio"]), .mini textarea, .mini select { font-size: 16px !important; }
}
`;

/**
 * THE OWNER'S SETUP WIZARD, which only `m/setup.js` draws (2026-09-28). Out of `MINI_CORE_CSS` for the same
 * reason as `LOOKS_CSS`: every visitor downloads `e.js`, and none of them ever opens the wizard. The wizard
 * injects it into the same shadow root when it opens; `mini-rise` is the core sheet's keyframe.
 */
export const WIZARD_CSS = `
/* ── the setup's own fields, and the rule rows of its fifth screen (out of the core sheet, 2026-10-15) ── */
.mini-setup { display: flex; flex-direction: column; gap: 14px; }
.mini-setup h2 { margin: 0; font-size: 14px; }
.mini-step { border: 1px solid var(--mini-line); border-radius: var(--mini-r-md); padding: 11px; }
.mini-step > b { display: block; margin-bottom: 2px; }
.mini-blurb { color: var(--mini-dim); font-size: 12px; margin: 0 0 8px; }
.mini-setup label { display: block; font-size: 11.5px; color: var(--mini-dim); margin: 8px 0 3px; }
.mini-setup input, .mini-setup select, .mini-setup textarea {
  width: 100%; padding: 7px 9px; border-radius: 10px; border: 1px solid var(--mini-line);
  background: var(--mini-void); color: var(--mini-ink); font: inherit;
}
.mini-rule { background: var(--mini-panel); border-radius: 10px; padding: 7px 9px; font-size: 12px; }
.mini-field { display: flex; gap: 8px; align-items: center; }
.mini-field input[type=checkbox] { width: auto; }
.mini-pre {
  margin: 0; padding: 9px; background: var(--mini-panel); border-radius: 10px;
  font: 400 11px/1.45 var(--mini-mono); white-space: pre-wrap; overflow-wrap: anywhere;
  max-height: 190px; overflow: auto;
}
.mini-copy {
  border: 1px solid var(--mini-line); background: transparent; color: var(--mini-ink);
  border-radius: 10px; padding: 5px 9px; cursor: pointer; font: 600 11.5px/1 var(--mini-font);
  margin-top: 6px;
}
/* ── "say something when…": the rule rows of the wizard's fifth screen (2026-09-12) ───────────── */
/* A rule is four short answers and a sentence. The card is what makes it read as ONE thing rather than
   as four loose fields, and the preview line at the foot is the only part an owner actually checks —
   so it is the one line in the box that is not grey. */
.mini-rules { display: flex; flex-direction: column; gap: 10px; }
.mini-rule {
  border: 1px solid var(--mini-line); border-radius: 14px; padding: 10px 11px 8px;
  background: var(--mini-card); display: flex; flex-direction: column; gap: 2px;
}
.mini-rule-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.mini-rule-head b { font-size: 11.5px; color: var(--mini-dim); }
.mini-rule-x { border: 0; background: transparent; color: var(--mini-faint); cursor: pointer; font-size: 15px; padding: 0 2px; }
.mini-rule-x:hover { color: var(--mini-red); }
/* The sentence the four controls add up to. Bordered off at the top so it reads as the ANSWER to the
   box above it rather than as one more note under one more field. */
.mini-rule-preview {
  margin: 6px 0 0; padding-top: 7px; border-top: 1px solid var(--mini-line);
  color: var(--mini-ink); font-size: 11.5px;
}


/* ── the owner's setup: a centred modal wizard over the panel ────────────────────────── */
/* Fixed to the viewport rather than to the .mini column, which is a 400 px column in the bottom-right corner:
   the setup is the whole screen's business for as long as it is up. It is still inside the closed
   shadow root, so "over the page" never means a node on the page. */
.mini-modal {
  position: fixed; inset: 0; z-index: 10; display: none; align-items: center; justify-content: center;
  padding: 24px;
}
.mini-modal[data-open="1"] { display: flex; }
.mini-modal-backdrop { position: absolute; inset: 0; background: rgba(0,0,0,.45); }
.mini-wizard {
  position: relative; display: flex; flex-direction: column; text-align: start;
  width: 100%; max-width: 560px; max-height: calc(100vh - 48px);
  background: var(--mini-void); border: 1px solid var(--mini-line); border-radius: 18px;
  box-shadow: var(--mini-shadow); overflow: hidden;
}
.mini-wizard-head {
  display: flex; align-items: center; gap: 9px; padding: 12px 14px;
  border-bottom: 1px solid var(--mini-line); background: var(--mini-card);
}
.mini-wizard-head h2 { margin: 0; font: 600 14px/1.35 var(--mini-font); min-width: 0; }
.mini-wizard-head .mini-icon { margin-inline-start: auto; flex: none; }

/* The progress row: five numbered steps, done behind, current lit, next waiting. Scoped under
   .mini-steps so the plain .mini-step card keeps the look it has. */
.mini-steps {
  display: flex; gap: 8px; padding: 10px 14px; overflow-x: auto;
  border-bottom: 1px solid var(--mini-line); background: var(--mini-card);
}
.mini-steps .mini-step {
  flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: 6px;
  border: 0; border-radius: 8px; padding: 2px; background: transparent; cursor: default;
  color: var(--mini-faint); font: 600 10.5px/1.2 var(--mini-font); text-align: start;
}
.mini-steps .mini-step span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mini-steps .mini-step i {
  flex: none; width: 18px; height: 18px; border-radius: 999px; font-style: normal;
  display: inline-flex; align-items: center; justify-content: center;
  background: var(--mini-panel-2); color: var(--mini-dim); font-size: 10px;
}
.mini-steps .mini-step[data-state="done"] { color: var(--mini-dim); cursor: pointer; }
.mini-steps .mini-step[data-state="done"] i { background: var(--mini-accent); color: var(--mini-void); }
.mini-steps .mini-step[data-state="current"] { color: var(--mini-ink); }
.mini-steps .mini-step[data-state="current"] i { background: var(--mini-ink); color: var(--mini-void); }
.mini-steps .mini-step:disabled { opacity: .75; }

.mini-wizard-body { flex: 1; overflow-y: auto; padding: 15px 14px; display: flex; flex-direction: column; gap: 13px; }
/* A column that scrolls must not also squash: without this the review's summary is compressed to
   whatever is left rather than scrolled to. */
.mini-wizard-body > * { flex: 0 0 auto; }
.mini-wizard-body > .mini-copy { align-self: flex-start; margin-top: 0; }
.mini-wizard-body h3 { margin: 0; font: 600 14px/1.35 var(--mini-font); }
.mini-wizard-body > h3 + .mini-note { margin: -11px 0 0; }
.mini-wizard-group { display: flex; flex-direction: column; gap: 13px; }
.mini-wizard .mini-field { display: flex; flex-direction: column; align-items: stretch; gap: 5px; }
.mini-wizard .mini-field.row { flex-direction: row; align-items: center; gap: 9px; }
.mini-wizard .mini-field > .mini-note { margin: 0; }
.mini-wizard label { display: block; font: 600 11.5px/1.4 var(--mini-font); color: var(--mini-dim); }
.mini-wizard .mini-field.row label { color: var(--mini-ink); font-weight: 500; font-size: 13px; }
.mini-wizard input, .mini-wizard select, .mini-wizard textarea {
  width: 100%; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--mini-line);
  background: var(--mini-void); color: var(--mini-ink); font: 400 13px/1.4 var(--mini-font);
}
.mini-wizard input[type="checkbox"] { width: auto; flex: none; }
.mini-wizard p { margin: 0; }
.mini-wizard .mini-error:empty { display: none; }
.mini-wizard .mini-error { color: var(--mini-red); font-size: 11.5px; }
.mini-preview {
  display: flex; justify-content: center; padding: 14px; border-radius: 12px;
  background: var(--mini-panel); border: 1px dashed var(--mini-line);
}

/* ── "Where it sits" — the wizard's own block, and the little page at the top of it (2026-09-12) ─
   A SEGMENTED ROW, and not a select: four or five short words that a person is comparing rather than
   looking up. The same clothes as .mini-copy, which is the wizard's other small button.
   THE MOCK PAGE is a grey rectangle with a header bar, two lines of text and a block where the widget
   would be. Everything about that block — where, how big, how round — is inline style from
   'mockSpot', so the miniature is data and this is four rules. */
.mini-where { display: flex; flex-direction: column; gap: 6px; }
.mini-mock {
  position: relative; height: 128px; overflow: hidden;
  border: 1px solid var(--mini-line); border-radius: var(--mini-r-md); background: var(--mini-panel);
}
.mini-mock i { position: absolute; display: block; background: var(--mini-line); border-radius: 3px; }
.mini-mock-head { top: 0; inset-inline: 0; height: 18px; border-radius: 0; background: var(--mini-panel-2); }
.mini-mock-line { top: 34px; inset-inline-start: 12px; width: 55%; height: 6px; }
.mini-mock-line.two { top: 50px; width: 35%; }
.mini-mock-it { background: var(--mini-ink); }
.mini-seg { display: flex; flex-wrap: wrap; gap: 6px; }
.mini-seg-item {
  display: inline-flex; align-items: center; gap: 6px; cursor: pointer;
  border: 1px solid var(--mini-line); background: transparent; color: var(--mini-dim);
  border-radius: var(--mini-r-sm); padding: 5px 9px; font: 600 11.5px/1.3 var(--mini-font);
}
.mini-seg-item[data-on="1"] { border-color: var(--mini-ink); color: var(--mini-ink); background: var(--mini-card); }
.mini-nums { display: flex; gap: 9px; }
.mini-num { flex: 1; display: flex; flex-direction: column; gap: 4px; }

/* A path list, as what it is: one chip a path, each removable on its own. */
.mini-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.mini-chips:empty { display: none; }
.mini-chip {
  display: inline-flex; align-items: center; gap: 4px; padding: 3px 4px; padding-inline-start: 9px;
  border: 1px solid var(--mini-line); border-radius: 999px; background: var(--mini-panel);
  font: 400 11.5px/1.5 var(--mini-mono); overflow-wrap: anywhere;
  /* A chip is always a path. plaintext lets each one take its direction from its own first strong
     character, so "/help" keeps its slash on the left while the chip itself still mirrors. */
  unicode-bidi: plaintext;
}
.mini-chip button {
  border: 0; background: transparent; color: var(--mini-dim); cursor: pointer; padding: 0;
  width: 17px; height: 17px; border-radius: 999px; flex: none;
  display: inline-flex; align-items: center; justify-content: center; font: 400 12px/1 var(--mini-font);
}
.mini-chip button:hover { background: var(--mini-panel-2); color: var(--mini-ink); }

.mini-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(215px, 1fr)); gap: 9px; align-items: start; }
.mini-card {
  display: flex; flex-direction: column; gap: 6px; padding: 11px; text-align: start;
  border: 1px solid var(--mini-line); border-radius: 14px; background: var(--mini-void);
  color: var(--mini-ink); font: inherit;
}
button.mini-card { cursor: pointer; }
button.mini-card:hover { border-color: var(--mini-dim); }
.mini-card b { font: 600 12.5px/1.35 var(--mini-font); }
.mini-card p { font-size: 11.5px; color: var(--mini-dim); }
.mini-card[data-picked="1"] { border-color: var(--mini-accent); background: color-mix(in srgb, var(--mini-accent) 9%, var(--mini-void)); }
.mini-card-foot { display: flex; flex-wrap: wrap; gap: 6px; }
.mini-card-foot .mini-copy { margin-top: 0; }
.mini-card .mini-licence { font-size: 11px; color: var(--mini-dim); }
.mini-card .mini-licence a { color: inherit; }

/* ── step 3: what it may do — six switches, each a whole row with its own line ───────────────── */
.mini-caps { display: flex; flex-direction: column; gap: 7px; }
.mini-cap {
  display: flex; align-items: flex-start; gap: 9px; padding: 10px 11px; text-align: start;
  border: 1px solid var(--mini-line); border-radius: 14px; background: var(--mini-void);
  color: var(--mini-ink); font: inherit; cursor: pointer;
}
.mini-cap:hover { border-color: var(--mini-dim); }
.mini-cap b { display: block; font: 600 12.5px/1.35 var(--mini-font); }
.mini-cap p { margin: 2px 0 0; font-size: 11.5px; color: var(--mini-dim); }
/* The switch itself: a track that fills, never a tick — off has to look as deliberate as on. */
.mini-cap-dot {
  flex: none; margin-top: 2px; width: 28px; height: 16px; border-radius: 999px;
  background: var(--mini-panel-2); border: 1px solid var(--mini-line); position: relative;
}
.mini-cap-dot::after {
  content: ""; position: absolute; top: 1px; inset-inline-start: 1px; width: 12px; height: 12px;
  border-radius: 999px; background: var(--mini-dim);
}
.mini-cap[data-on] { border-color: var(--mini-accent); background: color-mix(in srgb, var(--mini-accent) 9%, var(--mini-void)); }
.mini-cap[data-on] .mini-cap-dot { background: var(--mini-accent); border-color: var(--mini-accent); }
.mini-cap[data-on] .mini-cap-dot::after { inset-inline-start: auto; inset-inline-end: 1px; background: var(--mini-void); }
/* The switch under Monitoring (2026-09-28): indented under it, and greyed with a reason while it is off. */
.mini-cap-sub { margin-inline-start: 22px; }
.mini-cap:disabled { opacity: .55; cursor: default; }
.mini-cap:disabled:hover { border-color: var(--mini-line); }
.mini-cap-why { margin: -2px 0 0 22px; font-size: 11.5px; color: var(--mini-dim); }
.mini-cap-why[hidden] { display: none; }
@media (prefers-reduced-motion: no-preference) {
  .mini-cap-dot, .mini-cap-dot::after { transition: background .16s ease-out, inset-inline-start .16s ease-out; }
}

.mini-summary { border: 1px solid var(--mini-line); border-radius: 12px; overflow: hidden; }
.mini-summary > div { display: flex; align-items: baseline; gap: 9px; padding: 6px 10px; font-size: 11.5px; border-top: 1px solid var(--mini-line); }
.mini-summary > div:first-child { border-top: 0; }
.mini-summary b { flex: 0 0 36%; color: var(--mini-dim); font-weight: 600; }
.mini-summary span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.mini-jump {
  flex: none; border: 0; background: transparent; color: var(--mini-dim); cursor: pointer;
  padding: 0; text-decoration: underline; font: 500 11px/1.4 var(--mini-font);
}
.mini-jump:hover { color: var(--mini-ink); }

.mini-wizard-foot {
  display: flex; align-items: center; gap: 8px; padding: 11px 14px;
  border-top: 1px solid var(--mini-line); background: var(--mini-card);
}
.mini-wizard-foot .mini-grow { margin-inline-start: auto; }
.mini-wizard-foot button {
  border: 1px solid var(--mini-line); background: transparent; color: var(--mini-ink);
  border-radius: 10px; padding: 7px 15px; cursor: pointer; font: 600 12.5px/1.2 var(--mini-font);
}
/* DESIGN.md: the primary button is ink on void, never mint. */
.mini-wizard-foot button.primary { background: var(--mini-ink); color: var(--mini-void); border-color: var(--mini-ink); }
.mini-wizard-foot button:disabled { opacity: .4; cursor: default; }
.mini-wizard-foot .mini-note { margin-inline-end: 4px; }
@media (max-width: 480px) {
  /* The wizard is a full-screen sheet: five screens of questions do not fit beside a phone's edge. */
  .mini-modal { padding: 0; }
  .mini-wizard {
    max-width: none; height: 100%; max-height: none; border: 0; border-radius: 0;
    padding-bottom: env(safe-area-inset-bottom);
  }
  .mini-cards { grid-template-columns: 1fr; }
  .mini-summary b { flex-basis: 42%; }
}
@media (prefers-reduced-motion: no-preference) {
  .mini-modal[data-open="1"] .mini-wizard { animation: mini-rise .16s ease-out; }
}
`;

/** Every rule: the app's floating widget (`MiniWidget.vue`) and anything else that shows the Looks row. */

/**
 * THE POINTER'S OVERLAY AND ITS BUBBLE (2026-10-15), out of `MINI_CORE_CSS` like the wizard's: they are on screen
 * only during a pick round, and the round is `m/feedback.js` (or the report card's pick, the same chunk), which
 * injects this sheet when it starts (`feedback/pick.ts::ensurePickCss`). The bubble's field and buttons are the
 * lead form's, written again here rather than shared, so the core keeps the lead form's and nothing else.
 */
export const FEEDBACK_CSS = `
/* ── the pick overlay and the bubble ─────────────────────── */
/* The pointer button is up with the composer controls it is shaped like — one look, written once,
   which is this whole file's argument. What is
   left here is the two things nothing else in the widget does: cover the page, and point at a thing. */
/* THE PICK OVERLAY. Fixed to the VIEWPORT, which a child of .mini can be because .mini pins
   transform: none and filter: none — neither of which may ever be given a value, or this overlay
   becomes a 400 px square in the corner. Transparent on purpose: the page is what the visitor is
   looking at, the ring says which part of it, and the crosshair says why. */
.mini-pick { position: fixed; inset: 0; z-index: 1; cursor: crosshair; background: transparent; }
/* The pill while a round is up: a hint, not a label, so it reads as a sentence, is allowed to be
   wider than a name and is allowed to wrap. */
.mini-launcher[data-picking] {
  font-weight: 400; border-color: var(--mini-accent); max-width: min(320px, calc(100vw - 32px));
}
.mini-launcher[data-picking] > span { white-space: normal; text-align: start; }
/* THE BUBBLE: the lead form's card, small, anchored to whatever was clicked. */
.mini-bubble {
  position: fixed; z-index: 2; display: flex; flex-direction: column; gap: 7px;
  padding: 9px 10px; border-radius: var(--mini-r-md); border: 1px solid var(--mini-accent);
  background: var(--mini-void); box-shadow: var(--mini-shadow);
}
/* "About this page" has nothing to point an arrow at, so it is a row at the foot of the panel's body,
   which is where the composer is — in flow, full width, no shadow to float over. */
.mini-bubble[data-anchor="composer"] { position: static; box-shadow: none; }
.mini-bubble-arrow {
  position: absolute; width: 10px; height: 10px; background: var(--mini-void);
  border-inline-start: 1px solid var(--mini-accent); border-top: 1px solid var(--mini-accent);
  transform: translateX(-50%) rotate(45deg);
}
.mini-bubble[data-side="below"] .mini-bubble-arrow { top: -6px; }
.mini-bubble[data-side="above"] .mini-bubble-arrow { bottom: -6px; transform: translateX(-50%) rotate(225deg); }
.mini-bubble-head { display: flex; align-items: flex-start; gap: 6px; }
.mini-bubble-label {
  flex: 1; min-width: 0; font: 600 11.5px/1.35 var(--mini-font); color: var(--mini-dim);
  overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
}
.mini-bubble-x { flex: none; border: 0; background: transparent; color: var(--mini-faint); cursor: pointer; padding: 0; }
.mini-bubble-actions { display: flex; justify-content: flex-end; }

.mini-bubble-field {
  flex: 1 1 100%; min-width: 0; padding: 7px 9px; border-radius: 10px; border: 1px solid var(--mini-line);
  background: var(--mini-void); color: var(--mini-ink); font: inherit; font-size: 13px;
}
.mini-bubble button {
  border: 1px solid var(--mini-line); background: transparent; color: var(--mini-ink);
  border-radius: 10px; padding: 6px 12px; cursor: pointer; font: 600 12px/1.2 var(--mini-font);
}
.mini-bubble button.yes { background: var(--mini-ink); color: var(--mini-void); border-color: var(--mini-ink); }
.mini-bubble button[disabled] { opacity: .55; cursor: default; }
`;

export const MINI_CSS = MINI_CORE_CSS + LOOKS_CSS + WIZARD_CSS + FEEDBACK_CSS;
