/**
 * TWO RULES SHAPE THIS FILE.
 *
 * 1. THE PACKAGE MUST LOAD WITHOUT WEBGPU. `@mlc-ai/web-llm` is imported dynamically, inside
 *    `load()`, and never at module scope — importing it eagerly would pull a multi-megabyte runtime
 *    into every page that merely lists its providers, and would run its own feature probes in a
 *    Node test that has no `navigator` at all. `readiness()` answers `unsupported` before any of
 *    that is reached, so a browser with no WebGPU learns the truth for free.
 *
 * 2. TOOL CALLS ARE HONEST ABOUT WHICH PATH THEY TOOK. web-llm ships a real function-calling path,
 *    and at 0.2.85 its `functionCallingModelIds` list holds FIVE MODELS, all of them 7B–8B Hermes
 *    builds. Every model in the curated catalogue below is 0.5B–3B, so NONE of them takes that
 *    path: they all take the prompt-based fallback, which asks for a JSON tool call in the system
 *    prompt and parses it out of the answer. That is a weaker mechanism and it is marked as one
 *    everywhere it appears — `usedFallback` on the provider, a constant naming the native list, and
 *    a test that pins the list against the installed package so the day a small model joins it, the
 *    test says so rather than the behaviour silently changing.
 *
 */

import { ProviderError, providerErrorFromThrow, throwIfAborted } from "./errors.js";
// THE ONE IMPORT THIS FILE TAKES FROM `litert.ts`, and it goes one way only: litert.ts has never
// imported this file and must not start, or the two catalogues become a cycle. What comes across is
// the SHARED VOCABULARY of a picker row — the licence objects, so a Llama row says the same sentence
// whichever runtime loads it, and the row type `webllmLocalRows` maps into.
import { APACHE_2, LLAMA_3_2, type LiteRtCatalogRow, type ModelLicense } from "./litert.js";
import { withoutImages } from "./image-parts.js";
import { mapFinishReason, mapUsage, parseToolArguments } from "./openai-compatible.js";
import { FALLBACK_SCHEMAS_MIN_CONTEXT, fallbackToolPrompt, parseFallbackToolCalls } from "./tool-fallback.js";
import type { Readiness } from "./openai-compatible.js";
import type {
  ChatChunk,
  ChatMessage,
  ChatRequest,
  ChatResponse,
  ModelInfo,
  ModelProvider,
  ReadinessProgress,
  ToolCall,
  Usage,
} from "./types.js";

/** The installed runtime this catalogue was read off. Pinned by test against `package.json`. */
export const WEBLLM_VERSION = "0.2.85";

/**
 * The models web-llm can call tools on NATIVELY, copied from its `functionCallingModelIds` at
 * 0.2.85. All five are 7B–8B, i.e. none of them is in the catalogue below. A twin guard in
 * `test/webllm.test.ts` reads the installed package's own list and fails when this one drifts.
 */
export const WEBLLM_NATIVE_TOOL_MODEL_IDS = [
  "Hermes-2-Pro-Llama-3-8B-q4f16_1-MLC",
  "Hermes-2-Pro-Llama-3-8B-q4f32_1-MLC",
  "Hermes-2-Pro-Mistral-7B-q4f16_1-MLC",
  "Hermes-3-Llama-3.1-8B-q4f32_1-MLC",
  "Hermes-3-Llama-3.1-8B-q4f16_1-MLC",
] as const;

/**
 * `scripts/publish-webllm-models.sh` is what fills it, and the twin guard in `test/webllm.test.ts`
 * reads that script: a row may not point at bytes the mirror does not publish.
 */
export const WEBLLM_MODEL_BASE_URL = "https://dl.0-0.chat/webllm";

/**
 * A catalogue row, with the one fact `ModelInfo` has no room for: what it costs in video memory.
 *
 * THE FOUR OPTIONAL FIELDS ARE THE PHONE TIER (2026-09-12) and nothing else reads them. A row that
 * names none of them is resolved by web-llm exactly as before — from its own `prebuiltAppConfig`,
 * with its prebuilt library and its Hugging Face weights. A row that names them gets a `ModelRecord`
 * of this package's own making instead (`webllmModelRecord`), which is the only way to reach a
 * library web-llm does not ship.
 *
 * WHY A LIBRARY IS A PER-ROW FACT AT ALL. web-llm's prebuilt libraries are compiled with
 * `prefill_chunk_size=1024` (their file names end `_cs1k-webgpu.wasm`, which is that number), and MLC
 * plans the working buffers from the COMPILED figure rather than from what the page asks for at
 * runtime — so on Qwen3 about 0.6 GB sits beside the weights whatever `overrides` says. That is why
 * `Qwen3-0.6B-q4f16_1-MLC` is listed below at 1,403 MB when its weights are 0.4 GB, and it is why an
 * iPhone cannot hold it: a tab there is killed somewhere between 1.1 and 1.6 GB. A library compiled
 * at `prefill_chunk_size=128` reserves ~80 MB instead, and the same weights then fit.
 */
export interface WebLLMModelInfo extends ModelInfo {
  vramMb: number;
  /**
   * The compiled WebGPU library for this row: an absolute URL, or a path under `WEBLLM_MODEL_BASE_URL`
   * (`libs/<file>.wasm` on the mirror). Absent means web-llm's own prebuilt library.
   */
  modelLib?: string;
  /**
   * Where this row's MLC weights are served from: an absolute URL, or a path under
   * `WEBLLM_MODEL_BASE_URL` (`<model-id>` on the mirror). Absent means web-llm's own Hugging Face URL.
   *
   * WHAT THE BYTES SIT UNDER, AND WHY IT LOOKS LIKE THE HUB. web-llm composes every weight URL with
   * its own `cleanModelUrl`, which appends `resolve/main/` to anything that is not already a Hub
   * resolve URL — so the mirror carries the Hub's own `<dir>/resolve/main/<file>` shape and a row can
   * name the model directory plainly. The alternative was a row spelling `…/resolve/main/` itself,
   * which is the library's quirk written into eight places instead of one.
   */
  weightsBase?: string;
  /** `overrides.context_window_size`. Must not exceed what `modelLib` was compiled for. */
  contextWindowSize?: number;
  /** `overrides.prefill_chunk_size`. Ditto — this is the number the working buffers were planned from. */
  prefillChunkSize?: number;
  /**
   * WHAT THIS ROW COSTS OVER THE WIRE, in bytes — a DIFFERENT QUANTITY from `vramMb` (2026-09-13).
   *
   * web-llm publishes `vram_required_MB` and no download size at all, which is why every row here
   * quoted a working-set figure on a button that starts a download. For a row on the mirror the
   * honest number exists: it is the directory's own `bytes` in `webllm/catalog.json`, which is the
   * sum of the publish script's table — and the twin guard in `test/webllm.test.ts` adds that table
   * up and pins this against it. On the three directories that carry BOTH `tensor-cache.json` and
   * the older `ndarray-cache.json` this is 67–129 KB more than a load fetches, since only one of the
   * two is read; a tenth of a per mille, and worth one number both places can be checked against.
   * Absent on a row whose weights come from the Hub through web-llm's prebuilt config — nobody
   * there publishes one.
   */
  weightsBytes?: number;
  /**
   * A CAVEAT SAID OUT LOUD ON THE PICKER ROW (additive, 2026-09-13) — the same field, spelled the
   * same way, that `TransformersModelInfo` has carried since the ONNX rows landed.
   *
   * `webllmLocalRows` spreads the row, so this reaches `LiteRtCatalogRow` and the picker draws it as
   * `runtimeNote` in amber without a second mapping. It is for the thing a person would otherwise
   * only learn AFTER a 700 MB download — today, that one row's window is too narrow for a long first
   * message. A row with nothing surprising about it carries no note rather than a reassuring one.
   */
  note?: string;
}

/**
 * The sliver of web-llm's `ModelRecord` this package fills in. Structural rather than imported,
 * because importing the type would mean importing the package at module scope (rule 1).
 */
export interface WebLLMModelRecord {
  model: string;
  model_id: string;
  model_lib: string;
  vram_required_MB: number;
  low_resource_required: boolean;
  overrides?: { context_window_size?: number; prefill_chunk_size?: number };
}

/** An absolute URL stays as it is; anything else is a path under the mirror. */
export function webllmMirrorUrl(value: string, base: string = WEBLLM_MODEL_BASE_URL): string {
  if (/^https?:\/\//i.test(value)) return value;
  return `${base.replace(/\/+$/, "")}/${value.replace(/^\/+/, "")}`;
}

/**
 * The `ModelRecord` a row asks for, or `null` when it asks for none.
 *
 * BOTH HALVES OR NEITHER. web-llm needs `model` AND `model_lib` to load anything, so a row with one
 * and not the other would be a record that fails at the fetch rather than at the catalogue. `null`
 * there is deliberate: the row falls through to the prebuilt config, which is the behaviour every row
 * had before this tier existed. `test/webllm.test.ts` pins that no shipped row is half a record.
 */
export function webllmModelRecord(row: WebLLMModelInfo, base: string = WEBLLM_MODEL_BASE_URL): WebLLMModelRecord | null {
  if (!row.weightsBase || !row.modelLib) return null;
  const overrides: { context_window_size?: number; prefill_chunk_size?: number } = {};
  if (typeof row.contextWindowSize === "number") overrides.context_window_size = row.contextWindowSize;
  if (typeof row.prefillChunkSize === "number") overrides.prefill_chunk_size = row.prefillChunkSize;
  return {
    model: webllmMirrorUrl(row.weightsBase, base),
    model_id: row.id,
    model_lib: webllmMirrorUrl(row.modelLib, base),
    vram_required_MB: row.vramMb,
    // Every row in this catalogue is 0.5B–3B and every prebuilt twin of one says `true`; a phone row
    // saying anything else would be a phone row web-llm refuses on an integrated GPU.
    low_resource_required: true,
    ...(Object.keys(overrides).length ? { overrides } : {}),
  };
}

/** Every record a catalogue asks for, in its own order. Empty for a catalogue that asks for none. */
export function webllmModelRecords(
  catalog: readonly WebLLMModelInfo[] = WEBLLM_CATALOG,
  base: string = WEBLLM_MODEL_BASE_URL,
): WebLLMModelRecord[] {
  return catalog.map((row) => webllmModelRecord(row, base)).filter((r): r is WebLLMModelRecord => r !== null);
}

/**
 * The `model_list` for an `AppConfig`: this package's records in front of web-llm's whole prebuilt
 * list. `null` when there are no records at all, which means "pass no `appConfig`" — the behaviour
 * every row had before the phone tier, byte for byte.
 *
 * IN FRONT, NOT INSTEAD. web-llm's `findModelRecord` is a `.find()` on `model_id`, so the first match
 * wins and the prebuilt entries stay reachable behind ours: a caller naming any of web-llm's other
 * 160 models still loads it, which a replacement list would have silently broken.
 *
 * AND MERGED OVER ITS TWIN, where a record overrides a prebuilt id. A prebuilt entry carries fields
 * this package has no opinion about — `required_features: ["shader-f16"]` on the SmolLM2 rows,
 * `model_type` on the embedding ones — and dropping them would turn "this GPU has no f16" from a
 * refusal before the download into a failure after it.
 */
export function webllmModelList<T extends { model_id: string }>(
  records: readonly WebLLMModelRecord[],
  prebuilt: readonly T[],
): (T | WebLLMModelRecord)[] | null {
  if (!records.length) return null;
  const byId = new Map(prebuilt.map((m) => [m.model_id, m]));
  const merged = records.map((record) => {
    const twin = byId.get(record.model_id);
    return twin ? ({ ...twin, ...record } as T & WebLLMModelRecord) : record;
  });
  return [...merged, ...prebuilt];
}

/**
 * The curated small models. 0.5B–3B, `q4f16_1` builds (half the download of `q4f32_1` and the same
 * answers on any GPU that does 16-bit), every one of them `low_resource_required` in the prebuilt
 * config so a laptop integrated GPU can hold it.
 *
 * `hosts` (2026-09-11) is the harness gate of `ModelInfo`, decided here by SIZE because that is the
 * only thing these rows publish: web-llm's own `vram_required_MB`. One row is under a gigabyte — the
 * 879 MB Llama 3.2 1B, which is also `WEBLLM_DEFAULT_MODEL_ID` and therefore the fallback brain a
 * phone reaches when the LiteRT row is not there — so it is the one offered on `browser-phone`. The
 * 1.4 GB Qwen3 0.6B is the next smallest and is deliberately NOT: a phone's browser gets a few
 * hundred megabytes of GPU and is killed rather than swapped.
 *
 * THE COMPILED PHONE TIER, 2026-09-13 — the round that stopped borrowing libraries and built them.
 *
 * `max_batch_size=1` IS PART OF THE FINDING, not a tidy-up. Qwen3.5's attention is hybrid — it keeps
 * an RNN state beside the KV cache — and that state is sized PER BATCH SLOT, so the stock 128 slots
 * cost 391 MB of temporary buffer on their own. At one slot the whole temporary reservation is
 * 130 MB. A browser runs one conversation at a time, so the 128 was never anything but a bill.
 *
 * WHY QWEN3.5 0.8B IS THE PHONE'S DEFAULT (`phoneDefault`) rather than the smallest row. 585 MB
 * against an iPhone's 780 MB budget is a margin, not a coin toss, and it is the best brain in this
 * file that has one — SmolLM2 360M is smaller and markedly weaker, and the rule a phone used to
 * follow ("the smallest that fits") only ever meant "the one we are sure of" when exactly one fitted.
 * Now that four do, the choice is written down rather than derived from an inequality.
 *
 * WHAT THE OLDER PHONE ROWS DO NOW. The two rows that were borrowing a PREBUILT `_cs1k` library for
 * the phone give that job up, because the same weights under a library compiled here are smaller on
 * every axis: `SmolLM2-360M-Instruct-q4f16_1-MLC` is `hidden`, and
 * `Llama-3.2-1B-Instruct-q4f16_1-MLC` narrows to `browser-desktop` and drops `phoneTrial`, because on
 * a desktop its 879 MB buys a window the phone build had to pay memory for. Neither row is deleted
 * and neither id stops resolving.
 *
 * ── PHONE TIER, PART TWO: THE WINDOW (2026-09-13, second round) ────────────────────────────────
 *
 * THE ROUND ABOVE COULD LOAD A BRAIN AND COULD NOT RUN A TURN. Every phone row was compiled at
 * `context_window_size=1024`, and a first turn of the PWA needs about 1,640 tokens: ~1,210 for a
 * system prompt already trimmed to `SYSTEM_PROMPT_SHARE` (45 % of 1,024 is 460, and the rules block
 * and IDENTITY.md never drop), 420 for the sixteen tool signatures the prompt-based fallback lists,
 * and the message. So every phone row answered a question typed straight at it and refused every
 * turn inside the agent loop, with web-llm's own "does not fit the model's context window".
 *
 * THE FIX IS A WIDER LIBRARY AND NOTHING ELSE. The same three models, the same MLC 0.20.0
 * toolchain, the same `prefill_chunk_size=128;max_batch_size=1` — only `context_window_size` moved,
 * and the file names carry it (`…-webgpu-phone-ctx4096.wasm`, `…-ctx2048.wasm`). The 1,024 builds
 * STAY on the mirror under their own immutable URLs, because a browser holding one in Cache Storage
 * must keep being able to load it; nothing in this file points at them any more.
 *
 * WHAT IT COST, per row, in the only currency a phone has:
 *
 *   Qwen3.5 0.8B   585 → 727 MB   (KV 51 → 192)   window 1,024 → 4,096   — 53 MB under the budget
 *   Llama 3.2 1B   705 → 739 MB   (KV 31 →  64)   window 1,024 → 2,048   — 41 MB under, and STILL
 *                                                                          too narrow for a turn
 *   SmolLM2 360M   240 → 357 MB   (KV 41 → 160)   window 1,024 → 4,096   — still fits a 384 MB
 *                                                                          Android, by 27 MB
 *
 * LLAMA IS THE ONE THAT COULD NOT HAVE 4,096: at 0.031 MB of KV per token its parameters plus a
 * 4,096-token cache come to 802 MB, past the 780 an iPhone tab is budgeted. That is the only reason
 * it is at 2,048 — and 2,048 turns out not to be enough either, which is the one thing this round
 * did not fix and says so on its row.
 *
 * THE NUMBER THAT MATTERS, MEASURED RATHER THAN ESTIMATED. Driving a real first turn through the app
 * on the dev server, web-llm's own tokenizer counted **2,445 input tokens** (63 out) — so 4,096
 * holds it with 1,588 to spare and 2,048 does not hold it at all. The runtime's `estimateTokens`
 * puts the same prompt at ~1,700, because `chars / 3.5` under-counts a dense Markdown prompt full of
 * paths and tool signatures by about 1.4×. At 4,096 that error is harmless; at 2,048 it is the
 * difference between a turn and a refusal, and it is a number in `@00/agent-runtime` rather than
 * anything a recompile can reach.
 *
 * AND `Qwen3-0.6B-q4f16_1-MLC-phone` IS `hidden` AS OF THIS ROUND. Its library is RiverRider's, not
 * ours, and it exists only at 1,024 — so it is the one row here that cannot be widened, and a row
 * whose window cannot hold a turn is not something to offer on a phone. The id still resolves.
 *
 * The phone's list is therefore three rows: Qwen3.5 0.8B (default), Llama 3.2 1B (trial),
 * SmolLM2 360M.
 */
export const WEBLLM_CATALOG: WebLLMModelInfo[] = [
  { id: "Qwen3-0.6B-q4f16_1-MLC", hosts: ["browser-desktop"], label: "Qwen3 0.6B", class: "small", local: true, supportsTools: true, vision: false, contextTokens: 4096, vramMb: 1403 },
  // THE PHONE ROW. Same `mlc-ai/Qwen3-0.6B-q4f16_1-MLC` weights as the row above, a different library:
  // `Qwen3-0.6B-q4f16_1_ctx1024_cs128-webgpu.wasm` from RiverRider/blackwindow-mlc-libs (Apache-2.0,
  // Sunstone North Labs LLC — the attribution is also in the mirror's LICENSES entry), compiled with
  // `prefill_chunk_size=128` and `context_window_size=1024`.
  //
  //   516 MB  =  320 MB parameters                     (mlc_llm compile's own accounting)
  //           +   79 MB temporary buffers              (ditto — 0.6 GB under the prebuilt cs1k library)
  //           +  117 MB KV cache at a 1,024 window     (28 layers × 8 KV heads × 128 dims × 2 (K+V)
  //                                                     × 2 bytes f16 × 1,024 tokens = 117,440,512 B)
  //
  // which is the ~0.5 GB the library's own card states, and comfortably under the 1.1 GB where an
  // iPhone Safari tab starts being killed. The download is smaller again: 351,514,161 bytes of weights.
  //
  // WITHDRAWN 2026-09-13 (second round) — and it is the WINDOW that withdrew it, not the memory.
  // RiverRider's library is compiled at 1,024 tokens and this repo has no 0.6B build of its own, so
  // this row cannot be widened the way the three below were: 1,024 tokens is the whole of what it
  // can ever hold, and a first PWA turn needs about 1,640 of them — a system prompt trimmed to the
  // 45 % share, sixteen tool signatures, and the message. It loads and it answers a question typed
  // straight at it; inside the agent loop it refuses every turn, and it always did. `hidden` rather
  // than deleted, as ever: the id still resolves and bytes already in Cache Storage still load.
  { id: "Qwen3-0.6B-q4f16_1-MLC-phone", hidden: true, hosts: ["browser-desktop", "browser-phone"], label: "Qwen3 0.6B (phone)", class: "small", local: true, supportsTools: true, vision: false, contextTokens: 1024, vramMb: 516,
    weightsBase: "Qwen3-0.6B-q4f16_1-MLC", modelLib: "libs/Qwen3-0.6B-q4f16_1_ctx1024_cs128-webgpu.wasm", contextWindowSize: 1024, prefillChunkSize: 128, weightsBytes: 351_514_161 },
  // ── THE PHONE'S DEFAULT (2026-09-13) ──────────────────────────────────────────────────────────
  //
  // `mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC`, Apache-2.0, under a library compiled here — at a 4,096-token
  // window since the second round of 2026-09-13. mlc_llm's own compile-time accounting for
  // `Qwen3.5-0.8B-q4f16_1-webgpu-phone-ctx4096.wasm`:
  //
  //   727 MB  =  404 MB parameters
  //           +  130 MB temporary buffers   (391 MB of it was the stock `max_batch_size=128`'s
  //                                          per-slot RNN state; at one slot it is 130)
  //           +  192 MB KV cache            (0.047 MB per token × the 4,096-token window)
  //
  // against an iPhone's 780 MB budget: 53 MB of margin, and that margin is the whole of what the
  // wider window cost. It is thinner than the 1,024-token build's 195 MB and it is the right trade —
  // a row that fits and cannot hold a turn is not a phone brain, and at 1,024 tokens this one could
  // not. It answered in headless Chromium at 827 prefill / 46 decode tok/s on a ~1,400-token prompt.
  { id: "Qwen3.5-0.8B-q4f16_1-MLC-phone", hosts: ["browser-desktop", "browser-phone"], phoneDefault: true, label: "Qwen3.5 0.8B (phone)", class: "small", local: true, supportsTools: true, vision: false, contextTokens: 4096, vramMb: 727,
    weightsBase: "Qwen3.5-0.8B-q4f16_1-MLC", modelLib: "libs/Qwen3.5-0.8B-q4f16_1-webgpu-phone-ctx4096.wasm", contextWindowSize: 4096, prefillChunkSize: 128, weightsBytes: 447_008_243 },
    //   739 MB  =  663 MB parameters + 11 MB temporary buffers + 64 MB KV at 2,048 tokens
  //
  // ITS WINDOW IS 2,048 AND NOT 4,096, which is arithmetic rather than caution: its KV cache is
  // 0.031 MB per token against 663 MB of parameters, so 4,096 tokens would put it at 802 MB — past
  // the 780 MB budget — while 2,048 lands at 739 and fits with 41 MB to spare.
  //
  // AND 2,048 DOES NOT HOLD A PWA TURN TODAY — measured, not estimated (2026-09-13, live on the dev
  // server). A real tokenizer put the app's first turn at **2,445 tokens** (Qwen3.5's count for the
  // identical prompt: the system prompt after every trim, sixteen tool signatures, the message), and
  // 2,445 does not go into 2,048: web-llm refuses before the model speaks and the person reads "this
  // turn does not fit the model's context window". THE RUNTIME'S OWN BUDGET DOES NOT SEE THIS — it
  // counts `chars / 3.5` (`estimateTokens`), which under-counts this particular prompt by about 1.4×,
  // so it believes the turn costs ~1,640 and trims nothing further. At 4,096 the slack absorbs the
  // error; at 2,048 it does not, and that is the whole difference between this row and the default.
  //
  // SO `phoneTrial` NOW SAYS THREE THINGS, and this is the sharpest: 739 MB is a coin toss on an
  // older iPhone, the window is the narrowest offered, and A FULL AGENT TURN IS REFUSED HERE UNTIL
  // THE TOKEN COUNT IS HONEST. The row is kept and kept marked rather than hidden because the model
  // itself is fine — it answers, and it answered a ~1,300-token prompt in the compile proof — and
  // because the fix is one number in `@00/agent-runtime`, not another compile. The crash latch still
  // stands behind it. 4,096 is not the answer for this model: 663 + 11 + 127 is 802 MB, over budget.
  //
  // Llama 3.2 Community License, which asks for the line "Built with Llama" to be displayed; the
  // picker prints it from the licence and `webllm/LICENSES.md` carries it beside the weights.
  //
  // Nothing about the numbers moved: 739 MB at 2,048 tokens, 802 MB at 4,096 (over the 780 MB
  // budget), a real first turn measured at 2,445 tokens by web-llm's own tokenizer. What unhides it
  // is a judgement about whose call it is, not new evidence. `hidden: true` is still one word away,
  // and the day `estimateTokens` stops under-counting by 1.4× the note comes off instead.
  { id: "Llama-3.2-1B-Instruct-q4f16_1-MLC-phone", hosts: ["browser-desktop", "browser-phone"], phoneTrial: true, label: "Llama 3.2 1B (phone)", class: "small", local: true, supportsTools: true, vision: false, contextTokens: 2048, vramMb: 739,
    note: "Short memory: 2,048 tokens. It may refuse a long first message until this app counts tokens exactly.",
    weightsBase: "Llama-3.2-1B-Instruct-q4f16_1-MLC", modelLib: "libs/Llama-3.2-1B-Instruct-q4f16_1-webgpu-phone-ctx2048.wasm", contextWindowSize: 2048, prefillChunkSize: 128, weightsBytes: 704_519_428 },
  // THE TINY FALLBACK, WIDENED. 194 MB parameters + 3 MB temporary + 160 MB KV at 4,096 tokens = 357.
  // The row a phone lands on when even the default is too much — a 384 MB Android, which this still
  // fits by 27 MB — and the smallest thing here that still follows an instruction. It holds a PWA
  // turn as roomily as the default does; what it does not hold is a long prompt's DETAIL, and that
  // is a 360M-parameter limit rather than a window one: it missed a fact planted in a 1,500-token
  // preamble that both larger rows retrieved exactly.
  { id: "SmolLM2-360M-Instruct-q4f16_1-MLC-phone", hosts: ["browser-desktop", "browser-phone"], label: "SmolLM2 360M (phone)", class: "small", local: true, supportsTools: true, vision: false, contextTokens: 4096, vramMb: 357,
    weightsBase: "SmolLM2-360M-Instruct-q4f16_1-MLC", modelLib: "libs/SmolLM2-360M-Instruct-q4f16_1-webgpu-phone-ctx4096.wasm", contextWindowSize: 4096, prefillChunkSize: 128, weightsBytes: 207_239_934 },
  // SUPERSEDED ON A PHONE by the row above it (2026-09-13): the same weights, a library compiled here,
  // 739 MB instead of 879 and a trial either way. It keeps the desktop, where its 4,096-token window
  // costs no memory anybody is counting, and it is still `WEBLLM_DEFAULT_MODEL_ID` — the brain the
  // router falls through to. `phoneTrial` goes with `browser-phone`: the flag marks an offer, and
  // this row makes none.
  { id: "Llama-3.2-1B-Instruct-q4f16_1-MLC", hosts: ["browser-desktop"], label: "Llama 3.2 1B", class: "small", local: true, supportsTools: true, vision: false, contextTokens: 4096, vramMb: 879,
    weightsBase: "Llama-3.2-1B-Instruct-q4f16_1-MLC", modelLib: "libs/Llama-3.2-1B-Instruct-q4f16_1_cs1k-webgpu.wasm", contextWindowSize: 4096, weightsBytes: 704_519_428 },
  // WITHDRAWN 2026-09-13, and the one row in this file with nothing to weigh: the compiled twin above
  // is 357 MB against this one's 376 on the same weights and the same 4,096-token window, on every
  // device. `hidden` rather than deleted, so an id already chosen still resolves and bytes already
  // downloaded still load.
  { id: "SmolLM2-360M-Instruct-q4f16_1-MLC", hidden: true, hosts: ["browser-desktop", "browser-phone"], label: "SmolLM2 360M", class: "small", local: true, supportsTools: true, vision: false, contextTokens: 4096, vramMb: 376,
    weightsBase: "SmolLM2-360M-Instruct-q4f16_1-MLC", modelLib: "libs/SmolLM2-360M-Instruct-q4f16_1_cs1k-webgpu.wasm", contextWindowSize: 4096, weightsBytes: 207_239_934 },
  { id: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC", hosts: ["browser-desktop"], label: "Qwen2.5 1.5B", class: "small", local: true, supportsTools: true, vision: false, contextTokens: 4096, vramMb: 1630 },
  { id: "Qwen3-1.7B-q4f16_1-MLC", hosts: ["browser-desktop"], label: "Qwen3 1.7B", class: "small", local: true, supportsTools: true, vision: false, contextTokens: 4096, vramMb: 2037 },
  { id: "SmolLM2-1.7B-Instruct-q4f16_1-MLC", hosts: ["browser-desktop"], label: "SmolLM2 1.7B", class: "small", local: true, supportsTools: true, vision: false, contextTokens: 4096, vramMb: 1774 },
  { id: "gemma-2-2b-it-q4f16_1-MLC", hosts: ["browser-desktop"], label: "Gemma 2 2B", class: "small", local: true, supportsTools: true, vision: false, contextTokens: 4096, vramMb: 1895 },
  { id: "Llama-3.2-3B-Instruct-q4f16_1-MLC", hosts: ["browser-desktop"], label: "Llama 3.2 3B", class: "small", local: true, supportsTools: true, vision: false, contextTokens: 4096, vramMb: 2264 },
  { id: "Hermes-3-Llama-3.2-3B-q4f16_1-MLC", hosts: ["browser-desktop"], label: "Hermes 3 Llama 3.2 3B", class: "small", local: true, supportsTools: true, vision: false, contextTokens: 4096, vramMb: 2264 },
];

/** The one this package loads when the caller names none. Smallest that still follows instructions. */
export const WEBLLM_DEFAULT_MODEL_ID = "Llama-3.2-1B-Instruct-q4f16_1-MLC";

/**
 * THESE ROWS, IN THE SHAPE THE ONE LOCAL PICKER DRAWS (2026-09-13).
 *
 * WHY IT EXISTS. Until today `WEBLLM_CATALOG` was invisible to the person choosing a local brain:
 * the picker's list was `LOCAL_MODEL_CATALOG` — LiteRT bundles and ONNX directories — joined to
 * `litert/catalog.json`, and web-llm was only ever a fallback the ROUTER reached on its own. The
 * phone tier made that indefensible: the rows a phone can actually hold are all in this file, and a
 * list that does not show them is a list that tells an iPhone there is nothing for it.
 *
 * WHY IT IS A MAPPING AND NOT A SHARED TYPE. `LiteRtModelInfo` is built around a FILE — `assetFile`
 * is the name on the mirror and `family` is the turn format the caller must apply. web-llm has
 * neither: its weights are a directory it composes URLs into, and it applies each model's own
 * conversation template from `mlc-chat-config.json`. So the two fields are filled with the truest
 * thing that can be said rather than left out (the type requires them), and both are stated here
 * once instead of guessed at each call site:
 *
 * · `assetFile` is the ROW'S ID. It is what `chooseLocalModel` will hand back to this provider as its
 *   `modelId`, so the round trip is lossless, and it is not a file name anywhere on the mirror.
 * · `family` is `chatml` and is UNUSED: nothing in this package reads it for a `webllm` row, because
 *   web-llm builds the prompt itself. It is the nearest true word for these models' templates.
 *
 * `onMirror` is only `true` where the bytes really are ours — a row with a `weightsBase`. The other
 * rows resolve through web-llm's prebuilt config to the Hub, which is not a host this repo publishes
 * to or promises anything about, and saying otherwise would put a green tick on somebody else's
 * uptime. `bytes` comes from `weightsBytes` for the same rows and is absent for the rest, so the
 * picker shows an exact download where one is known and falls back to the `~vramMb` estimate.
 */
export function webllmLocalRows(catalog: readonly WebLLMModelInfo[] = WEBLLM_CATALOG): LiteRtCatalogRow[] {
  return catalog.map((row) => ({
    ...row,
    runtime: "webllm" as const,
    assetFile: row.id,
    family: "chatml" as const,
    license: licenceFor(row),
    onMirror: Boolean(row.weightsBase),
    ...(row.weightsBytes === undefined ? {} : { bytes: row.weightsBytes }),
  }));
}

/**
 * A row's licence, from the ONE thing that varies here: whether its weights are Meta's.
 *
 * Every model in this catalogue is Apache-2.0 except the two Llama 3.2 rows, whose Community Licence
 * carries an Acceptable Use Policy and a positive requirement to display "Built with Llama" — so the
 * picker prints three things for those and one for the rest. The licence objects are `litert.ts`'s,
 * which is what keeps the LiteRT Llama rows and these ones saying exactly the same sentence, and the
 * verbatim copies the mirror keeps live under `litert/` because that is where the sibling publish
 * script put them (`webllm/LICENSES.md` links them there rather than making a second copy).
 */
function licenceFor(row: WebLLMModelInfo): ModelLicense {
  return /^Llama-3/i.test(row.id) ? LLAMA_3_2 : APACHE_2;
}

export function webllmCatalogFor(options: { maxVramMb?: number } = {}): WebLLMModelInfo[] {
  const cap = options.maxVramMb ?? Number.POSITIVE_INFINITY;
  return WEBLLM_CATALOG.filter((m) => m.vramMb <= cap);
}

export function supportsNativeTools(modelId: string): boolean {
  return (WEBLLM_NATIVE_TOOL_MODEL_IDS as readonly string[]).includes(modelId);
}

// ── The prompt-based fallback lives in tool-fallback.ts ────────────────────────────────────────

/**
 * `fallbackToolPrompt` and `parseFallbackToolCalls` moved to `./tool-fallback.js` when the LiteRT
 * provider arrived and needed the same mechanism: MediaPipe's web build has no function calling at
 * all, so a copy here would have been the version that drifted.
 */
function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

// ── The engine, behind an interface so it can be mocked in Node ─────────────────────────────────

export interface WebLLMProgress {
  progress: number;
  timeElapsed: number;
  text: string;
}

/** The sliver of `MLCEngineInterface` this provider uses. Anything more would be untestable. */
export interface WebLLMEngineLike {
  chat: {
    completions: {
      create(request: Record<string, unknown>): Promise<unknown>;
    };
  };
  interruptGenerate?: () => void;
  unload?: () => Promise<void>;
}

export type WebLLMEngineFactory = (
  modelId: string,
  options: {
    initProgressCallback?: (report: WebLLMProgress) => void;
    /** The phone tier's records, when the catalogue asked for any. Empty means "use the prebuilt config". */
    modelRecords?: readonly WebLLMModelRecord[];
  },
) => Promise<WebLLMEngineLike>;

/**
 * The real one: `@mlc-ai/web-llm`, imported here and nowhere else in this package.
 *
 * The `appConfig` is built HERE rather than handed in, because `prebuiltAppConfig` lives inside the
 * dynamically imported package and reading it any earlier would be the module-scope import rule 1
 * forbids. What the caller hands in is the pure part — records the catalogue decided — and this
 * merges them with whatever the installed package ships.
 *
 * NO `cacheBackend` IS PASSED, WHICH MEANS CACHE STORAGE, AND THAT IS A CHECKED CHOICE (2026-09-13).
 * `Cache.put()` refuses a response that carries the redirected flag, so web-llm's default backend
 * fails on every shard served through a cross-origin redirect — which is what the Hugging Face Hub
 * now does for LFS weights (the xet bridge, `us.aws.cdn.hf.co`), and the failure arrives as a bare
 * `NetworkError`. The phone tier does not fetch from the Hub: `WEBLLM_MODEL_BASE_URL` answers 200
 * directly, no 3xx anywhere, `access-control-allow-origin: *` — verified with `curl -sI` on a shard
 * on the day this was written — so Cache Storage stands, and with it web-llm's resume-at-the-shard
 * behaviour that `abortLoad()` relies on. The escape hatch if the mirror ever redirects is
 * `appConfig.cacheBackend: "indexeddb"`; note that the OLD spelling `useIndexedDBCache` no longer
 * exists at 0.2.85 and is silently ignored, so a paste of it would look like a fix and be nothing.
 */
const importEngine: WebLLMEngineFactory = async (modelId, options) => {
  const webllm = (await import("@mlc-ai/web-llm")) as unknown as {
    CreateMLCEngine: (id: string, opts: Record<string, unknown>) => Promise<WebLLMEngineLike>;
    prebuiltAppConfig: { model_list: { model_id: string }[] };
  };
  const modelList = webllmModelList(options.modelRecords ?? [], webllm.prebuiltAppConfig.model_list);
  return webllm.CreateMLCEngine(modelId, {
    initProgressCallback: options.initProgressCallback,
    ...(modelList ? { appConfig: { ...webllm.prebuiltAppConfig, model_list: modelList } } : {}),
  });
};

/**
 * THE TWO CACHE DOORS, BEHIND THE SAME DYNAMIC-IMPORT DISCIPLINE AS `importEngine` (2026-09-13).
 *
 * web-llm keeps its weights in three Cache Storage buckets it names itself (`webllm/model`,
 * `webllm/wasm`, `webllm/config`) under keys it composes from the `AppConfig` — so neither "are the
 * bytes here" nor "give the disk back" can be answered by this package guessing at a key. Both are
 * the library's own functions, `hasModelInCache` and `deleteModelAllInfoInCache`, and both are handed
 * THE SAME `appConfig` the load builds: a row whose weights come off our mirror has its own
 * `ModelRecord`, and asking with the prebuilt config would read a different URL and answer about a
 * model nobody downloaded.
 */
export type WebLLMCacheProbe = (
  modelId: string,
  options: { modelRecords?: readonly WebLLMModelRecord[] },
) => Promise<boolean>;
export type WebLLMCacheCleaner = (
  modelId: string,
  options: { modelRecords?: readonly WebLLMModelRecord[] },
) => Promise<void>;

/** The `AppConfig` both cache calls need — the load's, so the keys match byte for byte. */
async function importCacheUtil(modelRecords: readonly WebLLMModelRecord[] | undefined): Promise<{
  hasModelInCache: (id: string, appConfig?: unknown) => Promise<boolean>;
  deleteModelAllInfoInCache: (id: string, appConfig?: unknown) => Promise<void>;
  appConfig: unknown;
}> {
  const webllm = (await import("@mlc-ai/web-llm")) as unknown as {
    hasModelInCache: (id: string, appConfig?: unknown) => Promise<boolean>;
    deleteModelAllInfoInCache: (id: string, appConfig?: unknown) => Promise<void>;
    prebuiltAppConfig: { model_list: { model_id: string }[] };
  };
  const modelList = webllmModelList(modelRecords ?? [], webllm.prebuiltAppConfig.model_list);
  return {
    hasModelInCache: webllm.hasModelInCache,
    deleteModelAllInfoInCache: webllm.deleteModelAllInfoInCache,
    appConfig: modelList ? { ...webllm.prebuiltAppConfig, model_list: modelList } : webllm.prebuiltAppConfig,
  };
}

const importCacheProbe: WebLLMCacheProbe = async (modelId, options) => {
  const util = await importCacheUtil(options.modelRecords);
  return util.hasModelInCache(modelId, util.appConfig);
};

const importCacheCleaner: WebLLMCacheCleaner = async (modelId, options) => {
  const util = await importCacheUtil(options.modelRecords);
  await util.deleteModelAllInfoInCache(modelId, util.appConfig);
};

export interface WebLLMProviderOptions {
  modelId?: string;
  onProgress?: (report: WebLLMProgress) => void;
  /** Injected by tests. In a browser the default dynamic import is what runs. */
  createEngine?: WebLLMEngineFactory;
  /** Injected by tests, as `createEngine` is. */
  cacheProbe?: WebLLMCacheProbe;
  /** Injected by tests, as `createEngine` is. */
  cacheCleaner?: WebLLMCacheCleaner;
  /**
   * MAY `readiness()` ASK CACHE STORAGE — off by default, and the default is the point (2026-09-13).
   *
   * Until today this provider could only ever say "loaded in THIS session", so a person who had
   * already downloaded 700 MB saw no "on this device" tick and no way to get the disk back. The
   * honest answer exists (`hasModelInCache`) and it costs a dynamic `import("@mlc-ai/web-llm")` —
   * which is a megabyte of chunk that the boot does NOT otherwise fetch, since `load()` is the only
   * thing that imports the library today. The boot asks the leader for `readiness()` before a person
   * has chosen anything, so making the probe unconditional would put that chunk on every first
   * visit, on the phones this whole tier exists for.
   *
   * So it is opt-in, and exactly one caller opts in: the picker's per-row "is this already here"
   * probe (`localRowReadiness` in apps/infinite), which runs when a person OPENS the list and has
   * therefore already decided to think about downloading something.
   */
  probeCache?: boolean;
  catalog?: WebLLMModelInfo[];
  id?: string;
  /**
   * Where the phone tier's relative `weightsBase` / `modelLib` paths resolve (default:
   * `WEBLLM_MODEL_BASE_URL`). A deploy serving the mirror from its own origin passes its own — the
   * same door `/webllm/*` the site Worker opens beside `/litert/*` and `/onnx/*`.
   */
  modelBaseUrl?: string;
}

export class WebLLMProvider implements ModelProvider {
  readonly id: string;
  readonly modelId: string;
  private readonly opts: WebLLMProviderOptions;
  private readonly createEngine: WebLLMEngineFactory;
  private readonly cacheProbe: WebLLMCacheProbe;
  private readonly cacheCleaner: WebLLMCacheCleaner;
  private engine: WebLLMEngineLike | null = null;
  private loading: Promise<WebLLMEngineLike> | null = null;
  /** Set by `abortLoad()` while a load is in flight; read when the engine arrives. */
  private loadAbandoned = false;
  /**
   * The last init report, for the typed `progress` of the 2026-09-10 contract revision.
   *
   * WEB-LLM COUNTS WORK, NOT BYTES. `initProgressCallback` reports a fraction and a sentence
   * ("Fetching param cache[12/24]") and never a size, so `loadedBytes` here is 0 and `totalBytes` is
   * absent — the honest reading of the contract, and the reason `percent` is a field of its own
   * rather than something a consumer divides out of the two. A bar draws `percent`; a byte counter
   * must show nothing when `totalBytes` is undefined.
   */
  private progress: ReadinessProgress | null = null;

  constructor(opts: WebLLMProviderOptions = {}) {
    this.opts = opts;
    this.id = opts.id ?? "local";
    this.modelId = opts.modelId ?? WEBLLM_DEFAULT_MODEL_ID;
    this.createEngine = opts.createEngine ?? importEngine;
    this.cacheProbe = opts.cacheProbe ?? importCacheProbe;
    this.cacheCleaner = opts.cacheCleaner ?? importCacheCleaner;
  }

  /** The records the load would build — the same list both cache doors have to be asked with. */
  private get records(): readonly WebLLMModelRecord[] {
    return webllmModelRecords(this.opts.catalog ?? WEBLLM_CATALOG, this.opts.modelBaseUrl);
  }

  async models(): Promise<ModelInfo[]> {
    return (this.opts.catalog ?? WEBLLM_CATALOG).slice();
  }

  /** True when this model's tools go through the prompt-based fallback rather than web-llm's own. */
  get usesFallbackTools(): boolean {
    return !supportsNativeTools(this.modelId);
  }

  /**
   * Can this row afford the raw JSON schemas? Read off its OWN `contextTokens`, not off a constant:
   * every row this package ships says 4096, where the schema dump is most of the context, so the
   * answer here is no — and stays no unless a caller brings a catalogue with the room.
   */
  private get fallbackSchemas(): boolean {
    const row = (this.opts.catalog ?? WEBLLM_CATALOG).find((m) => m.id === this.modelId);
    return (row?.contextTokens ?? 0) >= FALLBACK_SCHEMAS_MIN_CONTEXT;
  }

  private hasWebGpu(): boolean {
    return Boolean((globalThis as { navigator?: { gpu?: unknown } }).navigator?.gpu);
  }

  async readiness(): Promise<Readiness> {
    if (!this.hasWebGpu()) {
      return { ready: false, reason: "unsupported", detail: "This browser has no WebGPU, so it cannot run a local model." };
    }
    if (!this.engine) {
      /**
       * BYTES ON THE DEVICE, ENGINE NOT BUILT — the state this provider could not describe until
       * 2026-09-13, and the reason a downloaded web-llm row showed no tick and offered no way back.
       *
       * It answers in the shape the rest of the app already reads for "downloaded, not loaded yet":
       * `reason: "download"` with a PAUSED progress at 100 %. `loadIsMoving` reads `paused` as
       * nothing in flight (so the composer does not sit on a Stop with nothing to stop),
       * `readinessPhrase` turns it into "downloaded, not loaded yet", and the picker's
       * `bytesOnDevice` reads it as "on this device". It is deliberately NOT `ready: true`: the
       * engine build is a multi-second wait that has not happened, and the router must not pick this
       * brain as one that can answer now.
       *
       * Only when `probeCache` was asked for — see the option, and the megabyte it would otherwise
       * put on every boot.
       */
      if (this.opts.probeCache && (await this.cachedOnDevice())) {
        return {
          ready: false,
          reason: "download",
          detail: `${this.modelId} is on this device. It loads into the GPU with your next message.`,
          progress: { loadedBytes: 0, percent: 100, phase: "paused" },
        };
      }
      return {
        ready: false,
        reason: "download",
        detail: this.progress?.percent === undefined ? `${this.modelId} has not been downloaded to this browser yet.` : `Loading ${this.modelId}…`,
        ...(this.progress ? { progress: this.progress } : {}),
      };
    }
    return { ready: true };
  }

  /** Are this row's weights in web-llm's own Cache Storage? Never a reason to fail a readiness. */
  private async cachedOnDevice(): Promise<boolean> {
    try {
      return await this.cacheProbe(this.modelId, { modelRecords: this.records });
    } catch {
      // A browser with no Cache Storage, a quota error, a library that moved its API: all of them
      // mean "we cannot say", and "we cannot say" is the sentence this method already had.
      return false;
    }
  }

  /**
   * Forget the downloaded weights, the compiled library and the chat config for THIS row.
   *
   * `true` when the library ran and did not throw — it reports nothing about how many entries it
   * removed, so this is "the delete was performed", not "there was something to delete". The engine
   * is unloaded first, because deleting the bytes under a live engine leaves a GPU holding weights
   * whose source is gone and the next `load()` would half-resume from nothing.
   */
  async clearCache(): Promise<boolean> {
    await this.unload();
    try {
      await this.cacheCleaner(this.modelId, { modelRecords: this.records });
      return true;
    } catch {
      return false;
    }
  }

  /** Remember what the engine reported, then hand it to the caller's listener unchanged. */
  private report(report: WebLLMProgress): void {
    const fraction = Number.isFinite(report.progress) ? Math.min(1, Math.max(0, report.progress)) : 0;
    this.progress = { loadedBytes: 0, percent: Math.round(fraction * 100) };
    this.opts.onProgress?.(report);
  }

  /** Download and compile. Safe to call twice: the second caller waits on the first one's promise. */
  async load(): Promise<WebLLMEngineLike> {
    if (this.engine) return this.engine;
    if (!this.hasWebGpu()) {
      throw new ProviderError({
        status: 0,
        code: "unsupported",
        message: "This browser has no WebGPU, so it cannot run a local model.",
        providerId: this.id,
      });
    }
    if (!this.loading) this.loadAbandoned = false;
    this.loading ??= this.createEngine(this.modelId, {
      initProgressCallback: (report) => this.report(report),
      modelRecords: this.records,
    }).then(
      (engine) => {
        this.loading = null;
        if (this.loadAbandoned) {
          // web-llm's engine creation cannot be interrupted; a stop during it means the engine is
          // let go the moment it arrives and the caller hears "stopped".
          void engine.unload?.();
          throw providerErrorFromThrow(this.id, new DOMException("The model load was stopped.", "AbortError"));
        }
        this.engine = engine;
        return engine;
      },
      (err: unknown) => {
        // A failed load must not latch: the person may be offline now and online in a minute.
        this.loading = null;
        throw providerErrorFromThrow(this.id, err);
      },
    );
    return this.loading;
  }

  /** Best effort (contract addition of 2026-09-11): the engine arriving after this is released, not kept. */
  abortLoad(): void {
    if (this.loading) this.loadAbandoned = true;
  }

  async unload(): Promise<void> {
    this.abortLoad();
    await this.engine?.unload?.();
    this.engine = null;
  }

  /**
   * The messages as the engine wants them, with the fallback instruction folded in when needed.
   *
   * `withoutImages` first, and unconditionally: every model in this catalogue is text-only (rule 3),
   * so a picture cannot be sent — but it is named in the text, so the model answers "I cannot see
   * pictures" instead of "I see no image" to a person who is looking at the one they attached.
   */
  private buildMessages(req: ChatRequest, fallback: boolean): Record<string, unknown>[] {
    const messages = withoutImages(req.messages).map((m) => {
      if (m.role === "tool") return { role: "tool", tool_call_id: m.toolCallId ?? "", content: m.content };
      const out: Record<string, unknown> = { role: m.role, content: m.content };
      if (m.role === "assistant" && m.toolCalls?.length) {
        out.tool_calls = m.toolCalls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.arguments ?? {}) } }));
      }
      return out;
    });
    if (!fallback) return messages;
    // Appended to the FIRST system turn rather than pushed as a second one: several of these models
    // only honour one system message, and the identity prompt must stay at the top of it.
    const instruction = fallbackToolPrompt(req.tools ?? [], { schemas: this.fallbackSchemas });
    const first = messages[0];
    if (first && first.role === "system") {
      messages[0] = { ...first, content: `${String(first.content ?? "")}\n\n${instruction}` };
      return messages;
    }
    return [{ role: "system", content: instruction }, ...messages];
  }

  private buildRequest(req: ChatRequest, stream: boolean): { body: Record<string, unknown>; fallback: boolean } {
    const wantsTools = Boolean(req.tools?.length);
    const fallback = wantsTools && this.usesFallbackTools;
    const body: Record<string, unknown> = {
      messages: this.buildMessages(req, fallback),
      stream,
    };
    if (stream) body.stream_options = { include_usage: true };
    if (typeof req.temperature === "number") body.temperature = req.temperature;
    if (typeof req.maxTokens === "number") body.max_tokens = req.maxTokens;
    if (wantsTools && !fallback) {
      body.tools = req.tools?.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
    }
    return { body, fallback };
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    throwIfAborted(this.id, req);
    const engine = await this.load();
    const { body, fallback } = this.buildRequest(req, false);
    let json: unknown;
    try {
      json = await engine.chat.completions.create(body);
    } catch (err) {
      throw providerErrorFromThrow(this.id, err, req.signal);
    }
    const root = asRecord(json);
    const choice = asRecord((root?.choices as unknown[] | undefined)?.[0]);
    const message = asRecord(choice?.message);
    const rawContent = typeof message?.content === "string" ? message.content : "";
    const native = Array.isArray(message?.tool_calls)
      ? (message?.tool_calls as { id?: string; function?: { name?: string; arguments?: string } }[]).map((c, i) => ({
          id: c.id ?? `call_${i}`,
          name: c.function?.name ?? "",
          arguments: parseToolArguments(c.function?.arguments),
        }))
      : [];
    const parsed = fallback ? parseFallbackToolCalls(rawContent) : { text: rawContent, calls: [] as ToolCall[] };
    const toolCalls = native.length ? native : parsed.calls;
    const out: ChatMessage = { role: "assistant", content: parsed.text };
    if (toolCalls.length) out.toolCalls = toolCalls;
    return { message: out, usage: mapUsage(root?.usage), finishReason: mapFinishReason(choice?.finish_reason, toolCalls.length > 0) };
  }

  async *stream(req: ChatRequest): AsyncIterable<ChatChunk> {
    throwIfAborted(this.id, req);
    const engine = await this.load();
    const { body, fallback } = this.buildRequest(req, true);
    let iterable: unknown;
    try {
      iterable = await engine.chat.completions.create(body);
    } catch (err) {
      throw providerErrorFromThrow(this.id, err, req.signal);
    }
    const source = iterable as AsyncIterable<unknown> | undefined;
    if (!source || typeof (source as AsyncIterable<unknown>)[Symbol.asyncIterator] !== "function") {
      throw new ProviderError({ status: 0, code: "server_error", message: "The local engine did not answer with a stream.", providerId: this.id });
    }

    const pending = new Map<number, { id?: string; name: string; args: string }>();
    let content = "";
    let finish: unknown;
    let usage: Usage | undefined;
    try {
      for await (const raw of source) {
        if (req.signal?.aborted) {
          // The engine has no `AbortSignal`; `interruptGenerate` is how it is stopped, and without
          // it the GPU keeps generating into a stream nobody is reading.
          engine.interruptGenerate?.();
          throw providerErrorFromThrow(this.id, new Error("aborted"), req.signal);
        }
        const root = asRecord(raw);
        const chunkUsage = mapUsage(root?.usage);
        if (chunkUsage) usage = chunkUsage;
        const choice = asRecord((root?.choices as unknown[] | undefined)?.[0]);
        if (!choice) continue;
        if (choice.finish_reason) finish = choice.finish_reason;
        const delta = asRecord(choice.delta);
        if (!delta) continue;
        if (typeof delta.content === "string" && delta.content) {
          content += delta.content;
          // On the fallback path the JSON call is streamed as ordinary text; it is emitted anyway
          // rather than buffered, because holding every delta back on the chance that the answer
          // turns out to be a tool call would make an ordinary answer arrive all at once.
          yield { type: "text", delta: delta.content };
        }
        for (const [i, call] of (Array.isArray(delta.tool_calls) ? (delta.tool_calls as { index?: number; id?: string; function?: { name?: string; arguments?: string } }[]) : []).entries()) {
          const index = typeof call.index === "number" ? call.index : i;
          const slot = pending.get(index) ?? { name: "", args: "" };
          if (call.id) slot.id = call.id;
          if (call.function?.name) slot.name += call.function.name;
          if (typeof call.function?.arguments === "string") slot.args += call.function.arguments;
          pending.set(index, slot);
        }
      }
    } catch (err) {
      throw providerErrorFromThrow(this.id, err, req.signal);
    }

    const native: ToolCall[] = [...pending.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([index, slot]) => ({ id: slot.id ?? `call_${index}`, name: slot.name, arguments: parseToolArguments(slot.args) }));
    const parsed = fallback ? parseFallbackToolCalls(content) : { text: content, calls: [] as ToolCall[] };
    const toolCalls = native.length ? native : parsed.calls;
    for (const call of toolCalls) yield { type: "tool_call", call };
    const message: ChatMessage = { role: "assistant", content: parsed.text };
    if (toolCalls.length) message.toolCalls = toolCalls;
    yield { type: "done", response: { message, usage, finishReason: mapFinishReason(finish, toolCalls.length > 0) } };
  }
}
