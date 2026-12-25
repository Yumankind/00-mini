/**
 * THE SIXTEEN MOODS AND THE FOURTEEN MOTIONS, DRAWN IN EIGHT PIXELS SQUARE (2026-09-12).
 *
 * ── THE IDIOM, WHICH IS THE MARK'S OWN ────────────────────────────────────────────────────────
 *
 * The 00 face is not a silhouette. It is FEATURES ON A DARK SCREEN:
 *
 *     ........      rows 1–2 are the eyes: each one a lit cell with two lit cells under it,
 *     ..#..#..      left at columns 1·2·3, right at columns 4·5·6
 *     .#.##.#.
 *     ........      rows 3–4 are the gap, and they are where a tilted face borrows a row
 *     ........
 *     .#....#.      rows 5–6 are the mouth: a lit segment, here curved up into a smile
 *     ..####..
 *     ........      rows 0 and 7 are OUTSIDE the face — brows, a "!", a travelling dot, a z
 *
 * Every drawing below stays inside that grammar, and the rules that follow from it are the ones the
 * test enforces:
 *
 *   · **An eye is one or two lit cells.** Never a block, except `wide`, where both eyes are 2 × 2 and
 *     that IS the motion.
 *   · **A mouth is a lit run in rows 5–6.** Up at the ends is a smile, down at the ends is a frown,
 *     two cells is a small "o", six is a grin.
 *   · **A brow is a single cell in row 0**, above its eye. Outer-high is angry, inner-high is sad,
 *     one alone is quizzical.
 *   · **Rows 0 and 7 carry everything that is not the face** — the alert column, the notification
 *     corner, the orbiting dot, the comet's tail, the sleeper's z.
 *   · **THE MARK NEVER FULLY DISAPPEARS.** Two eyes and a mouth survive every entry, so an agent
 *     wearing a mood is still recognisably the same agent. Three entries are exempt and say so:
 *     `thinking`, which is the Mac client's phosphor noise and has been for months, and `egg` and
 *     `hexagon`, which are SILHOUETTE motions — the shape changing is the whole animation.
 *
 * ── WHAT A RENDERER DOES WITH IT ──────────────────────────────────────────────────────────────
 *
 * `moodClip(mood)` answers with a clip: frames, each with a duration, and a loop flag. The rule for
 * WHICH clip is `mood.ts`'s and the same one the bloub engine follows — **the expression is worn only
 * while the motion is `idle`** — so a mood is one lookup and never a blend.
 *
 * The player is `setTimeout` per frame and not `requestAnimationFrame`: a frame here is 100–900 ms,
 * an rAF loop would wake sixty times a second to draw the same eight rows, and a background tab
 * would keep a timer alive for a face nobody can see. `prefers-reduced-motion` shows frame zero and
 * stops, which is why every clip's FIRST frame is the one that reads on its own.
 *
 * ── WHERE IT LIVES ────────────────────────────────────────────────────────────────────────────
 *
 * In the app, imported directly. In the embed it is `m/faces.js`, fetched on the first non-idle mood
 * (`panel/avatar-seam.ts`) — `e.js` keeps the mark's three frames and the blink it has always had,
 * and thirty entries of eight rows are not something every page load of every site should pay for.
 */

import { noiseFrame } from "./pixel.js";
import type { Expression, Mood, Motion } from "./mood.js";

/** One picture: eight rows of eight, `#` lit, and how long it stays. */
export interface PixelFrame {
  rows: string[];
  ms: number;
}

export interface PixelClip {
  frames: PixelFrame[];
  /** False = play once and hold the last frame. True = round again. */
  loop: boolean;
  /**
   * The one clip that is generated rather than drawn: `thinking` is the Mac client's shimmer, a fresh
   * random grid every 100 ms. The `frames` below are three seeded stills of it, so the table is
   * complete, the reduced-motion path has a picture, and a test can read it — but a player that can
   * roll dice should roll them.
   */
  noise?: boolean;
}

/** Shorthand: eight rows and a duration. */
const f = (ms: number, ...rows: string[]): PixelFrame => ({ rows, ms });

// ── The sixteen expressions ───────────────────────────────────────────────────────────────────────

/**
 * Worn while the motion is `idle`. Most are a single held frame — a mood is a pose, not a dance — and
 * the four that move do so because holding them still would read as a frozen face: the neutral one
 * blinks (it is the resting face, and the mark has always blinked), fright trembles, laughter shakes,
 * and shyness looks away and back.
 */
export const EXPRESSION_CLIPS: Record<Expression, PixelClip> = {
  /** The mark itself, blinking. Frame zero IS `IDLE_00`, which is what reduced motion holds. */
  neutre: {
    loop: true,
    frames: [
      f(3400, "........", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
      f(120, "........", "........", ".##..##.", "........", "........", ".#....#.", "..####..", "........"),
    ],
  },
  /** Eyes up, mouth a flat bar: listening, not yet reacting. */
  attentif: {
    loop: false,
    frames: [f(0, "........", "..#..#..", ".#.##.#.", "........", "........", "........", "..####..", "........")],
  },
  /** Both eyes 2 × 2 and the mouth a small "o". */
  surpris: {
    loop: false,
    frames: [f(0, "........", ".##..##.", ".##..##.", "........", "........", "...##...", "...##...", "........")],
  },
  /** Brows up in row 0, eyes wide, the smile still there. */
  excite: {
    loop: false,
    frames: [f(0, "..#..#..", ".##..##.", ".##..##.", "........", "........", ".#....#.", "..####..", "........")],
  },
  /** The mark's own eyes over an open grin, never wider than the eyes. */
  heureux: {
    loop: false,
    frames: [f(0, "........", "..#..#..", ".#.##.#.", "........", "........", ".######.", "..####..", "........")],
  },
  /** Eyes squeezed shut, mouth wide open, and the whole thing shakes. */
  hilare: {
    loop: true,
    frames: [
      f(180, "........", "........", ".##..##.", "........", ".######.", "..####..", "........", "........"),
      f(180, "........", "........", ".##..##.", "........", "........", ".######.", "..####..", "........"),
    ],
  },
  /** Brows outer-high, converging down on the centre, over a frown. */
  colere: {
    loop: false,
    frames: [f(0, ".#....#.", "..#..#..", ".#.##.#.", "........", "........", "..####..", ".#....#.", "........")],
  },
  /** The mirror: brows inner-high, and the same frown. */
  triste: {
    loop: false,
    frames: [f(0, "...##...", "..#..#..", ".#.##.#.", "........", "........", "..####..", ".#....#.", "........")],
  },
  /** Eyes wide, mouth a two-row "O", and it trembles. */
  effraye: {
    loop: true,
    frames: [
      f(150, "........", ".##..##.", ".##..##.", "........", "........", "..####..", "..####..", "........"),
      f(150, "........", "..##.##.", "..##.##.", "........", "........", "...####.", "...####.", "........"),
    ],
  },
  /** One eye a slit, the other open; the mouth flat. */
  mefiant: {
    loop: false,
    frames: [f(0, "........", ".....#..", ".##.#.#.", "........", "........", "........", "..####..", "........")],
  },
  /** Mismatched eyes and a crooked mouth. */
  confus: {
    loop: false,
    frames: [f(0, "........", "..#.....", ".#.#.##.", "........", "........", "....##..", "..##....", "........")],
  },
  /** One brow raised over the right eye — the quizzical tilt, in one cell. */
  curieux: {
    loop: false,
    frames: [f(0, "....#...", "..#..#..", ".#.##.#.", "........", "........", "........", "...##...", "........")],
  },
  /** Chin up: eyes closed in an arc, the smile pushed a row lower. */
  fier: {
    loop: false,
    frames: [f(0, "........", "........", ".##..##.", "........", "........", "........", ".#....#.", "..####..")],
  },
  /** Small eyes cast down, a tiny mouth, and two cells of blush at the edges. */
  timide: {
    loop: true,
    frames: [
      f(2200, "........", "........", "..#..#..", "........", "........", "#......#", "...##...", "........"),
      f(700, "........", "........", "...#..#.", "........", "........", "#......#", "...##...", "........"),
    ],
  },
  /** Both pupils slid to one side; the mouth a flat bar. */
  blase: {
    loop: false,
    frames: [f(0, "........", "........", ".#...#..", "........", "........", "........", "..####..", "........")],
  },
  /** Lids down over the pupils, mouth small. */
  somnolent: {
    loop: false,
    frames: [f(0, "........", ".##..##.", "..#..#..", "........", "........", "........", "...##...", "........")],
  },
};

// ── The fourteen motions ──────────────────────────────────────────────────────────────────────────

/**
 * Three seeded stills of the shimmer, so `thinking` has real frames in the table.
 *
 * A LINEAR CONGRUENTIAL GENERATOR AND NOT `Math.random`, for the reason `AvatarGallery.vue` already
 * gives: a module-load call to `Math.random` would make the table a different table on every import,
 * and a test could then only assert its shape. These three are the same three for ever.
 */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

const NOISE_STILLS = [11, 977, 4242].map((seed) => noiseFrame(0.6, seeded(seed)));

export const MOTION_CLIPS: Record<Motion, PixelClip> = {
  /** The resting loop. The expression rides on top of this one, so this is what nobody sees. */
  idle: EXPRESSION_CLIPS.neutre,

  /**
   * The Mac client's busy shimmer, verbatim in rhythm: a fresh grid at 60 % density every 100 ms.
   * The one motion that lets the mark go, because it has been that way since the first 00 face and
   * changing it here would make two products disagree about what "working" looks like.
   */
  thinking: {
    loop: true,
    noise: true,
    frames: NOISE_STILLS.map((rows) => ({ rows, ms: 100 })),
  },

  /** One eye closes and opens. The other never moves — that is what makes it a wink. */
  wink: {
    loop: false,
    frames: [
      f(260, "........", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
      f(320, "........", "..#.....", ".#.#.##.", "........", "........", ".#....#.", "..####..", "........"),
      f(240, "........", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
    ],
  },

  /** Both eyes to 2 × 2 and back: the double-take. */
  wide: {
    loop: false,
    frames: [
      f(140, "........", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
      f(620, "........", ".##..##.", ".##..##.", "........", "........", "...##...", "...##...", "........"),
      f(200, "........", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
    ],
  },

  /** A lit column above the face, flashing. The mark keeps its smile: this is a notice, not a fault. */
  alert: {
    loop: true,
    frames: [
      f(420, "...##...", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
      f(300, "........", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
    ],
  },

  /** One corner cell, blinking. The quietest thing this grid can say. */
  notify: {
    loop: true,
    frames: [
      f(620, ".......#", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
      f(520, "........", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
    ],
  },

  /** The same column, faster, over an open mouth: alert's louder sibling. */
  exclaim: {
    loop: true,
    frames: [
      f(220, "...##...", ".##..##.", ".##..##.", "........", "........", "...##...", "...##...", "........"),
      f(180, "........", ".##..##.", ".##..##.", "........", "........", "...##...", "...##...", "........"),
    ],
  },

  /** Lids down, a z above, and the face dims cell by cell before coming back. */
  sleep: {
    loop: true,
    frames: [
      f(900, "......#.", "........", ".##..##.", "........", "........", "........", "...##...", "........"),
      f(900, ".......#", "........", ".#....#.", "........", "........", "........", "...##...", "........"),
      f(900, "........", "........", ".#....#.", "........", "........", "........", "....#...", "........"),
    ],
  },

  /**
   * A SILHOUETTE MOTION, and the first of the two entries exempt from the mark rule: the lit block IS
   * the animation, and a pair of eyes drawn on it would be a different drawing wearing an egg.
   */
  egg: {
    loop: true,
    frames: [
      f(700, "...##...", "..####..", ".######.", ".######.", ".######.", ".######.", "..####..", "........"),
      f(700, "........", "..####..", ".######.", ".######.", ".######.", ".######.", ".######.", "..####.."),
    ],
  },

  /** The second silhouette: six sides, turning. */
  hexagon: {
    loop: true,
    frames: [
      f(700, "........", "..####..", ".######.", "########", "########", ".######.", "..####..", "........"),
      f(700, "........", "...##...", ".######.", "########", "########", "########", ".######.", "...##..."),
    ],
  },

  /** A lit cell bouncing along the row under the face. */
  play: {
    loop: true,
    frames: [
      f(180, "........", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", ".#......"),
      f(180, "........", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "...#...."),
      f(180, "........", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", ".....#.."),
      f(180, "........", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "...#...."),
    ],
  },

  /** The same cell, all the way round the outside. Eight stops, one per side and corner. */
  orbit: {
    loop: true,
    frames: [
      f(140, ".#......", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
      f(140, "......#.", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
      f(140, "........", "..#..#..", ".#.##.#.", ".......#", "........", ".#....#.", "..####..", "........"),
      f(140, "........", "..#..#..", ".#.##.#.", "........", ".......#", ".#....#.", "..####..", "........"),
      f(140, "........", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "......#."),
      f(140, "........", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", ".#......"),
      f(140, "........", "..#..#..", ".#.##.#.", "........", "#.......", ".#....#.", "..####..", "........"),
      f(140, "........", "..#..#..", ".#.##.#.", "#.......", "........", ".#....#.", "..####..", "........"),
    ],
  },

  /** Four cells leaving the face, outward, and gone. Played once. */
  burst: {
    loop: false,
    frames: [
      f(120, "...##...", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "...##..."),
      f(140, ".#....#.", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", ".#....#."),
      f(160, "#......#", "..#..#..", ".#.##.#.", "#......#", "#......#", ".#....#.", "..####..", "#......#"),
      f(240, "........", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
    ],
  },

  /** A head and a tail, sweeping the row above the face. */
  comet: {
    loop: true,
    frames: [
      f(120, "##......", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
      f(120, ".##.....", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
      f(120, "..##....", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
      f(120, "...##...", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
      f(120, "....##..", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
      f(120, ".....##.", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
      f(120, "......##", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
      f(360, "........", "..#..#..", ".#.##.#.", "........", "........", ".#....#.", "..####..", "........"),
    ],
  },
};

/** The three entries the mark rule does not apply to, named so the test reads as a rule and not a list. */
export const SILHOUETTE_MOTIONS: readonly Motion[] = ["egg", "hexagon"];
export const NOISE_MOTIONS: readonly Motion[] = ["thinking"];

// ── Reading one ───────────────────────────────────────────────────────────────────────────────────

/**
 * The clip a mood plays.
 *
 * The engine's own rule, and `mood.ts` says it at length: the EXPRESSION is worn only while the
 * motion is `idle`. Everything else is the motion's own animation, which is why fourteen of the
 * thirty entries never carry a mood — a face mid-orbit is doing something, not feeling something.
 */
export function moodClip(mood: Mood): PixelClip {
  return mood.motion === "idle" ? EXPRESSION_CLIPS[mood.expression] ?? EXPRESSION_CLIPS.neutre : MOTION_CLIPS[mood.motion];
}

/**
 * The cells to draw at step `n` of a clip, and how long to hold them.
 *
 * `n` counts frames played, not time, and it is taken modulo the clip for a loop and clamped for a
 * one-shot — so a caller keeps one integer and never has to know which kind it is holding. The
 * `noise` clip answers with a fresh roll when it is given a source of randomness and with its seeded
 * still when it is not, which is what makes the reduced-motion path and a test deterministic.
 */
export function moodFrameAt(mood: Mood, step: number, random?: () => number): PixelFrame {
  const clip = moodClip(mood);
  const count = clip.frames.length;
  if (count === 0) return { rows: EXPRESSION_CLIPS.neutre.frames[0].rows, ms: 0 };
  const n = Math.max(0, Math.trunc(Number.isFinite(step) ? step : 0));
  const at = clip.loop ? n % count : Math.min(n, count - 1);
  const frame = clip.frames[at];
  if (clip.noise && random) return { rows: noiseFrame(0.6, random), ms: frame.ms };
  return frame;
}

/** Does this clip have anywhere to go after its first frame? Reduced motion asks; so does a still. */
export function moodAnimates(mood: Mood): boolean {
  const clip = moodClip(mood);
  return clip.frames.length > 1 || clip.noise === true;
}

/**
 * The lookup `mini/brand.ts` is handed when `m/faces.js` lands — cells and duration for a mood at a
 * step, with nothing of this module's types crossing over. `brand.ts` imports nothing at runtime and
 * this is how it stays that way.
 */
export function moodFrameLookup(
  mood: { expression: string; motion: string },
  step: number,
): { cells: string[]; ms: number; frames: number; loop: boolean } {
  const asked = mood as Mood;
  const clip = moodClip(asked);
  const frame = moodFrameAt(asked, step);
  return { cells: frame.rows, ms: frame.ms, frames: clip.frames.length, loop: clip.loop };
}
