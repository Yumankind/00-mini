/**
 * ONE CLOCK, HOWEVER MANY BOTS — the same argument as `../pointer.ts`, for time instead of place.
 *
 * The bloub engine is a pure function of time, so every avatar on a page needs exactly one number
 * per frame: the scene clock, in seconds. Upstream has one bot on screen and gives it its own
 * `requestAnimationFrame` loop; the gallery has SIXTY-FOUR live ones (eight shapes by six colours,
 * plus the sixteen expressions, plus a looping sequence), and sixty-four rAF callbacks is sixty-four
 * scheduler entries, sixty-four `Math.min` deltas and sixty-four chances for two of them to be a
 * frame apart — which shows, because two identical avatars drifting out of phase look like a bug in
 * the drawing rather than in the plumbing.
 *
 * So: one loop, one clock, one publish. Subscribers are called in the order they joined, all with
 * the same `t`, and the loop stops itself when the last one leaves — a page with no bots on it pays
 * nothing.
 *
 * THE DELTA IS BOUNDED, exactly as upstream bounds it (`BloubBot.vue`, 0.064 s): a tab that has been
 * in the background has had its rAF suspended, and an unbounded delta would resume the scene a
 * minute further on — every bot blinking at once, every orbit somewhere else.
 *
 * The host is injectable for the same reason the pointer's is: this suite runs in node, where there
 * is no `requestAnimationFrame` at all, and a fake one is both faster and a better description of
 * what the module actually needs.
 */

export interface ClockHost {
  requestFrame(callback: (ms: number) => void): number;
  cancelFrame(handle: number): void;
}

/** Upstream's bound, in seconds. A hidden tab resumes where it left off, not where the wall clock is. */
export const MAX_DELTA = 0.064;

type Subscriber = (t: number) => void;

let host: ClockHost | null = null;
let handle = 0;
/** NaN and not 0, so that a first frame whose timestamp IS zero still counts as the first one. */
let last = Number.NaN;
let clock = 0;
const subscribers: Subscriber[] = [];

function defaultHost(): ClockHost | null {
  if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") return null;
  return {
    requestFrame: (cb) => window.requestAnimationFrame(cb),
    cancelFrame: (h) => window.cancelAnimationFrame(h)
  };
}

function tick(ms: number): void {
  handle = host ? host.requestFrame(tick) : 0;
  const dt = Number.isFinite(last) ? Math.min((ms - last) / 1000, MAX_DELTA) : 0;
  last = ms;
  clock += dt;
  // A copy, because a subscriber may unsubscribe from inside its own callback (an avatar unmounting
  // on a route change does exactly that) and splicing the array being walked skips its neighbour.
  for (const fn of [...subscribers]) fn(clock);
}

/**
 * Join the shared loop. Returns the leave for THIS caller; the loop itself stops when the last
 * subscriber has left.
 */
export function subscribeToClock(fn: Subscriber, custom?: ClockHost): () => void {
  const resolved = custom ?? host ?? defaultHost();
  if (!resolved) return () => {};
  if (subscribers.length === 0) {
    host = resolved;
    last = Number.NaN;
    handle = host.requestFrame(tick);
  }
  subscribers.push(fn);
  let left = false;
  return () => {
    if (left) return;
    left = true;
    const i = subscribers.indexOf(fn);
    if (i >= 0) subscribers.splice(i, 1);
    if (subscribers.length > 0 || !host) return;
    if (handle) host.cancelFrame(handle);
    handle = 0;
    host = null;
  };
}

/** Where the scene clock is, in seconds. A bot joining mid-page starts from here, not from zero. */
export function clockNow(): number {
  return clock;
}

/** Test seam: forget the loop, the clock and everyone on it between cases. */
export function resetClock(): void {
  if (host && handle) host.cancelFrame(handle);
  subscribers.length = 0;
  host = null;
  handle = 0;
  last = Number.NaN;
  clock = 0;
}
