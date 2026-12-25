/**
 * RENDERED MARKDOWN and a few conversation rows, the widget's own (2026-12-25): out of the core sheet because only a renderer writes these
 * classes. On a website that is the chat module (`embed/src/chat/css.ts` puts this first in its sheet), so `e.js`,
 * fetched on every page of somebody else's site, does not carry them; the app's widget takes them in `MINI_CSS`.
 */
export const MD_CSS = `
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

/* …and three rows a visitor meets only in an open chat: the team's line, a page found, and what a yes would send. */
.mini-row.owner {
  align-self: stretch; border-inline-start: 3px solid var(--mini-accent); padding-inline-start: 9px;
}
.mini-row.owner b { display: block; font-size: 10.5px; color: var(--mini-dim); font-weight: 600; }
.mini-hit {
  border: 1px solid var(--mini-line); border-radius: var(--mini-r-md); padding: 9px 11px; background: transparent;
  text-align: start; cursor: pointer; width: 100%; color: inherit; font: inherit;
}
.mini-hit:hover { border-color: var(--mini-accent); }
.mini-hit b { display: block; font-weight: 600; }
.mini-hit span { color: var(--mini-dim); font-size: 11.5px; }
/* What is about to be sent, line by line, inside the card: the buttons are always on screen. */
.mini-ask .mini-detail { white-space: pre-line; max-height: 40vh; overflow: auto; overflow-wrap: anywhere; }
/* A file from the team: its name to press, or the picture itself. */
.mini-file { display: block; width: fit-content; max-width: 100%; margin-top: 6px; color: var(--mini-accent-ink, inherit); overflow-wrap: anywhere; }
@media (pointer: coarse) { .mini-file { padding-block: 9px; margin-top: 0; } }
`;
