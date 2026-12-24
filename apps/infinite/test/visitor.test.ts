/**
 * A VISITOR'S NAME AND FACE — the two properties the whole feature rests on.
 *
 * 1. **STABILITY.** The same device id must give the same identity for ever, in every browser and on
 *    every machine, because the name is printed in a sidebar row, in a timeline header and in a ⌘K
 *    result and a person has to believe all three are one visitor. Nothing is stored, so the only
 *    thing protecting that promise is this file: a handful of ids are pinned to their whole identity,
 *    and reordering `VISITOR_NAMES`, `VISITOR_SHAPES` or `VISITOR_COLORS` — or changing the hash —
 *    fails here rather than silently renaming every stranger every owner has ever seen.
 *
 * 2. **SPREAD.** A hash that favoured the first eight names would give a sidebar full of Anas, which
 *    is worse than the device ids it replaced: the handle's entire job is to be distinguishable. So
 *    every field is checked over a large sample — the names for coverage and for a flat-ish
 *    distribution, and the shape and the colour for using their whole range.
 */
import { describe, expect, it } from "vitest";
import { parseAvatarChoice, contrastRatio } from "../src/avatars/choice.js";
import {
  avalanche64,
  fnv1a64,
  visitorIdentity,
  VISITOR_COLORS,
  VISITOR_NAMES,
  VISITOR_SHAPES,
} from "../src/lib/visitor.js";
import { BLOUB_COLOR_BY_ID } from "../src/avatars/catalog.js";

/** Device ids in the shape the worker mints them. */
const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `iad_${i.toString(36)}${(i * 7919).toString(36)}`);

describe("the list itself is the promise", () => {
  it("is exactly 256 names, so the low byte indexes it with no modulo and therefore no bias", () => {
    expect(VISITOR_NAMES).toHaveLength(256);
  });

  it("has no name twice: two visitors drawing the same row would be a row nobody can trust", () => {
    expect(new Set(VISITOR_NAMES).size).toBe(256);
  });

  it("is eight bodies, which is a power of two and therefore also unbiased", () => {
    expect(VISITOR_SHAPES).toHaveLength(8);
    expect(new Set(VISITOR_SHAPES).size).toBe(8);
  });

  it("offers only colours that clear 3:1 against the panel in BOTH themes (the contrast audit)", () => {
    // The agent's own picker keeps all eighteen — an owner choosing a quiet face for themselves is a
    // decision. A stranger's is dealt to them, so it has to be legible with nobody looking.
    for (const color of VISITOR_COLORS) {
      const hex = color.startsWith("#") ? color : BLOUB_COLOR_BY_ID.get(color)!.hex;
      expect(contrastRatio(hex, "#f4f4f5")).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(hex, "#18181b")).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("the hash", () => {
  it("is a pure function of the bytes: the same string is the same number, always", () => {
    expect(fnv1a64("iad_abc")).toBe(fnv1a64("iad_abc"));
    expect(fnv1a64("iad_abc")).not.toBe(fnv1a64("iad_abd"));
  });

  it("stays inside 64 bits after the avalanche, so every slice below is a real slice", () => {
    for (const id of ids(200)) {
      const h = avalanche64(fnv1a64(id));
      expect(h >= 0n && h <= 0xffffffffffffffffn).toBe(true);
    }
  });

  it("avalanches: one changed character moves far more than one bit of the answer", () => {
    const a = avalanche64(fnv1a64("iad_aaaaaaa1"));
    const b = avalanche64(fnv1a64("iad_aaaaaaa2"));
    let differing = 0;
    for (let bit = 0n; bit < 64n; bit++) if (((a >> bit) & 1n) !== ((b >> bit) & 1n)) differing += 1;
    // A good mixer flips about half; anything under a quarter means the top bits are barely moving,
    // which is exactly the failure that gave every visitor the same colour before the finaliser.
    expect(differing).toBeGreaterThan(16);
  });
});

describe("the identity is stable, and these ids are pinned to prove it", () => {
  /**
   * PINNED ON PURPOSE, and the values below were READ OFF the implementation rather than chosen. Their
   * job is not to be right in themselves — it is to fail the day somebody sorts the name list, adds a
   * colour, or swaps the hash, because every one of those renames every visitor on every website at
   * once and none of them looks like a breaking change in a diff.
   */
  const pinned = ["iad_alpha", "iad_bravo", "iad_charlie", "iad_delta", "iad_echo"];

  it("gives the same name, tag and face every time it is asked", () => {
    for (const id of pinned) {
      const once = visitorIdentity(id);
      const twice = visitorIdentity(id);
      expect(twice).toEqual(once);
    }
  });

  it("matches the identities this build hands out", () => {
    expect(pinned.map((id) => visitorIdentity(id).label)).toMatchInlineSnapshot(`
      [
        "Zola · qm",
        "Paloma · cs",
        "Nuno · 80",
        "Ximena · 6c",
        "Rita · 56",
      ]
    `);
    expect(pinned.map((id) => `${visitorIdentity(id).avatar.shape}/${visitorIdentity(id).avatar.color}`)).toMatchInlineSnapshot(`
      [
        "pebble/#8b8b96",
        "squircle/rouge",
        "circle/rouge",
        "capsule/violet",
        "capsule/rose",
      ]
    `);
  });

  it("draws a face the app's own parser accepts, with no expression written into it", () => {
    const face = visitorIdentity("iad_alpha").avatar;
    // Absent and `neutre` mean the same thing since the Looks round, and absent is the spelling every
    // picker writes — so a visitor's face and an owner's neutral face compare equal.
    expect(face.expression).toBeUndefined();
    expect(parseAvatarChoice(face)).toEqual(face);
  });

  it("is the label, the name and the tag agreeing with each other", () => {
    const one = visitorIdentity("iad_alpha");
    expect(one.label).toBe(`${one.name} · ${one.tag}`);
    expect(one.tag).toMatch(/^[a-z0-9]{2}$/);
    expect(one.deviceId).toBe("iad_alpha");
  });
});

describe("the spread: no field is nearly constant, and no name is favoured", () => {
  const sample = ids(20_000).map((id) => visitorIdentity(id));

  it("reaches every one of the 256 names", () => {
    expect(new Set(sample.map((one) => one.name)).size).toBe(256);
  });

  it("has no name index taking a disproportionate share", () => {
    const counts = new Map<string, number>();
    for (const one of sample) counts.set(one.name, (counts.get(one.name) ?? 0) + 1);
    const expected = sample.length / 256; // ≈ 78
    const worst = Math.max(...[...counts.values()].map((n) => Math.abs(n - expected) / expected));
    // Sampling noise on 78 expected is roughly ±11 % at one sigma; 60 % is far outside that and far
    // inside what a genuinely biased index (a modulo over too few bits) would produce.
    expect(worst).toBeLessThan(0.6);
  });

  it("uses all eight bodies and all six colours", () => {
    expect(new Set(sample.map((one) => one.avatar.shape)).size).toBe(8);
    expect(new Set(sample.map((one) => one.avatar.color)).size).toBe(VISITOR_COLORS.length);
  });

  it("spreads the two-letter tag over most of its 1 296 pairs", () => {
    const tags = new Set(sample.map((one) => one.tag));
    // 20 000 draws over 1 296 pairs leaves essentially none unused if the bits are good; a tag built
    // from too few bits would collapse to a few dozen.
    expect(tags.size).toBeGreaterThan(1_200);
  });

  it("does not tie the name to the face: one name is drawn in many colours", () => {
    const colorsOfOneName = new Set(sample.filter((one) => one.name === VISITOR_NAMES[0]).map((one) => one.avatar.color));
    expect(colorsOfOneName.size).toBeGreaterThan(1);
  });
});
