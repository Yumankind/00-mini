/**
 * THE TRANSCRIPT'S BOTTOM (`embed/src/panel/stick.ts`): at the end, or within a line and a half of it.
 */
import { describe, expect, it } from "vitest";
import { SLACK, atBottom } from "../../embed/src/panel/stick.js";

describe("atBottom", () => {
  it("is true at the end, and within the slack of it", () => {
    expect(atBottom({ scrollTop: 600, scrollHeight: 1000, clientHeight: 400 })).toBe(true);
    expect(atBottom({ scrollTop: 600 - SLACK + 1, scrollHeight: 1000, clientHeight: 400 })).toBe(true);
  });

  it("is false for a visitor who scrolled up to read", () => {
    expect(atBottom({ scrollTop: 600 - SLACK, scrollHeight: 1000, clientHeight: 400 })).toBe(false);
    expect(atBottom({ scrollTop: 0, scrollHeight: 1000, clientHeight: 400 })).toBe(false);
  });

  it("is true for a transcript with nothing to scroll, and for a panel that is shut (all zeros)", () => {
    expect(atBottom({ scrollTop: 0, scrollHeight: 300, clientHeight: 400 })).toBe(true);
    expect(atBottom({ scrollTop: 0, scrollHeight: 0, clientHeight: 0 })).toBe(true);
  });
});
