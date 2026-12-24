/**
 * Neither is allowed to be interesting. The beacon counts each showing exactly once and drops
 * everything it cannot send; the wheel shows the payer first, turns no sooner than five seconds and
 * never turns at all while nobody is looking. The door itself is being built in the other repo as
 * this ships, so the case that matters most here is the one where it answers 404: what must happen
 * then is NOTHING, for the rest of the session, with no retry and no queue growing behind it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Sponsor } from "@00/agent-models";
import {
  IMPRESSIONS_PATH,
  IMPRESSION_BATCH,
  IMPRESSION_FLUSH_MS,
  ROTATION_PATH,
  SPONSOR_HOLD_MS,
  createImpressionQueue,
  createSponsorRotator,
  noteSponsorImpression,
  readRotationSponsors,
  resetSponsorRotation,
  sameSponsor,
  sponsorImpressionId,
  sponsorRotation,
  sponsoredImpressions,
  watchPageHideForImpressions,
  wireSponsoredImpressions,
} from "../src/lib/sponsored-impressions.js";

const ACME: Sponsor = { name: "Acme", id: "sp_123", url: "https://acme.example" };
const OTHER: Sponsor = { name: "Other Co", id: "sp_9", url: "https://other.example" };

/** A `fetch` that records what it was asked and answers whatever the test wants. */
function recorder(answer: (url: string) => Response) {
  const calls: { url: string; body: unknown; keepalive: boolean; auth: string | undefined }[] = [];
  const send = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      body: init?.body ? JSON.parse(String(init.body)) : null,
      keepalive: Boolean(init?.keepalive),
      auth: headers.get("authorization") ?? undefined,
    });
    return answer(url);
  });
  return { calls, send: send as unknown as typeof fetch };
}

const ok = (): Response => new Response(JSON.stringify({ accepted: 1, dropped: 0 }), { status: 200 });

describe("the id an impression is filed under", () => {
  it("takes the pool's own header, then the /s/ path, and never a name", () => {
    expect(sponsorImpressionId({ name: "Acme", id: "sp_123" })).toBe("sp_123");
    // The older pool: no header, but the sponsor's public page names the row.
    expect(sponsorImpressionId({ name: "Acme", url: "https://sponsoredtokens.com/s/spn_42" })).toBe("spn_42");
    expect(sponsorImpressionId({ name: "Acme", url: "https://sponsoredtokens.com/s/sp%2F1" })).toBe("sp/1");
    // Anything else is no id at all: an ordinary website, a deeper path, nothing.
    expect(sponsorImpressionId({ name: "Acme", url: "https://acme.example" })).toBe("");
    expect(sponsorImpressionId({ name: "Acme", url: "https://acme.example/s/a/b" })).toBe("");
    expect(sponsorImpressionId({ name: "Acme" })).toBe("");
    expect(sponsorImpressionId(null)).toBe("");
  });

  it("knows two sponsors apart by id where there is one, and by name where there is not", () => {
    expect(sameSponsor(ACME, { name: "Acme Inc", id: "sp_123" })).toBe(true);
    expect(sameSponsor(ACME, OTHER)).toBe(false);
    expect(sameSponsor({ name: "Acme" }, { name: "Acme" })).toBe(true);
    expect(sameSponsor({ name: "Acme" }, { name: "Other" })).toBe(false);
    expect(sameSponsor(ACME, null)).toBe(false);
  });
});

describe("the beacon queue", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("batches what it was given and sends it with the person's bearer", async () => {
    const { calls, send } = recorder(ok);
    const queue = createImpressionQueue({
      origin: () => "https://pool.example",
      token: async () => "sk-stp-1",
      send,
    });
    expect(queue.note({ kind: "line", sponsor: ACME, rowId: "r1", placement: "thread" })).toBe(true);
    expect(queue.note({ kind: "rotation", sponsor: OTHER, rowId: "r1" })).toBe(true);
    // Nothing has left yet: a batch waits for the two seconds or for the twentieth event.
    expect(calls).toHaveLength(0);
    expect(queue.pending()).toBe(2);
    await vi.advanceTimersByTimeAsync(IMPRESSION_FLUSH_MS);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`https://pool.example${IMPRESSIONS_PATH}`);
    expect(calls[0]!.auth).toBe("Bearer sk-stp-1");
    expect(calls[0]!.keepalive).toBe(false);
    const events = (calls[0]!.body as { events: Record<string, unknown>[] }).events;
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ kind: "line", sponsorId: "sp_123", placement: "thread" });
    expect(typeof events[0]!.at).toBe("string");
    // `rowId` is the dedupe key's third part and is NOT on the wire: the pool counts sponsors.
    expect(events[0]).not.toHaveProperty("rowId");
    expect(events[1]).toMatchObject({ kind: "rotation", sponsorId: "sp_9" });
    expect(queue.pending()).toBe(0);
  });

  it("leaves as soon as twenty are waiting, rather than at the two seconds", async () => {
    const { calls, send } = recorder(ok);
    const queue = createImpressionQueue({ origin: () => "https://pool.example", token: async () => "t", send });
    for (let i = 0; i < IMPRESSION_BATCH; i += 1) queue.note({ kind: "rotation", sponsor: ACME, rowId: `r${i}` });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    expect((calls[0]!.body as { events: unknown[] }).events).toHaveLength(IMPRESSION_BATCH);
  });

  it("counts one showing once, however many times the line is re-rendered", async () => {
    const { calls, send } = recorder(ok);
    const queue = createImpressionQueue({ origin: () => "https://pool.example", token: async () => "t", send });
    expect(queue.note({ kind: "line", sponsor: ACME, rowId: "r1" })).toBe(true);
    expect(queue.note({ kind: "line", sponsor: ACME, rowId: "r1" })).toBe(false);
    // The same sponsor under ANOTHER answer is another impression, and so is another kind.
    expect(queue.note({ kind: "line", sponsor: ACME, rowId: "r2" })).toBe(true);
    expect(queue.note({ kind: "rotation", sponsor: ACME, rowId: "r1" })).toBe(true);
    await vi.advanceTimersByTimeAsync(IMPRESSION_FLUSH_MS);
    expect((calls[0]!.body as { events: unknown[] }).events).toHaveLength(3);
  });

  it("sends nothing at all for a sponsor with no id, and nothing without a bearer", async () => {
    const { calls, send } = recorder(ok);
    const queue = createImpressionQueue({ origin: () => "https://pool.example", token: async () => null, send });
    expect(queue.note({ kind: "line", sponsor: { name: "Nameless" }, rowId: "r1" })).toBe(false);
    expect(queue.note({ kind: "line", sponsor: null, rowId: "r1" })).toBe(false);
    expect(queue.pending()).toBe(0);
    // One with an id is taken, and then dropped at the door for want of a credential.
    queue.note({ kind: "line", sponsor: ACME, rowId: "r1" });
    await vi.advanceTimersByTimeAsync(IMPRESSION_FLUSH_MS);
    expect(calls).toHaveLength(0);
    expect(queue.pending()).toBe(0);
  });

  /** THE CASE THIS SHIPS INTO: the worker has not built the door yet. */
  it("stops for the session on a 404, and never retries in a loop", async () => {
    const { calls, send } = recorder(() => new Response("no such route", { status: 404 }));
    const queue = createImpressionQueue({ origin: () => "https://pool.example", token: async () => "t", send });
    queue.note({ kind: "line", sponsor: ACME, rowId: "r1" });
    await vi.advanceTimersByTimeAsync(IMPRESSION_FLUSH_MS);
    expect(calls).toHaveLength(1);
    // Everything after it is refused before it is queued, so nothing accumulates behind a dead door.
    expect(queue.note({ kind: "line", sponsor: ACME, rowId: "r2" })).toBe(false);
    expect(queue.pending()).toBe(0);
    await vi.advanceTimersByTimeAsync(IMPRESSION_FLUSH_MS * 10);
    expect(calls).toHaveLength(1);
  });

  it("keeps running after an offline call, and simply loses that batch", async () => {
    const send = vi.fn(async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    const queue = createImpressionQueue({ origin: () => "https://pool.example", token: async () => "t", send });
    queue.note({ kind: "line", sponsor: ACME, rowId: "r1" });
    await vi.advanceTimersByTimeAsync(IMPRESSION_FLUSH_MS);
    expect(queue.pending()).toBe(0);
    // Not marked missing: the next answer's line is counted as usual.
    expect(queue.note({ kind: "line", sponsor: ACME, rowId: "r2" })).toBe(true);
  });

  it("counts nothing for a build with no pool", async () => {
    const { calls, send } = recorder(ok);
    const queue = createImpressionQueue({ origin: () => "", token: async () => "t", send });
    queue.note({ kind: "line", sponsor: ACME, rowId: "r1" });
    await vi.advanceTimersByTimeAsync(IMPRESSION_FLUSH_MS);
    expect(calls).toHaveLength(0);
  });

  it("flushes on pagehide with keepalive, through the tab's own queue", async () => {
    sponsoredImpressions.reset();
    const { calls, send } = recorder(ok);
    const original = globalThis.fetch;
    globalThis.fetch = send;
    wireSponsoredImpressions(async () => "sk-stp-2");
    const target = new EventTarget();
    const stop = watchPageHideForImpressions(target);
    try {
      expect(noteSponsorImpression({ kind: "line", sponsor: ACME, rowId: "r1" })).toBe(true);
      target.dispatchEvent(new Event("pagehide"));
      await vi.advanceTimersByTimeAsync(0);
      expect(calls).toHaveLength(1);
      expect(calls[0]!.keepalive).toBe(true);
      expect(calls[0]!.auth).toBe("Bearer sk-stp-2");
    } finally {
      stop();
      wireSponsoredImpressions(null);
      globalThis.fetch = original;
      sponsoredImpressions.reset();
    }
  });
});

describe("the wheel's sponsors, as the feed publishes them", () => {
  it("reads the rows and refuses what a browser would refuse", () => {
    const rows = readRotationSponsors({
      sponsors: [
        {
          id: "sp_1",
          name: "  Acme  ",
          url: "https://acme.example",
          handle: "X @acme",
          profileUrl: "https://x.com/acme",
          logoUrl: "https://acme.example/logo.png",
          anonymous: false,
        },
        { id: "sp_2", name: "Bad Link", url: "javascript:alert(1)" },
        { id: "sp_3", name: "Quiet", anonymous: true },
        { id: "sp_4", name: "   " },
        "not a row",
      ],
    });
    expect(rows).toEqual([
      { name: "Acme", id: "sp_1", url: "https://acme.example", handle: "X @acme", profileUrl: "https://x.com/acme" },
      { name: "Bad Link", id: "sp_2" },
    ]);
    expect(readRotationSponsors({})).toEqual([]);
    expect(readRotationSponsors(null)).toEqual([]);
  });

  it("asks the door once a minute, and remembers a 404 as no sponsors", async () => {
    resetSponsorRotation();
    const { calls, send } = recorder(() => new Response("nope", { status: 404 }));
    const original = globalThis.fetch;
    globalThis.fetch = send;
    try {
      expect(await sponsorRotation("https://pool.example", 1_000)).toEqual([]);
      expect(calls[0]!.url).toBe(`https://pool.example${ROTATION_PATH}?limit=8`);
      // Inside the minute nothing is asked again: twenty answers are not twenty 404s.
      expect(await sponsorRotation("https://pool.example", 30_000)).toEqual([]);
      expect(calls).toHaveLength(1);
      expect(await sponsorRotation("", 30_000)).toEqual([]);
      expect(calls).toHaveLength(1);
    } finally {
      globalThis.fetch = original;
      resetSponsorRotation();
    }
  });
});

describe("the rotator", () => {
  let clock = 0;
  const rotator = createSponsorRotator({ now: () => clock });

  beforeEach(() => {
    clock = 0;
    rotator.stop();
  });

  it("shows the payer first, and turns only once the five seconds are up", () => {
    const run = rotator.start(ACME);
    rotator.offer([OTHER, { name: "Third", id: "sp_3" }], run);
    expect(rotator.current()).toEqual({ sponsor: ACME, rotated: false });
    // A tick before the hold is up changes nothing: the paid line's first showing is not replaceable.
    clock = SPONSOR_HOLD_MS - 1;
    expect(rotator.tick(run)).toEqual({ sponsor: ACME, rotated: false });
    clock = SPONSOR_HOLD_MS;
    expect(rotator.tick(run)).toEqual({ sponsor: OTHER, rotated: true });
    clock += SPONSOR_HOLD_MS;
    expect(rotator.tick(run)).toEqual({ sponsor: { name: "Third", id: "sp_3" }, rotated: true });
    // A full turn comes back to the sponsor who actually paid, worded as the paid line again.
    clock += SPONSOR_HOLD_MS;
    expect(rotator.tick(run)).toEqual({ sponsor: ACME, rotated: false });
  });

  it("never turns when the feed answered nothing, or only the payer", () => {
    const run = rotator.start(ACME);
    clock = SPONSOR_HOLD_MS * 4;
    expect(rotator.tick(run)).toEqual({ sponsor: ACME, rotated: false });
    rotator.offer([{ name: "Acme Inc", id: "sp_123" }], run);
    clock += SPONSOR_HOLD_MS;
    expect(rotator.tick(run)).toEqual({ sponsor: ACME, rotated: false });
  });

  it("gives whoever is on the line their five seconds again when the tab comes back", () => {
    const run = rotator.start(ACME);
    rotator.offer([OTHER], run);
    clock = SPONSOR_HOLD_MS - 1_000;
    // Hidden for a minute: nothing is ticked, and the resume re-stamps the hold.
    clock += 60_000;
    rotator.resume(run);
    expect(rotator.tick(run)).toEqual({ sponsor: ACME, rotated: false });
    clock += SPONSOR_HOLD_MS;
    expect(rotator.tick(run)).toEqual({ sponsor: OTHER, rotated: true });
  });

  it("lets the line that is going down leave the line that took over alone", () => {
    const first = rotator.start(ACME);
    const second = rotator.start(OTHER);
    // The old line's unmount stops its own run, which is not the one on screen.
    rotator.stop(first);
    expect(rotator.current()).toEqual({ sponsor: OTHER, rotated: false });
    rotator.offer([ACME], first);
    clock = SPONSOR_HOLD_MS;
    expect(rotator.tick(first)).toBeNull();
    expect(rotator.tick(second)).toEqual({ sponsor: OTHER, rotated: false });
    rotator.stop(second);
    expect(rotator.current()).toBeNull();
  });

  it("answers a line only about its own answer's payer", () => {
    const run = rotator.start(ACME);
    rotator.offer([OTHER], run);
    expect(rotator.shownFor(ACME)).toEqual({ sponsor: ACME, rotated: false });
    expect(rotator.shownFor(OTHER)).toBeNull();
    expect(rotator.shownFor(null)).toBeNull();
    clock = SPONSOR_HOLD_MS;
    rotator.tick(run);
    // An older row asking about its own sponsor is told about the wheel it is on, not about itself.
    expect(rotator.shownFor(ACME)).toEqual({ sponsor: OTHER, rotated: true });
  });
});
