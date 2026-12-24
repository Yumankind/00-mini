import { describe, expect, it } from "vitest";
import {
  CRAWL_BAR_LINGER_MS,
  OUTSIDE_INCLUDES,
  crawlBarState,
  includesBlockedNote,
  panelSubline,
} from "../../embed/src/panel/crawl-progress.js";
import { rejectReason } from "../../embed/src/crawl/guards.js";

describe("crawlBarState", () => {
  it("is invisible with nothing running", () => {
    expect(crawlBarState(null)).toEqual({ percent: 0, line: "", visible: false, finished: false });
  });

  it("draws the bar against what the round will actually do, never past the bound", () => {
    expect(crawlBarState({ phase: "load", done: 12, max: 60, queued: 48 })).toMatchObject({
      percent: 20,
      line: "Reading this site · 12 of 60 pages",
      visible: true,
    });
    // A frontier bigger than the bound: the denominator is the bound.
    expect(crawlBarState({ phase: "hint", done: 10, max: 40, queued: 500 }).line).toBe(
      "Looking further into this site · 10 of 40 pages",
    );
    // Nothing queued yet at the start: the bar shows a sliver, not an empty box.
    expect(crawlBarState({ phase: "refresh", done: 0, max: 60, queued: 0 }).percent).toBe(2);
  });

  it("finishes full and counts what it read", () => {
    expect(crawlBarState({ phase: "load", done: 23, max: 60, queued: 0, finished: true })).toMatchObject({
      percent: 100,
      line: "Read 23 pages",
      finished: true,
    });
    expect(crawlBarState({ phase: "load", done: 1, max: 60, queued: 0, finished: true }).line).toBe("Read 1 page");
    expect(crawlBarState({ phase: "refresh", done: 0, max: 60, queued: 0, finished: true }).line).toBe("Nothing new to read");
    expect(CRAWL_BAR_LINGER_MS).toBeGreaterThan(1000);
  });
});

describe("the include list that matched nothing (QA pass, 2026-09-11)", () => {
  const blocked = [
    { reason: "https://shop.example/help.html is outside the owner's include list" },
    { reason: "https://shop.example/index.html is outside the owner's include list" },
  ];

  it("says so, names the paths, and says what a path covers", () => {
    const note = includesBlockedNote({ includes: ["/help", "/pricing"], pagesKnown: 0, skipped: blocked });
    expect(note).toContain("/help, /pricing");
    expect(note).toContain("nothing was read");
    expect(note).toContain("/help.html");
  });

  it("is silent when there is nothing to warn about", () => {
    // Pages were read: the list worked.
    expect(includesBlockedNote({ includes: ["/help"], pagesKnown: 4, skipped: blocked })).toBeNull();
    // No include list at all: something else refused the round, and this is not the sentence for it.
    expect(includesBlockedNote({ includes: [], pagesKnown: 0, skipped: blocked })).toBeNull();
    // An empty site with no refusals of this kind — robots, or simply one page and no links.
    expect(
      includesBlockedNote({
        includes: ["/help"],
        pagesKnown: 0,
        skipped: [{ reason: "https://shop.example/x is disallowed by robots.txt" }],
      }),
    ).toBeNull();
  });

  it("uses the words rejectReason actually produces", () => {
    expect(rejectReason("https://shop.example/blog.html", {
      origin: "https://shop.example",
      includes: ["/help"],
      excludes: [],
      doNotTouch: [],
    })).toContain(OUTSIDE_INCLUDES);
  });
});

describe("the panel's subline", () => {
  it("counts pages when the owner wrote no line, and says the line when they did", () => {
    expect(panelSubline({ pages: 8 })).toBe("8 pages known");
    expect(panelSubline({ pages: 1 })).toBe("1 page known");
    expect(panelSubline({ pages: 0 })).toBe("0 pages known");
    expect(panelSubline({ line: "I know this shop.", pages: 8 })).toBe("I know this shop.");
    expect(panelSubline({ line: "   ", pages: 2 })).toBe("2 pages known");
  });

  it("lets a warning outrank both — the failure must not hide behind the owner's own words", () => {
    expect(panelSubline({ line: "I know this shop.", pages: 0, warning: "No page matched." })).toBe(
      "No page matched.",
    );
  });
});
