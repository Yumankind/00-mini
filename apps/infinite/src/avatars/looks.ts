/**
 * THE LOOKS ROW — one order, one set of navigation rules, two implementations.
 *
 * The app draws that row in Vue (`components/LooksPane.vue`) and the embed's wizard draws it in
 * plain DOM (`embed/src/panel/setup.ts`). They share the class names and the CSS string
 * (`mini/mini-css.ts`, the `.mini-looks-*` block) and they share THIS: the list, its order, where
 * the row opens, and what the arrows do. Anything a test could get wrong about the row is in here,
 * because a model two renderers agree on is a model that can be wrong once instead of twice.
 *
 * NOTHING HERE DRAWS AND NOTHING HERE IMPORTS A RENDERER. `looksGlyph` returns a string of SVG for
 * the two entries that are not a face at all (a picture nobody has chosen yet, and "no face"), which
 * is markup rather than drawing: twenty lines, no engine, and the same twenty in both surfaces.
 *
 * THE ORDER, and why it is this one (revised 2026-09-12):
 *
 *     picture · cat · robot · ghost · heart · 00 │ circle · pebble · squircle · capsule ·
 *                                             ▲   triangle · hexagon · cloud · droplet
 *                                      the default
 *                                                │ image │ icon │ no face
 *
 * THE PICTURE ENTRY MOVED, and that is the one change to what was here before. It used to sit at the
 * end with "no face", on the argument that it is not a face in the same sense. It is: it reduces an
 * image to eight lit cells, which is a PIXEL face in the house style, and the new `image` entry — a
 * real photograph, shown round — is what the end of the row was actually reserving a place for. So
 * the pixel family is now the whole first block and it still ENDS on the mark, which keeps "arrowing
 * left from the default is the pixel family" true and makes it truer.
 *
 * The three at the end are the three that are not a drawing anybody makes here: a picture kept as a
 * picture, the chat bubble everybody already recognises, and "no face", which is a decision about a
 * website rather than a face at all (`includeNone`, the embed only).
 */

import {
  AVATAR_BLOUB_SHAPES,
  IMAGE_MAX_BYTES,
  PIXEL_FACE_NAMES,
  type AvatarBloubShape,
  type AvatarChoice,
  type ImageProblem,
  type PixelFaceName,
} from "./choice.js";
import { t } from "../i18n/i18n.js";

/**
 * WHY A PICTURE WAS REFUSED, in a sentence (2026-09-12).
 *
 * `choice.ts` answers with a WORD and not a sentence — it is validated on every page load of every
 * site running the embed and must not grow an i18n import (its own header). This module already has
 * `t()` and is already imported by both pickers, so the translation lives here, once, rather than in
 * the Vue pane and the wizard separately.
 */
export function imageProblemLine(problem: ImageProblem): string {
  if (problem === "size") {
    return t("that picture is still over {kb} KB once it is shrunk — try a simpler one", {
      kb: Math.round(IMAGE_MAX_BYTES / 1024),
    });
  }
  if (problem === "mime") return t("that has to be a PNG, a JPEG or a WebP");
  return t("that is not a picture this build can read");
}

/**
 * What one entry in the row is.
 *
 * `picture` and `none` draw a GLYPH rather than a face — one before anybody has supplied an image,
 * the other for ever. `image` and `icon` are faces like the rest: the first draws the picture it
 * carries, the second draws the chat bubble, and neither needs a placeholder.
 */
export type LooksItemKind = "pixel" | "bloub" | "picture" | "image" | "icon" | "none";

export interface LooksItem {
  /** Stable across languages and across paints — what a renderer keys a node on. */
  id: string;
  kind: LooksItemKind;
  /** The word under the centre of the row. Read at paint, never at module load (the i18n rule). */
  label: string;
  /** Set on `pixel` entries. */
  face?: PixelFaceName;
  /** Set on `bloub` entries. */
  shape?: AvatarBloubShape;
}

/** The four drawings that come BEFORE the mark, in the order the row shows them. */
const BEFORE_MARK: readonly PixelFaceName[] = ["cat", "robot", "ghost", "heart"];

/** English words for the five drawings and the eight bodies, read at paint so they can be translated. */
function pixelLabel(face: PixelFaceName): string {
  switch (face) {
    case "cat":
      return t("Cat");
    case "robot":
      return t("Robot");
    case "ghost":
      return t("Ghost");
    case "heart":
      return t("Heart");
    // The mark is a name, not a word: it is "00" in every language.
    default:
      return "00";
  }
}

function shapeLabel(shape: AvatarBloubShape): string {
  switch (shape) {
    case "circle":
      return t("Circle");
    case "pebble":
      return t("Pebble");
    case "squircle":
      return t("Squircle");
    case "capsule":
      return t("Capsule");
    case "triangle":
      return t("Triangle");
    case "hexagon":
      return t("Hexagon");
    case "cloud":
      return t("Cloud");
    default:
      return t("Droplet");
  }
}

/**
 * The whole row, in order.
 *
 * A FUNCTION and not a `const` array, for the reason `wizardSteps()` is one: a const is built when
 * this module is imported, which is before any translation has landed, and a row of English words on
 * a Portuguese screen is the bug that shape removes.
 */
export function looksItems(opts: { includeNone?: boolean } = {}): LooksItem[] {
  const items: LooksItem[] = [];
  // The pixel family, whole and in one block, ENDING on the mark (see the header).
  items.push({ id: "picture", kind: "picture", label: t("A picture") });
  for (const face of BEFORE_MARK) items.push({ id: `pixel-${face}`, kind: "pixel", face, label: pixelLabel(face) });
  items.push({ id: "pixel-00", kind: "pixel", face: "00", label: pixelLabel("00") });
  for (const shape of AVATAR_BLOUB_SHAPES) items.push({ id: `bloub-${shape}`, kind: "bloub", shape, label: shapeLabel(shape) });
  items.push({ id: "image", kind: "image", label: t("A photo") });
  items.push({ id: "icon", kind: "icon", label: t("A chat icon") });
  if (opts.includeNone) items.push({ id: "none", kind: "none", label: t("No face") });
  return items;
}

/** Where the row opens when nothing has been chosen: the mark, which is `defaultAvatarChoice()`. */
export const DEFAULT_LOOKS_ID = "pixel-00";

/**
 * A stored face → the entry that wears it, or the default when nothing in the row does.
 *
 * A custom pixel face is the PICTURE entry: it is the only row that can carry one, and an agent that
 * arrived from a Mac wearing its own drawing must open on that rather than on the mark.
 */
export function looksIndexOf(items: LooksItem[], choice: AvatarChoice): number {
  const wanted = ((): string => {
    if (choice.kind === "none") return "none";
    if (choice.kind === "icon") return "icon";
    if (choice.kind === "image") return "image";
    if (choice.kind === "bloub") return `bloub-${choice.shape}`;
    return choice.face === "custom" ? "picture" : `pixel-${choice.face}`;
  })();
  const at = items.findIndex((item) => item.id === wanted);
  if (at >= 0) return at;
  const fallback = items.findIndex((item) => item.id === DEFAULT_LOOKS_ID);
  return fallback >= 0 ? fallback : 0;
}

/**
 * The face an entry describes, given the colour the swatches hold, the picture already reduced and
 * the photograph already downsized.
 *
 * `null` means "this entry cannot be worn yet", which happens for exactly two of them: the picture
 * entry before anybody has dropped an image in, and the photo entry before anybody has chosen one.
 * Every caller draws the glyph in that case and keeps the previous face applied, rather than writing
 * an empty one.
 */
export function looksChoiceFor(
  item: LooksItem,
  color: string,
  picture: AvatarChoice | null,
  photo: AvatarChoice | null = null,
): AvatarChoice | null {
  if (item.kind === "none") return { kind: "none" };
  if (item.kind === "icon") return { kind: "icon" };
  if (item.kind === "image") return photo;
  if (item.kind === "bloub") return { kind: "bloub", shape: item.shape ?? AVATAR_BLOUB_SHAPES[0], color };
  if (item.kind === "picture") return picture;
  return { kind: "pixel", face: item.face ?? "00" };
}

/** One view of the row: what sits in the centre, and the four places around it. */
export interface LooksView<T> {
  /** The normalised index — always inside the list, whatever was asked for. */
  index: number;
  current: T | null;
  prev: T | null;
  next: T | null;
  /** The hint of the ones beyond, which the narrow layout hides. */
  beforePrev: T | null;
  afterNext: T | null;
  prevIndex: number;
  nextIndex: number;
  count: number;
}

/**
 * THE ROW'S NAVIGATION, as arithmetic.
 *
 * IT WRAPS, and that is a decision (2026-09-11): fifteen entries in a row whose ends are "a picture"
 * and "no face" would otherwise put the two least-wanted faces behind a dead arrow, and a person
 * hunting for the cat would have to know to go left. Wrapping also means neither arrow is ever
 * disabled, which is one less state to explain and one less thing to get wrong with a keyboard.
 *
 * An index from anywhere — a stored face, a click, a key, a list that shrank because a surface stopped
 * offering "no face" — is normalised the same way, so a caller never has to clamp before it asks.
 * A row of ONE has no neighbours to show and says so with nulls rather than repeating itself five times.
 */
export function looksCarousel<T>(items: readonly T[], index: number): LooksView<T> {
  const count = items.length;
  if (!count) {
    return { index: 0, current: null, prev: null, next: null, beforePrev: null, afterNext: null, prevIndex: 0, nextIndex: 0, count: 0 };
  }
  const at = ((Math.trunc(Number.isFinite(index) ? index : 0) % count) + count) % count;
  const step = (n: number): number => ((at + n) % count + count) % count;
  const pick = (n: number): T | null => (count > 1 ? (items[step(n)] ?? null) : null);
  return {
    index: at,
    current: items[at] ?? null,
    prev: pick(-1),
    next: pick(1),
    // With three or four entries the "hint" positions would repeat an entry already on screen, which
    // reads as a bug rather than as depth. They are shown only once the row is long enough to have
    // five different faces in it.
    beforePrev: count > 4 ? pick(-2) : null,
    afterNext: count > 4 ? pick(2) : null,
    prevIndex: step(-1),
    nextIndex: step(1),
    count,
  };
}

/**
 * The three entries that cannot draw themselves yet, as markup.
 *
 * A circle every time, so they sit in the row at the same weight as the faces around them: `picture`
 * is a photograph's own glyph (a frame with a sun in it), `photo` is the head-and-shoulders everybody
 * reads as "your picture goes here", and `none` is the forbidden sign. `currentColor` throughout, so
 * all three read on either theme with nothing to configure.
 *
 * There is no glyph for the CHAT ICON: that entry is never empty — the bubble is the face
 * (`mini/brand.ts::iconFaceSvg`), so a placeholder for it would be a placeholder for a thing that is
 * already there.
 */
export function looksGlyph(kind: "picture" | "photo" | "none", size: number): string {
  const common = `width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"`;
  if (kind === "none") {
    return `<svg xmlns="http://www.w3.org/2000/svg" ${common}><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg>`;
  }
  if (kind === "photo") {
    return `<svg xmlns="http://www.w3.org/2000/svg" ${common}><circle cx="12" cy="12" r="9"/><circle cx="12" cy="10" r="2.7"/><path d="M6.2 19.2a6.2 6.2 0 0 1 11.6 0"/></svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" ${common}><circle cx="12" cy="12" r="9"/><circle cx="9.6" cy="9.9" r="1.2"/><path d="M4 16.2l3.9-3.3a1.6 1.6 0 0 1 2 0l3.3 2.8"/><path d="M13.4 13.6l1.6-1.4a1.6 1.6 0 0 1 2 0l3 2.6"/></svg>`;
}
