/**
 * THE LOOKS ROW AS A MODEL — `src/avatars/looks.ts`.
 *
 * Two renderers draw this row: `components/LooksPane.vue` in Vue and `embed/src/panel/setup.ts` in
 * plain DOM, neither of which a node test can watch. What CAN be pinned is everything they agree on,
 * which is the whole of the reason this module exists: the order the faces come in, where the row
 * opens, what an arrow does at each end, and which entry a stored face belongs to.
 *
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LOOKS_ID,
  imageProblemLine,
  looksCarousel,
  looksChoiceFor,
  looksGlyph,
  looksIndexOf,
  looksItems,
  type LooksItem,
} from "../src/avatars/looks.js";
import {
  AVATAR_BLOUB_SHAPES,
  IMAGE_MAX_BYTES,
  defaultAvatarChoice,
  parseAvatarChoice,
  type AvatarChoice,
} from "../src/avatars/choice.js";

const ids = (items: LooksItem[]): string[] => items.map((i) => i.id);

describe("the order", () => {
  it("is the pixel family ending on the mark, then the eight bodies, then the photo and the icon", () => {
    expect(ids(looksItems())).toEqual([
      "picture",
      "pixel-cat",
      "pixel-robot",
      "pixel-ghost",
      "pixel-heart",
      "pixel-00",
      ...AVATAR_BLOUB_SHAPES.map((s) => `bloub-${s}`),
      "image",
      "icon",
    ]);
  });

  it("keeps the mark at the END of the pixel block, so arrowing left is still that family", () => {
    const order = ids(looksItems());
    // Everything before the mark is a pixel entry (the picture reduces to one); everything after it
    // until the photo is a body. That is the whole of "before it all the pixel faces, after it all
    // the blob faces", and it is what a person feels when they hold an arrow down.
    const mark = order.indexOf("pixel-00");
    for (const id of order.slice(0, mark)) expect(id === "picture" || id.startsWith("pixel-"), id).toBe(true);
    expect(order[mark + 1]).toBe("bloub-circle");
  });

  it("ends with the forbidden entry in the embed, and never offers it in the app", () => {
    // `{ kind: "none" }` is a decision about somebody's own website. An agent with no face in the
    // app's sidebar is a row of text where a person looks for their agent.
    expect(ids(looksItems({ includeNone: true })).at(-1)).toBe("none");
    expect(ids(looksItems())).not.toContain("none");
  });

  it("opens on the mark, which is the default face", () => {
    const items = looksItems();
    expect(looksIndexOf(items, defaultAvatarChoice())).toBe(ids(items).indexOf(DEFAULT_LOOKS_ID));
    expect(items[looksIndexOf(items, defaultAvatarChoice())]!.label).toBe("00");
  });

  it("gives every entry a word under it, and the mark its own name", () => {
    for (const item of looksItems({ includeNone: true })) {
      expect(item.label.length, item.id).toBeGreaterThan(1);
    }
  });
});

describe("which entry a stored face is", () => {
  const items = looksItems({ includeNone: true });
  const at = (choice: AvatarChoice): string => items[looksIndexOf(items, choice)]!.id;

  it("finds a named drawing, a body and no face at all", () => {
    expect(at({ kind: "pixel", face: "cat" })).toBe("pixel-cat");
    expect(at({ kind: "bloub", shape: "droplet", color: "encre" })).toBe("bloub-droplet");
    expect(at({ kind: "none" })).toBe("none");
  });

  it("finds the two families added on 2026-09-12", () => {
    expect(at({ kind: "icon" })).toBe("icon");
    expect(at({ kind: "image", dataUrl: `data:image/png;base64,${"A".repeat(40)}` })).toBe("image");
  });

  it("puts a face reduced from a picture — or brought from a Mac — on the picture entry", () => {
    const mac = parseAvatarChoice({ rows: Array(8).fill("aa..aa.."), colors: { a: "#9b8cff" } })!;
    expect(at(mac)).toBe("picture");
  });

  it("falls back to the mark when the row has no entry for the face in force", () => {
    // The app's row has no "no face": an agent that arrived wearing one still opens somewhere.
    expect(looksItems()[looksIndexOf(looksItems(), { kind: "none" })]!.id).toBe(DEFAULT_LOOKS_ID);
  });
});

describe("what an entry is worth wearing", () => {
  const items = looksItems({ includeNone: true });
  const byId = (id: string): LooksItem => items.find((i) => i.id === id)!;

  it("builds a bloub in the colour the swatches hold, and no expression at all", () => {
    expect(looksChoiceFor(byId("bloub-cloud"), "#112233", null)).toEqual({
      kind: "bloub",
      shape: "cloud",
      color: "#112233",
    });
  });

  it("builds a named drawing, and the forbidden entry's own value", () => {
    expect(looksChoiceFor(byId("pixel-ghost"), "encre", null)).toEqual({ kind: "pixel", face: "ghost" });
    expect(looksChoiceFor(byId("none"), "encre", null)).toEqual({ kind: "none" });
  });

  it("is nothing at all for a picture nobody has supplied — one of two entries that can be empty", () => {
    const picture = parseAvatarChoice({ rows: Array(8).fill("aa..aa.."), colors: { a: "#9b8cff" } })!;
    expect(looksChoiceFor(byId("picture"), "encre", null)).toBeNull();
    expect(looksChoiceFor(byId("picture"), "encre", picture)).toEqual(picture);
  });

  it("is the chat bubble outright, and nothing at all for a photo nobody has chosen", () => {
    expect(looksChoiceFor(byId("icon"), "encre", null)).toEqual({ kind: "icon" });
    expect(looksChoiceFor(byId("image"), "encre", null)).toBeNull();
    const photo: AvatarChoice = { kind: "image", dataUrl: `data:image/webp;base64,${"A".repeat(60)}` };
    expect(looksChoiceFor(byId("image"), "encre", null, photo)).toEqual(photo);
  });
});

/**
 * THE ARROWS. The row WRAPS — decided 2026-09-11 — because the ends of it are "a picture" and "no
 * face", and stopping there would put the two least-wanted entries behind a dead arrow with the cat
 * only reachable by knowing to go the other way. Wrapping also means neither arrow is ever disabled.
 */
describe("looksCarousel", () => {
  const row = ["a", "b", "c", "d", "e", "f"];

  it("puts the current in the middle with its two neighbours and a hint beyond", () => {
    const view = looksCarousel(row, 2);
    expect([view.beforePrev, view.prev, view.current, view.next, view.afterNext]).toEqual(["a", "b", "c", "d", "e"]);
    expect([view.prevIndex, view.index, view.nextIndex]).toEqual([1, 2, 3]);
    expect(view.count).toBe(6);
  });

  it("wraps at both ends rather than stopping", () => {
    const first = looksCarousel(row, 0);
    expect([first.prev, first.current, first.next]).toEqual(["f", "a", "b"]);
    expect(first.prevIndex).toBe(5);
    const last = looksCarousel(row, 5);
    expect([last.prev, last.current, last.next]).toEqual(["e", "f", "a"]);
    expect(last.nextIndex).toBe(0);
  });

  it("normalises any index at all, so no caller has to clamp before it asks", () => {
    for (const [asked, expected] of [
      [6, 0],
      [7, 1],
      [-1, 5],
      [-8, 4],
      [Number.NaN, 0],
      [2.7, 2],
    ] as const) {
      expect(looksCarousel(row, asked).index, String(asked)).toBe(expected);
    }
  });

  it("shows no hint when the row is too short to have five different faces in it", () => {
    const three = looksCarousel(["a", "b", "c"], 0);
    expect([three.prev, three.current, three.next]).toEqual(["c", "a", "b"]);
    // Repeating an entry already on screen reads as a bug rather than as depth.
    expect(three.beforePrev).toBeNull();
    expect(three.afterNext).toBeNull();
  });

  it("says nothing rather than repeating itself for a row of one, and answers an empty row", () => {
    const one = looksCarousel(["a"], 0);
    expect([one.current, one.prev, one.next]).toEqual(["a", null, null]);
    const none = looksCarousel([], 3);
    expect([none.index, none.current, none.count]).toEqual([0, null, 0]);
  });

  it("walks the whole row and comes back, which is what fifteen arrow presses must do", () => {
    const items = looksItems({ includeNone: true });
    let at = looksIndexOf(items, defaultAvatarChoice());
    const seen: string[] = [];
    for (let i = 0; i < items.length; i++) {
      const view = looksCarousel(items, at);
      seen.push(view.current!.id);
      at = view.nextIndex;
    }
    expect(new Set(seen).size).toBe(items.length);
    expect(items[at]!.id).toBe(DEFAULT_LOOKS_ID);
  });
});

describe("the three entries that cannot draw themselves yet", () => {
  it("draws a circle every time, in the reader's own ink", () => {
    for (const kind of ["picture", "photo", "none"] as const) {
      const svg = looksGlyph(kind, 56);
      expect(svg, kind).toContain('width="56"');
      expect(svg, kind).toContain("<circle");
      expect(svg, kind).toContain('stroke="currentColor"');
    }
    // The forbidden sign is the circle with the bar through it; the other two are not.
    expect(looksGlyph("none", 24)).toContain("M5.6 5.6l12.8 12.8");
    expect(looksGlyph("picture", 24)).not.toContain("M5.6 5.6l12.8 12.8");
    expect(looksGlyph("photo", 24)).not.toContain("M5.6 5.6l12.8 12.8");
    // Three different drawings, not one glyph under three names.
    const drawn = new Set((["picture", "photo", "none"] as const).map((k) => looksGlyph(k, 24)));
    expect(drawn.size).toBe(3);
  });
});

describe("why a picture was refused, in a sentence", () => {
  it("says something different for each of the three answers choice.ts gives", () => {
    const said = (["shape", "mime", "size"] as const).map((p) => imageProblemLine(p));
    expect(new Set(said).size).toBe(3);
    for (const line of said) expect(line.length).toBeGreaterThan(10);
    // The cap is NAMED, because "too big" without a number is a dead end for somebody with a photo.
    expect(imageProblemLine("size")).toContain(String(Math.round(IMAGE_MAX_BYTES / 1024)));
  });
});
