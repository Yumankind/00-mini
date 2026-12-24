/**
 * THE AGENT'S FACE, AS A VALUE — one discriminated union, four shapes, and nothing that draws.
 *
 * IT LIVES IN THE PROFILE, NOT IN A SECOND FILE. `profile.json` already carries `displayName` and
 * `emoji`; the face goes in beside them, under `avatar`, which means it travels in every `.00agent`
 * bundle and every move for free and there is nothing extra to remember to copy.
 *
 * AND IT IS THE MAC'S OWN SHAPE. The engine has written pixel avatars into that same key for months:
 *
 *     "avatar": { "rows": ["........", "...aa...", …], "colors": { "a": "#9b8cff", "b": "#5cc8e8" } }
 *
 * eight rows of eight characters, `.` unlit and every other character a key into `colors`. So the
 * custom pixel face IS that object, with `kind` and `face` added beside it rather than wrapped around
 * it: an agent moved off a Mac shows its Mac face here, and an agent moved the other way keeps it,
 * because the two fields the Mac reads are exactly where it looks for them. That compatibility is
 * pinned by a test, and it is the reason this is not the tidier `{ kind: "pixel", cells: [...] }`.
 *
 * IT ALSO DECIDES WHAT COLOUR THE EYES ARE (`eyeColorFor`, at the foot). That is a rule about a face
 * and not about a renderer: both implementations have to reach the same answer for the same body, so
 * it lives with the value rather than twice in the drawing code.
 *
 * THIS MODULE IMPORTS NOTHING THAT DRAWS, and in particular not `bloub/` — the vendored engine is
 * 50 KB and the embed's `site-config.ts` validates one of these on every page load of every site
 * running the embed. The eight shape names are therefore written out as literals
 * below, and the sixteen expression ids come from `mood.ts`, which obeys the same rule and is in the
 * loader already. A test pins both against the engine's own lists, so a future upstream bump cannot
 * make this file quietly wrong.
 *
 * `{ kind: "none" }` is the embed's alone. The app's picker does not offer it: an agent with no face
 * in a sidebar is a row of text where a person looks for their agent, while a widget on somebody
 * else's website is a brand decision that is theirs to make.
 */

import { IDLE_00 } from "./pixel.js";

// ── The pixel faces ───────────────────────────────────────────────────────────────────────────────

/** The five drawings that have a name. The cells behind them are `catalog.ts`'s. */
export const PIXEL_FACE_NAMES = ["00", "cat", "robot", "ghost", "heart"] as const;
export type PixelFaceName = (typeof PIXEL_FACE_NAMES)[number];

/** A named drawing: five words, and the cells are looked up rather than carried. */
export interface NamedPixelChoice {
  kind: "pixel";
  face: PixelFaceName;
}

/**
 * A face reduced from a picture (the gallery's "From a picture"), or one an agent brought from a Mac.
 * Eight rows of eight; `.` is unlit, and any other character is a key in `colors`.
 */
export interface CustomPixelChoice {
  kind: "pixel";
  face: "custom";
  rows: string[];
  colors: Record<string, string>;
}

// ── The bloub faces ───────────────────────────────────────────────────────────────────────────────

/**
 * The eight bodies and the sixteen rest expressions, as literals.
 *
 * Duplicated from `bloub/bloub.ts` and `bloub/engine/expressions.ts` ON PURPOSE — see the module
 * header: importing either would put the whole vendored engine into the embed's loader. The test
 * `avatars-choice.test.ts` asserts both lists against the engine's, so the duplication cannot drift.
 */
export const AVATAR_BLOUB_SHAPES = [
  "circle",
  "pebble",
  "squircle",
  "capsule",
  "triangle",
  "hexagon",
  "cloud",
  "droplet",
] as const;
export type AvatarBloubShape = (typeof AVATAR_BLOUB_SHAPES)[number];

/**
 * THE SIXTEEN, ONCE — `mood.ts`'s list, under the name this module has always called it.
 *
 * It was written out here as literals too, until the mood work (2026-09-12) gave the sixteen a second
 * home that the embed's core also carries: `mood.ts` is the reducer every surface drives faces
 * through, so both lists were in `e.js` and both were the same sixteen strings. `mood.ts` obeys the
 * same rule this module does — it imports NOTHING, and in particular not the engine — so importing it
 * costs the loader nothing it was not already paying, and there is now one list to be wrong.
 */
export { MOOD_EXPRESSIONS as AVATAR_EXPRESSIONS, type Expression as AvatarExpression } from "./mood.js";
import { MOOD_EXPRESSIONS, type Expression as AvatarExpression } from "./mood.js";

/** Upstream's twelve colour ids. A choice may also carry a plain hex — see `isAvatarColor`. */
export const AVATAR_BLOUB_COLOR_IDS = [
  "encre",
  "brun",
  "rouge",
  "orange",
  "ambre",
  "vert",
  "turquoise",
  "bleu",
  "violet",
  "rose",
  "gris",
  "creme",
] as const;

export interface BloubChoice {
  kind: "bloub";
  shape: AvatarBloubShape;
  /**
   * One of upstream's twelve colour ids, or a `#rrggbb` of this app's own accents.
   *
   * BOTH, because the palette is two halves: the twelve the engine ships have ids it resolves, and
   * this app's six accents (`AVATAR_COLORS` in `catalog.ts`) are tokens with no id the engine knows.
   * `resolveBloubColor` already reads either, so storing whichever the row carries loses nothing and
   * keeps an upstream colour readable as the word it is.
   */
  color: string;
  /**
   * The rest expression — worn by `idle`; `think` and `error` carry their own (`bloub.ts`).
   *
   */
  expression?: AvatarExpression;
}

// ── The two faces that are not a drawing (2026-09-12) ─────────────────────────────────────────────

/**
 * A REAL PICTURE, shown round — a photograph, a logo, a person.
 *
 * IT CARRIES ITS OWN BYTES, and that is the awkward part. Everything else in this union is a handful
 * of words, and `profile.json` is read on every boot and copied into every `.00agent` bundle. So the
 * picker downsizes to 128 × 128 before it ever gets here (`picture.ts::squarePictureDataUrl`) and the
 * parser refuses anything over `IMAGE_MAX_BYTES` with a sentence rather than storing it. A face is
 * allowed to cost a page of text; it is not allowed to cost a photograph.
 *
 * Three media types and no more: PNG, JPEG and WebP are what a canvas can produce and what every
 * browser draws. An SVG data URL is a document with script in it, and it is refused for that reason
 * alone — this string ends up in an `<img src>` inside somebody else's page.
 */
export interface ImageAvatarChoice {
  kind: "image";
  /** `data:image/png;base64,…`. Validated by `imageDataUrlProblem`, never by the caller. */
  dataUrl: string;
}

/**
 * THE STANDARD CHAT BUBBLE — the face for an agent that is not a character.
 *
 * Tabler's `message-2`, the glyph the app's own shell already uses for the thread. It has no options:
 * a chat icon that could be six shapes is a drawing, and the point of this entry is that it is the
 * one everybody already recognises. It takes the surface's own ink, so it reads on either theme and
 * on a page whose colours we have never seen.
 */
export interface IconAvatarChoice {
  kind: "icon";
}

/** No face at all. The embed's launcher is then its label, and its header has no picture. */
export interface NoAvatarChoice {
  kind: "none";
}

export type AvatarChoice =
  | NamedPixelChoice
  | CustomPixelChoice
  | BloubChoice
  | ImageAvatarChoice
  | IconAvatarChoice
  | NoAvatarChoice;

/**
 * The cap on a stored picture: 48 KB of data URL, measured as characters.
 *
 * A 128 × 128 JPEG at a sensible quality is 4–10 KB and a PNG of the same is 15–30 KB, so the cap is
 * comfortable for what the picker makes and firm against a full-size photograph somebody pasted into
 * a hand-written `site.json`. Characters and not decoded bytes, because the string is what travels.
 */
export const IMAGE_MAX_BYTES = 48 * 1024;

/** The three a canvas makes and every browser draws. SVG is a document with script in it. */
export const IMAGE_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

const IMAGE_DATA_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/**
 * What is wrong with this picture, as a word the caller translates — `null` when nothing is.
 *
 * A WORD AND NOT A SENTENCE, because this module has no i18n and must not grow one: it is validated
 * on every page load of every site running the embed (the module header), and the two pickers that
 * show the sentence already have `t()` in front of them.
 */
export type ImageProblem = "shape" | "mime" | "size";

export function imageDataUrlProblem(value: unknown): ImageProblem | null {
  if (typeof value !== "string" || !value.startsWith("data:image/")) return "shape";
  if (!IMAGE_DATA_URL.test(value)) return "mime";
  if (value.length > IMAGE_MAX_BYTES) return "size";
  return null;
}

/** What every surface signs with when nobody has chosen anything. */
export function defaultAvatarChoice(): AvatarChoice {
  return { kind: "pixel", face: "00" };
}

// ── Reading one back ──────────────────────────────────────────────────────────────────────────────

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa`. Nothing else is a colour a browser is asked to paint. */
export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value);
}

/** An engine colour id, or a hex. Anything else would paint black by accident rather than by choice. */
export function isAvatarColor(value: unknown): value is string {
  return isHexColor(value) || (AVATAR_BLOUB_COLOR_IDS as readonly unknown[]).includes(value);
}

/**
 * Eight rows of eight, `.` unlit and every other character a key in `colors`.
 *
 * The grid is 8 × 8 and only 8 × 8, unlike `pixel.ts`'s `isValidCells` which also allows 12 and 16:
 * those two exist for LOOKING at a picture in the gallery, and the Mac's own avatar is eight. A face
 * that is stored has to be one both products can draw.
 */
export function isAvatarRows(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length === 8 &&
    value.every((row) => typeof row === "string" && row.length === 8 && /^[A-Za-z0-9#.]{8}$/.test(row))
  );
}

/** Every key a single character, every value a hex. A palette with a bad entry is not half-kept. */
function readColors(value: unknown): Record<string, string> | null {
  if (value === undefined) return {};
  if (!isRecord(value)) return null;
  const out: Record<string, string> = {};
  for (const [key, hex] of Object.entries(value)) {
    if (key.length !== 1 || key === "." || !isHexColor(hex)) return null;
    out[key] = hex;
  }
  return out;
}

/**
 * Anything at all in, a choice or `null` out. STRICT on purpose: this reads a file that travelled in
 * a bundle, an attribute on somebody else's page, or a `site.json` at a URL anyone who can write a
 * site root can write. A half-understood face is not repaired into a different one — it is refused,
 * and the caller falls back to the mark (`avatarChoiceOrDefault`).
 */
export function parseAvatarChoice(input: unknown): AvatarChoice | null {
  if (!isRecord(input)) return null;

  // The Mac's own shape, which carries no `kind` at all: rows and colours are the whole document.
  if (input.kind === undefined && isAvatarRows(input.rows)) {
    const colors = readColors(input.colors);
    return colors ? { kind: "pixel", face: "custom", rows: [...input.rows], colors } : null;
  }

  if (input.kind === "none") return { kind: "none" };

  // The chat bubble has nothing to carry, so anything else on the object is a field this build does
  // not model and is dropped with the rest of it — the same rule the five named drawings follow.
  if (input.kind === "icon") return { kind: "icon" };

  // A picture that is the wrong shape, the wrong type or over the cap is REFUSED, not trimmed: a
  // half-read data URL is a broken `<img>` on somebody's website, and the caller has a sentence for
  // exactly this (`imageDataUrlProblem`).
  if (input.kind === "image") {
    return imageDataUrlProblem(input.dataUrl) === null ? { kind: "image", dataUrl: input.dataUrl as string } : null;
  }

  if (input.kind === "pixel") {
    if (input.face === "custom") {
      if (!isAvatarRows(input.rows)) return null;
      const colors = readColors(input.colors);
      return colors ? { kind: "pixel", face: "custom", rows: [...input.rows], colors } : null;
    }
    if ((PIXEL_FACE_NAMES as readonly unknown[]).includes(input.face)) {
      return { kind: "pixel", face: input.face as PixelFaceName };
    }
    return null;
  }

  if (input.kind === "bloub") {
    if (!(AVATAR_BLOUB_SHAPES as readonly unknown[]).includes(input.shape)) return null;
    if (!isAvatarColor(input.color)) return null;
    // A MISSING expression is `neutre`, which is what every picker now writes; a NAMED one still has
    // to be one of the sixteen, because a mood this build cannot draw is the same kind of half-
    // understood document the rest of this parser refuses. `neutre` itself is normalised away.
    if (input.expression !== undefined && !(MOOD_EXPRESSIONS as readonly unknown[]).includes(input.expression)) {
      return null;
    }
    const expression = input.expression as AvatarExpression | undefined;
    return {
      kind: "bloub",
      shape: input.shape as AvatarBloubShape,
      color: input.color,
      ...(expression && expression !== "neutre" ? { expression } : {}),
    };
  }

  return null;
}

/** The same read, with the mark as the answer when the input says nothing this module understands. */
export function avatarChoiceOrDefault(input: unknown): AvatarChoice {
  return parseAvatarChoice(input) ?? defaultAvatarChoice();
}

/**
 * The choice as it goes into `profile.json` or a `site.json`.
 *
 * Built fresh rather than handed back, so nothing a caller left on the object it parsed can ride into
 * a document; and the custom face's `rows`/`colors` stay at the TOP of the object, which is what the
 * Mac reads (module header).
 */
export function serialiseAvatarChoice(choice: AvatarChoice): Record<string, unknown> {
  if (choice.kind === "none") return { kind: "none" };
  if (choice.kind === "icon") return { kind: "icon" };
  if (choice.kind === "image") return { kind: "image", dataUrl: choice.dataUrl };
  if (choice.kind === "bloub") {
    // The expression is written only when it is NOT the neutral one, so the face every picker makes
    // is three fields and a document never carries a mood nobody chose.
    return {
      kind: "bloub",
      shape: choice.shape,
      color: choice.color,
      ...(choice.expression && choice.expression !== "neutre" ? { expression: choice.expression } : {}),
    };
  }
  if (choice.face === "custom") {
    return { kind: "pixel", face: "custom", rows: [...choice.rows], colors: { ...choice.colors } };
  }
  return { kind: "pixel", face: choice.face };
}

/** Two choices, compared by what they draw rather than by identity — what a picker lights a tile on. */
export function sameAvatarChoice(a: AvatarChoice, b: AvatarChoice): boolean {
  return JSON.stringify(serialiseAvatarChoice(a)) === JSON.stringify(serialiseAvatarChoice(b));
}

// ── What a pixel choice draws ─────────────────────────────────────────────────────────────────────

/** The rows and palette a pixel choice paints with. `null` for the two families that are not pixels. */
export interface PixelCells {
  rows: string[];
  /** Empty for a named face: it is drawn in the one lit colour the component was given. */
  colors: Record<string, string>;
}

/**
 * A custom face's own cells, or nothing.
 *
 * A NAMED face deliberately comes back `null` here: its cells live in `catalog.ts`, which imports
 * this module, and the arrow must point one way (a cycle of two `const` tables initialises in
 * whichever order the entry point happens to reach it). The app looks the name up there; the embed,
 * which has no catalogue, draws the mark.
 */
export function customPixelCells(choice: AvatarChoice): PixelCells | null {
  if (choice.kind !== "pixel" || choice.face !== "custom") return null;
  return { rows: [...choice.rows], colors: { ...choice.colors } };
}

/** The mark itself, for a surface that has to draw something and knows no names. */
export const MARK_CELLS: string[] = IDLE_00;

/** The one palette key a reduced picture uses, and the colour it is lit in by default. */
export const CUSTOM_FACE_KEY = "a";
export const CUSTOM_FACE_HEX = "#eef1f3";

/**
 * A picture already reduced to lit cells (`pixel.ts`'s `imageToCells`, which writes `#` and `.`),
 * turned into a stored face.
 *
 * THE `#` IS TRANSLATED TO A PALETTE KEY on the way in, and that is the whole point of this
 * function: `#` is this app's private spelling of "lit", while the Mac's avatars are letters keyed
 * into `colors`. Writing the profile in the Mac's spelling is what makes a face made here show up
 * over there rather than as eight empty rows.
 */
export function customFaceFromCells(cells: string[], hex: string = CUSTOM_FACE_HEX): CustomPixelChoice | null {
  if (!Array.isArray(cells) || cells.length !== 8) return null;
  const rows = cells.map((row) =>
    typeof row === "string" && row.length === 8
      ? [...row].map((ch) => (ch === "." ? "." : CUSTOM_FACE_KEY)).join("")
      : "",
  );
  if (!isAvatarRows(rows) || !isHexColor(hex)) return null;
  return { kind: "pixel", face: "custom", rows, colors: { [CUSTOM_FACE_KEY]: hex } };
}

// ── The eyes, against the face ────────────────────────────────────────────────────────────────────

/**
 * `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa` → the three channels, 0–255. `null` for anything else.
 *
 * Alpha is read and DISCARDED: a body drawn at 60 % over an unknown surface has no one luminance,
 * and guessing the surface here would be worse than judging the colour the author actually picked.
 */
function rgbOf(hex: string): [number, number, number] | null {
  if (!isHexColor(hex)) return null;
  const body = hex.slice(1);
  const wide = body.length > 4;
  const step = wide ? 2 : 1;
  const at = (i: number): number => {
    const piece = body.slice(i * step, i * step + step);
    const n = Number.parseInt(wide ? piece : piece + piece, 16);
    return Number.isFinite(n) ? n : 0;
  };
  return [at(0), at(1), at(2)];
}

export function relativeLuminance(hex: string): number {
  const rgb = rgbOf(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The contrast ratio between two hexes, WCAG 2.1 — 1 (the same colour) to 21 (black on white). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * THE EYES ADAPT TO THE FACE — black eyes on a light body, white eyes on a dark one.
 *
 * A bloub's eyes are HOLES punched through the body (`bloub/BloubAvatar.vue`), and a hole shows the
 * opaque backing drawn behind it. That backing used to be the SURFACE's colour, which is right until
 * the face is the colour of the surface: Ink in dark mode was a black ball with black eyes, which is
 * a ball. So the backing is THIS instead — a function of the BODY and of nothing
 * else, which is what makes a face readable on any surface, in either theme, inside an embed on a
 * page whose colours we have never seen, with no measurement and nothing to do at paint time.
 *
 * The rule is WCAG's own: whichever of black and white has more contrast against the body wins. It
 * flips at a relative luminance of 0.179 and never gives less than 4.5 : 1 on either side.
 *
 * `faceHex` is the RESOLVED colour (`bloub.ts::resolveBloubColor`), never an engine colour id — this
 * module imports nothing that draws (see the header), so it cannot resolve one itself. Anything
 * unreadable counts as dark, which is what upstream's default ink is.
 */
export function eyeColorFor(faceHex: string): "#000000" | "#ffffff" {
  return contrastRatio(faceHex, "#ffffff") >= contrastRatio(faceHex, "#000000") ? "#ffffff" : "#000000";
}
