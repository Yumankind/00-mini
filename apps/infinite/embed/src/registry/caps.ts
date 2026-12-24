/**
 * WHAT THE WORKER SAYS THIS DEVICE MAY SEND — read from `POST /apps/:id/devices`, never typed twice.
 *
 * WHY IT IS ITS OWN FILE AND IN THE CORE. The caps arrive with the device registration, which happens
 * inside `m/registry.js`; but the PANEL needs them before it renders a lead form — a transcript is
 * clipped to `maxTranscriptLength` on this side, and "never truncate silently" means the clip has to
 * happen where the words are, not at a 400 from a worker nobody can see. So the shape and the
 * fallbacks live here, in `e.js`, where the gate can answer with them without fetching the client at
 * all, and the client overwrites them the moment a real registration has answered.
 *
 * THE FALLBACKS ARE NOT THE CONTRACT. They are what a browser that has not registered a device yet
 * has to assume, and they are deliberately the worker's own documented numbers so that the first post
 * of a fresh visitor is not refused for a length nobody clipped. Every one of them is replaced by the
 * server's answer as soon as there is one — `registerDevice` reads the block through `toInboxCaps`.
 */

export interface InboxCaps {
  inbox: boolean;
  poll: boolean;
  maxTextLength: number;
  postsPerHour: number;
  /** `transcript` — the conversation that travels with an owner message. */
  maxTranscriptLength: number;
  /** Each of `contact.name`, `contact.email`, `contact.phone`. */
  maxContactFieldLength: number;
  /** `page` — the visitor's path and query, never the origin (the worker reads that off `Origin`). */
  maxPageLength: number;
  /** The longest hold `GET …/devices/me/messages?wait=` will honour, in seconds. */
  maxWaitSeconds: number;
  /**
   * THE JOURNEY ROUTE (2026-09-12): is `POST …/telemetry` there at all on this worker?
   *
   * Read rather than assumed, like everything else in this file, and for a sharper reason than usual:
   * the route is landing in a parallel change, so a build of the embed will meet a worker that does not
   * have it yet. `telemetry: false` from such a worker means the batcher is never started and
   * `m/telemetry.js` is never fetched — which is the right shape either way, because a browser that
   * cannot post is a browser that must not queue.
   */
  telemetry: boolean;
  /** ≤ 200 events a batch. */
  maxEventsPerBatch: number;
  /** ≤ 32 KB a batch, counted as the JSON body's own length. */
  maxBatchBytes: number;
  /** 60 batches a device an hour; past it the route answers 429 and the batcher backs off. */
  batchesPerHour: number;
}

export const DEFAULT_INBOX_CAPS: InboxCaps = {
  inbox: true,
  poll: true,
  maxTextLength: 4000,
  postsPerHour: 20,
  maxTranscriptLength: 12000,
  maxContactFieldLength: 120,
  maxPageLength: 512,
  maxWaitSeconds: 25,
  // The route's own documented numbers. `telemetry` falls back to TRUE for the same reason every other
  // fallback here is the worker's own answer rather than a cautious one: a browser that assumed the
  // route was absent would never find out that it is there, and the first POST is the cheapest way to
  // learn. A worker without it answers 404 once, `postTelemetry` refuses, and the batcher stops.
  telemetry: true,
  maxEventsPerBatch: 200,
  maxBatchBytes: 32 * 1024,
  batchesPerHour: 60,
};

const positive = (v: unknown, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.trunc(v) : fallback;

/**
 * One `caps` block, re-typed.
 *
 * Same rule as `site-config.ts` and `state.ts`: every field is re-read, and a worker that grew a cap
 * this build has never heard of is a worker whose extra keys are dropped rather than carried. A
 * missing field is the fallback above and not `NaN`, because a length nobody can compare against is a
 * clip that never happens.
 */
export function toInboxCaps(raw: unknown): InboxCaps {
  const v = (typeof raw === "object" && raw !== null && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  return {
    inbox: v.inbox !== false,
    poll: v.poll !== false,
    maxTextLength: positive(v.maxTextLength, DEFAULT_INBOX_CAPS.maxTextLength),
    postsPerHour: positive(v.postsPerHour, DEFAULT_INBOX_CAPS.postsPerHour),
    maxTranscriptLength: positive(v.maxTranscriptLength, DEFAULT_INBOX_CAPS.maxTranscriptLength),
    maxContactFieldLength: positive(v.maxContactFieldLength, DEFAULT_INBOX_CAPS.maxContactFieldLength),
    maxPageLength: positive(v.maxPageLength, DEFAULT_INBOX_CAPS.maxPageLength),
    maxWaitSeconds: positive(v.maxWaitSeconds, DEFAULT_INBOX_CAPS.maxWaitSeconds),
    telemetry: v.telemetry !== false,
    maxEventsPerBatch: positive(v.maxEventsPerBatch, DEFAULT_INBOX_CAPS.maxEventsPerBatch),
    maxBatchBytes: positive(v.maxBatchBytes, DEFAULT_INBOX_CAPS.maxBatchBytes),
    batchesPerHour: positive(v.batchesPerHour, DEFAULT_INBOX_CAPS.batchesPerHour),
  };
}
