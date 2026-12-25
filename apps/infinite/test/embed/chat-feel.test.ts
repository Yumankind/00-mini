/**
 * WHAT MOVES AND WHAT IS FELT (`embed/src/chat/feel.ts`, 2026-12-25).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHAT_CSS } from "../../embed/src/chat/css.js";
import { bringIn, feel, isDone } from "../../embed/src/chat/feel.js";
import { MINI_CSS } from "../../src/mini/mini-css.js";

const phone = (o: { touch?: boolean; calm?: boolean; hidden?: boolean; none?: boolean } = {}) => {
  const felt: unknown[] = [];
  const win = {
    document: { hidden: !!o.hidden },
    matchMedia: (q: string) => ({ matches: q.includes("coarse") ? o.touch !== false : !!o.calm }),
    navigator: o.none ? {} : { vibrate: (p: unknown) => (felt.push(p), true) },
  };
  return { win: win as unknown as Window, felt };
};

describe("vibration", () => {
  it("marks a moment on a touch screen", () => {
    const { win, felt } = phone();
    expect(feel("done", win, 10_000)).toBe(true);
    expect(felt).toEqual([[14, 70, 24]]);
  });
  it("is never felt with a mouse, on a hidden page, by who asked for less movement, or where there is none (iPhone)", () => {
    for (const o of [{ touch: false }, { hidden: true }, { calm: true }, { none: true }]) {
      const { win, felt } = phone(o);
      expect(feel("done", win, 10_000)).toBe(false);
      expect(felt).toEqual([]);
    }
  });
  it("two moments of the same thing are one", () => {
    const { win, felt } = phone();
    feel("done", win, 10_000);
    expect(feel("answer", win, 10_400)).toBe(false);
    expect(feel("answer", win, 12_000)).toBe(true);
    expect(felt).toHaveLength(2);
  });
  it("only for what was really done", () => {
    expect(["create_todo", "edit_task", "report_problem"].every(isDone)).toBe(true);
    expect(["get_tasks", "list_menu_items", "find_available_slots"].some(isDone)).toBe(false);
  });
});

describe("movement", () => {
  class El { attrs = new Set<string>(); constructor(public className: string) {} hasAttribute(n: string) { return this.attrs.has(n); } setAttribute(n: string) { this.attrs.add(n); } }
  (globalThis as { Element?: unknown }).Element ??= El;
  const rows = (n: number) => Array.from({ length: n }, () => new El("mini-row them")) as unknown as Node[];

  it("what is said comes in; a conversation put back does not", () => {
    expect(bringIn(rows(1), true)).toBe(1);
    expect(bringIn(rows(6), true)).toBe(0);
    expect(bringIn(rows(1), false)).toBe(0);
  });
  it("every movement is inside 'no preference', and a window put back stands still", () => {
    for (const css of [CHAT_CSS, MINI_CSS]) {
      const calm = css.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}/g, "");
      expect(calm).not.toMatch(/animation: mini-(say|send|card|rise)/);
    }
    expect(MINI_CSS).toContain(".mini .mini-panel[data-still] { animation: none !important; }");
    expect(MINI_CSS).toContain("allow-discrete");
  });
  it("the module that is not loaded on every page carries it", () => {
    expect(readFileSync(new URL("../../embed/src/panel/panel.ts", import.meta.url), "utf8")).not.toContain("feel.js");
  });
});
