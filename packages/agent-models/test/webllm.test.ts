/**
 * WebGPU does not exist in Node, so what is testable here is exactly what this provider promises to
 * decide BEFORE it touches a GPU: the catalogue, the readiness gate, the fallback parser, and the
 * mapping either side of a mocked engine. The two twin guards read the installed `@mlc-ai/web-llm`
 * itself — the whole point of pinning against the package rather than against a memory of it.
 */
import { readFileSync } from "node:fs";
import { functionCallingModelIds, prebuiltAppConfig } from "@mlc-ai/web-llm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { offeredOn } from "../src/types.js";
import {
  supportsNativeTools,
  WEBLLM_CATALOG,
  WEBLLM_DEFAULT_MODEL_ID,
  WEBLLM_MODEL_BASE_URL,
  WEBLLM_NATIVE_TOOL_MODEL_IDS,
  webllmCatalogFor,
  webllmLocalRows,
  webllmMirrorUrl,
  webllmModelList,
  webllmModelRecord,
  webllmModelRecords,
  WebLLMProvider,
} from "../src/webllm.js";
import type { WebLLMEngineLike } from "../src/webllm.js";
import { collect } from "./helpers.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

function withWebGpu(): void {
  vi.stubGlobal("navigator", { gpu: {} });
}

/** An engine that answers whatever it is handed, and records the request it was given. */
function mockEngine(answer: unknown): WebLLMEngineLike & { requests: Record<string, unknown>[]; interrupted: number } {
  const requests: Record<string, unknown>[] = [];
  const engine = {
    requests,
    interrupted: 0,
    chat: {
      completions: {
        async create(request: Record<string, unknown>) {
          requests.push(request);
          return typeof answer === "function" ? (answer as () => unknown)() : answer;
        },
      },
    },
    interruptGenerate() {
      engine.interrupted++;
    },
    async unload() {
      /* nothing to free in a mock */
    },
  };
  return engine;
}

async function* chunks(...items: unknown[]): AsyncGenerator<unknown> {
  for (const item of items) yield item;
}

// ── The catalogue ───────────────────────────────────────────────────────────────────────────────

describe("the curated catalogue", () => {
  it("names only models the installed prebuilt config actually carries, unless it brings its own record", () => {
    const known = new Set(prebuiltAppConfig.model_list.map((m) => m.model_id));
    for (const model of WEBLLM_CATALOG) {
      // A row that builds its own `ModelRecord` is allowed an id web-llm has never heard of — that is
      // the whole point of `Qwen3-0.6B-q4f16_1-MLC-phone`, which is the prebuilt weights under a
      // library web-llm does not ship. Everything else must still be an id the package resolves, or
      // it is a download that 404s minutes into a person's first visit.
      if (webllmModelRecord(model)) continue;
      expect(known.has(model.id), `${model.id} is not in prebuiltAppConfig and brings no record`).toBe(true);
    }
    expect(known.has(WEBLLM_DEFAULT_MODEL_ID)).toBe(true);
  });

  it("reports every entry as a small local model, since that is what level 0 is", () => {
    for (const model of WEBLLM_CATALOG) {
      expect(model.class).toBe("small");
      expect(model.local).toBe(true);
      expect(model.supportsTools).toBe(true);
      expect(model.vramMb).toBeLessThan(2500);
    }
  });

  it("keeps its own vram figures in step with the prebuilt config's, where the library is the prebuilt one", () => {
    for (const model of WEBLLM_CATALOG) {
      // The phone row's library is not web-llm's, so neither is its VRAM: the prebuilt figure for
      // these weights is 1,403 MB and the whole finding is that 1,403 is the cs1k library's working
      // buffers, not the weights. Its own arithmetic is pinned below.
      if (model.prefillChunkSize !== undefined) continue;
      const actual = prebuiltAppConfig.model_list.find((m) => m.model_id === model.id)?.vram_required_MB;
      expect(Math.round(actual ?? 0), `${model.id} vram drifted`).toBe(Math.round(model.vramMb));
    }
  });

  /**
   * THE PHONE TIER (2026-09-12), pinned as three rows and one number.
   *
   * The number is the one a phone lives or dies by, so it is re-derived here rather than quoted: an
   * iPhone Safari tab is killed between 1.1 and 1.6 GB, and a row claiming to fit must say why.
   */
  describe("the phone tier", () => {
    // `offeredOn` and not a `hosts.includes`: since 2026-09-13 a withdrawn row keeps its `hosts`
    // array (the array is still true about where the row would belong), so reading the array alone
    // would count `SmolLM2-360M-Instruct-q4f16_1-MLC` as an offer nobody is making.
    const phone = WEBLLM_CATALOG.filter((m) => offeredOn(m, "browser-phone"));

    it("offers exactly three rows on a phone, and they are the ones the mirror serves", () => {
      // 2026-09-13, second round: the phone list is the libraries THIS REPO compiled at a window wide
      // enough to hold a turn. `Qwen3-0.6B-q4f16_1-MLC-phone` left it — RiverRider's library exists
      // only at 1,024 tokens, which no PWA turn fits in, and there is no 0.6B build of our own to
      // widen. The two `_cs1k` rows had already stepped back in the first round.
      expect(phone.map((m) => m.id)).toEqual([
        "Qwen3.5-0.8B-q4f16_1-MLC-phone",
        "Llama-3.2-1B-Instruct-q4f16_1-MLC-phone",
        "SmolLM2-360M-Instruct-q4f16_1-MLC-phone",
      ]);
      for (const row of phone) {
        expect(row.hosts, row.id).toEqual(["browser-desktop", "browser-phone"]);
        expect(row.class, row.id).toBe("small");
        expect(row.local, row.id).toBe(true);
        expect(row.vision, row.id).toBe(false);
        expect(row.hidden, row.id).toBeUndefined();
        expect(row.weightsBase, row.id).toBeTruthy();
        expect(row.modelLib, row.id).toBeTruthy();
        // And every one of them is under the ceiling. 1,100 MB is the bottom of the killed range.
        expect(row.vramMb, row.id).toBeLessThan(1100);
        /**
         * AND THE WINDOW IS THE POINT OF THE SECOND ROUND, so every row states one no narrower than
         * the one that could not hold a turn at all.
         *
         * A first turn of the PWA really costs 2,445 tokens — web-llm's own tokenizer, driven through
         * the app on 2026-09-13: the system prompt after every trim, sixteen tool signatures, the
         * message. (The runtime's `chars / 3.5` heuristic puts the same prompt at ~1,700, which is
         * why it trims nothing further and why the slack in a 4,096 window is what actually saves
         * the turn.) 1,024 is out by more than double; the two 4,096 rows hold it with ~1,600 to
         * spare; Llama's 2,048 does not, which its own assertion below says.
         */
        expect(row.contextTokens, row.id).toBeGreaterThanOrEqual(2048);
        // The overrides may never exceed what the library was compiled with, and these three rows
        // declare exactly the window their own library carries in its file name.
        expect(row.contextWindowSize, row.id).toBe(row.contextTokens);
        expect(row.modelLib, row.id).toContain(`-ctx${row.contextTokens}.wasm`);
      }
    });

    it("states the Qwen3 0.6B phone row's arithmetic, which is the whole finding", () => {
      const row = WEBLLM_CATALOG.find((m) => m.id === "Qwen3-0.6B-q4f16_1-MLC-phone")!;
      expect(row.label).toBe("Qwen3 0.6B (phone)");
      // WITHDRAWN in the second round of 2026-09-13, by its WINDOW and not its memory: RiverRider's
      // library is compiled at 1,024 tokens, this repo has no 0.6B build to widen, and a turn needs
      // ~1,640. Hidden rather than deleted — the arithmetic below is still true and still the reason
      // the tier exists at all, and an id already in somebody's Cache Storage still resolves.
      expect(row.hidden).toBe(true);
      expect(offeredOn(row, "browser-phone")).toBe(false);
      expect(row.contextTokens).toBe(1024);
      expect(row.contextWindowSize).toBe(1024);
      expect(row.prefillChunkSize).toBe(128);
      // 320 MB parameters + 79 MB temporary buffers (mlc_llm compile's own two figures for
      // `Qwen3-0.6B-q4f16_1_ctx1024_cs128-webgpu.wasm`) + the KV cache at a 1,024-token window:
      //   28 layers × 8 KV heads × 128 dims × 2 (K and V) × 2 bytes (f16) × 1,024 tokens.
      const kvBytes = 28 * 8 * 128 * 2 * 2 * 1024;
      expect(kvBytes).toBe(117_440_512);
      expect(row.vramMb).toBe(320 + 79 + Math.round(kvBytes / 1e6));
      // And the prebuilt twin, for the contrast that is the reason this row exists at all: the same
      // weights, a library compiled at 1,024, and 1,403 MB — which no phone holds.
      const prebuilt = WEBLLM_CATALOG.find((m) => m.id === "Qwen3-0.6B-q4f16_1-MLC")!;
      expect(prebuilt.vramMb).toBe(1403);
      expect(prebuilt.hosts).toEqual(["browser-desktop"]);
      expect(prebuilt.weightsBase).toBeUndefined();
    });

    it("offers Llama 3.2 1B (phone) as a trial that names its own limit, with the arithmetic behind it", () => {
      const llama = WEBLLM_CATALOG.find((m) => m.id === "Llama-3.2-1B-Instruct-q4f16_1-MLC-phone")!;
      expect(llama.phoneTrial).toBe(true);
      expect(llama.hidden).toBeUndefined();
      expect(llama.note).toMatch(/2,048/);
      expect(llama.note).toMatch(/long first message/);
      expect(llama.vramMb).toBe(739);
      /**
       * IT IS THE NARROW ONE, AND THAT IS ARITHMETIC. 0.031 MB of KV per token against 663 MB of
       * parameters puts a 4,096-token window at 802 MB, past the 780 an iPhone tab is budgeted;
       * 2,048 lands at 739. So it is the only phone row that is not at 4,096 — and 2,048 is NOT
       * enough for a turn of this app: a real tokenizer counted the first turn at 2,445 tokens, so
       * web-llm refuses it here and answers it on the 4,096 rows. That is the sharpest of the three
       * things `phoneTrial` now marks, and it is why the flag stays on this row.
       */
      expect(llama.contextTokens).toBeLessThan(2445);
      expect(llama.contextTokens).toBe(2048);
      expect(llama.contextWindowSize).toBe(2048);
      expect(663 + 11 + Math.round(2048 * 0.031)).toBeLessThan(780);
      expect(663 + 11 + Math.round(4096 * 0.031)).toBeGreaterThan(780);
      // `phoneTrial` is a mark, never a gate: the row still names the harness in `hosts`, and
      // `offeredOn` is the only thing that decides — and with `hidden` gone it now says yes.
      expect(llama.hosts).toEqual(["browser-desktop", "browser-phone"]);
      expect(offeredOn(llama, "browser-phone")).toBe(true);
      // It is the only trial — and the 879 MB prebuilt-library row it replaced gave the flag up with
      // the harness, because a flag that marks an offer means nothing on a row that makes none.
      expect(WEBLLM_CATALOG.filter((m) => m.phoneTrial).map((m) => m.id)).toEqual([llama.id]);
      const desktopLlama = WEBLLM_CATALOG.find((m) => m.id === "Llama-3.2-1B-Instruct-q4f16_1-MLC")!;
      expect(desktopLlama.hosts).toEqual(["browser-desktop"]);
      expect(desktopLlama.phoneTrial).toBeUndefined();
      expect(desktopLlama.vramMb).toBe(879);
      // It stays the router's fallthrough, which is a desktop fact and was never a phone one.
      expect(WEBLLM_DEFAULT_MODEL_ID).toBe(desktopLlama.id);
    });

    /**
     * THE COMPILED TIER (2026-09-13) — three libraries built with the MLC 0.20.0 toolchain at
     * `context_window_size=1024;prefill_chunk_size=128;max_batch_size=1`, and the numbers mlc_llm's
     * own compile printed for them. They are pinned rather than quoted for the same reason the Qwen3
     * arithmetic above is: a phone lives or dies by them.
     */
    it("states the compiled rows' arithmetic and the library each was built into", () => {
      const expected = [
        // id, vramMb, params + temporary + KV, the library file, the download in bytes, the window
        ["Qwen3.5-0.8B-q4f16_1-MLC-phone", 727, [404, 130, 192], "libs/Qwen3.5-0.8B-q4f16_1-webgpu-phone-ctx4096.wasm", 447_008_243, 4096],
        ["Llama-3.2-1B-Instruct-q4f16_1-MLC-phone", 739, [663, 11, 64], "libs/Llama-3.2-1B-Instruct-q4f16_1-webgpu-phone-ctx2048.wasm", 704_519_428, 2048],
        ["SmolLM2-360M-Instruct-q4f16_1-MLC-phone", 357, [194, 3, 160], "libs/SmolLM2-360M-Instruct-q4f16_1-webgpu-phone-ctx4096.wasm", 207_239_934, 4096],
      ] as const;
      for (const [id, vramMb, parts, lib, bytes, window] of expected) {
        const row = WEBLLM_CATALOG.find((m) => m.id === id)!;
        expect(row, id).toBeDefined();
        expect(row.vramMb, id).toBe(vramMb);
        expect(Math.abs(parts[0] + parts[1] + parts[2] - vramMb), `${id} arithmetic`).toBeLessThanOrEqual(2);
        expect(row.modelLib, id).toBe(lib);
        expect(row.weightsBytes, id).toBe(bytes);
        // The overrides the JS passes must not exceed what the library was compiled with, and the
        // window each was compiled with is written into its own file name — so the row, the override
        // and the bytes on the mirror cannot drift apart without this failing.
        expect(row.contextWindowSize, id).toBe(window);
        expect(row.contextTokens, id).toBe(window);
        expect(row.prefillChunkSize, id).toBe(128);
        expect(lib, id).toContain(`-ctx${window}.wasm`);
      }
    });

    it("names Qwen3.5 0.8B the phone's default, and only it", () => {
      const row = WEBLLM_CATALOG.find((m) => m.id === "Qwen3.5-0.8B-q4f16_1-MLC-phone")!;
      expect(row.label).toBe("Qwen3.5 0.8B (phone)");
      expect(row.phoneDefault).toBe(true);
      expect(row.vramMb).toBeLessThan(780);
      expect(WEBLLM_CATALOG.filter((m) => m.phoneDefault).map((m) => m.id)).toEqual([row.id]);
      // `phoneDefault` is a preference, not a gate: it has to be offered on a phone like any row.
      expect(offeredOn(row, "browser-phone")).toBe(true);
      // And it is not the smallest, which is the whole point of writing the choice down.
      const smaller = WEBLLM_CATALOG.filter((m) => offeredOn(m, "browser-phone") && m.vramMb < row.vramMb);
      expect(smaller.map((m) => m.id)).toEqual(["SmolLM2-360M-Instruct-q4f16_1-MLC-phone"]);
      // It is also the widest window a phone is offered, which since the second round is the other
      // half of being the default: 4,096 tokens hold a first turn with ~2,400 left to answer in.
      expect(row.contextTokens).toBe(4096);
    });

    it("withdraws the prebuilt-library SmolLM2 row in favour of the compiled one", () => {
      const old = WEBLLM_CATALOG.find((m) => m.id === "SmolLM2-360M-Instruct-q4f16_1-MLC")!;
      const now = WEBLLM_CATALOG.find((m) => m.id === "SmolLM2-360M-Instruct-q4f16_1-MLC-phone")!;
      expect(old.hidden).toBe(true);
      // Hidden, not deleted: an id already chosen still resolves and bytes already fetched still load.
      expect(old.vramMb).toBe(376);
      expect(offeredOn(old, "browser-desktop")).toBe(false);
      expect(offeredOn(old, "browser-phone")).toBe(false);
      // Same weights, a library compiled here, and there is nothing to weigh on the other side: the
      // compiled row is smaller at the SAME 4,096-token window, which is what "nothing to weigh"
      // means now that both rows have the window.
      expect(now.weightsBase).toBe(old.weightsBase);
      expect(now.vramMb).toBeLessThan(old.vramMb);
      expect(now.contextTokens).toBe(old.contextTokens);
      expect(now.label).toBe("SmolLM2 360M (phone)");
    });

    it("shapes these rows for the one local picker, with the licence each weight carries", () => {
      const rows = webllmLocalRows();
      expect(rows.length).toBe(WEBLLM_CATALOG.length);
      const qwen = rows.find((r) => r.id === "Qwen3.5-0.8B-q4f16_1-MLC-phone")!;
      expect(qwen.runtime).toBe("webllm");
      // `assetFile` is the id, so `chooseLocalModel` hands this provider back its own `modelId`.
      expect(qwen.assetFile).toBe(qwen.id);
      expect(qwen.license.id).toBe("apache-2.0");
      expect(qwen.onMirror).toBe(true);
      expect(qwen.bytes).toBe(447_008_243);
      // The Llama rows carry the Community Licence, its use policy, and the line it asks be shown.
      for (const id of ["Llama-3.2-1B-Instruct-q4f16_1-MLC", "Llama-3.2-1B-Instruct-q4f16_1-MLC-phone"]) {
        const llama = rows.find((r) => r.id === id)!;
        expect(llama.license.id, id).toBe("llama3.2");
        expect(llama.license.attribution, id).toBe("Built with Llama");
        expect(llama.license.useRestrictionsUrl, id).toBeTruthy();
      }
      // A row whose weights come from the Hub through web-llm's prebuilt config claims no mirror and
      // no exact size: this repo publishes neither and would be vouching for somebody else's host.
      const prebuilt = rows.find((r) => r.id === "Qwen3-0.6B-q4f16_1-MLC")!;
      expect(prebuilt.onMirror).toBe(false);
      expect(prebuilt.bytes).toBeUndefined();
    });
  });

  /**
   * The mapping from a row to what web-llm is actually handed. It is the one place a typo becomes a
   * 404 minutes into a download, so every field is pinned rather than spot-checked.
   */
  describe("the ModelRecord a row asks for", () => {
    it("resolves a relative path against the mirror and leaves an absolute URL alone", () => {
      expect(webllmMirrorUrl("libs/x.wasm")).toBe("https://dl.0-0.chat/webllm/libs/x.wasm");
      expect(webllmMirrorUrl("/libs/x.wasm")).toBe("https://dl.0-0.chat/webllm/libs/x.wasm");
      expect(webllmMirrorUrl("libs/x.wasm", "https://site.example/webllm/")).toBe("https://site.example/webllm/libs/x.wasm");
      expect(webllmMirrorUrl("https://elsewhere.example/x.wasm")).toBe("https://elsewhere.example/x.wasm");
    });

    it("builds the phone row's record exactly as web-llm's own example spells it", () => {
      const row = WEBLLM_CATALOG.find((m) => m.id === "Qwen3-0.6B-q4f16_1-MLC-phone")!;
      expect(webllmModelRecord(row)).toEqual({
        // No `resolve/main/` here: web-llm's `cleanModelUrl` appends it, and the mirror's keys carry
        // it for exactly that reason (scripts/publish-webllm-models.sh).
        model: "https://dl.0-0.chat/webllm/Qwen3-0.6B-q4f16_1-MLC",
        model_id: "Qwen3-0.6B-q4f16_1-MLC-phone",
        model_lib: "https://dl.0-0.chat/webllm/libs/Qwen3-0.6B-q4f16_1_ctx1024_cs128-webgpu.wasm",
        vram_required_MB: 516,
        low_resource_required: true,
        overrides: { context_window_size: 1024, prefill_chunk_size: 128 },
      });
    });

    it("follows a caller's own base, which is how a site serves the mirror from its origin", () => {
      const row = WEBLLM_CATALOG.find((m) => m.id === "SmolLM2-360M-Instruct-q4f16_1-MLC")!;
      const record = webllmModelRecord(row, "https://site.example/webllm")!;
      expect(record.model).toBe("https://site.example/webllm/SmolLM2-360M-Instruct-q4f16_1-MLC");
      expect(record.model_lib).toBe("https://site.example/webllm/libs/SmolLM2-360M-Instruct-q4f16_1_cs1k-webgpu.wasm");
      // A row with a context override and no prefill override carries only the half it named.
      expect(record.overrides).toEqual({ context_window_size: 4096 });
    });

    it("asks for no record at all when a row names neither half", () => {
      const plain = WEBLLM_CATALOG.find((m) => m.id === "Qwen3-1.7B-q4f16_1-MLC")!;
      expect(webllmModelRecord(plain)).toBeNull();
      // Half a record is a load that fails at the fetch rather than at the catalogue, so it is `null`
      // too — the row falls through to the prebuilt config, which is where it came from.
      expect(webllmModelRecord({ ...plain, weightsBase: "somewhere" })).toBeNull();
      expect(webllmModelRecord({ ...plain, modelLib: "libs/x.wasm" })).toBeNull();
    });

    it("SHIPPED ROWS ARE NEVER HALF A RECORD", () => {
      for (const row of WEBLLM_CATALOG) {
        expect(Boolean(row.weightsBase), row.id).toBe(Boolean(row.modelLib));
      }
    });

    it("puts its records in FRONT of the prebuilt list and merges each over its twin", () => {
      const records = webllmModelRecords();
      expect(records.map((r) => r.model_id)).toEqual([
        "Qwen3-0.6B-q4f16_1-MLC-phone",
        "Qwen3.5-0.8B-q4f16_1-MLC-phone",
        "Llama-3.2-1B-Instruct-q4f16_1-MLC-phone",
        "SmolLM2-360M-Instruct-q4f16_1-MLC-phone",
        "Llama-3.2-1B-Instruct-q4f16_1-MLC",
        "SmolLM2-360M-Instruct-q4f16_1-MLC",
      ]);
      // A WITHDRAWN ROW STILL GETS A RECORD, and that is the point of hiding rather than deleting:
      // `hidden` stops a picker OFFERING it, and somebody who chose it before today still has to be
      // able to load what is in their Cache Storage.
      const list = webllmModelList(records, prebuiltAppConfig.model_list)!;
      // First match wins in web-llm's own `findModelRecord`, so ours shadow the prebuilt twins…
      expect(list.slice(0, records.length).map((m) => m.model_id)).toEqual(records.map((r) => r.model_id));
      for (const record of records) {
        const found = list.find((m) => m.model_id === record.model_id)!;
        expect(found.model_lib, record.model_id).toBe(record.model_lib);
        expect(found.model, record.model_id).toBe(record.model);
      }
      // …and every other model web-llm ships is still reachable behind them, which a replacement list
      // would have silently broken.
      expect(list.length).toBe(records.length + prebuiltAppConfig.model_list.length);
      expect(list.some((m) => m.model_id === "Hermes-2-Pro-Mistral-7B-q4f16_1-MLC")).toBe(true);
      // The merge keeps what the prebuilt entry knew and this package has no opinion about —
      // SmolLM2's `required_features: ["shader-f16"]` is a refusal BEFORE a 376 MB download rather
      // than a failure after it.
      const smol = list.find((m) => m.model_id === "SmolLM2-360M-Instruct-q4f16_1-MLC") as { required_features?: string[] };
      expect(smol.required_features).toEqual(["shader-f16"]);
    });

    it("hands web-llm nothing at all when no row asks for a record", () => {
      const plain = WEBLLM_CATALOG.filter((m) => !m.weightsBase);
      expect(webllmModelRecords(plain)).toEqual([]);
      // `null` is what the provider reads as "pass no appConfig" — the behaviour every row had before
      // this tier existed, byte for byte.
      expect(webllmModelList([], prebuiltAppConfig.model_list)).toBeNull();
    });

    it("carries the records into the engine factory, which is the only way a library reaches web-llm", async () => {
      withWebGpu();
      let seen: readonly { model_id: string }[] | undefined;
      const provider = new WebLLMProvider({
        modelId: "Qwen3-0.6B-q4f16_1-MLC-phone",
        createEngine: async (_id, options) => {
          seen = options.modelRecords;
          return mockEngine({});
        },
      });
      await provider.load();
      expect(seen?.map((r) => r.model_id)).toContain("Qwen3-0.6B-q4f16_1-MLC-phone");
    });

    it("lets a deploy move the mirror without touching a row", async () => {
      withWebGpu();
      let seen: readonly { model_id: string; model: string }[] | undefined;
      const provider = new WebLLMProvider({
        modelId: "Qwen3-0.6B-q4f16_1-MLC-phone",
        modelBaseUrl: "https://site.example/webllm",
        createEngine: async (_id, options) => {
          seen = options.modelRecords as typeof seen;
          return mockEngine({});
        },
      });
      await provider.load();
      expect(seen?.[0]?.model).toBe("https://site.example/webllm/Qwen3-0.6B-q4f16_1-MLC");
    });
  });

  it("TWIN GUARD: web-llm's own native function-calling list is the one this file names", () => {
    expect([...WEBLLM_NATIVE_TOOL_MODEL_IDS].sort()).toEqual([...functionCallingModelIds].sort());
  });

  it("so every curated model takes the prompt-based fallback, and says so", () => {
    for (const model of WEBLLM_CATALOG) expect(supportsNativeTools(model.id)).toBe(false);
    expect(supportsNativeTools("Hermes-2-Pro-Mistral-7B-q4f16_1-MLC")).toBe(true);
    expect(new WebLLMProvider().usesFallbackTools).toBe(true);
    expect(new WebLLMProvider({ modelId: "Hermes-2-Pro-Mistral-7B-q4f16_1-MLC" }).usesFallbackTools).toBe(false);
  });

  it("filters to a phone's cap", () => {
    const phone = webllmCatalogFor({ maxVramMb: 1700 });
    expect(phone.length).toBeGreaterThan(0);
    expect(phone.every((m) => m.vramMb <= 1700)).toBe(true);
    expect(webllmCatalogFor()).toHaveLength(WEBLLM_CATALOG.length);
  });
});

// ── Readiness ───────────────────────────────────────────────────────────────────────────────────

describe("readiness", () => {
  it("says `unsupported` with no navigator.gpu, and never reaches for the engine", async () => {
    const createEngine = vi.fn();
    const provider = new WebLLMProvider({ createEngine });
    await expect(provider.readiness()).resolves.toMatchObject({ ready: false, reason: "unsupported" });
    expect(createEngine).not.toHaveBeenCalled();
    await expect(provider.load()).rejects.toMatchObject({ code: "unsupported" });
    expect(createEngine).not.toHaveBeenCalled();
  });

  it("says `download` on a WebGPU browser that has not loaded the model yet", async () => {
    withWebGpu();
    const provider = new WebLLMProvider({ createEngine: async () => mockEngine({}) });
    await expect(provider.readiness()).resolves.toMatchObject({ ready: false, reason: "download" });
    await provider.load();
    await expect(provider.readiness()).resolves.toEqual({ ready: true });
  });

  it("loads once, hands the progress callback through, and forgets a failed load", async () => {
    withWebGpu();
    const onProgress = vi.fn();
    let calls = 0;
    const provider = new WebLLMProvider({
      onProgress,
      createEngine: async (_id, opts) => {
        calls++;
        if (calls === 1) throw new Error("weights 404");
        opts.initProgressCallback?.({ progress: 1, timeElapsed: 2, text: "done" });
        return mockEngine({});
      },
    });
    await expect(provider.load()).rejects.toMatchObject({ code: "network" });
    // A failed load must not latch: the person may be offline now and online in a minute.
    await provider.load();
    expect(onProgress).toHaveBeenCalledWith({ progress: 1, timeElapsed: 2, text: "done" });
    const [a, b] = await Promise.all([provider.load(), provider.load()]);
    expect(a).toBe(b);
    expect(calls).toBe(2);
    await provider.unload();
    await expect(provider.readiness()).resolves.toMatchObject({ reason: "download" });
  });

  it("carries the typed progress web-llm can honestly report: a percentage and no bytes", async () => {
    withWebGpu();
    // The engine is held open on purpose: readiness has to be asked while the load is genuinely in
    // flight, which is the only moment a settings screen's poll ever sees.
    let finish: (() => void) | undefined;
    const provider = new WebLLMProvider({
      createEngine: async (_id, opts) => {
        opts.initProgressCallback?.({ progress: 0.42, timeElapsed: 1, text: "Fetching param cache[10/24]" });
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        return mockEngine({});
      },
    });
    const loading = provider.load();
    await Promise.resolve();
    // web-llm counts work, not bytes: `percent` is filled and `totalBytes` deliberately is not, so a
    // byte counter shows nothing rather than "0 B of 0 B".
    const mid = await provider.readiness();
    expect(mid).toMatchObject({ ready: false, reason: "download", progress: { loadedBytes: 0, percent: 42 } });
    expect(mid.ready === false && mid.progress?.totalBytes).toBeUndefined();
    expect(mid.ready === false && mid.detail).toContain("Loading");
    finish?.();
    await loading;
    await expect(provider.readiness()).resolves.toEqual({ ready: true });
  });

  it("hands back the catalogue and a stable id", async () => {
    const provider = new WebLLMProvider();
    expect(provider.id).toBe("local");
    expect(provider.modelId).toBe(WEBLLM_DEFAULT_MODEL_ID);
    await expect(provider.models()).resolves.toEqual(WEBLLM_CATALOG);
  });
});

/**
 * THE TWO CACHE DOORS (2026-09-13) — "are the bytes here" and "give the disk back".
 *
 */
describe("the cache doors", () => {
  it("says nothing about Cache Storage unless it was asked to look", async () => {
    withWebGpu();
    const cacheProbe = vi.fn(async () => true);
    const quiet = new WebLLMProvider({ createEngine: async () => mockEngine({}), cacheProbe });
    // The default. The boot asks the leader for readiness before a person has chosen anything, and a
    // probe there would pull the whole web-llm chunk on every first visit.
    const r = await quiet.readiness();
    expect(r).toMatchObject({ ready: false, reason: "download" });
    expect(r.ready === false ? r.progress : "ready").toBeUndefined();
    expect(cacheProbe).not.toHaveBeenCalled();
  });

  it("reports downloaded-but-not-loaded as a paused 100 %, not as ready", async () => {
    withWebGpu();
    const provider = new WebLLMProvider({
      modelId: "Qwen3.5-0.8B-q4f16_1-MLC-phone",
      probeCache: true,
      createEngine: async () => mockEngine({}),
      cacheProbe: async () => true,
    });
    const r = await provider.readiness();
    // NOT `ready: true`. The engine build is a multi-second wait that has not happened, and the
    // router must not pick a brain that cannot answer now. The shape is the one the app already
    // reads: `loadIsMoving` sees `paused` and shows no Stop, `readinessPhrase` says "downloaded, not
    // loaded yet", and the picker's `bytesOnDevice` turns it into "on this device".
    expect(r).toMatchObject({ ready: false, reason: "download", progress: { phase: "paused", percent: 100 } });
    expect(r.ready === false && r.detail).toContain("on this device");
    // And once the engine really is up, the ordinary answer stands.
    await provider.load();
    await expect(provider.readiness()).resolves.toEqual({ ready: true });
  });

  it("asks the probe with the row's own records, so the key is the one the load would write", async () => {
    withWebGpu();
    const seen: (readonly unknown[])[] = [];
    const provider = new WebLLMProvider({
      modelId: "Qwen3.5-0.8B-q4f16_1-MLC-phone",
      probeCache: true,
      createEngine: async () => mockEngine({}),
      cacheProbe: async (id, opts) => {
        seen.push([id, opts.modelRecords]);
        return false;
      },
    });
    await provider.readiness();
    expect(seen[0]?.[0]).toBe("Qwen3.5-0.8B-q4f16_1-MLC-phone");
    const records = seen[0]?.[1] as { model_id: string }[];
    // A row on the mirror has a record of its own; asking with the prebuilt config alone would read a
    // Hugging Face URL and answer about a model nobody downloaded.
    expect(records.some((r) => r.model_id === "Qwen3.5-0.8B-q4f16_1-MLC-phone")).toBe(true);
  });

  it("reads a probe that throws as `we cannot say`, never as a failed readiness", async () => {
    withWebGpu();
    const provider = new WebLLMProvider({
      probeCache: true,
      createEngine: async () => mockEngine({}),
      cacheProbe: async () => {
        throw new Error("no Cache Storage in this context");
      },
    });
    await expect(provider.readiness()).resolves.toMatchObject({ ready: false, reason: "download" });
  });

  it("unloads before it deletes, and answers whether the delete was performed", async () => {
    withWebGpu();
    const order: string[] = [];
    const engine = mockEngine({});
    engine.unload = async () => {
      order.push("unload");
    };
    const provider = new WebLLMProvider({
      modelId: "SmolLM2-360M-Instruct-q4f16_1-MLC-phone",
      createEngine: async () => engine,
      cacheCleaner: async (id) => {
        order.push(`delete ${id}`);
      },
    });
    await provider.load();
    await expect(provider.clearCache()).resolves.toBe(true);
    // Deleting the bytes under a live engine leaves a GPU holding weights whose source is gone.
    expect(order).toEqual(["unload", "delete SmolLM2-360M-Instruct-q4f16_1-MLC-phone"]);
    await expect(provider.readiness()).resolves.toMatchObject({ ready: false, reason: "download" });
  });

  it("says false rather than throwing when the library refuses the delete", async () => {
    withWebGpu();
    const provider = new WebLLMProvider({
      createEngine: async () => mockEngine({}),
      cacheCleaner: async () => {
        throw new Error("quota");
      },
    });
    await expect(provider.clearCache()).resolves.toBe(false);
  });
});

// ── chat and stream, against a mocked engine ────────────────────────────────────────────────────

describe("chat", () => {
  it("spends the raw schemas only on a row whose catalogue says it has the context for them", async () => {
    withWebGpu();
    const engine = mockEngine({ choices: [{ message: { content: "nothing" }, finish_reason: "stop" }] });
    const provider = new WebLLMProvider({
      createEngine: async () => engine,
      modelId: "big",
      catalog: [{ id: "big", label: "Big", class: "strong", local: true, supportsTools: true, contextTokens: 131072, vramMb: 1 }],
    });
    await provider.chat({ messages: [{ role: "user", content: "hi" }], tools: [{ name: "ls", description: "list", parameters: { type: "object" } }] });
    const sent = engine.requests[0]?.messages as { role: string; content: string }[];
    expect(sent[0]?.content).toContain("arguments schema:");
  });

  it("folds the fallback instruction into the FIRST system turn rather than adding a second", async () => {
    withWebGpu();
    const engine = mockEngine({ choices: [{ message: { content: '{"tool_call": {"name": "ls", "arguments": {}}}' }, finish_reason: "stop" }] });
    const provider = new WebLLMProvider({ createEngine: async () => engine });
    const res = await provider.chat({
      messages: [
        { role: "system", content: "you are 00" },
        { role: "user", content: "list files" },
      ],
      tools: [{ name: "ls", description: "list", parameters: { type: "object" } }],
    });

    const sent = engine.requests[0]?.messages as { role: string; content: string }[];
    expect(sent).toHaveLength(2);
    expect(sent[0]?.role).toBe("system");
    expect(sent[0]?.content).toContain("you are 00");
    expect(sent[0]?.content).toContain("tool_call");
    // No `tools` array: this model has no native function calling, so sending one would be a lie.
    expect(engine.requests[0]?.tools).toBeUndefined();

    // A SIGNATURE, not the schema dump: every curated row here declares 4096 tokens of context.
    expect(sent[0]?.content).toContain("ls() — list");
    expect(sent[0]?.content).not.toContain("arguments schema:");

    expect(res.message.toolCalls).toEqual([{ id: "call_0", name: "ls", arguments: {} }]);
    expect(res.message.content).toBe("");
    expect(res.finishReason).toBe("tool_calls");
  });

  it("prepends a system turn when the history has none", async () => {
    withWebGpu();
    const engine = mockEngine({ choices: [{ message: { content: "no tool needed" }, finish_reason: "stop" }] });
    const provider = new WebLLMProvider({ createEngine: async () => engine });
    const res = await provider.chat({ messages: [{ role: "user", content: "hi" }], tools: [{ name: "ls", description: "l", parameters: {} }] });
    const sent = engine.requests[0]?.messages as { role: string }[];
    expect(sent.map((m) => m.role)).toEqual(["system", "user"]);
    expect(res.message.content).toBe("no tool needed");
    expect(res.message.toolCalls).toBeUndefined();
  });

  it("sends a real tools array on a model that has native function calling", async () => {
    withWebGpu();
    const engine = mockEngine({
      choices: [
        {
          message: { content: "", tool_calls: [{ id: "c1", function: { name: "ls", arguments: '{"path":"."}' } }] },
          finish_reason: "tool_calls",
        },
      ],
      usage: { prompt_tokens: 3, completion_tokens: 1 },
    });
    const provider = new WebLLMProvider({ modelId: "Hermes-2-Pro-Mistral-7B-q4f16_1-MLC", createEngine: async () => engine });
    const res = await provider.chat({ messages: [{ role: "user", content: "ls" }], tools: [{ name: "ls", description: "l", parameters: {} }] });
    expect(engine.requests[0]?.tools).toEqual([{ type: "function", function: { name: "ls", description: "l", parameters: {} } }]);
    expect((engine.requests[0]?.messages as { role: string }[])[0]?.role).toBe("user");
    expect(res.message.toolCalls).toEqual([{ id: "c1", name: "ls", arguments: { path: "." } }]);
    expect(res.usage).toEqual({ inputTokens: 3, outputTokens: 1 });
  });

  it("passes an assistant tool call and its result back down in the OpenAI shape", async () => {
    withWebGpu();
    const engine = mockEngine({ choices: [{ message: { content: "done" }, finish_reason: "stop" }] });
    const provider = new WebLLMProvider({ createEngine: async () => engine });
    await provider.chat({
      messages: [
        { role: "assistant", content: "", toolCalls: [{ id: "c1", name: "ls", arguments: { path: "." } }] },
        { role: "tool", content: "a.md", toolCallId: "c1" },
      ],
    });
    const sent = engine.requests[0]?.messages as Record<string, unknown>[];
    expect((sent[0]?.tool_calls as { function: { arguments: string } }[])[0]?.function.arguments).toBe('{"path":"."}');
    expect(sent[1]).toEqual({ role: "tool", tool_call_id: "c1", content: "a.md" });
  });

  it("refuses on an aborted signal without loading anything", async () => {
    withWebGpu();
    const controller = new AbortController();
    controller.abort();
    const createEngine = vi.fn();
    await expect(new WebLLMProvider({ createEngine }).chat({ messages: [], signal: controller.signal })).rejects.toMatchObject({ code: "aborted" });
    expect(createEngine).not.toHaveBeenCalled();
  });

  it("types an engine failure rather than leaking it raw", async () => {
    withWebGpu();
    const engine = mockEngine(() => {
      throw new Error("out of memory");
    });
    const provider = new WebLLMProvider({ createEngine: async () => engine });
    await expect(provider.chat({ messages: [] })).rejects.toMatchObject({ code: "network", providerId: "local" });
  });
});

describe("stream", () => {
  it("streams deltas, then parses the fallback call out of what was accumulated", async () => {
    withWebGpu();
    const engine = mockEngine(() =>
      chunks(
        { choices: [{ delta: { content: 'Sure.\n{"tool_call": ' } }] },
        { choices: [{ delta: { content: '{"name": "ls", "arguments": {}}}' } }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
        { choices: [], usage: { prompt_tokens: 2, completion_tokens: 8 } },
      ),
    );
    const provider = new WebLLMProvider({ createEngine: async () => engine });
    const out = await collect(provider.stream({ messages: [], tools: [{ name: "ls", description: "l", parameters: {} }] }));
    expect(engine.requests[0]?.stream).toBe(true);
    expect(out.filter((c) => c.type === "text")).toHaveLength(2);
    expect(out.find((c) => c.type === "tool_call")).toEqual({ type: "tool_call", call: { id: "call_0", name: "ls", arguments: {} } });
    const done = out.at(-1) as { response: { message: { content: string }; usage?: unknown; finishReason: string } };
    expect(done.response.message.content).toBe("Sure.");
    expect(done.response.finishReason).toBe("tool_calls");
    expect(done.response.usage).toEqual({ inputTokens: 2, outputTokens: 8 });
  });

  it("assembles native streamed tool calls when the model has them", async () => {
    withWebGpu();
    const engine = mockEngine(() =>
      chunks(
        { choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "re", arguments: '{"p' } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, function: { name: "ad", arguments: '":"a"}' } }] } }] },
        { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
      ),
    );
    const provider = new WebLLMProvider({ modelId: "Hermes-2-Pro-Mistral-7B-q4f16_1-MLC", createEngine: async () => engine });
    const out = await collect(provider.stream({ messages: [], tools: [{ name: "read", description: "r", parameters: {} }] }));
    expect(out.find((c) => c.type === "tool_call")).toEqual({ type: "tool_call", call: { id: "c1", name: "read", arguments: { p: "a" } } });
  });

  it("interrupts the GPU when the signal fires, instead of generating into a stream nobody reads", async () => {
    withWebGpu();
    const engine = mockEngine(() => chunks({ choices: [{ delta: { content: "a" } }] }, { choices: [{ delta: { content: "b" } }] }));
    const provider = new WebLLMProvider({ createEngine: async () => engine });
    const controller = new AbortController();
    const iterator = provider.stream({ messages: [], signal: controller.signal })[Symbol.asyncIterator]();
    await iterator.next();
    controller.abort();
    await expect(iterator.next()).rejects.toMatchObject({ code: "aborted" });
    expect(engine.interrupted).toBe(1);
  });

  it("says so when the engine did not answer with a stream at all", async () => {
    withWebGpu();
    const provider = new WebLLMProvider({ createEngine: async () => mockEngine({ choices: [] }) });
    await expect(collect(provider.stream({ messages: [] }))).rejects.toMatchObject({ code: "server_error" });
  });
});

// ── Pictures (gap B10) ──────────────────────────────────────────────────────────────────────────

describe("a picture handed to the text-only fallback brain", () => {
  const shot = { mime: "image/png", data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), source: "shot.png" };

  it("says every row is blind, rather than leaving the flag absent", () => {
    for (const model of WEBLLM_CATALOG) expect(model.vision).toBe(false);
    const vision = prebuiltAppConfig.model_list.filter((m) => m.model_id.toLowerCase().includes("vision"));
    expect(vision.map((m) => m.model_id)).toEqual(["Phi-3.5-vision-instruct-q4f16_1-MLC", "Phi-3.5-vision-instruct-q4f32_1-MLC"]);
    for (const m of vision) {
      expect(WEBLLM_CATALOG.some((row) => row.id === m.model_id)).toBe(false);
      expect(m.vram_required_MB ?? 0).toBeGreaterThan(2000);
    }
  });

  it("drops it and tells the model so, so the answer is 'I cannot see' and not 'there is no image'", async () => {
    withWebGpu();
    const engine = mockEngine({ choices: [{ message: { content: "I cannot see pictures." }, finish_reason: "stop" }] });
    const provider = new WebLLMProvider({ createEngine: async () => engine });
    await provider.chat({ messages: [{ role: "user", content: "what is this?", images: [shot] }] });
    expect(engine.requests[0]?.messages).toEqual([
      { role: "user", content: "what is this?\n\n[A picture was attached (shot.png), but this model cannot see pictures.]" },
    ]);
  });

  it("does the same on a stream, and leaves a picture-less turn untouched", async () => {
    withWebGpu();
    const engine = mockEngine(() => chunks({ choices: [{ delta: { content: "no" }, finish_reason: "stop" }] }));
    const provider = new WebLLMProvider({ createEngine: async () => engine });
    await collect(provider.stream({ messages: [{ role: "user", content: "?", images: [shot] }] }));
    await collect(provider.stream({ messages: [{ role: "user", content: "plain" }] }));
    expect(String((engine.requests[0]?.messages as { content: string }[])[0]?.content)).toContain("but this model cannot see pictures");
    expect(engine.requests[1]?.messages).toEqual([{ role: "user", content: "plain" }]);
  });
});

/**
 * THE MIRROR TWIN GUARD (2026-09-12), the WebLLM half of the one the LiteRT rows have.
 *
 * A row that names `weightsBase` or `modelLib` is a row that points at bytes on `dl.0-0.chat`, and
 * the only thing that puts bytes there is `scripts/publish-webllm-models.sh`. Two places holding one
 * fact is fine only while something checks they agree — and the failure this prevents is the worst
 * shape there is: a picker that lists a model, a person who taps it, and a 404 on the first shard.
 */
describe("the publish script serves every row that points at the mirror", () => {
  const script = readFileSync(new URL("../../../scripts/publish-webllm-models.sh", import.meta.url), "utf8");
  const lines = script.split("\n");
  /** `repo|commit|file|bytes|sha|licence|model-id|hosts` — the weights table. */
  const weights = lines
    .filter((line) => /^mlc-ai\/[\w.-]+\|[0-9a-f]{40}\|/.test(line))
    .map((line) => line.split("|"));
  /** `url|file|bytes|sha|licence|attribution` — the libraries FETCHED from somebody else's host. */
  const libs = lines
    .filter((line) => /^\$(?:HF|GH)_LIBS\/[\w.-]+\.wasm\|/.test(line))
    .map((line) => line.split("|"));
  /**
   * `file|bytes|sha|licence|attribution` — the libraries COMPILED HERE (2026-09-13).
   *
   */
  const localLibs = lines
    .filter((line) => /^[\w.-]+-webgpu-phone(?:-ctx\d+)?\.wasm\|\d+\|[0-9a-f]{64}\|/.test(line))
    .map((line) => line.split("|"));
  /** Both tables, keyed by the file name each lands at under `webllm/libs/`. */
  const libBytes = new Map<string, number>([
    ...libs.map((parts) => [parts[1] as string, Number(parts[2])] as const),
    ...localLibs.map((parts) => [parts[0] as string, Number(parts[1])] as const),
  ]);

  it("reads a table at all, so an empty parse cannot pass the checks below", () => {
    expect(weights.length).toBeGreaterThan(40);
    expect(libs.length).toBe(3);
    // SIX SINCE THE SECOND ROUND OF 2026-09-13: the three 1,024-token libraries and the three wider
    // ones that replaced them in the rows. The narrow three STAY published — an immutable URL is a
    // promise, and a browser holding one in Cache Storage must keep being able to load it — so this
    // is a count of what the bucket serves, not of what the catalogue points at.
    expect(localLibs.length).toBe(6);
    expect(localLibs.filter((parts) => /-ctx\d+\.wasm$/.test(parts[0] as string)).length).toBe(3);
  });

  /**
   * AND THE NARROW ONES ARE NO LONGER POINTED AT. The second round's whole point was that a
   * 1,024-token window cannot hold a PWA turn, so a row still naming one of those libraries would be
   * a row that loads, answers a bare question and refuses every turn of the agent loop.
   */
  it("leaves the 1,024-token libraries published and unreferenced", () => {
    const narrow = localLibs
      .map((parts) => parts[0] as string)
      .filter((file) => !/-ctx\d+\.wasm$/.test(file));
    expect(narrow.length).toBe(3);
    for (const file of narrow) {
      expect(WEBLLM_CATALOG.some((row) => row.modelLib === `libs/${file}`), `${file} is still named by a row`).toBe(false);
    }
  });

  it("publishes the weights directory and the library every phone-tier row names", () => {
    const dirs = new Set(weights.map((parts) => parts[6]));
    const libFiles = libBytes;
    for (const row of WEBLLM_CATALOG) {
      if (!row.weightsBase || !row.modelLib) continue;
      expect(dirs.has(row.weightsBase), `${row.id}: ${row.weightsBase} is not published`).toBe(true);
      expect(row.modelLib.startsWith("libs/"), `${row.id}: ${row.modelLib}`).toBe(true);
      expect(libFiles.has(row.modelLib.slice("libs/".length)), `${row.id}: ${row.modelLib} is not published`).toBe(true);
    }
  });

  it("publishes the files web-llm asks for before it asks for a shard", () => {
    // `mlc-chat-config.json` names the rest; `tensor-cache.json` is the manifest 0.2.85 actually
    // reads — grep the installed `lib/`, six hits, all that name. `ndarray-cache.json` is the OLDER
    // name: the three 2026-09-12 repos publish both, byte-identical, and both are mirrored so a
    // future release reading the other name does not 404 — but `mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC`
    // publishes only the new one, so it is required only where the source repo has it. Requiring it
    // everywhere would have meant mirroring a file that does not exist.
    const byDir = new Map<string, Set<string>>();
    for (const parts of weights) {
      const dir = parts[6] as string;
      if (!byDir.has(dir)) byDir.set(dir, new Set());
      byDir.get(dir)!.add(parts[2] as string);
    }
    for (const [dir, files] of byDir) {
      for (const needed of ["mlc-chat-config.json", "tensor-cache.json", "tokenizer.json", "tokenizer_config.json"]) {
        expect(files.has(needed), `${dir} is missing ${needed}`).toBe(true);
      }
      expect([...files].some((f) => /^params_shard_\d+\.bin$/.test(f)), `${dir} has no shards`).toBe(true);
    }
    expect(byDir.get("Qwen3-0.6B-q4f16_1-MLC")!.has("ndarray-cache.json")).toBe(true);
  });

  it("offers each mirrored directory to the same harnesses the rows over it do", () => {
    // THE UNION, not one row's `hosts` (2026-09-13): a weights directory may now be named by more
    // than one row — `Llama-3.2-1B-Instruct-q4f16_1-MLC` is a desktop row at 4,096 tokens and a phone
    // row at 1,024, over the same bytes and two different libraries. What the script's column states
    // is where the MIRROR offers those bytes, which is everywhere any row over them is offered.
    for (const parts of weights) {
      const dir = parts[6] as string;
      const rows = WEBLLM_CATALOG.filter((m) => m.weightsBase === dir);
      expect(rows.length, `${dir} is published but no row describes it`).toBeGreaterThan(0);
      const union = [...new Set(rows.flatMap((m) => m.hosts ?? []))].sort();
      expect((parts[7] ?? "").trim().split(",").sort(), dir).toEqual(union);
    }
  });

  it("adds the published bytes of each directory up to the download the row promises", () => {
    // `weightsBytes` is THE DIRECTORY AS PUBLISHED — the same sum `write_catalog` puts in each
    // model's `bytes` field in `webllm/catalog.json`, so the row and the mirror's own manifest agree
    // to the byte. On the three older directories that is 67–129 KB more than a load actually
    // fetches, because they carry `ndarray-cache.json` beside the `tensor-cache.json` web-llm reads
    // and both are mirrored; at a tenth of a per mille of a 350 MB download, one checkable number
    // beats two that differ invisibly.
    const byDir = new Map<string, number>();
    for (const parts of weights) {
      const dir = parts[6] as string;
      byDir.set(dir, (byDir.get(dir) ?? 0) + Number(parts[3]));
    }
    for (const row of WEBLLM_CATALOG) {
      if (row.weightsBytes === undefined) continue;
      expect(byDir.get(row.weightsBase!), `${row.id} download size drifted`).toBe(row.weightsBytes);
    }
    // And every mirrored row states one, so the picker never falls back to a `~vramMb` guess for a
    // download whose exact size this repo published itself.
    for (const row of WEBLLM_CATALOG) {
      if (!row.weightsBase) continue;
      expect(row.weightsBytes, `${row.id} points at the mirror but names no size`).toBeGreaterThan(0);
    }
  });

  it("names the mirror once, here, and the script agrees about where that is", () => {
    expect(WEBLLM_MODEL_BASE_URL).toBe("https://dl.0-0.chat/webllm");
    // The script's own default, and the two key prefixes it writes under it.
    expect(script).toContain('DL_URL="${DL_URL:-https://dl.0-0.chat}"');
    expect(script).toContain('key="webllm/$model/resolve/main/$file"');
    expect(script).toContain('key="webllm/libs/$file"');
  });

  it("SOURCE PIN: no other file in this package spells the mirror's host", () => {
    for (const file of ["litert.ts", "transformers.ts", "index.ts", "types.ts"]) {
      const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
      expect(source, file).not.toContain("dl.0-0.chat/webllm");
    }
  });
});
