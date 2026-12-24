/**
 * THE AGENT'S MOOD, IN THE APP — the reducer, a clock, and one ref every face reads (2026-09-12).
 *
 * `avatars/mood.ts` decides; this carries it out. Everything in here is a thing a pure function
 * cannot be: a `ref`, a one-second tick, and the subscriptions that turn what the runtime did into
 * the events the reducer understands.
 *
 * ── ONE MOOD FOR THE WHOLE APP, AND WHY ───────────────────────────────────────────────────────
 *
 * There is one agent. The sidebar's face, the phone header's, the thread's empty state, the boot
 * screen and the widget's are five pictures of it, and they were already one `computed` away from
 * `avatarChoice`. A mood per surface would mean the sidebar smiling at the end of a run the person
 * is watching in the widget, which is the kind of disagreement a reader reads as a bug.
 *
 * So there is one `MoodState` here, `agentMood` is what `AgentFace` mounts by default, and a picker
 * that wants to show something else passes its own (`LooksPane`'s demo loop, the gallery's select).
 *
 * ── THE TICK, AND WHY IT IS ONE SECOND ────────────────────────────────────────────────────────
 *
 * The reducer's decays are checked on `tick` and nothing else. One second is the coarsest interval
 * that still lands the two-second happy beat and the four-second refusal where they were asked for,
 * and it is the same interval the journey buffer already runs on in the embed. It is started by the
 * first `noteMood` rather than at import, so a page that never boots an agent — `/avatars`, a cold
 * landing — holds no timer, and it stops itself once the face is resting with nothing to decay.
 */
import { computed, ref } from "vue";
import {
  SLEEP_AFTER_MS,
  initialMoodState,
  moodReducer,
  type Mood,
  type MoodEvent,
  type MoodEventType,
  type MoodState,
} from "../avatars/mood.js";

const state = ref<MoodState>(initialMoodState(Date.now()));

/** What every face in the app is wearing. */
export const agentMood = computed<Mood>(() => state.value.mood);

/** The whole state, for a test and for a surface asking why. */
export const agentMoodState = computed<MoodState>(() => state.value);

/** How often the decays are checked. */
export const MOOD_TICK_MS = 1_000;

let ticker: ReturnType<typeof setInterval> | undefined;

/**
 * Is there anything left for the clock to do?
 *
 * A hold that expires, or a resting face that has not yet fallen asleep. A face already asleep and a
 * face holding something with no clock (`notify`, which waits for a person) are both waiting on an
 * EVENT, and an interval that wakes every second to decide nothing is an interval to stop.
 */
function needsTicking(now: number): boolean {
  const s = state.value;
  if (s.until !== null) return true;
  if (s.mood.motion === "sleep") return false;
  return now - s.lastActivityMs < SLEEP_AFTER_MS;
}

function stopTicking(): void {
  if (ticker !== undefined) clearInterval(ticker);
  ticker = undefined;
}

function startTicking(): void {
  if (ticker !== undefined || typeof setInterval !== "function") return;
  ticker = setInterval(() => {
    const now = Date.now();
    state.value = moodReducer(state.value, { type: "tick", atMs: now });
    if (!needsTicking(now)) stopTicking();
  }, MOOD_TICK_MS);
}

/**
 * Something happened. The one door into the reducer from anywhere in the app.
 *
 * `atMs` is taken here rather than by the caller so that no surface has to remember to pass a clock,
 * and the reducer stays pure either way.
 */
export function noteMood(type: MoodEventType, extra: Omit<MoodEvent, "type" | "atMs"> = {}): void {
  const now = Date.now();
  state.value = moodReducer(state.value, { type, atMs: now, ...extra });
  if (needsTicking(now)) startTicking();
}

/** Back to the resting face and no timer — what a test wants between cases, and a sign-out wants once. */
export function resetMood(): void {
  stopTicking();
  state.value = initialMoodState(Date.now());
}
