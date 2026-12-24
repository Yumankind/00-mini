/**
 * THE PAGE GUIDE'S DECISIONS (`embed/src/chat/guide-model.ts`): which element the words mean, whether it
 * can be shown, and where the face goes.
 */
import { describe, expect, it } from "vitest";
import { normText, pageBox, pickByText, placeGuide, showableBox, targetWords, textScore } from "../../embed/src/chat/guide-model.js";

describe("reading a target as words", () => {
  it("normalises case, accents and punctuation", () => {
    expect(normText("  Préços & Planos! ")).toBe("precos planos");
    expect(targetWords('text: "Pricing"')).toBe("pricing");
    expect(targetWords("Book a table")).toBe("book a table");
  });

  it("scores the same words over a prefix over a mention", () => {
    expect(textScore("pricing", "Pricing")).toBe(3);
    expect(textScore("pricing", "Pricing and plans")).toBe(2);
    expect(textScore("pricing", "See our pricing page")).toBe(1);
    expect(textScore("pr", "See our pricing page")).toBe(0);
    expect(textScore("pricing", "About us")).toBe(0);
    expect(textScore("", "anything")).toBe(0);
  });

  it("prefers the exact control to a paragraph that mentions it, and the shorter text at a tie", () => {
    const cands = [
      { text: "Our pricing is simple and fair for everybody", weight: 1 },
      { text: "Pricing", weight: 1.5 },
      { text: "Pricing", weight: 2 },
      { text: "Pricing plans for teams", weight: 2 },
    ];
    expect(pickByText("pricing", cands)).toBe(2);
    expect(pickByText("pricing plans", cands)).toBe(3);
    expect(pickByText("nothing like it", cands)).toBe(-1);
    expect(pickByText("pricing", [{ text: "Pricing for teams", weight: 1 }, { text: "Pricing now", weight: 1 }])).toBe(1);
  });
});

describe("showableBox", () => {
  // A 1200 x 4000 page scrolled to the top: its box starts at the viewport's origin.
  const page = pageBox({ x: 0, y: 0 }, { width: 1200, height: 4000 }, { left: 0, top: 0, width: 1200, height: 4000 });
  it("shows a box on the page, on screen or below the fold", () => {
    expect(showableBox({ left: 10, top: 10, width: 100, height: 20 }, page)).toBe(true);
    expect(showableBox({ left: 10, top: 3000, width: 100, height: 20 }, page)).toBe(true);
    const scrolled = pageBox({ x: 0, y: 1000 }, { width: 1200, height: 4000 }, { left: 0, top: -1000, width: 1200, height: 4000 });
    expect(showableBox({ left: 10, top: -200, width: 100, height: 20 }, scrolled)).toBe(true);
  });

  it("refuses a box with no size, and one parked outside the page", () => {
    expect(showableBox({ left: 10, top: 10, width: 0, height: 20 }, page)).toBe(false);
    expect(showableBox({ left: -9999, top: 10, width: 1, height: 1 }, page)).toBe(false);
    expect(showableBox({ left: 10, top: 5000, width: 100, height: 20 }, page)).toBe(false);
  });

  it("still sees the page under the phone sheet's lock, where the window reports no scroll and the root no height", () => {
    // Body fixed at top: -300px; the window says y = 0 and the root is one viewport tall.
    const locked = pageBox({ x: 0, y: 0 }, { width: 375, height: 812 }, { left: 0, top: -300, width: 375, height: 2400 });
    expect(showableBox({ left: 20, top: 1150, width: 94, height: 21 }, locked)).toBe(true);
    expect(showableBox({ left: -9999, top: 100, width: 1, height: 1 }, locked)).toBe(false);
  });
});

describe("placeGuide", () => {
  const view = { width: 400, height: 800 };
  it("points into the element and leans the face down and right", () => {
    expect(placeGuide({ left: 20, top: 100, width: 40, height: 20 }, view)).toEqual({ x: 40, y: 110, flipX: false, flipY: false });
  });

  it("points near the top-left of a big block rather than its middle", () => {
    const at = placeGuide({ left: 0, top: 100, width: 400, height: 600 }, view);
    expect(at).toMatchObject({ x: 64, y: 128 });
  });

  it("flips before the right edge and above the bottom, and stays on screen", () => {
    expect(placeGuide({ left: 300, top: 760, width: 80, height: 20 }, view)).toMatchObject({ flipX: true, flipY: true });
    const off = placeGuide({ left: -50, top: -50, width: 20, height: 20 }, view);
    expect(off.x).toBeGreaterThanOrEqual(8);
    expect(off.y).toBeGreaterThanOrEqual(8);
  });
});
