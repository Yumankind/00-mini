/**
 * THE THREE FAILURES A CONSOLE NEVER SAYS (2026-09-25): failed loads, failed requests and security-policy
 * violations, as `embed/src/journey/errors.ts` records them. Everything here is about what is KEPT: a URL
 * is origin + path, scrubbed; no query, no fragment, no credentials, no body, no header, ever.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanUrl, installErrorHook as installConsoleHook, ownCalls, resourceEvent, type ErrorHookOptions } from "../../embed/src/journey/errors.js";
import {
  cspEvent,
  failureOptions,
  installFailureWatch,
  requestEvent,
  responseStatusExposed,
  type FailureWatchOptions,
  type PerformanceObserverLike,
} from "../../embed/src/journey/failures.js";

/** Both halves, as `monitor/run.ts` installs them: the console and loads, then requests and the policy. */
function installErrorHook(opts: Omit<ErrorHookOptions, "failures"> & { failures?: FailureWatchOptions }): () => void {
  const a = installConsoleHook(opts);
  const b = opts.failures ? installFailureWatch({ target: opts.target, record: opts.record, ...(opts.own ? { own: opts.own } : {}), failures: opts.failures }) : () => {};
  return () => {
    a();
    b();
  };
}
import { EXTENDED_FAULTS_PER_PAGE, createJourney, type JourneyEvent } from "../../embed/src/journey/journey.js";
import { describe as describeEvent } from "../../embed/src/journey/render.js";
import { createBatcher } from "../../embed/src/journey/telemetry.js";

type Listener = (event: unknown) => void;

function target() {
  const listeners = new Map<string, Set<Listener>>();
  return {
    addEventListener(type: string, fn: Listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: Listener) {
      listeners.get(type)?.delete(fn);
    },
    fire(type: string, event: unknown) {
      listeners.get(type)?.forEach((fn) => fn(event));
    },
    count: (type: string) => listeners.get(type)?.size ?? 0,
  };
}

const ORIGIN = "https://shop.example";
const noStoredSecrets = (events: unknown[]): void => {
  const text = JSON.stringify(events);
  expect(text).not.toMatch(/\?/);
  expect(text).not.toContain("token=");
  expect(text).not.toContain("secret-body");
  expect(text).not.toContain("x-api-key");
  expect(text).not.toContain("ana@example.com");
  expect(text).not.toContain("pass@");
};

describe("cleanUrl", () => {
  it("keeps origin + path and drops the query, the fragment and credentials", () => {
    expect(cleanUrl("https://user:pass@cdn.example/img/a.png?token=abc#x")).toBe("https://cdn.example/img/a.png");
    expect(cleanUrl("/api/cart?coupon=SAVE", ORIGIN)).toBe("https://shop.example/api/cart");
  });

  it("scrubs a path like a message: an email or a long number is a person, not a route", () => {
    expect(cleanUrl("https://shop.example/orders/12345678/receipt")).toBe("https://shop.example/orders/[number]/receipt");
    expect(cleanUrl("https://shop.example/u/ana@example.com")).toBe("https://shop.example/u/[email]");
  });

  it("names a data:, blob: or javascript: URL by its scheme alone, and a CSP keyword as itself", () => {
    expect(cleanUrl("data:image/png;base64,AAAA")).toBe("data:");
    expect(cleanUrl("blob:https://shop.example/1234-5678")).toBe("blob:");
    expect(cleanUrl("inline")).toBe("inline");
    expect(cleanUrl("eval")).toBe("eval");
    expect(cleanUrl(42)).toBe("");
  });

  it("caps what it keeps at the wire's 200 characters", () => {
    expect(cleanUrl(`https://shop.example/${"a".repeat(400)}`).length).toBe(200);
  });
});

describe("the records", () => {
  it("groups a failed load by tag and URL shape, a request by method, URL shape and status", () => {
    expect(resourceEvent("IMG", "https://cdn.example/p/1.png").hash).toBe(resourceEvent("img", "https://cdn.example/p/2.png").hash);
    const a = requestEvent({ method: "get", url: "https://shop.example/api/item/1", status: 404 });
    const b = requestEvent({ method: "GET", url: "https://shop.example/api/item/2", status: 404 });
    const c = requestEvent({ method: "GET", url: "https://shop.example/api/item/2", status: 500 });
    expect(a.hash).toBe(b.hash);
    expect(a.hash).not.toBe(c.hash);
    expect(a).toMatchObject({ k: "request", method: "GET", status: 404 });
  });

  it("says each kind in words the owner and the agent read", () => {
    const t = 0;
    expect(describeEvent({ t, ...resourceEvent("img", "https://cdn.example/a.png") } as JourneyEvent)).toBe("failed to load img https://cdn.example/a.png");
    expect(describeEvent({ t, ...requestEvent({ method: "POST", url: "https://shop.example/api", status: 0 }) } as JourneyEvent)).toBe(
      "request failed POST https://shop.example/api → no answer",
    );
    expect(describeEvent({ t, ...cspEvent({ directive: "img-src", blocked: "https://evil.example/x.png?q=1" }) } as JourneyEvent)).toBe(
      "blocked by the site's security policy (img-src) https://evil.example/x.png",
    );
  });
});

describe("failed resource loads", () => {
  it("records the tag and the URL of an element that failed, with no query", () => {
    const win = target();
    const recorded: unknown[] = [];
    installErrorHook({ target: win, console: {}, record: (e) => recorded.push(e), failures: { origin: ORIGIN } });
    win.fire("error", { target: { tagName: "IMG", src: "https://cdn.example/hero.jpg?sig=secret-body" } });
    win.fire("error", { target: { tagName: "LINK", href: "/styles.css?v=3" } });
    expect(recorded).toEqual([
      expect.objectContaining({ k: "resource", tag: "img", url: "https://cdn.example/hero.jpg" }),
      expect.objectContaining({ k: "resource", tag: "link", url: "https://shop.example/styles.css" }),
    ]);
    noStoredSecrets(recorded);
  });

  it("skips our own files, and without `failures` records nothing (never a bogus \"error\")", () => {
    const win = target();
    const recorded: unknown[] = [];
    installErrorHook({
      target: win,
      console: {},
      record: (e) => recorded.push(e),
      failures: { origin: ORIGIN, ignore: (u) => u.startsWith("https://mini.0-0.chat") },
    });
    win.fire("error", { target: { tagName: "SCRIPT", src: "https://mini.0-0.chat/m/visitor.js" } });
    expect(recorded).toEqual([]);

    const plain = target();
    const old: unknown[] = [];
    installErrorHook({ target: plain, console: {}, record: (e) => old.push(e) });
    plain.fire("error", { target: { tagName: "IMG", src: "https://cdn.example/a.png" } });
    expect(old).toEqual([]);
  });
});

/** A PerformanceObserver double the test feeds by hand. */
function fakeObserver() {
  const live: { cb: (list: { getEntries(): unknown[] }) => void; opts?: Record<string, unknown> }[] = [];
  const PO = class {
    entry: (typeof live)[number];
    constructor(cb: (list: { getEntries(): unknown[] }) => void) {
      this.entry = { cb };
      live.push(this.entry);
    }
    observe(opts: Record<string, unknown>) {
      this.entry.opts = opts;
    }
    disconnect() {
      live.splice(live.indexOf(this.entry), 1);
    }
  } as unknown as PerformanceObserverLike;
  return { PO, emit: (entries: unknown[]) => live.forEach((o) => o.cb({ getEntries: () => entries })), live };
}

describe("failed requests from resource timing (status exposed)", () => {
  it("records 4xx/5xx fetch and XHR entries, and nothing that is a load or a success", () => {
    const po = fakeObserver();
    const recorded: unknown[] = [];
    const scope = { fetch: () => Promise.resolve({ status: 200 }) };
    const originalFetch = scope.fetch;
    installErrorHook({
      target: target(),
      console: {},
      record: (e) => recorded.push(e),
      failures: { origin: ORIGIN, PerformanceObserver: po.PO, statusExposed: true, scope },
    });
    // Nothing is wrapped when the browser exposes the status.
    expect(scope.fetch).toBe(originalFetch);
    expect(po.live[0]!.opts).toEqual({ type: "resource", buffered: true });
    po.emit([
      { initiatorType: "fetch", name: "https://shop.example/api/cart?token=abc", responseStatus: 500, duration: 120.4 },
      { initiatorType: "xmlhttprequest", name: "https://api.other.example/v1/x", responseStatus: 404, duration: 30 },
      { initiatorType: "fetch", name: "https://shop.example/api/ok", responseStatus: 200, duration: 10 },
      { initiatorType: "img", name: "https://cdn.example/a.png", responseStatus: 404, duration: 10 },
      // A same-origin request that never started answering: a network failure.
      { initiatorType: "fetch", name: "https://shop.example/api/down", responseStatus: 0, responseStart: 0, duration: 5 },
      // A cross-origin 0 is an opaque answer, not a failure.
      { initiatorType: "fetch", name: "https://cdn.other.example/x", responseStatus: 0, responseStart: 0, duration: 5 },
    ]);
    expect(recorded).toEqual([
      expect.objectContaining({ k: "request", url: "https://shop.example/api/cart", status: 500, dur: 120 }),
      expect.objectContaining({ k: "request", url: "https://api.other.example/v1/x", status: 404, dur: 30 }),
      expect.objectContaining({ k: "request", url: "https://shop.example/api/down", status: 0 }),
    ]);
    expect((recorded[0] as { method?: string }).method).toBeUndefined();
    noStoredSecrets(recorded);
  });

  it("never reports our own calls (the registry, the product host)", () => {
    const po = fakeObserver();
    const recorded: unknown[] = [];
    installErrorHook({
      target: target(),
      console: {},
      record: (e) => recorded.push(e),
      failures: { origin: ORIGIN, PerformanceObserver: po.PO, statusExposed: true, ignore: (u) => u.startsWith("https://brain.deployd.network") },
    });
    po.emit([{ initiatorType: "fetch", name: "https://brain.deployd.network/infinite/apps/x/telemetry", responseStatus: 429 }]);
    expect(recorded).toEqual([]);
  });
});

describe("failed requests, the fallback wrap (status not exposed)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("calls the page's fetch first, returns ITS promise, and reads the status alone", async () => {
    const touched: string[] = [];
    const response = {
      status: 503,
      get headers() {
        touched.push("headers");
        return {};
      },
      json() {
        touched.push("json");
        return Promise.resolve({});
      },
      text() {
        touched.push("text");
        return Promise.resolve("secret-body");
      },
      get body() {
        touched.push("body");
        return null;
      },
      clone() {
        touched.push("clone");
        return this;
      },
    };
    const promise = Promise.resolve(response);
    const calls: unknown[][] = [];
    const scope: { fetch: unknown } = {
      fetch: (...args: unknown[]) => {
        calls.push(args);
        return promise;
      },
    };
    const recorded: unknown[] = [];
    const undo = installErrorHook({ target: target(), console: {}, record: (e) => recorded.push(e), failures: { origin: ORIGIN, statusExposed: false, scope } });
    const answer = (scope.fetch as (...a: unknown[]) => unknown)("/api/pay?card=4111111111111111", {
      method: "post",
      headers: { "x-api-key": "k" },
      body: "secret-body",
    });
    expect(answer).toBe(promise);
    expect(calls[0]![0]).toBe("/api/pay?card=4111111111111111");
    await promise;
    await Promise.resolve();
    expect(recorded).toEqual([expect.objectContaining({ k: "request", method: "POST", url: "https://shop.example/api/pay", status: 503 })]);
    expect(touched).toEqual([]);
    noStoredSecrets(recorded);
    undo();
    expect((scope.fetch as { name?: string }).name).not.toBe("wrapped");
  });

  it("records a request that never answered, and never one the page aborted", async () => {
    const scope: { fetch: unknown } = {
      fetch: (url: string) =>
        url.includes("abort") ? Promise.reject(Object.assign(new Error("x"), { name: "AbortError" })) : Promise.reject(new TypeError("Failed to fetch")),
    };
    const recorded: unknown[] = [];
    installErrorHook({ target: target(), console: {}, record: (e) => recorded.push(e), failures: { origin: ORIGIN, statusExposed: false, scope } });
    const f = scope.fetch as (u: string) => Promise<unknown>;
    await expect(f("/down")).rejects.toThrow("Failed to fetch");
    await expect(f("/abort")).rejects.toThrow("x");
    await Promise.resolve();
    expect(recorded).toEqual([expect.objectContaining({ k: "request", method: "GET", url: "https://shop.example/down", status: 0 })]);
  });

  it("wraps XHR open/send call-through, reports 4xx/5xx and no answer, not an abort, and puts them back", () => {
    class Xhr {
      status = 0;
      listeners = new Map<string, (() => void)[]>();
      opened: unknown[] = [];
      open(...args: unknown[]) {
        this.opened = args;
      }
      send() {}
      addEventListener(type: string, fn: () => void) {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
      }
      emit(type: string) {
        this.listeners.get(type)?.forEach((fn) => fn());
      }
    }
    const origOpen = Xhr.prototype.open;
    const origSend = Xhr.prototype.send;
    const recorded: unknown[] = [];
    const undo = installErrorHook({ target: target(), console: {}, record: (e) => recorded.push(e), failures: { origin: ORIGIN, statusExposed: false, scope: { XMLHttpRequest: Xhr } } });
    const a = new Xhr();
    a.open("PUT", "/api/profile?email=ana@example.com");
    expect(a.opened).toEqual(["PUT", "/api/profile?email=ana@example.com"]);
    a.send();
    a.status = 422;
    a.emit("loadend");
    const b = new Xhr();
    b.open("GET", "/api/slow");
    b.send();
    b.emit("abort");
    b.emit("loadend");
    expect(recorded).toEqual([expect.objectContaining({ k: "request", method: "PUT", url: "https://shop.example/api/profile", status: 422 })]);
    noStoredSecrets(recorded);
    undo();
    expect(Xhr.prototype.open).toBe(origOpen);
    expect(Xhr.prototype.send).toBe(origSend);
  });
});

describe("security-policy violations", () => {
  it("records the directive, the blocked URL without its query and the source file", () => {
    const win = target();
    const recorded: unknown[] = [];
    const undo = installErrorHook({ target: win, console: {}, record: (e) => recorded.push(e), failures: { origin: ORIGIN } });
    win.fire("securitypolicyviolation", {
      effectiveDirective: "script-src-elem",
      blockedURI: "https://tracker.example/t.js?uid=12345678",
      sourceFile: "https://shop.example/app.js?v=9",
      lineNumber: 12,
      disposition: "enforce",
    });
    win.fire("securitypolicyviolation", { effectiveDirective: "img-src", blockedURI: "https://x.example/a.png", disposition: "report" });
    expect(recorded).toEqual([
      expect.objectContaining({ k: "csp", dir: "script-src-elem", url: "https://tracker.example/t.js", src: "https://shop.example/app.js", line: 12 }),
    ]);
    noStoredSecrets(recorded);
    expect(win.count("securitypolicyviolation")).toBe(1);
    undo();
    expect(win.count("securitypolicyviolation")).toBe(0);
  });
});

describe("the ring keeps them like errors", () => {
  it("folds a repeat into a count, and keeps at most EXTENDED_FAULTS_PER_PAGE distinct ones", () => {
    const journey = createJourney({ ref: "ia_test", now: () => 0 });
    journey.record(resourceEvent("img", "https://cdn.example/a.png"));
    expect(journey.record(resourceEvent("img", "https://cdn.example/a.png"))).toBeNull();
    expect(journey.page()[0]!.count).toBe(2);
    for (let i = 0; i < EXTENDED_FAULTS_PER_PAGE + 10; i++) journey.record(resourceEvent("img", `https://cdn.example/${"x".repeat(i + 1)}.png`));
    expect(journey.page().filter((e) => e.k === "resource").length).toBe(EXTENDED_FAULTS_PER_PAGE);
  });
});

describe("one failure, one record", () => {
  it("drops the element's failed load of a URL the policy blocked on this page load, and keeps an unrelated one", () => {
    let now = 1_000;
    const journey = createJourney({ ref: "ia_test", now: () => now });
    journey.record(cspEvent({ directive: "img-src", blocked: "https://ads.example/p.gif?x=1" }));
    now += 5;
    expect(journey.record(resourceEvent("img", "https://ads.example/p.gif"))).toBeNull();
    expect(journey.record(resourceEvent("img", "https://cdn.example/other.png"))).not.toBeNull();
    // Chrome can fire the element's error seconds after the policy's event.
    now += 5_000;
    expect(journey.record(resourceEvent("img", "https://ads.example/p.gif"))).toBeNull();
    expect(journey.page().map((e) => e.k)).toEqual(["csp", "resource"]);
  });
});

describe("a worker that predates the new kinds", () => {
  it("drops them after its bad_event and sends the rest", async () => {
    const sent: JourneyEvent[][] = [];
    let first = true;
    const batcher = createBatcher({
      wire: {
        send: async (batch) => {
          sent.push(batch.events);
          if (first) {
            first = false;
            return { ok: false, status: 400, code: "bad_event" };
          }
          return { ok: true };
        },
      },
      caps: () => ({ maxEventsPerBatch: 200, maxBatchBytes: 32_000, batchesPerHour: 60 }),
      head: () => ({ sessionId: "s1", startedAt: new Date(0).toISOString() }),
      setTimer: () => 0,
      clearTimer: () => {},
    });
    batcher.add({ t: 1, k: "page", path: "/" });
    batcher.add({ t: 2, ...(resourceEvent("img", "https://cdn.example/a.png") as Omit<JourneyEvent, "t">) });
    await batcher.flush();
    expect(batcher.queued()).toBe(1);
    batcher.add({ t: 3, ...(cspEvent({ directive: "img-src", blocked: "https://x.example/" }) as Omit<JourneyEvent, "t">) });
    expect(batcher.queued()).toBe(1);
    await batcher.flush();
    expect(sent[1]!.map((e) => e.k)).toEqual(["page"]);
  });
});

describe("failureOptions", () => {
  it("skips the product host and the registry's origin, and reads the status support from the browser", () => {
    const opts = failureOptions("https://mini.0-0.chat", "https://brain.deployd.network/infinite", ORIGIN);
    expect(opts.ignore!("https://mini.0-0.chat/m/visitor.js")).toBe(true);
    expect(opts.ignore!("https://brain.deployd.network/infinite/apps/x")).toBe(true);
    expect(opts.ignore!("https://shop.example/api")).toBe(false);
    expect(ownCalls("https://mini.0-0.chat", "https://infinite-registry.invalid/infinite")("https://mini.0-0.chat/e/x.js")).toBe(true);
    expect(responseStatusExposed({ PerformanceResourceTiming: { prototype: { responseStatus: 0 } } })).toBe(true);
    expect(responseStatusExposed({ PerformanceResourceTiming: { prototype: {} } })).toBe(false);
    expect(responseStatusExposed(null)).toBe(false);
  });
});
