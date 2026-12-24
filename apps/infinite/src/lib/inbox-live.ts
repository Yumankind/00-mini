/**
 * LIVE — the held drain, and the presence beacon. Both are timers, and neither knows about the store.
 *
 * ── ONE HELD REQUEST AT A TIME (the drain) ─────────────────────────────────────────────────────
 *
 * The conversations round of the worker takes `wait=<s>` on the owner's drain (clamped to 25) and
 * holds the request open until something lands; a hold that times out is a 200 with an empty list. So
 * "live" is not a faster interval — it is a loop that asks again the moment the last answer came back,
 * and a visitor's message reaches the owner's screen in the second they sent it rather than up to a
 * minute later.
 *
 * A LOOP AND NOT AN INTERVAL, deliberately: `setInterval` with a 25-second hold inside it stacks
 * requests whenever the worker answers slower than the tick, and a second held drain is a second
 * cursor moving over the same items — which, because a drain MARKS ITEMS DELIVERED, is how an item is
 * handed to one loop and never to the other. Awaiting the previous answer before asking again is the
 * whole of the rule, and it is what the test pins.
 *
 * A REFUSAL BACKS OFF TO A MINUTE. The refusals this loop actually meets are `rate_limited` (240
 * presence beats and a cap on drains per hour), `unreachable` (the flag is dark, or the laptop's wifi
 * went) and `not_configured` (this build has no registry). Retrying any of them straight away is a
 * hot loop against a host that has just said no, so the loop sleeps the quiet interval — the same 60
 * seconds the pane used before any of this — and then tries once more. Nothing here gives up: the
 * worker coming back is the commonest thing that happens next.
 *
 * ── THE BEACON ─────────────────────────────────────────────────────────────────────────────────
 *
 * `POST /infinite/apps/:id/presence` is how a site's card learns `ownerOnline`, so the embed can tell
 * a visitor whether anyone is there. Once a minute is the rate the wire is built for (240/hour is the
 * cap, so a minute leaves room for four tabs), and it stops while the tab is hidden: a beacon from a
 * background tab says the owner is present when they are not, which is a promise the product would
 * then break on the visitor's side.
 */
import type { Refusal, RegistryResult } from "../registry/client.js";

/** The quiet interval — the pane's old poll, and what a refusal falls back to. */
export const QUIET_MS = 60_000;
/** What the wire clamps `wait` to anyway. Sent explicitly so the number is in the source, not implied. */
export const HOLD_SECONDS = 25;
/** One beat a minute: a quarter of the 240/hour cap, so four tabs on one agent still fit. */
export const BEACON_MS = 60_000;

export interface LiveDrain {
  /** Start the loop, and drain once immediately. Calling it twice is calling it once. */
  start(): void;
  /** Stop after the request in flight answers; nothing is asked for again. */
  stop(): void;
  /** Whether the loop is running — for a pane that re-mounts and for the test. */
  readonly running: boolean;
}

export interface LiveDrainOptions {
  /** One drain, held for `wait` seconds. `false` is any refusal: the loop only needs the verdict. */
  drain(wait: number): Promise<boolean>;
  /** Seconds to hold. Clamped to the wire's ceiling. */
  hold?: number;
  /** How long to wait after a refusal. */
  quietMs?: number;
  /** Injected by the test; the default is a real sleep that `stop()` can cut short. */
  sleep?(ms: number, cancelled: () => boolean): Promise<void>;
}

export function createLiveDrain(opts: LiveDrainOptions): LiveDrain {
  const hold = Math.max(0, Math.min(opts.hold ?? HOLD_SECONDS, HOLD_SECONDS));
  const quietMs = opts.quietMs ?? QUIET_MS;
  const sleep = opts.sleep ?? defaultSleep;
  let running = false;
  /** The loop's own promise, so a `stop()` then `start()` cannot leave two of them turning. */
  let turning: Promise<void> | null = null;

  async function loop(): Promise<void> {
    while (running) {
      const ok = await opts.drain(hold);
      if (!running) break;
      // A refused drain is not a reason to ask again at once, and not a reason to stop either.
      if (!ok) await sleep(quietMs, () => !running);
    }
    turning = null;
  }

  return {
    get running() {
      return running;
    },
    start(): void {
      if (running) return;
      running = true;
      turning = loop();
      void turning;
    },
    stop(): void {
      running = false;
    },
  };
}

/** A sleep a `stop()` can cut short, so closing the pane does not leave a minute's timer behind. */
function defaultSleep(ms: number, cancelled: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const timer = setInterval(() => {
      if (cancelled()) {
        clearInterval(timer);
        resolve();
      }
    }, 250);
    setTimeout(() => {
      clearInterval(timer);
      resolve();
    }, ms);
  });
}

export interface Beacon {
  start(): void;
  stop(): void;
}

export interface BeaconOptions {
  /** One `POST …/presence`. Its answer is not read: a refused beat is next minute's problem. */
  beat(): void | Promise<unknown>;
  /** True while nobody is looking. The default reads `document.hidden`. */
  hidden?(): boolean;
  intervalMs?: number;
  setIntervalImpl?(fn: () => void, ms: number): unknown;
  clearIntervalImpl?(handle: unknown): void;
}

/**
 * One timer, one beat a minute, none while the tab is hidden.
 *
 * The first beat is immediate (a tab that has just been opened IS the owner arriving, and waiting a
 * minute to say so means a visitor reading "away" from somebody who is right there), and every beat
 * including the first is skipped while `hidden()` — so an app left open in a background tab overnight
 * sends nothing at all, and sends one beat the moment it is looked at again.
 */
export function createPresenceBeacon(opts: BeaconOptions): Beacon {
  const intervalMs = opts.intervalMs ?? BEACON_MS;
  const hidden = opts.hidden ?? (() => typeof document !== "undefined" && document.hidden);
  const start = opts.setIntervalImpl ?? ((fn, ms) => setInterval(fn, ms));
  const stop = opts.clearIntervalImpl ?? ((handle) => clearInterval(handle as ReturnType<typeof setInterval>));
  let handle: unknown = null;

  const tick = (): void => {
    if (hidden()) return;
    void opts.beat();
  };

  return {
    start(): void {
      if (handle !== null) return;
      tick();
      handle = start(tick, intervalMs);
    },
    stop(): void {
      if (handle === null) return;
      stop(handle);
      handle = null;
    },
  };
}

/** `false` for every refusal, so the loop above needs to know nothing about the wire's shapes. */
export function drainVerdict<T>(result: RegistryResult<T>): boolean {
  return result.ok;
}

/** Whether a refusal is worth saying out loud, or is just "the flag is still dark". */
export function quietRefusal(refusal: Refusal): boolean {
  return refusal.code === "not_configured" || refusal.code === "unreachable";
}
