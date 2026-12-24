/**
 * THE REASSURANCE AFTER A SERVER ERROR.
 *
 * *"reassure the user if an error is found (specially network errors like 500 or 500 range) — with a bubble
 * message from the chat button/face … The user may click to open to see more info and optionally add a
 * feedback message with the error."* What these pin, all of it pure:
 *
 *   · which faults qualify: a 5xx from this site or its own API, or an uncaught error in a script of the site's
 *     own (2026-09-28); never a 4xx, a no-answer, a third party, a `console.error` line, a cross-origin
 *     "Script error.", or our own widget;
 *   · the words: "We've let the site's team know" only where the registry stamped `errorAlerts: true`;
 *   · nothing at all with the switch off or sending not allowed (monitoring off, Do-Not-Track, consent);
 *   · the batcher reports a batch as delivered only when the door accepted it into a kept session;
 *   · where it speaks: a bubble with the panel closed, a status row with it open, never on the owner's
 *     setup screens, once per page, three a tab;
 *   · the note: plain text, 1 to 1000 characters, and posted onto THAT fault, signed.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { faultToReassure, pageFault, scriptFault } from "../../embed/src/journey/reassure-rule.js";
import { installErrorHook } from "../../embed/src/journey/errors.js";
import { createJourney } from "../../embed/src/journey/journey.js";
import { createBatcher, type TelemetryAnswer } from "../../embed/src/journey/telemetry.js";
import type { JourneyEvent } from "../../embed/src/journey/journey.js";
import {
  NOTE_MAX,
  SESSION_CAP,
  checkNote,
  faultFacts,
  markShown,
  placement,
  sendNote,
  shownCount,
} from "../../embed/src/reassure/model.js";
import { DEFAULT_TOOLS, toolOn, validateSiteConfig } from "../../embed/src/site-config.js";

const ORIGIN = "https://www.shop.example";
const req = (status: number, url: string, extra: Partial<JourneyEvent> = {}): JourneyEvent => ({ t: 1200, k: "request", url, status, hash: "q1", ...extra });

describe("which faults qualify", () => {
  it("a server error from this site, its apex, or its own API", () => {
    expect(pageFault(req(500, "https://www.shop.example/api/cart"), ORIGIN)).toBe(true);
    expect(pageFault(req(502, "https://shop.example/checkout"), ORIGIN)).toBe(true);
    expect(pageFault(req(503, "https://api.shop.example/v1/pay"), ORIGIN)).toBe(true);
    expect(pageFault(req(599, "https://api.shop.example/v1/pay"), ORIGIN)).toBe(true);
    expect(pageFault(req(504, "http://localhost:5173/api"), "http://localhost:5173")).toBe(true);
  });

  it("never a 4xx, a request that got no answer, or a status outside 5xx", () => {
    for (const status of [0, 200, 301, 400, 401, 404, 422, 429, 499, 600]) {
      expect(pageFault(req(status, "https://www.shop.example/api/cart"), ORIGIN), String(status)).toBe(false);
    }
  });

  it("never a third party (a tracker, an ad network, a CDN), nor a look-alike domain", () => {
    expect(pageFault(req(503, "https://tracker.example/collect"), ORIGIN)).toBe(false);
    expect(pageFault(req(500, "https://cdn.jsdelivr.net/x.js"), ORIGIN)).toBe(false);
    expect(pageFault(req(500, "https://evilshop.example/api"), ORIGIN)).toBe(false);
    expect(pageFault(req(500, "https://shop.example.evil.test/api"), ORIGIN)).toBe(false);
  });

  it("never a JavaScript error, a failed load or a policy block, and never a request without a URL", () => {
    expect(pageFault({ k: "error", status: 500, url: "https://www.shop.example/app.js" }, ORIGIN)).toBe(false);
    expect(pageFault({ k: "resource", status: 500, url: "https://www.shop.example/a.png" }, ORIGIN)).toBe(false);
    expect(pageFault({ k: "csp", url: "https://www.shop.example/a.js" }, ORIGIN)).toBe(false);
    expect(pageFault({ k: "request", status: 500 }, ORIGIN)).toBe(false);
    expect(pageFault(req(500, "not a url"), ORIGIN)).toBe(false);
  });

  it("an error the page did not catch, thrown by a script on this site, its apex or a subdomain", () => {
    const thrown = (src: string, msg = "TypeError: x is undefined"): JourneyEvent => ({ t: 900, k: "error", msg, src, hash: "e1", uncaught: true });
    expect(scriptFault(thrown("https://www.shop.example/app.js"), ORIGIN)).toBe(true);
    expect(scriptFault(thrown("https://shop.example/js/cart.js"), ORIGIN)).toBe(true);
    expect(scriptFault(thrown("https://static.shop.example/bundle.js"), ORIGIN)).toBe(true);
    // A console.error line is the page talking about itself, not the page breaking.
    const logged: JourneyEvent = { t: 900, k: "error", msg: "TypeError: x is undefined", src: "https://www.shop.example/app.js", hash: "e1" };
    expect(scriptFault(logged, ORIGIN)).toBe(false);
    // A third party's script, a look-alike domain, our own widget, a file-less error.
    expect(scriptFault(thrown("https://www.googletagmanager.com/gtm.js"), ORIGIN)).toBe(false);
    expect(scriptFault(thrown("https://shop.example.evil.test/x.js"), ORIGIN)).toBe(false);
    expect(scriptFault(thrown("00mini"), ORIGIN)).toBe(false);
    expect(scriptFault({ k: "error", msg: "boom", uncaught: true }, ORIGIN)).toBe(false);
    // "Script error." is what a browser hands over for a CROSS-ORIGIN script: never shown to be ours.
    expect(scriptFault(thrown("https://www.shop.example/app.js", "Script error."), ORIGIN)).toBe(false);
    expect(scriptFault(thrown("https://www.shop.example/app.js", "Uncaught Script error"), ORIGIN)).toBe(false);
    // A warn is never uncaught, and neither is anything else.
    expect(scriptFault({ ...thrown("https://www.shop.example/app.js"), k: "warn" }, ORIGIN)).toBe(false);
    expect(faultToReassure([logged, thrown("https://www.shop.example/app.js")], { on: true, sharing: true, origin: ORIGIN })).toMatchObject({ k: "error", uncaught: true });
    expect(faultToReassure([thrown("https://www.shop.example/app.js")], { on: true, sharing: false, origin: ORIGIN })).toBeNull();
  });

  it("the error hook marks window.onerror and unhandledrejection as uncaught, and console.error not", () => {
    const listeners: Record<string, (e: unknown) => void> = {};
    const target = { addEventListener: (type: string, fn: (e: unknown) => void) => void (listeners[type] = fn), removeEventListener: () => {} };
    const recorded: Omit<JourneyEvent, "t">[] = [];
    const con = { error: (..._a: unknown[]) => {}, warn: (..._a: unknown[]) => {} };
    const undo = installErrorHook({ target, console: con, record: (e) => recorded.push(e), own: (src) => src.startsWith("https://00mini.app") });
    listeners.error!({ message: "TypeError: a is null", filename: "https://www.shop.example/app.js?v=3", lineno: 12 });
    listeners.unhandledrejection!({ reason: Object.assign(new Error("fetch failed"), { stack: "Error: fetch failed\n    at load (https://www.shop.example/cart.js:4:9)" }) });
    con.error("logged on purpose");
    con.warn("a warning");
    listeners.error!({ message: "boom", filename: "https://00mini.app/e.js", lineno: 1 });
    undo();
    expect(recorded[0]).toMatchObject({ k: "error", src: "https://www.shop.example/app.js", line: 12, uncaught: true });
    expect(recorded[1]).toMatchObject({ k: "error", src: "https://www.shop.example/cart.js", uncaught: true });
    expect(recorded[2]).toMatchObject({ k: "error", msg: "logged on purpose" });
    expect(recorded[2]!.uncaught).toBeUndefined();
    expect(recorded[3]!.uncaught).toBeUndefined();
    // Ours is tagged `00mini`, uncaught or not, and so never qualifies.
    expect(recorded[4]).toMatchObject({ src: "00mini", uncaught: true });
    expect(scriptFault({ t: 0, ...recorded[4]! } as JourneyEvent, ORIGIN)).toBe(false);
  });

  it("a burst of the same error is one record, and so at most one reassurance", () => {
    const seen: JourneyEvent[] = [];
    const journey = createJourney({ ref: "ia_test_reassure", onEvent: (e) => seen.push(e) });
    for (let i = 0; i < 40; i++) journey.record({ k: "error", msg: "TypeError: a is null", src: "https://www.shop.example/app.js", hash: "h1", uncaught: true });
    const faults = seen.filter((e) => scriptFault(e, ORIGIN));
    expect(faults).toHaveLength(1);
    expect(faults[0]!.count).toBe(40);
  });

  it("gives nothing with the switch off or sending not allowed, and the first qualifying fault otherwise", () => {
    const events = [{ t: 0, k: "page", path: "/" } as JourneyEvent, req(404, `${ORIGIN}/a`), req(502, `${ORIGIN}/api`, { hash: "x" }), req(503, `${ORIGIN}/b`)];
    expect(faultToReassure(events, { on: false, sharing: true, origin: ORIGIN })).toBeNull();
    expect(faultToReassure(events, { on: true, sharing: false, origin: ORIGIN })).toBeNull();
    expect(faultToReassure(events, { on: true, sharing: true, origin: ORIGIN })).toMatchObject({ status: 502, hash: "x" });
    expect(faultToReassure(events.slice(0, 2), { on: true, sharing: true, origin: ORIGIN })).toBeNull();
  });
});

describe("the switch (tools.reassure)", () => {
  it("is on by default and off only for a real false", () => {
    expect(DEFAULT_TOOLS.reassure).toBe(true);
    expect(toolOn(validateSiteConfig({}).config, "reassure")).toBe(true);
    expect(toolOn(validateSiteConfig({ tools: { reassure: false } }).config, "reassure")).toBe(false);
  });

  it("is read by the loader beside the consent rule, and the module is fetched only after a delivery", () => {
    const loader = readFileSync(new URL("../../embed/src/loader.ts", import.meta.url), "utf8");
    expect(loader).toContain('faultToReassure(events, { on: toolOn(config, "reassure"), sharing: sharing(), origin })');
    expect(loader).toMatch(/onDelivered: \(events\) => \{[\s\S]*loadModule<ReassureModule>\(productHost, REASSURE_MODULE\)/);
    // `sharing` is `telemetryAllowed`: monitoring on, a registry, no DNT/GPC, the banner not having said no.
    expect(loader).toMatch(/const sharing = \(\): boolean =>\s*telemetryAllowed\(/);
  });
});

describe("the batcher says what was delivered, and only that", () => {
  const rig = (answers: TelemetryAnswer[]) => {
    const delivered: JourneyEvent[][] = [];
    const batcher = createBatcher({
      wire: { send: async () => answers.shift() ?? { ok: true, status: 200 } },
      caps: () => ({ maxEventsPerBatch: 200, maxBatchBytes: 32 * 1024, batchesPerHour: 60 }),
      head: () => ({ sessionId: "s1", startedAt: "2026-09-28T14:00:00.000Z" }),
      setTimer: () => 0,
      clearTimer: () => {},
      onDelivered: (events) => delivered.push(events),
    });
    return { batcher, delivered };
  };

  it("hands over an accepted batch's events", async () => {
    const { batcher, delivered } = rig([{ ok: true, status: 200, sampled: false }]);
    batcher.add(req(502, `${ORIGIN}/api`));
    await batcher.flush();
    expect(delivered).toHaveLength(1);
    expect(delivered[0]![0]).toMatchObject({ k: "request", status: 502 });
  });

  it("not a refused, rate-limited or unanswered batch", async () => {
    for (const answer of [{ ok: false, status: 429 }, { ok: false, status: 400, code: "bad_event" }, { ok: false, status: 0 }, { ok: false, status: 503 }]) {
      const { batcher, delivered } = rig([answer]);
      batcher.add(req(502, `${ORIGIN}/api`));
      await batcher.flush();
      expect(delivered, JSON.stringify(answer)).toEqual([]);
    }
  });

  it("not a first batch the server sampled out (the visit was not kept), but a later sampled one (it was)", async () => {
    const first = rig([{ ok: true, status: 200, sampled: true }]);
    first.batcher.add(req(502, `${ORIGIN}/api`));
    await first.batcher.flush();
    expect(first.delivered).toEqual([]);

    const later = rig([{ ok: true, status: 200 }, { ok: true, status: 200, sampled: true }]);
    later.batcher.add({ t: 0, k: "page", path: "/" });
    await later.batcher.flush();
    later.batcher.add(req(502, `${ORIGIN}/api`));
    await later.batcher.flush();
    expect(later.delivered).toHaveLength(2);
  });
});

describe("where it speaks", () => {
  const base = { open: false, setup: false, launcher: true, shownHere: false, shownInSession: 0 };

  it("a bubble by the face with the panel closed, a status row with it open", () => {
    expect(placement(base)).toBe("bubble");
    expect(placement({ ...base, open: true })).toBe("row");
    // The row needs no launcher: it is in the conversation.
    expect(placement({ ...base, open: true, launcher: false })).toBe("row");
  });

  it("nowhere on the owner's setup screens, on a page the owner hid the widget on, or twice on one page", () => {
    expect(placement({ ...base, setup: true })).toBeNull();
    expect(placement({ ...base, setup: true, open: true })).toBeNull();
    expect(placement({ ...base, launcher: false })).toBeNull();
    expect(placement({ ...base, shownHere: true })).toBeNull();
  });

  it(`at most ${SESSION_CAP} a tab, counted in sessionStorage per site`, () => {
    const data = new Map<string, string>();
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    for (let i = 0; i < SESSION_CAP; i++) {
      expect(placement({ ...base, shownInSession: shownCount(store, "ia_1") })).toBe("bubble");
      markShown(store, "ia_1");
    }
    expect(shownCount(store, "ia_1")).toBe(SESSION_CAP);
    expect(placement({ ...base, shownInSession: shownCount(store, "ia_1") })).toBeNull();
    expect(shownCount(store, "ia_2")).toBe(0);
    // A browser that refuses storage: nothing counted, nothing thrown (the per-page rule still holds).
    const refusing = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    expect(shownCount(refusing, "ia_1")).toBe(0);
    expect(() => markShown(refusing, "ia_1")).not.toThrow();
    expect(shownCount(null, "ia_1")).toBe(0);
  });
});

describe("what the card says", () => {
  it("the status, the address and the time, from the fault alone", () => {
    const facts = faultFacts(req(502, "https://www.shop.example/api/cart", { t: 65_000 }), Date.UTC(2026, 8, 28, 14, 2, 0), "en-GB");
    expect(facts).toEqual({ script: false, status: 502, url: "https://www.shop.example/api/cart", time: "14:03" });
  });

  it("for a script of the site's own: the script's address, never a request's", () => {
    const facts = faultFacts({ t: 65_000, k: "error", msg: "TypeError", src: "https://www.shop.example/app.js", hash: "e", uncaught: true }, Date.UTC(2026, 8, 28, 14, 2, 0), "en-GB");
    expect(facts).toEqual({ script: true, status: 0, url: "https://www.shop.example/app.js", time: "14:03" });
  });

  it("says the team was told only where the registry stamped errorAlerts, and was reported otherwise", () => {
    const view = readFileSync(new URL("../../embed/src/reassure/view.ts", import.meta.url), "utf8");
    expect(view).toMatch(/alerted\s*\?\s*t\("Something may have gone wrong on this page\. We've let the site's team know\."\)\s*:\s*t\("Something may have gone wrong on this page\. It has been reported to the site's team\."\)/);
    const loader = readFileSync(new URL("../../embed/src/loader.ts", import.meta.url), "utf8");
    expect(loader).toContain("alerted: (remoteConfig?.config as { errorAlerts?: unknown } | null)?.errorAlerts === true,");
  });

  it("uses only keys every language file carries", () => {
    const view = readFileSync(new URL("../../embed/src/reassure/view.ts", import.meta.url), "utf8");
    const keys = JSON.parse(readFileSync(new URL("../../public/i18n/keys.json", import.meta.url), "utf8")) as string[];
    const used = [...view.matchAll(/(?<![\w$.])t\(\s*"((?:\\.|[^"\\])*)"/g)].map((m) => m[1]!.replace(/\\"/g, '"'));
    expect(used.length).toBeGreaterThanOrEqual(10);
    for (const key of used) expect(keys, key).toContain(key);
    // Honest words only: it was reported, and "we've let … know" only behind `alerted`; nobody was "contacted".
    expect(view).toContain("It has been reported to the site's team.");
    expect(view).not.toMatch(/contacted|we have let/i);
    expect(view.match(/t\("[^"]*We've let/g)).toHaveLength(1);
    // Calm: the nudge's own furniture, a status role, no alarm colour.
    expect(view).toContain('className: "mini-nudge mini-calm"');
    expect(view).toContain('bubble.setAttribute("role", "status")');
    expect(view).not.toMatch(/--mini-red|--mini-amber/);
  });
});

describe("the note", () => {
  it("is plain text of 1 to 1000 characters, trimmed, line breaks kept", () => {
    expect(checkNote("  The basket\r\nemptied.  ")).toEqual({ ok: true, text: "The basket\nemptied." });
    expect(checkNote("   ")).toEqual({ ok: false, reason: "empty" });
    expect(checkNote("x".repeat(NOTE_MAX + 1))).toEqual({ ok: false, reason: "long" });
    expect(checkNote("x".repeat(NOTE_MAX)).ok).toBe(true);
    for (const markup of ["<b>hi</b>", "</div>", "<!-- x", "<img src=x onerror=alert(1)>"]) {
      expect(checkNote(markup), markup).toEqual({ ok: false, reason: "markup" });
    }
    expect(checkNote("it took < 2 s, then 5 > 3").ok).toBe(true);
  });

  const host = (over: { appId?: string | null; headers?: Record<string, string> | null; status?: number; throws?: boolean } = {}) => {
    const calls: { url: string; init: RequestInit }[] = [];
    const signed: { method: string; url: string; body: string }[] = [];
    return {
      calls,
      signed,
      host: {
        fault: req(502, `${ORIGIN}/api/cart`, { t: 4321, hash: "ab12cd34" }),
        sessionId: "sess_1",
        registry: {
          apiBase: () => "https://api.example/infinite",
          state: () => ({ appId: over.appId === undefined ? "iaa_x" : over.appId }) as never,
          signFor: async (input: { method: string; url: string; body: string }) => {
            signed.push(input);
            return over.headers === undefined ? { "X-Infinite-Signature": "sig" } : over.headers;
          },
        },
        fetchImpl: (async (url: string, init: RequestInit) => {
          if (over.throws) throw new TypeError("offline");
          calls.push({ url, init });
          return new Response("{}", { status: over.status ?? 200 });
        }) as unknown as typeof fetch,
      },
    };
  };

  it("is posted onto THAT fault, signed with this browser's device key", async () => {
    const h = host();
    expect(await sendNote(h.host, "The basket emptied itself.")).toBe(true);
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0]!.url).toBe("https://api.example/infinite/apps/iaa_x/telemetry/note");
    expect(JSON.parse(h.calls[0]!.init.body as string)).toEqual({ sessionId: "sess_1", t: 4321, hash: "ab12cd34", note: "The basket emptied itself." });
    expect(h.calls[0]!.init.headers).toMatchObject({ "X-Infinite-Signature": "sig", "content-type": "application/json" });
    expect(h.calls[0]!.init.credentials).toBe("omit");
    // What was signed is exactly what was sent.
    expect(h.signed[0]).toEqual({ method: "POST", url: h.calls[0]!.url, body: h.calls[0]!.init.body });
  });

  it("is not sent without an app or a device, and reports a refusal or no network as not sent", async () => {
    const noApp = host({ appId: null });
    expect(await sendNote(noApp.host, "x")).toBe(false);
    expect(noApp.calls).toEqual([]);
    const noDevice = host({ headers: null });
    expect(await sendNote(noDevice.host, "x")).toBe(false);
    expect(noDevice.calls).toEqual([]);
    expect(await sendNote(host({ status: 409 }).host, "x")).toBe(false);
    expect(await sendNote(host({ status: 429 }).host, "x")).toBe(false);
    expect(await sendNote(host({ throws: true }).host, "x")).toBe(false);
  });
});
