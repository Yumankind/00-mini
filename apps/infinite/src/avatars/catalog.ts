/**
 * THE NAMED SET — every avatar 00 Mini could wear, as data.
 *
 * IT IS APPLIED NOW (2026-09-11). This was a catalogue for a review page and nothing more; since the
 * agent's face became a choice it is also the list the pickers are built from — the gallery at
 * `/avatars` and Settings → Appearance. What a person picks is written into the profile as an
 * `AvatarChoice` (`choice.ts`), never as a catalogue id: an id is a row in a list that can be
 * reordered or renamed, and a face has to survive both.
 *
 * TWO families, because they answer two different questions, and `kind` is the family. The PIXEL
 * family is the brand: the same 8 × 8 screen the logo is, wearing a different drawing — which is also
 * the family that can swallow a photograph, because `imageToCells` turns any picture into exactly
 * this shape. The BLOUB family is a creature: one filled shape that morphs between
 * fourteen measured states, with two eyes punched through it that live on a sphere — the engine is
 * ported, not written here (`bloub/engine/`, after bloub by Jérémy Perret, MIT).
 *
 */
import { IDLE_00, imageToCells, type GridSize, type ImageLike } from "./pixel.js";
import { PIXEL_FACE_NAMES, type PixelFaceName } from "./choice.js";
import { BLOUB_COLOR_NAMES, BLOUB_SHAPES, type BloubShapeName } from "./bloub/bloub.js";
import { COLORS as BLOUB_BASE_COLORS } from "./bloub/engine/index.js";

export interface PixelAvatar {
  kind: "pixel";
  id: string;
  /** What a person reads in the picker. Unique across the whole catalogue. */
  name: string;
  /** One line of why this one exists. */
  note: string;
  cells: string[];
  grid: GridSize;
  /**
   * The name this drawing carries in a stored choice (`choice.ts`), where it has one. The row for
   * "from a picture" has none: a picture is carried as its own cells, not as a name.
   */
  face?: PixelFaceName;
}

export interface BloubAvatar {
  kind: "bloub";
  id: string;
  name: string;
  /** One of the eight, in English. `bloub/bloub.ts` maps it onto the engine's own French id. */
  shape: BloubShapeName;
  /** The body fill, as a hex. The eyes are holes, so nothing else is derived from it. */
  color: string;
  colorName: string;
}

export type AvatarEntry = PixelAvatar | BloubAvatar;

/** The family an entry belongs to. `kind` IS the family; this exists so callers can say so. */
export type AvatarFamily = AvatarEntry["kind"];

export const AVATAR_FAMILIES: readonly AvatarFamily[] = ["pixel", "bloub"];

export function familyOf(entry: AvatarEntry): AvatarFamily {
  return entry.kind;
}

// ── The pixel family ──────────────────────────────────────────────────────────────────────────────

/**
 * Four drawings in the house style: features on a dark screen, never a filled silhouette, because
 * the 00 face is features on a dark screen and a row of avatars has to look like one set.
 *
 * EXPORTED AS A TABLE KEYED BY THE STORED NAME, because a choice in a profile says `face: "cat"` and
 * something has to turn that word back into eight rows. The 00 face is `pixel.ts`'s, not a sixth
 * drawing here: the mark has one definition and every surface reads it (`IDLE_00`).
 */
export const PIXEL_FACE_CELLS: Record<PixelFaceName, string[]> = {
  "00": IDLE_00,
  cat: ["........", ".#....#.", ".##..##.", "........", ".#....#.", "...##...", "#.#..#.#", "........"],
  robot: ["...##...", "........", ".##..##.", ".##..##.", "........", "..####..", "..#..#..", "........"],
  ghost: ["........", "..####..", ".######.", ".#.##.#.", ".######.", ".######.", ".#.##.#.", "........"],
  heart: ["........", ".##..##.", "########", "########", ".######.", "..####..", "...##...", "........"],
};

/**
 * A picture to demonstrate "any picture, inside the face" without a file and without a canvas.
 *
 * Drawn as arithmetic rather than shipped as a PNG data URI so that the same bytes the gallery shows
 * are the bytes a node test can assert — a base64 blob in a source file is something nobody can
 * check. It is a lit sphere on a dark ground with a bright rim, which is the shape that survives
 * being reduced to eight pixels: a silhouette with a clear inside and outside.
 */
export function sampleImage(size = 64): ImageLike {
  const data = new Uint8ClampedArray(size * size * 4);
  const cx = size * 0.46;
  const cy = size * 0.44;
  const r = size * 0.34;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - cx, y - cy);
      // Inside the sphere: a soft lambert falloff from the upper-left, so it reads as lit, not flat.
      let v = 0.06;
      if (d < r) {
        const nx = (x - cx) / r;
        const ny = (y - cy) / r;
        const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        v = 0.22 + 0.78 * Math.max(0, -0.5 * nx - 0.55 * ny + 0.66 * nz);
      } else if (d < r + size * 0.06) {
        v = 0.42; // the rim light that keeps the circle's edge when it is eight pixels across
      }
      const i = (y * size + x) * 4;
      const c = Math.round(Math.min(1, v) * 255);
      data[i] = c;
      data[i + 1] = c;
      data[i + 2] = c;
      data[i + 3] = 255;
    }
  }
  return { width: size, height: size, data };
}

/** The sample, already reduced — so the catalogue row is a face and not a promise of one. */
export const SAMPLE_PICTURE_CELLS: string[] = imageToCells(sampleImage(), 8);

export const PIXEL_AVATARS: PixelAvatar[] = [
  { kind: "pixel", id: "pixel-00", face: "00", name: "00", note: "The mark. What every surface signs with today.", cells: IDLE_00, grid: 8 },
  {
    kind: "pixel",
    id: "pixel-picture",
    name: "pixel · from a picture",
    note: "Any image, reduced to lit cells by luminance. Drop one in below to see yours.",
    cells: SAMPLE_PICTURE_CELLS,
    grid: 8,
  },
  { kind: "pixel", id: "pixel-cat", face: "cat", name: "Cat", note: "Ears, two eyes, a nose and whiskers.", cells: PIXEL_FACE_CELLS.cat, grid: 8 },
  { kind: "pixel", id: "pixel-robot", face: "robot", name: "Robot", note: "An antenna and a square jaw.", cells: PIXEL_FACE_CELLS.robot, grid: 8 },
  { kind: "pixel", id: "pixel-ghost", face: "ghost", name: "Ghost", note: "A lit body with two dark eyes and three feet.", cells: PIXEL_FACE_CELLS.ghost, grid: 8 },
  {
    kind: "pixel",
    id: "pixel-heart",
    face: "heart",
    name: "Heart",
    note: "No face at all — a mark, for an agent that is not a character.",
    cells: PIXEL_FACE_CELLS.heart,
    grid: 8,
  },
];

/** The five drawings a stored choice can name, in the order the picker shows them. */
export const PIXEL_FACE_ROWS: PixelAvatar[] = PIXEL_FACE_NAMES.map(
  (name) => PIXEL_AVATARS.find((entry) => entry.face === name)!,
);

// ── The colours ───────────────────────────────────────────────────────────────────────────────────

/**
 * Six bases: the five accents DESIGN.md names (mint is the phosphor accent itself) plus the neutral,
 * for somebody who does not want their agent to be a colour. Nothing outside the palette.
 *
 * They outlived the SVG family they were drawn for: the bloub palette below is built from them.
 */
export interface AvatarColor {
  id: string;
  name: string;
  hex: string;
}

export const AVATAR_COLORS: AvatarColor[] = [
  { id: "mint", name: "Mint", hex: "#4ade9b" },
  { id: "cyan", name: "Cyan", hex: "#5cc8e8" },
  { id: "amber", name: "Amber", hex: "#ecc36b" },
  { id: "red", name: "Coral", hex: "#f0555f" },
  { id: "magenta", name: "Magenta", hex: "#e879c9" },
  { id: "slate", name: "Slate", hex: "#8b8b96" },
];

// ── The bloub family ──────────────────────────────────────────────────────────────────────────────

/**
 * EIGHTEEN COLOURS: upstream's twelve, then this app's six accents.
 *
 * Assembled here rather than in `bloub/bloub.ts` because `AVATAR_COLORS` lives here, and a module
 * that imports this one while this one imports it is a cycle whose `const`s initialise in whichever
 * order the entry point happens to reach them — a `ReferenceError` that only shows up in a build.
 * So the arrow points one way: this file knows about bloub, bloub knows nothing about this file.
 *
 * The 00 ones carry `00 ` in their name and `00-` in their id. That is not decoration: upstream's
 * `ambre` (#f0b429) and our `amber` (#ecc36b) are two different yellows with the same English word,
 * and a catalogue with two rows called "Amber circle" is a picker with a row nobody can choose
 * deliberately.
 */
export interface BloubColor extends AvatarColor {
  /** `bloub` = the original customiser's palette; `00` = this app's own accent tokens. */
  from: "bloub" | "00";
}

export const BLOUB_COLORS: BloubColor[] = [
  ...BLOUB_BASE_COLORS.map((c) => ({
    id: c.id,
    name: BLOUB_COLOR_NAMES[c.id] ?? c.id,
    hex: c.hex,
    from: "bloub" as const,
  })),
  ...AVATAR_COLORS.map((c) => ({ id: `00-${c.id}`, name: `00 ${c.name}`, hex: c.hex, from: "00" as const })),
];

export const BLOUB_COLOR_BY_ID = new Map<string, BloubColor>(BLOUB_COLORS.map((c) => [c.id, c]));

/**
 * The six the catalogue and the gallery draw the 8 × 6 grid in: upstream's default ink, the phosphor
 * mint, and four of the gallery's bases. All eighteen stay reachable by id; a wall of 144 tiles is
 * not a review surface, it is wallpaper.
 */
export const BLOUB_GRID_COLOR_IDS: readonly string[] = ["encre", "00-mint", "00-cyan", "00-amber", "00-red", "00-magenta"];

export const BLOUB_GRID_COLORS: BloubColor[] = BLOUB_GRID_COLOR_IDS.map((id) => BLOUB_COLOR_BY_ID.get(id)!);

/**
 * Forty-eight named combinations. The names end in "· bloub" because they are read beside the pixel
 * rows in one list, and a catalogue with two rows under one name is a picker with a row nobody can
 * choose deliberately — which is the failure the catalogue test exists to catch.
 */
export const BLOUB_AVATARS: BloubAvatar[] = BLOUB_SHAPES.flatMap((shape) =>
  BLOUB_GRID_COLORS.map((color) => ({
    kind: "bloub" as const,
    id: `bloub-${color.id}-${shape}`,
    name: `${color.name} ${shape} · bloub`,
    shape,
    color: color.hex,
    colorName: color.name,
  })),
);

export const AVATAR_CATALOG: AvatarEntry[] = [...PIXEL_AVATARS, ...BLOUB_AVATARS];

export function findAvatar(id: string): AvatarEntry | undefined {
  return AVATAR_CATALOG.find((entry) => entry.id === id);
}
