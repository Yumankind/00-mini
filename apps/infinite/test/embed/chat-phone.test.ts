/**
 * THE PHONE SHEET'S LOCK (`embed/src/chat/phone.ts`): the page behind holds still, and comes back exactly.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ENTRY_KEY, createScrollLock, isOurEntry, lockStyles, scrollsFrom, sheetBox, type LockWindow } from "../../embed/src/chat/phone.js";

function fakeWindow(y: number, body: Record<string, string> = {}, root: Record<string, string> = {}) {
  const calls: string[] = [];
  const win = {
    scrollX: 0,
    scrollY: y,
    scrollTo(x: number, top: number) {
      calls.push(`scrollTo ${x},${top} behavior=${win.document.documentElement.style.scrollBehavior}`);
    },
    document: { body: { style: { ...body } }, documentElement: { style: { ...root } } },
  };
  return { win, calls };
}

describe("createScrollLock", () => {
  it("fixes the body at the page's own offset — the lock iOS Safari honours", () => {
    const { win } = fakeWindow(640);
    const lock = createScrollLock(win as unknown as LockWindow);
    lock.lock();
    expect(win.document.body.style).toMatchObject(lockStyles(0, 640));
    expect(win.document.body.style.top).toBe("-640px");
    expect(win.document.documentElement.style.overflow).toBe("hidden");
    expect(lock.locked()).toBe(true);
  });

  it("puts back the page's own inline styles and its place, at once even under a smooth root", () => {
    const { win, calls } = fakeWindow(640, { position: "relative", overflow: "auto" }, { scrollBehavior: "smooth" });
    const lock = createScrollLock(win as unknown as LockWindow);
    lock.lock();
    lock.unlock();
    expect(win.document.body.style).toMatchObject({ position: "relative", overflow: "auto", top: "", left: "", width: "" });
    expect(calls).toEqual(["scrollTo 0,640 behavior=auto"]);
    expect(win.document.documentElement.style.scrollBehavior).toBe("smooth");
    expect(win.document.documentElement.style.overflow).toBe("");
    expect(lock.locked()).toBe(false);
  });

  it("is idempotent both ways: a second lock does not overwrite the saved place", () => {
    const { win, calls } = fakeWindow(300);
    const lock = createScrollLock(win as unknown as LockWindow);
    lock.lock();
    win.scrollY = 0; // what a fixed body reports
    lock.lock();
    lock.unlock();
    lock.unlock();
    expect(calls).toEqual(["scrollTo 0,300 behavior=auto"]);
  });
});

describe("the keyboard and the back button", () => {
  it("sizes the sheet to what the keyboard leaves", () => {
    expect(sheetBox({ height: 412.4, offsetTop: 38.6 }, 760, true)).toEqual({ top: "39px", height: "412px" });
    expect(sheetBox({ height: 20, offsetTop: -5 }, 760, true)).toEqual({ top: "0px", height: "120px" });
  });

  it("starts at the top of the screen when no keyboard is up, whatever offset Safari still reports", () => {
    expect(sheetBox({ height: 716, offsetTop: 389 }, 716, false)).toEqual({ top: "", height: "716px" });
    // The cursor put in the box by the page, with no keyboard for it.
    expect(sheetBox({ height: 716, offsetTop: 389 }, 716, true).top).toBe("");
    // The keyboard's height left behind too: the stylesheet's full height, not half a sheet.
    expect(sheetBox({ height: 380, offsetTop: 300 }, 716, false)).toEqual({ top: "", height: "" });
    // A hardware keyboard's bar only: the sheet stands on it, from the top.
    expect(sheetBox({ height: 661, offsetTop: 20 }, 716, true)).toEqual({ top: "", height: "661px" });
  });

  it("looks again when a field is taken up or left, and leaves the page's height out of the keyboard's hands", () => {
    const src = readFileSync(new URL("../../embed/src/chat/phone.ts", import.meta.url), "utf8");
    expect(src).toContain('panel.addEventListener("focusin", fit);');
    expect(src).toContain('panel.addEventListener("focusout", () => setTimeout(fit, 300));');
    expect(src).toContain("Math.max(win.document.documentElement.clientHeight, win.innerHeight)");
  });

  it("knows its own history entry and nobody else's", () => {
    expect(isOurEntry({ [ENTRY_KEY]: 1, key: "abc" })).toBe(true);
    expect(isOurEntry({ key: "abc" })).toBe(false);
    expect(isOurEntry(null)).toBe(false);
  });
});

describe("the drag guard (2026-09-28: the page behind never scrolls on a touch screen)", () => {
  /** A node chain child → parent → stop, with the scroll figures a test needs. */
  const node = (over: Partial<{ scrollTop: number; scrollHeight: number; clientHeight: number; oy: string }>, parent: object | null) => ({
    scrollTop: 0, scrollHeight: 100, clientHeight: 100, oy: "visible", parentElement: parent, ...over,
  });
  const overflow = (el: Element): string => (el as unknown as { oy: string }).oy;

  it("lets the transcript scroll in a direction it still can", () => {
    const panel = node({}, null);
    const transcript = node({ oy: "auto", scrollHeight: 500, clientHeight: 200, scrollTop: 100 }, panel);
    const row = node({}, transcript);
    expect(scrollsFrom(row as unknown as Element, panel as unknown as Element, 10, overflow)).toBe(true);
    expect(scrollsFrom(row as unknown as Element, panel as unknown as Element, -10, overflow)).toBe(true);
  });

  it("refuses past the top and the bottom, so iOS cannot carry the drag to the page", () => {
    const panel = node({}, null);
    const top = node({ oy: "auto", scrollHeight: 500, clientHeight: 200, scrollTop: 0 }, panel);
    expect(scrollsFrom(top as unknown as Element, panel as unknown as Element, -10, overflow)).toBe(false);
    const bottom = node({ oy: "auto", scrollHeight: 500, clientHeight: 200, scrollTop: 300 }, panel);
    expect(scrollsFrom(bottom as unknown as Element, panel as unknown as Element, 10, overflow)).toBe(false);
  });

  it("refuses on the header and the composer, where nothing scrolls, and stops at the panel", () => {
    const outside = node({ oy: "auto", scrollHeight: 900, clientHeight: 100, scrollTop: 50 }, null);
    const panel = node({}, outside);
    const header = node({}, panel);
    expect(scrollsFrom(header as unknown as Element, panel as unknown as Element, 10, overflow)).toBe(false);
  });
});
