/**
 * What is actually at stake in the loop is not "does it poll" but "does it ever have TWO requests in
 * flight": a drain marks items delivered at the worker, so two overlapping loops means one of them is
 * handed an item the other will never see. And what is at stake in the beacon is the opposite of an
 * optimisation — a beat from a hidden tab tells a stranger's browser that the owner is present when
 * they are not, which the embed then shows to a visitor.
 *
 * The wire's own two shapes are here too (the `presence` POST and the drain's `wait`/`kind` query),
 * because the loop is only as good as the request it makes.
 */
import { describe, expect, it, vi } from "vitest";
import { createLiveDrain, createPresenceBeacon, drainVerdict, quietRefusal, BEACON_MS, HOLD_SECONDS, QUIET_MS } from "../src/lib/inbox-live.js";
import { createRegistryClient, isRefusal } from "../src/registry/client.js";
import { SIGNATURE_HEADER } from "../src/registry/signed.js";

/** A drain whose answers this test hands out one at a time. */
function held() {
  const calls: { wait: number; resolve: (ok: boolean) => void }[] = [];
  const drain = (wait: number): Promise<boolean> =>
    new Promise<boolean>((resolve) => {
      calls.push({ wait, resolve });
    });
  return { calls, drain };
}

/** A sleep that records what it was asked to wait and resolves when the test says so. */
function fakeSleep() {
  const waits: number[] = [];
  const pending: (() => void)[] = [];
  const sleep = (ms: number): Promise<void> => {
    waits.push(ms);
    return new Promise<void>((resolve) => pending.push(resolve));
  };
  return { waits, sleep, wake: () => pending.shift()?.() };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("the live drain", () => {
  it("holds one request at a time: the next one is only asked for after the last answers", async () => {
    const { calls, drain } = held();
    const loop = createLiveDrain({ drain });
    loop.start();
    await settle();
    expect(calls).toHaveLength(1);
    expect(calls[0].wait).toBe(HOLD_SECONDS);

    // Still nothing new while the first is in flight — this is the whole point of the loop.
    await settle();
    expect(calls).toHaveLength(1);

    calls[0].resolve(true);
    await settle();
    expect(calls).toHaveLength(2);
    loop.stop();
  });

  it("backs off to sixty seconds after a refusal, and then tries again", async () => {
    const { calls, drain } = held();
    const { waits, sleep, wake } = fakeSleep();
    const loop = createLiveDrain({ drain, sleep });
    loop.start();
    await settle();

    calls[0].resolve(false);
    await settle();
    // No second request yet: a host that has just refused is not asked again in the same tick.
    expect(calls).toHaveLength(1);
    expect(waits).toEqual([QUIET_MS]);

    wake();
    await settle();
    expect(calls).toHaveLength(2);
    loop.stop();
  });

  it("does not sleep after a drain that worked — live means live", async () => {
    const { calls, drain } = held();
    const { waits, sleep } = fakeSleep();
    const loop = createLiveDrain({ drain, sleep });
    loop.start();
    await settle();
    calls[0].resolve(true);
    await settle();
    expect(waits).toEqual([]);
    expect(calls).toHaveLength(2);
    loop.stop();
  });

  it("asks for nothing more after stop(), even though the request in flight still answers", async () => {
    const { calls, drain } = held();
    const loop = createLiveDrain({ drain });
    loop.start();
    await settle();
    loop.stop();
    expect(loop.running).toBe(false);
    calls[0].resolve(true);
    await settle();
    expect(calls).toHaveLength(1);
  });

  it("is idempotent: a pane that mounts twice does not get two loops", async () => {
    const { calls, drain } = held();
    const loop = createLiveDrain({ drain });
    loop.start();
    loop.start();
    await settle();
    expect(calls).toHaveLength(1);
    loop.stop();
  });

  it("clamps the hold to what the worker clamps it to anyway", async () => {
    const { calls, drain } = held();
    const loop = createLiveDrain({ drain, hold: 600 });
    loop.start();
    await settle();
    expect(calls[0].wait).toBe(HOLD_SECONDS);
    loop.stop();
  });

  it("reads a result's verdict without knowing anything about the wire", () => {
    expect(drainVerdict({ ok: true, value: 1 })).toBe(true);
    expect(drainVerdict({ ok: false, code: "rate_limited", message: "no", status: 429 })).toBe(false);
    // "The flag is still dark" is not worth a banner; a rate limit is.
    expect(quietRefusal({ ok: false, code: "not_configured", message: "", status: 0 })).toBe(true);
    expect(quietRefusal({ ok: false, code: "unreachable", message: "", status: 0 })).toBe(true);
    expect(quietRefusal({ ok: false, code: "rate_limited", message: "", status: 429 })).toBe(false);
  });
});

describe("the presence beacon", () => {
  /** A `setInterval` this test drives by hand. */
  function fakeTimer() {
    let fn: (() => void) | null = null;
    let ms = 0;
    let cleared = 0;
    return {
      get ms() {
        return ms;
      },
      get cleared() {
        return cleared;
      },
      tick: () => fn?.(),
      setIntervalImpl: (f: () => void, every: number) => {
        fn = f;
        ms = every;
        return 1;
      },
      clearIntervalImpl: () => {
        cleared += 1;
        fn = null;
      },
    };
  }

  it("beats at once and then once a minute", () => {
    const beat = vi.fn();
    const timer = fakeTimer();
    const beacon = createPresenceBeacon({ beat, hidden: () => false, ...timer });
    beacon.start();
    // The tab has just been opened: the owner IS here, and waiting a minute to say so shows a visitor
    // "away" from somebody sitting in front of the app.
    expect(beat).toHaveBeenCalledTimes(1);
    expect(timer.ms).toBe(BEACON_MS);
    timer.tick();
    timer.tick();
    expect(beat).toHaveBeenCalledTimes(3);
    beacon.stop();
    expect(timer.cleared).toBe(1);
  });

  it("beats not at all while the tab is hidden, and again the moment it is not", () => {
    const beat = vi.fn();
    const timer = fakeTimer();
    let hidden = true;
    const beacon = createPresenceBeacon({ beat, hidden: () => hidden, ...timer });
    beacon.start();
    timer.tick();
    expect(beat).not.toHaveBeenCalled();
    hidden = false;
    timer.tick();
    expect(beat).toHaveBeenCalledTimes(1);
    beacon.stop();
  });

  it("keeps one timer whatever a caller does, and stopping twice clears once", () => {
    const timer = fakeTimer();
    const beacon = createPresenceBeacon({ beat: () => {}, hidden: () => false, ...timer });
    beacon.start();
    beacon.start();
    beacon.stop();
    beacon.stop();
    expect(timer.cleared).toBe(1);
  });
});

describe("the wire the loop and the beacon use", () => {
  const BASE = "https://api.example/infinite";

  function harness(answer: (url: string, init: RequestInit) => Response) {
    const calls: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
    const fetchImpl = (async (input: unknown, init: RequestInit = {}) => {
      calls.push({
        url: String(input),
        method: init.method ?? "GET",
        headers: (init.headers ?? {}) as Record<string, string>,
        body: init.body,
      });
      return answer(String(input), init);
    }) as unknown as typeof fetch;
    return {
      calls,
      client: createRegistryClient({
        appId: "iaa_abc",
        sign: async (message) => `sig(${message.split("\n").join("|")})`,
        fetchImpl,
        base: BASE,
        now: () => 1_757_000_000_000,
        nonce: "nonce-fixed-1",
      }),
    };
  }

  it("POSTs presence with a literal `{}` body, signed over that body", async () => {
    const { client, calls } = harness(() => new Response(null, { status: 204 }));
    expect((await client.presence()).ok).toBe(true);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url).toBe(`${BASE}/apps/iaa_abc/presence`);
    // The worker hashes the body it was sent; an empty body would be a different canonical string.
    expect(calls[0].body).toBe("{}");
    expect(calls[0].headers[SIGNATURE_HEADER]).toContain("POST|/infinite/apps/iaa_abc/presence");
  });

  it("names a rate-limited beat rather than throwing, and carries the wait", async () => {
    const { client } = harness(
      () => new Response(JSON.stringify({ error: "too many", code: "rate_limited", retryAfter: 30 }), { status: 429 }),
    );
    const result = await client.presence();
    expect(isRefusal(result) && result.code).toBe("rate_limited");
    expect(isRefusal(result) && result.retryAfter).toBe(30);
  });

  it("signs `wait` into the drain's query, because the query is part of the canonical string", async () => {
    const { client, calls } = harness(() => new Response(JSON.stringify({ items: [], cursor: null }), { status: 200 }));
    await client.drainInbox({ wait: 25 });
    const url = new URL(calls[0].url);
    expect(url.searchParams.get("wait")).toBe("25");
    expect(calls[0].headers[SIGNATURE_HEADER]).toContain(`${url.pathname}${url.search}`);
  });

  it("sends no `wait` at all for the unheld drain, which is what a first read is", async () => {
    const { client, calls } = harness(() => new Response(JSON.stringify({ items: [], cursor: null }), { status: 200 }));
    await client.drainInbox({ wait: 0 });
    expect(calls[0].url).toBe(`${BASE}/apps/iaa_abc/inbox`);
  });

  it("can ask for one kind — offered for the day there is a cursor per kind, unused by the pane", async () => {
    const { client, calls } = harness(() => new Response(JSON.stringify({ items: [], cursor: null }), { status: 200 }));
    await client.drainInbox({ kind: "lead" });
    expect(new URL(calls[0].url).searchParams.get("kind")).toBe("lead");
  });

  it("reads the retention the page carries, and the card's copy of it", async () => {
    const { client } = harness((url) =>
      url.includes("/inbox")
        ? new Response(JSON.stringify({ items: [], cursor: null, retention: "paid", retentionHours: 720 }), { status: 200 })
        : new Response(
            JSON.stringify({
              appId: "iaa_abc",
              ref: "ia_x",
              status: "claimed",
              hasPublicBundle: false,
              origin: null,
              ownerOnline: true,
              ownerSeenAt: "2026-09-11T12:00:00.000Z",
              retention: "free",
              retentionHours: 48,
            }),
            { status: 200 },
          ),
    );
    const page = await client.drainInbox();
    expect(page.ok && page.value.retention).toBe("paid");
    expect(page.ok && page.value.retentionHours).toBe(720);
    const card = await client.getApp();
    expect(card.ok && card.value.ownerOnline).toBe(true);
    expect(card.ok && card.value.retentionHours).toBe(48);
  });
});
