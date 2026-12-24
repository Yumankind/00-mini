/**
 * THE ONE MODULE THAT NAMES A HOST, and the two offers that hang off it.
 *
 * WHY THE NUMBERS ARE HERE AND NOT IMPORTED FROM THE CATALOGUES. Importing `@00/agent-models` into
 * the loader would drag the WebGPU runtimes into a script whose whole budget is 60 KB —
 * `vite.embed.config.ts` inlines dynamic imports, so even the providers' lazy `import()` of
 * `@mlc-ai/web-llm` and `@mediapipe/tasks-genai` would land in `e.js`. So the rows are stated here
 * and PINNED to the real catalogues by the twin guard in `test/embed/local-ai.test.ts`, which reads
 * `LITERT_CATALOG` and `WEBLLM_CATALOG` in node where importing them costs nothing.
 */

import { deviceMemoryClass, deviceMemoryGb, fitsBudget } from "../../src/lib/device-memory.js";

export const LITERT_MODEL_BASE_URL = "https://dl.0-0.chat/litert";

/** The `@mediapipe/tasks-genai` release whose `wasm/` folder is published on the mirror. */
export const MEDIAPIPE_VERSION = "0.10.29";

/**
 * MediaPipe's own `wasm/` folder, CROSS-ORIGIN on purpose.
 *
 * The PWA copies that folder next to itself and passes a relative path (the provider's default),
 * because it must work on a plane. An embed cannot: it has no origin of its own on the page it
 * runs on, and asking a website owner to host 27 MB of Google's wasm is not a snippet any more.
 * `FilesetResolver.forGenAiTasks()` takes an absolute base happily — it appends the file names and
 * fetches them — and the bucket answers GET from any origin, which is what makes this legal.
 */
export const LITERT_WASM_BASE_URL = `https://dl.0-0.chat/mediapipe/genai/${MEDIAPIPE_VERSION}/wasm`;

/**
 * The LiteRT row this file knows about — NO LONGER THE OFFER (2026-09-12).
 *
 * It was the smallest thing on the mirror that could hold a conversation, and it is hidden in
 * `LITERT_CATALOG` now. Kept, with `LITERT_MODEL_BASE_URL` and `LITERT_WASM_BASE_URL` beside it,
 * because the LiteRT path is still REACHABLE — `pickLocalProvider` takes a caller's own providers —
 * and because those two URLs are the mirror's, which this file is the one place allowed to name.
 */
export const LITERT_EMBED_MODEL_ID = "gemma3-270m-it-q4_0-web";

/** The embed's WebLLM row on a computer: web-llm's own default, and the fallback of the ruling. */
export const WEBLLM_EMBED_MODEL_ID = "Llama-3.2-1B-Instruct-q4f16_1-MLC";

/**
 * The embed's WebLLM row ON A PHONE (2026-09-13). `mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC` under a library
 * compiled with the MLC 0.20.0 toolchain at `context_window_size=4096;prefill_chunk_size=128;
 * max_batch_size=1` — 727 MB of working set against an iPhone's 780 MB budget.
 *
 * IT REPLACED Qwen3 0.6B (`Qwen3-0.6B-q4f16_1-MLC-phone`, 516 MB), which was the offer for exactly a
 * day and is still in `WEBLLM_CATALOG` as the picker's second option. 69 MB more buys a materially
 * better brain, both are far under the line, and a visitor on somebody else's website gets one press
 * and one download — so it should be the better one. The row lives in `WEBLLM_CATALOG`; the twin
 * guard below pins its label and its numbers to that.
 */
export const WEBLLM_PHONE_MODEL_ID = "Qwen3.5-0.8B-q4f16_1-MLC-phone";

/**
 * SPELLED HERE BECAUSE THIS FILE IS THE ONE THAT MAY NAME A HOST, and it is derived rather than
 * typed: `@00/agent-models` has the same constant (`WEBLLM_MODEL_BASE_URL`), but importing it would
 * drag the WebGPU runtimes into a 60 KB loader (see the header). So it is built from the ONE URL this
 * file already spells, and `test/embed/local-ai.test.ts` pins the two against each other in node,
 * where importing the package costs nothing.
 */
export const WEBLLM_MODEL_BASE_URL = `${new URL(LITERT_MODEL_BASE_URL).origin}/webllm`;

export interface LocalAiModelFacts {
  name: string;
  licenseName: string;
  licenseUrl: string;
  useRestrictionsUrl?: string;
}

export interface LocalAiOffer {
  /** Which of the two the router will reach first in this browser. */
  provider: "litert" | "webllm";
  /**
   * THIS DEVICE CANNOT HOLD IT, so the panel shows the reason and no button (2026-09-12).
   *
   * `"ios"` or `"phone"`, matching the PWA's `DeviceGate`, so both surfaces say the same two
   * sentences. Absent on every device the row fits, which is every computer and every roomy Android.
   */
  blocked?: "ios" | "phone";
  modelId: string;
  /** Megabytes over the wire, decimal, rounded up — the number on the button. */
  sizeMb: number;
  /**
   * Megabytes the row COSTS once loaded — the row's `vramMb`, weights plus working buffers plus KV
   * — which is what the memory gate compares against a device's budget. Not the wire size: the
   * phone row downloads 352 MB and costs 516, and a gate on the smaller number let a 384 MB phone
   * start a load it could not finish (found by the merge of the two rounds, 2026-09-12).
   */
  peakMb: number;
  model: LocalAiModelFacts;
  /** Shown above the button when there is something the person should know first. */
  note?: string;
  /**
   * WHAT LOADING IT LEAVES ON THE HOST PAGE, said before the load and not after it.
   *
   * The embed promises not to touch the page it sits on, and it keeps that promise with one
   * exception it does not control: MediaPipe's own loader appends a `<script>` to `document.body`
   * for its wasm glue (QA pass, 2026-09-11 — `genai_wasm_internal.js`, in the host page's main
   * world). A customer running `Content-Security-Policy: script-src 'self'` gets a silent failure,
   * so the owner and the visitor are both told where it comes from BEFORE the button is pressed.
   * Changing MediaPipe's loader is not ours to do; saying so is.
   */
  footprint?: string;
}

/** The mirror's host, read off the one URL that names it — never spelled a second time. */
export const MIRROR_HOST = new URL(LITERT_MODEL_BASE_URL).host;

/** See `LocalAiOffer.footprint`. LiteRT's runtime is MediaPipe's, and MediaPipe loads its own wasm. */
export const MEDIAPIPE_FOOTPRINT_NOTE =
  `It loads Google's MediaPipe runtime from ${MIRROR_HOST}, which adds one script tag to this page. A site with a strict Content-Security-Policy has to allow that host.`;

/**
 * The LiteRT offer: Gemma 3 270m. WITHDRAWN 2026-09-12 — described, not offered.
 *
 * It is no longer in `LOCAL_AI_OFFERS` and `localAiOffer()` never returns it, because the row it
 * names is `hidden` in `LITERT_CATALOG`. It stays declared for the two things that still want it:
 * the twin guard below, which is what would notice the day that row were deleted from the package
 * rather than hidden, and a caller handing `pickLocalProvider` its own LiteRT provider.
 *
 * 250 MB is the mirror's own figure for `gemma3-270m-it-q4_0-web.task` — 249,233,408 bytes in
 * `litert/catalog.json`, the file whose sha256 was checked on the way into the bucket. The licence
 * is the row's (`GEMMA_TERMS` in `@00/agent-models`), and it is named beside the button rather than
 * after the download, because Gemma's terms bind the person who runs the weights.
 */
export const LITERT_OFFER: LocalAiOffer = {
  provider: "litert",
  modelId: LITERT_EMBED_MODEL_ID,
  sizeMb: 250,
  // The LiteRT row's own `vramMb` (Gemma 3 270m: 600). Unused since the phone tier, kept for the twin pin.
  peakMb: 600,
  model: {
    name: "Gemma 3 270m",
    licenseName: "Gemma Terms of Use",
    licenseUrl: "https://ai.google.dev/gemma/terms",
    useRestrictionsUrl: "https://ai.google.dev/gemma/prohibited_use_policy",
  },
  footprint: MEDIAPIPE_FOOTPRINT_NOTE,
};

/**
 * THE OFFER (2026-09-12): Llama 3.2 1B over web-llm, on every browser.
 *
 * It was the fallback for a browser LiteRT could not serve, and it is the whole offer now that the
 * Gemma 3 row above is hidden. It is a good row to have inherited the job: `WEBLLM_CATALOG` gives it
 * `hosts: ["browser-desktop", "browser-phone"]`, it is `WEBLLM_DEFAULT_MODEL_ID` — the same brain the
 * PWA's router falls through to — and its licence links without a use-restrictions page, so the
 * consent line beside the button is one link rather than three.
 *
 * 879 is `vramMb` of the row in `WEBLLM_CATALOG` — and it is a DIFFERENT QUANTITY from the 250
 * above, which is bytes over the wire. web-llm's manifest publishes `vram_required_MB` and no
 * download size at all, so this is the only number that exists; for a q4f16 1B the weights and the
 * working set are within rounding of each other, and an honest approximation beats no number on a
 * button that starts a download. The twin guard pins it to the catalogue so it cannot drift.
 */
export const WEBLLM_OFFER: LocalAiOffer = {
  provider: "webllm",
  modelId: WEBLLM_EMBED_MODEL_ID,
  sizeMb: 879,
  peakMb: 879,
  model: {
    name: "Llama 3.2 1B",
    licenseName: "Llama 3.2 Community License",
    licenseUrl: "https://www.llama.com/llama3_2/license/",
  },
};

/**
 * THE PHONE'S OFFER (2026-09-13). Qwen3.5 0.8B under a library compiled for a phone, 448 MB over
 * the wire.
 *
 * WHY A PHONE NEEDED ITS OWN ROW. The offer above is 879 MB, which on an iPhone is a coin toss: a
 * Safari tab there is killed somewhere between 1.1 and 1.6 GB, nothing in a page can ask how much is
 * left, and a visitor on somebody else's website is the last person who should be finding that out.
 * This row's arithmetic is 404 MB of parameters + 130 MB of working buffers + 192 MB of KV at a
 * 4,096 window = 727 MB, which is under the line with 53 MB to spare.
 *
 * THE WINDOW WAS 1,024 FOR HALF A DAY AND THE PEAK WAS 585. It was widened the same evening because
 * a 1,024-token window cannot hold one turn of the app that sits behind this loader — the system
 * prompt, the tool list and the message come to ~1,640 tokens — and a brain that loads and refuses
 * every turn is not an offer. The 142 MB is what the fix cost; `peakMb` below is the number it left.
 *
 * AND THE NUMBER ON THE BUTTON IS THE DOWNLOAD, not the VRAM — a first for this file when the row
 * before it took the job. The desktop offer above has to quote `vramMb` because web-llm publishes no
 * download size for its own models; this row's bytes are OURS, published by
 * `scripts/publish-webllm-models.sh` and listed in `webllm/catalog.json`, so the honest number
 * exists: 447,008,243 bytes, 448 MB decimal. The twin guard pins it under the row's `vramMb`, which
 * is the invariant that would catch a paste of the wrong one.
 */
export const WEBLLM_PHONE_OFFER: LocalAiOffer = {
  provider: "webllm",
  modelId: WEBLLM_PHONE_MODEL_ID,
  sizeMb: 448,
  peakMb: 727,
  model: {
    name: "Qwen3.5 0.8B (phone)",
    licenseName: "Apache License 2.0",
    licenseUrl: "https://www.apache.org/licenses/LICENSE-2.0",
  },
};

/** What the embed offers: the phone's row and the computer's. The walk still takes one of them. */
export const LOCAL_AI_OFFERS: readonly LocalAiOffer[] = [WEBLLM_OFFER, WEBLLM_PHONE_OFFER];

/** What a browser without WebGPU is told, before it is shown the fallback's facts. */
export const NO_WEBGPU_NOTE =
  "This browser has no WebGPU, so a local model may not run here at all — it is worth a try only on a recent Chrome, Edge or Safari.";

interface GpuNavigator {
  gpu?: unknown;
  /** `navigator.userAgentData.mobile`, where the browser has it. Chrome and Edge do; Safari does not. */
  userAgentData?: { mobile?: boolean };
}

/** The free probe. Injectable so a node test can be both browsers without a DOM. */
export function hasWebGpu(nav: GpuNavigator | undefined = (globalThis as { navigator?: GpuNavigator }).navigator): boolean {
  return Boolean(nav?.gpu);
}

/**
 * Is this a phone? The same test the PWA's picker makes: `navigator.userAgentData.mobile` where it exists, and the
 * viewport width otherwise — which is the honest fallback, because Safari on iOS ships no
 * `userAgentData` at all and Safari on iOS is the browser this whole tier is about.
 *
 * NOT IMPORTED FROM THE PWA, for the reason the header gives about `@00/agent-models`: this file's
 * budget is a 60 KB loader, and `lib/litert-catalog.ts` reaches the settings database and the mirror
 * catalogue behind it. Eleven lines copied deliberately beat a chunk nobody wanted.
 */
export function isPhone(
  nav: GpuNavigator | undefined = (globalThis as { navigator?: GpuNavigator }).navigator,
  width: number = (globalThis as { innerWidth?: number }).innerWidth ?? 1024,
): boolean {
  const mobile = nav?.userAgentData?.mobile;
  return typeof mobile === "boolean" ? mobile : width < 768;
}

/**
 * The offer this browser will actually be able to take.
 *
 * TWO ROWS, THREE ANSWERS (2026-09-13). A phone is offered Qwen3.5 0.8B under the library compiled
 * for it — 448 MB, and an arithmetic that lands 195 MB under an iPhone's budget. A computer is
 * offered Llama 3.2 1B, which is the better brain and has the room. And a browser with no WebGPU
 * gets whichever of the two its
 * device would have had, with `NO_WEBGPU_NOTE` above it: the offer is never withheld, because a
 * person who wants to try should be allowed to and the load path answers cleanly when it cannot.
 */
export function localAiOffer(
  nav?: GpuNavigator | undefined,
  view?: { navigator?: Record<string, unknown>; innerWidth?: number },
): LocalAiOffer {
  // WHICH ROW, THEN WHETHER IT FITS (2026-09-12, two rounds merged). A phone — by memory class or by
  // width — is offered the phone row (Qwen3.5 0.8B on the library compiled for it, ~585 MB); a desktop the
  // standard one. THEN the memory gate: a device that cannot hold that row is not shown a WebGPU
  // warning about a download it will never be offered. `sizeMb` is the row's `vramMb`, the peak a
  // web-llm row costs — the same reading `peakMemoryMb` takes for a LiteRT or web-llm row.
  const where = (view ?? (nav ? { navigator: nav as Record<string, unknown> } : undefined)) as never;
  const cls = deviceMemoryClass(where);
  const offer = cls !== "desktop" || isPhone(nav, view?.innerWidth) ? WEBLLM_PHONE_OFFER : WEBLLM_OFFER;
  if (!fitsBudget(offer.peakMb, cls, deviceMemoryGb(where))) {
    return { ...offer, blocked: cls === "phone-ios" ? "ios" : "phone" };
  }
  // `undefined` falls through to each probe's own default, which is the real `navigator`/`innerWidth`.
  return hasWebGpu(nav) ? offer : { ...offer, note: NO_WEBGPU_NOTE };
}
