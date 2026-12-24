/**
 * SAY SOMETHING WHEN… — the owner's rules, and the pure function that decides.
 *
 * *"so the owner can later set up agent triggers ('say something / act when the visitor does X')"*.
 *
 * A trigger is one sentence with a hole in each end: WHEN this, THEN that. The when is read off the
 * journey buffer (`journey/journey.ts`) and nothing else — no clock of its own, no DOM, no network —
 * and the then is three things the panel can already do: put a line in the transcript, open itself, and
 * draw the ring. `evaluateTriggers` is therefore a test rather than a browser somebody has to sit in
 * front of for thirty seconds, which is the same trade `leadPrompt` (`registry/leads.ts`) and
 * `pickNext` (`feedback/pick-state.ts`) made before it.
 *
 * ── THE FOUR RULINGS ──────────────────────────────────────────────────────────────────────────────
 *
 * · **CONDITIONS ARE ANDed.** `{ path: "/pricing", afterMs: 30000 }` is "on the pricing page, thirty
 *   seconds in" and not "on pricing, or thirty seconds in anywhere". An owner writing two rules gets
 *   two rules; a single rule that meant OR would be a rule whose reading changed when they added a
 *   field to it.
 * · **`say` IS THE OWNER'S OWN LINE AND NEVER A MODEL CALL.** It appears as an agent row because that
 *   is who is speaking, and it costs nothing, needs no brain and works at level 0 — which is the whole
 *   reason triggers are in the core. A rule that woke a 250 MB download would be a rule nobody could
 *   afford to write.
 * · **ONE TRIGGER PER THIRTY SECONDS, whatever the rules say.** Twenty rules on a page a visitor
 *   scrolls through is twenty interruptions, and the second one is already too many. The gap is
 *   enforced here, in the evaluator, so it cannot be lost by a caller that forgot it.
 * · **`once` IS ABOUT THE OWNER'S INTENT, NOT ABOUT BOOKKEEPING.** `"session"` is "say this once to
 *   this person", `"page"` is "once per page they land on", and ABSENT is "whenever it is true again",
 *   which is a real answer for a rule that points at a thing. The key the caller remembers is
 *   `firedKey`, so the three readings are one line rather than three conditionals in a panel.
 */

import { TRIGGER_MAX_MS, isExpression, isMotion } from "../../../src/avatars/mood.js";

/** The ten rules a site may carry. More than that is a product, and this is a setting. */
export const MAX_TRIGGERS = 20;
/** No two interruptions closer than this, whatever fires. */
export const TRIGGER_GAP_MS = 30_000;
/** The owner's opening line: long enough for two sentences, short enough not to be a page. */
export const SAY_MAX = 300;
/** A selector an owner pastes, and the wire's own `sel` length. */
export const SELECTOR_MAX = 200;
/** A path glob. Longer than this is not a path somebody typed. */
export const PATH_MAX = 128;
/** An hour. A rule that waits longer than a visit is a rule that never fires. */
export const AFTER_MAX_MS = 3_600_000;
/** How long the ring stays on what a trigger pointed at. */
export const HIGHLIGHT_MS = 4_000;

export type TriggerOnce = "session" | "page";

export interface TriggerWhen {
  /** A glob against the PATHNAME: `/pricing`, or `/pricing*` for it and everything under it. */
  path?: string;
  /** Milliseconds on THIS page load. What the 1 s tick is for. */
  afterMs?: number;
  scrollDepth?: 25 | 50 | 75 | 100;
  /** A CSS selector the click was on or inside. Tested in the DOM, never built into one. */
  clickSel?: string;
  /** A console error or an uncaught throw on this page load. */
  error?: true;
  /** The mouse leaving through the TOP edge. Desktop only — a phone has no pointer to leave with. */
  exitIntent?: true;
  /** This browser has had a different session on this origin before. */
  returning?: true;
  /** The visitor has not written anything to the agent this session. */
  noChat?: true;
}

/**
 * A MOOD A RULE ASKS FOR (2026-09-12) — one of the sixteen expressions, one of the fourteen motions,
 * or both, for as long as the rule says.
 *
 */
export interface TriggerMood {
  expression?: string;
  motion?: string;
  /** Milliseconds. Absent is `avatars/mood.ts`'s own default; longer than a minute is clamped there. */
  forMs?: number;
}

export interface TriggerThen {
  /** The agent's opening line, in the owner's own words. No model call — see the header. */
  say?: string;
  /** Open the panel. On its own, it is "be here when they need you". */
  open?: boolean;
  /** Draw the ring on this selector for `HIGHLIGHT_MS`. */
  highlight?: string;
  /**
   * Wear this for a moment.
   *
   * IT COUNTS AS DOING SOMETHING, on its own, and that is a decision. A rule with nothing but a mood
   * is the quietest thing this feature can express — the launcher's face winks at somebody who
   * reached the pricing page, and nothing opens, nothing is said and nothing is pointed at. That is a
   * real thing an owner may want, and refusing it would mean a rule whose only visible effect is a
   * face has to carry a second effect it does not want in order to survive the validator.
   */
  mood?: TriggerMood;
}

export interface Trigger {
  id: string;
  when: TriggerWhen;
  then: TriggerThen;
  once?: TriggerOnce;
}

/** Everything the evaluator is allowed to know. Every field is a fact, never a decision. */
export interface TriggerState {
  /** The pathname the visitor is on. Stripped, like everything else (`journey.ts`'s `strip`). */
  path: string;
  /** Milliseconds on THIS page load — not since the session, which spans navigations. */
  onPageMs: number;
  /** The deepest milestone reached on this page, or 0. */
  scrollDepth: number;
  /**
   * The trigger SELECTORS that have matched a click on this page — not the selectors of what was
   * clicked. Matching is `el.closest(sel)` and belongs to the DOM (`journey/watch.ts`); what reaches
   * here is the answer, so this function stays pure and a `clickSel` of `.buy, .cart` works exactly as
   * CSS says it does.
   */
  clicked: string[];
  /** An error or a warning has happened on this page load. */
  errored: boolean;
  /** The mouse has left through the top edge on this page load. */
  exitIntent: boolean;
  returning: boolean;
  /** The visitor has said something to the agent this session. */
  chatted: boolean;
  nowMs: number;
  /** When anything last fired, or null. The thirty-second gap is measured from it. */
  lastFiredMs: number | null;
}

/**
 * `/pricing*` against `/pricing/plans`. `*` is any run of characters INCLUDING `/`, because an owner
 * who writes `/shop*` means the shop and a rule that stopped at the next slash would surprise them.
 * Everything else is matched literally, so a path with a `.` in it is that path and not a wildcard.
 */
export function pathMatches(glob: string, path: string): boolean {
  if (!glob) return true;
  const pattern = glob
    .split("*")
    .map((piece) => piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("[\\s\\S]*");
  return new RegExp(`^${pattern}$`).test(path);
}

/** What the caller remembers when a trigger fires, per its `once`. Absent ⇒ nothing is remembered. */
export function firedKey(trigger: Trigger, path: string): string | null {
  if (trigger.once === "session") return trigger.id;
  if (trigger.once === "page") return `${trigger.id}@${path}`;
  return null;
}

/** Every condition the rule names has to be true. A rule with an empty `when` is true on arrival. */
function holds(when: TriggerWhen, state: TriggerState): boolean {
  if (when.path !== undefined && !pathMatches(when.path, state.path)) return false;
  if (when.afterMs !== undefined && state.onPageMs < when.afterMs) return false;
  if (when.scrollDepth !== undefined && state.scrollDepth < when.scrollDepth) return false;
  if (when.clickSel !== undefined && !state.clicked.includes(when.clickSel)) return false;
  if (when.error && !state.errored) return false;
  if (when.exitIntent && !state.exitIntent) return false;
  if (when.returning && !state.returning) return false;
  if (when.noChat && state.chatted) return false;
  return true;
}

/**
 * The first rule that is true and has not been spent, or null.
 *
 * IN THE OWNER'S OWN ORDER, and first-past-the-post: the list is the priority, which is a thing an
 * owner can see and reorder, and a scoring function would not be. The thirty-second gap is checked
 * BEFORE anything else, so a busy moment produces one line rather than a queue that drains into the
 * panel three seconds apart.
 */
export function evaluateTriggers(
  state: TriggerState,
  triggers: readonly Trigger[],
  fired: readonly string[] = [],
): Trigger | null {
  if (state.lastFiredMs !== null && state.nowMs - state.lastFiredMs < TRIGGER_GAP_MS) return null;
  for (const trigger of triggers) {
    const key = firedKey(trigger, state.path);
    if (key && fired.includes(key)) continue;
    if (holds(trigger.when, state)) return trigger;
  }
  return null;
}

// ── the validator ───────────────────────────────────────────────────────────────────────────────

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max).trim() : "");

/**
 * Re-typed rule by rule, like every other field of `site.json` and for the same reason (`site-config.ts`
 * says it at length): this document reaches the loader from a URL anyone who can write the site root can
 * write, and the loader runs inside a stranger's page.
 *
 * A rule that survives has an id, at least one thing to DO, and only conditions this build knows. A rule
 * that does not is DROPPED WHOLE and named in the owner's notes — never half-kept, because a trigger
 * missing the one condition that made it narrow is a trigger that fires on every page of the site.
 */
export function validateTriggers(input: unknown, notes: string[]): Trigger[] {
  if (input === undefined) return [];
  if (!Array.isArray(input)) {
    notes.push("triggers was not a list; none were kept");
    return [];
  }
  const out: Trigger[] = [];
  const seen = new Set<string>();
  for (const raw of input) {
    if (out.length >= MAX_TRIGGERS) {
      notes.push(`only the first ${MAX_TRIGGERS} triggers were kept`);
      break;
    }
    if (!isRecord(raw)) {
      notes.push("a trigger was not an object and was dropped");
      continue;
    }
    const id = text(raw.id, 32);
    if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) {
      notes.push(`a trigger has no usable id and was dropped (ids are letters, digits, - and _)`);
      continue;
    }
    if (seen.has(id)) {
      notes.push(`two triggers share the id "${id}"; the second was dropped`);
      continue;
    }

    const whenIn = isRecord(raw.when) ? raw.when : {};
    const when: TriggerWhen = {};
    const path = text(whenIn.path, PATH_MAX);
    if (path) when.path = path.startsWith("/") ? path : `/${path}`;
    if (typeof whenIn.afterMs === "number" && Number.isFinite(whenIn.afterMs) && whenIn.afterMs > 0) {
      when.afterMs = Math.min(AFTER_MAX_MS, Math.trunc(whenIn.afterMs));
    }
    if (whenIn.scrollDepth === 25 || whenIn.scrollDepth === 50 || whenIn.scrollDepth === 75 || whenIn.scrollDepth === 100) {
      when.scrollDepth = whenIn.scrollDepth;
    }
    const clickSel = text(whenIn.clickSel, SELECTOR_MAX);
    if (clickSel) when.clickSel = clickSel;
    if (whenIn.error === true) when.error = true;
    if (whenIn.exitIntent === true) when.exitIntent = true;
    if (whenIn.returning === true) when.returning = true;
    if (whenIn.noChat === true) when.noChat = true;

    const thenIn = isRecord(raw.then) ? raw.then : {};
    const then: TriggerThen = {};
    const say = text(thenIn.say, SAY_MAX);
    if (say) then.say = say;
    if (thenIn.open === true) then.open = true;
    const highlight = text(thenIn.highlight, SELECTOR_MAX);
    if (highlight) then.highlight = highlight;
    // THE MOOD IS HALF-KEPT AND THE RULE IS NOT, which is the one place this validator bends its own
    // shape — and it bends the safe way. An unknown expression is a word from a newer build, and
    // dropping the whole rule over it would silence a greeting because a face was renamed; dropping
    // the WORD leaves the rule doing everything else it said. That is the opposite trade from a
    // `when` condition, where the missing half is what made the rule narrow.
    const moodIn = isRecord(thenIn.mood) ? thenIn.mood : null;
    if (moodIn) {
      const mood: TriggerMood = {};
      if (isExpression(moodIn.expression)) mood.expression = moodIn.expression;
      else if (moodIn.expression !== undefined) notes.push(`trigger "${id}" asks for an expression this build cannot draw; it was left out`);
      if (isMotion(moodIn.motion)) mood.motion = moodIn.motion;
      else if (moodIn.motion !== undefined) notes.push(`trigger "${id}" asks for a motion this build cannot draw; it was left out`);
      if (typeof moodIn.forMs === "number" && Number.isFinite(moodIn.forMs) && moodIn.forMs > 0) {
        mood.forMs = Math.min(TRIGGER_MAX_MS, Math.trunc(moodIn.forMs));
      }
      if (mood.expression || mood.motion) then.mood = mood;
    }
    if (!then.say && !then.open && !then.highlight && !then.mood) {
      notes.push(`trigger "${id}" does nothing (no line to say, no panel to open, nothing to point at, no mood) and was dropped`);
      continue;
    }

    seen.add(id);
    out.push({
      id,
      when,
      then,
      ...(raw.once === "session" || raw.once === "page" ? { once: raw.once } : {}),
    });
  }
  return out;
}
