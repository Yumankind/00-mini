/**
 * THE PIXEL FACE, AS ARITHMETIC — frames, timings and "any picture → an 8×8 grid".
 *
 * WHY A MODULE AND NOT A COMPONENT. The face is drawn in four places already (this app's
 * `components/PixelFace.vue`, the embed's string SVG in `mini/brand.ts`, the Mac client's
 * `packages/web-vue/src/components/PixelFace.vue`, the marketing site's own copy) and every one of
 * them has re-typed the same cell patterns and the same magic numbers. A drift in any of them is a
 * logo that is subtly not the logo. So the patterns and the numbers live here once, as data, and a
 * test pins them; a component's job is to hold a timer and paint.
 *
 * THE NUMBERS ARE THE MAC CLIENT'S, COPIED AND NOT REDESIGNED. `packages/web-vue/src/components/
 * PixelFace.vue` is the face people have been looking at for months, so its idle rhythm (80 % a
 * 120 ms blink, 20 % a 650 ms glance, every 2.5–7.0 s) and its busy shimmer (a fresh random grid at
 * 60 % density every 100 ms, lighting in 0.04 s and fading out over 0.55 s like phosphor) are
 * reproduced to the millisecond rather than re-tuned. Anything below that is annotated with the line
 * it came from.
 *
 * Everything here is pure and takes its randomness as an argument, so a test can hand it a sequence
 * and assert the picture rather than assert that a picture exists.
 */

/** The four expressions a face can wear. `busy` is the noise; the rest are fixed drawings. */
export type FaceState = "idle" | "busy" | "think" | "error";

/** The grids this app knows how to draw. 8 is the brand; 12 and 16 exist for pictures. */
export type GridSize = 8 | 12 | 16;

export const GRID_SIZES: readonly GridSize[] = [8, 12, 16];

/**
 * 8 rows of 8 characters, `#` = lit. Verbatim from the Mac client's `FRAMES` and from
 * `mini/brand.ts` — the same drawing three surfaces sign with.
 */
export const IDLE_00 = ["........", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"];
export const BLINK = ["........", "........", ".##..##.", "........", "........", ".#....#.", "..####..", "........"];
export const THINK = ["........", "..#..#..", ".#.##.#.", "........", "........", "...##...", "...##...", "........"];
/** The friendly "aw": the idle eyes over a small gentle frown, not angry angled brows. */
export const AW = ["........", "..#..#..", ".#.##.#.", "........", "........", "..####..", ".#....#.", "........"];

export type FaceFrame = "idle" | "blink" | "think" | "error";

export const FRAMES: Record<FaceFrame, string[]> = { idle: IDLE_00, blink: BLINK, think: THINK, error: AW };

// ── The timings (packages/web-vue/src/components/PixelFace.vue) ───────────────────────────────────

/** `Math.random() < 0.8` there: mostly a blink, occasionally a thought. */
export const BLINK_CHANCE = 0.8;
/** `setTimeout(..., 120)` — a blink you feel rather than watch. */
export const BLINK_HOLD_MS = 120;
/** `setTimeout(..., 650)` — long enough to read as "it looked away for a second". */
export const THINK_HOLD_MS = 650;
/** `2500 + Math.random() * 4500` — 2.5 s to 7.0 s between expressions. */
export const IDLE_MIN_MS = 2500;
export const IDLE_SPREAD_MS = 4500;
/** `setTimeout(busyLoop, 100)` — ten fresh grids a second. */
export const NOISE_INTERVAL_MS = 100;
/** `Math.random() < 0.6` — 60 % of the cells lit in any given roll. */
export const NOISE_DENSITY = 0.6;

/** The busy cell transitions: snappy up, slow down. A phosphor screen leaves trails. */
export const BUSY_ON_TRANSITION = "fill 0.04s linear";
export const BUSY_OFF_TRANSITION = "fill 0.55s ease-out";
/**
 * Everything that is not busy. 0.25 s ease is THIS app's existing value
 * (`src/components/PixelFace.vue`), kept so that the faces already on screen — the sidebar, the boot
 * screen, the thread's empty state — do not change the day this module lands.
 */
export const CALM_TRANSITION = "fill 0.25s ease";

/** What the idle loop shows next, and for how long. A plan, so the component owns the only timer. */
export function idleStep(random: () => number = Math.random): { frame: FaceFrame; holdMs: number } {
  return random() < BLINK_CHANCE
    ? { frame: "blink", holdMs: BLINK_HOLD_MS }
    : { frame: "think", holdMs: THINK_HOLD_MS };
}

/** How long to sit still before the next expression. Long enough not to be a distraction. */
export function idleDelayMs(random: () => number = Math.random): number {
  return IDLE_MIN_MS + random() * IDLE_SPREAD_MS;
}

/**
 * One roll of the busy shimmer: a fresh grid where each cell is lit with probability `density`.
 *
 * `random` is an argument rather than a call to `Math.random` so a test can hand it a counter and
 * assert the exact grid — a "is it random" test that only checks the shape passes on a function that
 * returns the same picture forever.
 */
export function noiseFrame(density = NOISE_DENSITY, random: () => number = Math.random, size = 8): string[] {
  const rows: string[] = [];
  for (let r = 0; r < size; r++) {
    let row = "";
    for (let c = 0; c < size; c++) row += random() < density ? "#" : ".";
    rows.push(row);
  }
  return rows;
}

/** `size` rows of `size` dots — an unlit grid, which is what a face with nothing to show holds. */
export function blankCells(size: number): string[] {
  return Array.from({ length: size }, () => ".".repeat(size));
}

/** Is this a grid this app can draw: 8, 12 or 16 square rows of `#` and `.`? */
export function isValidCells(cells: unknown): cells is string[] {
  if (!Array.isArray(cells)) return false;
  const n = cells.length;
  if (n !== 8 && n !== 12 && n !== 16) return false;
  return cells.every((row) => typeof row === "string" && row.length === n && /^[#.]+$/.test(row));
}

/** `cells` as booleans, padded and trimmed to `size` so a short row cannot break the drawing. */
export function cellGrid(cells: string[], size: number): boolean[][] {
  return cellChars(cells, size).map((row) => row.map((ch) => ch !== "."));
}

/**
 * The same grid, keeping the CHARACTER of each cell — which is what a face with a palette needs.
 *
 * The Mac's own avatars are eight rows where `.` is unlit and every other character is a key into a
 * colour table (`choice.ts`), so "lit or not" is no longer the whole of a cell. `cellGrid` is this
 * function with the colours thrown away, and every existing caller still reads booleans.
 */
export function cellChars(cells: string[], size: number): string[][] {
  const out: string[][] = [];
  for (let r = 0; r < size; r++) {
    const row = (cells[r] ?? "").padEnd(size, ".");
    out.push(Array.from({ length: size }, (_, c) => row[c] ?? "."));
  }
  return out;
}

// ── Any picture → a face ──────────────────────────────────────────────────────────────────────────

/**
 * The shape of a decoded image. Deliberately NOT `ImageData`: that type only exists in a browser,
 * and this module is tested in node with a hand-built object.
 */
export interface ImageLike {
  width: number;
  height: number;
  /** RGBA, four entries per pixel, row-major — the layout `CanvasRenderingContext2D` hands out. */
  data: ArrayLike<number>;
}

export interface ImageToCellsOptions {
  /**
   * 0–1. A cell lights when its average luminance reaches this. Omitted, the threshold is chosen
   * from the picture itself (`autoThreshold`), which is what makes an arbitrary photograph produce
   * a readable silhouette instead of a black square or a white one.
   */
  threshold?: number;
  /** Light the DARK half instead. A line drawing on white needs this; a photo usually does not. */
  invert?: boolean;
}

/** Rec. 709 luminance, weighted by alpha so a transparent pixel reads as dark rather than as white. */
function luminanceAt(data: ArrayLike<number>, i: number): number {
  const a = (data[i + 3] ?? 255) / 255;
  const l = (0.2126 * (data[i] ?? 0) + 0.7152 * (data[i + 1] ?? 0) + 0.0722 * (data[i + 2] ?? 0)) / 255;
  return l * a;
}

/**
 * Box-average the picture down to `size` × `size` cells of luminance, 0–1.
 *
 * Box-average and not nearest-neighbour: at 8×8 a single sampled pixel is a coin toss, and the same
 * photograph would produce a different face depending on where its grid lines happened to fall.
 */
export function luminanceGrid(image: ImageLike, size: number): number[][] {
  const sums = new Array<number>(size * size).fill(0);
  const counts = new Array<number>(size * size).fill(0);
  const { width, height, data } = image;
  if (width > 0 && height > 0) {
    for (let y = 0; y < height; y++) {
      const gy = Math.min(size - 1, Math.floor((y * size) / height));
      for (let x = 0; x < width; x++) {
        const gx = Math.min(size - 1, Math.floor((x * size) / width));
        const cell = gy * size + gx;
        sums[cell] += luminanceAt(data, (y * width + x) * 4);
        counts[cell] += 1;
      }
    }
  }
  const out: number[][] = [];
  for (let r = 0; r < size; r++) {
    const row: number[] = [];
    for (let c = 0; c < size; c++) {
      const i = r * size + c;
      row.push(counts[i] ? sums[i] / counts[i] : 0);
    }
    out.push(row);
  }
  return out;
}

/**
 * WHERE TO CUT — Otsu's method over the cell luminances, and not their mean.
 *
 * The mean is the obvious choice and it is wrong in the common case. A photograph is usually a bright
 * subject on a darker ground (or the reverse), so the mean sits well inside the dark mass, every cell
 * the subject merely clips lights up, and the silhouette comes out one ring too fat — a yellow circle
 * on black reduced to a solid square. Otsu instead picks the cut that best SEPARATES the two
 * populations: it walks every candidate and keeps the one where the between-class variance peaks,
 * which lands in the valley between the picture's two modes wherever that valley happens to be.
 *
 * Sixty-four bins because the input is sixty-four to two hundred and fifty-six cells; a finer
 * histogram would be describing noise.
 */
export function autoThreshold(values: number[], bins = 64): number {
  if (values.length === 0) return 0.5;
  const histogram = new Array<number>(bins).fill(0);
  for (const v of values) histogram[Math.max(0, Math.min(bins - 1, Math.floor(v * bins)))] += 1;
  const mid = (i: number) => (i + 0.5) / bins;
  let total = 0;
  for (let i = 0; i < bins; i++) total += mid(i) * histogram[i];

  let weightBelow = 0;
  let sumBelow = 0;
  let best = -1;
  let threshold = 0.5;
  for (let i = 0; i < bins; i++) {
    weightBelow += histogram[i];
    if (weightBelow === 0) continue;
    const weightAbove = values.length - weightBelow;
    if (weightAbove === 0) break;
    sumBelow += mid(i) * histogram[i];
    const meanBelow = sumBelow / weightBelow;
    const meanAbove = (total - sumBelow) / weightAbove;
    const between = weightBelow * weightAbove * (meanBelow - meanAbove) ** 2;
    if (between > best) {
      best = between;
      // The boundary just above this bin: everything up to here is the dark population.
      threshold = (i + 1) / bins;
    }
  }
  return threshold;
}

/**
 * ANY PICTURE, INSIDE THE FACE — the avatar option that is not a drawing somebody has to make.
 *
 * A picture is reduced to lit and unlit cells by luminance, which is the only reduction that keeps
 * its silhouette at eight pixels across. A flat image (one colour, or a blank canvas) has no
 * silhouette to keep, so it comes back unlit rather than as a half-random dither: an honest empty
 * face beats a convincing-looking accident.
 */
export function imageToCells(image: ImageLike, size = 8, options: ImageToCellsOptions = {}): string[] {
  const grid = luminanceGrid(image, size);
  const flat = grid.flat();
  // Nothing to threshold: every cell is the same shade, so there is no picture in here.
  if (options.threshold === undefined && Math.max(...flat) - Math.min(...flat) < 0.02) return blankCells(size);
  const threshold = options.threshold ?? autoThreshold(flat);
  return grid.map((row) =>
    row.map((l) => ((options.invert ? l < threshold : l >= threshold) ? "#" : ".")).join(""),
  );
}
