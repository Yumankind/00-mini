/**
 * THE DEMO'S REGISTRY, READ BY THE APP'S OWN CLIENT.
 *
 * ── WHY THE CLIENT IS IN THE TEST AND NOT A FIXTURE ────────────────────────────────────────────
 *
 * `src/demo/fake-registry.ts` exists so the REAL owner components can read what the REAL embed posted
 * (`OwnerView.vue` says why). Its whole value is that its answers are shaped like the worker's — and a
 * fake checked against a hand-written expectation beside it is a fake that agrees with its author.
 *
 * So every case below drives `createRegistryClient` from `src/registry/client.ts`, pointed at the fake
 * through the same `fetchImpl` seam a test of the real wire would use, and asserts on what the CLIENT
 * hands back: `listSites`, `listSessions`, `getSession`, `listErrors`, `drainInbox`, `reply`. If the
 * client's readers change shape, this file fails, which is exactly the day the demo would otherwise
 * start drawing an empty owner view for reasons nobody could see.
 *
 * The embed's side is exercised the same way, by POSTing the shapes `embed/src/registry/client.ts`
 * builds: a telemetry batch (whose `t` is milliseconds since the session started, not a stamp) and an
 * inbox item. What comes back out of the owner's reader has to be a session with a journey and a
 * conversation grouped by device — which is the whole contract between the two halves of `/demo`.
 */
import { describe, expect, it } from "vitest";
import { createRegistryClient, isRefusal } from "../src/registry/client.js";
import { conversationsFrom } from "../src/lib/inbox.js";
import {
  createDemoRegistry,
  demoApiBase,
  demoAppIdFor,
  demoDeviceIdFor,
  type DemoRegistry,
} from "../src/demo/fake-registry.js";

const ORIGIN = "https://demo.test";
const REF = "ia_kr4qm2_abcdefghijkl";
const APP = demoAppIdFor(REF);
const DEVICE = demoDeviceIdFor(REF);
const BASE = demoApiBase(ORIGIN);

/**
 * A HOST WHOSE `fetch` THROWS. Nothing in these cases may reach a network, and a stub that fell back
 * to a working `fetch` would hide a route the fake does not answer behind a real 404 from somewhere.
 */
function build(): { registry: DemoRegistry; host: { fetch: typeof fetch } } {
  const host = {
    fetch: (() => {
      throw new Error("the demo registry let a request through to the network");
    }) as unknown as typeof fetch,
  };
  const registry = createDemoRegistry({ origin: ORIGIN, ref: REF, siteOrigin: ORIGIN, host });
  return { registry, host };
}

function client(host: { fetch: typeof fetch }) {
  return createRegistryClient({
    appId: APP,
    base: BASE,
    // The fake verifies nothing: there is no network here for a signature to protect a request from.
    sign: async () => "demo",
    fetchImpl: (...args: Parameters<typeof fetch>) => host.fetch(...args),
  });
}

/** One batch, exactly as `embed/src/journey/telemetry.ts` builds it. */
async function postTelemetry(
  host: { fetch: typeof fetch },
  batch: Record<string, unknown>,
): Promise<Response> {
  return await host.fetch(`${BASE}/apps/${APP}/telemetry`, { method: "POST", body: JSON.stringify(batch) });
}

const STARTED = "2026-09-12T10:00:00.000Z";

const VISIT = {
  sessionId: "ias_demo_1",
  startedAt: STARTED,
  viewport: { w: 1440, h: 900 },
  lang: "en-GB",
  referrerHost: "0-0.chat",
  events: [
    { t: 0, k: "page", path: "/demo" },
    { t: 4200, k: "page", path: "/demo/sessions" },
    { t: 9000, k: "click", sel: ".vela-cta", role: "link", text: "Book now" },
    { t: 12000, k: "scroll", depth: 75 },
    { t: 18000, k: "chat", who: "visitor", text: "do you do family sessions?" },
    { t: 21000, k: "error", msg: "booking.js: missing.confirm is not a function", src: "/demo/contact", line: 12, hash: "e1" },
  ],
};

describe("the embed's posts", () => {
  it("turn a telemetry batch into a session with its journey", async () => {
    const { host } = build();
    const answer = await postTelemetry(host, VISIT);
    expect(answer.status).toBe(200);
    expect(await answer.json()).toMatchObject({ ok: true, sampled: false });

    const page = await client(host).listSessions({ origin: ORIGIN });
    expect(isRefusal(page)).toBe(false);
    if (isRefusal(page)) return;
    expect(page.value.sessions).toHaveLength(1);
    const session = page.value.sessions[0]!;
    expect(session).toMatchObject({
      sessionId: "ias_demo_1",
      deviceId: DEVICE,
      origin: ORIGIN,
      pages: 2,
      clicks: 1,
      errors: 1,
      hasChat: true,
      lastPath: "/demo/sessions",
      lang: "en-GB",
    });
    expect(session.viewport).toEqual({ w: 1440, h: 900 });
    // `startedAt` is a stamp and `lastAt` is the last EVENT, not the moment the batch landed.
    expect(session.startedAt).toBe(STARTED);
    expect(session.lastAt).toBe("2026-09-12T10:00:21.000Z");
  });

  it("turn the batch's millisecond offsets into the stamps the owner's timeline reads", async () => {
    const { host } = build();
    await postTelemetry(host, VISIT);
    const detail = await client(host).getSession("ias_demo_1");
    expect(isRefusal(detail)).toBe(false);
    if (isRefusal(detail)) return;
    expect(detail.value.events).toHaveLength(6);
    expect(detail.value.events[0]).toEqual({ t: STARTED, k: "page", path: "/demo" });
    expect(detail.value.events[1]!.t).toBe("2026-09-12T10:00:04.200Z");
    expect(detail.value.events[3]).toMatchObject({ k: "scroll", depth: 75 });
    expect(detail.value.events[4]).toMatchObject({ k: "chat", who: "visitor" });
  });

  it("append a second batch to the same visit rather than starting another one", async () => {
    const { host } = build();
    await postTelemetry(host, VISIT);
    await postTelemetry(host, {
      ...VISIT,
      events: [{ t: 30000, k: "page", path: "/demo/faq" }],
    });
    const page = await client(host).listSessions();
    if (isRefusal(page)) throw new Error("refused");
    expect(page.value.sessions).toHaveLength(1);
    expect(page.value.sessions[0]!.pages).toBe(3);
    expect(page.value.sessions[0]!.lastPath).toBe("/demo/faq");
  });

  it("group the errors by signature, counting rather than repeating", async () => {
    const { host } = build();
    await postTelemetry(host, VISIT);
    await postTelemetry(host, {
      ...VISIT,
      sessionId: "ias_demo_2",
      events: [
        { t: 100, k: "error", msg: "booking.js: missing.confirm is not a function", src: "/demo/contact", line: 12, hash: "e1" },
        { t: 200, k: "error", msg: "gallery.js: cannot read length of null", hash: "e2" },
      ],
    });
    const rows = await client(host).listErrors();
    if (isRefusal(rows)) throw new Error("refused");
    expect(rows.value).toHaveLength(2);
    const first = rows.value.find((r) => r.hash === "e1")!;
    expect(first.count).toBe(2);
    expect(first.message).toContain("missing.confirm");
    expect(first.source).toBe("/demo/contact");
    expect(first.line).toBe(12);
    expect(first.sampleSessionId).toBe("ias_demo_1");
  });

  it("give an error with no hash of its own one, so one crash is one row", async () => {
    const { host } = build();
    await postTelemetry(host, {
      ...VISIT,
      events: [
        { t: 10, k: "error", msg: "the same thing" },
        { t: 20, k: "error", msg: "the same thing" },
      ],
    });
    const rows = await client(host).listErrors();
    if (isRefusal(rows)) throw new Error("refused");
    expect(rows.value).toHaveLength(1);
    expect(rows.value[0]!.count).toBe(2);
  });

  it("turn an inbox post into a conversation the owner's grouping can read", async () => {
    const { host } = build();
    const posted = await host.fetch(`${BASE}/apps/${APP}/inbox`, {
      method: "POST",
      body: JSON.stringify({
        kind: "lead",
        text: "can I talk to a human?",
        contact: { email: "rafa@vela.example" },
        transcript: "visitor: can I talk to a human?\nagent: what is the best way to reach you?",
        page: "/demo/contact",
      }),
    });
    expect(posted.status).toBe(201);
    expect(await posted.json()).toMatchObject({ mid: expect.stringContaining("iam_demo_") });

    const drained = await client(host).drainInbox();
    if (isRefusal(drained)) throw new Error("refused");
    expect(drained.value.items).toHaveLength(1);
    expect(drained.value.retention).toBe("free");
    const item = drained.value.items[0]!;
    expect(item).toMatchObject({ kind: "lead", deviceId: DEVICE, origin: ORIGIN, page: "/demo/contact" });
    expect(item.contact).toEqual({ email: "rafa@vela.example" });

    // And through the app's own grouping, which is what the sidebar and the timeline actually read.
    const [conversation] = conversationsFrom(drained.value.items);
    expect(conversation!.deviceId).toBe(DEVICE);
    expect(conversation!.contact).toEqual({ email: "rafa@vela.example" });
    expect(conversation!.open).toBe(true);
  });

  it("hand the visitor's own poll back the reply the owner sent", async () => {
    const { host } = build();
    await host.fetch(`${BASE}/apps/${APP}/inbox`, {
      method: "POST",
      body: JSON.stringify({ kind: "message", text: "are you open on Sundays?" }),
    });
    const drained = await client(host).drainInbox();
    if (isRefusal(drained)) throw new Error("refused");
    const mid = drained.value.items[0]!.mid;

    const replied = await client(host).reply(mid, "Not usually, but we can arrange it.");
    if (isRefusal(replied)) throw new Error("refused");
    expect(replied.value.mid).toBe(mid);

    const poll = await host.fetch(`${BASE}/apps/${APP}/devices/me/messages`);
    const body = (await poll.json()) as { ownerOnline: boolean; messages: { mid: string; reply: string }[] };
    expect(body.ownerOnline).toBe(true);
    expect(body.messages[0]).toMatchObject({ mid, reply: "Not usually, but we can arrange it." });
  });
});

describe("the owner's reads", () => {
  it("say nothing at all about a website nobody has visited", async () => {
    const { host } = build();
    const sites = await client(host).listSites();
    if (isRefusal(sites)) throw new Error("refused");
    // An empty list, not a row of zeros: "nothing from your websites yet" is the truth, and a site
    // with 0 visits is a claim that somebody is counting.
    expect(sites.value.sites).toEqual([]);
    expect(sites.value.retentionHours).toBe(48);
  });

  it("summarise the one website once there is something on it", async () => {
    const { host } = build();
    await postTelemetry(host, VISIT);
    await host.fetch(`${BASE}/apps/${APP}/inbox`, {
      method: "POST",
      body: JSON.stringify({ kind: "message", text: "hello" }),
    });
    const sites = await client(host).listSites();
    if (isRefusal(sites)) throw new Error("refused");
    expect(sites.value.sites).toHaveLength(1);
    expect(sites.value.sites[0]).toMatchObject({
      origin: ORIGIN,
      sessionsToday: 1,
      errorsToday: 1,
      waiting: 1,
    });
  });

  it("refuse a session that is not there, in the worker's own shape", async () => {
    const { host } = build();
    const missing = await client(host).getSession("nope");
    expect(isRefusal(missing)).toBe(true);
    if (!isRefusal(missing)) return;
    expect(missing.code).toBe("not_found");
    expect(missing.status).toBe(404);
  });

  it("answer presence with the 204 the beacon expects", async () => {
    const { host } = build();
    const beat = await client(host).presence();
    expect(isRefusal(beat)).toBe(false);
  });
});

describe("the interceptor", () => {
  it("answers only this origin's /infinite/* and leaves everything else alone", () => {
    const { registry } = build();
    expect(registry.handle(`${ORIGIN}/demo/sessions`)).toBeNull();
    expect(registry.handle("https://elsewhere.test/infinite/apps/x")).toBeNull();
    expect(registry.handle(`${ORIGIN}/.well-known/infinite-agent.json`)).toBeNull();
    expect(registry.handle(`${BASE}/apps/${APP}/sites`)).not.toBeNull();
  });

  it("puts the original fetch back, and only over itself", () => {
    const original = (() => undefined) as unknown as typeof fetch;
    const host = { fetch: original };
    const registry = createDemoRegistry({ origin: ORIGIN, ref: REF, siteOrigin: ORIGIN, host });
    expect(host.fetch).not.toBe(original);
    registry.uninstall();
    expect(host.fetch).toBe(original);

    // A second wrapper on top of ours must not be silently uninstalled by our teardown.
    const again = createDemoRegistry({ origin: ORIGIN, ref: REF, siteOrigin: ORIGIN, host });
    const outer = (() => undefined) as unknown as typeof fetch;
    host.fetch = outer;
    again.uninstall();
    expect(host.fetch).toBe(outer);
  });

  it("counts what it is holding, which is what the demo's own empty state reads", async () => {
    const { registry, host } = build();
    expect(registry.counts()).toEqual({ sessions: 0, events: 0, items: 0, errors: 0, requests: 0 });
    await postTelemetry(host, VISIT);
    expect(registry.counts()).toMatchObject({ sessions: 1, events: 6, errors: 1 });
  });
});

describe("the ids both halves of the tab derive", () => {
  it("are a pure function of the ref, because the two halves never talk", () => {
    expect(demoAppIdFor(REF)).toBe(demoAppIdFor(REF));
    expect(demoAppIdFor(REF)).not.toBe(demoAppIdFor("ia_kr4qm2_zzzzzzzzzzzz"));
    expect(demoDeviceIdFor(REF)).toMatch(/^iad_demo_/);
    // `-demo`, not `/infinite`: phase D moved the fake off the path a real registry on this origin
    // would own, and the site Worker writes the same prefix into the module it serves the widget
    // (`apps/infinite-site/src/demo-module.ts`; `test/demo-module.test.ts` holds the two equal).
    expect(demoApiBase("https://x.test/")).toBe("https://x.test/infinite-demo");
  });
});
