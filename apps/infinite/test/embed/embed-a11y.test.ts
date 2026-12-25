/**
 *   · 16 px form fields on a touch screen (iOS zooms the page on focus under that);
 *   · `dir="auto"` on every bubble, so a line reads in its own script;
 *   · a sheet is a real dialog: focus moves in, Tab stays inside, Escape closes it and only it, and focus
 *     goes back to what opened it (`visitor/a11y.ts::trapTarget` is the rule, tested here);
 *   · the dim text reads at 4.5:1 on every surface it sits on, in both themes; links are ink, not paint;
 *   · reduced motion stops the transitions and the smooth scrolls.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FOCUSABLE, trapTarget } from "../../embed/src/visitor/a11y.js";
import { contrastRatio } from "../../embed/src/visitor/brand-contrast.js";
import { MD_CSS } from "../../src/mini/md-css.js";
import { MINI_CORE_CSS } from "../../src/mini/mini-css.js";
import { VISITOR_CSS } from "../../embed/src/visitor/ui.js";

const read = (p: string) => readFileSync(new URL(`../../embed/src/${p}`, import.meta.url), "utf8");

/** The token blocks of the widget's sheet, by theme: the `.mini[data-theme]` pair is the explicit one. */
function tokens(theme: "light" | "dark"): Record<string, string> {
  const block = MINI_CORE_CSS.slice(MINI_CORE_CSS.indexOf(`[data-theme="${theme}"] .mini, .mini[data-theme="${theme}"] {`));
  const body = block.slice(block.indexOf("{") + 1, block.indexOf("}"));
  return Object.fromEntries([...body.matchAll(/(--mini-[a-z0-9-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1]!, m[2]!.toLowerCase()]));
}

describe("the focus rule of a sheet", () => {
  it("wraps at both ends and pulls focus in from outside", () => {
    expect(trapTarget(4, 5, false)).toBe(0);
    expect(trapTarget(0, 5, true)).toBe(4);
    expect(trapTarget(2, 5, false)).toBeNull();
    expect(trapTarget(2, 5, true)).toBeNull();
    expect(trapTarget(-1, 5, false)).toBe(0);
    expect(trapTarget(-1, 5, true)).toBe(4);
    expect(trapTarget(0, 0, false)).toBeNull();
    expect(FOCUSABLE).toContain("button:not([disabled])");
    expect(FOCUSABLE).toContain("summary");
  });

  it("is a dialog that takes focus, keeps it, goes back on Escape, and gives focus back to the chat", () => {
    const ui = read("visitor/ui.ts");
    const sheet = ui.slice(ui.indexOf("function openSheet("), ui.indexOf("export function mountVisitor("));
    expect(sheet).toContain('page.setAttribute("role", "dialog");');
    expect(sheet).toContain('page.setAttribute("aria-modal", "true");');
    expect(sheet).toContain('page.setAttribute("aria-labelledby", heading.id);');
    expect(sheet).toContain("if (!state.current && !state.leaving) state.opener = surface.shadow.activeElement as HTMLElement | null;");
    expect(sheet).toContain("if (!state.current && state.opener?.isConnected) state.opener.focus({ preventScroll: true });");
    // Escape on a screen is Back, taken in the CAPTURE phase so the panel's own Escape (close the chat)
    // never hears it while a screen is open.
    expect(sheet).toMatch(/e\.key === "Escape" && escapeAction\(true\) === "back"\) \{\n\s+e\.preventDefault\(\);\n\s+e\.stopPropagation\(\);\n\s+top\.end\("back"\);/);
    expect(sheet).toMatch(/\},\n\s+true,\n\s+\);/); // the listener's capture flag
    expect(sheet).toContain("trapTarget(list.indexOf(surface.shadow.activeElement as HTMLElement), list.length, e.shiftKey)");
    expect(read("panel/panel.ts")).toContain('if ((e as KeyboardEvent).key === "Escape" && sheet.hidden) setOpen(false);');
  });
});

describe("the panel's own rules", () => {
  it("puts every bubble in its own direction", () => {
    expect(read("panel/panel.ts")).toContain('if (kind !== "status") node.dir = "auto";');
    expect(read("visitor/menu-view.ts")).toContain('title.dir = "auto";');
  });

  it("keeps form fields at 16 px on a touch screen", () => {
    expect(MINI_CORE_CSS).toContain("@media (pointer: coarse) { .mini-input { font-size: 16px; } }");
    expect(VISITOR_CSS).toContain("@media (pointer: coarse) { .mv-field input, .mv-field select, .mv-field textarea { font-size: 16px; } }");
  });

  it("respects reduced motion", () => {
    expect(MINI_CORE_CSS).toContain("@media (prefers-reduced-motion: reduce) { .mini * { transition: none !important; scroll-behavior: auto !important; } }");
    expect(VISITOR_CSS).toContain("@media (prefers-reduced-motion: reduce) { .mm-scroll, .mm-gallery { scroll-behavior: auto; }");
    expect(read("visitor/menu-view.ts")).toContain('const behavior = (): ScrollBehavior => (ctx.reduced() ? "auto" : "smooth");');
  });

  it("reads the dim text at 4.5:1 on every surface, in both themes, and writes the footer in it", () => {
    for (const theme of ["light", "dark"] as const) {
      const tok = tokens(theme);
      for (const surface of ["--mini-void", "--mini-card", "--mini-panel", "--mini-panel-2"]) {
        expect(contrastRatio(tok["--mini-dim"]!, tok[surface]!), `${theme} dim on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(MINI_CORE_CSS).toMatch(/\.mini-footer \{[^}]*color: var\(--mini-dim\)/);
  });

  it("draws links and accent text as ink: the accent mixed toward the ink, or the brand's own ink", () => {
    expect(MD_CSS).toContain(".mini-md a { color: var(--mini-accent-ink, color-mix(in srgb, var(--mini-accent) 70%, var(--mini-ink))); }");
    expect(VISITOR_CSS).toContain("--mv-ink-accent: var(--mini-accent-ink, color-mix(in srgb, var(--mini-accent) 70%, var(--mini-ink)));");
    // 70% of the mint toward the light ink is 4.5:1 on the panel's darkest light surface (sRGB mix).
    const mix = (a: string, b: string, t: number): string =>
      `#${[0, 2, 4].map((i) => Math.round(parseInt(a.slice(1 + i, 3 + i), 16) * t + parseInt(b.slice(1 + i, 3 + i), 16) * (1 - t)).toString(16).padStart(2, "0")).join("")}`;
    const light = tokens("light");
    expect(contrastRatio(mix(light["--mini-accent"]!, light["--mini-ink"]!, 0.7), light["--mini-panel-2"]!)).toBeGreaterThanOrEqual(4.5);
    const dark = tokens("dark");
    expect(contrastRatio(mix(dark["--mini-accent"]!, dark["--mini-ink"]!, 0.7), dark["--mini-panel-2"]!)).toBeGreaterThanOrEqual(4.5);
  });
});
