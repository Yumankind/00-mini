/**
 * THE BRAND, AS A STRING — the 8×8 pixel face and the product's name (DESIGN.md, "Brand").
 *
 * WHY A STRING AND NOT A COMPONENT. Three surfaces draw this face: the floating widget (Vue), the
 * embed panel (no framework, inside a closed shadow root, on a byte budget) and the app's icons.
 * A Vue component serves exactly one of them, so the face lives here as markup any of the three can
 * paste — and this module imports NOTHING, which is what lets the 60 KB embed carry it.
 *
 * The cells are copied from the marketing site's own face (landing/components/PixelFace.vue): the
 * same three frames, so the logo on 0-0.chat and the logo in the widget are one drawing.
 */

/** What a person reads. The code names (`infinite`, `ia_` refs, `@00/agent-*`) do not change. */
export const MINI_NAME = "00 Mini";

/** 8 rows of 8 characters; `#` is a lit pixel. Verbatim from landing/components/PixelFace.vue. */
export const IDLE_00 = ["........", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"];
export const BLINK = ["........", "........", ".##..##.", "........", "........", ".#....#.", "..####..", "........"];
export const THINK = ["........", "..#..#..", ".#.##.#.", "........", "........", "...##...", "...##...", "........"];

export type FaceFrame = "idle" | "blink" | "think";

export const FRAMES: Record<FaceFrame, string[]> = { idle: IDLE_00, blink: BLINK, think: THINK };

// ── The moods, when the lazy module has landed (2026-09-12) ───────────────────────────────────────

/**
 * A MOOD, STRUCTURALLY — `{ expression, motion }` and nothing else.
 *
 * Spelt as two plain strings rather than imported from `avatars/mood.ts`, because THIS MODULE IMPORTS
 * NOTHING (the header says why: three surfaces paste it, one of them on a byte budget). A `import
 * type` would be erased and would be harmless, but the shape is two fields and writing them out costs
 * less than the sentence explaining why the import is safe.
 */
export interface MoodLike {
  expression: string;
  motion: string;
}

/** What the frame table answers with: the cells to draw, and how the clip around them behaves. */
export interface MoodFrame {
  cells: string[];
  ms: number;
  frames: number;
  loop: boolean;
}

export type MoodFrameLookup = (mood: MoodLike, step: number) => MoodFrame;

let moodLookup: MoodFrameLookup | null = null;

/**
 * Hand in the thirty-entry frame table — what `m/faces.js` does on the tick it lands.
 *
 * THE REGISTRY IS THE LAZY SPLIT, in one variable. `e.js` carries the mark and its three frames and
 * has since the first build; the sixteen expressions and the fourteen motions are ~6 KB of drawing
 * that most sites never show, so they arrive later and this is where they arrive. Until then
 * `pixelFaceSvg({ mood })` falls back to the three frames it already has, which is why a face is
 * never blank and never waits: `thinking` reads as the think frame, everything else as the mark.
 *
 * `null` puts it back, for a test.
 */
export function registerMoodFrames(lookup: MoodFrameLookup | null): void {
  moodLookup = lookup;
}

/** Whether the table has landed. The seam asks before it fetches, so it fetches once. */
export function hasMoodFrames(): boolean {
  return moodLookup !== null;
}

/**
 * The cells for one mood at one step, or `null` when the table is not here yet.
 *
 * Exported because the PLAYER lives with the caller that owns a timer (`panel/avatar-seam.ts`, and
 * `components/PixelFace.vue` in the app), never here: this module is a string builder and a string
 * builder that scheduled work would be one every surface had to remember to tear down.
 */
export function moodFrame(mood: MoodLike, step: number): MoodFrame | null {
  return moodLookup ? moodLookup(mood, step) : null;
}

export interface FaceOptions {
  /** Rendered width and height in px. The grid itself is always 8×8 user units. */
  size?: number;
  /** The lit pixel. Mint by default — the one accent of the palette. */
  color?: string;
  /** The plate behind the pixels. `"none"` leaves it out, for a face on a coloured button. */
  bg?: string;
  /** Which of the three expressions. `think` is what the header wears while a run is in flight. */
  frame?: FaceFrame;
  /** The unlit pixel. Drawn rather than omitted, so the face reads as a screen and not as dots. */
  off?: string;
  /** Corner radius of the plate, in grid units (the icon wants a rounder one than the header). */
  radius?: number;
  /** Extra transparent margin in grid units, for a maskable icon that must survive a circle crop. */
  pad?: number;
  /**
   * A face other than the mark: eight rows of eight, `.` unlit (`avatars/choice.ts`). This is how the
   * EMBED draws the pixel face a site owner chose, and how a face that arrived from a Mac keeps its
   * drawing — the string SVG is the only renderer the embed has, so it has to be able to say more
   * than "the logo". Wrong-sized rows are ignored and the mark is drawn.
   */
  cells?: string[];
  /**
   * A palette for those rows: one entry per character. The Mac writes `{ a: "#9b8cff", … }` beside
   * its rows, and without this the two-colour faces it makes would flatten to one.
   */
  colors?: Record<string, string>;
  /**
   * THE MOOD, at `step` frames in — the sixteen expressions and the fourteen motions (2026-09-12).
   *
   * Outranked by `cells`, which is a face somebody CHOSE; a mood is a thing that happened to it, and
   * a named drawing that started winking would be a drawing nobody recognises. Before `m/faces.js`
   * lands this degrades to the three frames already here: `thinking` thinks, and everything else is
   * the mark.
   */
  mood?: MoodLike;
  /** Which frame of the mood's clip. The caller owns the timer and therefore owns this counter. */
  step?: number;
}

/**
 * The face as one `<svg>` element, ready to set as `innerHTML`.
 *
 * Nothing here comes from a caller's free text: the only interpolated values are numbers and the
 * three colour strings, which are quoted attributes. It is safe to inject, and it is the only way
 * the embed can draw a logo without a second request.
 */
/** The plate's margin around the 8×8 grid, in grid units: 12 % of the plate on each side, as on the Mac. */
export const PLATE_MARGIN = 1.25;
/** The Mac app's plate: black at 92 %, so a little of the page shows through on a light surface. */
export const PLATE_FILL = "rgba(8,9,11,.92)";
/** A hairline so the plate still reads as a tile on a page as dark as it is. */
export const PLATE_EDGE = "rgba(255,255,255,.10)";

export function pixelFaceSvg(options: FaceOptions = {}): string {
  const size = options.size ?? 20;
  // White pixels, like the logo on 0-0.chat's header — mint is for status, not the mark.
  const color = options.color ?? "#eef1f3";
  const bg = options.bg ?? PLATE_FILL;
  const off = options.off ?? "rgba(255,255,255,.10)";
  const pad = options.pad ?? 0;
  const plate = bg !== "none";
  const margin = plate ? PLATE_MARGIN : 0;
  const radius = options.radius ?? (8 + pad * 2 + margin * 2) * 0.22;
  const span = 8 + pad * 2 + margin * 2;
  const origin = -margin;
  const given = options.cells;
  const custom = Array.isArray(given) && given.length === 8 ? given : null;
  // A chosen drawing wins; then the mood, if the table has landed; then the three frames in `e.js`,
  // with `thinking` degrading to the think face so a busy widget still says it is busy.
  const moodCells = custom || !options.mood ? null : (moodFrame(options.mood, options.step ?? 0)?.cells ?? null);
  const degraded = options.mood && !moodCells ? (options.mood.motion === "thinking" ? "think" : "idle") : undefined;
  const cells = custom ?? moodCells ?? FRAMES[degraded ?? options.frame ?? "idle"] ?? IDLE_00;
  const palette = options.colors;

  const rects: string[] = [];
  if (plate) {
    rects.push(
      `<rect x="${origin}" y="${origin}" width="${span}" height="${span}" rx="${radius}" fill="${bg}" ` +
        `stroke="${PLATE_EDGE}" stroke-width="0.12" />`,
    );
  }
  for (let r = 0; r < 8; r++) {
    const row = (cells[r] ?? "........").padEnd(8, ".");
    for (let c = 0; c < 8; c++) {
      const ch = row[c] ?? ".";
      // A character with a palette entry is that colour; anything else lit is the one lit colour.
      // Only values this module chose reach the attribute — a palette entry that is not a hex is
      // refused by `parseAvatarChoice` long before it gets here.
      const fill = ch === "." ? off : (palette?.[ch] ?? color);
      rects.push(
        `<rect x="${pad + c + 0.06}" y="${pad + r + 0.06}" width="0.88" height="0.88" rx="0.22" fill="${fill}" />`,
      );
    }
  }
  return (
    `<svg width="${size}" height="${size}" viewBox="${origin} ${origin} ${span} ${span}" xmlns="http://www.w3.org/2000/svg" ` +
    `role="img" aria-label="${MINI_NAME}">${rects.join("")}</svg>`
  );
}

/**
 * The idle loop the logo runs: mostly a blink, occasionally a thought, then back to the face.
 *
 * Returned as a plan rather than performed, because the two implementations own their own timers
 * (Vue's `onUnmounted`, the panel's teardown) and because a pure sequence is testable.
 */
export function idleBlink(random = Math.random): { frame: FaceFrame; holdMs: number } {
  return random() < 0.8 ? { frame: "blink", holdMs: 130 } : { frame: "think", holdMs: 620 };
}

/** How long to wait before the next idle expression. Long enough not to be a distraction. */
export function idleDelayMs(random = Math.random): number {
  return 2600 + random() * 4200;
}

// ── The two faces that have no expressions (2026-09-12) ───────────────────────────────────────────

/**
 * What a face with no expressions can honestly show about a mood: a ring that turns while the agent
 * is busy, and a dot in the corner when it needs the person.
 *
 * `"none"` · `"busy"` · `"attention"` — the same three words `avatars/mood.ts::moodBadge` answers
 * with. Spelt as a string here rather than imported, for the module header's reason.
 */
export type FaceBadge = "none" | "busy" | "attention";

/** The accent both of them mark themselves with. The phosphor mint, which is what status is drawn in. */
export const FACE_ACCENT = "#4ade9b";

/**
 * The ring and the corner dot, as one `<circle>` inside a 24-unit box — one drawing, two callers.
 *
 * The ring is a dashed stroke just inside the edge; the corner dot is a filled circle at the top
 * right. Both are animated by CSS (`mini/mini-css.ts`'s `.mini-face-ring` / `.mini-face-dot`) rather
 * than by a timer, because a badge is decoration and decoration has to stop by itself under
 * `prefers-reduced-motion` — which a stylesheet can say and a `setTimeout` cannot.
 */
function badgeMarkup(badge: FaceBadge, color: string): string {
  if (badge === "busy") {
    return (
      `<circle class="mini-face-ring" cx="12" cy="12" r="11" fill="none" stroke="${color}" stroke-width="1.6" ` +
      `stroke-linecap="round" stroke-dasharray="14 55" />`
    );
  }
  if (badge === "attention") {
    return `<circle class="mini-face-dot" cx="19.4" cy="4.6" r="3.4" fill="${color}" />`;
  }
  return "";
}

export interface PlainFaceOptions {
  size?: number;
  /** The badge for the mood in force (`avatars/mood.ts::moodBadge`). */
  badge?: FaceBadge;
  /** The accent the ring and the dot are drawn in. */
  accent?: string;
  /** The accessible name. The agent's own, where the caller knows it. */
  label?: string;
}

/** Nothing a caller passes reaches an attribute un-stripped. Labels come from profiles and site files. */
function plainText(value: string): string {
  return value.replace(/[<>&"']/g, "").slice(0, 80);
}

/**
 * A CHOSEN PICTURE, SHOWN ROUND (`avatars/choice.ts`'s `{ kind: "image" }`).
 *
 * Clipped to a circle by a `<clipPath>` rather than by `border-radius`, so the one string works in a
 * shadow root with no stylesheet, in the app's own document, and as `innerHTML` on somebody else's
 * page — the three places this has to be the same face.
 *
 * `dataUrl` IS THE ONLY UNTRUSTED VALUE HERE, and it has already been through
 * `imageDataUrlProblem`: a `data:image/(png|jpeg|webp);base64,` with a base64 body and nothing else,
 * which is why it can go into a quoted attribute. Anything that failed that check never became an
 * `AvatarChoice`, so it never reaches this function.
 */
export function imageFaceSvg(dataUrl: string, options: PlainFaceOptions = {}): string {
  const size = options.size ?? 20;
  const label = plainText(options.label ?? MINI_NAME);
  // Unique per call: two faces on one page sharing a clip id is one circle and one square.
  const id = `f${Math.random().toString(36).slice(2, 9)}`;
  return (
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" ` +
    `role="img" aria-label="${label}">` +
    `<defs><clipPath id="${id}"><circle cx="12" cy="12" r="11" /></clipPath></defs>` +
    `<image href="${dataUrl}" x="1" y="1" width="22" height="22" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})" />` +
    badgeMarkup(options.badge ?? "none", options.accent ?? FACE_ACCENT) +
    `</svg>`
  );
}

/**
 * THE STANDARD CHAT BUBBLE (`{ kind: "icon" }`) — Tabler's `message-2`, outline set.
 *
 * The `d` attributes are COPIED VERBATIM from `@tabler/icons/icons/outline/message-2.svg`, which is
 * the house rule (CLAUDE.md: path data typed from memory renders as nothing). They are the same three
 * paths `components/TablerIcon.vue` already carries under that name, and a test compares the two.
 *
 * `currentColor` and not a hex: the bubble is furniture, it takes the ink of whatever it is sitting
 * on, and that is what lets it read in a dark sidebar and in a light widget on a stranger's page
 * with nobody configuring anything.
 */
export const CHAT_ICON_PATHS =
  '<path d="M8 9h8" /><path d="M8 13h6" /><path d="M9 18h-3a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-3l-3 3l-3 -3" />';

export function iconFaceSvg(options: PlainFaceOptions = {}): string {
  const size = options.size ?? 20;
  const label = plainText(options.label ?? MINI_NAME);
  return (
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" ` +
    `stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg" ` +
    `role="img" aria-label="${label}">` +
    CHAT_ICON_PATHS +
    badgeMarkup(options.badge ?? "none", options.accent ?? FACE_ACCENT) +
    `</svg>`
  );
}
