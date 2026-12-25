/**
 * ONE STYLESHEET, TWO IMPLEMENTATIONS — the invariants that make that true.
 *
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_ROWS_CSS, FEEDBACK_CSS, LOOKS_CSS, MINI_CSS, WIZARD_CSS } from "../src/mini/mini-css.js";
import { MD_CSS } from "../src/mini/md-css.js";
import { CHAT_CSS } from "../embed/src/chat/css.js";
import { PANEL_CSS } from "../embed/src/panel/styles.js";

/** The names DESIGN.md freezes, plus the ones the embed's own furniture needs. */
const CLASSES = [
  "mini", "mini-launcher", "mini-panel", "mini-header", "mini-face", "mini-title", "mini-sub",
  "mini-actions", "mini-body", "mini-row", "mini-md", "mini-composer", "mini-input", "mini-send",
  "mini-footer", "mini-credit", "mini-offer", "mini-ask", "mini-hit", "mini-setup",
  "mini-presence",
  "mini-pick-point", "mini-pick", "mini-bubble",
];

describe("the widget's stylesheet", () => {
  it("styles every class both implementations write", () => {
    for (const name of CLASSES) expect(MINI_CSS, name).toContain(`.${name}`);
  });

  it("styles the six row kinds", () => {
    for (const kind of ["me", "them", "status", "tool", "error", "owner"]) {
      expect(MINI_CSS, kind).toContain(`.mini-row.${kind}`);
    }
  });

  it("is the SAME string the embed injects into its shadow root, the Looks row and the wizard coming with it", () => {
    // `e.js` carries the widget; the owner's wizard (`m/setup.js`) injects the Looks row and its own sheet
    // when it opens, so together they are the app's sheet to the byte (2026-09-25 and 2026-09-28, the budget).
    // …and the pick round's overlay and bubble, which `feedback/pick.ts` injects when a round starts (2026-10-15).
    // …and rendered markdown, which `m/chat.js` draws and dresses (2026-12-25).
    expect(PANEL_CSS + APP_ROWS_CSS + MD_CSS + LOOKS_CSS + WIZARD_CSS + FEEDBACK_CSS).toBe(MINI_CSS);
    expect(CHAT_CSS.startsWith(MD_CSS)).toBe(true);
    expect(PANEL_CSS).not.toContain(".mini-looks-row");
    expect(PANEL_CSS).not.toContain(".mini-wizard");
    const setup = readFileSync(new URL("../embed/src/panel/setup.ts", import.meta.url), "utf8");
    expect(setup).toMatch(/style\.textContent = LOOKS_CSS \+ WIZARD_CSS;/);
    expect(setup).toContain('querySelector("style[data-mini-looks]")');
  });

  it("imports nothing, because the embed carries it", () => {
    const source = readFileSync(new URL("../src/mini/mini-css.ts", import.meta.url), "utf8");
    // Its one import is the markdown rules, for the app: a leaf file, and dropped from `e.js`.
    expect(source.match(/^\s*import\s.*$/gm)).toEqual(['import { MD_CSS } from "./md-css.js";']);
    expect(PANEL_CSS).not.toContain(".mini-md");
  });

  it("declares light, dark, and the app's explicit theme in both directions", () => {
    expect(MINI_CSS).toContain("@media (prefers-color-scheme: dark)");
    expect(MINI_CSS).toContain('[data-theme="dark"] .mini');
    expect(MINI_CSS).toContain('[data-theme="light"] .mini');
  });

  it("opens the panel from an attribute, so neither implementation keeps that state twice", () => {
    expect(MINI_CSS).toContain('.mini-panel[data-open="1"]');
  });

  it("is a bottom sheet on a phone, and respects reduced motion", () => {
    expect(MINI_CSS).toContain("@media (max-width: 480px)");
    expect(MINI_CSS).toContain("@media (prefers-reduced-motion: no-preference)");
  });

  it("never styles anything outside itself", () => {
    // Every selector in the sheet, with the at-rules and declaration bodies taken away.
    // `@keyframes` goes first and whole: its `from`/`to` are steps, not selectors of anything.
    const selectors = MINI_CSS
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "")
      .replace(/\{[^{}]*\}/g, "")
      .split(/[\n{]/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("@") && !line.startsWith("}") && !line.startsWith("/*"));
    for (const group of selectors) {
      for (const selector of group.replace(/,$/, "").split(",")) {
        const one = selector.trim();
        if (!one) continue;
        // `:host` is the shadow host itself — the embed's own element, not the page's.
        const reaches = one.startsWith(":host") || one.includes(".mini");
        expect(reaches, one).toBe(true);
      }
    }
  });
});

describe("MINI_CSS — the isolation, the outlines and the crawl bar (2026-09-11)", () => {
  it("resets what a host page could hand down, and never sizes in rem", () => {
    expect(MINI_CSS).toContain(":host { all: initial; }");
    for (const prop of ["letter-spacing: normal", "text-transform: none", "text-align: left", "direction: ltr"]) {
      expect(MINI_CSS).toContain(prop);
    }
    expect(MINI_CSS).not.toMatch(/\d(\.\d+)?rem\b/);
  });

  it("carries the theme on the widget itself, for a shadow root with no ancestor to read", () => {
    expect(MINI_CSS).toContain('.mini[data-theme="dark"]');
    expect(MINI_CSS).toContain('.mini[data-theme="light"]');
  });

  it("draws a tool call as the chip the app draws, in the widget's own tokens", () => {
    // The widget and the embed render agent text through the SAME markdown-lite, which turns a local
    // model's `{"tool_call": …}` into `.md-toolcall` — so the chip has to be styled here too, or the
    // raw JSON simply becomes unstyled text in a bubble instead of raw JSON in a bubble.
    for (const cls of ["md-toolcall", "md-toolcall-name", "md-toolcall-args", "md-toolcall-count", "md-toolcall-typing"]) {
      expect(MINI_CSS, cls).toContain(`.mini-md .${cls}`);
    }
    // Its colours are tokens, so both themes are already answered by the two blocks above.
    expect(MINI_CSS).toMatch(/\.mini-md \.md-toolcall \{[^}]*var\(--mini-panel\)/);
    expect(MINI_CSS).toMatch(/\.mini-md \.md-toolcall-args \{[^}]*var\(--mini-dim\)/);
  });

  it("has no browser outlines, a field floor for iOS, and the crawl bar", () => {
    expect(MINI_CSS).toContain(".mini :focus { outline: none; }");
    expect(MINI_CSS).not.toContain("outline: 2px solid");
    expect(MINI_CSS).toContain("@supports (-webkit-touch-callout: none)");
    for (const cls of ["mini-crawl", "mini-crawl-line", "mini-crawl-bar", "mini-crawl-fill"]) expect(MINI_CSS).toContain(`.${cls}`);
    // The launcher no longer pulses for the background crawl (2026-10-15): it is nothing the visitor asked for.
    expect(MINI_CSS).not.toContain(".mini-launcher[data-busy]");
  });

  it("draws one loading state for the first open, and keeps the pick round's sheet out of the core (2026-10-15)", () => {
    expect(PANEL_CSS).toContain(".mini-panel[data-loading] .mini-skel");
    expect(PANEL_CSS).toContain(".mini-panel[data-loading] .mini-presence { display: flex !important; }");
    expect(PANEL_CSS).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.mini-skel i/);
    expect(PANEL_CSS).not.toContain(".mini-pick {");
    expect(PANEL_CSS).not.toContain(".mini-setup");
    expect(FEEDBACK_CSS).toContain(".mini-pick {");
    expect(FEEDBACK_CSS).toContain(".mini-bubble button {");
    expect(WIZARD_CSS).toContain(".mini-rule-preview");
  });
});
