/**
 * THE DEMO'S CLOUD BRAIN AND ITS IN-PAGE OWNER VIEW, TOGETHER.
 *
 * `/demo`'s widget talks to the in-page registry for everything, and that registry relays the ONE
 * brain call to the real brain door (`src/demo/brain-relay.ts`) — so the first answer needs no
 * download, the per-site daily cap applies at the door, and the journey, messages and orders never
 * leave the tab. Pinned here with fake fetches: no real registry and no credits are touched.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { MemoryStore } from "../embed/src/index/store.js";
import { createBrainRelay, brainDoorUrl, relayRef } from "../src/demo/brain-relay.js";
import { businessRef, createDemoRegistry, demoAppIdFor } from "../src/demo/fake-registry.js";
import { isRef } from "../src/registry/ref.js";

const ORIGIN = "https://mini.0-0.chat";
const BASE = "https://brain.example/infinite";
const APP = "iaa_abcdefghijklmnopqrst";
const REF = "ia_bvkxt5m_654v74m3eqcn";

/** A registry that answers the device registration and the brain door, and records every call. */
function fakeWorker() {
  const calls: { url: string; method: string; headers: Record<string, string>; body: string }[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = Object.fromEntries(Object.entries((init?.headers as Record<string, string>) ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    calls.push({ url, method: init?.method ?? "GET", headers, body: typeof init?.body === "string" ? init.body : "" });
    if (url.endsWith(`/apps/${APP}/devices`)) {
      return new Response(JSON.stringify({ deviceId: "iad_relay", caps: {} }), { status: 201 });
    }
    if (url === brainDoorUrl(BASE, APP)) {
      return new Response("data: {\"choices\":[{\"delta\":{\"content\":\"Hi\"}}]}\n\ndata: [DONE]\n\n", {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    }
    return new Response("{}", { status: 404 });
  });
  return { calls, fetchImpl };
}

describe("the brain relay", () => {
  it("is off in a build with no registry to reach", () => {
    expect(createBrainRelay({ agent: { appId: APP, ref: null }, origin: ORIGIN, base: "https://infinite-registry.invalid/infinite" })).toBeNull();
  });

  it("registers ONE device for the app, then forwards the widget's body byte for byte, signed", async () => {
    const { calls, fetchImpl } = fakeWorker();
    const relay = createBrainRelay({
      agent: { appId: APP, ref: REF },
      origin: ORIGIN,
      base: BASE,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      store: new MemoryStore(),
    })!;
    const body = JSON.stringify({ model: "workspace", stream: true, messages: [{ role: "user", content: "Family sittings?" }] });
    const [a, b] = await Promise.all([relay.answer(body), relay.answer(body)]);
    expect(a.status).toBe(200);
    expect(await b.text()).toContain("Hi");
    const registrations = calls.filter((c) => c.url.endsWith("/devices"));
    expect(registrations).toHaveLength(1);
    const brain = calls.filter((c) => c.url === brainDoorUrl(BASE, APP));
    expect(brain).toHaveLength(2);
    for (const call of brain) {
      expect(call.method).toBe("POST");
      expect(call.body).toBe(body);
      expect(call.headers["x-infinite-app"]).toBe(APP);
      expect(call.headers["x-infinite-device"]).toBe("iad_relay");
      expect(call.headers["x-infinite-signature"]).toBeTruthy();
    }
    // A registration never registers an APP: the id is known, so there is no `POST /apps/register`.
    expect(calls.some((c) => c.url.endsWith("/apps/register"))).toBe(false);
  });

  it("answers in the door's own refusal shape when the device cannot register, and retries later", async () => {
    let fail = true;
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      // The device challenge (2026-09-27): this host asks for none.
      if (String(input).endsWith("/challenge")) return new Response(JSON.stringify({ required: false }), { status: 200 });
      if (String(input).endsWith("/devices")) {
        return fail
          ? new Response(JSON.stringify({ code: "origin_not_allowed", error: "no" }), { status: 403 })
          : new Response(JSON.stringify({ deviceId: "iad_2", caps: {} }), { status: 201 });
      }
      return new Response("data: [DONE]\n\n", { status: 200 });
    });
    const relay = createBrainRelay({ agent: { appId: APP, ref: null }, origin: ORIGIN, base: BASE, fetchImpl: fetchImpl as unknown as typeof fetch, store: new MemoryStore() })!;
    const refused = await relay.answer("{}");
    expect(refused.status).toBe(401);
    expect((await refused.json()) as { code: string }).toMatchObject({ code: "not_registered" });
    fail = false;
    expect((await relay.answer("{}")).status).toBe(200);
  });

  it("keys its device apart from any widget's when no ref is configured", () => {
    expect(relayRef({ appId: APP, ref: null })).toBe(`demo-brain:${APP}`);
    expect(relayRef({ appId: APP, ref: REF })).toBe(REF);
  });
});

describe("the in-page registry, with and without a brain", () => {
  const host = (): { fetch: typeof fetch } => ({ fetch: (async () => new Response("passthrough")) as unknown as typeof fetch });

  it("says the shop is linked with a brain only when there is one to relay to", async () => {
    const without = host();
    const plain = createDemoRegistry({ origin: ORIGIN, ref: REF, siteOrigin: ORIGIN, host: without });
    const cardA = (await (await without.fetch(`${ORIGIN}/infinite-demo/apps/${demoAppIdFor(REF)}`)).json()) as { overblast: { linked: boolean; brain: boolean } };
    expect(cardA.overblast).toMatchObject({ linked: false, brain: false });
    plain.uninstall();

    const withBrain = host();
    const answer = vi.fn(async (body: string) => new Response(`relayed:${body}`, { status: 200 }));
    const linked = createDemoRegistry({ origin: ORIGIN, ref: REF, siteOrigin: ORIGIN, host: withBrain, brain: { answer }, workspaceName: "Studio Vela" });
    const cardB = (await (await withBrain.fetch(`${ORIGIN}/infinite-demo/apps/${demoAppIdFor(REF)}`)).json()) as {
      overblast: { linked: boolean; brain: boolean; knowledge: boolean; tasks: boolean; workspaceName: string };
    };
    expect(cardB.overblast).toEqual({ linked: true, workspaceName: "Studio Vela", brain: true, knowledge: false, tasks: false });

    // The brain door is handed to the relay with the widget's exact body; nothing else crosses.
    const res = await withBrain.fetch(`${ORIGIN}/infinite-demo/apps/${demoAppIdFor(REF)}/overblast/v1/chat/completions`, {
      method: "POST",
      body: '{"a":1}',
    });
    expect(await res.text()).toBe('relayed:{"a":1}');
    expect(answer).toHaveBeenCalledTimes(1);
    // The transcript stays in the tab.
    const transcript = await withBrain.fetch(`${ORIGIN}/infinite-demo/apps/${demoAppIdFor(REF)}/overblast/transcript`, { method: "POST", body: "{}" });
    expect(transcript.status).toBe(200);
    expect(answer).toHaveBeenCalledTimes(1);
    linked.uninstall();
  });

  it("files the café's order request where the owner reads it", async () => {
    const h = host();
    const registry = createDemoRegistry({ origin: ORIGIN, ref: REF, siteOrigin: ORIGIN, host: h });
    registry.fileFromSite({ kind: "task", text: "Order request: 2 × Flat white (€6.40). Total €6.40.", page: "/demo/cafe/menu" });
    const inbox = (await (await h.fetch(`${ORIGIN}/infinite-demo/apps/${demoAppIdFor(REF)}/inbox`)).json()) as {
      items: { kind: string; text: string; page: string }[];
    };
    expect(inbox.items).toHaveLength(1);
    expect(inbox.items[0]).toMatchObject({ kind: "task", page: "/demo/cafe/menu" });
    expect(inbox.items[0]!.text).toContain("Order request");
    registry.uninstall();
  });
});

describe("each demo business is its own widget", () => {
  it("derives the café's ref from the browser's, deterministically, as a valid and different ref", () => {
    const cafe = businessRef(REF, "cafe");
    expect(isRef(cafe)).toBe(true);
    expect(cafe).not.toBe(REF);
    expect(cafe.split("_")[1]).toBe(REF.split("_")[1]);
    expect(businessRef(REF, "cafe")).toBe(cafe);
    expect(businessRef(REF, "vela")).toBe(REF);
    expect(businessRef("not-a-ref", "cafe")).toBe("not-a-ref");
  });
});

/**
 * THE OWNER VIEW SHOWS WHAT THE SHOP AND THE WIDGET FILED, AND NONE OF IT LEAKS INTO THE PERSON'S
 * OWN AGENT (2026-09-25). `/demo` drains its in-page inbox when the Owner view opens and after an
 * order; `drainInbox` files nothing into this browser's agent while the demo holds the seam.
 */
describe("the demo's inbox", () => {
  const registrySource = readFileSync(new URL("../src/state/registry.ts", import.meta.url), "utf8");
  const demo = readFileSync(new URL("../src/demo/DemoPage.vue", import.meta.url), "utf8");

  it("never files demo items into the owned agent", () => {
    const drain = registrySource.slice(registrySource.indexOf("export async function drainInbox"), registrySource.indexOf("export async function drainInbox") + 900);
    expect(drain).toContain("const owned = demoClient ? null : agent.value;");
  });

  it("drains when the Owner view opens and after the café's order", () => {
    const open = demo.slice(demo.indexOf("function open(next"), demo.indexOf("</script>"));
    expect(open).toContain("void drainInbox();");
    const order = demo.slice(demo.indexOf("function onOrder("), demo.indexOf("function open(next"));
    expect(order).toContain("void drainInbox();");
  });
});
