/**
 * THE ACTIVE-TASKS TILE AS A SLIDER (website chat, part 6, 2026-09-25): the pure half (`visitor/tile.ts`)
 * and source pins for the DOM half (`visitor/ui.ts`).
 *
 * What this protects: dots up to six slides and a count past that; ←/→ one step without wrapping and
 * Home/End to the ends; the slide a scroll offset shows (RTL included); a redraw landing on the request
 * that was showing; and the carousel's accessibility, snap, pointer-only buttons, reduced motion and
 * "hidden when nothing is active" in the module that draws it.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TILE_MAX_DOTS, clampTile, tileFromScroll, tileIndicator, tileKey, tileRestore } from "../../embed/src/visitor/tile.js";

const ui = readFileSync(new URL("../../embed/src/visitor/ui.ts", import.meta.url), "utf8");

describe("the indicator", () => {
  it("draws a dot per slide up to six, and a count past that", () => {
    expect(TILE_MAX_DOTS).toBe(6);
    expect(tileIndicator(0, 1)).toEqual({ kind: "dots", count: 1, active: 0 });
    expect(tileIndicator(2, 3)).toEqual({ kind: "dots", count: 3, active: 2 });
    expect(tileIndicator(5, 6)).toEqual({ kind: "dots", count: 6, active: 5 });
    expect(tileIndicator(1, 9)).toEqual({ kind: "count", n: 2, count: 9 });
    expect(tileIndicator(8, 9)).toEqual({ kind: "count", n: 9, count: 9 });
  });

  it("clamps an index that fell off the end (a request finished between polls)", () => {
    expect(tileIndicator(7, 3)).toEqual({ kind: "dots", count: 3, active: 2 });
    expect(tileIndicator(-1, 9)).toEqual({ kind: "count", n: 1, count: 9 });
    expect(clampTile(Number.NaN, 4)).toBe(0);
    expect(clampTile(3, 0)).toBe(0);
  });
});

describe("the keyboard", () => {
  it("steps with the arrows without wrapping, jumps with Home and End, and leaves other keys alone", () => {
    expect(tileKey("ArrowRight", 0, 3)).toBe(1);
    expect(tileKey("ArrowRight", 2, 3)).toBe(2);
    expect(tileKey("ArrowLeft", 1, 3)).toBe(0);
    expect(tileKey("ArrowLeft", 0, 3)).toBe(0);
    expect(tileKey("Home", 2, 3)).toBe(0);
    expect(tileKey("End", 0, 3)).toBe(2);
    expect(tileKey("Enter", 0, 3)).toBeNull();
    expect(tileKey("ArrowDown", 0, 3)).toBeNull();
    expect(tileKey("ArrowRight", 0, 0)).toBeNull();
  });
});

describe("the scroll position and the redraw", () => {
  it("reads the nearest whole slide, left-to-right or right-to-left", () => {
    expect(tileFromScroll(0, 320, 3)).toBe(0);
    expect(tileFromScroll(170, 320, 3)).toBe(1);
    expect(tileFromScroll(640, 320, 3)).toBe(2);
    expect(tileFromScroll(5000, 320, 3)).toBe(2);
    expect(tileFromScroll(-330, 320, 3)).toBe(1);
    expect(tileFromScroll(100, 0, 3)).toBe(0);
  });

  it("lands on the request that was showing, wherever it moved, else near where it was", () => {
    expect(tileRestore("b", ["a", "b", "c"], 1)).toBe(1);
    expect(tileRestore("b", ["x", "a", "b"], 1)).toBe(2);
    expect(tileRestore("gone", ["a", "b"], 5)).toBe(1);
    expect(tileRestore(undefined, ["a", "b"], 0)).toBe(0);
    expect(tileRestore("a", [], 3)).toBe(0);
  });
});

describe("the slider as ui.ts draws it (source pins)", () => {
  it("is a labelled carousel of labelled slides with a polite live region", () => {
    expect(ui).toContain('strip.setAttribute("aria-roledescription", t("carousel"));');
    expect(ui).toContain('slide.setAttribute("role", "group");');
    expect(ui).toContain('slide.setAttribute("aria-roledescription", t("slide"));');
    expect(ui).toContain('t("Task {n} of {count}", { n: String(i + 1), count: String(count) })');
    expect(ui).toContain('live.setAttribute("aria-live", "polite");');
    expect(ui).toContain("if (announce) live.textContent = slideLabel(tileIndex);");
  });

  it("snaps one card per slide, stops on each, and shows prev/next only on a pointer device", () => {
    expect(ui).toMatch(/\.mv-track \{[^}]*scroll-snap-type: x mandatory;/);
    expect(ui).toMatch(/\.mv-slide \{ flex: 0 0 100%;[^}]*scroll-snap-align: start; scroll-snap-stop: always;/);
    expect(ui).toMatch(/\.mv-nav \{ display: none;/);
    expect(ui).toContain("@media (hover: hover) and (pointer: fine) { .mv-nav { display: inline-grid; } }");
  });

  it("takes the arrow keys on the focused track, and its dots are buttons", () => {
    expect(ui).toContain("track.tabIndex = 0;");
    expect(ui).toContain("const to = tileKey(ev.key, tileIndex, count);");
    expect(ui).toContain('const dot = el("button", { className: "mv-dotbtn", type: "button" });');
    expect(ui).toContain("dot.addEventListener(\"click\", () => goTo(i));");
  });

  it("respects reduced motion, both in CSS and in the scroll it asks for", () => {
    expect(ui).toContain("@media (prefers-reduced-motion: reduce) { .mv-track { scroll-behavior: auto; } }");
    expect(ui).toContain('behavior: reducedMotion() ? "auto" : "smooth"');
    expect(ui).toContain('matchMedia("(prefers-reduced-motion: reduce)").matches');
  });

  it("is hidden entirely while nothing is active, and a redraw keeps the slide that was showing", () => {
    expect(ui).toMatch(/if \(!active\.length\) \{\s*strip\.hidden = true;\s*strip\.replaceChildren\(\);/);
    expect(ui).toContain("tileIndex = tileRestore(shownId, tileIds, tileIndex);");
    expect(ui).toContain("track.scrollLeft = offsetOf(tileIndex);");
  });

  it("draws a compact card: status, title (a button that expands it in place), Pay when live, Open", () => {
    expect(ui).toContain('const chip = el("span", { className: "mv-chip", textContent: statusWord(r) });');
    expect(ui).toContain('const title = el("button", { className: "mv-title", type: "button", textContent: r.title, title: r.title });');
    expect(ui).toContain('title.setAttribute("aria-expanded", tileExpanded.has(r.id) ? "true" : "false");');
    expect(ui).toContain('const link = r.pay?.kind === "link" ? r.pay : r.pay?.kind === "partial" ? r.pay.link : null;');
    expect(ui).toContain('if (link) acts.append(el("a", { className: "mv-act mv-act-pay", href: link.url, target: "_blank", rel: "noopener noreferrer", textContent: link.label }));');
    expect(ui).toContain("if (r.viewable) acts.append(openRow(r.id));");
  });

  it("draws partially paid in amber with its amounts and Pay the rest, and paid in green (2026-09-26)", () => {
    expect(ui).toContain('else if (r.pay?.kind === "paid") acts.append(el("span", { className: "mv-paid", textContent: t("Paid") }));');
    expect(ui).toContain('const row = el("div", { className: "mv-sub mv-renew mv-partial" }, [el("span", { textContent: r.pay.text, title: r.pay.text })]);');
    expect(ui).toContain('const rest = el("button", { className: "mv-act mv-act-pay", type: "button", textContent: t("Pay the rest") });');
    expect(ui).toContain("rest.addEventListener(\"click\", () => void renewPayment(r.id, rest));");
  });

  it("paints paid and partial in fixed ok/warn tokens that no brand repaints, readable light and dark", () => {
    // One rule of VISITOR_CSS, by the selector that starts its line.
    const css = (sel: string): string => {
      const at = ui.indexOf(`\n${sel} {`);
      return at < 0 ? "" : ui.slice(at, ui.indexOf("}", at) + 1);
    };
    expect(css(".mv-paid")).toContain("color: var(--mv-ok);");
    expect(css(".mv-partial")).toContain("color: var(--mv-warn);");
    expect(css(".mv-partial > span")).toContain("background: var(--mv-warn-bg);");
    for (const rule of [css(".mv-paid"), css(".mv-partial"), css(".mv-partial > span")]) {
      expect(rule).not.toMatch(/--mv-ink-accent|--mini-accent|--mini-brand/);
    }
    // Light by default and on a light pin; dark by the system and on a dark pin — the panel's own four.
    expect(ui).toContain(".mini { --mv-ok: #0e7a55; --mv-warn: #8a5300; --mv-warn-bg: #fdf1d6; }");
    expect(ui).toContain("@media (prefers-color-scheme: dark) { .mini { --mv-ok: #34d399; --mv-warn: #fbbf24; --mv-warn-bg: rgb(251 191 36 / .14); } }");
    expect(ui).toContain('[data-theme="dark"] .mini, .mini[data-theme="dark"] { --mv-ok: #34d399; --mv-warn: #fbbf24; --mv-warn-bg: rgb(251 191 36 / .14); }');
    expect(ui).toContain('[data-theme="light"] .mini, .mini[data-theme="light"] { --mv-ok: #0e7a55; --mv-warn: #8a5300; --mv-warn-bg: #fdf1d6; }');
    // The brand's sheet sets only its own tokens: never these.
    const brand = readFileSync(new URL("../../embed/src/visitor/brand.ts", import.meta.url), "utf8");
    expect(brand).not.toMatch(/--mv-ok|--mv-warn/);
  });

  it("keeps \"Show previous\" beside the indicator, and appends the done requests as slides", () => {
    expect(ui).toContain("const previous = historyOpen && historyRows ? historyRows.filter((r) => !activeIds.has(r.id)) : [];");
    expect(ui).toContain("const rows = [...active, ...previous];");
    expect(ui).toContain("bar.append(toggle);");
  });
});
