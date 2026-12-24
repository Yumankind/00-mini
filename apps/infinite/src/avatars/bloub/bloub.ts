/**
 * THE WRAPPER'S VOCABULARY — how 00 asks the bloub engine for a face.
 *
 * `engine/` is vendored and speaks its author's language: shape and expression ids are French
 * (`cercle`, `galet`, `effraye`), the states are a catalogue of fourteen measured animations, and
 * there is no such thing as "busy". This app speaks four states (`FaceState` in `../pixel.ts`) and
 * English shape names, and it has six brand colours of its own. This module is the whole of the
 * translation, and it is a pure one — no Vue, no DOM — so the mapping is testable as data rather
 * than by screenshotting a component.
 *
 * THE RESOLVERS ALL FALL BACK RATHER THAN THROW. A shape id reaches this file from a profile, a
 * catalogue row or a prop, and none of those is validated; an unknown one has to produce the circle
 * in ink, never an exception and never an invisible avatar. That is the same rule `shapePath()` in
 * `../shapes.ts` already follows for the other SVG family.
 */
import {
  COLOR_BY_ID,
  DEFAULT_EXPRESSION,
  DEFAULT_SHAPE,
  EXPRESSION_BY_ID,
  SHAPE_BY_ID,
  STATE_BY_ID,
  TURN,
  lookTarget,
  type Aim,
  type ExpressionId,
  type Look,
  type ShapeId,
  type StateId
} from "./engine/index.js";
import type { FaceState } from "../pixel.js";

// ── The eight shapes ──────────────────────────────────────────────────────────────────────────────

/**
 * The customiser's eight bodies, under the names a reader of this repo would use. Upstream's ids are
 * French and stay French inside `engine/` — translating them there would have been the one edit that
 * makes a future `diff -r` against the clone unreadable.
 */
export type BloubShapeName =
  | "circle"
  | "pebble"
  | "squircle"
  | "capsule"
  | "triangle"
  | "hexagon"
  | "cloud"
  | "droplet";

export const BLOUB_SHAPES: readonly BloubShapeName[] = [
  "circle",
  "pebble",
  "squircle",
  "capsule",
  "triangle",
  "hexagon",
  "cloud",
  "droplet"
];

const SHAPE_ID_BY_NAME: Record<BloubShapeName, ShapeId> = {
  circle: "cercle",
  pebble: "galet",
  squircle: "squircle",
  capsule: "capsule",
  triangle: "triangle",
  hexagon: "hexagone",
  cloud: "nuage",
  droplet: "goutte"
};

/** The other direction, for a caption that has only the engine's id to go on. */
export const BLOUB_SHAPE_NAME_BY_ID = Object.fromEntries(
  Object.entries(SHAPE_ID_BY_NAME).map(([name, id]) => [id, name as BloubShapeName])
) as Record<ShapeId, BloubShapeName>;

/**
 * Either spelling in, an engine id out. Both are accepted because the catalogue row carries the
 * English one and a value relayed from upstream (a URL, a stored profile) carries the French one,
 * and refusing either would be a distinction nobody outside this file can see.
 */
export function resolveBloubShape(shape: string | undefined): ShapeId {
  if (!shape) return DEFAULT_SHAPE as ShapeId;
  const named = SHAPE_ID_BY_NAME[shape as BloubShapeName];
  if (named) return named;
  return SHAPE_BY_ID.has(shape) ? (shape as ShapeId) : (DEFAULT_SHAPE as ShapeId);
}

// ── The sixteen rest expressions ──────────────────────────────────────────────────────────────────

/**
 * English labels for the sixteen. Upstream keeps labels out of `src/bot/` on purpose — its own i18n
 * layer resolves them from an id per expression — so the table lives HERE instead, which keeps the
 * vendored folder exactly as it was found. Ours is a plain map and not a `t()` call: these are the
 * sixteen words upstream's own English interface uses, quoted rather than authored (below).
 *
 * The words are HIS, read off bloub.vercel.app's own English interface rather than translated afresh:
 * `effraye` is "scared" and not "frightened", `mefiant` is "suspicious" and not "wary", `blase` is
 * "unimpressed" and not "bored". Somebody comparing the two pages side by side should be reading the
 * same sixteen words.
 */
export const BLOUB_EXPRESSION_LABELS: Record<ExpressionId, string> = {
  neutre: "neutral",
  attentif: "attentive",
  surpris: "surprised",
  excite: "excited",
  heureux: "happy",
  hilare: "laughing",
  colere: "angry",
  triste: "sad",
  effraye: "scared",
  mefiant: "suspicious",
  confus: "confused",
  curieux: "curious",
  fier: "proud",
  timide: "shy",
  blase: "unimpressed",
  somnolent: "sleepy"
};

const EXPRESSION_ID_BY_LABEL = Object.fromEntries(
  Object.entries(BLOUB_EXPRESSION_LABELS).map(([id, label]) => [label, id as ExpressionId])
) as Record<string, ExpressionId>;

/** Either spelling in, an engine id out — same rule as the shapes. */
export function resolveBloubExpression(expression: string | undefined): ExpressionId {
  if (!expression) return DEFAULT_EXPRESSION as ExpressionId;
  const labelled = EXPRESSION_ID_BY_LABEL[expression];
  if (labelled) return labelled;
  return EXPRESSION_BY_ID.has(expression) ? (expression as ExpressionId) : (DEFAULT_EXPRESSION as ExpressionId);
}

// ── The colours ───────────────────────────────────────────────────────────────────────────────────

/**
 * English names for upstream's twelve. The eighteen-colour list the catalogue and the gallery draw —
 * these twelve plus this app's six accents — is assembled in `../catalog.ts`, where `AVATAR_COLORS`
 * already lives. That direction is deliberate and load-bearing: this module must not import the
 * catalogue, or the two would form an import cycle whose `const`s initialise in whichever order the
 * entry point happens to reach them, which is a `ReferenceError` that only shows up in a build.
 */
export const BLOUB_COLOR_NAMES: Record<string, string> = {
  encre: "Ink",
  brun: "Brown",
  rouge: "Red",
  orange: "Orange",
  ambre: "Amber",
  vert: "Green",
  turquoise: "Turquoise",
  bleu: "Blue",
  violet: "Violet",
  rose: "Pink",
  gris: "Grey",
  creme: "Cream"
};

/** Upstream's own default, and this module's answer when it is handed something it cannot read. */
export const BLOUB_INK = COLOR_BY_ID.get("encre")?.hex ?? "#0a0a0c";

/**
 * A bloub colour id or a plain hex in; a hex out. The component fills an SVG with the result, so it
 * has to be something a browser paints — an unknown id becomes the ink the original ships with
 * rather than `undefined`, which paints black anyway but only by accident.
 *
 * This app's own six accents arrive as hex (that is what a catalogue row carries), so there is no
 * `00-mint` branch here and no reason for this file to know the token names.
 */
export function resolveBloubColor(color: string | undefined): string {
  if (!color) return BLOUB_INK;
  if (color.startsWith("#")) return color;
  return COLOR_BY_ID.get(color)?.hex ?? BLOUB_INK;
}

// ── The four states this app has, on the fifteen the engine has ───────────────────────────────────

/**
 * THE MAPPING, AND WHY THESE FOUR.
 *
 * The engine's catalogue is not a set of statuses; it is fourteen measured animations plus one
 * interface transition. Two of them are a status in everything but name, and the other two of ours
 * are a MOOD rather than an animation — which is exactly what the sixteen rest expressions are for.
 * So the mapping uses both halves of upstream's system:
 *
 * - `idle`  → `idle`. The one state that carries both `baseBody` and `baseFace`, so the chosen shape
 *             and the chosen expression are both honoured, and the pointer moves the eyes.
 * - `busy`  → `orbit`. The measured ring animation: it loops for as long as you leave it there, it
 *             reads at 22 px in a launcher pill, and it says "something is going on inside" without
 *             a spinner. It has no face (`baseFace: false`), so the gaze is released while it plays —
 *             upstream's own rule, and the right one: a bot mid-orbit is not looking at you.
 * - `think` → `idle` wearing `curieux`. Not a separate animation: the head tilts (roll −15°), one eye
 *             narrows, and it reads as attention rather than as work. `thinking` (the three pulsing
 *             dots) was the other candidate and is one line away, but it throws the face, the chosen
 *             shape and the gaze away for a row of dots — too much lost for a state that means "it is
 *             listening to you".
 * - `error` → `idle` wearing `triste`. The mirrored downward tilts read as sorry at any size, and the
 *             face survives, which matters: an error still has to look at the person it happened to.
 *             `alert` (the travelling "!") is the louder alternative and stays available by id.
 *
 * The rest expression the caller chose only applies to `idle`: a face that keeps grinning through an
 * error is the bug this table exists to prevent.
 */
export interface BloubPose {
  state: StateId;
  expression: ExpressionId;
}

export const BLOUB_STATE_MAP: Record<FaceState, { state: StateId; expression?: ExpressionId }> = {
  idle: { state: "idle" },
  busy: { state: "orbit" },
  think: { state: "idle", expression: "curieux" },
  error: { state: "idle", expression: "triste" }
};

/**
 * An engine state id, if that is what this string is. `STATE_BY_ID` is keyed by the literal union, so
 * a value off a prop cannot be looked up in it without a cast — and the cast belongs here, once, with
 * the check beside it, rather than at each call site where it would eventually be written without one.
 */
export function asBloubState(id: string | undefined): StateId | null {
  return id && STATE_BY_ID.has(id as StateId) ? (id as StateId) : null;
}

export function bloubPoseFor(state: FaceState, rest: string | undefined): BloubPose {
  const mapped = BLOUB_STATE_MAP[state] ?? BLOUB_STATE_MAP.idle;
  return { state: mapped.state, expression: mapped.expression ?? resolveBloubExpression(rest) };
}

// ── Following the pointer ─────────────────────────────────────────────────────────────────────────

/**
 * UPSTREAM'S GAZE RULE, RE-CENTRED — the one number this app cannot take as it stands.
 *
 * `lookTarget` (`engine/gaze.ts`) is used exactly as written: the yaw and pitch amplitudes, the
 * absolute pitch that stops the eyes dropping on a mood change, the full turn spun off on arrival,
 * and the drift that survives when there is no pointer at all. All of it is measured or argued for
 * over there and none of it is re-decided here.
 *
 * What is re-decided is `TURN`: upstream's bot lives beside a settings panel and holds its head 26°
 * to the LEFT so it faces it, which makes the cursor swing the gaze inside `[-42°, -10°]` — never
 * straight at you. An avatar in a sidebar has no panel; it has a person. So the bias is added back,
 * which centres the range on the cursor and changes nothing else.
 *
 * Pure, and separate from the component, because the sign of `ny` is the kind of thing that is
 * obvious until it is upside down: screen y grows downwards and a positive pitch looks UP.
 */
export function pointerLook(aim: Aim): Look {
  const look = lookTarget(aim);
  return { ...look, yaw: look.yaw + TURN };
}
