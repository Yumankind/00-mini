/**
 * THE FACE'S ARITHMETIC. Two things here would break silently and both are pinned: a drawing that
 * quietly stops being the drawing three other surfaces sign with, and a picture reducer that returns
 * a plausible-looking grid for an image it did not actually read.
 *
 * The Mac client (`packages/web-vue/src/components/PixelFace.vue`) is the authority on the numbers,
 * so its numbers are asserted as literals: a test that says `expect(BLINK_HOLD_MS).toBe(BLINK_HOLD_MS)`
 * pins nothing.
 */
import { describe, expect, it } from "vitest";
import {
  AW,
  BLINK,
  BLINK_CHANCE,
  BLINK_HOLD_MS,
  BUSY_OFF_TRANSITION,
  BUSY_ON_TRANSITION,
  FRAMES,
  GRID_SIZES,
  IDLE_00,
  IDLE_MIN_MS,
  IDLE_SPREAD_MS,
  NOISE_DENSITY,
  NOISE_INTERVAL_MS,
  THINK,
  THINK_HOLD_MS,
  blankCells,
  cellGrid,
  idleDelayMs,
  idleStep,
  imageToCells,
  autoThreshold,
  isValidCells,
  luminanceGrid,
  noiseFrame,
  type ImageLike,
} from "../src/avatars/pixel.js";
import { IDLE_00 as BRAND_IDLE, BLINK as BRAND_BLINK, THINK as BRAND_THINK } from "../src/mini/brand.js";

describe("the frames", () => {
  it("is 8 rows of 8 in every expression", () => {
    for (const [name, cells] of Object.entries(FRAMES)) {
      expect(cells, name).toHaveLength(8);
      for (const row of cells) expect(row, name).toHaveLength(8);
      expect(row_chars(cells), name).toBe(true);
    }
  });

  it("is the same drawing the embed's string SVG carries", () => {
    // Two copies of the mark on one origin is one copy too many; if these ever diverge the logo in
    // the widget stops being the logo in the app.
    expect(IDLE_00).toEqual(BRAND_IDLE);
    expect(BLINK).toEqual(BRAND_BLINK);
    expect(THINK).toEqual(BRAND_THINK);
  });

  it("is four different pictures", () => {
    const seen = new Set([IDLE_00, BLINK, THINK, AW].map((cells) => cells.join("|")));
    expect(seen.size).toBe(4);
  });

  it("puts the aw's frown where the smile's corners were", () => {
    // The smile is `.#....#.` over `..####..`; the frown is those two rows swapped. That is the whole
    // difference, and it is what makes it read as apologetic rather than as angry.
    expect(AW[5]).toBe(IDLE_00[6]);
    expect(AW[6]).toBe(IDLE_00[5]);
  });
});

function row_chars(cells: string[]): boolean {
  return cells.every((row) => /^[#.]+$/.test(row));
}

describe("the timings, copied from the Mac client", () => {
  it("is the Mac client's idle rhythm to the millisecond", () => {
    expect(BLINK_CHANCE).toBe(0.8);
    expect(BLINK_HOLD_MS).toBe(120);
    expect(THINK_HOLD_MS).toBe(650);
    expect(IDLE_MIN_MS).toBe(2500);
    expect(IDLE_SPREAD_MS).toBe(4500);
  });

  it("is the Mac client's busy shimmer", () => {
    expect(NOISE_INTERVAL_MS).toBe(100);
    expect(NOISE_DENSITY).toBe(0.6);
    expect(BUSY_ON_TRANSITION).toBe("fill 0.04s linear");
    expect(BUSY_OFF_TRANSITION).toBe("fill 0.55s ease-out");
  });

  it("blinks four times out of five and thinks the fifth", () => {
    expect(idleStep(() => 0)).toEqual({ frame: "blink", holdMs: 120 });
    expect(idleStep(() => 0.79)).toEqual({ frame: "blink", holdMs: 120 });
    expect(idleStep(() => 0.8)).toEqual({ frame: "think", holdMs: 650 });
    expect(idleStep(() => 0.999)).toEqual({ frame: "think", holdMs: 650 });
  });

  it("waits between 2.5 and 7 seconds, never less", () => {
    expect(idleDelayMs(() => 0)).toBe(2500);
    expect(idleDelayMs(() => 1)).toBe(7000);
    expect(idleDelayMs(() => 0.5)).toBe(4750);
  });
});

describe("noiseFrame", () => {
  it("lights a cell when the roll is under the density, and not otherwise", () => {
    expect(noiseFrame(0.6, () => 0.59)).toEqual(Array(8).fill("########"));
    expect(noiseFrame(0.6, () => 0.6)).toEqual(Array(8).fill("........"));
  });

  it("draws exactly one roll per cell, in reading order", () => {
    // A counter that walks 0, 1/64, 2/64 … lights the first 60 % of the grid and nothing after it,
    // which pins both the number of rolls and the order they are consumed in.
    let i = 0;
    const rows = noiseFrame(0.5, () => i++ / 64);
    expect(i).toBe(64);
    expect(rows.slice(0, 4)).toEqual(Array(4).fill("########"));
    expect(rows.slice(4)).toEqual(Array(4).fill("........"));
  });

  it("draws the bigger grids too", () => {
    const rows = noiseFrame(1, () => 0, 16);
    expect(rows).toHaveLength(16);
    expect(rows[0]).toHaveLength(16);
  });
});

describe("grids", () => {
  it("accepts 8, 12 and 16 and refuses everything else", () => {
    for (const n of GRID_SIZES) expect(isValidCells(blankCells(n)), String(n)).toBe(true);
    expect(isValidCells(blankCells(10))).toBe(false);
    expect(isValidCells(["########"])).toBe(false);
    expect(isValidCells([".......", ".......", ".......", ".......", ".......", ".......", ".......", "......."])).toBe(false);
    expect(isValidCells(["xxxxxxxx", ...blankCells(8).slice(1)])).toBe(false);
    expect(isValidCells("not a grid")).toBe(false);
  });

  it("pads a short row rather than drawing a ragged face", () => {
    const grid = cellGrid(["##"], 8);
    expect(grid).toHaveLength(8);
    expect(grid[0]).toEqual([true, true, false, false, false, false, false, false]);
    expect(grid[7].every((c) => c === false)).toBe(true);
  });
});

// ── imageToCells ──────────────────────────────────────────────────────────────────────────────────

/** A tiny image builder: `shade(x, y)` in 0–1, alpha always opaque unless it says otherwise. */
function image(width: number, height: number, shade: (x: number, y: number) => number, alpha = 1): ImageLike {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const v = Math.round(Math.max(0, Math.min(1, shade(x, y))) * 255);
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = Math.round(alpha * 255);
    }
  }
  return { width, height, data };
}

describe("autoThreshold", () => {
  it("separates two clean populations", () => {
    const t = autoThreshold([0, 0, 0, 0, 1, 1, 1, 1]);
    expect(t).toBeGreaterThan(0);
    expect(t).toBeLessThan(1);
    expect([0, 1].map((v) => v >= t)).toEqual([false, true]);
  });

  it("answers for an empty picture rather than dividing by nothing", () => {
    expect(autoThreshold([])).toBe(0.5);
    expect(autoThreshold([0.4, 0.4, 0.4])).toBeGreaterThanOrEqual(0);
  });

  it("clamps a value at or past the top bin instead of walking off the histogram", () => {
    expect(() => autoThreshold([1, 1, 0, 2, -1])).not.toThrow();
  });
});

describe("imageToCells", () => {
  it("keeps the left/right split of a half-black, half-white picture", () => {
    const cells = imageToCells(image(16, 16, (x) => (x < 8 ? 0 : 1)), 8);
    expect(cells).toEqual(Array(8).fill("....####"));
  });

  it("inverts on request, for a line drawing on white", () => {
    const cells = imageToCells(image(16, 16, (x) => (x < 8 ? 0 : 1)), 8, { invert: true });
    expect(cells).toEqual(Array(8).fill("####...."));
  });

  it("takes an explicit threshold over the picture's own mean", () => {
    const ramp = image(8, 8, (x) => x / 7);
    expect(imageToCells(ramp, 8, { threshold: 0 })).toEqual(Array(8).fill("########"));
    expect(imageToCells(ramp, 8, { threshold: 1.01 })).toEqual(Array(8).fill("........"));
  });

  it("cuts in the valley between the two populations, not at the mean", () => {
    // A bright subject covering a quarter of a dark picture. The mean sits inside the dark mass, so a
    // mean threshold lights every cell the subject merely clips and the silhouette comes out a ring
    // too fat — the case that made a yellow circle on black reduce to a solid square.
    const disc = image(32, 32, (x, y) => (Math.hypot(x - 16, y - 16) < 9 ? 0.83 : 0.06));
    const cells = luminanceGrid(disc, 8).flat();
    const mean = cells.reduce((a, b) => a + b, 0) / cells.length;
    expect(autoThreshold(cells)).toBeGreaterThan(mean);

    const count = (rows: string[]) => rows.join("").split("").filter((c) => c === "#").length;
    const auto = count(imageToCells(disc, 8));
    const atMean = count(imageToCells(disc, 8, { threshold: mean }));
    expect(auto).toBeLessThan(atMean);
    // The disc really covers about a quarter of the picture, and that is what comes back.
    expect(auto).toBeGreaterThan(8);
    expect(auto).toBeLessThan(20);
  });

  it("comes back unlit for a picture with nothing in it, rather than inventing a dither", () => {
    expect(imageToCells(image(8, 8, () => 0.5), 8)).toEqual(Array(8).fill("........"));
    expect(imageToCells({ width: 0, height: 0, data: new Uint8ClampedArray(0) }, 8)).toEqual(Array(8).fill("........"));
  });

  it("averages a whole block instead of sampling one pixel of it", () => {
    // A one-pixel-wide white stripe at the left of each 4-pixel block: nearest-neighbour would light
    // the whole column, the box average must not.
    const striped = image(32, 32, (x) => (x % 4 === 0 ? 1 : 0));
    const grid = luminanceGrid(striped, 8);
    for (const row of grid) for (const cell of row) expect(cell).toBeCloseTo(0.25, 5);
  });

  it("reads a transparent pixel as dark, not as white", () => {
    const clear = image(8, 8, () => 1, 0);
    expect(luminanceGrid(clear, 8)[0][0]).toBe(0);
  });

  it("draws the 12 and 16 grids from the same picture", () => {
    const disc = image(64, 64, (x, y) => (Math.hypot(x - 32, y - 32) < 20 ? 1 : 0));
    for (const n of GRID_SIZES) {
      const cells = imageToCells(disc, n);
      expect(cells, String(n)).toHaveLength(n);
      for (const row of cells) expect(row, String(n)).toHaveLength(n);
      // A lit disc in the middle: the centre rows carry cells, the first row does not.
      expect(cells[n / 2].includes("#"), String(n)).toBe(true);
      expect(cells[0].includes("#"), String(n)).toBe(false);
    }
  });
});
