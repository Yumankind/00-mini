/**
 * The local-AI offer: the twin guard, the two branches, the provider order, and the one-host rule.
 *
 * WHY these four and not a mock of MediaPipe: nothing here can load a model — node has no WebGPU
 * and no Cache Storage — so what is testable is the PROMISE the panel makes before the download
 * (a size, a name, a licence, an order) and the rule that keeps the mirror in one place. Every one
 * of those is a thing that silently rots: a catalogue row changes, a fallback stops being reached,
 * a base URL gets copied into a second file, and the first symptom is a 404 on somebody's website.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  LITERT_CATALOG,
  LITERT_VERSION,
  WEBLLM_CATALOG,
  WEBLLM_MODEL_BASE_URL as PACKAGE_WEBLLM_MODEL_BASE_URL,
  localProviders,
  offeredOn,
  type LocalProvider,
} from "@00/agent-models";
import {
  LITERT_EMBED_MODEL_ID,
  LITERT_MODEL_BASE_URL,
  LITERT_OFFER,
  LITERT_WASM_BASE_URL,
  LOCAL_AI_OFFERS,
  MEDIAPIPE_VERSION,
  NO_WEBGPU_NOTE,
  WEBLLM_EMBED_MODEL_ID,
  WEBLLM_MODEL_BASE_URL,
  WEBLLM_OFFER,
  WEBLLM_PHONE_MODEL_ID,
  WEBLLM_PHONE_OFFER,
  MEDIAPIPE_FOOTPRINT_NOTE,
  MIRROR_HOST,
  hasWebGpu,
  isPhone,
  localAiOffer,
} from "../../embed/src/local-ai.js";
import { pickLocalProvider, progressLine, progressPart } from "../../embed/src/model-entry.js";

const here = dirname(fileURLToPath(import.meta.url));
const embedSrc = join(here, "../../embed/src");

/** A computer: no `userAgentData.mobile`, and a viewport nobody would call a phone. */
const desktop = { gpu: {} };
/** A phone that says so, which is Chrome and Edge on Android. */
const phone = { gpu: {}, userAgentData: { mobile: true } };

describe("the offer the visitor is shown", () => {
  it("promises Llama 3.2 1B over web-llm when the browser has WebGPU", () => {
    const offer = localAiOffer(desktop);
    expect(offer.provider).toBe("webllm");
    expect(offer.sizeMb).toBe(879);
    expect(offer.model.name).toBe("Llama 3.2 1B");
    expect(offer.model.licenseName).toBe("Llama 3.2 Community License");
    // That licence links; it has no Prohibited Use Policy page, so there is no third link to show.
    expect(offer.model.useRestrictionsUrl).toBeUndefined();
    expect(offer.note).toBeUndefined();
  });

  /**
   * The embed's offer was the one place in the product that named a model by ID rather than asking a
   * catalogue, so hiding the row in `@00/agent-models` would not have moved it. This is the pin that
   * says it moved: one offer, and it is not the Gemma one.
   */
  it("offers the hidden Gemma 3 row to nobody, on any branch of the probe", () => {
    expect(LOCAL_AI_OFFERS).toEqual([WEBLLM_OFFER, WEBLLM_PHONE_OFFER]);
    for (const offer of [localAiOffer(desktop), localAiOffer({}), localAiOffer(phone)]) {
      expect(offer.provider).toBe("webllm");
      expect(offer.modelId).not.toBe(LITERT_EMBED_MODEL_ID);
      expect(offer.model.name).not.toContain("Gemma");
    }
    expect(localAiOffer(desktop).modelId).toBe(WEBLLM_EMBED_MODEL_ID);
    // And the row it used to offer is hidden at the source, which is what made this necessary.
    expect(LITERT_CATALOG.find((m) => m.id === LITERT_EMBED_MODEL_ID)?.hidden).toBe(true);
  });

  /**
   * THE PHONE BRANCH (2026-09-13). A phone gets Qwen3.5 0.8B under the library compiled for it —
   * 448 MB, and a working set of 585 — rather than the 879 MB row, which on an iPhone is a coin toss
   * against a tab that is killed between 1.1 and 1.6 GB. It was Qwen3 0.6B for one day.
   */
  it("offers a phone the small row, and a computer the better one", () => {
    const small = localAiOffer(phone);
    expect(small.modelId).toBe(WEBLLM_PHONE_MODEL_ID);
    expect(small.model.name).toBe("Qwen3.5 0.8B (phone)");
    expect(small.sizeMb).toBe(448);
    expect(small.model.licenseName).toBe("Apache License 2.0");
    expect(small.model.useRestrictionsUrl).toBeUndefined();
    expect(small.note).toBeUndefined();
    expect(localAiOffer(desktop).modelId).toBe(WEBLLM_EMBED_MODEL_ID);
  });

  /**
   * Safari on iOS ships no `userAgentData` at all, and it is the browser this whole tier is about —
   * so the width fallback is not a detail, it is the path an iPhone actually takes.
   */
  it("falls back to the viewport where the browser will not say, which is Safari", () => {
    expect(isPhone({ gpu: {} }, 390)).toBe(true);
    expect(isPhone({ gpu: {} }, 1440)).toBe(false);
    expect(localAiOffer({ gpu: {} }, { innerWidth: 390 }).modelId).toBe(WEBLLM_PHONE_MODEL_ID);
    expect(localAiOffer({ gpu: {} }, { innerWidth: 1440 }).modelId).toBe(WEBLLM_EMBED_MODEL_ID);
    // And what the browser says WINS over the width: a phone in landscape is still a phone.
    expect(isPhone(phone, 1440)).toBe(true);
    expect(isPhone({ gpu: {}, userAgentData: { mobile: false } }, 390)).toBe(false);
  });

  it("still says why, when the browser has no WebGPU — on both devices", () => {
    const offer = localAiOffer({});
    expect(offer.provider).toBe("webllm");
    expect(offer.sizeMb).toBe(879);
    expect(offer.note).toBe(NO_WEBGPU_NOTE);
    expect(offer.note).toContain("WebGPU");
    // The warning rides on whichever row the device would have had; it never swaps the row.
    const onAPhone = localAiOffer({ userAgentData: { mobile: true } });
    expect(onAPhone.modelId).toBe(WEBLLM_PHONE_MODEL_ID);
    expect(onAPhone.note).toBe(NO_WEBGPU_NOTE);
  });

  /**
   * NOTE 15 of the QA pass: pressing "Load local AI" used to add a `<script>` to the HOST page —
   * MediaPipe's own wasm loader, in the host page's main world — and the embed, which promises not to
   * touch the page it sits on, named that exception BEFORE the button was pressed. The offered row
   * does not load MediaPipe any more, so the sentence must be GONE from the offer rather than left
   * there as a warning about something that no longer happens. The note itself stays exported and
   * stays attached to `LITERT_OFFER`, for the deploy that hands the walk a LiteRT provider.
   */
  it("no longer warns about MediaPipe, because the offered row does not load it", () => {
    expect(localAiOffer(desktop).footprint).toBeUndefined();
    expect(localAiOffer(phone).footprint).toBeUndefined();
    expect(localAiOffer({}).footprint).toBeUndefined();
    expect(LITERT_OFFER.footprint).toBe(MEDIAPIPE_FOOTPRINT_NOTE);
    expect(MEDIAPIPE_FOOTPRINT_NOTE).toContain(MIRROR_HOST);
    expect(MEDIAPIPE_FOOTPRINT_NOTE).toContain("Content-Security-Policy");
  });

  it("reads the mirror's host off the one URL that names it, rather than spelling it again", () => {
    expect(LITERT_MODEL_BASE_URL.startsWith(`https://${MIRROR_HOST}/`)).toBe(true);
    expect(LITERT_WASM_BASE_URL.startsWith(`https://${MIRROR_HOST}/`)).toBe(true);
  });

  it("probes the real navigator when nobody hands it one", () => {
    // Node 24 has a `navigator`; it has no `gpu`, which is the honest answer for this environment.
    expect(hasWebGpu()).toBe(false);
    expect(localAiOffer().note).toBe(NO_WEBGPU_NOTE);
    expect(hasWebGpu({ gpu: {} })).toBe(true);
  });
});

describe("the twin guard: the offer against the real catalogues", () => {
  // The LiteRT row is HIDDEN, not deleted — that is the whole of `hidden` — so the guard still holds.
  // It is what would notice the day somebody removed the row instead, which would break the deploy
  // that hands `pickLocalProvider` its own LiteRT provider and the visitor who already downloaded it.
  it("names a LiteRT row that still exists, hidden, with that row's licence", () => {
    const row = LITERT_CATALOG.find((m) => m.id === LITERT_EMBED_MODEL_ID);
    expect(row, `${LITERT_EMBED_MODEL_ID} is gone from LITERT_CATALOG`).toBeDefined();
    expect(row!.hidden).toBe(true);
    expect(LITERT_OFFER.model.licenseName).toBe(row!.license.name);
    expect(LITERT_OFFER.model.licenseUrl).toBe(row!.license.url);
    expect(LITERT_OFFER.model.useRestrictionsUrl).toBe(row!.license.useRestrictionsUrl);
    // The asset the mirror must hold, under the base URL named in local-ai.ts.
    expect(row!.assetFile).toBe("gemma3-270m-it-q4_0-web.task");
  });

  it("names a WebLLM row that exists, is offered, and the number that row publishes", () => {
    const row = WEBLLM_CATALOG.find((m) => m.id === WEBLLM_EMBED_MODEL_ID);
    expect(row, `${WEBLLM_EMBED_MODEL_ID} is gone from WEBLLM_CATALOG`).toBeDefined();
    expect(WEBLLM_OFFER.sizeMb).toBe(row!.vramMb);
    // The gate reads the peak, and the peak is the catalogue's own number.
    expect(WEBLLM_OFFER.peakMb).toBe(row!.vramMb);
    expect(WEBLLM_OFFER.model.name).toBe(row!.label);
    // It must be a row the catalogue still offers — on a COMPUTER, which since 2026-09-13 is the
    // only harness it is offered on and the only one `localAiOffer` ever hands it to. It lost
    // `browser-phone` the day the compiled 705 MB Llama phone row arrived: the same weights, a
    // smaller working set, and the phone branch below is what a phone takes anyway.
    expect(row!.hidden).toBeUndefined();
    expect(offeredOn(row!, "browser-desktop")).toBe(true);
    expect(localAiOffer(desktop).modelId).toBe(row!.id);
  });

  /**
   * THE PHONE ROW'S TWIN GUARD (2026-09-12). Same shape as the one above, with one extra assertion
   * that only this row can make: its `sizeMb` is BYTES OVER THE WIRE and not `vramMb`, because the
   * mirror publishes this model and therefore the honest number exists. The invariant that catches a
   * paste of the wrong one is that a download is never larger than the working set it becomes.
   */
  it("names a phone row that exists, is offered on a phone, and brings its own library", () => {
    const row = WEBLLM_CATALOG.find((m) => m.id === WEBLLM_PHONE_MODEL_ID);
    expect(row, `${WEBLLM_PHONE_MODEL_ID} is gone from WEBLLM_CATALOG`).toBeDefined();
    expect(WEBLLM_PHONE_OFFER.model.name).toBe(row!.label);
    expect(row!.hidden).toBeUndefined();
    expect(offeredOn(row!, "browser-phone")).toBe(true);
    expect(offeredOn(row!, "browser-desktop")).toBe(true);
    // 448 MB of weights becoming 727 MB of working set: the download is the smaller of the two.
    expect(WEBLLM_PHONE_OFFER.sizeMb).toBeLessThan(row!.vramMb);
    expect(WEBLLM_PHONE_OFFER.peakMb).toBe(row!.vramMb);
    expect(row!.vramMb).toBe(727);
    // The button's number is the mirror's, to the megabyte: `weightsBytes` is pinned to the publish
    // script's own table in the package's tests, so the chain from the bucket to the button holds.
    expect(Math.ceil(row!.weightsBytes! / 1e6)).toBe(WEBLLM_PHONE_OFFER.sizeMb);
    // And it is the library that makes the row possible: the stock one reserves 391 MB of batch
    // state for a hybrid-attention model nothing in a browser batches. `-ctx4096` is the second
    // round's half of it — the window the embed's own turn has to fit in, written into the file name.
    expect(row!.modelLib).toContain("-webgpu-phone-ctx4096.wasm");
    expect(row!.contextTokens).toBe(4096);
    expect(row!.weightsBase).toBe("Qwen3.5-0.8B-q4f16_1-MLC");
    // It is also the row the PWA hands a phone that has never chosen — one brain, both surfaces.
    expect(row!.phoneDefault).toBe(true);
  });

  it("derives the WebLLM mirror from the one URL that names the host, and agrees with the package", () => {
    expect(WEBLLM_MODEL_BASE_URL).toBe(PACKAGE_WEBLLM_MODEL_BASE_URL);
    expect(new URL(WEBLLM_MODEL_BASE_URL).host).toBe(MIRROR_HOST);
  });

  it("pins 250 MB to the mirror's own byte count", () => {
    // `LITERT_CATALOG` carries `vramMb`, not bytes — MediaPipe publishes no download size — so the
    // number on the button is checked against the mirror catalogue snapshot that the publish script
    // sha256-verified. If that fixture ever moves, this
    // assertion is the one to re-point; it is not a licence to invent a number.
    const fixture = join(here, "../../../../packages/agent-models/test/fixtures/litert-mirror-catalog.json");
    const catalog = JSON.parse(readFileSync(fixture, "utf8")) as {
      base: string;
      assets: { file: string; bytes: number }[];
    };
    expect(catalog.base).toBe(LITERT_MODEL_BASE_URL);
    const asset = catalog.assets.find((a) => a.file === "gemma3-270m-it-q4_0-web.task");
    expect(asset).toBeDefined();
    expect(Math.ceil(asset!.bytes / 1e6)).toBe(LITERT_OFFER.sizeMb);
  });
});

/**
 * The DEFAULT candidates — the ones `pickLocalProvider` builds when a caller passes none.
 *
 * Read off the source rather than by constructing them, the same way the one-host rule below is
 * checked: building a `WebLLMProvider` in node is possible but building the pair and asserting which
 * one was NOT built is not, and what this is really pinning is a decision about which model the embed
 * downloads. The walk tests below still hand the function a fake LiteRT provider — that is the
 * caller's path, and it is meant to keep working.
 */
describe("what the embed builds when nobody hands it providers", () => {
  const source = readFileSync(join(embedSrc, "model-entry.ts"), "utf8");

  it("constructs no LiteRT provider of its own (2026-09-12)", () => {
    expect(source).toContain("new WebLLMProvider(");
    expect(source).not.toContain("new LiteRtProvider(");
    // …and it does not reach for the hidden row's id or the mirror's base URLs to do it.
    expect(source).not.toContain("LITERT_EMBED_MODEL_ID");
    expect(source).not.toContain("LITERT_MODEL_BASE_URL");
  });

  it("leaves the order to `localProviders()` rather than writing an array", () => {
    expect(source).toContain("localProviders({ webllm })");
  });
});

describe("the provider order and the fallthrough", () => {
  const fake = (id: string, readiness: unknown, load?: () => Promise<unknown>): LocalProvider =>
    ({
      id,
      async models() {
        return [];
      },
      async chat() {
        throw new Error("not used");
      },
      async *stream() {
        throw new Error("not used");
      },
      async readiness() {
        return readiness as never;
      },
      ...(load ? { load } : {}),
    }) as unknown as LocalProvider;

  it("still puts LiteRT first when a caller hands it one, and offers only web-llm by itself", () => {
    const litert = fake("local-litert", { ready: true });
    const webllm = fake("local", { ready: true });
    // The ORDER is `localProviders()`' and it is unchanged — the embed just stops handing it a
    // LiteRT provider, so what the embed itself offers is one row (2026-09-12).
    expect(localProviders({ litert, webllm }).map((p) => p.id)).toEqual(["local-litert", "local"]);
    expect(localProviders({ webllm }).map((p) => p.id)).toEqual(["local"]);
    // Two rows since the phone tier, both web-llm's: which of them is offered is the device's
    // question (`localAiOffer`), not the walk's.
    expect(LOCAL_AI_OFFERS.map((o) => o.provider)).toEqual(["webllm", "webllm"]);
  });

  it("takes LiteRT when it comes up", async () => {
    const picked = await pickLocalProvider({
      providers: [
        { provider: fake("local-litert", { ready: false, reason: "download" }, async () => undefined), offer: LITERT_OFFER },
        { provider: fake("local", { ready: true }), offer: WEBLLM_OFFER },
      ],
    });
    expect(picked?.providerId).toBe("local-litert");
    expect(picked?.offer.model.name).toBe("Gemma 3 270m");
  });

  it("walks on to web-llm when LiteRT says unsupported", async () => {
    const picked = await pickLocalProvider({
      providers: [
        { provider: fake("local-litert", { ready: false, reason: "unsupported" }), offer: LITERT_OFFER },
        { provider: fake("local", { ready: true }), offer: WEBLLM_OFFER },
      ],
    });
    expect(picked?.providerId).toBe("local");
    expect(picked?.offer.model.name).toBe("Llama 3.2 1B");
  });

  it("walks on when LiteRT is ready but will not LOAD — the wasm fileset, the GPU delegate", async () => {
    // Both providers gate `readiness()` on `navigator.gpu`, so on the machines this fallback exists
    // for readiness answers the same for both. The difference shows up at load, and the walk has to
    // reach it or the fallback is decoration.
    const picked = await pickLocalProvider({
      providers: [
        {
          provider: fake("local-litert", { ready: false, reason: "download" }, async () => {
            throw new Error("the fileset could not be created");
          }),
          offer: LITERT_OFFER,
        },
        { provider: fake("local", { ready: true }, async () => undefined), offer: WEBLLM_OFFER },
      ],
    });
    expect(picked?.providerId).toBe("local");
  });

  it("answers null, with a line for the button, when neither can run", async () => {
    const lines: string[] = [];
    const picked = await pickLocalProvider({
      onProgress: (l) => lines.push(l),
      providers: [
        { provider: fake("local-litert", { ready: false, reason: "unsupported" }), offer: LITERT_OFFER },
        {
          provider: fake("local", { ready: false, reason: "download" }, async () => {
            throw new Error("no adapter");
          }),
          offer: WEBLLM_OFFER,
        },
      ],
    });
    expect(picked).toBeNull();
    expect(lines.join(" ")).toContain("no adapter");
  });

  it("reads both progress shapes, and the one that is still arriving upstream", () => {
    expect(progressLine({ text: "Downloading gemma3-270m-it-q4_0-web…" })).toContain("Downloading");
    expect(progressLine({ progress: 0.4, timeElapsed: 3 })).toBe("40%");
    expect(progressLine({ loadedBytes: 12_500_000 })).toBe("13 MB");
    // A readiness that grows a `progress` field, or anything else unexpected, must not throw.
    expect(progressLine({ ready: false, reason: "download", progress: undefined })).toBe("Loading…");
    expect(progressLine(undefined)).toBe("Loading…");
  });

  it("says how far along, for the panel's bar, and nothing when the report does not say", () => {
    expect(progressPart({ progress: 0.4, text: "Fetching param cache[3/40]" })).toBe(0.4);
    expect(progressPart({ loadedBytes: 250, totalBytes: 1000 })).toBe(0.25);
    expect(progressPart({ progress: 1.3 })).toBe(1);
    expect(progressPart({ progress: -0.1 })).toBe(0);
    // A sentence without a figure leaves the bar where it was.
    expect(progressPart({ text: "Loading model from cache" })).toBeUndefined();
    expect(progressPart({ loadedBytes: 5, totalBytes: 0 })).toBeUndefined();
    expect(progressPart(undefined)).toBeUndefined();
  });
});

describe("one host, one place", () => {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (path.endsWith(".ts")) files.push(path);
    }
  };
  walk(embedSrc);

  /** Comments first: a host named in prose is documentation, not a fetch. */
  const code = (source: string): string =>
    source
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

  it("has files to check", () => {
    expect(files.length).toBeGreaterThan(10);
  });

  for (const file of files) {
    const name = relative(embedSrc, file);
    it(`names no network host in ${name}`, () => {
      const hosts = [...code(readFileSync(file, "utf8")).matchAll(/https?:\/\/([A-Za-z0-9.-]+)/g)].map((m) => m[1]!);
      const unique = [...new Set(hosts)];
      if (name === "local-ai.ts") {
        // The one module allowed to know where the MODEL lives: the mirror, and the two licences it
        // must point a person at before they download the weights.
        // `www.apache.org` joined on 2026-09-12 with the phone row, whose licence is Apache-2.0.
        expect(unique.filter((h) => !["dl.0-0.chat", "ai.google.dev", "www.llama.com", "www.apache.org"].includes(h))).toEqual([]);
        return;
      }
      if (name === "chat/promo.ts") {
        // Two LINKS a person presses, never a fetch (2026-09-27): our own sites' "add a chat like this"
        // banner points at the Mini's home or Overblast's website-chat page, and at nothing else.
        expect(unique.sort()).toEqual(["mini.0-0.chat", "overblast.app"]);
        return;
      }
      if (name === "panel/credit.ts") {
        // The credit's LINK, never a fetch (decision D8, website chat phase 3): a workspace's website
        // chat credits Overblast and links to its home page, which a person presses. Nothing else.
        expect(unique).toEqual(["overblast.app"]);
        return;
      }
      if (name === "visitor/maps-link.ts") {
        // The About sheet's address row (2026-10-01): a map search the visitor presses, never a fetch.
        expect(unique).toEqual(["www.google.com"]);
        return;
      }
      if (name === "registry/api-base.ts") {
        expect(unique).toEqual(["infinite-registry.invalid"]);
        return;
      }
      // Everywhere else: only the three literals that never reach the network — the base a relative
      // URL is parsed against, a placeholder in an input box, and the SVG NAMESPACE, which is an
      // identifier `createElementNS` compares by string and not an address anything fetches
      // (`avatar/bloub-dom.ts` builds the bloub face element by element).
      expect(unique.filter((h) => !["x.invalid", "example.com", "www.w3.org"].includes(h))).toEqual([]);
      expect(unique).not.toContain("dl.0-0.chat");
    });
  }

  it("keeps the mirror's two base URLs on the one host, and pins the wasm version", () => {
    expect(new URL(LITERT_MODEL_BASE_URL).host).toBe("dl.0-0.chat");
    expect(new URL(LITERT_WASM_BASE_URL).host).toBe("dl.0-0.chat");
    // Cross-origin on purpose: an embed has no origin of its own on the page it runs on.
    expect(LITERT_WASM_BASE_URL).toBe(`https://dl.0-0.chat/mediapipe/genai/${MEDIAPIPE_VERSION}/wasm`);
    // The folder on the mirror is a RELEASE's folder: the version the provider was written against
    // is the version whose wasm it must be handed, or the fileset loads a loader for another build.
    expect(MEDIAPIPE_VERSION).toBe(LITERT_VERSION);
  });
});

/**
 * THE MEMORY GATE, ON THE EMBED (2026-09-12).
 *
 * The offer is 879 MB of Llama 3.2 1B, and an iPhone Safari tab is killed below what that needs once
 * the page itself is inside the ceiling — `PHONE_IOS_BUDGET_MB` is 780. So the panel on an iPhone is
 * shown the reason and no button, which is the same two sentences the PWA's picker draws. The
 * numbers live in `src/lib/device-memory.ts`, which imports nothing, so `e.js` pays for arithmetic.
 */
describe("the memory gate", () => {
  const IPHONE = {
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
    platform: "iPhone",
    maxTouchPoints: 5,
    gpu: {},
  };
  const ANDROID = {
    userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
    maxTouchPoints: 5,
    deviceMemory: 4,
    gpu: {},
  };

  it("offers an iPhone the phone row, which fits its budget, with no warning", () => {
    const offer = localAiOffer(IPHONE as never);
    expect(offer.blocked).toBeUndefined();
    expect(offer.modelId).toBe(WEBLLM_PHONE_MODEL_ID);
    expect(offer.note).toBeUndefined();
  });

  it("offers a roomy Android the row, exactly as before", () => {
    const offer = localAiOffer(ANDROID as never);
    expect(offer.blocked).toBeUndefined();
    expect(offer.provider).toBe("webllm");
  });

  it("blocks a tiny Android with the phone's own sentence rather than the iPhone's", () => {
    // deviceMemory 1 → the 384 MB floor, under even the phone row's 516 MB.
    const offer = localAiOffer({ ...ANDROID, deviceMemory: 1 } as never);
    expect(offer.blocked).toBe("phone");
  });

  it("leaves a computer alone", () => {
    const offer = localAiOffer({ gpu: {}, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140", maxTouchPoints: 0 } as never);
    expect(offer.blocked).toBeUndefined();
  });
});
