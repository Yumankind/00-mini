import { describe, expect, it } from "vitest";
import {
  canonicalRequest,
  bodyHashHex,
  DEVICE_MESSAGE,
  DEVICE_SIGN_PARAMS,
  generateDeviceKeypair,
  HEADER_APP,
  HEADER_DEVICE,
  HEADER_SIGNATURE,
  HEADER_TIMESTAMP,
  MemoryDeviceKeyStore,
} from "../src/device-key.js";
import type { StoredDevice, WindowLike } from "../src/index.js";
import { ProviderError } from "../src/errors.js";
import {
  DeviceRegistrationError,
  asSponsoredPayer,
  readSponsoredBalance,
  registerDevice,
  SPONSOR_FOOTER_LEAD,
  SPONSOREDTOKENS_API_BASE,
  parseSponsorFooter,
  SponsoredDeviceTransport,
  SponsoredPersonTransport,
  sponsoredFooterExtractor,
  sponsoredProvider,
} from "../src/sponsored.js";
import type { ModelInfo, SponsoredBalance, SponsoredRefusal } from "../src/types.js";
import { collect, frame, jsonResponse, recordingFetch, sseResponse } from "./helpers.js";

const CATALOG: ModelInfo[] = [{ id: "sponsored/small", label: "Sponsored small", class: "small", local: false, supportsTools: true }];

async function storeWithDevice(appId = "app_7f3k"): Promise<{ store: MemoryDeviceKeyStore; device: StoredDevice }> {
  const store = new MemoryDeviceKeyStore();
  const pair = await generateDeviceKeypair();
  const device: StoredDevice = {
    appId,
    deviceId: "dev_9q2m",
    privateKey: pair.privateKey,
    publicKeyJwk: await crypto.subtle.exportKey("jwk", pair.publicKey),
    createdAt: "2026-09-10T00:00:00.000Z",
  };
  await store.put(device);
  return { store, device };
}

describe("SponsoredDeviceTransport", () => {
  it("signs the request the way the worker verifies it, and sends no bearer", async () => {
    const { store, device } = await storeWithDevice();
    const { fetch, calls } = recordingFetch([jsonResponse({ ok: true })]);
    const transport = new SponsoredDeviceTransport({ appId: "app_7f3k", store, fetch, now: () => 1757340000_000 });

    const body = JSON.stringify({ model: "sponsored/small", messages: [] });
    await transport.fetch(`${SPONSOREDTOKENS_API_BASE}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer sk-st-should-not-travel" },
      body,
    });

    const headers = calls[0]?.init?.headers as Headers;
    expect(headers.get("Authorization")).toBeNull();
    expect(headers.get(HEADER_APP)).toBe("app_7f3k");
    expect(headers.get(HEADER_DEVICE)).toBe("dev_9q2m");
    expect(headers.get(HEADER_TIMESTAMP)).toBe("1757340000");

    const raw = headers.get(HEADER_SIGNATURE) ?? "";
    const bin = atob(raw);
    const signature = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    expect(signature).toHaveLength(64);
    const verifyKey = await crypto.subtle.importKey("jwk", device.publicKeyJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const canonical = canonicalRequest("POST", "/api/v1/chat/completions", "1757340000", await bodyHashHex(body));
    await expect(
      crypto.subtle.verify(DEVICE_SIGN_PARAMS, verifyKey, signature as unknown as ArrayBuffer, new TextEncoder().encode(canonical) as unknown as ArrayBuffer),
    ).resolves.toBe(true);
  });

  it("refuses with a typed credential error when this browser holds no device", async () => {
    const transport = new SponsoredDeviceTransport({ appId: "app_7f3k", store: new MemoryDeviceKeyStore() });
    await expect(transport.fetch("https://sponsoredtokens.com/api/v1/models")).rejects.toMatchObject({
      code: "credential",
      status: 401,
      vendorCode: "no_device",
    });
  });

  it("refuses a body it cannot hash by name rather than signing the empty string", async () => {
    const { store } = await storeWithDevice();
    const transport = new SponsoredDeviceTransport({ appId: "app_7f3k", store, fetch: async () => jsonResponse({}) });
    const stream = new ReadableStream();
    await expect(
      transport.fetch("https://sponsoredtokens.com/api/v1/chat/completions", { method: "POST", body: stream as unknown as BodyInit }),
    ).rejects.toMatchObject({ vendorCode: "unsupported_body" });
  });

  it("reports readiness from the store", async () => {
    const empty = new SponsoredDeviceTransport({ appId: "app_7f3k", store: new MemoryDeviceKeyStore() });
    await expect(empty.readiness()).resolves.toMatchObject({ ready: false, reason: "credential" });
    const { store } = await storeWithDevice();
    await expect(new SponsoredDeviceTransport({ appId: "app_7f3k", store }).readiness()).resolves.toEqual({ ready: true });
  });

  it("keeps working when passed around as a bare function", async () => {
    const { store } = await storeWithDevice();
    const { fetch, calls } = recordingFetch([jsonResponse({})]);
    const transport = new SponsoredDeviceTransport({ appId: "app_7f3k", store, fetch });
    const bare = transport.fetch;
    await bare("https://sponsoredtokens.com/api/v1/models");
    expect(calls).toHaveLength(1);
  });
});

describe("SponsoredPersonTransport", () => {
  it("sends the person's own token as a plain bearer and signs nothing", async () => {
    const { fetch, calls } = recordingFetch([jsonResponse({ ok: true })]);
    const transport = new SponsoredPersonTransport({ personToken: "sk-stp-abc123", fetch });

    await transport.fetch(`${SPONSOREDTOKENS_API_BASE}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "m", messages: [] }),
    });

    const headers = calls[0]?.init?.headers as Headers;
    expect(headers.get("Authorization")).toBe("Bearer sk-stp-abc123");
    // The four signing headers belong to the OTHER road and must not appear on this one.
    expect(headers.get(HEADER_APP)).toBeNull();
    expect(headers.get(HEADER_DEVICE)).toBeNull();
    expect(headers.get(HEADER_SIGNATURE)).toBeNull();
    expect(headers.get(HEADER_TIMESTAMP)).toBeNull();
  });

  it("re-reads a token that arrives later, because the vault holding it opens later", async () => {
    let sealed: string | null = null;
    const { fetch, calls } = recordingFetch([jsonResponse({}), jsonResponse({})]);
    const transport = new SponsoredPersonTransport({ personToken: () => sealed, fetch });

    await expect(transport.readiness()).resolves.toMatchObject({ ready: false, reason: "credential" });
    await expect(transport.fetch("https://sponsoredtokens.com/api/v1/models")).rejects.toMatchObject({
      code: "credential",
      status: 401,
      vendorCode: "no_person_token",
    });

    sealed = "sk-stp-later";
    await expect(transport.readiness()).resolves.toEqual({ ready: true });
    await transport.fetch("https://sponsoredtokens.com/api/v1/models");
    expect((calls[0]?.init?.headers as Headers).get("Authorization")).toBe("Bearer sk-stp-later");
  });

  it("takes a body a signature could not hash, because nothing here hashes one", async () => {
    const { fetch } = recordingFetch([jsonResponse({})]);
    const transport = new SponsoredPersonTransport({ personToken: "sk-stp-abc123", fetch });
    const stream = new ReadableStream();
    await expect(
      transport.fetch("https://sponsoredtokens.com/api/v1/chat/completions", { method: "POST", body: stream as unknown as BodyInit }),
    ).resolves.toBeDefined();
  });

  it("keeps working when passed around as a bare function", async () => {
    const { fetch, calls } = recordingFetch([jsonResponse({})]);
    const bare = new SponsoredPersonTransport({ personToken: "sk-stp-abc123", fetch }).fetch;
    await bare("https://sponsoredtokens.com/api/v1/models");
    expect(calls).toHaveLength(1);
  });
});

// ── The popup handshake ─────────────────────────────────────────────────────────────────────────

/** A `window` and a popup that talk to each other, so the flow runs with no DOM at all. */
function fakeWindow(script: (post: (event: { origin: string; data: unknown }) => void, sent: unknown[]) => void): WindowLike & { opened: string[] } {
  const handlers: ((event: MessageEvent) => void)[] = [];
  const sent: unknown[] = [];
  const opened: string[] = [];
  const post = (event: { origin: string; data: unknown }) => {
    for (const handler of handlers.slice()) handler(event as unknown as MessageEvent);
  };
  return {
    opened,
    open(url: string) {
      opened.push(url);
      queueMicrotask(() => script(post, sent));
      return {
        postMessage(data: unknown) {
          sent.push(data);
        },
      };
    },
    addEventListener(_type: "message", handler: (event: MessageEvent) => void) {
      handlers.push(handler);
    },
    removeEventListener(_type: "message", handler: (event: MessageEvent) => void) {
      const at = handlers.indexOf(handler);
      if (at !== -1) handlers.splice(at, 1);
    },
    setTimeout(handler: () => void, ms: number) {
      return Number(setTimeout(handler, ms));
    },
    clearTimeout(id: number) {
      clearTimeout(id);
    },
  };
}

const ORIGIN = "https://sponsoredtokens.com";

describe("registerDevice", () => {
  it("does the ready → key → registered handshake and files the device", async () => {
    const store = new MemoryDeviceKeyStore();
    const win = fakeWindow((post, sent) => {
      post({ origin: ORIGIN, data: { type: DEVICE_MESSAGE.ready } });
      // The opener answered with a PUBLIC jwk and nothing else.
      const key = sent[0] as { type: string; appId: string; publicKeyJwk: JsonWebKey };
      expect(key.type).toBe(DEVICE_MESSAGE.key);
      expect(key.appId).toBe("app_7f3k");
      expect(key.publicKeyJwk).toMatchObject({ kty: "EC", crv: "P-256" });
      expect(key.publicKeyJwk.d).toBeUndefined();
      post({ origin: ORIGIN, data: { type: DEVICE_MESSAGE.registered, deviceId: "dev_new" } });
    });

    const device = await registerDevice({ appId: "app_7f3k", store, window: win });
    expect(device.deviceId).toBe("dev_new");
    expect(device.privateKey.extractable).toBe(false);
    expect(win.opened[0]).toBe(`${ORIGIN}/apps/connect/device?app_id=app_7f3k`);
    await expect(store.get("app_7f3k")).resolves.toBe(device);
  });

  it("ignores every message that is not from the handshake origin", async () => {
    const store = new MemoryDeviceKeyStore();
    const win = fakeWindow((post, sent) => {
      // An unrelated page shouting into the opener. The key must not be posted to it, and its
      // claim of a device id must not be believed.
      post({ origin: "https://evil.example", data: { type: DEVICE_MESSAGE.ready } });
      post({ origin: "https://evil.example", data: { type: DEVICE_MESSAGE.registered, deviceId: "dev_evil" } });
      expect(sent).toHaveLength(0);
      post({ origin: ORIGIN, data: { type: DEVICE_MESSAGE.ready } });
      post({ origin: ORIGIN, data: { type: DEVICE_MESSAGE.registered, deviceId: "dev_real" } });
    });
    const device = await registerDevice({ appId: "app_7f3k", store, window: win });
    expect(device.deviceId).toBe("dev_real");
  });

  it("is idempotent: a browser that already holds a device opens no popup", async () => {
    const { store } = await storeWithDevice();
    const win = fakeWindow(() => {
      throw new Error("the popup must not open");
    });
    const device = await registerDevice({ appId: "app_7f3k", store, window: win });
    expect(device.deviceId).toBe("dev_9q2m");
    expect(win.opened).toHaveLength(0);
  });

  it("names a blocked pop-up rather than letting it look like a network failure", async () => {
    const win = { ...fakeWindow(() => {}), open: () => null } as WindowLike;
    await expect(registerDevice({ appId: "a", store: new MemoryDeviceKeyStore(), window: win })).rejects.toMatchObject({ code: "popup_blocked" });
  });

  it("passes the worker's own refusal code through", async () => {
    const win = fakeWindow((post) => {
      post({ origin: ORIGIN, data: { type: DEVICE_MESSAGE.error, error: "device_limited", message: "Too many devices from this address today." } });
    });
    await expect(registerDevice({ appId: "a", store: new MemoryDeviceKeyStore(), window: win })).rejects.toMatchObject({
      name: "DeviceRegistrationError",
      code: "device_limited",
    });
  });

  it("gives up after the timeout", async () => {
    const win = fakeWindow(() => {
      /* the popup never answers */
    });
    await expect(registerDevice({ appId: "a", store: new MemoryDeviceKeyStore(), window: win, timeoutMs: 5 })).rejects.toMatchObject({
      code: "timeout",
    });
  });

  it("refuses outside a browser", async () => {
    await expect(registerDevice({ appId: "a", store: new MemoryDeviceKeyStore() })).rejects.toBeInstanceOf(DeviceRegistrationError);
  });

  it("appends its app_id to a popup URL that already has a query", async () => {
    const win = fakeWindow((post) => {
      post({ origin: "https://staging.example", data: { type: DEVICE_MESSAGE.ready } });
      post({ origin: "https://staging.example", data: { type: DEVICE_MESSAGE.registered, deviceId: "dev_s" } });
    });
    await registerDevice({ appId: "a b", store: new MemoryDeviceKeyStore(), window: win, popupUrl: "https://staging.example/connect?x=1" });
    expect(win.opened[0]).toBe("https://staging.example/connect?x=1&app_id=a%20b");
  });
});

// ── The provider ────────────────────────────────────────────────────────────────────────────────

describe("sponsoredFooterExtractor", () => {
  it("lifts the pipeline's own credit line and nothing else", () => {
    expect(sponsoredFooterExtractor(null, { content: `the answer\n\n${SPONSOR_FOOTER_LEAD}Acme · $0.42` })).toBe(
      `${SPONSOR_FOOTER_LEAD}Acme · $0.42`,
    );
    expect(sponsoredFooterExtractor(null, { content: "the answer" })).toBeUndefined();
  });

  it("pins the lead byte for byte against worker/src/sponsored/config.ts::FOOTER_LEAD", () => {
    expect(SPONSOR_FOOTER_LEAD).toBe("— sponsored by ");
  });
});

describe("sponsoredProvider", () => {
  it("is not ready until a device is registered, then answers with the footer lifted out", async () => {
    const store = new MemoryDeviceKeyStore();
    const answer = jsonResponse({
      choices: [{ message: { role: "assistant", content: `Here it is.\n\n${SPONSOR_FOOTER_LEAD}Acme · $0.42` }, finish_reason: "stop" }],
      usage: { prompt_tokens: 4, completion_tokens: 6, cost: 0.005 },
    });
    const { fetch, calls } = recordingFetch([answer]);
    const provider = sponsoredProvider({ appId: "app_7f3k", deviceKeyStore: store, catalog: CATALOG, fetch });

    await expect(provider.readiness()).resolves.toMatchObject({ ready: false, reason: "credential" });

    const pair = await generateDeviceKeypair();
    await store.put({
      appId: "app_7f3k",
      deviceId: "dev_9q2m",
      privateKey: pair.privateKey,
      publicKeyJwk: await crypto.subtle.exportKey("jwk", pair.publicKey),
      createdAt: "now",
    });
    await expect(provider.readiness()).resolves.toEqual({ ready: true });

    const res = await provider.chat({ messages: [{ role: "user", content: "hi" }] });
    expect(res.message.content).toBe("Here it is.");
    expect(res.footer).toBe(`${SPONSOR_FOOTER_LEAD}Acme · $0.42`);
    expect(res.usage?.costCents).toBe(0.5);
    expect(calls[0]?.url).toBe("https://sponsoredtokens.com/api/v1/chat/completions");
    expect((calls[0]?.init?.headers as Headers).get(HEADER_APP)).toBe("app_7f3k");
  });

  it("keeps the footer in the deltas but out of the message it files", async () => {
    const { store } = await storeWithDevice();
    const { fetch } = recordingFetch([
      sseResponse([
        frame({ choices: [{ delta: { content: "Here it is." } }] }),
        frame({ choices: [{ delta: { content: `\n\n${SPONSOR_FOOTER_LEAD}Acme · $0.42` } }] }),
        frame({ choices: [{ delta: {}, finish_reason: "stop" }] }),
        "data: [DONE]\n\n",
      ]),
    ]);
    const provider = sponsoredProvider({ appId: "app_7f3k", deviceKeyStore: store, catalog: CATALOG, fetch });
    const chunks = await collect(provider.stream({ messages: [{ role: "user", content: "hi" }] }));
    const shown = chunks.filter((c) => c.type === "text").map((c) => (c as { delta: string }).delta).join("");
    expect(shown).toContain(SPONSOR_FOOTER_LEAD);
    const done = chunks.at(-1) as { response: { message: { content: string }; footer?: string } };
    expect(done.response.message.content).toBe("Here it is.");
    expect(done.response.footer).toBe(`${SPONSOR_FOOTER_LEAD}Acme · $0.42`);
  });
});

describe("parseSponsorFooter", () => {
  it("reads the three spellings a credit line is written in", () => {
    expect(parseSponsorFooter(`${SPONSOR_FOOTER_LEAD}[Acme](https://acme.example)`)).toEqual({
      name: "Acme",
      url: "https://acme.example",
    });
    expect(parseSponsorFooter(`${SPONSOR_FOOTER_LEAD}Acme (https://acme.example)`)).toEqual({
      name: "Acme",
      url: "https://acme.example",
    });
    expect(parseSponsorFooter(`${SPONSOR_FOOTER_LEAD}Acme · $0.42`)).toEqual({ name: "Acme", cost: "$0.42" });
  });

  it("keeps a profile sponsor's handle, and still tells the cost from it", () => {
    expect(parseSponsorFooter(`${SPONSOR_FOOTER_LEAD}Sam ✌️ · X @samexample · $0.02`)).toEqual({
      name: "Sam ✌️",
      handle: "X @samexample",
      cost: "$0.02",
    });
    expect(parseSponsorFooter(`${SPONSOR_FOOTER_LEAD}[Acme](https://acme.example) · $0.42`)).toEqual({
      name: "Acme",
      url: "https://acme.example",
      cost: "$0.42",
    });
    expect(parseSponsorFooter(`${SPONSOR_FOOTER_LEAD}an anonymous sponsor · $0.02`)).toEqual({
      name: "an anonymous sponsor",
      cost: "$0.02",
    });
  });

  it("invents neither half of a pair the footer did not write", () => {
    // No handle, and no cost: a credit line is allowed to be a name and nothing else.
    expect(parseSponsorFooter(`${SPONSOR_FOOTER_LEAD}Sam ✌️`)).toEqual({ name: "Sam ✌️" });
    // A handle with no cost, and a cost with no handle, are each read for what they are.
    expect(parseSponsorFooter(`${SPONSOR_FOOTER_LEAD}Sam ✌️ · X @samexample`)).toEqual({
      name: "Sam ✌️",
      handle: "X @samexample",
    });
    // The pool's own order is its business: the price is the price wherever it is printed.
    expect(parseSponsorFooter(`${SPONSOR_FOOTER_LEAD}Sam ✌️ · $0.02 · X @samexample`)).toEqual({
      name: "Sam ✌️",
      handle: "X @samexample",
      cost: "$0.02",
    });
  });

  it("answers null for everything that is not a credit line", () => {
    expect(parseSponsorFooter("Answered with a sponsored brain.")).toBeNull();
    expect(parseSponsorFooter(`${SPONSOR_FOOTER_LEAD}   `)).toBeNull();
    expect(parseSponsorFooter(undefined)).toBeNull();
    expect(parseSponsorFooter(null)).toBeNull();
  });

  it("drops a link a browser would refuse rather than rendering it", () => {
    expect(parseSponsorFooter(`${SPONSOR_FOOTER_LEAD}[Acme](javascript:alert(1))`)).toEqual({ name: "Acme" });
  });
});

describe("the person road of sponsoredProvider", () => {
  it("answers on the bearer, lifts the footer and reads it into a sponsor", async () => {
    const { fetch, calls } = recordingFetch([
      jsonResponse({
        choices: [
          {
            message: { role: "assistant", content: `Here it is.\n\n${SPONSOR_FOOTER_LEAD}[Acme](https://acme.example)` },
            finish_reason: "stop",
          },
        ],
      }),
    ]);
    const provider = sponsoredProvider({ personToken: "sk-stp-abc123", catalog: CATALOG, fetch });

    await expect(provider.readiness()).resolves.toEqual({ ready: true });
    const res = await provider.chat({ messages: [{ role: "user", content: "hi" }] });
    expect(res.message.content).toBe("Here it is.");
    expect(res.footer).toBe(`${SPONSOR_FOOTER_LEAD}[Acme](https://acme.example)`);
    expect(res.sponsor).toEqual({ name: "Acme", url: "https://acme.example" });
    expect((calls[0]?.init?.headers as Headers).get("Authorization")).toBe("Bearer sk-stp-abc123");
  });

  it("carries the sponsor on the streamed answer too", async () => {
    const { fetch } = recordingFetch([
      sseResponse([
        frame({ choices: [{ delta: { content: "Here it is." } }] }),
        frame({ choices: [{ delta: { content: `\n\n${SPONSOR_FOOTER_LEAD}Acme · $0.42` } }] }),
        frame({ choices: [{ delta: {}, finish_reason: "stop" }] }),
        "data: [DONE]\n\n",
      ]),
    ]);
    const provider = sponsoredProvider({ personToken: "sk-stp-abc123", catalog: CATALOG, fetch });
    const chunks = await collect(provider.stream({ messages: [{ role: "user", content: "hi" }] }));
    const done = chunks.at(-1) as { response: { sponsor?: { name: string } } };
    expect(done.response.sponsor).toEqual({ name: "Acme", cost: "$0.42" });
  });

  it("is the app's road again when no person token is given", async () => {
    const { store } = await storeWithDevice();
    const { fetch, calls } = recordingFetch([jsonResponse({ choices: [{ message: { role: "assistant", content: "hi" } }] })]);
    const provider = sponsoredProvider({ appId: "app_7f3k", deviceKeyStore: store, catalog: CATALOG, fetch });
    await provider.chat({ messages: [{ role: "user", content: "hi" }] });
    const headers = calls[0]?.init?.headers as Headers;
    expect(headers.get("Authorization")).toBeNull();
    expect(headers.get(HEADER_APP)).toBe("app_7f3k");
  });

  it("refuses to build a device road with nowhere to keep the key", () => {
    expect(() => sponsoredProvider({ appId: "app_7f3k", catalog: CATALOG })).toThrow(/DeviceKeyStore/);
  });
});

// ── What is left, read off the answer that spent it ───────────────────────────────────────────────

/** Everything the pool puts on a sponsored answer, as the parallel worker round publishes it. */
const BALANCE_HEADERS = {
  "x-sponsored-remaining-cents": "340",
  "x-sponsored-budget-cents": "500",
  "x-sponsored-resets-at": "2026-09-21T00:00:00.000Z",
  "x-sponsored-paid-cents": "1200",
  "x-sponsored-paid-by": "pool",
  "x-sponsored-sponsor": "Acme",
  "x-sponsored-sponsor-url": "https://acme.example",
};

describe("readSponsoredBalance", () => {
  /**
   * THE PROFILE HALF OF THE HEADERS (2026-09-19), which only a profile sponsor's answer carries.
   * The name and the handle are TEXT and are decoded; the two urls are ADDRESSES and are not, unless
   * decoding is the only thing that makes them one.
   */
  it("reads the profile headers, decodes the words and leaves the addresses alone", () => {
    const profile = readSponsoredBalance(
      new Headers({
        ...BALANCE_HEADERS,
        "x-sponsored-sponsor": "Sam%20%E2%9C%8C%EF%B8%8F",
        "x-sponsored-sponsor-url": "https://sponsoredtokens.com/s/spn_42",
        "x-sponsored-sponsor-handle": "X%20%40samexample",
        "x-sponsored-sponsor-profile": "https://x.com/samexample",
      }),
    );
    expect(profile?.sponsor).toEqual({
      name: "Sam ✌️",
      url: "https://sponsoredtokens.com/s/spn_42",
      handle: "X @samexample",
      profileUrl: "https://x.com/samexample",
    });
    // A url that is already percent-encoded is an address and not a mangling of one: kept as it came.
    const encoded = readSponsoredBalance(
      new Headers({ ...BALANCE_HEADERS, "x-sponsored-sponsor-profile": "https://x.com/%E6%97%A5%E6%9C%AC" }),
    );
    expect(encoded?.sponsor?.profileUrl).toBe("https://x.com/%E6%97%A5%E6%9C%AC");
    // A name that is honestly about percentages is not an encoding error, and survives the attempt.
    const literal = readSponsoredBalance(new Headers({ ...BALANCE_HEADERS, "x-sponsored-sponsor": "50% Off Inc" }));
    expect(literal?.sponsor?.name).toBe("50% Off Inc");
  });

  it("refuses a profile link a browser would refuse, and keeps the handle as text", () => {
    const unsafe = readSponsoredBalance(
      new Headers({
        ...BALANCE_HEADERS,
        "x-sponsored-sponsor-handle": "X @samexample",
        "x-sponsored-sponsor-profile": "javascript:alert(1)",
      }),
    );
    expect(unsafe?.sponsor).toEqual({ name: "Acme", url: "https://acme.example", handle: "X @samexample" });
  });

  /**
   * THE MODEL POLICY HALF (2026-09-19). An app on the pool may approve a list of models and an auto
   * rule, and a client that sent `sponsored/auto` asked the pool to choose. This header is the only
   * place that choice comes back, so it is read like the other headers that carry WORDS: decoded
   * when it was encoded, kept as it came when it was not, absent rather than empty when nobody said.
   */
  it("reads the model the pool actually answered on, and says nothing when it did not", () => {
    const named = readSponsoredBalance(new Headers({ ...BALANCE_HEADERS, "x-sponsored-model": "anthropic/claude-opus-5" }));
    expect(named?.model).toBe("anthropic/claude-opus-5");
    // A pool that encoded it is decoded like every other header that carries words.
    const encoded = readSponsoredBalance(new Headers({ ...BALANCE_HEADERS, "x-sponsored-model": "openai%2Fgpt-6" }));
    expect(encoded?.model).toBe("openai/gpt-6");
    // Today's pool sends none of this, and an absence is never read as a model.
    expect(readSponsoredBalance(new Headers(BALANCE_HEADERS))?.model).toBeUndefined();
    expect(readSponsoredBalance(new Headers({ ...BALANCE_HEADERS, "x-sponsored-model": "  " }))?.model).toBeUndefined();
    // And it stands alone: an answer carrying nothing but this is still an answer with news on it.
    expect(readSponsoredBalance(new Headers({ "x-sponsored-model": "mistral/large" }))).toEqual({
      remainingCents: null,
      budgetCents: null,
      resetsAt: null,
      paidCents: null,
      paidBy: null,
      model: "mistral/large",
    });
  });

  /**
   * THE SPONSOR ROW'S ID (2026-09-19), which is what an impression is counted against.
   *
   * It is read like every other header that carries WORDS (decoded when it was encoded, absent
   * rather than empty when nobody said), because that is exactly what it is: a text the pool may
   * percent-encode on its way through a proxy, and never a number.
   */
  it("reads the sponsor's own row id, and leaves the sponsor without one when the pool said none", () => {
    const named = readSponsoredBalance(new Headers({ ...BALANCE_HEADERS, "x-sponsored-sponsor-id": "sp_123" }));
    expect(named?.sponsor).toEqual({ name: "Acme", url: "https://acme.example", id: "sp_123" });
    const encoded = readSponsoredBalance(new Headers({ ...BALANCE_HEADERS, "x-sponsored-sponsor-id": "sp%2F123" }));
    expect(encoded?.sponsor?.id).toBe("sp/123");
    // Today's pool sends none of this: an absence is a sponsor with no id, never an empty one.
    expect(readSponsoredBalance(new Headers(BALANCE_HEADERS))?.sponsor?.id).toBeUndefined();
    expect(
      readSponsoredBalance(new Headers({ ...BALANCE_HEADERS, "x-sponsored-sponsor-id": "  " }))?.sponsor?.id,
    ).toBeUndefined();
    // And an id with nobody named is not a sponsor: the NAME is what makes the row, as it always was.
    expect(readSponsoredBalance(new Headers({ "x-sponsored-sponsor-id": "sp_123" }))?.sponsor).toBeUndefined();
  });

  it("reads the nine money and sponsor headers, and links the sponsor only where a browser would open it", () => {
    expect(readSponsoredBalance(new Headers(BALANCE_HEADERS))).toEqual({
      remainingCents: 340,
      budgetCents: 500,
      resetsAt: "2026-09-21T00:00:00.000Z",
      paidCents: 1200,
      paidBy: "pool",
      sponsor: { name: "Acme", url: "https://acme.example" },
    });
    const unsafe = new Headers({ ...BALANCE_HEADERS, "x-sponsored-sponsor-url": "javascript:alert(1)" });
    expect(readSponsoredBalance(unsafe)?.sponsor).toEqual({ name: "Acme" });
  });

  it("answers nothing at all for an answer that carried none of them", () => {
    expect(readSponsoredBalance(new Headers({ "content-type": "application/json" }))).toBeUndefined();
    expect(readSponsoredBalance(undefined)).toBeUndefined();
    expect(readSponsoredBalance(null)).toBeUndefined();
  });

  it("keeps a partial answer partial, and invents no zero", () => {
    const partial = readSponsoredBalance(new Headers({ "x-sponsored-remaining-cents": "40" }));
    expect(partial).toEqual({
      remainingCents: 40,
      budgetCents: null,
      resetsAt: null,
      paidCents: null,
      paidBy: null,
    });
    // A figure that is not a number, and a purse nobody has defined, are both "the pool did not say".
    const junk = readSponsoredBalance(new Headers({ "x-sponsored-remaining-cents": "soon", "x-sponsored-paid-by": "grant" }));
    expect(junk).toEqual({ remainingCents: null, budgetCents: null, resetsAt: null, paidCents: null, paidBy: null });
    expect(asSponsoredPayer("PERSON")).toBe("person");
    expect(asSponsoredPayer("app")).toBe("app");
    expect(asSponsoredPayer(null)).toBeNull();
  });
});

describe("the balance on a sponsored answer", () => {
  it("rides on the buffered response, and is handed to the listener once", async () => {
    const seen: (SponsoredBalance | null)[] = [];
    const { fetch } = recordingFetch([
      jsonResponse({ choices: [{ message: { role: "assistant", content: "Here it is." }, finish_reason: "stop" }] }, { headers: BALANCE_HEADERS }),
    ]);
    const provider = sponsoredProvider({ personToken: "sk-stp-abc123", catalog: CATALOG, fetch, onBalance: (b) => seen.push(b) });
    const res = await provider.chat({ messages: [{ role: "user", content: "hi" }] });
    expect(res.sponsoredBalance).toEqual({
      remainingCents: 340,
      budgetCents: 500,
      resetsAt: "2026-09-21T00:00:00.000Z",
      paidCents: 1200,
      paidBy: "pool",
      sponsor: { name: "Acme", url: "https://acme.example" },
    });
    // The header names the sponsor, so the answer's own `sponsor` is that one and not a parsed line.
    expect(res.sponsor).toEqual({ name: "Acme", url: "https://acme.example" });
    expect(seen).toEqual([res.sponsoredBalance]);
  });

  it("rides on the streamed response too, read once the stream is over", async () => {
    const seen: (SponsoredBalance | null)[] = [];
    const { fetch } = recordingFetch([
      sseResponse(
        [
          frame({ choices: [{ delta: { content: "Here it is." } }] }),
          frame({ choices: [{ delta: {}, finish_reason: "stop" }] }),
          "data: [DONE]\n\n",
        ],
        { headers: { ...BALANCE_HEADERS, "x-sponsored-paid-by": "person" } },
      ),
    ]);
    const provider = sponsoredProvider({ personToken: "sk-stp-abc123", catalog: CATALOG, fetch, onBalance: (b) => seen.push(b) });
    const chunks = await collect(provider.stream({ messages: [{ role: "user", content: "hi" }] }));
    const done = chunks.at(-1) as { response: { sponsoredBalance?: SponsoredBalance } };
    expect(done.response.sponsoredBalance?.remainingCents).toBe(340);
    expect(done.response.sponsoredBalance?.paidBy).toBe("person");
    expect(seen).toHaveLength(1);
  });

  it("falls back to the footer for the sponsor when the headers name nobody", async () => {
    const { fetch } = recordingFetch([
      jsonResponse(
        {
          choices: [
            { message: { role: "assistant", content: `Here it is.\n\n${SPONSOR_FOOTER_LEAD}[Acme](https://acme.example)` }, finish_reason: "stop" },
          ],
        },
        { headers: { "x-sponsored-remaining-cents": "340", "x-sponsored-paid-by": "app" } },
      ),
    ]);
    const provider = sponsoredProvider({ personToken: "sk-stp-abc123", catalog: CATALOG, fetch });
    const res = await provider.chat({ messages: [{ role: "user", content: "hi" }] });
    expect(res.sponsor).toEqual({ name: "Acme", url: "https://acme.example" });
    expect(res.sponsoredBalance?.sponsor).toEqual({ name: "Acme", url: "https://acme.example" });
    expect(res.sponsoredBalance?.paidBy).toBe("app");
  });

  it("tells the listener null when an answer carried no balance at all", async () => {
    const seen: (SponsoredBalance | null)[] = [];
    const { fetch } = recordingFetch([
      jsonResponse({ choices: [{ message: { role: "assistant", content: "Here it is." }, finish_reason: "stop" }] }),
    ]);
    const provider = sponsoredProvider({ personToken: "sk-stp-abc123", catalog: CATALOG, fetch, onBalance: (b) => seen.push(b) });
    const res = await provider.chat({ messages: [{ role: "user", content: "hi" }] });
    expect(res.sponsoredBalance).toBeUndefined();
    expect(seen).toEqual([null]);
  });

  it("never fails a turn because the listener did", async () => {
    const { fetch } = recordingFetch([
      jsonResponse({ choices: [{ message: { role: "assistant", content: "Here it is." }, finish_reason: "stop" }] }, { headers: BALANCE_HEADERS }),
    ]);
    const provider = sponsoredProvider({
      personToken: "sk-stp-abc123",
      catalog: CATALOG,
      fetch,
      onBalance: () => {
        throw new Error("the screen blew up");
      },
    });
    await expect(provider.chat({ messages: [{ role: "user", content: "hi" }] })).resolves.toMatchObject({
      message: { content: "Here it is." },
    });
  });
});

// ── Why the pool said no ──────────────────────────────────────────────────────────────────────────

describe("the refusal on a sponsored answer", () => {
  it("hands the listener the pool's own code and sentence, before the error is worded", async () => {
    const seen: (SponsoredRefusal | null)[] = [];
    const { fetch } = recordingFetch([
      jsonResponse({ code: "weekly_budget", message: "This person's weekly allowance is spent." }, { status: 402 }),
    ]);
    const provider = sponsoredProvider({ personToken: "sk-stp-abc123", catalog: CATALOG, fetch, onRefusal: (r) => seen.push(r) });
    await expect(provider.chat({ messages: [{ role: "user", content: "hi" }] })).rejects.toBeInstanceOf(ProviderError);
    expect(seen).toEqual([{ status: 402, code: "weekly_budget", message: "This person's weekly allowance is spent." }]);
  });

  it("reads the 403 the door answers an id that is not the pool's", async () => {
    const seen: (SponsoredRefusal | null)[] = [];
    const { fetch } = recordingFetch([jsonResponse({ code: "person_token_pool_only", message: "A connected app spends the public pool." }, { status: 403 })]);
    const provider = sponsoredProvider({ personToken: "sk-stp-abc123", catalog: CATALOG, fetch, onRefusal: (r) => seen.push(r) });
    await expect(provider.chat({ messages: [{ role: "user", content: "hi" }] })).rejects.toBeInstanceOf(ProviderError);
    expect(seen[0]?.code).toBe("person_token_pool_only");
    expect(seen[0]?.status).toBe(403);
  });

  it("tells the listener null on the answer that worked, which is what clears a shortage", async () => {
    const seen: (SponsoredRefusal | null)[] = [];
    const { fetch } = recordingFetch([
      jsonResponse({ choices: [{ message: { role: "assistant", content: "Here it is." }, finish_reason: "stop" }] }),
    ]);
    const provider = sponsoredProvider({ personToken: "sk-stp-abc123", catalog: CATALOG, fetch, onRefusal: (r) => seen.push(r) });
    await provider.chat({ messages: [{ role: "user", content: "hi" }] });
    expect(seen).toEqual([null]);
  });

  it("never fails a turn because the listener did", async () => {
    const { fetch } = recordingFetch([
      jsonResponse({ choices: [{ message: { role: "assistant", content: "Here it is." }, finish_reason: "stop" }] }),
    ]);
    const provider = sponsoredProvider({
      personToken: "sk-stp-abc123",
      catalog: CATALOG,
      fetch,
      onRefusal: () => {
        throw new Error("the screen blew up");
      },
    });
    await expect(provider.chat({ messages: [{ role: "user", content: "hi" }] })).resolves.toMatchObject({
      message: { content: "Here it is." },
    });
  });

  it("is on the device road too, because a signed app meets the same caps", async () => {
    const seen: (SponsoredRefusal | null)[] = [];
    const { store } = await storeWithDevice();
    const { fetch } = recordingFetch([jsonResponse({ code: "pool_empty", message: "The public pool is empty." }, { status: 402 })]);
    const provider = sponsoredProvider({ appId: "app_7f3k", deviceKeyStore: store, catalog: CATALOG, fetch, onRefusal: (r) => seen.push(r) });
    await expect(provider.chat({ messages: [{ role: "user", content: "hi" }] })).rejects.toBeInstanceOf(ProviderError);
    expect(seen[0]?.code).toBe("pool_empty");
  });
});
