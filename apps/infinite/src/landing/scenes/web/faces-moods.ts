/**
 * WHAT THE SIX FACES ARE WEARING, AT ANY POINT OF THE SCENE'S TURN — the pure half of scene 5.
 *
 * It is a module and not six lines inside `Faces.vue` for one reason: the scene mounts the PRODUCT'S
 * OWN RENDERERS now (`PixelFace`, `BloubAvatar`), and a renderer is a thing a test cannot read the
 * inside of. What a test CAN hold is the schedule — which face wears which mood, when, and that the
 * five bodies are five different shapes in five colours somebody can actually see. So the schedule is
 * here, pure, and `Faces.vue` is six mounts and a stylesheet.
 *
 * ── THE MOODS ARE THE PRODUCT'S, NOT A LIST TYPED FOR AN ADVERTISEMENT ────────────────────────
 *
 * The mark's three beats are `moodReducer`'s ANSWERS, not moods picked to look nice: the landing
 * plays *the person is typing* → *a lead went out* → *the run ended well*, hands each to the reducer
 * every surface in the product drives faces through (`avatars/mood.ts`), and draws what comes back —
 * `curieux`, a `wink`, `heureux`. If the reducer's table ever changes its mind about what a finished
 * run looks like, this row changes with it, because there is no second opinion here to drift.
 *
 * The five bloubs wear REST EXPRESSIONS out of the same sixteen-word vocabulary, `motion: "idle"`
 * throughout — which is the vocabulary's own rule (`mood.ts`: the expression is worn only while the
 * motion is idle), and not a shortcut. A face mid-orbit is not wearing a mood, it is doing a thing.
 *
 * ── THE COLOURS ARE THE PUBLISHED CONTRAST-SAFE SET ───────────────────────────────────────────
 *
 * `VISITOR_COLORS` is the six of the eighteen that clear 3 : 1 against the surface in BOTH themes
 *, and it is imported rather than
 * copied because `lib/visitor.ts` is in this chunk already — scene 2 calls `visitorIdentity` for the
 * stranger in the owner's sidebar. Borrowing a list that is already here costs nothing and cannot
 * drift; the shapes below are written out instead, for the reason scene 2 gives about the engine.
 *
 * NOTHING HERE IMPORTS A RENDERER, and in particular not `bloub/engine`: `mood.ts` imports nothing at
 * all, `choice.ts` imports only `pixel.ts` and `mood.ts` (its own header says so), and the landing
 * has a 60 KB gz budget that one vendored engine would eat a third of.
 */
import type { AvatarBloubShape } from "../../../avatars/choice.js";
import { initialMoodState, moodReducer, type Expression, type Mood, type MoodEventType } from "../../../avatars/mood.js";
import { VISITOR_COLORS } from "../../../lib/visitor.js";
import { at } from "./timing.js";

/** The mark, then five creatures. The scene's markup and this module count the same way. */
export const FACE_COUNT = 6;

/** About this many CSS pixels at hero size — what the renderers size their hairlines against. */
export const FACE_PX = 56;

/**
 * FIVE OF THE EIGHT BODIES, and five that cannot be mistaken for one another at 56 px: a ball, a
 * rounded square, a lozenge, a wedge and a lump. Written out rather than sliced off
 * `AVATAR_BLOUB_SHAPES` because a slice of a list somebody may reorder is a row that silently
 * changes, and because the list is imported here as a TYPE ONLY — a runtime import of `choice.ts`
 * would put the five pixel drawings and the sixteen words in the landing's chunk to spell five
 * strings. `landing-web-scenes.test.ts` pins these five against `AVATAR_BLOUB_SHAPES` instead.
 */
export const FACE_SHAPES: readonly AvatarBloubShape[] = ["circle", "squircle", "capsule", "triangle", "cloud"];

/**
 * FIVE OF THE SIX THAT PASS CONTRAST IN BOTH THEMES.
 *
 * The one left out is `#f0555f`, this app's coral — which is the Websites half's OWN `--half-accent`
 * in the light theme, so a face wearing it would read as a piece of the page's furniture rather than
 * as somebody's chosen colour. Everything else about the list, including its order, is
 * `lib/visitor.ts`'s.
 */
export const HALF_ACCENT_CORAL = "#f0555f";
export const FACE_COLORS: readonly string[] = VISITOR_COLORS.filter((color) => color !== HALF_ACCENT_CORAL);

/**
 * THE MARK'S THREE BEATS, AS THINGS THAT HAPPEN rather than as faces to wear. The reducer turns them
 * into `curieux` → a `wink` → `heureux`, which is exactly the arc a person sees on their own site:
 * the agent notices them, a lead goes out, the run lands well.
 */
const PIXEL_BEATS: readonly MoodEventType[] = ["typing", "lead-sent", "run-finished"];

/** Resolved once, at module load — the reducer is pure, so this is a table and not a subscription. */
export const PIXEL_MOODS: readonly Mood[] = PIXEL_BEATS.map(
  (type) => moodReducer(initialMoodState(0), { type, atMs: 0 }).mood,
);

/**
 * ONE ROW OF THREE EXPRESSIONS PER BLOUB, and no two rows alike — the point of the scene is that a
 * face has moods, so six faces all arriving at `heureux` together would be one mood shown six times.
 */
const BLOUB_BEATS: readonly (readonly Expression[])[] = [
  ["curieux", "heureux", "surpris"],
  ["attentif", "hilare", "mefiant"],
  ["fier", "timide", "excite"],
  ["blase", "surpris", "heureux"],
  ["confus", "attentif", "hilare"],
];

/**
 * THREE TURNOVERS ACROSS THE SCENE'S FOUR SECONDS — so every face walks its own three moods once,
 * in order, at a pace a reader can follow. The drawn version turned over four times into a list of
 * four; three into three is the same rhythm and it ENDS somewhere, which is what the reduced-motion
 * still needs.
 */
const BEATS = 3;

/**
 * …AND A THIRD OF A BEAT OF STAGGER PER FACE, so the row is alive rather than a metronome. Six faces
 * turning over together is one event; six turning over 0.37 of a beat apart is a row of faces
 * reacting to their own conversations, which is what the caption claims.
 */
const STAGGER = 0.37;

/**
 * WHAT FACE `i` IS WEARING AT `progress`. Slot 0 is the mark; 1 … 5 are the bloubs, in the order
 * `FACE_SHAPES` lists them.
 *
 * Pure, total and clamped at both ends — `at()` handles a non-finite progress and both ends of the
 * range, and every index below is a modulo, so a caller asking for slot 40 gets a face rather than
 * `undefined`. That matters because this is read by TWO drivers (the hero's clock and the story
 * band's scroll) and one of them lands on the ends constantly.
 */
export function faceMoodAt(i: number, progress: number): Mood {
  const slot = Math.max(0, Math.trunc(Number.isFinite(i) ? i : 0));
  /**
   * The ramp is held a hair under 1 so the LAST beat runs to the end of the scene. Without it
   * `progress: 1` is the first instant of a fourth beat that has no time to be seen — which is
   * nothing at all in the reel, and the whole picture under `prefers-reduced-motion`, where the
   * scene draws exactly that frame and then stops.
   */
  const ramp = Math.min(at(progress, 0, 1), 1 - Number.EPSILON);
  const turn = Math.floor(ramp * BEATS + slot * STAGGER);
  if (slot === 0) return PIXEL_MOODS[turn % PIXEL_MOODS.length]!;
  const row = BLOUB_BEATS[(slot - 1) % BLOUB_BEATS.length]!;
  return { expression: row[turn % row.length]!, motion: "idle" };
}
