/**
 * SHIPPING THE JOURNEY — `m/telemetry.js`, and the only part of this feature that makes a call.
 *
 * `POST /infinite/apps/:id/telemetry`, device-signed, ≤ 32 KB and ≤ 200 events a batch, 60 batches a
 * device an hour. The route is the worker's; every one of those numbers is READ off the device
 * registration (`registry/caps.ts`) and the constants here are only what a browser that has not
 * registered yet has to assume.
 *
 * ── WHY IT IS A MODULE AND NOT IN `e.js` ──────────────────────────────────────────────────────────
 *
 * `capabilities.telemetry` is off by default, so the majority of sites must never download a byte of
 * this. The buffer, the error hook and the trigger evaluator are in the core because they run at level
 * 0 with no network at all; the batcher is the second decision and it is fetched on the first flush.
 *
 * ── THE FOUR RULES OF THE LOOP ────────────────────────────────────────────────────────────────────
 *
 * · **`sampled: true` ON THE FIRST BATCH STOPS THE SESSION, and only on the first.** Read the wire: the
 *   server drops NEW sessions when it is sampling, and keeps appending to sessions it has already
 *   accepted. So a `sampled` on batch one means "this visit was not chosen" and everything after it
 *   would be refused anyway; a `sampled` on batch seven is a server saying something about its own
 *   load, and the session it already holds is still worth completing. Getting this backwards would
 *   either flood a sampling server or throw away half of every accepted visit.
 * · **429 BACKS OFF AND KEEPS THE EVENTS.** The batch goes back to the front of the queue and the next
 *   flush is `BACKOFF_MS` away, doubling to `BACKOFF_MAX_MS`. A rate limit is a "later", not a "no".
 * · **400 IS NEVER RETRIED.** `bad_session`, `bad_event`, `batch_too_large`, `too_many_events` are all
 *   "this body is wrong", and sending it again is sixty more of the same answer. The batch is dropped
 *   and the loop goes on with the next one.
 * · **`consent(false)` DROPS THE QUEUE.** Not "stops sending it later" — the buffered events were
 *   collected before the person declined, and they are exactly what was declined.
 *
 * ── AND THE UNLOAD, WHICH IS WHERE `sendBeacon` DOES NOT FIT ──────────────────────────────────────
 *
 * The brief asks for `navigator.sendBeacon` on `pagehide`, signed the same way. **`sendBeacon` cannot
 * set a request header** — it takes a URL and a body and sets only a Content-Type — and this wire's
 * whole credential is five headers (`registry/device.ts`). So the unload path is
 * `fetch(url, { keepalive: true, headers })`, which carries them, is ISSUED synchronously, and survives
 * the unload for bodies under 64 KB (a batch is capped at 32). `sendBeacon` is not used at all rather
 * than used to send something the worker would refuse unsigned.
 *
 * Issuing it synchronously means the signature must already exist, because signing is
 * `crypto.subtle.sign` and a promise inside a `pagehide` handler is a promise the document may not live
 * to see. So **every flush cycle pre-signs the queue as it then stands** and holds the result; on
 * `pagehide` that ready request is fired with no `await`. It carries what was known at the last cycle —
 * at most ten seconds old, and well inside the wire's ±5 minute window — and anything newer than that
 * is lost on an unload. That is the honest trade and it is the only one available: the alternative is
 * awaiting crypto during teardown and losing the whole batch instead of its tail.
 */

import { EXTENDED_FAULT_KINDS, type JourneyEvent } from "./journey.js";

/** Every batch cycle, whatever is queued. */
export const FLUSH_MS = 10_000;
/** Or sooner, at this many events — a busy page must not sit on a hundred records for ten seconds. */
export const FLUSH_AT = 50;
/** After a 429. Doubles per refusal. */
export const BACKOFF_MS = 60_000;
export const BACKOFF_MAX_MS = 15 * 60_000;
/** What is kept while the network is away. Beyond it the OLDEST go — the recent journey is the journey. */
export const QUEUE_MAX = 400;

/** One batch, exactly as the route takes it. */
export interface TelemetryBatch {
  sessionId: string;
  startedAt: string;
  viewport?: { w: number; h: number };
  lang?: string;
  referrerHost?: string;
  events: JourneyEvent[];
}

/** `{ ok, sampled, retentionHours }`, or a refusal with the worker's own code. */
export interface TelemetryAnswer {
  ok: boolean;
  sampled?: boolean;
  retentionHours?: number | null;
  /** `bad_session` | `bad_event` | `batch_too_large` | `too_many_events` | `rate_limited` | … */
  code?: string;
  /** 429, 400, 0 for a network error — what decides retry, drop or wait. */
  status?: number;
}

/** A batch that has been signed and is ready to be issued with no `await`. */
export interface PreparedBatch {
  url: string;
  body: string;
  headers: Record<string, string>;
  /** How many events it carries, so the queue knows what to drop when it goes. */
  count: number;
}

/** What the batcher is given. The signing and the route live in `m/registry.js`; this is the loop. */
export interface TelemetryWire {
  send(batch: TelemetryBatch): Promise<TelemetryAnswer>;
  /** Sign one now, for the unload path. Absent ⇒ the unload simply loses that tail. */
  prepare?(batch: TelemetryBatch): Promise<PreparedBatch | null>;
  /** Issue a pre-signed one synchronously. True when it went out. */
  fire?(prepared: PreparedBatch): boolean;
}

export interface TelemetryCaps {
  maxEventsPerBatch: number;
  maxBatchBytes: number;
  batchesPerHour: number;
}

export interface BatcherOptions {
  wire: TelemetryWire;
  caps: () => TelemetryCaps;
  /** The session's own header fields, read once per batch so a resize updates the viewport. */
  head: () => Omit<TelemetryBatch, "events">;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /** Told what the server said about retention, so the panel can name a window it did not invent. */
  onRetention?: (hours: number | null) => void;
  /**
   * The events of a batch the door ACCEPTED into a session it keeps (2026-09-28): never a batch that was
   * refused, still queued, or sampled out on its first answer. What `m/reassure.js` needs to say "it has
   * been reported" truthfully. Not called for the unload's beacon, whose answer nobody hears.
   */
  onDelivered?: (events: JourneyEvent[]) => void;
  flushMs?: number;
  flushAt?: number;
}

export interface Batcher {
  /** Queue one. Flushes at `flushAt`, and the timer takes the rest. */
  add(event: JourneyEvent): void;
  /** Send what is queued now. Resolves when the round is over, which is what a test awaits. */
  flush(): Promise<void>;
  /** The unload path: issue the pre-signed batch, if there is one. Returns whether it went. */
  beacon(): boolean;
  /** `consent(false)`: stop, and DROP what was collected. */
  cancel(): void;
  stop(): void;
  running(): boolean;
  /** How many events are waiting. For the tests and the live check. */
  queued(): number;
  /** True once the server said this session was not sampled in. */
  dropped(): boolean;
}

/**
 * The loop.
 *
 * Everything a browser knows — the clock, the timers, the signed POST — is an option, so the timing,
 * the chunking, the back-off, the sampling rule and the consent drop are a test rather than a website
 * somebody has to sit on for ten seconds.
 */
export function createBatcher(opts: BatcherOptions): Batcher {
  const now = opts.now ?? Date.now;
  const setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const flushMs = opts.flushMs ?? FLUSH_MS;
  const flushAt = opts.flushAt ?? FLUSH_AT;

  const queue: JourneyEvent[] = [];
  /** Set once a worker refused the new fault kinds: they are no longer queued (see `flush`). */
  let legacyKinds = false;
  const extended = (e: JourneyEvent): boolean => EXTENDED_FAULT_KINDS.includes(e.k);
  let timer: unknown = null;
  let live = true;
  let sending = false;
  /** True once a batch has been ACCEPTED: after that a `sampled` is about the server, not about us. */
  let accepted = false;
  let stoppedBySampling = false;
  let backoff = 0;
  let backoffUntil = 0;
  let ready: PreparedBatch | null = null;

  const schedule = (ms = flushMs): void => {
    if (!live || timer !== null) return;
    timer = setTimer(() => {
      timer = null;
      void flush();
    }, ms);
  };

  /** As many events as both caps allow, longest first — never fewer than one, or nothing ever ships. */
  const take = (): JourneyEvent[] => {
    const caps = opts.caps();
    const head = opts.head();
    let count = Math.min(queue.length, Math.max(1, caps.maxEventsPerBatch));
    while (count > 1) {
      const size = JSON.stringify({ ...head, events: queue.slice(0, count) }).length;
      if (size <= caps.maxBatchBytes) break;
      count = Math.floor(count / 2);
    }
    return queue.slice(0, count);
  };

  /**
   * Sign whatever is queued, and hold it for `pagehide`. Runs on every cycle, including one that has
   * nothing to send — a cycle whose queue is empty clears the held request, because firing a stale one
   * would post the same events a second time.
   */
  const presign = async (): Promise<void> => {
    if (!opts.wire.prepare || !live || stoppedBySampling) {
      ready = null;
      return;
    }
    if (!queue.length) {
      ready = null;
      return;
    }
    const events = take();
    try {
      ready = await opts.wire.prepare({ ...opts.head(), events });
    } catch {
      ready = null;
    }
  };

  const flush = async (): Promise<void> => {
    if (!live || sending || stoppedBySampling) return;
    if (backoffUntil && now() < backoffUntil) {
      schedule(backoffUntil - now());
      return;
    }
    if (!queue.length) {
      await presign();
      schedule();
      return;
    }
    sending = true;
    const events = take();
    try {
      const answer = await opts.wire.send({ ...opts.head(), events });
      if (answer.ok) {
        queue.splice(0, events.length);
        backoff = 0;
        backoffUntil = 0;
        if (answer.retentionHours !== undefined) opts.onRetention?.(answer.retentionHours ?? null);
        // THE SAMPLING RULE, and the one line of this file most worth reading twice (see the header).
        if (!accepted && answer.sampled) {
          stoppedBySampling = true;
          queue.length = 0;
          ready = null;
          live = false;
        }
        accepted = true;
        if (!stoppedBySampling) opts.onDelivered?.(events);
      } else if (answer.status === 429) {
        // Kept, and later: the events are still the truth about this visit.
        backoff = backoff ? Math.min(BACKOFF_MAX_MS, backoff * 2) : BACKOFF_MS;
        backoffUntil = now() + backoff;
      } else if (answer.status === 400 && answer.code === "bad_event" && !legacyKinds && events.some(extended)) {
        // A WORKER THAT PREDATES THE THREE NEW FAULT KINDS (2026-09-25) refuses a whole batch that carries
        // one. The batch is not wrong about anything else, so the new kinds are dropped from the queue and
        // from here on, and the rest goes again on the next cycle rather than being thrown away with them.
        legacyKinds = true;
        for (let i = queue.length - 1; i >= 0; i--) if (extended(queue[i]!)) queue.splice(i, 1);
      } else if (answer.status === 400) {
        // Never retried. The body is wrong and sending it again is the same answer sixty times.
        queue.splice(0, events.length);
      }
      // Anything else — a network error, a 5xx — leaves the batch where it is for the next cycle.
    } catch {
      /* the wire never throws by contract; this is the belt on somebody else's website */
    } finally {
      sending = false;
      if (queue.length > QUEUE_MAX) queue.splice(0, queue.length - QUEUE_MAX);
      await presign();
      schedule();
    }
  };

  schedule();

  return {
    add(event) {
      if (!live || stoppedBySampling || (legacyKinds && extended(event))) return;
      queue.push(event);
      if (queue.length > QUEUE_MAX) queue.splice(0, queue.length - QUEUE_MAX);
      if (queue.length >= flushAt) {
        if (timer !== null) {
          clearTimer(timer);
          timer = null;
        }
        void flush();
      }
    },
    flush,
    beacon() {
      if (!ready || !opts.wire.fire || stoppedBySampling) return false;
      const prepared = ready;
      ready = null;
      const went = opts.wire.fire(prepared);
      if (went) queue.splice(0, prepared.count);
      return went;
    },
    cancel() {
      live = false;
      queue.length = 0;
      ready = null;
      if (timer !== null) clearTimer(timer);
      timer = null;
    },
    stop() {
      live = false;
      if (timer !== null) clearTimer(timer);
      timer = null;
    },
    running: () => live,
    queued: () => queue.length,
    dropped: () => stoppedBySampling,
  };
}
