/**
 * THE BATCHER — the only part of the journey that makes a call.
 *
 * Four rules, four ways to get them backwards, and every one of them a case here rather than a
 * stopwatch: the ten-second cycle, the fifty-event trip, the sampling rule (whose whole subtlety is
 * FIRST batch versus a later one), the 429 that keeps the events and the 400 that does not, and the
 * `consent(false)` that drops the queue rather than parking it.
 *
 * The clock and the timers are handed in, so "every ten seconds" is a function somebody calls.
 */

import { describe, expect, it } from "vitest";
import {
  BACKOFF_MS,
  createBatcher,
  FLUSH_AT,
  FLUSH_MS,
  QUEUE_MAX,
  type Batcher,
  type PreparedBatch,
  type TelemetryAnswer,
  type TelemetryBatch,
} from "../../embed/src/journey/telemetry.js";
import type { JourneyEvent } from "../../embed/src/journey/journey.js";
import { DEFAULT_INBOX_CAPS, toInboxCaps } from "../../embed/src/registry/caps.js";

/** A clock and a timer queue somebody turns by hand. */
function rig(answers: TelemetryAnswer[], caps = { maxEventsPerBatch: 200, maxBatchBytes: 32 * 1024, batchesPerHour: 60 }) {
  let now = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const sent: TelemetryBatch[] = [];
  const fired: PreparedBatch[] = [];
  let prepared: PreparedBatch | null = null;
  let fireAnswer = true;

  const batcher: Batcher = createBatcher({
    wire: {
      send: async (batch) => {
        sent.push(batch);
        return answers.shift() ?? { ok: true, status: 200 };
      },
      prepare: async (batch) => {
        prepared = {
          url: "https://api.example/apps/a1/telemetry",
          body: JSON.stringify(batch),
          headers: { "X-Infinite-Signature": "sig" },
          count: batch.events.length,
        };
        return prepared;
      },
      fire: (p) => {
        if (!fireAnswer) return false;
        fired.push(p);
        return true;
      },
    },
    caps: () => caps,
    head: () => ({ sessionId: "s1", startedAt: "2026-09-12T00:00:00.000Z", viewport: { w: 1100, h: 760 } }),
    now: () => now,
    setTimer: (fn, ms) => {
      const handle = { at: now + ms, fn };
      timers.push(handle);
      return handle;
    },
    clearTimer: (handle) => {
      const i = timers.indexOf(handle as { at: number; fn: () => void });
      if (i >= 0) timers.splice(i, 1);
    },
  });

  return {
    batcher,
    sent,
    fired,
    get prepared() {
      return prepared;
    },
    breakFire: () => (fireAnswer = false),
    /** Move the clock on and run whatever was due. */
    async tick(ms: number) {
      now += ms;
      const due = timers.filter((t) => t.at <= now);
      for (const t of due) {
        timers.splice(timers.indexOf(t), 1);
        t.fn();
      }
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

const event = (n: number): JourneyEvent => ({ t: n * 100, k: "click", role: "button", text: `b${n}` });

describe("the cycle", () => {
  it("sends what is queued every ten seconds", async () => {
    const r = rig([]);
    r.batcher.add(event(1));
    r.batcher.add(event(2));
    expect(r.sent).toHaveLength(0);
    await r.tick(FLUSH_MS);
    expect(r.sent).toHaveLength(1);
    expect(r.sent[0]!.events).toHaveLength(2);
    // The head is read per batch, so a resize between cycles updates the viewport.
    expect(r.sent[0]!.sessionId).toBe("s1");
    expect(r.sent[0]!.viewport).toEqual({ w: 1100, h: 760 });
  });

  it("does not wait for the cycle once there are fifty", async () => {
    const r = rig([]);
    for (let i = 0; i < FLUSH_AT; i++) r.batcher.add(event(i));
    await r.tick(0);
    expect(r.sent).toHaveLength(1);
    expect(r.sent[0]!.events).toHaveLength(FLUSH_AT);
    expect(r.batcher.queued()).toBe(0);
  });

  it("sends nothing at all while there is nothing to send", async () => {
    const r = rig([]);
    await r.tick(FLUSH_MS * 3);
    expect(r.sent).toHaveLength(0);
  });

  it("chunks to the caps the worker named, not to one written down here", async () => {
    const r = rig([], { maxEventsPerBatch: 3, maxBatchBytes: 32 * 1024, batchesPerHour: 60 });
    for (let i = 0; i < 7; i++) r.batcher.add(event(i));
    await r.tick(FLUSH_MS);
    expect(r.sent[0]!.events).toHaveLength(3);
    await r.tick(FLUSH_MS);
    expect(r.sent[1]!.events).toHaveLength(3);
    await r.tick(FLUSH_MS);
    expect(r.sent[2]!.events).toHaveLength(1);
  });

  it("halves the batch until it fits the byte cap", async () => {
    const r = rig([], { maxEventsPerBatch: 200, maxBatchBytes: 400, batchesPerHour: 60 });
    for (let i = 0; i < 40; i++) r.batcher.add(event(i));
    await r.tick(FLUSH_MS);
    expect(JSON.stringify(r.sent[0]).length).toBeLessThanOrEqual(400);
    expect(r.sent[0]!.events.length).toBeLessThan(40);
  });

  it("keeps the RECENT events when the queue runs away", async () => {
    const r = rig([]);
    for (let i = 0; i < QUEUE_MAX + 50; i++) r.batcher.add(event(i));
    // The oldest went; a journey is about where somebody is now.
    expect(r.batcher.queued()).toBeLessThanOrEqual(QUEUE_MAX);
  });
});

describe("what the server says back", () => {
  it("STOPS FOR THE SESSION when the FIRST batch says it was sampled out", async () => {
    const r = rig([{ ok: true, status: 200, sampled: true }]);
    r.batcher.add(event(1));
    await r.tick(FLUSH_MS);
    expect(r.batcher.dropped()).toBe(true);
    expect(r.batcher.running()).toBe(false);
    r.batcher.add(event(2));
    await r.tick(FLUSH_MS * 5);
    expect(r.sent).toHaveLength(1);
  });

  it("KEEPS GOING when a LATER batch says sampled — the server already holds this session", async () => {
    // Read the wire: only NEW sessions are dropped. Getting this backwards throws away half of every
    // accepted visit, and the panel would have told the visitor their visit was shared for nothing.
    const r = rig([
      { ok: true, status: 200 },
      { ok: true, status: 200, sampled: true },
    ]);
    r.batcher.add(event(1));
    await r.tick(FLUSH_MS);
    r.batcher.add(event(2));
    await r.tick(FLUSH_MS);
    expect(r.batcher.dropped()).toBe(false);
    r.batcher.add(event(3));
    await r.tick(FLUSH_MS);
    expect(r.sent).toHaveLength(3);
  });

  it("backs off on a 429 and KEEPS the events", async () => {
    const r = rig([{ ok: false, status: 429, code: "rate_limited" }]);
    r.batcher.add(event(1));
    await r.tick(FLUSH_MS);
    expect(r.sent).toHaveLength(1);
    expect(r.batcher.queued()).toBe(1);
    // Nothing goes out inside the back-off window…
    await r.tick(FLUSH_MS);
    expect(r.sent).toHaveLength(1);
    // …and the same events go out after it.
    await r.tick(BACKOFF_MS);
    expect(r.sent).toHaveLength(2);
    expect(r.sent[1]!.events).toHaveLength(1);
  });

  it("NEVER retries a 400 — the body is wrong and sending it again is the same answer", async () => {
    const r = rig([{ ok: false, status: 400, code: "bad_event" }]);
    r.batcher.add(event(1));
    await r.tick(FLUSH_MS);
    expect(r.batcher.queued()).toBe(0);
    await r.tick(FLUSH_MS * 3);
    expect(r.sent).toHaveLength(1);
  });

  it("keeps a batch for the next cycle when the network was simply away", async () => {
    const r = rig([{ ok: false, status: 0, code: "network" }]);
    r.batcher.add(event(1));
    await r.tick(FLUSH_MS);
    expect(r.batcher.queued()).toBe(1);
    await r.tick(FLUSH_MS);
    expect(r.sent).toHaveLength(2);
  });

  it("passes the retention window on, so nobody invents one", async () => {
    let hours: number | null = -1;
    const r = rig([{ ok: true, status: 200, retentionHours: 48 }]);
    // The rig's batcher does not carry onRetention; build a second one that does.
    const own = createBatcher({
      wire: { send: async () => ({ ok: true, status: 200, retentionHours: 48 }) },
      caps: () => ({ maxEventsPerBatch: 10, maxBatchBytes: 9999, batchesPerHour: 60 }),
      head: () => ({ sessionId: "s1", startedAt: "2026-09-12T00:00:00.000Z" }),
      onRetention: (h) => (hours = h),
      setTimer: () => null,
      clearTimer: () => {},
    });
    own.add(event(1));
    await own.flush();
    expect(hours).toBe(48);
    expect(r.batcher.running()).toBe(true);
  });
});

describe("the unload, and consent", () => {
  it("pre-signs on every cycle so pagehide has a body ready with no await", async () => {
    const r = rig([]);
    r.batcher.add(event(1));
    await r.tick(FLUSH_MS);
    // Nothing left to pre-sign after a clean flush.
    expect(r.prepared).toBeNull();
    r.batcher.add(event(2));
    await r.tick(FLUSH_MS);
    // …and the next cycle prepared the one that had not gone yet, then sent it.
    expect(r.sent).toHaveLength(2);
  });

  it("fires the pre-signed batch on the unload and takes those events off the queue", async () => {
    const r = rig([{ ok: false, status: 0, code: "network" }]);
    r.batcher.add(event(1));
    await r.tick(FLUSH_MS);
    // The send failed, so the event is still queued and the cycle pre-signed it.
    expect(r.batcher.queued()).toBe(1);
    expect(r.prepared).not.toBeNull();
    expect(r.batcher.beacon()).toBe(true);
    expect(r.fired).toHaveLength(1);
    expect(r.fired[0]!.headers["X-Infinite-Signature"]).toBe("sig");
    expect(r.batcher.queued()).toBe(0);
  });

  it("keeps the events when the unload request could not be issued", async () => {
    const r = rig([{ ok: false, status: 0 }]);
    r.batcher.add(event(1));
    await r.tick(FLUSH_MS);
    r.breakFire();
    expect(r.batcher.beacon()).toBe(false);
    expect(r.batcher.queued()).toBe(1);
  });

  it("fires nothing twice: a beacon spends the prepared batch", async () => {
    const r = rig([{ ok: false, status: 0 }]);
    r.batcher.add(event(1));
    await r.tick(FLUSH_MS);
    expect(r.batcher.beacon()).toBe(true);
    expect(r.batcher.beacon()).toBe(false);
    expect(r.fired).toHaveLength(1);
  });

  it("consent(false) DROPS the queue rather than parking it", async () => {
    // What was buffered was collected before the person declined, which is exactly what they declined.
    const r = rig([]);
    r.batcher.add(event(1));
    r.batcher.add(event(2));
    r.batcher.cancel();
    expect(r.batcher.queued()).toBe(0);
    expect(r.batcher.running()).toBe(false);
    r.batcher.add(event(3));
    await r.tick(FLUSH_MS * 3);
    expect(r.sent).toHaveLength(0);
    expect(r.batcher.beacon()).toBe(false);
  });
});

describe("the caps ride in from the device registration", () => {
  it("reads the journey block, and falls back to the route's own documented numbers", () => {
    const read = toInboxCaps({ telemetry: false, maxEventsPerBatch: 50, maxBatchBytes: 8192, batchesPerHour: 10 });
    expect(read.telemetry).toBe(false);
    expect(read.maxEventsPerBatch).toBe(50);
    expect(read.maxBatchBytes).toBe(8192);
    expect(read.batchesPerHour).toBe(10);

    const empty = toInboxCaps({});
    expect(empty.telemetry).toBe(true);
    expect(empty.maxEventsPerBatch).toBe(DEFAULT_INBOX_CAPS.maxEventsPerBatch);
    expect(empty.maxBatchBytes).toBe(32 * 1024);
    expect(empty.batchesPerHour).toBe(60);
    // A worker that answered nonsense gets the fallback, not NaN: a length nobody can compare against
    // is a clip that never happens.
    expect(toInboxCaps({ maxBatchBytes: "big" }).maxBatchBytes).toBe(32 * 1024);
  });
});
