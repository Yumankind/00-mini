/**
 * PROBLEM REPORTS IN THE CHAT.
 *
 * Each rule where it actually lives:
 *
 *   · WHAT THE KEY WILL SIGN for the feedback library: only the five-line `overblast-feedback-v1` string
 *     for this device, refused by name otherwise, checked beside the key (`registry/client.ts`).
 *   · WHEN A DEVICE IS LENT: `device()` null before registration and after "forget me", and `sign`
 *     throwing `forgotten` then.
 *   · WHAT THE MODEL IS TOLD, and WHETHER THE TOOL EXISTS: the capability line and `report_problem` only
 *     while a report can be made (`report/caps.ts`, `report/meet.ts`, `report/mount.ts`).
 *   · NOTHING IS FILED WITHOUT SEND: the tool waits on its card, and a cancel files nothing.
 *   · WHO FILES: the library's sheet when it announced one, else the embed's own report.
 *   · THE WIRE: the contract's `dom` anchor within its limits, the door's body, and a door that is not
 *     deployed yet (404) skipped with the inbox message still sent.
 *
 * The card's DOM (`report/card.ts`) and the pointer's overlay are not here, for the reason
 * `feedback.test.ts` gives: this suite runs in node, and what it pins is every decision those make.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { Store } from "../../embed/src/index/store.js";
import { createRegistryClient } from "../../embed/src/registry/client.js";
import { createRegistryState } from "../../embed/src/registry/state.js";
import { deviceKeyKey, ensureDeviceKey, toBase64Url } from "../../embed/src/registry/device.js";
import { createOwnerOutbox } from "../../embed/src/registry/send.js";
import type { RegistryGate } from "../../embed/src/registry/gate.js";
import type { OwnerOutbox } from "../../embed/src/registry/send.js";
import type { PanelHandle } from "../../embed/src/panel/panel.js";
import type { PageBridge } from "../../embed/src/page/bridge.js";
import { DEFAULT_CAPABILITIES, type SiteConfig } from "../../embed/src/site-config.js";
import { assertFeedbackCanonical, FEEDBACK_SIGNING_PREFIX } from "../../embed/src/report/sign.js";
import { NO_REPORTS, allowedCategories, categoryFor, mergeCapabilities, ownCapabilities, reportPromptLine, toCapabilities, type FeedbackCapabilities, type PageFacts } from "../../embed/src/report/caps.js";
import { NUDGE_MAX, NUDGE_MS, nudgeText } from "../../embed/src/report/nudge.js";
import { createFeedbackApi, readyAnnouncer, toOpenResult } from "../../embed/src/report/api.js";
import { reportProblemTool, toolAnswer, type CardAnswer } from "../../embed/src/report/tool.js";
import { ANCHOR_SELECTOR_MAX, anchorSelector, toDomAnchor } from "../../embed/src/report/anchor.js";
import { EMBED_SDK_NAME, fileReport, reportBody, reportDoorUrl, type PageContext } from "../../embed/src/report/door.js";
import { fileOwnReport, ownOpenResult } from "../../embed/src/report/own.js";
import { decorateFeedback } from "../../embed/src/report/decorate.js";
import { REPORT_TOOL, reportLine, reportTools, setPageReporter, takeFiledReport } from "../../embed/src/report/meet.js";
import { mount } from "../../embed/src/report/mount.js";
import { createTranscriptPoster, createTurnJoiner } from "../../embed/src/overblast/transcript.js";
import { cardFor } from "../../embed/src/chat/cards-model.js";
import { allowEmbedTools, isEmbedTool } from "../../embed/src/tools/allowlist.js";
import type { ElementDescriptor } from "../../embed/src/feedback/element.js";
import { FakeEl, fakeCorner } from "./fake-dom.js";

const ORIGIN = "https://shop.example";
const REF = "iaa_shop";
const DEVICE = "iad_device_one";
const HASH = toBase64Url(new Uint8Array(32));

const canonical = (device = DEVICE, extra: Partial<{ time: string; nonce: string; hash: string }> = {}): string =>
  `${FEEDBACK_SIGNING_PREFIX}${device}\n${extra.time ?? "1760440000000"}\n${extra.nonce ?? "abcdefghijklmnop"}\n${extra.hash ?? HASH}`;

/**
 * A store that holds objects as they are, like IndexedDB holds a `CryptoKey`. `MemoryStore` round-trips
 * through JSON, which is right for everything else and turns a key pair into a fresh one on every read.
 */
function keyStore(): Store {
  const map = new Map<string, unknown>();
  return {
    get: async <T,>(k: string) => (map.has(k) ? (map.get(k) as T) : null),
    set: async (k: string, v: unknown) => void map.set(k, v),
    del: async (k: string) => void map.delete(k),
    keys: async (prefix = "") => [...map.keys()].filter((k) => k.startsWith(prefix)).sort(),
  } as Store;
}

/** A registry client over a memory store that already holds an app and, optionally, a device. */
async function clientWith(deviceId: string | null, fetchImpl: typeof fetch = (async () => new Response("{}", { status: 200 })) as typeof fetch) {
  const store = keyStore();
  const state = createRegistryState({ store, origin: ORIGIN, ref: REF });
  await state.write({ appId: "iaa_shop", deviceId });
  const client = createRegistryClient({ origin: ORIGIN, ref: REF, store, fetchImpl, linkPub: () => null, base: "https://registry.example/infinite", state });
  return { client, store, state };
}

afterEach(() => {
  setPageReporter(null);
  vi.restoreAllMocks();
  delete (globalThis as { InfiniteAgent?: unknown }).InfiniteAgent;
  delete (globalThis as { window?: unknown }).window;
});

describe("what the device key signs for the feedback library", () => {
  it("signs the five-line feedback string for this device, raw r||s over its UTF-8", async () => {
    const { client, store } = await clientWith(DEVICE);
    const text = canonical();
    const sig = await client.signFeedback(text);
    const raw = Uint8Array.from(atob(sig.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    expect(raw.length).toBe(64);
    const pair = await ensureDeviceKey(store, ORIGIN, REF);
    expect(await store.get(deviceKeyKey(ORIGIN, REF))).toBeTruthy();
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pair.publicKey, raw, new TextEncoder().encode(text));
    expect(ok).toBe(true);
  });

  it("refuses anything without the prefix, the embed's own canonical string included", async () => {
    const { client } = await clientWith(DEVICE);
    for (const bad of ["", "hello", `POST\n/apps/iaa_shop/inbox\n1760440000\n${"0".repeat(64)}\nnonce`, " overblast-feedback-v1\n"]) {
      await expect(client.signFeedback(bad)).rejects.toMatchObject({ name: "FeedbackSignError", code: "bad_prefix" });
    }
  });

  it("refuses the prefix with any other shape", async () => {
    const { client } = await clientWith(DEVICE);
    const shapes = [
      `${FEEDBACK_SIGNING_PREFIX}${DEVICE}\n1760440000000\n${HASH}`,
      `${canonical()}\nextra`, // six lines
      canonical(DEVICE, { time: "soon" }),
      canonical(DEVICE, { nonce: "short" }),
      canonical(DEVICE, { nonce: "has spaces in it ok" }),
      canonical(DEVICE, { hash: "0".repeat(64) }), // hex, not base64url
    ];
    for (const bad of shapes) await expect(client.signFeedback(bad)).rejects.toMatchObject({ code: "bad_shape" });
  });

  it("refuses a string for another device", async () => {
    const { client } = await clientWith(DEVICE);
    await expect(client.signFeedback(canonical("iad_somebody_else"))).rejects.toMatchObject({ code: "foreign_device" });
    expect(() => assertFeedbackCanonical(canonical("iad_x"), "iad_y")).toThrow(/another device/);
  });

  it("has nothing to sign with before a device, and nothing after forget me", async () => {
    const before = await clientWith(null);
    await expect(before.client.signFeedback(canonical())).rejects.toMatchObject({ code: "no_device" });

    const { client, state } = await clientWith(DEVICE);
    expect(await client.forgetMe()).toBe(true);
    expect(state.current()).toMatchObject({ deviceId: null, forgotten: true });
    await expect(client.signFeedback(canonical())).rejects.toMatchObject({ code: "forgotten" });
  });
});

describe("InfiniteAgent.feedback.device() and sign()", () => {
  const apiOver = (state: { appId: string | null; deviceId: string | null; forgotten?: boolean }, sign = vi.fn(async (_c: string): Promise<string | null> => "sig")) =>
    ({ sign, ...createFeedbackApi({ state: () => state, sign, own: () => NO_REPORTS, openOwn: async () => ({ filed: false }) }) });

  it("is null until the device is registered, and the device once it is", async () => {
    const state = { appId: "iaa_shop", deviceId: null as string | null };
    const { api, sign } = apiOver(state);
    expect(api.device()).toBeNull();
    await expect(api.sign(canonical())).rejects.toMatchObject({ name: "FeedbackSignError", code: "no_device" });
    expect(sign).not.toHaveBeenCalled();
    state.deviceId = DEVICE;
    expect(api.device()).toEqual({ appId: "iaa_shop", deviceId: DEVICE });
    expect(await api.sign(canonical())).toBe("sig");
  });

  it("is null for the rest of the page after forget me, even once a new device is registered", async () => {
    const state = { appId: "iaa_shop", deviceId: "iad_new_one", forgotten: true };
    const { api, sign } = apiOver(state);
    expect(api.device()).toBeNull();
    await expect(api.sign(canonical("iad_new_one"))).rejects.toMatchObject({ code: "forgotten" });
    expect(sign).not.toHaveBeenCalled();
  });

  it("says unavailable when the key's module will not load", async () => {
    const { api } = apiOver({ appId: "iaa_shop", deviceId: DEVICE }, vi.fn(async (_c: string): Promise<string | null> => null));
    await expect(api.sign(canonical())).rejects.toMatchObject({ code: "unavailable" });
  });

  it("announces infinite:ready once per device", () => {
    const emit = vi.fn();
    const ready = readyAnnouncer(emit);
    expect(ready(null)).toBe(false);
    expect(ready(DEVICE)).toBe(true);
    expect(ready(DEVICE)).toBe(false);
    expect(ready("iad_second")).toBe(true);
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenCalledWith({ feedback: true });
  });
});

describe("what a report can be made with, and the one line the model is told", () => {
  const facts = (over: Partial<PageFacts> = {}): PageFacts => ({ crossOriginFrame: false, motion: false, motionNeedsPermission: false, coarse: false, ...over });

  it("computes the embed's own answer", () => {
    expect(ownCapabilities(false, facts()).available).toBe(false);
    expect(ownCapabilities(true, facts())).toEqual({ available: true, source: "embed", picker: true, screenshot: false, shake: false, pointer: "fine" });
    expect(ownCapabilities(true, facts({ crossOriginFrame: true })).picker).toBe(false);
    expect(ownCapabilities(true, facts({ coarse: true, motion: true })).pointer).toBe("coarse");
    expect(ownCapabilities(true, facts({ motion: true })).shake).toBe(true);
    expect(ownCapabilities(true, facts({ motion: true, motionNeedsPermission: true })).shake).toBe(false);
  });

  it("lets the library win when it can report, and only then", () => {
    const own = ownCapabilities(true, facts());
    const lib = toCapabilities({ available: true, picker: true, screenshot: true, shake: true, pointer: "coarse", extra: "ignored" })!;
    expect(mergeCapabilities(own, lib)).toEqual({ available: true, source: "library", picker: true, screenshot: true, shake: true, pointer: "coarse" });
    expect(mergeCapabilities(own, { ...lib, available: false }).source).toBe("embed");
    expect(mergeCapabilities(ownCapabilities(false, facts()), null).available).toBe(false);
    expect(toCapabilities("nope")).toBeNull();
  });

  it("says one line when a report can be made, tap or click by the pointer, and nothing when not", () => {
    const fine = reportPromptLine(ownCapabilities(true, facts()));
    expect(fine).toContain("report a problem");
    expect(fine).toContain("click the part of the page");
    expect(fine).toContain("report_problem");
    expect(reportPromptLine(ownCapabilities(true, facts({ coarse: true })))).toContain("tap the part of the page");
    expect(reportPromptLine({ ...ownCapabilities(true, facts()), picker: false })).not.toContain("point at it");
    expect(reportPromptLine(NO_REPORTS)).toBe("");
  });
});

/** A minimal page for `mount`: a window that is an EventTarget and its own top. */
function fakeWindow(): EventTarget {
  const win = new EventTarget() as EventTarget & { top?: unknown };
  win.top = win;
  (globalThis as { window?: unknown }).window = win;
  return win;
}

function mountWith(capabilities: Partial<typeof DEFAULT_CAPABILITIES>, state: { appId: string | null; deviceId: string | null; forgotten?: boolean }) {
  const win = fakeWindow();
  const readies: unknown[] = [];
  win.addEventListener("infinite:ready", (e) => readies.push((e as CustomEvent).detail));
  const registry = {
    configured: () => true,
    state: () => state,
    prewarm: async () => ({ ok: true }),
    apiBase: () => "https://registry.example/infinite",
    signFor: async () => ({ "X-Infinite-Device": DEVICE }),
    signFeedback: async () => "sig",
  } as unknown as RegistryGate;
  const outbox = { sendFeedback: vi.fn(async () => ({ ok: true, message: "Sent." })) };
  const corner = fakeCorner();
  const note = vi.fn();
  const cards: FakeEl[] = [];
  let open = false;
  const surface = { note, tools: corner.tools, shadow: corner.root, open: () => (open = true), card: (node: FakeEl) => cards.push(node) };
  const panel = { visitorSurface: () => surface, isOpen: () => open } as unknown as PanelHandle;
  const config = { capabilities: { ...DEFAULT_CAPABILITIES, ...capabilities } } as SiteConfig;
  const api = mount(panel, registry, outbox as unknown as OwnerOutbox, config, {} as PageBridge, () => null, () => ({}));
  return { api, readies, outbox, corner, cards, note, setOpen: (v: boolean) => (open = v) };
}

describe("report_problem exists only while a report can be made", () => {
  it("is not registered, and nothing is said, with the pointer off and no library", () => {
    const { api } = mountWith({ feedback: false }, { appId: "iaa_shop", deviceId: DEVICE });
    expect((globalThis as { InfiniteAgent?: { feedback?: unknown } }).InfiniteAgent?.feedback).toBe(api);
    expect(reportTools()).toEqual([]);
    expect(reportLine()).toBe("");
  });

  it("is registered, with the line, when the owner turned the pointer on", () => {
    mountWith({ feedback: true, messages: true }, { appId: "iaa_shop", deviceId: DEVICE });
    expect(reportTools().map((t) => t.schema.name)).toEqual([REPORT_TOOL]);
    expect(reportTools()[0]!.tier).toBe("confirm");
    expect(reportLine()).toContain("report_problem");
  });

  it("is registered when a library announces itself, and goes when it says it cannot report", () => {
    const { api } = mountWith({ feedback: false }, { appId: "iaa_shop", deviceId: DEVICE });
    const caps: FeedbackCapabilities = { available: true, source: "library", picker: true, screenshot: true, shake: false, pointer: "fine" };
    api.announce(caps, async () => ({ filed: true, reportId: "fbr_1" }));
    expect(reportTools().map((t) => t.schema.name)).toEqual([REPORT_TOOL]);
    expect(reportLine()).toContain("screenshot");
    api.announce({ ...caps, available: false });
    expect(reportTools()).toEqual([]);
  });

  it("goes after forget me, with device() null", () => {
    const state = { appId: "iaa_shop", deviceId: DEVICE as string | null, forgotten: false };
    const { api } = mountWith({ feedback: true, messages: true }, state);
    expect(api.device()).toEqual({ appId: "iaa_shop", deviceId: DEVICE });
    state.deviceId = null;
    state.forgotten = true;
    expect(api.device()).toBeNull();
    expect(reportTools()).toEqual([]);
  });

  it("fires infinite:ready for a device it can lend", async () => {
    const { readies } = mountWith({ feedback: false }, { appId: "iaa_shop", deviceId: DEVICE });
    expect(readies).toEqual([{ feedback: true }]);
  });

  it("is on the embed's allow-list, so the brain is handed it", () => {
    expect(isEmbedTool(REPORT_TOOL)).toBe(true);
    mountWith({ feedback: true, messages: true }, { appId: "iaa_shop", deviceId: DEVICE });
    expect(allowEmbedTools(reportTools()).length).toBe(1);
  });
});

describe("the tool waits on its card, and nothing is filed without Send", () => {
  const own: FeedbackCapabilities = { available: true, source: "embed", picker: true, screenshot: false, shake: false, pointer: "fine" };
  const setup = (answer: CardAnswer, caps: FeedbackCapabilities = own, library: ((o: unknown) => Promise<unknown>) | null = null) => {
    const fileOwn = vi.fn(async () => ({ filed: true, reportId: "fbr_9", reference: "R-9" }));
    const onFiled = vi.fn();
    const card = vi.fn(async () => answer);
    const tool = reportProblemTool({
      capabilities: () => caps,
      library: () => library as never,
      card,
      fileOwn,
      onFiled,
    });
    return { tool, fileOwn, onFiled, card };
  };

  it("files nothing when the visitor cancels", async () => {
    const lib = vi.fn(async () => ({ filed: true }));
    for (const caps of [own, { ...own, source: "library" as const }]) {
      const { tool, fileOwn, onFiled } = setup({ send: false }, caps, lib);
      const out = await tool.run({ summary: "The total does not update" }, {} as never);
      expect(JSON.parse(out.output)).toEqual({ filed: false, reason: "cancelled" });
      expect(fileOwn).not.toHaveBeenCalled();
      expect(onFiled).not.toHaveBeenCalled();
    }
    expect(lib).not.toHaveBeenCalled();
  });

  it("files the visitor's own words, with what they pointed at, on Send", async () => {
    const element = { selector: "#buy", tag: "button" } as ElementDescriptor;
    const { tool, fileOwn, onFiled, card } = setup({ send: true, message: "Edited by the visitor", element, pick: false });
    const out = await tool.run({ summary: "Agent's line", category: "question", pick: true }, {} as never);
    expect(card).toHaveBeenCalledWith({ summary: "Agent's line", picker: true, handOff: false, pickFirst: true, categories: ["bug", "idea", "question", "other"], category: "question" });
    expect(fileOwn).toHaveBeenCalledWith(expect.objectContaining({ message: "Edited by the visitor", category: "question", element }));
    expect(JSON.parse(out.output)).toEqual({ filed: true, reference: "R-9" });
    expect(onFiled).toHaveBeenCalled();
  });

  it("hands Send to the library's sheet when the library is the one reporting", async () => {
    const lib = vi.fn(async () => ({ filed: true, reportId: "fbr_2", reference: "R-2" }));
    const { tool, fileOwn } = setup({ send: true, message: "Words", element: null, pick: true }, { ...own, source: "library" }, lib);
    const out = await tool.run({ summary: "Words" }, {} as never);
    expect(lib).toHaveBeenCalledWith({ message: "Words", category: "bug", pick: true, trigger: "agent" });
    expect(fileOwn).not.toHaveBeenCalled();
    expect(JSON.parse(out.output)).toEqual({ filed: true, reference: "R-2" });
  });

  it("answers unavailable without a card when nothing can report", async () => {
    const { tool, card } = setup({ send: true, message: "x", element: null, pick: false }, NO_REPORTS);
    expect(JSON.parse((await tool.run({ summary: "x" }, {} as never)).output)).toEqual({ filed: false, reason: "unavailable" });
    expect(card).not.toHaveBeenCalled();
  });

  it("answers the model in two shapes only", () => {
    expect(toolAnswer({ filed: true, reportId: "fbr_1", reference: "R-1" })).toBe('{"filed":true,"reference":"R-1"}');
    expect(toolAnswer({ filed: false })).toBe('{"filed":false,"reason":"not_filed"}');
  });
});

describe("open(): the library's sheet, else the embed's own", () => {
  const ownOn: FeedbackCapabilities = { available: true, source: "embed", picker: true, screenshot: false, shake: false, pointer: "fine" };
  const build = (own: FeedbackCapabilities) => {
    const openOwn = vi.fn(async () => ({ filed: true, reportId: "fbr_own" }));
    const handle = createFeedbackApi({ state: () => ({ appId: "iaa_shop", deviceId: DEVICE }), sign: async () => "s", own: () => own, openOwn });
    return { ...handle, openOwn };
  };

  it("opens the library's sheet when one was announced and can report", async () => {
    const { api, openOwn } = build(ownOn);
    const sheet = vi.fn(async () => ({ filed: true, reportId: "fbr_lib", reference: "R-7" }));
    api.announce({ available: true, source: "library", picker: true, screenshot: true, shake: true, pointer: "coarse" }, sheet);
    expect(await api.open({ message: "m", pick: true })).toEqual({ filed: true, reportId: "fbr_lib", reference: "R-7" });
    expect(sheet).toHaveBeenCalledWith({ message: "m", pick: true });
    expect(openOwn).not.toHaveBeenCalled();
  });

  it("opens the embed's own report when no library can, and says unavailable when neither can", async () => {
    const { api, openOwn } = build(ownOn);
    api.announce({ available: false, source: "library", picker: false, screenshot: false, shake: false, pointer: "fine" }, async () => ({ filed: true }));
    expect((await api.open({ message: "m" })).reportId).toBe("fbr_own");
    expect(openOwn).toHaveBeenCalledOnce();
    expect(await build(NO_REPORTS).api.open()).toEqual({ filed: false, reason: "unavailable" });
  });

  it("reads another script's answer field by field", async () => {
    expect(toOpenResult(null)).toEqual({ filed: false, reason: "no_answer" });
    expect(toOpenResult({ filed: true, reportId: "fbr_1" })).toEqual({ filed: true, reportId: "fbr_1", reference: "fbr_1" });
    const { api } = build(ownOn);
    api.announce({ available: true, source: "library", picker: false, screenshot: false, shake: false, pointer: "fine" }, async () => {
      throw new Error("boom");
    });
    expect(await api.open()).toEqual({ filed: false, reason: "library_failed" });
  });

  it("puts a report filed through the page API on the next transcript turn", async () => {
    const { api } = mountWith({ feedback: false }, { appId: "iaa_shop", deviceId: DEVICE });
    api.announce({ available: true, source: "library", picker: true, screenshot: false, shake: false, pointer: "fine" }, async () => ({ filed: true, reportId: "fbr_turn" }));
    await api.open({ message: "x" });
    expect(takeFiledReport()).toEqual({ reportId: "fbr_turn" });
    expect(takeFiledReport()).toBeNull();
  });
});

describe("the contract's dom anchor, from the pointer's record", () => {
  const descriptor = (over: Partial<ElementDescriptor> = {}): ElementDescriptor => ({
    selector: "#buy-now",
    tag: "button",
    role: "button",
    text: "Buy now",
    rect: { x: 100, y: 200, w: 50, h: 20 },
    viewport: { w: 400, h: 800 },
    scrollY: 0,
    ...over,
  });

  it("turns pixels into fractions and text into a label", () => {
    expect(toDomAnchor(descriptor())).toEqual({
      kind: "dom",
      selector: "#buy-now",
      tag: "button",
      role: "button",
      label: "Buy now",
      rect: { x: 0.25, y: 0.25, w: 0.125, h: 0.025 },
      viewport: { w: 400, h: 800 },
    });
  });

  it("keeps the rectangle inside 0..1 for a box partly off screen", () => {
    const a = toDomAnchor(descriptor({ rect: { x: -50, y: 790, w: 100, h: 40 } }))!;
    for (const v of Object.values(a.rect)) expect(v >= 0 && v <= 1).toBe(true);
    expect(a.rect.x).toBe(0);
    expect(a.rect.h).toBeCloseTo(0.0125);
  });

  it("drops quotes: a bare value goes in bare, anything else falls back to the tag", () => {
    expect(anchorSelector('button[data-testid="buy"]', "button")).toBe("button[data-testid=buy]");
    expect(anchorSelector('button[aria-label="Buy now"]', "button")).toBe("button");
    expect(anchorSelector("main > div[title='x y'] > a", "a")).toBe("main > div > a");
    for (const sel of [toDomAnchor(descriptor({ selector: 'a[name="it\'s"]', tag: "a" }))!.selector]) expect(sel).not.toMatch(/["'`]/);
  });

  it("keeps at most six steps, the last six, and at most 300 characters", () => {
    const deep = Array.from({ length: 9 }, (_, i) => `div:nth-of-type(${i + 1})`).join(" > ");
    const six = anchorSelector(deep, "div");
    expect(six.split(">").length).toBe(6);
    expect(six.endsWith("div:nth-of-type(9)")).toBe(true);
    const long = `#${"a".repeat(400)}`;
    expect(anchorSelector(long, "span")).toBe("span");
    const wide = Array.from({ length: 6 }, () => `section.${"x".repeat(60)}`).join(" > ");
    const fitted = anchorSelector(wide, "section");
    expect(fitted.length).toBeLessThanOrEqual(ANCHOR_SELECTOR_MAX);
    expect(fitted.split(">").length).toBeLessThan(6);
  });

  it("caps the label at 120 and refuses a viewport the worker would", () => {
    expect(toDomAnchor(descriptor({ text: "w".repeat(300) }))!.label!.length).toBe(120);
    expect(toDomAnchor(descriptor({ viewport: { w: 0, h: 800 } }))).toBeNull();
    expect(toDomAnchor(null)).toBeNull();
  });
});

describe("the embed's own report door", () => {
  const page: PageContext = {
    url: "https://shop.example/cart?step=2#top",
    title: "Your cart",
    viewport: { w: 400, h: 800, dpr: 2 },
    userAgent: "UA",
    locale: "pt-PT",
    timeZone: "Europe/Lisbon",
  };
  const input = { message: " It breaks ", category: "bug" as const, element: null, openedAt: 1760440000000, trigger: "agent" as const };

  it("builds the plan body, the fragment dropped and the sdk named", () => {
    expect(reportBody(input, page, DEVICE)).toEqual({
      v: 1,
      message: "It breaks",
      category: "bug",
      context: {
        platform: "web",
        url: "https://shop.example/cart?step=2",
        title: "Your cart",
        viewport: { w: 400, h: 800, dpr: 2 },
        userAgent: "UA",
        locale: "pt-PT",
        timeZone: "Europe/Lisbon",
        sdk: { name: EMBED_SDK_NAME, version: expect.any(String) },
        deviceId: DEVICE,
        openedAt: 1760440000000,
        trigger: "agent",
      },
    });
    expect(EMBED_SDK_NAME).toBe("00-mini-embed");
  });

  const deps = (status: number, body: unknown) => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(body), { status }));
    const sign = vi.fn(async () => ({ "X-Infinite-Device": DEVICE }));
    const log = vi.fn();
    return { fetchImpl, sign, log, door: { base: "https://registry.example/infinite", appId: "iaa_shop", deviceId: DEVICE, sign, fetchImpl: fetchImpl as unknown as typeof fetch, page: () => page, log } };
  };

  it("posts the signed body to /infinite/apps/:id/feedback", async () => {
    const d = deps(201, { id: "fbr_1", taskId: "t1", conversationId: "webchat_ia-iaa_shop-iad", reference: "R-1" });
    expect(await fileReport(input, d.door)).toEqual({ status: "filed", reportId: "fbr_1", reference: "R-1", taskId: "t1" });
    const url = reportDoorUrl("https://registry.example/infinite", "iaa_shop");
    expect(url).toBe("https://registry.example/infinite/apps/iaa_shop/feedback");
    const [calledUrl, init] = d.fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(calledUrl).toBe(url);
    expect(init.headers).toMatchObject({ "X-Infinite-Device": DEVICE, "content-type": "application/json" });
    expect(d.sign).toHaveBeenCalledWith({ method: "POST", url, body: init.body });
  });

  it("skips a door that is not deployed yet, naming it, and refuses by code otherwise", async () => {
    const missing = deps(404, { error: "Not found" });
    expect(await fileReport(input, missing.door)).toEqual({ status: "skipped" });
    expect(missing.log.mock.calls[0]![0]).toContain("/infinite/apps/iaa_shop/feedback");
    expect(await fileReport(input, deps(501, {}).door)).toEqual({ status: "skipped" });
    expect(await fileReport(input, deps(404, { code: "not_found", error: "No such app." }).door)).toMatchObject({ status: "failed", code: "not_found" });
    expect(await fileReport(input, deps(429, { code: "rate_limited", error: "Later.", retryAfter: 30 }).door)).toMatchObject({ status: "failed", code: "rate_limited", retryAfter: 30 });
  });

  it("still sends the inbox message when the door is not there, without a report id", async () => {
    const missing = deps(404, {});
    const inbox = vi.fn(async () => ({ ok: true, message: "Sent." }));
    const done = await fileOwnReport({ ...input, element: null }, { door: async () => missing.door, inbox, page: () => page, log: missing.log });
    expect(done.report.status).toBe("skipped");
    expect(inbox).toHaveBeenCalledWith({ text: input.message, element: null });
    expect(ownOpenResult(done)).toEqual({ filed: true });
  });

  it("carries the report id on the inbox message when the door filed it", async () => {
    const filed = deps(201, { id: "fbr_5" });
    const inbox = vi.fn(async () => ({ ok: true, message: "Sent." }));
    const done = await fileOwnReport({ ...input, element: null }, { door: async () => filed.door, inbox });
    expect(inbox).toHaveBeenCalledWith({ text: input.message, element: null, reportId: "fbr_5" });
    expect(ownOpenResult(done)).toEqual({ filed: true, reportId: "fbr_5", reference: "fbr_5" });
  });

  it("puts the report id on the wire of the inbox post, through the one door out", async () => {
    const posted: unknown[] = [];
    const outbox = createOwnerOutbox({ post: async (i) => (posted.push(i), { ok: true, mid: "m1", createdAt: "" }), confirm: async () => false });
    await outbox.sendFeedback({ text: "hi", element: null, reportId: "fbr_7" });
    expect(posted[0]).toMatchObject({ kind: "message", text: "hi", reportId: "fbr_7" });
  });
});

describe("the pointer's bubble files a report in front of its inbox message", () => {
  it("files when the embed is the one reporting, and passes the id to the original send", async () => {
    const original = vi.fn(async (_i: { text: string; element?: ElementDescriptor | null; reportId?: string }) => ({ ok: true, message: "Sent." }));
    const outbox = { sendFeedback: original };
    const file = vi.fn(async () => ({ report: { status: "filed" as const, reportId: "fbr_p", reference: "R", taskId: null }, inbox: { ok: true, message: "Sent." } }));
    const onFiled = vi.fn();
    decorateFeedback(outbox, () => true, file, onFiled);
    await outbox.sendFeedback({ text: "this is broken", element: null });
    expect(file).toHaveBeenCalledWith({ text: "this is broken", element: null });
    expect(onFiled).toHaveBeenCalledWith("fbr_p");
  });

  it("sends the inbox message alone when the library is on the page", async () => {
    const original = vi.fn(async (_i: { text: string; element?: ElementDescriptor | null; reportId?: string }) => ({ ok: true, message: "Sent." }));
    const outbox = { sendFeedback: original };
    const file = vi.fn();
    decorateFeedback(outbox, () => false, file, vi.fn());
    await outbox.sendFeedback({ text: "this is broken" });
    expect(file).not.toHaveBeenCalled();
    expect(original).toHaveBeenCalledWith({ text: "this is broken" });
  });
});

describe("the turn that opened a report, and the card that shows it", () => {
  it("carries feedback.reportId on the next transcript turn, once", async () => {
    const bodies: Record<string, unknown>[] = [];
    const door = {
      base: "https://registry.example/infinite",
      appId: "iaa_shop",
      fetchImpl: (async (_u: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        return new Response(null, { status: 204 });
      }) as unknown as typeof fetch,
      sign: async () => ({ "X-Infinite-Device": DEVICE }),
    };
    let filed: string | null = "fbr_t";
    setPageReporter({ tool: () => null, line: () => "", takeFiled: () => (filed ? { reportId: ((f) => ((filed = null), f))(filed) } : null) });
    const joiner = createTurnJoiner({ poster: createTranscriptPoster({ door, turnId: () => "turn_000001" }) });
    joiner.visitor("it is broken");
    joiner.agent("Sent, the team has it.");
    joiner.visitor("thanks");
    joiner.agent("You're welcome.");
    await vi.waitFor(() => expect(bodies.length).toBe(2));
    expect(bodies[0]!.feedback).toEqual({ reportId: "fbr_t" });
    expect(bodies[1]!.feedback).toBeUndefined();
  });

  it("draws the filed report as a card with its reference, and no card for one not filed", () => {
    const card = cardFor(REPORT_TOOL, { summary: "Total does not update" }, '{"filed":true,"reference":"R-1042"}')!;
    expect(card).toMatchObject({ kind: "report", heading: "Problem reported", title: "Total does not update", rows: [{ label: "Reference", value: "R-1042" }] });
    expect(cardFor(REPORT_TOOL, { summary: "x" }, '{"filed":false,"reason":"cancelled"}')).toBeNull();
  });
});

// ── one button in the corner: the kinds the key takes, the entry, the nudge ──────────────
const tick = () => new Promise((r) => setTimeout(r, 0));
/** The card the entry or a nudge drew: its title, its kinds, its box and its Send. */
function drawnCard(cards: FakeEl[]) {
  const box = cards[cards.length - 1]!;
  const kinds = box.querySelector(".mini-report-kinds");
  return {
    title: box.children[0]!.textContent,
    kinds: kinds ? kinds.children.map((b) => b.dataset.kind) : null,
    pick: (kind: string) => kinds!.children.find((b) => b.dataset.kind === kind)!.fire("click"),
    write: (words: string) => void ((box.querySelector("textarea") as unknown as { value: string }).value = words),
    send: () => box.querySelector(".yes")!.fire("click"),
  };
}

describe("the kinds of report the key takes", () => {
  it("reads the library's list, keeps only the contract's four, and means all four when nobody said", () => {
    const base = { available: true, picker: true, screenshot: false, shake: false, pointer: "fine" };
    expect(toCapabilities({ ...base, categories: ["bug"] })?.categories).toEqual(["bug"]);
    expect(toCapabilities({ ...base, categories: ["idea", "nonsense", "bug", "bug"] })?.categories).toEqual(["bug", "idea"]);
    expect(toCapabilities({ ...base, categories: [] })).not.toHaveProperty("categories");
    expect(toCapabilities(base)).not.toHaveProperty("categories");
    expect(allowedCategories({})).toEqual(["bug", "idea", "question", "other"]);
    expect(allowedCategories({ categories: ["question"] })).toEqual(["question"]);
  });

  it("ignores a kind the key does not take: bug when it may, else the one there is", () => {
    expect(categoryFor("question", ["bug"])).toBe("bug");
    expect(categoryFor("question", ["bug", "question"])).toBe("question");
    expect(categoryFor(undefined, ["idea"])).toBe("idea");
    expect(categoryFor("nonsense", ["bug", "idea", "question", "other"])).toBe("bug");
  });

  it("report_problem's category is ignored outside a bugs-only key, and the card offers no choice", async () => {
    const card = vi.fn(async (): Promise<CardAnswer> => ({ send: true, message: "Words", element: null, pick: false }));
    const lib = vi.fn(async () => ({ filed: true, reference: "R-3" }));
    const caps: FeedbackCapabilities = { available: true, source: "library", picker: false, screenshot: true, shake: false, pointer: "fine", categories: ["bug"] };
    const tool = reportProblemTool({ capabilities: () => caps, library: () => lib, card, fileOwn: vi.fn(), onFiled: vi.fn() });
    await tool.run({ summary: "It asks a question", category: "question" }, {} as never);
    expect(card).toHaveBeenCalledWith(expect.objectContaining({ categories: ["bug"], category: "bug" }));
    expect(lib).toHaveBeenCalledWith(expect.objectContaining({ category: "bug", trigger: "agent" }));
  });
});

describe("\"Report a problem\" in the chat's tools row", () => {
  const entryOf = (corner: { tools: FakeEl }) => corner.tools.querySelector(".mini-report-entry")!;

  it("shows only while a report can be made, and the row with it", () => {
    const { api, corner } = mountWith({ feedback: false }, { appId: "iaa_shop", deviceId: DEVICE });
    expect(entryOf(corner).hidden).toBe(true);
    expect(corner.tools.hidden).toBe(true);
    const caps: FeedbackCapabilities = { available: true, source: "library", picker: true, screenshot: true, shake: false, pointer: "fine" };
    api.announce(caps, async () => ({ filed: false }));
    expect(entryOf(corner).hidden).toBe(false);
    expect(entryOf(corner).textContent).toBe("Report a problem");
    expect(corner.tools.hidden).toBe(false);
    api.announce({ ...caps, available: false });
    expect(entryOf(corner).hidden).toBe(true);
    expect(corner.tools.hidden).toBe(true);
  });

  it("opens the same card without the agent, one kind and no choice, and hands Send to the library as `button`", async () => {
    const { api, corner, cards, note } = mountWith({ feedback: false }, { appId: "iaa_shop", deviceId: DEVICE });
    const lib = vi.fn(async () => ({ filed: true, reportId: "fbr_5", reference: "R-5" }));
    api.announce({ available: true, source: "library", picker: false, screenshot: true, shake: false, pointer: "fine", categories: ["bug"] }, lib);
    entryOf(corner).fire("click");
    await vi.waitFor(() => expect(cards.length).toBe(1));
    const card = drawnCard(cards);
    expect(card.title).toBe("Report a problem");
    expect(card.kinds).toBeNull();
    card.write("The total is wrong");
    card.send();
    await vi.waitFor(() => expect(lib).toHaveBeenCalledWith({ message: "The total is wrong", category: "bug", pick: false, trigger: "button" }));
    await vi.waitFor(() => expect(note).toHaveBeenCalledWith("Problem reported · Reference: R-5"));
  });

  it("offers the key's kinds as a choice when there is more than one, and files the one chosen", async () => {
    const { api, corner, cards } = mountWith({ feedback: false }, { appId: "iaa_shop", deviceId: DEVICE });
    const lib = vi.fn(async () => ({ filed: true }));
    api.announce({ available: true, source: "library", picker: false, screenshot: false, shake: false, pointer: "fine", categories: ["bug", "idea"] }, lib);
    entryOf(corner).fire("click");
    await vi.waitFor(() => expect(cards.length).toBe(1));
    const card = drawnCard(cards);
    expect(card.title).toBe("Report this problem");
    expect(card.kinds).toEqual(["bug", "idea"]);
    card.pick("idea");
    card.write("A dark mode would be nice");
    card.send();
    await vi.waitFor(() => expect(lib).toHaveBeenCalledWith(expect.objectContaining({ category: "idea", trigger: "button" })));
  });
});

describe("InfiniteAgent.feedback.nudge: the library's error prompt, said by the chat", () => {
  const caps: FeedbackCapabilities = { available: true, source: "library", picker: true, screenshot: true, shake: false, pointer: "fine" };
  const bubbleOf = (corner: { wrap: FakeEl }) => corner.wrap.querySelector(".mini-report-nudge");

  it("is not shown while the panel is open, the visitor is typing, nothing can report, or with nothing to say", async () => {
    const { api, corner, setOpen } = mountWith({ feedback: false }, { appId: "iaa_shop", deviceId: DEVICE });
    expect(await api.nudge!({ text: "Something may have gone wrong. Tell us?" })).toEqual({ shown: false });
    api.announce(caps, async () => ({ filed: false }));
    expect(await api.nudge!({ text: "   " })).toEqual({ shown: false });
    setOpen(true);
    expect(await api.nudge!({ text: "Tell us?" })).toEqual({ shown: false });
    setOpen(false);
    corner.wrap.setAttribute("data-typing", "");
    expect(await api.nudge!({ text: "Tell us?" })).toEqual({ shown: false });
    expect(bubbleOf(corner)).toBeNull();
  });

  it("says it politely beside the launcher and answers when it goes: dismissed by the ✕", async () => {
    const { api, corner } = mountWith({ feedback: false }, { appId: "iaa_shop", deviceId: DEVICE });
    api.announce(caps, async () => ({ filed: false }));
    const answer = api.nudge!({ text: "Something may have gone wrong. Tell us?", reason: "error" });
    const bubble = bubbleOf(corner)!;
    expect(bubble.getAttribute("aria-live")).toBe("polite");
    expect(bubble.children[0]!.textContent).toBe("Something may have gone wrong. Tell us?");
    expect(corner.wrap.children.indexOf(bubble)).toBe(corner.wrap.children.indexOf(corner.launcher) - 1);
    // One at a time.
    expect(await api.nudge!({ text: "Again?" })).toEqual({ shown: false });
    bubble.querySelector(".mini-nudge-x")!.fire("click");
    expect(await answer).toEqual({ shown: true, outcome: "dismissed" });
    expect(bubbleOf(corner)).toBeNull();
  });

  it("expires by itself, its clock held while somebody is on it", async () => {
    vi.useFakeTimers();
    try {
      const { api, corner } = mountWith({ feedback: false }, { appId: "iaa_shop", deviceId: DEVICE });
      api.announce(caps, async () => ({ filed: false }));
      let result: unknown = null;
      void api.nudge!({ text: "Tell us?" }).then((r) => (result = r));
      bubbleOf(corner)!.fire("pointerenter");
      await vi.advanceTimersByTimeAsync(NUDGE_MS + 1000);
      expect(result).toBeNull();
      bubbleOf(corner)!.fire("pointerleave");
      await vi.advanceTimersByTimeAsync(NUDGE_MS);
      expect(result).toEqual({ shown: true, outcome: "expired" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens the library's sheet with `error_prompt` on a tap, or the embed's own card without one", async () => {
    const { api, corner } = mountWith({ feedback: false }, { appId: "iaa_shop", deviceId: DEVICE });
    const lib = vi.fn(async () => ({ filed: true }));
    api.announce(caps, lib);
    const answer = api.nudge!({ text: "Tell us?" });
    bubbleOf(corner)!.children[0]!.fire("click");
    expect(await answer).toEqual({ shown: true, outcome: "tapped" });
    expect(lib).toHaveBeenCalledWith({ trigger: "error_prompt", category: "bug" });

    const own = mountWith({ feedback: true, messages: true }, { appId: "iaa_shop", deviceId: DEVICE });
    const tapped = own.api.nudge!({ text: "Tell us?" });
    bubbleOf(own.corner)!.children[0]!.fire("click");
    expect(await tapped).toEqual({ shown: true, outcome: "tapped" });
    await vi.waitFor(() => expect(own.cards.length).toBe(1));
    await tick();
  });

  it("cuts a long line on a word", () => {
    expect(nudgeText("a ".repeat(200)).length).toBeLessThanOrEqual(NUDGE_MAX);
    expect(nudgeText("  Tell\n us? ")).toBe("Tell us?");
    expect(nudgeText(42)).toBe("");
  });
});

describe("the report card's layout", () => {
  // The card is a column inside `.mini-ask`, a WRAPPING row whose paragraphs take `flex-basis: 100%`.
  // In a column that 100% is the card's height, so without these rules the title filled one column and
  // the box and buttons wrapped into a second one beside it, off the panel's edge (2026-10-16).
  it("is one column that never wraps, with paragraphs their own height and children allowed to shrink", async () => {
    const { REPORT_CSS } = await import("../../embed/src/report/card.js");
    const rule = (selector: string): string => REPORT_CSS.match(new RegExp(`${selector.replace(/[.*>]/g, (c) => `\\${c}`)}\\s*\\{([^}]*)\\}`))?.[1] ?? "";
    expect(rule(".mini-report")).toMatch(/flex-direction:\s*column/);
    expect(rule(".mini-report")).toMatch(/flex-wrap:\s*nowrap/);
    expect(rule(".mini-report p")).toMatch(/flex:\s*none/);
    expect(rule(".mini-report > *")).toMatch(/min-width:\s*0/);
  });
});
