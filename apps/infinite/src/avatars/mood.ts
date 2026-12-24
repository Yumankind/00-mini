/**
 * ONE EMOTION VOCABULARY FOR EVERY FACE — the sixteen moods, the fourteen motions, and the pure
 * reducer that decides which pair is showing.
 *
 * ── WHY ONE VOCABULARY AND NOT TWO ────────────────────────────────────────────────────────────
 *
 * The bloub engine already has a complete emotional alphabet: sixteen REST EXPRESSIONS (a mood worn
 * by a still face) and fourteen STATES (a measured animation). The pixel face had four words —
 * `idle`, `busy`, `think`, `error` — and two of those were a status rather than a feeling. Giving the
 * pixel family a second, parallel set of words would mean every caller choosing which vocabulary it
 * is speaking before it can say anything at all, and two tables to keep in step for ever.
 *
 * So there is ONE vocabulary and it is the engine's, ids verbatim, because they are already this
 * app's `AvatarExpression` union (`choice.ts`) and already what `bloub.ts` maps. A renderer that
 * cannot draw a particular mood degrades — it does not get its own word for it.
 *
 * ── WHAT A MOOD IS ────────────────────────────────────────────────────────────────────────────
 *
 *     Mood = { expression: one of sixteen, motion: one of fourteen }
 *
 * and the rule both renderers follow is the engine's own: **the expression is worn only while the
 * motion is `idle`**. `STATES[].baseFace` is true for exactly one state over there, and it is the same
 * reason here — a face mid-orbit is not wearing a mood, it is doing a thing. That is what keeps the
 * two families honest about the same pair without either one faking the other.
 *
 * ── THE REDUCER, AND WHY IT IS PURE ───────────────────────────────────────────────────────────
 *
 * Faces are driven from four places that share no framework: the app's stores (Vue refs), the embed's
 * panel (plain DOM), the journey's trigger evaluator, and a gallery page playing a demo. If the rules
 * about "error beats busy" and "sleep yields to anything" lived in any of them they would live in all
 * of them, slightly differently. `moodReducer(state, event)` is therefore a pure function over a plain
 * state object, tested as a table, and the four surfaces only ever hand it events and read `.mood`.
 *
 * TIME IS AN ARGUMENT, NEVER A CLOCK. Every event carries `atMs` and the decays are checked on a
 * `tick`, so the whole thing is testable without a timer and a surface can drive it from whatever
 * clock it already has.
 *
 * ── THE PRIORITIES, WHICH ARE THE WHOLE DESIGN ────────────────────────────────────────────────
 *
 * A face has one state and several things want it at once: a run is thinking while an owner's reply
 * lands while a trigger says wink. The ladder below is read as "an event applies when it ranks at
 * least as high as the hold in force, or when that hold has expired". `>=` and not `>`, so `thinking`
 * can become `play` can become `idle` as one run walks through its phases.
 *
 */

// ── The words ─────────────────────────────────────────────────────────────────────────────────────

/**
 * The sixteen rest expressions, ids verbatim from the vendored engine
 * (`bloub/engine/expressions.ts::ExpressionId`). `avatars-mood.test.ts` pins them against it.
 */
export const MOOD_EXPRESSIONS = [
  "neutre",
  "attentif",
  "surpris",
  "excite",
  "heureux",
  "hilare",
  "colere",
  "triste",
  "effraye",
  "mefiant",
  "confus",
  "curieux",
  "fier",
  "timide",
  "blase",
  "somnolent",
] as const;
export type Expression = (typeof MOOD_EXPRESSIONS)[number];

/**
 * The fourteen motions, ids verbatim from the engine's own `SEQUENCE` — which is `StateId` minus
 * `swirl`, because upstream marks that one "transition d'interface, pas une animation du catalogue".
 * A face never wears a transition as a mood, so it is not a word here either.
 */
export const MOOD_MOTIONS = [
  "idle",
  "thinking",
  "wink",
  "wide",
  "alert",
  "notify",
  "exclaim",
  "sleep",
  "egg",
  "hexagon",
  "play",
  "orbit",
  "burst",
  "comet",
] as const;
export type Motion = (typeof MOOD_MOTIONS)[number];

export interface Mood {
  expression: Expression;
  motion: Motion;
}

/** What a face wears when nothing has happened to it. */
export const RESTING_MOOD: Mood = { expression: "neutre", motion: "idle" };

export function isExpression(value: unknown): value is Expression {
  return (MOOD_EXPRESSIONS as readonly unknown[]).includes(value);
}

export function isMotion(value: unknown): value is Motion {
  return (MOOD_MOTIONS as readonly unknown[]).includes(value);
}

/** Two moods, compared by what they draw. */
export function sameMood(a: Mood, b: Mood): boolean {
  return a.expression === b.expression && a.motion === b.motion;
}

// ── The timings ───────────────────────────────────────────────────────────────────────────────────

/** The content beat at the end of an answer. Long enough to read as a reaction, short enough to pass. */
export const HAPPY_MS = 2_000;
/** Sorry for six seconds. An error is the one thing a person may look away from and come back to. */
export const ERROR_MS = 6_000;
/** A refusal: four seconds of "!", then back to work. */
export const BLOCKED_MS = 4_000;
/** The double-take when the panel opens on a waiting reply. */
export const WIDE_MS = 1_500;
/** One wink, and it is over. */
export const WINK_MS = 900;
/** Ninety seconds with nothing happening and the face sleeps. Any input wakes it. */
export const SLEEP_AFTER_MS = 90_000;
/** A trigger that names a mood and no duration holds it for this long. */
export const TRIGGER_MS = 3_000;
/** …and one that names a longer one is clamped here. A face stuck in a mood is a face that is broken. */
export const TRIGGER_MAX_MS = 60_000;

/** The expression the agent wears for the beat after it finishes answering. Upstream's "happy". */
export const CONTENT_EXPRESSION: Expression = "heureux";

// ── The ladder ────────────────────────────────────────────────────────────────────────────────────

export const MOOD_PRIORITY = {
  sleep: 0,
  base: 1,
  busy: 2,
  attention: 3,
  blocked: 4,
  error: 5,
  trigger: 6,
} as const;

export type MoodPriority = (typeof MOOD_PRIORITY)[keyof typeof MOOD_PRIORITY];

// ── The events ────────────────────────────────────────────────────────────────────────────────────

/**
 * Everything that can change a face, named for what HAPPENED rather than for what it should look
 * like. A surface reporting `"error"` must not also have to know that an error means `triste` — that
 * is the decision this module exists to hold, and the one a second surface would otherwise re-take.
 */
export type MoodEventType =
  /** A run started. */
  | "run-started"
  /** A tool is running inside that run. */
  | "tool-running"
  /** The answer has begun streaming. */
  | "answering"
  /** The run ended well. */
  | "run-finished"
  /** The run ended badly, or anything else went wrong. */
  | "error"
  /** The run was refused or blocked before it could start. */
  | "blocked"
  /** The person is writing. */
  | "typing"
  /** The person did something — a click, a key, an open. Wakes a sleeping face. */
  | "input"
  /** An owner's reply has arrived in the embed, or a visitor is waiting in the app. */
  | "notify"
  /** The panel (or the conversation) was opened, so whatever was waiting has been seen. */
  | "opened"
  /** A lead went out. */
  | "lead-sent"
  /** A journey rule named a mood outright. */
  | "trigger"
  /** The clock moved. The only event that expires a hold. */
  | "tick"
  /** Back to the resting face, forgetting every hold. */
  | "reset";

export interface MoodEvent {
  type: MoodEventType;
  /** The surface's own clock. `Date.now()` in a browser, a counter in a test. */
  atMs: number;
  /** `trigger` only — either half may be absent, and an absent one keeps what is showing. */
  expression?: Expression;
  motion?: Motion;
  /** `trigger` only. Clamped to `TRIGGER_MAX_MS`; absent means `TRIGGER_MS`. */
  forMs?: number;
}

// ── The state ─────────────────────────────────────────────────────────────────────────────────────

export interface MoodState {
  /** What to draw, right now. */
  mood: Mood;
  /** What to fall back to when every hold has expired. */
  base: Mood;
  /** When the hold in force runs out, or `null` for one that waits to be replaced (`notify`). */
  until: number | null;
  /** How hard the hold in force pushes back. */
  priority: number;
  /** The last moment anything happened. The ninety-second sleep is measured from it. */
  lastActivityMs: number;
}

export function initialMoodState(atMs = 0): MoodState {
  return { mood: { ...RESTING_MOOD }, base: { ...RESTING_MOOD }, until: null, priority: MOOD_PRIORITY.base, lastActivityMs: atMs };
}

/** A hold that has run out no longer outranks anything. */
function expired(state: MoodState, atMs: number): boolean {
  return state.until !== null && atMs >= state.until;
}

/** May an event of this rank take the face? */
function wins(state: MoodState, atMs: number, priority: number): boolean {
  return expired(state, atMs) || priority >= state.priority;
}

/** Back to the resting face, at base rank. */
function settle(state: MoodState, atMs: number): MoodState {
  return { ...state, mood: { ...state.base }, until: null, priority: MOOD_PRIORITY.base, lastActivityMs: state.lastActivityMs };
}

interface Hold {
  mood: Mood;
  priority: number;
  /** `null` holds until something replaces it — `notify` waits for the panel, `sleep` for a person. */
  forMs: number | null;
}

interface HoldSpec {
  motion: Motion;
  /** Absent = keep the resting expression, which is what every motion-only mood means. */
  expression?: Expression;
  priority: number;
  forMs: number | null;
}

/**
 * WHAT EACH EVENT ASKS THE FACE FOR — the whole of the behaviour, as one table.
 *
 * A table and not a switch because this IS the feature: every row is a product decision (what does a
 * refusal look like, how long is a smile) and a reader comparing two of them should be reading two
 * lines. The three events with no row are the ones that are not a mood at all — `tick` and `reset`,
 * which the reducer handles itself, and `input`, which is a person moving rather than a face
 * changing. `trigger` is separate below because it is the only one whose row comes from the event.
 */
const HOLDS: Partial<Record<MoodEventType, HoldSpec>> = {
  "run-started": { motion: "thinking", priority: MOOD_PRIORITY.busy, forMs: null },
  "tool-running": { motion: "play", priority: MOOD_PRIORITY.busy, forMs: null },
  // Streaming is the calm part of a run: the words are arriving and the face gets out of the way.
  answering: { motion: "idle", priority: MOOD_PRIORITY.busy, forMs: null },
  "run-finished": { motion: "idle", expression: CONTENT_EXPRESSION, priority: MOOD_PRIORITY.attention, forMs: HAPPY_MS },
  error: { motion: "idle", expression: "triste", priority: MOOD_PRIORITY.error, forMs: ERROR_MS },
  blocked: { motion: "alert", priority: MOOD_PRIORITY.blocked, forMs: BLOCKED_MS },
  typing: { motion: "idle", expression: "curieux", priority: MOOD_PRIORITY.busy, forMs: null },
  // `notify` is the one hold with no clock, because the thing it is about has not happened yet: a
  // reply is news until somebody reads it, and `opened` is what reads it.
  notify: { motion: "notify", priority: MOOD_PRIORITY.attention, forMs: null },
  opened: { motion: "wide", priority: MOOD_PRIORITY.attention, forMs: WIDE_MS },
  "lead-sent": { motion: "wink", priority: MOOD_PRIORITY.attention, forMs: WINK_MS },
};

/** What one event asks for, or `null` for the events that are not a mood at all. */
function holdFor(state: MoodState, event: MoodEvent): Hold | null {
  if (event.type === "trigger") {
    // The only row built from the EVENT: either half may be absent, and absent means "leave that
    // half alone", which is what lets a rule say *wink* without deciding what came before it.
    const mood: Mood = {
      expression: event.expression ?? state.mood.expression,
      motion: event.motion ?? state.mood.motion,
    };
    const forMs = event.forMs === undefined ? TRIGGER_MS : Math.max(0, Math.min(TRIGGER_MAX_MS, event.forMs));
    return { mood, priority: MOOD_PRIORITY.trigger, forMs };
  }
  const spec = HOLDS[event.type];
  if (!spec) return null;
  return {
    mood: { expression: spec.expression ?? state.base.expression, motion: spec.motion },
    priority: spec.priority,
    forMs: spec.forMs,
  };
}

/**
 * ONE EVENT, ONE NEW STATE. Never mutates, never reads a clock, never throws.
 *
 * `tick` does two jobs and only these two: it retires a hold that has run out, and — once the face is
 * back at base rank with nothing to say — it puts the agent to sleep after ninety idle seconds. Sleep
 * is stored at rank 0, which is what makes the next event of any kind at all wake it.
 */
export function moodReducer(state: MoodState, event: MoodEvent): MoodState {
  if (event.type === "reset") return initialMoodState(event.atMs);

  if (event.type === "tick") {
    let next = expired(state, event.atMs) ? settle(state, event.atMs) : state;
    // Asleep already, or something is holding the face: neither is a moment to fall asleep.
    if (next.priority <= MOOD_PRIORITY.base && next.mood.motion !== "sleep" && event.atMs - next.lastActivityMs >= SLEEP_AFTER_MS) {
      next = {
        ...next,
        mood: { expression: "somnolent", motion: "sleep" },
        until: null,
        priority: MOOD_PRIORITY.sleep,
      };
    }
    return next;
  }

  // Everything else is a thing that happened, so the sleep clock starts again whatever it decides.
  const woken: MoodState = { ...state, lastActivityMs: event.atMs };
  const hold = holdFor(woken, event);
  if (!hold) {
    // `input` on a sleeping face is the wake-up, and on any other face it is nothing but the clock.
    return woken.priority <= MOOD_PRIORITY.sleep || woken.mood.motion === "sleep" ? settle(woken, event.atMs) : woken;
  }
  if (!wins(woken, event.atMs, hold.priority)) return woken;
  return {
    ...woken,
    mood: hold.mood,
    until: hold.forMs === null ? null : event.atMs + hold.forMs,
    priority: hold.priority,
  };
}

/** The whole history in one call — what a test table and a replay both want. */
export function reduceMoods(events: readonly MoodEvent[], from = initialMoodState(0)): MoodState {
  return events.reduce(moodReducer, from);
}

// ── For the surfaces ──────────────────────────────────────────────────────────────────────────────

/**
 * Is this mood something a face has to keep moving for?
 *
 * The embed asks it to decide whether to fetch `m/faces.js`: the resting face and its blink are in
 * `e.js` already (the mark's three frames have been there since the first build), and everything else
 * — the fifteen other expressions and the thirteen other motions — is the lazy module's business.
 */
export function moodNeedsFrames(mood: Mood): boolean {
  return mood.motion !== "idle" || mood.expression !== "neutre";
}

/**
 * What a face with NO expressions can honestly show: a pulsing dot while it is busy, a corner glyph
 * when it needs the person, and nothing at all the rest of the time.
 *
 * The image and the icon kinds (`choice.ts`) are a photograph and a chat bubble. Neither can smile,
 * and drawing a smile onto somebody's photograph would be a lie about what the agent is doing. So
 * they get this instead, and the picker says so in a sentence.
 */
export type MoodBadge = "none" | "busy" | "attention";

/** The three that are the agent asking for the person, and the five that are it working. */
const ATTENTION_MOTIONS: readonly Motion[] = ["alert", "notify", "exclaim"];
const BUSY_MOTIONS: readonly Motion[] = ["thinking", "play", "orbit", "comet", "burst"];

export function moodBadge(mood: Mood): MoodBadge {
  if (ATTENTION_MOTIONS.includes(mood.motion)) return "attention";
  return BUSY_MOTIONS.includes(mood.motion) ? "busy" : "none";
}
