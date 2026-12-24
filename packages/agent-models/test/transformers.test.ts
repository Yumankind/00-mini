/**
 * WebGPU does not exist in Node and neither does Cache Storage, so what is testable here is exactly
 * what this provider decides BEFORE it touches a GPU: the catalogue, the readiness gate, the settings
 * it writes into the library's global `env`, the messages and pictures it hands the processor, the
 * progress it maps, and the two generation paths either side of a mocked `generate()`.
 *
 * THE LIBRARY IS NEVER IMPORTED. `createLibrary` is injected, the same way `createTask` is for LiteRT
 * and `createEngine` for WebLLM — and here the stake is higher than a slow test: resolving
 * `@huggingface/transformers` in Node takes its `node` export condition, which pulls in
 * `onnxruntime-node` (a native addon) and `sharp`. A test that touched it would be testing the wrong
 * build of the library on a platform the browser provider never runs on.
 *
 * THREE TWIN GUARDS read the INSTALLED package rather than a memory of it: its version, the fact that
 * `AutoModelForImageTextToText` and `AutoProcessor` are still exported under those names, and that the
 * repo's four q4f16 graphs still each need exactly one external-data chunk. A file name this provider
 * is wrong about is fifteen 404s minutes into a first visit.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi, afterEach } from "vitest";
import {
  GEMMA_4_E2B_ONNX_FILES,
  GEMMA_4_E2B_ONNX_PROBE_FILE,
  GRANITE_4_1B_ONNX_FILES,
  LOCAL_MODEL_CATALOG,
  ONNX_DEFAULT_WASM_PATH,
  TRANSFORMERS_CATALOG,
  TRANSFORMERS_DEFAULT_MODEL_ID,
  TRANSFORMERS_HUB_HOST,
  TRANSFORMERS_HUB_PATH_TEMPLATE,
  TRANSFORMERS_MAX_IMAGES,
  TRANSFORMERS_MIRROR_PATH_TEMPLATE,
  TRANSFORMERS_MODEL_CACHE,
  TRANSFORMERS_NATIVE_TOOLS,
  TRANSFORMERS_PROVIDER_ID,
  TRANSFORMERS_VERSION,
  TransformersProvider,
  QWEN3_5_0_8B_ONNX_FILES,
  GEMMA_4_VISION_BUDGET,
  QWEN3_5_VISION_BUDGET,
  applyVisionBudget,
  visionBudgetPixels,
  visionBudgetValue,
  visionTokensForPixels,
  pathTemplateFor,
  transformersCatalogFor,
  transformersFileUrl,
} from "../src/transformers.js";
import type {
  TransformersCacheLike,
  TransformersCacheStorageLike,
  TransformersChatMessage,
  TransformersLibrary,
  TransformersProcessorLike,
  TransformersProgress,
} from "../src/transformers.js";
import { LITERT_CATALOG, LLAMA_3_2, MIT } from "../src/litert.js";
import { modelRole, offeredOn, toolMode } from "../src/types.js";
import { collect } from "./helpers.js";

/**
 * The installed package, reached BY PATH and not by `require.resolve`: its `exports` map defines
 * neither `./package.json` nor `./src`, and resolving the module itself would take the `node`
 * condition and load `onnxruntime-node`. The link in `node_modules` is read straight through, which is
 * what the vite plugin does for the same package's wasm.
 */
const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "../node_modules/@huggingface/transformers");
const installed = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as { version: string; dependencies: Record<string, string> };

const BASE = "https://models.example/onnx";

/** A row by id, since the catalogue's ORDER changed on 2026-09-17 (the agent rows lead it now). */
const row = (id: string) => TRANSFORMERS_CATALOG.find((r) => r.id === id)!;
/** What a provider with no `modelId` loads, which is what every progress test below is about. */
const DEFAULT_ROW = () => row(TRANSFORMERS_DEFAULT_MODEL_ID);

afterEach(() => {
  vi.unstubAllGlobals();
});

function withWebGpu(): void {
  vi.stubGlobal("navigator", { gpu: {} });
}

// ── The fake library ─────────────────────────────────────────────────────────────────────────────

interface FakeLibrary extends TransformersLibrary {
  /** Every `apply_chat_template` call, so a test can read the transcript that was built. */
  templated: { messages: TransformersChatMessage[]; options: Record<string, unknown> }[];
  /** Every processor call: `[prompt, images, audio, options]`. */
  processed: { prompt: string; images: unknown; audio: unknown; options: Record<string, unknown> }[];
  /** Every `generate()` call's options, so the sampler and the streamer can be asserted. */
  generated: Record<string, unknown>[];
  /** What `from_pretrained` was asked for. */
  loads: { repo: string; options: Record<string, unknown> }[];
  /** Blobs handed to `load_image`, in order. */
  loadedImages: Blob[];
  disposals: number;
  interrupts: number;
  /** The last `progress_callback` the model load was given, so a test can drive it. */
  emit: (info: TransformersProgress) => void;
  /** What was handed to `TextStreamer` as its tokenizer — the processor's, or the tokenizer itself. */
  streamerTokenizers: unknown[];
  /** Which door the model came through, so a text row can be told from a vision one. */
  doors: ("image-text-to-text" | "causal-lm")[];
  /** The processor's image half, which is where a vision budget lands. */
  imageProcessor: Record<string, unknown>;
  /** Resolves once the model's `from_pretrained` has been entered and the callback is in hand. */
  modelStarted: Promise<void>;
  /** Lets a held model load finish. Only meaningful with `{ hold: true }`. */
  release: () => void;
}

/**
 * A LOAD HELD OPEN, rather than a count of microtasks.
 *
 * Every progress test below needs the same thing: the load far enough along that the library has
 * handed its callback over, and NOT finished, so `readiness()` still describes a download. That used
 * to be spelled `await Promise.resolve()` twice — a number that meant nothing and broke the day the
 * provider awaited one more thing on the way (a text row loads a tokenizer where a vision row loads a
 * processor, so the prompt side moved behind a method of its own). `{ hold: true }` parks the model's
 * `from_pretrained` on a promise the test releases, which is the condition those tests are actually
 * about.
 */
function fakeLibrary(
  pieces: string[],
  opts: { fail?: unknown; slow?: boolean; failProcessor?: unknown; hold?: boolean } = {},
): FakeLibrary {
  let openGate = (): void => {};
  const gate = new Promise<void>((resolve) => {
    openGate = resolve;
  });
  let started = (): void => {};
  const lib = {
    env: { backends: { onnx: { wasm: {} } } },
    templated: [],
    processed: [],
    generated: [],
    loads: [],
    loadedImages: [],
    disposals: 0,
    interrupts: 0,
    emit: () => {},
    streamerTokenizers: [],
    doors: [],
    modelStarted: new Promise<void>((resolve) => {
      started = resolve;
    }),
    release: openGate,
  } as unknown as FakeLibrary;

  const processor = Object.assign(
    async (prompt: string, images: unknown, audio: unknown, options: Record<string, unknown> = {}) => {
      lib.processed.push({ prompt, images, audio, options });
      if (opts.failProcessor) throw opts.failProcessor;
      return { input_ids: `ids(${prompt.length})`, pixel_values: images ? "pixels" : undefined };
    },
    {
      apply_chat_template(messages: TransformersChatMessage[], options: Record<string, unknown> = {}) {
        lib.templated.push({ messages, options });
        // A stand-in for the real Jinja: the roles and the placeholders, which is all any assertion
        // here is about. `<image>` stands where the template would write the image token.
        return messages
          .map((m) => {
            const body =
              typeof m.content === "string"
                ? m.content
                : m.content.map((p) => (p.type === "text" ? p.text : `<${p.type}>`)).join("");
            return `<${m.role}>${body}`;
          })
          .join("");
      },
      tokenizer: { name: "fake-tokenizer" },
      // THE IMAGE HALF, with the two families' fields at the defaults their own repos ship: Gemma's
      // `max_soft_tokens: 280` and Qwen's `size.longest_edge` reaching `max_pixels` as 16 megapixels.
      // A budget is APPLIED BY MUTATING THIS OBJECT (there is no kwarg; see the provider), so a test
      // reads it here to see what a load actually did.
      image_processor: { max_soft_tokens: 280, max_pixels: 16_777_216, min_pixels: 65_536, patch_size: 16 } as Record<string, unknown>,
    },
  );
  lib.imageProcessor = processor.image_processor;

  lib.AutoProcessor = {
    async from_pretrained(repo: string, options: Record<string, unknown> = {}) {
      lib.loads.push({ repo, options });
      return processor as unknown as TransformersLibrary["AutoProcessor"] extends never ? never : Awaited<ReturnType<TransformersLibrary["AutoProcessor"]["from_pretrained"]>>;
    },
  };

  const modelFactory = (door: "image-text-to-text" | "causal-lm") => ({
    async from_pretrained(repo: string, options: Record<string, unknown> = {}) {
      lib.loads.push({ repo, options });
      lib.doors.push(door);
      lib.emit = options.progress_callback as (info: TransformersProgress) => void;
      started();
      if (opts.hold) await gate;
      return {
        async generate(generateOptions: Record<string, unknown>) {
          lib.generated.push(generateOptions);
          if (opts.fail) throw opts.fail;
          const streamer = generateOptions.streamer as { push(piece: string): void } | undefined;
          for (const piece of pieces) {
            // `slow` puts a macrotask between pieces, the only way a test can act while a generation
            // is genuinely in flight.
            await (opts.slow ? new Promise((resolve) => setTimeout(resolve, 2)) : Promise.resolve());
            if ((generateOptions.stopping_criteria as { stopped?: boolean } | undefined)?.stopped) break;
            streamer?.push(piece);
          }
          return { done: true };
        },
        async dispose() {
          lib.disposals += 1;
        },
      };
    },
  });

  lib.AutoModelForImageTextToText = modelFactory("image-text-to-text") as unknown as TransformersLibrary["AutoModelForImageTextToText"];
  lib.AutoModelForCausalLM = modelFactory("causal-lm") as unknown as TransformersLibrary["AutoModelForCausalLM"];

  // The TEXT door: a tokenizer is `Callable` too, its call is SYNCHRONOUS, and it carries the chat
  // template itself rather than through a processor.
  const tokenizer = Object.assign(
    (prompt: string, options: Record<string, unknown> = {}) => {
      lib.processed.push({ prompt, images: null, audio: null, options });
      return { input_ids: `ids(${prompt.length})` };
    },
    {
      apply_chat_template(messages: TransformersChatMessage[], options: Record<string, unknown> = {}) {
        lib.templated.push({ messages, options });
        // LIKE THE REAL ONE: a tokenizer's `apply_chat_template` answers token ids unless it is asked
        // for text. The provider forgot to ask on 2026-09-17 and handed the model an empty prompt.
        if (options.tokenize !== false) return [1, 2, 3];
        return messages
          .map((m) => {
            const body =
              typeof m.content === "string" ? m.content : m.content.map((part) => (part.type === "text" ? part.text : `<${part.type}>`)).join("");
            return `<${m.role}>${body}`;
          })
          .join("");
      },
      label: "fake-tokenizer-direct",
    },
  );
  lib.AutoTokenizer = {
    async from_pretrained(repo: string, options: Record<string, unknown> = {}) {
      lib.loads.push({ repo, options });
      return tokenizer as unknown as Awaited<ReturnType<TransformersLibrary["AutoTokenizer"]["from_pretrained"]>>;
    },
  };

  // The two library classes, as the shapes this provider actually uses.
  lib.TextStreamer = class {
    private readonly cb: (piece: string) => void;
    constructor(tokenizer: unknown, options: Record<string, unknown>) {
      lib.streamerTokenizers.push(tokenizer);
      this.cb = options.callback_function as (piece: string) => void;
    }
    push(piece: string): void {
      this.cb(piece);
    }
  } as unknown as TransformersLibrary["TextStreamer"];

  lib.InterruptableStoppingCriteria = class {
    stopped = false;
    interrupt(): void {
      this.stopped = true;
      lib.interrupts += 1;
    }
  } as unknown as TransformersLibrary["InterruptableStoppingCriteria"];

  lib.load_image = async (input: Blob | string) => {
    lib.loadedImages.push(input as Blob);
    return { width: 1, height: 1 };
  };

  return lib;
}

/** Cache Storage, as a Map of Sets of keys. Only `match` and `delete` are used. */
function memoryCaches(seeded: string[] = []): TransformersCacheStorageLike & { buckets: Map<string, Set<string>> } {
  const buckets = new Map<string, Set<string>>([[TRANSFORMERS_MODEL_CACHE, new Set(seeded)]]);
  return {
    buckets,
    async open(name: string): Promise<TransformersCacheLike> {
      const bucket = buckets.get(name) ?? new Set<string>();
      buckets.set(name, bucket);
      return {
        async match(request: string) {
          return bucket.has(request) ? new Response("cached") : undefined;
        },
      };
    },
    async delete(name: string) {
      return buckets.delete(name);
    },
  };
}

function provider(
  overrides: Partial<ConstructorParameters<typeof TransformersProvider>[0]> = {},
  library?: FakeLibrary,
): { p: TransformersProvider; lib: FakeLibrary } {
  const lib = library ?? fakeLibrary(["hello"]);
  const p = new TransformersProvider({
    modelBaseUrl: BASE,
    createLibrary: async () => lib,
    caches: memoryCaches(),
    ...overrides,
  });
  return { p, lib };
}

// ── The installed package, as the twin guards read it ────────────────────────────────────────────

describe("what the installed library actually is", () => {
  it("pins the version this provider was written against", () => {
    expect(TRANSFORMERS_VERSION).toBe(installed.version);
  });

  it("still declares onnxruntime-web as the runtime the app must serve wasm for", () => {
    // The vite plugin copies `onnxruntime-web/dist/*` to `/ort/`; if this dependency ever vanishes the
    // plugin would silently copy nothing and the model would fail at session creation.
    expect(installed.dependencies["onnxruntime-web"]).toBeTruthy();
  });

  it("still declares every name this provider reaches for, in the file that declares it", () => {
    // Read out of the type declarations rather than imported: importing the module would pull the Node
    // build (onnxruntime-node, sharp) into this run. The `.d.ts` set is the same contract, and each
    // name is checked in ITS OWN file — `types/transformers.d.ts` is re-exports only, so asserting
    // against that one would have passed on a package that declared none of these.
    const declares = (file: string, name: string): void => {
      expect(readFileSync(join(packageDir, file), "utf8"), `${name} in ${file}`).toContain(name);
    };
    declares("types/models/auto/processing_auto.d.ts", "class AutoProcessor");
    declares("types/models/auto/modeling_auto.d.ts", "class AutoModelForImageTextToText");
    declares("types/generation/stopping_criteria.d.ts", "class InterruptableStoppingCriteria");
    declares("types/generation/streamers.d.ts", "class TextStreamer");
    declares("types/transformers.d.ts", "load_image");
    // The two option names the provider writes into `env`, and the one it reads a callback from.
    declares("types/env.d.ts", "remotePathTemplate");
    declares("types/env.d.ts", "cacheKey");
    declares("types/utils/core.d.ts", "progress_total");
  });

  it("still maps gemma4 to the class the auto model reaches", () => {
    // `AutoModelForImageTextToText` is only the right door while the registry maps `gemma4` into
    // `MODEL_FOR_IMAGE_TEXT_TO_TEXT_MAPPING_NAMES`. The day it moves, this row loads nothing.
    const registry = readFileSync(join(packageDir, "src/models/registry.js"), "utf8");
    const table = registry.slice(registry.indexOf("MODEL_FOR_IMAGE_TEXT_TO_TEXT_MAPPING_NAMES = new Map"));
    expect(table.slice(0, table.indexOf("]);"))).toContain("'gemma4', 'Gemma4ForConditionalGeneration'");
  });

  it("still maps qwen3_5 to the vision class, and phi3 / llama to the causal one", () => {
    // Four mappings, one per door the provider uses. The Qwen rows load through
    // `AutoModelForImageTextToText` only while `qwen3_5` is in the image-text-to-text table; the Phi
    // and Llama rows load through `AutoModelForCausalLM` only while their `model_type` is in the
    // causal one. A move in either table is fifteen files fetched for a model that never builds.
    const registry = readFileSync(join(packageDir, "src/models/registry.js"), "utf8");
    const table = (name: string): string => {
      const from = registry.slice(registry.indexOf(`${name} = new Map`));
      return from.slice(0, from.indexOf("]);"));
    };
    expect(table("MODEL_FOR_IMAGE_TEXT_TO_TEXT_MAPPING_NAMES")).toContain("'qwen3_5', 'Qwen3_5ForConditionalGeneration'");
    expect(table("MODEL_FOR_CAUSAL_LM_MAPPING_NAMES")).toContain("'phi3', 'Phi3ForCausalLM'");
    expect(table("MODEL_FOR_CAUSAL_LM_MAPPING_NAMES")).toContain("'llama', 'LlamaForCausalLM'");
  });

  it("still builds ONE session for a text row, and no audio encoder for the Qwen vision rows", () => {
    // Why the file lists differ row by row. `DecoderOnly` is a single `model` graph — which is why the
    // Phi and Llama rows are `model_q4f16.onnx` plus its data chunks and nothing else — and plain
    // `ImageTextToText` (the Qwen rows) builds embed_tokens + decoder + vision_encoder with no audio
    // graph at all, unlike Gemma 4's `ImageAudioTextToText` below.
    const config = readFileSync(join(packageDir, "src/models/session_config.js"), "utf8");
    const block = (name: string): string => {
      const from = config.slice(config.indexOf(`MODEL_TYPES.${name}]: {`));
      return from.slice(0, from.indexOf("optional_configs"));
    };
    expect(block("DecoderOnly")).toContain("model: options.model_file_name ?? 'model'");
    expect(block("ImageTextToText")).toContain("vision_encoder");
    expect(block("ImageTextToText")).not.toContain("audio_encoder");
  });

  it("still declares the text rows' two auto classes under the names this provider uses", () => {
    const declares = (file: string, name: string): void => {
      expect(readFileSync(join(packageDir, file), "utf8"), `${name} in ${file}`).toContain(name);
    };
    declares("types/models/auto/modeling_auto.d.ts", "class AutoModelForCausalLM");
    declares("types/models/auto/tokenization_auto.d.ts", "class AutoTokenizer");
  });

  it("still builds the audio encoder for a vision load, which is why it is mirrored", () => {
    // Fact 5 of the provider's header: there is no vision-without-audio load, so the 171 MB audio
    // encoder is in `GEMMA_4_E2B_ONNX_FILES` on purpose. If the library ever splits them, the file
    // list can shrink — and this test is what says so.
    const config = readFileSync(join(packageDir, "src/models/session_config.js"), "utf8");
    const block = config.slice(config.indexOf("MODEL_TYPES.ImageAudioTextToText]: {"));
    const sessions = block.slice(0, block.indexOf("optional_configs"));
    expect(sessions).toContain("audio_encoder");
    expect(sessions).toContain("vision_encoder");
  });
});

// ── The catalogue ────────────────────────────────────────────────────────────────────────────────

describe("the catalogue", () => {
  it("offers eight rows, the two that call tools first, then the Gemma vision row and the rest", () => {
    expect(TRANSFORMERS_CATALOG.map((r) => r.id)).toEqual([
      "granite-4.0-1b-onnx-q4",
      "granite-4.0-350m-onnx-fp16",
      "gemma-4-E2B-it-onnx-q4f16",
      "qwen3.5-0.8B-onnx-q4f16",
      "qwen3.5-2B-onnx-q4f16",
      "qwen3.5-4B-onnx-q4f16",
      "phi-4-mini-instruct-onnx-q4f16",
      "llama-3.2-3B-instruct-onnx-q4f16",
    ]);
    const vision = row("gemma-4-E2B-it-onnx-q4f16");
    expect(vision).toMatchObject({
      id: "gemma-4-E2B-it-onnx-q4f16",
      label: "Gemma 4 E2B · vision (ONNX)",
      class: "small",
      local: true,
      vision: true,
      audio: true,
      supportsTools: true,
      contextTokens: 4096,
      runtime: "transformers",
      assetFile: "gemma-4-E2B-it-ONNX",
      repo: "onnx-community/gemma-4-E2B-it-ONNX",
      dtype: "q4f16",
      family: "gemma",
    });
    expect(vision.license.id).toBe("apache-2.0");
    // Apache-2.0 carries no use restrictions to show first, unlike the Gemma-terms rows.
    expect(vision.license.useRestrictionsUrl).toBeUndefined();
    // STILL what a provider with no `modelId` loads, and no longer the first row: "what does a
    // provider with no instructions load" and "what does a first visit download" are two questions.
    expect(vision.id).toBe(TRANSFORMERS_DEFAULT_MODEL_ID);
  });

  /**
   * *"offer brains that work (tool calling, vision preferably), so we don't offer a brain that is not
   * good enough"*. Every number here was read from the Hub on that day: the sizes and the LFS hashes
   * from the models API, the window from each repo's own `config.json`, the licence from the export
   * and from `ibm-granite/granite-4.0-<size>` beneath it.
   */
  it("pins the two Granite rows, which are the only local rows that call a tool natively", () => {
    expect(row("granite-4.0-1b-onnx-q4")).toMatchObject({
      label: "Granite 4.0 1B · tools (ONNX)",
      class: "strong",
      local: true,
      supportsTools: true,
      tools: "native",
      // THE STRONG BRAIN A FIRST VISIT DOWNLOADS, at the one quantisation of it that answers on this
      // runtime: q4f16 crashes ONNX Runtime's GroupQueryAttention kernel, fp16 overflows to `!!!!`
      // on 4.2.0 and on 4.3.0, and q4 answered in 3.3 s (all measured 2026-09-17).
      agentDefault: true,
      vision: false,
      contextTokens: 4096,
      vramMb: 2500,
      runtime: "transformers",
      family: "granite",
      dtype: "q4",
      assetFile: "granite-4.0-1b-ONNX-web",
      repo: "onnx-community/granite-4.0-1b-ONNX-web",
      revision: "b5b6a8c3c6073b2e8c72576416ad961382f24f47",
      probeFile: "onnx/model_q4.onnx_data",
      hosts: ["browser-desktop"],
    });
    expect(row("granite-4.0-1b-onnx-q4").hidden).toBeUndefined();
    expect(offeredOn(row("granite-4.0-1b-onnx-q4"), "browser-desktop")).toBe(true);
    expect(row("granite-4.0-350m-onnx-fp16")).toMatchObject({
      label: "Granite 4.0 350M · tools (ONNX)",
      class: "small",
      tools: "native",
      // Offered, and not the marked default: the 1B beside it is the strong brain, and this is what
      // `agentRow` falls back to where 1.79 GB will not go.
      vision: false,
      contextTokens: 4096,
      vramMb: 1000,
      dtype: "fp16",
      revision: "25ed491901f51273649619f51e89f1b77f720bc0",
      assetFile: "granite-4.0-350m-ONNX-web",
    });
    // 1.25 GB and 355 MB, as the sums of their own file lists.
    expect(row("granite-4.0-1b-onnx-q4").sizeBytes).toBe(GRANITE_4_1B_ONNX_FILES.reduce((n, f) => n + f.bytes, 0));
    expect(row("granite-4.0-1b-onnx-q4").sizeBytes).toBe(1_785_699_516);
    expect(row("granite-4.0-350m-onnx-fp16").sizeBytes).toBe(713_321_110);
    // Apache-2.0 on both, so nothing has to be shown before the download.
    for (const id of ["granite-4.0-1b-onnx-q4", "granite-4.0-350m-onnx-fp16"]) {
      expect(row(id).license.id, id).toBe("apache-2.0");
      expect(row(id).license.useRestrictionsUrl, id).toBeUndefined();
    }
    // Offered, and not the marked default: exactly one row in the catalogue carries that.
    expect(row("granite-4.0-350m-onnx-fp16").agentDefault).toBeUndefined();
    expect(row("granite-4.0-350m-onnx-fp16").hidden).toBeUndefined();
    // The same template to the byte in both repos, which is why one parser reads both.
    const template = (id: string) => row(id).files.find((f) => f.file === "chat_template.jinja")!;
    expect(template("granite-4.0-1b-onnx-q4")).toEqual(template("granite-4.0-350m-onnx-fp16"));
  });

  it("names exactly one row in the whole local catalogue as the brain a first visit downloads", () => {
    const marked = LOCAL_MODEL_CATALOG.filter((r) => r.agentDefault);
    expect(marked.map((r) => r.id)).toEqual(["granite-4.0-1b-onnx-q4"]);
    // A marked row must be able to do the thing it is marked for, must be offered somewhere, and
    // must not be one nobody is offered at all: a withdrawn default is a default that never happens.
    expect(toolMode(marked[0]!)).toBe("native");
    expect(marked[0]!.hidden).toBeUndefined();
    expect(offeredOn(marked[0]!, "browser-desktop")).toBe(true);
  });

  it("says what each row is GOOD FOR, derived rather than stored", () => {
    expect(TRANSFORMERS_CATALOG.map((r) => modelRole(r))).toEqual([
      "agent",
      "agent",
      "vision",
      "vision",
      "vision",
      "vision",
      "chat",
      "chat",
    ]);
    // A row that gains native tools becomes an agent row by gaining them: nothing else to keep in step.
    expect(modelRole({ supportsTools: true, vision: true, tools: "native" })).toBe("agent");
    expect(modelRole({ supportsTools: false })).toBe("chat");
  });

  it("says out loud what the row costs, because both halves are surprising", () => {
    const note = row("gemma-4-E2B-it-onnx-q4f16").note ?? "";
    expect(note).toContain("Sees pictures");
    expect(note).toContain("slower than LiteRT");
    // It DOES resume since 2026-09-12 — `prefetchToCache` streams the files in slices with a `Range`
    // header, so the sentence the rows carried for a day is the opposite of what they carry now.
    expect(note).toContain("resumes where it stopped");
    // Measured, not guessed: a 3.0 GB Cache Storage quota refused the two 1.5 GB files on 2026-09-11.
    expect(note).toContain("3.4 GB of browser storage");
  });

  it("adds its file list up to the row's own sizeBytes, which is the download bar's denominator", () => {
    const sum = GEMMA_4_E2B_ONNX_FILES.reduce((n, f) => n + f.bytes, 0);
    expect(row("gemma-4-E2B-it-onnx-q4f16").sizeBytes).toBe(sum);
    expect(sum).toBe(3_401_448_652);
  });

  it("lists exactly the fifteen files one q4f16 vision load fetches, each with a hash", () => {
    expect(GEMMA_4_E2B_ONNX_FILES).toHaveLength(15);
    for (const entry of GEMMA_4_E2B_ONNX_FILES) {
      expect(entry.sha256, entry.file).toMatch(/^[0-9a-f]{64}$/);
      expect(entry.bytes, entry.file).toBeGreaterThan(0);
    }
    // The four graphs, each with exactly one external-data chunk (`use_external_data_format`).
    for (const graph of ["embed_tokens", "decoder_model_merged", "vision_encoder", "audio_encoder"]) {
      const names = GEMMA_4_E2B_ONNX_FILES.map((f) => f.file);
      expect(names).toContain(`onnx/${graph}_q4f16.onnx`);
      expect(names).toContain(`onnx/${graph}_q4f16.onnx_data`);
    }
    // The probe readiness asks about must be one of them, or "already downloaded" is never true.
    expect(GEMMA_4_E2B_ONNX_FILES.map((f) => f.file)).toContain(GEMMA_4_E2B_ONNX_PROBE_FILE);
  });

  it("gates every row to a harness, and only the 0.8B row reaches a phone", () => {
    // THE ONE GATE (2026-09-11): `hosts`, not a VRAM inequality. Every row declares it — a row that
    // declared none would be read as desktop-only by `DEFAULT_HOSTS`, which is the safe reading but
    // not one this package should ever need.
    for (const row of TRANSFORMERS_CATALOG) expect(row.hosts, row.id).toBeDefined();
    expect(TRANSFORMERS_CATALOG.filter((r) => offeredOn(r, "browser-phone")).map((r) => r.id)).toEqual(["qwen3.5-0.8B-onnx-q4f16"]);
    expect(TRANSFORMERS_CATALOG.every((r) => offeredOn(r, "browser-desktop"))).toBe(true);
    // None of them runs on the Mac engine or a headless install: those hosts serve their own models.
    expect(TRANSFORMERS_CATALOG.some((r) => offeredOn(r, "mac") || offeredOn(r, "headless"))).toBe(false);
    // The old VRAM filter still exists and still answers about MEMORY rather than about a device.
    // The 1B row is not in this list: 2,500 MB of estimated working set against the 2,000 asked for.
    // The small agent row and the small vision row are what is under it.
    expect(transformersCatalogFor({ maxVramMb: 2000 }).map((r) => r.id)).toEqual([
      "granite-4.0-350m-onnx-fp16",
      "qwen3.5-0.8B-onnx-q4f16",
    ]);
    expect(transformersCatalogFor({ host: "browser-phone" }).map((r) => r.id)).toEqual(["qwen3.5-0.8B-onnx-q4f16"]);
    expect(TRANSFORMERS_CATALOG).toHaveLength(8);
    expect(transformersCatalogFor()).toHaveLength(8);
  });

  it("lists the files each row's own load fetches, hashed, and adds them up to its sizeBytes", () => {
    // Per row since these five landed: no two of them have the same set. `use_external_data_format`
    // in each repo's `config.json` decides how many `_data` chunks a graph has — one for the small
    // Qwen rows, two for the 4B decoder and both text rows.
    const counts: Record<string, number> = {
      // Both Granite rows are `DecoderOnly` with ONE graph, and one external-data chunk each at the
      // dtypes they ship at: five text files and two graph files apiece.
      "granite-4.0-1b-onnx-q4": 7,
      "granite-4.0-350m-onnx-fp16": 7,
      "gemma-4-E2B-it-onnx-q4f16": 15,
      "qwen3.5-0.8B-onnx-q4f16": 13,
      "qwen3.5-2B-onnx-q4f16": 13,
      "qwen3.5-4B-onnx-q4f16": 14,
      "phi-4-mini-instruct-onnx-q4f16": 8,
      "llama-3.2-3B-instruct-onnx-q4f16": 9,
    };
    for (const row of TRANSFORMERS_CATALOG) {
      expect(row.files.length, row.id).toBe(counts[row.id]);
      expect(row.sizeBytes, row.id).toBe(row.files.reduce((n, f) => n + f.bytes, 0));
      for (const file of row.files) {
        expect(file.sha256, `${row.id} ${file.file}`).toMatch(/^[0-9a-f]{64}$/);
        expect(file.bytes, `${row.id} ${file.file}`).toBeGreaterThan(0);
      }
      // The probe must be one of the row's own files, or "already downloaded" is never true.
      expect(row.files.map((f) => f.file), row.id).toContain(row.probeFile);
      // A repo id that is also the mirror's directory, and the directory the picker joins on.
      expect(row.repo.endsWith(`/${row.assetFile}`), row.id).toBe(true);
      expect(row.revision, row.id).toMatch(/^[0-9a-f]{40}$/);
      // q4f16 everywhere but the two Granite rows, which do not RUN at q4f16 (the file list's header
      // has the two failures, measured 2026-09-17). The dtype is in the id, so the two agree.
      expect(row.dtype, row.id).toBe(row.id.startsWith("granite-4.0-1b") ? "q4" : row.id.startsWith("granite-") ? "fp16" : "q4f16");
      expect(row.id.endsWith(row.dtype), row.id).toBe(true);
      // 4096: the prefill measurements in the catalogue's header, not the weights' limit.
      expect(row.contextTokens, row.id).toBe(4096);
    }
    // The exact totals, so a byte that changes anywhere shows up here rather than in a download bar.
    expect(TRANSFORMERS_CATALOG.map((r) => r.sizeBytes)).toEqual([
      1_785_699_516, 713_321_110, 3_401_448_652, 666_085_872, 1_600_200_215, 3_019_398_759, 2_564_860_424, 2_419_252_013,
    ]);
  });

  it("names each row's licence where the Hub declares it, and carries Llama's extra obligation", () => {
    const byId = new Map(TRANSFORMERS_CATALOG.map((r) => [r.id, r]));
    expect(byId.get("qwen3.5-0.8B-onnx-q4f16")!.license.id).toBe("apache-2.0");
    // The two `-OPT` exports carry NO licence tag; Apache-2.0 is the base models' own
    // (`Qwen/Qwen3.5-2B`, `Qwen/Qwen3.5-4B`), read on 2026-09-11 through the pointer the export gives.
    expect(byId.get("qwen3.5-2B-onnx-q4f16")!.license.id).toBe("apache-2.0");
    expect(byId.get("qwen3.5-4B-onnx-q4f16")!.license.id).toBe("apache-2.0");
    // Same shape for Phi: no tag on the export, `mit` on `microsoft/Phi-4-mini-instruct`.
    expect(byId.get("phi-4-mini-instruct-onnx-q4f16")!.license).toEqual(MIT);
    // Llama 3.2 is the one row with more than a link: a use policy AND a line to display.
    const llama = byId.get("llama-3.2-3B-instruct-onnx-q4f16")!.license;
    expect(llama).toEqual(LLAMA_3_2);
    expect(llama.useRestrictionsUrl).toContain("use-policy");
    expect(llama.attribution).toBe("Built with Llama");
    // Apache and MIT ask for nothing to be shown to the person downloading.
    for (const id of ["gemma-4-E2B-it-onnx-q4f16", "qwen3.5-0.8B-onnx-q4f16", "phi-4-mini-instruct-onnx-q4f16"]) {
      expect(byId.get(id)!.license.useRestrictionsUrl, id).toBeUndefined();
      expect(byId.get(id)!.license.attribution, id).toBeUndefined();
    }
  });

  it("says which family each row's own chat template speaks, for the cut and nothing else", () => {
    expect(TRANSFORMERS_CATALOG.map((r) => r.family)).toEqual([
      "granite",
      "granite",
      "gemma",
      "chatml",
      "chatml",
      "chatml",
      "phi",
      "llama3",
    ]);
  });

  it("tells the sighted rows from the text ones, and only Gemma 4 pays for an audio encoder", () => {
    expect(TRANSFORMERS_CATALOG.filter((r) => r.vision).map((r) => r.id)).toEqual([
      "gemma-4-E2B-it-onnx-q4f16",
      "qwen3.5-0.8B-onnx-q4f16",
      "qwen3.5-2B-onnx-q4f16",
      "qwen3.5-4B-onnx-q4f16",
    ]);
    // Gemma 4's session config is `ImageAudioTextToText`, which builds an audio encoder there is no
    // way to skip (fact 5). The Qwen rows are `ImageTextToText` and have no audio graph at all.
    expect(TRANSFORMERS_CATALOG.filter((r) => r.audio).map((r) => r.id)).toEqual(["gemma-4-E2B-it-onnx-q4f16"]);
    for (const row of TRANSFORMERS_CATALOG) {
      const names = row.files.map((f) => f.file);
      expect(names.some((n) => n.includes("audio_encoder")), row.id).toBe(row.audio === true);
      expect(names.some((n) => n.includes("vision_encoder")), row.id).toBe(row.vision === true);
    }
  });

  /**
   * THE PICKER'S SHAPE, ACROSS ALL THREE RUNTIMES (2026-09-17).
   *
   */
  it("gives the picker two tiers and three roles, with the Gemma 3 rows still withdrawn", () => {
    const offered = LOCAL_MODEL_CATALOG.filter((r) => !r.hidden);
    const byRole = (want: string) => offered.filter((r) => modelRole(r) === want).map((r) => r.id);
    // The rows that can do the work: both Granite, and nothing else anywhere in the list.
    expect(byRole("agent")).toEqual(["granite-4.0-1b-onnx-q4", "granite-4.0-350m-onnx-fp16"]);
    // The rows that can be shown a picture: LiteRT's Gemma 3n pair, and the four ONNX vision rows.
    expect(byRole("vision")).toEqual([
      "gemma-3n-E2B-it-int4-Web",
      "gemma-3n-E4B-it-int4-Web",
      "gemma-4-E2B-it-onnx-q4f16",
      "qwen3.5-0.8B-onnx-q4f16",
      "qwen3.5-2B-onnx-q4f16",
      "qwen3.5-4B-onnx-q4f16",
    ]);
    // And Gemma 4 E2B stays what it has been all along: the brain you talk to.
    expect(byRole("chat")).toContain("gemma-4-E2B-it-web");
    expect(modelRole(LITERT_CATALOG.find((r) => r.id === "gemma-4-E2B-it-web")!)).toBe("chat");
    // The vision row of the LiteRT catalogue, which is the one the ruling names.
    expect(modelRole(LITERT_CATALOG.find((r) => r.id === "gemma-3n-E4B-it-int4-Web")!)).toBe("vision");
    // Withdrawn since 2026-09-12, kept, and still withdrawn. Nothing else is: the Granite 1B was
    // hidden for an hour on 2026-09-17, between the fp16 run that overflowed and the q4 run that
    // answered, and it is offered again at the dtype that works.
    expect(LOCAL_MODEL_CATALOG.filter((r) => r.hidden).map((r) => r.id)).toEqual([
      "gemma3-270m-it-q4_0-web",
      "gemma3-1b-it-int4-web",
    ]);
    for (const id of ["gemma3-270m-it-q4_0-web", "gemma3-1b-it-int4-web"]) {
      expect(offeredOn(LOCAL_MODEL_CATALOG.find((r) => r.id === id)!, "browser-desktop"), id).toBe(false);
      expect(offeredOn(LOCAL_MODEL_CATALOG.find((r) => r.id === id)!, "browser-phone"), id).toBe(false);
    }
    // Two tiers, still: no third word crept in with the roles.
    expect([...new Set(LOCAL_MODEL_CATALOG.map((r) => r.class))].sort()).toEqual(["small", "strong"]);
  });

  it("joins the LiteRT rows into one list for the picker, LiteRT first", () => {
    expect(LOCAL_MODEL_CATALOG).toHaveLength(LITERT_CATALOG.length + TRANSFORMERS_CATALOG.length);
    expect(LOCAL_MODEL_CATALOG.slice(0, LITERT_CATALOG.length)).toEqual(LITERT_CATALOG);
    expect(LOCAL_MODEL_CATALOG.at(-1)).toBe(TRANSFORMERS_CATALOG.at(-1));
    // Every LiteRT row means `litert` by saying nothing, which is what keeps the field additive.
    for (const row of LITERT_CATALOG) expect(row.runtime).toBeUndefined();
  });

  it("takes the prompt fallback on every row but the two that have a road of their own", () => {
    // The DEFAULT a row falls back to is unchanged, and so is every row written before 2026-09-17.
    expect(TRANSFORMERS_NATIVE_TOOLS).toBe(false);
    expect(provider().p.usesFallbackTools).toBe(true);
    expect(provider().p.nativeTools).toBe(false);
    for (const model of TRANSFORMERS_CATALOG) {
      const expected = model.id.startsWith("granite-");
      expect(toolMode(model), model.id).toBe(expected ? "native" : "prompt");
      expect(provider({ modelId: model.id }).p.nativeTools, model.id).toBe(expected);
      expect(provider({ modelId: model.id }).p.usesFallbackTools, model.id).toBe(!expected);
    }
    // And a row that is in no catalogue can still be told which road it takes.
    expect(provider({ modelId: "x", repo: "o/m", nativeTools: true }).p.usesFallbackTools).toBe(false);
  });
});

// ── The URLs ─────────────────────────────────────────────────────────────────────────────────────

describe("where the files come from", () => {
  it("speaks the mirror's flat-repo layout by default", () => {
    expect(pathTemplateFor("https://dl.0-0.chat/onnx")).toBe(TRANSFORMERS_MIRROR_PATH_TEMPLATE);
    expect(transformersFileUrl("https://dl.0-0.chat/onnx", "org/model", "abc", "onnx/x.onnx_data")).toBe(
      "https://dl.0-0.chat/onnx/org/model/onnx/x.onnx_data",
    );
  });

  it("switches to the Hub's layout when the host IS the Hub, so a live check needs no second setting", () => {
    expect(pathTemplateFor(TRANSFORMERS_HUB_HOST)).toBe(TRANSFORMERS_HUB_PATH_TEMPLATE);
    expect(pathTemplateFor("https://hf.co")).toBe(TRANSFORMERS_HUB_PATH_TEMPLATE);
    expect(transformersFileUrl(TRANSFORMERS_HUB_HOST, "org/model", "abc123", "config.json")).toBe(
      "https://huggingface.co/org/model/resolve/abc123/config.json",
    );
  });

  /**
   * THE ROAD A ROW TAKES BEFORE THE MIRROR HAS IT (2026-09-17).
   *
   * A new row cannot be tried on the mirror until somebody has published it, and publishing three
   * quarters of a gigabyte to check whether a model can call a tool is the wrong order. Pointing
   * `VITE_ONNX_MODEL_BASE` at the Hub is the whole of the setting: `pathTemplateFor` switches the
   * layout on its own, and the row's pinned revision goes into the URL. This asserts the exact URL a
   * Granite load fetches on that road, because "it should work" is how an afternoon of 404s starts.
   */
  it("loads a row straight from the Hub when the base IS the Hub, at the revision the row pins", () => {
    const granite = row("granite-4.0-1b-onnx-q4");
    const p = new TransformersProvider({ modelBaseUrl: TRANSFORMERS_HUB_HOST, modelId: granite.id });
    expect(p.pathTemplate).toBe(TRANSFORMERS_HUB_PATH_TEMPLATE);
    expect(p.fileUrl(granite.probeFile)).toBe(
      "https://huggingface.co/onnx-community/granite-4.0-1b-ONNX-web/resolve/b5b6a8c3c6073b2e8c72576416ad961382f24f47/onnx/model_q4.onnx_data",
    );
    // And the mirror's own layout for the same row, which is what a published deploy serves.
    expect(transformersFileUrl("https://dl.0-0.chat/onnx", granite.repo, granite.revision, "config.json")).toBe(
      "https://dl.0-0.chat/onnx/onnx-community/granite-4.0-1b-ONNX-web/config.json",
    );
  });

  it("joins with exactly one slash however the caller spelled the base", () => {
    for (const base of ["https://h/onnx", "https://h/onnx/", "https://h/onnx///"]) {
      expect(transformersFileUrl(base, "o/m", "r", "f.json")).toBe("https://h/onnx/o/m/f.json");
    }
  });

  it("refuses to invent a host: the weights are somebody's and their terms travel with them", () => {
    expect(() => new TransformersProvider({ modelBaseUrl: "" })).toThrow(/modelBaseUrl/);
  });

  it("refuses a model id it has no repo for", () => {
    expect(() => new TransformersProvider({ modelBaseUrl: BASE, modelId: "nope" })).toThrow(/does not know the repo/);
  });

  it("takes a repo, dtype and revision for a model that is in no catalogue", () => {
    const p = new TransformersProvider({ modelBaseUrl: BASE, modelId: "x", repo: "o/m", dtype: "q4", revision: "v1" });
    expect(p.fileUrl("config.json")).toBe(`${BASE}/o/m/config.json`);
    expect(p.dtype).toBe("q4");
    expect(p.revision).toBe("v1");
  });
});

// ── Readiness ────────────────────────────────────────────────────────────────────────────────────

describe("readiness", () => {
  it("is unsupported without WebGPU, before anything is fetched or imported", async () => {
    vi.stubGlobal("navigator", {});
    const { p, lib } = provider();
    await expect(p.readiness()).resolves.toEqual({
      ready: false,
      reason: "unsupported",
      detail: "This browser has no WebGPU, so it cannot run a local model.",
    });
    expect(lib.loads).toEqual([]);
  });

  it("names the size and the resume promise when nothing is on the device", async () => {
    withWebGpu();
    const { p } = provider();
    const readiness = await p.readiness();
    expect(readiness.ready).toBe(false);
    if (readiness.ready) return;
    expect(readiness.reason).toBe("download");
    expect(readiness.detail).toContain("3.4 GB");
    expect(readiness.detail).toContain("resumes where it stopped");
  });

  it("is ready when the decoder's data file is already in OUR cache, under the library's own key", async () => {
    withWebGpu();
    const caches = memoryCaches();
    const { p } = provider({ caches });
    const url = p.fileUrl(GEMMA_4_E2B_ONNX_PROBE_FILE);
    expect(url).toBe(`${BASE}/onnx-community/gemma-4-E2B-it-ONNX/${GEMMA_4_E2B_ONNX_PROBE_FILE}`);
    const seeded = provider({ caches: memoryCaches([url]) });
    await expect(seeded.p.readiness()).resolves.toEqual({ ready: true });
  });

  it("answers 'not downloaded' rather than throwing when Cache Storage refuses", async () => {
    withWebGpu();
    const angry: TransformersCacheStorageLike = {
      async open() {
        throw new Error("private mode");
      },
      async delete() {
        return false;
      },
    };
    const { p } = provider({ caches: angry });
    const readiness = await p.readiness();
    expect(readiness.ready).toBe(false);
  });

  it("says `load` while the sessions compile, not a download stuck at 100 %", async () => {
    withWebGpu();
    const lib = fakeLibrary(["hi"], { hold: true });
    const { p } = provider({}, lib);
    const loading = p.load();
    // Held open: the callback is in hand and the sessions are not built yet, which is the state every
    // assertion below is about.
    await lib.modelStarted;
    const total = DEFAULT_ROW().sizeBytes;
    lib.emit({ status: "progress", name: "x", file: "a", progress: 50, loaded: total / 2, total: total / 2 });
    let readiness = await p.readiness();
    expect(readiness.ready).toBe(false);
    if (readiness.ready) return;
    expect(readiness.progress).toEqual({ loadedBytes: total / 2, totalBytes: total, percent: 50, phase: "download" });
    expect(readiness.detail).toContain("Downloading");

    lib.emit({ status: "progress", name: "x", file: "a", progress: 100, loaded: total, total });
    readiness = await p.readiness();
    if (readiness.ready) throw new Error("still loading");
    expect(readiness.progress?.phase).toBe("load");
    expect(readiness.detail).toContain("into the GPU");
    lib.release();
    await loading;
    await expect(p.readiness()).resolves.toEqual({ ready: true });
  });

  it("never lets the library's growing denominator walk the bar backwards", async () => {
    withWebGpu();
    const seen: number[] = [];
    const lib = fakeLibrary(["hi"], { hold: true });
    const { p } = provider({ onProgress: (r) => seen.push(r.progress) }, lib);
    const loading = p.load();
    await lib.modelStarted;
    // Only the files that have STARTED are known, so the seen total climbs. The row's own sum is the
    // denominator, so the fraction only ever grows.
    lib.emit({ status: "progress", name: "x", file: "a", progress: 100, loaded: 1_000, total: 1_000 });
    lib.emit({ status: "progress", name: "x", file: "b", progress: 10, loaded: 1_000, total: 10_000 });
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBeLessThan(seen[1]!);
    expect(seen[1]).toBeCloseTo(2_000 / DEFAULT_ROW().sizeBytes, 12);
    lib.release();
    await loading;
  });

  it("ignores every status but the per-file byte counts", async () => {
    withWebGpu();
    const lib = fakeLibrary(["hi"], { hold: true });
    const { p } = provider({}, lib);
    const loading = p.load();
    await lib.modelStarted;
    lib.emit({ status: "initiate", name: "x", file: "config.json" });
    lib.emit({ status: "download", name: "x", file: "config.json" });
    lib.emit({ status: "done", name: "x", file: "config.json" });
    lib.emit({ status: "ready", task: "t", model: "m" });
    // The library's OWN aggregate is deliberately not read: it is computed per `from_pretrained` call,
    // so two of them never add up (see `report`). Nothing but `progress` moves the bar.
    lib.emit({ status: "progress_total", name: "x", progress: 100, loaded: 9_999, total: 9_999 });
    const readiness = await p.readiness();
    if (readiness.ready) throw new Error("unexpectedly ready");
    expect(readiness.progress).toBeUndefined();
    lib.release();
    await loading;
  });

  it("sums the processor's files and the model's, which the library counts in two separate maps", async () => {
    // The live failure of 2026-09-11: the chip sat at "99 % · 3.4 of 3.4 GB" through the whole compile
    // because the processor's seven files (19.5 MB) were fetched by a call whose aggregate this
    // provider was not reading. Both calls now share one callback and one map.
    withWebGpu();
    const lib = fakeLibrary(["hi"], { hold: true });
    const { p } = provider({}, lib);
    const loading = p.load();
    await lib.modelStarted;
    const total = DEFAULT_ROW().sizeBytes;
    const small = 19_481_894;
    lib.emit({ status: "progress", name: "x", file: "tokenizer.json", progress: 100, loaded: small, total: small });
    lib.emit({ status: "progress", name: "x", file: "decoder.onnx_data", progress: 100, loaded: total - small, total: total - small });
    const readiness = await p.readiness();
    if (readiness.ready) throw new Error("unexpectedly ready");
    expect(readiness.progress).toEqual({ loadedBytes: total, totalBytes: total, percent: 100, phase: "load" });
    lib.release();
    await loading;
  });

  it("gives the processor the same callback as the model, or its files are never counted", async () => {
    withWebGpu();
    const { p, lib } = provider();
    await p.load();
    expect(typeof lib.loads[0]!.options.progress_callback).toBe("function");
    expect(lib.loads[1]!.options.progress_callback).toBe(lib.loads[0]!.options.progress_callback);
  });
});

// ── The env the library is pointed at ────────────────────────────────────────────────────────────

describe("the library's global env", () => {
  it("points every file at OUR host and the wasm at OUR origin", async () => {
    withWebGpu();
    const { p, lib } = provider();
    await p.load();
    expect(lib.env).toMatchObject({
      allowLocalModels: false,
      allowRemoteModels: true,
      remoteHost: `${BASE}/`,
      remotePathTemplate: TRANSFORMERS_MIRROR_PATH_TEMPLATE,
      useBrowserCache: true,
      useWasmCache: true,
      cacheKey: TRANSFORMERS_MODEL_CACHE,
    });
    expect(lib.env.backends?.onnx?.wasm).toEqual({ wasmPaths: ONNX_DEFAULT_WASM_PATH, proxy: false });
    // The default is a PREFIX and must end in a slash, or ORT makes it part of the file name.
    expect(ONNX_DEFAULT_WASM_PATH.endsWith("/")).toBe(true);
  });

  it("re-applies the settings on every load, because the env is a module-level singleton", async () => {
    withWebGpu();
    const { p, lib } = provider();
    await p.load();
    // Somebody else on the origin wrote to the shared object.
    lib.env.remoteHost = "https://elsewhere.example/";
    await p.unload();
    await p.load();
    expect(lib.env.remoteHost).toBe(`${BASE}/`);
  });

  it("hands the library a fetch bound to the load, so a stop really stops the bytes", async () => {
    withWebGpu();
    const { p, lib } = provider();
    const loading = p.load();
    await Promise.resolve();
    const signals: (AbortSignal | undefined)[] = [];
    vi.stubGlobal("fetch", (_url: string, init?: { signal?: AbortSignal }) => {
      signals.push(init?.signal);
      return Promise.resolve(new Response("x"));
    });
    await lib.env.fetch?.("https://x.example/f", {});
    expect(signals[0]?.aborted).toBe(false);
    await loading;
  });

  it("survives a library whose env has no onnx backend at all", async () => {
    withWebGpu();
    const lib = fakeLibrary(["hi"]);
    lib.env = { };
    const { p } = provider({}, lib);
    await expect(p.load()).resolves.toBeTruthy();
  });

  it("takes the caller's wasm path and path template when it is given them", async () => {
    withWebGpu();
    const { p, lib } = provider({ wasmBaseUrl: "/vendor/ort/", pathTemplate: "{model}/x/" });
    await p.load();
    expect(lib.env.backends?.onnx?.wasm?.wasmPaths).toBe("/vendor/ort/");
    expect(lib.env.remotePathTemplate).toBe("{model}/x/");
  });

  it("asks for the processor first, then the model with webgpu and the row's dtype", async () => {
    withWebGpu();
    const { p, lib } = provider();
    await p.load();
    expect(lib.loads).toHaveLength(2);
    expect(lib.loads[0]).toMatchObject({ repo: "onnx-community/gemma-4-E2B-it-ONNX" });
    expect(lib.loads[1]!.options).toMatchObject({ device: "webgpu", dtype: "q4f16", revision: DEFAULT_ROW().revision });
  });

  it("refuses to load at all without WebGPU, with the provider's own words", async () => {
    vi.stubGlobal("navigator", {});
    const { p } = provider();
    await expect(p.load()).rejects.toMatchObject({ code: "unsupported" });
  });

  it("shares one load between two callers, and does not latch a failure", async () => {
    withWebGpu();
    let attempt = 0;
    const lib = fakeLibrary(["hi"]);
    const p = new TransformersProvider({
      modelBaseUrl: BASE,
      caches: memoryCaches(),
      createLibrary: async () => {
        attempt += 1;
        if (attempt === 1) throw new Error("offline");
        return lib;
      },
    });
    await expect(p.load()).rejects.toThrow(/offline/);
    const [a, b] = await Promise.all([p.load(), p.load()]);
    expect(a).toBe(b);
    expect(attempt).toBe(2);
  });
});

// ── The turn ─────────────────────────────────────────────────────────────────────────────────────

const HELLO = { role: "user" as const, content: "hi" };

describe("the prompt and the pictures", () => {
  it("templates with thinking off and a generation prompt on, and passes no special tokens twice", async () => {
    withWebGpu();
    const { p, lib } = provider();
    await p.chat({ messages: [HELLO] });
    expect(lib.templated[0]!.options).toEqual({ enable_thinking: false, add_generation_prompt: true });
    expect(lib.processed[0]!.options).toEqual({ add_special_tokens: false });
    expect(lib.processed[0]!.images).toBeNull();
    expect(lib.processed[0]!.audio).toBeNull();
  });

  it("keeps a system turn as a system turn — Gemma 4 has the role, unlike Gemma 3", async () => {
    withWebGpu();
    const { p, lib } = provider();
    await p.chat({ messages: [{ role: "system", content: "you are Zero" }, HELLO] });
    expect(lib.templated[0]!.messages.map((m) => m.role)).toEqual(["system", "user"]);
  });

  it("sends the placeholders and the pixels SEPARATELY, image before text, in step", async () => {
    withWebGpu();
    const { p, lib } = provider();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    await p.chat({ messages: [{ role: "user", content: "what is this?", images: [{ mime: "image/png", data: png }] }] });
    const content = lib.templated[0]!.messages[0]!.content;
    expect(Array.isArray(content)).toBe(true);
    expect(content).toEqual([{ type: "image" }, { type: "text", text: "what is this?" }]);
    // One placeholder, one blob, and the blob carries the SNIFFED type rather than the declared one.
    expect(lib.loadedImages).toHaveLength(1);
    expect(lib.loadedImages[0]!.type).toBe("image/png");
    expect(lib.processed[0]!.images).toEqual([{ width: 1, height: 1 }]);
  });

  it("caps the pictures one turn may carry, because each one costs hundreds of tokens of a 4096 budget", async () => {
    withWebGpu();
    const { p, lib } = provider();
    const png = { mime: "image/png", data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) };
    await p.chat({ messages: [{ role: "user", content: "many", images: Array.from({ length: 9 }, () => png) }] });
    expect(lib.loadedImages).toHaveLength(TRANSFORMERS_MAX_IMAGES);
  });

  it("refuses a picture that is too big BEFORE the generation, by name", async () => {
    withWebGpu();
    const { p, lib } = provider();
    const huge = { mime: "image/png", data: new Uint8Array(5 * 1024 * 1024) };
    await expect(p.chat({ messages: [{ role: "user", content: "x", images: [huge] }] })).rejects.toMatchObject({
      vendorCode: "image_too_large",
    });
    expect(lib.generated).toEqual([]);
  });

  it("drops a picture OUT LOUD on a row that cannot see, rather than in silence", async () => {
    withWebGpu();
    const { p, lib } = provider({ vision: false });
    const png = { mime: "image/png", data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), source: "shot.png" };
    await p.chat({ messages: [{ role: "user", content: "look", images: [png] }] });
    const content = lib.templated[0]!.messages[0]!.content;
    expect(typeof content).toBe("string");
    expect(content).toContain("A picture was attached (shot.png)");
    expect(content).toContain("cannot see pictures");
    expect(lib.loadedImages).toEqual([]);
  });

  it("replays a tool turn as a user turn, in templates.ts's own wording", async () => {
    withWebGpu();
    const { p, lib } = provider();
    await p.chat({
      messages: [
        HELLO,
        { role: "assistant", content: "", toolCalls: [{ id: "c1", name: "read_file", arguments: { path: "a.txt" } }] },
        { role: "tool", content: "contents", toolCallId: "c1", name: "read_file" },
      ],
    });
    const roles = lib.templated[0]!.messages.map((m) => m.role);
    expect(roles).toEqual(["user", "assistant", "user"]);
    expect(lib.templated[0]!.messages[1]!.content).toContain('"tool_call"');
    expect(lib.templated[0]!.messages[2]!.content).toBe("Result of read_file:\ncontents");
  });

  it("folds the fallback instruction into the FIRST system turn, and makes one when there is none", async () => {
    withWebGpu();
    const tools = [{ name: "read_file", description: "Read a file.", parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } }];
    const { p, lib } = provider();
    await p.chat({ messages: [{ role: "system", content: "you are Zero" }, HELLO], tools });
    expect(lib.templated[0]!.messages[0]!.content).toMatch(/^you are Zero\n\nTo use a tool/);

    const second = provider();
    await second.p.chat({ messages: [HELLO], tools });
    expect(second.lib.templated[0]!.messages[0]!.role).toBe("system");
    expect(second.lib.templated[0]!.messages[0]!.content).toContain("read_file(path: string)");
    // 8192 is under FALLBACK_SCHEMAS_MIN_CONTEXT, so signatures and not raw schemas.
    expect(second.lib.templated[0]!.messages[0]!.content).not.toContain("arguments schema");
  });

  // ── THE NATIVE ROAD (2026-09-17) ──────────────────────────────────────────────────────────────

  /**
   * A GRANITE TURN, end to end, against the fake library.
   *
   * What is being pinned is the WIRE this provider builds when a row says `tools: "native"`: the
   * declarations reach the template as `tools` (which is what `apply_chat_template` forwards into
   * the repo's Jinja), the prose instruction is not written, and a tool result goes back as a `tool`
   * turn rather than as a sentence in a user turn. Get any of the three wrong and the model is told
   * about its tools in a shape it was never trained on.
   */
  const GRANITE = { modelId: "granite-4.0-1b-onnx-q4" };
  const READ_TOOL = {
    name: "read_file",
    description: "Read a file.",
    parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  };

  it("asks the tokenizer's template for TEXT, and encodes that text, on the road with no processor", async () => {
    // Granite 4.0 1B, 2026-09-17: the tokenizer's template answered token ids, `encode` tokenised
    // those, and ONNX Runtime was handed an input of shape [1, 0]. The fake above answers ids too
    // unless it is asked for text, so this pins the ask.
    withWebGpu();
    const { p, lib } = provider(GRANITE);
    await p.chat({ messages: [{ role: "user", content: "hi" }] });
    const asked = lib.templated.at(-1)!;
    expect(asked.options.tokenize).toBe(false);
    const encoded = lib.processed.at(-1)!;
    expect(typeof encoded.prompt).toBe("string");
    expect(encoded.prompt).toContain("<user>hi");
  });

  it("hands a native row's tools to the template instead of describing them in prose", async () => {
    withWebGpu();
    const { p, lib } = provider(GRANITE);
    await p.chat({ messages: [{ role: "system", content: "you are Zero" }, HELLO], tools: [READ_TOOL] });
    // The declarations, in the OpenAI function shape the template's `tojson` writes into `<tools>`.
    expect(lib.templated[0]!.options.tools).toEqual([
      { type: "function", function: { name: "read_file", description: "Read a file.", parameters: READ_TOOL.parameters } },
    ]);
    // And the system turn is the person's own, untouched: no second description of the same tools.
    expect(lib.templated[0]!.messages[0]!.content).toBe("you are Zero");
    expect(String(lib.templated[0]!.messages[0]!.content)).not.toContain("To use a tool");
  });

  it("keeps the tool role and replays a call as the template reads one", async () => {
    withWebGpu();
    const { p, lib } = provider(GRANITE);
    await p.chat({
      messages: [
        HELLO,
        { role: "assistant", content: "", toolCalls: [{ id: "c1", name: "read_file", arguments: { path: "a.txt" } }] },
        { role: "tool", content: "contents", toolCallId: "c1", name: "read_file" },
      ],
      tools: [READ_TOOL],
    });
    const turns = lib.templated[0]!.messages;
    expect(turns.map((m) => m.role)).toEqual(["user", "assistant", "tool"]);
    expect(turns[1]!.tool_calls).toEqual([{ type: "function", function: { name: "read_file", arguments: { path: "a.txt" } } }]);
    // The result is the result, not "Result of read_file: …" wrapped in a user turn.
    expect(turns[2]!.content).toBe("contents");
  });

  it("asks the template for nothing when no tools were offered, on either road", async () => {
    withWebGpu();
    const { p, lib } = provider(GRANITE);
    await p.chat({ messages: [HELLO] });
    expect(lib.templated[0]!.options.tools).toBeUndefined();
    const fallback = provider();
    await fallback.p.chat({ messages: [HELLO], tools: [READ_TOOL] });
    expect(fallback.lib.templated[0]!.options.tools).toBeUndefined();
  });

  /**
   * THE RECORDED SAMPLE. This is the shape `granite-4.0-1b-ONNX-web`'s own `chat_template.jinja`
   * teaches the model, tag for tag, so a change to the parser that stops reading it is a change that
   * stops the agent loop working on the row the first visit downloads.
   */
  it("reads the `<tool_call>` a Granite answer carries, and keeps the sentence around it", async () => {
    withWebGpu();
    const pieces = [
      "I will write the identity file.\n",
      "<tool_call>\n",
      '{"name": "write", "arguments": {"path": "AGENT.md", "content": "# 00"}}',
      "\n</tool_call>",
    ];
    const { p } = provider(GRANITE, fakeLibrary(pieces));
    const answer = await p.chat({ messages: [HELLO], tools: [READ_TOOL] });
    expect(answer.finishReason).toBe("tool_calls");
    expect(answer.message.toolCalls).toEqual([
      { id: "call_0", name: "write", arguments: { path: "AGENT.md", content: "# 00" } },
    ]);
    expect(answer.message.content).toBe("I will write the identity file.");
  });

  it("gives a native row the fallback parser as a second chance, never as the first", async () => {
    withWebGpu();
    // No tag anywhere: a model that answered in the prompt-taught shape is still answering.
    const { p } = provider(GRANITE, fakeLibrary(['Fine. {"tool_call": {"name": "read_file", "arguments": {"path": "a.txt"}}}']));
    const answer = await p.chat({ messages: [HELLO], tools: [READ_TOOL] });
    expect(answer.message.toolCalls).toEqual([{ id: "call_0", name: "read_file", arguments: { path: "a.txt" } }]);
    // And with a tag present, the tag is what is read: the object in the prose stays prose.
    const tagged = provider(
      GRANITE,
      fakeLibrary(['Not this one: {"name": "read_file", "arguments": {"path": "wrong.txt"}}\n<tool_call>{"name": "read_file", "arguments": {"path": "right.txt"}}</tool_call>']),
    );
    const second = await tagged.p.chat({ messages: [HELLO], tools: [READ_TOOL] });
    expect(second.message.toolCalls?.map((c) => c.arguments.path)).toEqual(["right.txt"]);
  });

  it("streams a native call as a `tool_call` chunk, like every other road", async () => {
    withWebGpu();
    const { p } = provider(GRANITE, fakeLibrary(["ok\n", '<tool_call>{"name": "read_file", "arguments": {"path": "a.txt"}}</tool_call>']));
    const chunks = await collect(p.stream({ messages: [HELLO], tools: [READ_TOOL] }));
    const calls = chunks.filter((c) => c.type === "tool_call");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ call: { name: "read_file", arguments: { path: "a.txt" } } });
  });

  it("is greedy unless a temperature is asked for, and then uses the card's sampling numbers", async () => {
    withWebGpu();
    const { p, lib } = provider();
    await p.chat({ messages: [HELLO] });
    expect(lib.generated[0]).toMatchObject({ do_sample: false, max_new_tokens: 1024 });
    expect(lib.generated[0]!.temperature).toBeUndefined();

    await p.chat({ messages: [HELLO], temperature: 0.7, maxTokens: 64 });
    expect(lib.generated[1]).toMatchObject({ do_sample: true, temperature: 0.7, top_p: 0.95, top_k: 64, max_new_tokens: 64 });
  });
});

describe("chat", () => {
  it("collects the streamed pieces into one answer", async () => {
    withWebGpu();
    const { p } = provider({}, fakeLibrary(["Hel", "lo ", "there"]));
    await expect(p.chat({ messages: [HELLO] })).resolves.toMatchObject({
      message: { role: "assistant", content: "Hello there" },
      finishReason: "stop",
    });
  });

  it("cuts an answer that types its own turn marker as text", async () => {
    withWebGpu();
    const { p } = provider({}, fakeLibrary(["Hi.", "<end_of_turn>", "<start_of_turn>user\nnext"]));
    const answer = await p.chat({ messages: [HELLO] });
    expect(answer.message.content).toBe("Hi.");
  });

  it("parses a fallback tool call out of the text and takes it out of the prose", async () => {
    withWebGpu();
    const { p } = provider({}, fakeLibrary(['Sure. {"tool_call": {"name": "read_file", "arguments": {"path": "a.txt"}}}']));
    const answer = await p.chat({
      messages: [HELLO],
      tools: [{ name: "read_file", description: "Read.", parameters: { type: "object", properties: {} } }],
    });
    expect(answer.finishReason).toBe("tool_calls");
    expect(answer.message.toolCalls).toEqual([{ id: "call_0", name: "read_file", arguments: { path: "a.txt" } }]);
    expect(answer.message.content).toBe("Sure.");
  });

  it("leaves a JSON object alone when no tools were offered", async () => {
    withWebGpu();
    const { p } = provider({}, fakeLibrary(['{"tool_call": {"name": "x", "arguments": {}}}']));
    const answer = await p.chat({ messages: [HELLO] });
    expect(answer.message.toolCalls).toBeUndefined();
    expect(answer.message.content).toContain("tool_call");
  });

  it("turns a generation failure into a ProviderError of this provider's id", async () => {
    withWebGpu();
    const { p } = provider({}, fakeLibrary([], { fail: new Error("shader compile failed") }));
    await expect(p.chat({ messages: [HELLO] })).rejects.toMatchObject({ providerId: TRANSFORMERS_PROVIDER_ID });
  });

  it("refuses before loading anything when the caller has already stopped", async () => {
    withWebGpu();
    const { p, lib } = provider();
    await expect(p.chat({ messages: [HELLO], signal: AbortSignal.abort() })).rejects.toMatchObject({ code: "aborted" });
    expect(lib.loads).toEqual([]);
  });

  it("interrupts the generation when the caller stops mid-answer", async () => {
    withWebGpu();
    const lib = fakeLibrary(["a", "b", "c", "d"], { slow: true });
    const { p } = provider({}, lib);
    const controller = new AbortController();
    const running = p.chat({ messages: [HELLO], signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 4));
    controller.abort();
    await expect(running).rejects.toMatchObject({ code: "aborted" });
    expect(lib.interrupts).toBeGreaterThan(0);
  });
});

describe("stream", () => {
  it("yields deltas and then the whole answer", async () => {
    withWebGpu();
    const { p } = provider({}, fakeLibrary(["Hello ", "there ", "friend"]));
    const chunks = await collect(p.stream({ messages: [HELLO] }));
    const text = chunks.filter((c) => c.type === "text").map((c) => (c.type === "text" ? c.delta : "")).join("");
    expect(text).toBe("Hello there friend");
    const done = chunks.at(-1);
    expect(done?.type).toBe("done");
    if (done?.type === "done") expect(done.response.message.content).toBe("Hello there friend");
  });

  it("never streams a turn marker to a reader before the cut is made", async () => {
    withWebGpu();
    const { p } = provider({}, fakeLibrary(["Done.", "<end_of", "_turn>", "<start_of_turn>user"]));
    const chunks = await collect(p.stream({ messages: [HELLO] }));
    const text = chunks.filter((c) => c.type === "text").map((c) => (c.type === "text" ? c.delta : "")).join("");
    expect(text).toBe("Done.");
    expect(text).not.toContain("<end_of");
  });

  it("emits a tool call after the text, then done", async () => {
    withWebGpu();
    const { p } = provider({}, fakeLibrary(['{"tool_call": {"name": "ls", "arguments": {}}}']));
    const chunks = await collect(
      p.stream({ messages: [HELLO], tools: [{ name: "ls", description: "List.", parameters: { type: "object", properties: {} } }] }),
    );
    expect(chunks.map((c) => c.type)).toContain("tool_call");
    const call = chunks.find((c) => c.type === "tool_call");
    if (call?.type === "tool_call") expect(call.call.name).toBe("ls");
  });

  it("stops streaming the moment the caller aborts", async () => {
    withWebGpu();
    const lib = fakeLibrary(["one ", "two ", "three ", "four"], { slow: true });
    const { p } = provider({}, lib);
    const controller = new AbortController();
    const iterator = p.stream({ messages: [HELLO], signal: controller.signal })[Symbol.asyncIterator]();
    await iterator.next();
    controller.abort();
    await expect(iterator.next()).rejects.toMatchObject({ code: "aborted" });
    expect(lib.interrupts).toBeGreaterThan(0);
  });

  it("reports a generation failure rather than ending quietly", async () => {
    withWebGpu();
    const { p } = provider({}, fakeLibrary([], { fail: new Error("out of memory") }));
    await expect(collect(p.stream({ messages: [HELLO] }))).rejects.toMatchObject({ providerId: TRANSFORMERS_PROVIDER_ID });
  });
});

// ── Letting go ───────────────────────────────────────────────────────────────────────────────────

describe("abortLoad, unload and clearCache", () => {
  it("does nothing when nothing is loading", () => {
    const { p } = provider();
    expect(() => p.abortLoad()).not.toThrow();
  });

  it("disposes an engine that arrives after the stop, and tells the caller it stopped", async () => {
    withWebGpu();
    const lib = fakeLibrary(["hi"]);
    const { p } = provider({}, lib);
    const loading = p.load();
    p.abortLoad();
    await expect(loading).rejects.toMatchObject({ code: "aborted" });
    expect(lib.disposals).toBe(1);
    // The load did not latch: asking again loads, it does not re-throw.
    await expect(p.load()).resolves.toBeTruthy();
  });

  it("releases the sessions on unload and loads again on the next turn", async () => {
    withWebGpu();
    const { p, lib } = provider();
    await p.load();
    await p.unload();
    expect(lib.disposals).toBe(1);
    await p.unload(); // twice is a no-op, which is what a settings screen needs
    expect(lib.disposals).toBe(1);
    await p.load();
    expect(lib.loads).toHaveLength(4);
  });

  it("gives the three gigabytes back, and answers false when there is no cache to clear", async () => {
    const caches = memoryCaches(["x"]);
    const { p } = provider({ caches });
    await expect(p.clearCache()).resolves.toBe(true);
    expect(caches.buckets.has(TRANSFORMERS_MODEL_CACHE)).toBe(false);
    const none = new TransformersProvider({ modelBaseUrl: BASE });
    await expect(none.clearCache()).resolves.toBe(false);
  });

  it("answers false rather than throwing when Cache Storage refuses the delete", async () => {
    const { p } = provider({
      caches: {
        async open() {
          return { async match() { return undefined; } };
        },
        async delete() {
          throw new Error("nope");
        },
      },
    });
    await expect(p.clearCache()).resolves.toBe(false);
  });

  it("lists its catalogue through the contract's own door", async () => {
    const { p } = provider();
    await expect(p.models()).resolves.toEqual(TRANSFORMERS_CATALOG);
  });
});

// ── The text rows' door (2026-09-11) ─────────────────────────────────────────────────────────────

describe("a text row loads through the tokenizer, not a processor", () => {
  const textRow = () => provider({ modelId: "llama-3.2-3B-instruct-onnx-q4f16" });

  it("asks AutoTokenizer and AutoModelForCausalLM, and gives the streamer the tokenizer itself", async () => {
    withWebGpu();
    const { p, lib } = textRow();
    expect(p.seesImages).toBe(false);
    await p.chat({ messages: [{ role: "user", content: "hi" }] });
    // One door, and it is the causal one: `AutoProcessor` would have nothing to build here — neither
    // Phi-4-mini nor Llama 3.2 ships a `processor_config.json`.
    expect(lib.doors).toEqual(["causal-lm"]);
    expect(lib.loads.map((l) => l.repo)).toEqual(["onnx-community/Llama-3.2-3B-Instruct-ONNX", "onnx-community/Llama-3.2-3B-Instruct-ONNX"]);
    // `TextStreamer` takes the tokenizer, which on this road is the tokenizer itself rather than a
    // processor's — the fake labels the two differently so a swap cannot pass.
    expect((lib.streamerTokenizers[0] as { label?: string }).label).toBe("fake-tokenizer-direct");
    // The template's own BOS is already in the prompt, so the encode must not add another.
    expect(lib.processed[0]?.options).toEqual({ add_special_tokens: false });
    expect(lib.processed[0]?.images).toBeNull();
  });

  it("renders the transcript through the repo's OWN template, with thinking off and the answer open", async () => {
    withWebGpu();
    const { p, lib } = textRow();
    await p.chat({ messages: [{ role: "user", content: "hi" }] });
    expect(lib.templated[0]?.options).toEqual({ enable_thinking: false, add_generation_prompt: true, tokenize: false });
    // No `{ type: "image" }` placeholder anywhere: a text row's messages are strings.
    expect(lib.templated[0]?.messages.every((m) => typeof m.content === "string")).toBe(true);
  });

  it("says a picture was dropped rather than losing it, and never hands one to the tokenizer", async () => {
    withWebGpu();
    const { p, lib } = textRow();
    const shot = { mime: "image/png", data: new Uint8Array([1, 2, 3]), source: "shot.png" };
    await p.chat({ messages: [{ role: "user", content: "what is this?", images: [shot] }] });
    expect(lib.loadedImages).toHaveLength(0);
    const first = lib.templated[0]?.messages[0];
    expect(typeof first?.content === "string" && first.content).toContain("shot.png");
  });

  it("cuts a Llama answer at its own end-of-turn token, streaming and not", async () => {
    withWebGpu();
    const lib = fakeLibrary(["the answer.", "<|eot_id|>", "<|start_header_id|>user"]);
    const { p } = provider({ modelId: "llama-3.2-3B-instruct-onnx-q4f16" }, lib);
    const answer = await p.chat({ messages: [{ role: "user", content: "hi" }] });
    expect(answer.message.content).toBe("the answer.");
    const chunks = await collect(p.stream({ messages: [{ role: "user", content: "hi" }] }));
    const text = chunks.filter((c) => c.type === "text").map((c) => (c.type === "text" ? c.delta : "")).join("");
    expect(text).toBe("the answer.");
    expect(text).not.toContain("<|");
  });

  it("probes the row's OWN file in Cache Storage, since the rows no longer share a name", async () => {
    withWebGpu();
    const row = TRANSFORMERS_CATALOG.find((r) => r.id === "phi-4-mini-instruct-onnx-q4f16")!;
    const url = transformersFileUrl(BASE, row.repo, row.revision, row.probeFile);
    const { p } = provider({ modelId: row.id, caches: memoryCaches([url]) });
    await expect(p.readiness()).resolves.toEqual({ ready: true });
    // The Gemma row's probe is a different file in a different repo: it must not answer for this one.
    const gemma = TRANSFORMERS_CATALOG[0]!;
    const wrong = provider({ modelId: gemma.id, caches: memoryCaches([url]) });
    const readiness = await wrong.p.readiness();
    expect(readiness.ready).toBe(false);
  });

  it("has nothing to probe for a row nobody described, and says so rather than guessing a key", async () => {
    withWebGpu();
    const { p } = provider({ modelId: "x", repo: "o/m", revision: "abc", caches: memoryCaches(["anything"]) });
    const readiness = await p.readiness();
    expect(readiness.ready).toBe(false);
    // A caller that knows the file can still say so.
    const named = provider({
      modelId: "x",
      repo: "o/m",
      revision: "abc",
      probeFile: "onnx/model_q4f16.onnx_data",
      caches: memoryCaches([`${BASE}/o/m/onnx/model_q4f16.onnx_data`]),
    });
    await expect(named.p.readiness()).resolves.toEqual({ ready: true });
  });
});

// ── The visual token budget (2026-09-11, later still) ────────────────────────────────────────────

/**
 * WHY THESE TESTS AND NOT A TIMING ONE.
 *
 * The thing that was wrong cost twenty-five minutes of wall clock, and no unit test will ever measure
 * that. What a unit test CAN hold is the three facts the fix rests on, each of which is a silent
 * failure if it stops being true: the arithmetic that turns a token budget into pixels, that the
 * budget reaches the processor at all (it is an instance field, not an argument — a typo'd key would
 * simply do nothing), and that the picture is shrunk to it before the processor decodes it.
 *
 * Two of them are TWIN GUARDS against the installed library, in the same spirit as the version and
 * registry guards above: the formulas below are not this file's opinion of how Gemma 4 and Qwen3.5
 * size an image, they are copied from `image_processing_gemma4.js` and `image_processors_utils.js`,
 * and the guards fail if those move.
 */
describe("the visual token budget", () => {
  it("turns tokens into pixels with the one identity both processors are built on", () => {
    // A visual token covers a `patch_size * pool` square. Gemma: 16 * 3 = 48. Qwen: 16 * 2 = 32.
    expect(visionBudgetPixels(GEMMA_4_VISION_BUDGET)).toBe(140 * 48 * 48);
    expect(visionBudgetPixels(QWEN3_5_VISION_BUDGET)).toBe(256 * 32 * 32);
    // 262 144 pixels is a 512 x 512 picture, which is the number worth being able to say out loud.
    expect(visionBudgetPixels(QWEN3_5_VISION_BUDGET)).toBe(512 * 512);
    // And back again, for the rows whose cost actually scales with the picture.
    expect(visionTokensForPixels(512 * 512, QWEN3_5_VISION_BUDGET)).toBe(256);
    expect(visionTokensForPixels(1568 * 1568, QWEN3_5_VISION_BUDGET)).toBe(2401);
    expect(visionTokensForPixels(0, QWEN3_5_VISION_BUDGET)).toBe(0);
  });

  it("hands each family the number ITS OWN field takes, not the other's", () => {
    // The whole reason `knob` exists: the same budget is 140 in one field and 262 144 in the other.
    expect(visionBudgetValue(GEMMA_4_VISION_BUDGET)).toBe(140);
    expect(visionBudgetValue(QWEN3_5_VISION_BUDGET)).toBe(262_144);
  });

  it("is a number the model card offers, and less than the export's own default", () => {
    // The card lists 70 / 140 / 280 / 560 / 1120; `processor_config.json` ships 280, and the repo's
    // own video processor uses 70. 140 is the middle one, and it has to be BELOW the default or the
    // change is a slowdown rather than a speed-up.
    expect([70, 140, 280, 560, 1120]).toContain(GEMMA_4_VISION_BUDGET.tokens);
    expect(GEMMA_4_VISION_BUDGET.tokens).toBeLessThan(280);
    // Qwen's default is `size.longest_edge`, sixteen megapixels — more visual tokens than the row's
    // whole 8192-token context. Whatever we choose, it must fit inside that context with room to talk.
    const row = TRANSFORMERS_CATALOG.find((r) => r.id === "qwen3.5-0.8B-onnx-q4f16")!;
    const context = row.contextTokens ?? 0;
    expect(visionTokensForPixels(16_777_216, QWEN3_5_VISION_BUDGET)).toBeGreaterThan(context);
    expect(QWEN3_5_VISION_BUDGET.tokens * TRANSFORMERS_MAX_IMAGES).toBeLessThan(context / 2);
  });

  it("gives every row that SEES a budget, and every row that does not, none", () => {
    for (const row of TRANSFORMERS_CATALOG) {
      expect(Boolean(row.visionBudget), row.id).toBe(row.vision === true);
    }
  });

  it("matches the geometry each repo's own processor config declares", () => {
    // Not remembered: `patch_size` 16 and `pooling_kernel_size` 3 are Gemma's
    // `processor_config.json`; `patch_size` 16 and `merge_size` 2 are Qwen's `preprocessor_config.json`
    // (both read from the Hub at the commits the rows pin, 2026-09-11). A wrong `pool` here is a
    // budget that is off by a factor of two or nine and nothing that says so.
    expect(GEMMA_4_VISION_BUDGET).toMatchObject({ patchSize: 16, pool: 3, knob: "max_soft_tokens" });
    expect(QWEN3_5_VISION_BUDGET).toMatchObject({ patchSize: 16, pool: 2, knob: "max_pixels" });
  });

  it("computes the same pixel target Gemma's OWN image processor does (twin guard)", () => {
    const source = readFileSync(join(packageDir, "src/models/gemma4/image_processing_gemma4.js"), "utf8");
    // The three lines the arithmetic above is copied from. If any moves, the budget is guesswork.
    expect(source).toContain("this.max_soft_tokens = config.max_soft_tokens ?? 280;");
    expect(source).toContain("const max_patches = this.max_soft_tokens * pooling_kernel_size ** 2;");
    expect(source).toContain("const target_px = max_patches * patch_size ** 2;");
    // And the fact the whole design rests on: the image processor's call takes ONE argument, so the
    // `options` a caller passes to `processor(text, images, audio, options)` never reach it.
    expect(source).toContain("async _call(images) {");
  });

  it("names the same fields Qwen's OWN image processor reads, and its call takes no options (twin guard)", () => {
    const image = readFileSync(join(packageDir, "src/models/qwen2_vl/image_processing_qwen2_vl.js"), "utf8");
    expect(image).toContain("this.max_pixels = config.max_pixels ?? config.size?.longest_edge;");
    expect(image).toContain("this.min_pixels = config.min_pixels ?? config.size?.shortest_edge;");
    expect(image).toContain("const factor = this.patch_size * this.merge_size;");
    expect(image).toContain("return smart_resize(image.height, image.width, factor, this.min_pixels, this.max_pixels);");
    const processing = readFileSync(join(packageDir, "src/models/qwen2_vl/processing_qwen2_vl.js"), "utf8");
    // Not even passed: `this.image_processor(images)`, with no second argument at all.
    expect(processing).toContain("image_inputs = await this.image_processor(images);");
  });

  it("writes the budget onto a loaded processor, since there is nowhere else to write it", () => {
    const gemma = { image_processor: { max_soft_tokens: 280 } } as unknown as TransformersProcessorLike;
    expect(applyVisionBudget(gemma, GEMMA_4_VISION_BUDGET)).toBe(true);
    expect(gemma.image_processor?.max_soft_tokens).toBe(140);

    const qwen = { image_processor: { max_pixels: 16_777_216, min_pixels: 65_536 } } as unknown as TransformersProcessorLike;
    expect(applyVisionBudget(qwen, QWEN3_5_VISION_BUDGET)).toBe(true);
    expect(qwen.image_processor?.max_pixels).toBe(262_144);
    // Left alone, because it is already under the new ceiling.
    expect(qwen.image_processor?.min_pixels).toBe(65_536);
  });

  it("answers false rather than silently doing nothing, for a processor with no image half", () => {
    // A repo whose `processor_config.json` declares no image processor, or a library that renamed the
    // field. Both are a budget that did not apply, which is the slow turn coming back — so the caller
    // is told.
    expect(applyVisionBudget({} as unknown as TransformersProcessorLike, GEMMA_4_VISION_BUDGET)).toBe(false);
    const wrongField = { image_processor: { max_pixels: 1 } } as unknown as TransformersProcessorLike;
    expect(applyVisionBudget(wrongField, GEMMA_4_VISION_BUDGET)).toBe(false);
  });

  it("drags Qwen's floor down with its ceiling, since `smart_resize` would enlarge past it", () => {
    const qwen = { image_processor: { max_pixels: 16_777_216, min_pixels: 65_536 } } as unknown as TransformersProcessorLike;
    applyVisionBudget(qwen, { ...QWEN3_5_VISION_BUDGET, tokens: 32 });
    expect(qwen.image_processor?.max_pixels).toBe(32 * 32 * 32);
    expect(qwen.image_processor?.min_pixels).toBe(32 * 32 * 32);
  });
});

describe("the budget and the shrink, through the provider", () => {
  const png = { data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]), mime: "image/png" };

  it("writes the row's budget onto the processor the load built", async () => {
    withWebGpu();
    const lib = fakeLibrary(["ok"]);
    const { p } = provider({}, lib);
    await p.chat({ messages: [{ role: "user", content: "hi" }] });
    expect(lib.imageProcessor.max_soft_tokens).toBe(140);
    expect(p.sessionDevices()).toMatchObject({ visionBudget: 140, visionBudgetApplied: true });
  });

  it("takes the repo's own default back when the caller says `null`", async () => {
    withWebGpu();
    const lib = fakeLibrary(["ok"]);
    const { p } = provider({ visionBudget: null }, lib);
    await p.chat({ messages: [{ role: "user", content: "hi" }] });
    expect(lib.imageProcessor.max_soft_tokens).toBe(280);
    expect(p.sessionDevices()).toMatchObject({ visionBudget: null, visionBudgetApplied: null });
  });

  it("writes the Qwen rows' budget into the field THEIR processor reads, not Gemma's", async () => {
    withWebGpu();
    const lib = fakeLibrary(["ok"]);
    const { p } = provider({ modelId: "qwen3.5-0.8B-onnx-q4f16" }, lib);
    await p.chat({ messages: [{ role: "user", content: "look", images: [png] }] });
    expect(lib.imageProcessor.max_pixels).toBe(262_144);
    // Gemma's field is untouched: a Qwen processor has none, and writing both would hide a mismatch.
    expect(lib.imageProcessor.max_soft_tokens).toBe(280);
    // The picture still travels as the bytes it arrived as — see `toImages` for why there is no
    // second downscale here.
    expect(await lib.loadedImages[0]?.text()).not.toBe("");
  });

  it("says which device each graph actually got, and nothing before a load", async () => {
    withWebGpu();
    const lib = fakeLibrary(["ok"]);
    const { p } = provider({}, lib);
    expect(p.sessionDevices()).toBeNull();
    await p.chat({ messages: [{ role: "user", content: "hi" }] });
    // The fake's model has no `sessions`; a real one is stamped by `createInferenceSession`. What is
    // being held here is that the report EXISTS and is shaped the way a caller can print.
    expect(p.sessionDevices()?.sessions).toEqual({});
  });
});

// ── The mirror's rows, beside the package's (2026-09-11) ─────────────────────────────────────────

/**
 * A TWIN GUARD ACROSS THE REPO, not a unit test.
 *
 * `scripts/publish-litert-models.sh` and this package hold the same facts twice: which files a row
 * needs, how many bytes each is, its sha256, the commit they were read at, and which harnesses the
 * row may be offered on. They have to — the script runs with no TypeScript in reach, and the package
 * runs with no shell — so the only thing that can keep them equal is a test that reads both. A row
 * that drifts here is a download that 404s, a bar denominated against the wrong total, or a model
 * offered on a phone the publisher never meant it for.
 */
describe("the publish script mirrors exactly what this package asks for", () => {
  const script = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../../scripts/publish-litert-models.sh"), "utf8");

  /** Every `repo|commit|file|bytes|sha|licence|gated|vision|runtime|prefix|hosts` row of the table. */
  const rows = script
    .split("\n")
    .filter((line) => /^[\w.-]+\/[\w.-]+\|[0-9a-f]{6,40}\|/.test(line))
    .map((line) => {
      const [repo, commit, file, bytes, sha256, license, gated, vision, runtime, prefix, hosts] = line.split("|");
      return { repo, commit, file, bytes: Number(bytes), sha256, license, gated, vision, runtime, prefix, hosts: (hosts ?? "").split(",") };
    });

  it("carries the same files, bytes, hashes and commit for every Transformers.js row", () => {
    for (const model of TRANSFORMERS_CATALOG) {
      const mine = rows.filter((r) => r.repo === model.repo);
      expect(mine.length, model.repo).toBe(model.files.length);
      expect(mine.map((r) => r.file), model.repo).toEqual(model.files.map((f) => f.file));
      expect(mine.map((r) => r.bytes), model.repo).toEqual(model.files.map((f) => f.bytes));
      expect(mine.map((r) => r.sha256), model.repo).toEqual(model.files.map((f) => f.sha256));
      for (const row of mine) {
        expect(row.commit, `${model.repo} ${row.file}`).toBe(model.revision);
        expect(row.runtime, `${model.repo} ${row.file}`).toBe("transformers");
        // The key prefix IS the layout Transformers.js resolves `{model}/` against.
        expect(row.prefix, `${model.repo} ${row.file}`).toBe(`onnx/${model.repo}`);
        expect(row.vision === "yes", `${model.repo} ${row.file}`).toBe(model.vision === true);
      }
    }
  });

  it("publishes each row to the same harnesses the package offers it on", () => {
    for (const model of TRANSFORMERS_CATALOG) {
      const mine = rows.filter((r) => r.repo === model.repo);
      for (const row of mine) expect(row.hosts, `${model.repo} ${row.file}`).toEqual(model.hosts);
    }
  });

  it("names each row's licence with the same word the package does", () => {
    for (const model of TRANSFORMERS_CATALOG) {
      const mine = rows.filter((r) => r.repo === model.repo);
      for (const row of mine) expect(row.license, `${model.repo} ${row.file}`).toBe(model.license.id);
    }
    // And the script knows how to write all four: a licence with no branch would silently publish as
    // Apache-2.0, which for the Llama row would be a false statement about somebody else's terms.
    for (const id of ["gemma", "llama3.2", "mit"]) expect(script).toContain(`    ${id}) echo '"license": "${id}"`);
  });

  it("publishes the verbatim copies the two restrictive licences require, from the tracked folder", () => {
    expect(script).toContain("litert/GEMMA_TERMS.md");
    expect(script).toContain("litert/LLAMA_3_2_LICENSE.txt");
    expect(script).toContain("litert/LLAMA_3_2_USE_POLICY.md");
    expect(script).toContain('"attribution": "Built with Llama"');
  });
});

// ── The streamed, resumable download (2026-09-12) ─────────────────────────────────────────────────
//
// Fact 3's rewrite. The library reads each file into ONE `Uint8Array` before it caches it, which is
// what killed an iPhone tab on a 0.67 GB row; `prefetchToCache` gets there first and streams the
// bytes into Cache Storage in slices under the library's own key, so `checkCachedResource` finds
// them and `loadResourceFile` never fetches. What is asserted here is the three promises it makes:
// nothing bigger than one slice is ever held, an interrupted download resumes with a `Range`, and a
// browser that will not let it write is not a broken download but yesterday's download.

/** A cache that can be written to — and that remembers what was put, and how big each body was. */
function writableCaches(seeded: string[] = []): TransformersCacheStorageLike & {
  entries: Map<string, Uint8Array>;
  writes: { key: string; bytes: number }[];
} {
  const entries = new Map<string, Uint8Array>(seeded.map((url) => [url, new Uint8Array(4)]));
  const writes: { key: string; bytes: number }[] = [];
  const cache: TransformersCacheLike = {
    async match(request: string) {
      const hit = entries.get(request);
      return hit === undefined ? undefined : new Response(hit.slice().buffer as ArrayBuffer);
    },
    async put(request: string, response: Response) {
      // `arrayBuffer()` here is the TEST reading what the browser would have written to disk; the
      // provider handed a stream, which is the whole point of the exercise.
      const body = new Uint8Array(await response.arrayBuffer());
      entries.set(request, body);
      writes.push({ key: request, bytes: body.byteLength });
    },
    async delete(request: string) {
      return entries.delete(request);
    },
  };
  return {
    entries,
    writes,
    async open() {
      return cache;
    },
    async delete() {
      return false;
    },
  };
}

/** A row of two small files, so a slice size of a few bytes is a real multi-slice download. */
const TINY_FILES = [
  { file: "config.json", bytes: 4, sha256: "a" },
  { file: "onnx/model_q4f16.onnx_data", bytes: 10, sha256: "b" },
] as const;

const TINY_ROW = {
  id: "tiny-onnx",
  label: "Tiny (ONNX)",
  class: "small" as const,
  local: true,
  supportsTools: true,
  contextTokens: 4096,
  vramMb: 100,
  assetFile: "Tiny-ONNX",
  repo: "onnx-community/Tiny-ONNX",
  revision: "abc",
  dtype: "q4f16",
  files: TINY_FILES,
  probeFile: "onnx/model_q4f16.onnx_data",
  sizeBytes: TINY_FILES.reduce((n, f) => n + f.bytes, 0),
  family: "chatml" as const,
  runtime: "transformers" as const,
  license: MIT,
};

const TINY_BASE = `${BASE}/onnx-community/Tiny-ONNX`;

function tiny(caches: TransformersCacheStorageLike, partBytes = 4): { p: TransformersProvider; lib: FakeLibrary } {
  const lib = fakeLibrary(["hi"]);
  const p = new TransformersProvider({
    modelBaseUrl: BASE,
    createLibrary: async () => lib,
    caches,
    catalog: [TINY_ROW],
    modelId: TINY_ROW.id,
    partBytes,
  });
  return { p, lib };
}

/** A `fetch` that streams a file's bytes, honours `Range`, and records every call it was given. */
function streamingFetch(sizes: Record<string, number>, opts: { ignoreRange?: boolean } = {}): {
  calls: { url: string; range: string | null }[];
  impl: (input: string, init?: RequestInit) => Promise<Response>;
} {
  const calls: { url: string; range: string | null }[] = [];
  const impl = async (input: string, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const headers = new Headers(init?.headers as HeadersInit | undefined);
    const range = headers.get("Range");
    calls.push({ url, range });
    const total = sizes[url.slice(TINY_BASE.length + 1)] ?? 0;
    const from = !opts.ignoreRange && range ? Number(/bytes=(\d+)-/.exec(range)?.[1] ?? 0) : 0;
    const body = new Uint8Array(total - from).fill(7);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        // Two chunks, so the slicing loop is actually exercised rather than handed one whole buffer.
        controller.enqueue(body.subarray(0, Math.ceil(body.length / 2)));
        controller.enqueue(body.subarray(Math.ceil(body.length / 2)));
        controller.close();
      },
    });
    return new Response(stream, { status: from && !opts.ignoreRange ? 206 : 200 });
  };
  return { calls, impl };
}

describe("the streamed download", () => {
  it("writes every file of the row under the library's own key, in slices no bigger than one part", async () => {
    withWebGpu();
    const caches = writableCaches();
    const { calls, impl } = streamingFetch({ "config.json": 4, "onnx/model_q4f16.onnx_data": 10 });
    vi.stubGlobal("fetch", impl);
    const { p } = tiny(caches, 4);
    await p.load();
    for (const row of TINY_FILES) {
      expect(caches.entries.get(p.fileUrl(row.file))?.byteLength, row.file).toBe(row.bytes);
    }
    // The slices are gone once the whole file is written: nothing is stored twice.
    expect([...caches.entries.keys()].some((k) => k.includes("?00part="))).toBe(false);
    expect([...caches.entries.keys()].some((k) => k.includes("?00parts"))).toBe(false);
    // NOTHING BIGGER THAN A SLICE — except the assembled entry, which the provider handed over as a
    // stream and only this fake ever made into a buffer.
    const partWrites = caches.writes.filter((w) => w.key.includes("?00part="));
    expect(partWrites.length).toBeGreaterThan(1);
    for (const write of partWrites) expect(write.bytes).toBeLessThanOrEqual(4);
    expect(calls.map((c) => c.range)).toEqual([null, null]);
  });

  it("skips a file that is already in the cache, and asks the host for nothing", async () => {
    withWebGpu();
    const caches = writableCaches([`${TINY_BASE}/config.json`]);
    const { calls, impl } = streamingFetch({ "config.json": 4, "onnx/model_q4f16.onnx_data": 10 });
    vi.stubGlobal("fetch", impl);
    await tiny(caches, 4).p.load();
    expect(calls.map((c) => c.url)).toEqual([`${TINY_BASE}/onnx/model_q4f16.onnx_data`]);
  });

  it("resumes from the last whole slice with a Range header", async () => {
    withWebGpu();
    const caches = writableCaches([`${TINY_BASE}/config.json`]);
    const url = `${TINY_BASE}/onnx/model_q4f16.onnx_data`;
    // What an interrupted visit left behind: one whole 4-byte slice and the meta that counts it.
    caches.entries.set(`${url}?00part=0`, new Uint8Array(4));
    caches.entries.set(`${url}?00parts`, new TextEncoder().encode(JSON.stringify({ totalBytes: 10, parts: 1 })));
    const { calls, impl } = streamingFetch({ "onnx/model_q4f16.onnx_data": 10 });
    vi.stubGlobal("fetch", impl);
    await tiny(caches, 4).p.load();
    expect(calls).toEqual([{ url, range: "bytes=4-" }]);
    expect(caches.entries.get(url)?.byteLength).toBe(10);
  });

  it("starts over when the host answers 200 to a Range — two answers are never stitched", async () => {
    withWebGpu();
    const caches = writableCaches([`${TINY_BASE}/config.json`]);
    const url = `${TINY_BASE}/onnx/model_q4f16.onnx_data`;
    caches.entries.set(`${url}?00part=0`, new Uint8Array(4));
    caches.entries.set(`${url}?00parts`, new TextEncoder().encode(JSON.stringify({ totalBytes: 10, parts: 1 })));
    const { impl } = streamingFetch({ "onnx/model_q4f16.onnx_data": 10 }, { ignoreRange: true });
    vi.stubGlobal("fetch", impl);
    await tiny(caches, 4).p.load();
    expect(caches.entries.get(url)?.byteLength).toBe(10);
  });

  it("throws away a meta record that claims more bytes than the row has", async () => {
    withWebGpu();
    const caches = writableCaches([`${TINY_BASE}/config.json`]);
    const url = `${TINY_BASE}/onnx/model_q4f16.onnx_data`;
    caches.entries.set(`${url}?00part=0`, new Uint8Array(8));
    caches.entries.set(`${url}?00part=1`, new Uint8Array(8));
    caches.entries.set(`${url}?00parts`, new TextEncoder().encode(JSON.stringify({ totalBytes: 99, parts: 2 })));
    const { calls, impl } = streamingFetch({ "onnx/model_q4f16.onnx_data": 10 });
    vi.stubGlobal("fetch", impl);
    await tiny(caches, 8).p.load();
    // No `Range`: what was on disk could not be vouched for, so the file starts again.
    expect(calls).toEqual([{ url, range: null }]);
    expect(caches.entries.get(url)?.byteLength).toBe(10);
  });

  it("steps aside when the cache cannot be written to — the library downloads the way it always did", async () => {
    withWebGpu();
    const readOnly = memoryCaches();
    const { calls, impl } = streamingFetch({ "config.json": 4, "onnx/model_q4f16.onnx_data": 10 });
    vi.stubGlobal("fetch", impl);
    await tiny(readOnly, 4).p.load();
    expect(calls).toEqual([]);
  });

  it("steps aside when Cache Storage refuses to open at all", async () => {
    withWebGpu();
    const angry: TransformersCacheStorageLike = {
      async open() {
        throw new Error("private mode");
      },
      async delete() {
        return false;
      },
    };
    const { calls, impl } = streamingFetch({ "config.json": 4 });
    vi.stubGlobal("fetch", impl);
    await tiny(angry, 4).p.load();
    expect(calls).toEqual([]);
  });

  it("lets one file's failure pass and still loads — the library will fetch that one", async () => {
    withWebGpu();
    const caches = writableCaches();
    vi.stubGlobal("fetch", async (input: string) =>
      String(input).endsWith("config.json") ? new Response("nope", { status: 500 }) : new Response(new Uint8Array(10)),
    );
    const { p } = tiny(caches, 4);
    await expect(p.load()).resolves.toBeTruthy();
    expect(caches.entries.has(`${TINY_BASE}/config.json`)).toBe(false);
    expect(caches.entries.get(`${TINY_BASE}/onnx/model_q4f16.onnx_data`)?.byteLength).toBe(10);
  });

  it("reports the bytes as they land, so the bar moves during the download and not after it", async () => {
    withWebGpu();
    const caches = writableCaches();
    const seen: number[] = [];
    const { impl } = streamingFetch({ "config.json": 4, "onnx/model_q4f16.onnx_data": 10 });
    vi.stubGlobal("fetch", impl);
    const lib = fakeLibrary(["hi"]);
    const p = new TransformersProvider({
      modelBaseUrl: BASE,
      createLibrary: async () => lib,
      caches,
      catalog: [TINY_ROW],
      modelId: TINY_ROW.id,
      partBytes: 4,
      onProgress: (info) => seen.push(info.loadedBytes),
    });
    await p.load();
    expect(seen.length).toBeGreaterThan(2);
    expect(seen.at(-1)).toBe(TINY_ROW.sizeBytes);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
  });

  it("stops when the load is aborted rather than downloading on inside the library", async () => {
    withWebGpu();
    const caches = writableCaches();
    vi.stubGlobal("fetch", async (_input: string, init?: RequestInit) => {
      if (init?.signal?.aborted) throw new DOMException("aborted", "AbortError");
      return new Response(new Uint8Array(4));
    });
    const { p } = tiny(caches, 4);
    const pending = p.load();
    p.abortLoad();
    await expect(pending).rejects.toThrow();
  });
});
