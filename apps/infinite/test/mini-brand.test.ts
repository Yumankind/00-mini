/**
 * The brand, drawn from a string — the one drawing three surfaces share.
 *
 * What is pinned here is what would break silently: a face with the wrong number of cells, a frame
 * that is the same picture as another frame (the header would never look busy), and the two shapes
 * the icons need — no plate, and a padded grid for the maskable icon.
 */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  BLINK,
  CHAT_ICON_PATHS,
  FACE_ACCENT,
  FRAMES,
  IDLE_00,
  MINI_NAME,
  THINK,
  hasMoodFrames,
  iconFaceSvg,
  idleBlink,
  idleDelayMs,
  imageFaceSvg,
  moodFrame,
  pixelFaceSvg,
  registerMoodFrames,
} from "../src/mini/brand.js";

describe("the pixel face", () => {
  it("is 8 rows of 8 in every frame", () => {
    for (const [name, cells] of Object.entries(FRAMES)) {
      expect(cells, name).toHaveLength(8);
      for (const row of cells) expect(row, name).toHaveLength(8);
    }
  });

  it("draws 64 cells plus a plate", () => {
    const svg = pixelFaceSvg({ size: 26 });
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('width="26" height="26"');
    // The plate carries the Mac's 12 % margin on every side (PLATE_MARGIN), so the box is wider than the grid.
    expect(svg).toContain('viewBox="-1.25 -1.25 10.5 10.5"');
    expect(svg.match(/<rect /g)).toHaveLength(65);
  });

  it("leaves the plate out when asked, for a face on a coloured button", () => {
    expect(pixelFaceSvg({ bg: "none" }).match(/<rect /g)).toHaveLength(64);
  });

  it("pads the grid for an icon that will be cropped to a circle", () => {
    expect(pixelFaceSvg({ pad: 2, bg: "none" })).toContain('viewBox="0 0 12 12"');
  });

  it("the three frames are three different pictures", () => {
    const [idle, blink, think] = (["idle", "blink", "think"] as const).map((frame) => pixelFaceSvg({ frame }));
    expect(new Set([idle, blink, think]).size).toBe(3);
    expect(IDLE_00).not.toEqual(BLINK);
    expect(IDLE_00).not.toEqual(THINK);
  });

  it("names the product the way a person reads it", () => {
    expect(MINI_NAME).toBe("00 Mini");
    expect(pixelFaceSvg()).toContain(`aria-label="${MINI_NAME}"`);
  });

  it("blinks mostly, and thinks occasionally", () => {
    expect(idleBlink(() => 0.1).frame).toBe("blink");
    expect(idleBlink(() => 0.9).frame).toBe("think");
    expect(idleDelayMs(() => 0)).toBe(2600);
    expect(idleDelayMs(() => 1)).toBe(6800);
  });
});

/**
 * THE MOOD REGISTRY (2026-09-12) — how `e.js` draws thirty clips it does not carry.
 *
 * This module imports nothing and must keep importing nothing (its header says why: three surfaces
 * paste it and one of them is on a 60 KB budget), so the emotion table arrives as a FUNCTION handed
 * in by `m/faces.js`. What is pinned here is the degraded path, because that is the one a visitor on
 * a slow network actually sees: a mood with no table is still a face, `thinking` is still the think
 * frame, and nothing is ever blank.
 */
describe("a mood, before and after the table lands", () => {
  afterEach(() => registerMoodFrames(null));

  it("degrades to the three frames e.js already has", () => {
    expect(hasMoodFrames()).toBe(false);
    expect(moodFrame({ expression: "heureux", motion: "idle" }, 0)).toBeNull();
    // Busy still reads as busy; everything else is the mark, which is what it was before moods.
    expect(pixelFaceSvg({ mood: { expression: "neutre", motion: "thinking" } })).toBe(pixelFaceSvg({ frame: "think" }));
    expect(pixelFaceSvg({ mood: { expression: "heureux", motion: "idle" } })).toBe(pixelFaceSvg({ frame: "idle" }));
  });

  it("draws the table's own cells once it is registered", () => {
    registerMoodFrames(() => ({ cells: Array(8).fill("########"), ms: 120, frames: 3, loop: true }));
    expect(hasMoodFrames()).toBe(true);
    const svg = pixelFaceSvg({ mood: { expression: "neutre", motion: "wink" }, step: 1 });
    // All 64 cells lit means the table's frame was drawn, not the mark's.
    expect(svg.match(/fill="#eef1f3"/g)).toHaveLength(64);
  });

  it("lets a CHOSEN drawing outrank a mood, so a cat never borrows the logo's eyelids", () => {
    registerMoodFrames(() => ({ cells: Array(8).fill("########"), ms: 120, frames: 3, loop: true }));
    const cat = ["........", ".#....#.", ".##..##.", "........", ".#....#.", "...##...", "#.#..#.#", "........"];
    expect(pixelFaceSvg({ cells: cat, mood: { expression: "neutre", motion: "wink" } })).toBe(
      pixelFaceSvg({ cells: cat }),
    );
  });
});

/**
 * THE TWO FACES THAT HAVE NO EXPRESSIONS. Both are string SVG for the same reason everything else in
 * this module is: the app, the floating widget and the embed all draw them, and only one of those
 * three can mount a component.
 */
describe("a photograph, shown round", () => {
  const url = `data:image/webp;base64,${"A".repeat(40)}`;

  it("clips the picture to a circle and keeps its aspect", () => {
    const svg = imageFaceSvg(url, { size: 26 });
    expect(svg).toContain('width="26" height="26"');
    expect(svg).toContain("<clipPath");
    expect(svg).toContain('preserveAspectRatio="xMidYMid slice"');
    expect(svg).toContain(url);
  });

  it("gives every face its own clip id, or two on a page are one circle and one square", () => {
    const a = imageFaceSvg(url).match(/id="(f[a-z0-9]+)"/)?.[1];
    const b = imageFaceSvg(url).match(/id="(f[a-z0-9]+)"/)?.[1];
    expect(a).toBeTruthy();
    expect(a).not.toBe(b);
  });

  it("strips a label before it reaches the attribute", () => {
    expect(imageFaceSvg(url, { label: '"><script>x</script>' })).not.toContain("<script");
  });
});

describe("the standard chat icon", () => {
  it("is Tabler's message-2, verbatim, and the same paths TablerIcon.vue carries", () => {
    // THE HOUSE RULE (CLAUDE.md): path data typed from memory renders as nothing. Both copies are
    // read off `@tabler/icons/icons/outline/message-2.svg`, and this is what stops them drifting.
    const vue = readFileSync(new URL("../src/components/TablerIcon.vue", import.meta.url), "utf8");
    for (const d of CHAT_ICON_PATHS.match(/d="([^"]+)"/g) ?? []) {
      expect(vue, d).toContain(d);
    }
    expect(iconFaceSvg()).toContain('d="M8 9h8"');
  });

  it("takes the ink it is sitting on, so it reads on either theme", () => {
    expect(iconFaceSvg()).toContain('stroke="currentColor"');
  });
});

describe("what a face with no expressions shows instead", () => {
  const url = `data:image/png;base64,${"A".repeat(40)}`;

  it("is nothing at all when there is nothing to say", () => {
    for (const svg of [iconFaceSvg(), imageFaceSvg(url)]) {
      expect(svg).not.toContain("mini-face-ring");
      expect(svg).not.toContain("mini-face-dot");
    }
  });

  it("is a ring for work and a dot for attention, on both of them", () => {
    for (const draw of [() => iconFaceSvg({ badge: "busy" }), () => imageFaceSvg(url, { badge: "busy" })]) {
      expect(draw()).toContain("mini-face-ring");
    }
    for (const draw of [() => iconFaceSvg({ badge: "attention" }), () => imageFaceSvg(url, { badge: "attention" })]) {
      expect(draw()).toContain("mini-face-dot");
    }
  });

  it("draws the badge in the phosphor accent, which is what status is drawn in", () => {
    expect(iconFaceSvg({ badge: "busy" })).toContain(FACE_ACCENT);
    expect(iconFaceSvg({ badge: "busy", accent: "#ff0000" })).toContain("#ff0000");
  });
});
