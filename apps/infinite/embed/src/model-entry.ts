/**
 * The local model, in its OWN module — never in the loader.
 *
 * WHY it is a separate file: `@00/agent-models`' two local providers pull `@mlc-ai/web-llm`
 * (2.1 MB gzipped) and `@mediapipe/tasks-genai` in behind them, and `vite.embed.config.ts` inlines
 * dynamic imports, so an import of the package from the loader would land the whole of both
 * runtimes in `e.js`. The loader's budget is 60 KB and level 0 must work with NO model at
 * all. So `e.js` never imports this; the "Load local AI" button does, at the moment the
 * visitor asks for it, and a site that is never asked never fetches a byte of it.
 *
 * WHAT IT DOES BEYOND RE-EXPORTING. It builds the embed's local provider — WebLLM's Llama 3.2 1B,
 * the only row the embed offers since the Gemma 3 rows were hidden on 2026-09-12 — walks it, and
 * hands back the first one that actually comes up together with the offer row that describes it, so
 * the panel can correct its own label when what loaded is not what the button promised. The WALK is
 * kept whole rather than collapsed to one call: a caller may pass `providers` (the PWA, a test, a
 * deploy that wants LiteRT back), and the fallthrough is what makes that list mean anything.
 */

import { WebLLMProvider, localProviders, type LocalProvider, type ModelProvider } from "@00/agent-models";
import { localAiOffer, WEBLLM_MODEL_BASE_URL, type LocalAiOffer } from "./local-ai.js";

export { LITERT_CATALOG, LiteRtProvider, WEBLLM_CATALOG, WEBLLM_DEFAULT_MODEL_ID, WebLLMProvider, litertCatalogFor, localProviders, webllmCatalogFor } from "@00/agent-models";

/** A line for the button, composed from whichever progress shape the provider emits. */
/** One progress report: the provider's sentence, and how far along it is (0..1) when the provider says. */
export type LocalProgress = (line: string, part?: number) => void;

export interface LocalPick {
  provider: ModelProvider;
  /** The provider's own id: `local-litert` or `local`. */
  providerId: string;
  /** The row that describes what was actually downloaded, for the panel's label. */
  offer: LocalAiOffer;
}

export interface PickOptions {
  onProgress?: LocalProgress;
  modelBaseUrl?: string;
  wasmBaseUrl?: string;
  /** Injected by a test, so the pick can be walked without WebGPU or a network. */
  providers?: { provider: LocalProvider; offer: LocalAiOffer }[];
}

/**
 * The two progress shapes, flattened to one line.
 *
 * web-llm reports `{ progress, timeElapsed, text }`; LiteRT reports
 * `{ progress, loadedBytes, totalBytes, text }` — and a `progress` field is being added to
 * `readiness()` upstream while this is written, so nothing here may assume a field exists. Read
 * defensively, prefer the sentence the provider composed, fall back to a percentage, and never
 * throw inside a progress callback.
 */
export function progressLine(report: unknown): string {
  const r = (report ?? {}) as { text?: unknown; progress?: unknown; loadedBytes?: unknown; totalBytes?: unknown };
  if (typeof r.text === "string" && r.text) return r.text;
  if (typeof r.progress === "number" && Number.isFinite(r.progress)) return `${Math.round(r.progress * 100)}%`;
  if (typeof r.loadedBytes === "number" && Number.isFinite(r.loadedBytes)) return `${Math.round(r.loadedBytes / 1e6)} MB`;
  return "Loading…";
}

/**
 * How far along, 0..1, when the report says: web-llm's `progress`, else LiteRT's bytes. Undefined when it
 * does not, so the panel keeps the bar where it was rather than dropping it to zero on a sentence.
 */
export function progressPart(report: unknown): number | undefined {
  const r = (report ?? {}) as { progress?: unknown; loadedBytes?: unknown; totalBytes?: unknown };
  const part =
    typeof r.progress === "number"
      ? r.progress
      : typeof r.loadedBytes === "number" && typeof r.totalBytes === "number" && r.totalBytes > 0
        ? r.loadedBytes / r.totalBytes
        : NaN;
  return Number.isFinite(part) ? Math.min(1, Math.max(0, part)) : undefined;
}

/** True when the provider itself says this browser cannot run it at all. */
function isUnsupported(readiness: unknown): boolean {
  const r = (readiness ?? {}) as { ready?: unknown; reason?: unknown };
  return r.ready !== true && r.reason === "unsupported";
}

/** `load()` is additive to the frozen `ModelProvider`; both local ones have it, a fake may not. */
async function loadIfPossible(provider: LocalProvider): Promise<void> {
  const loader = (provider as { load?: () => Promise<unknown> }).load;
  if (typeof loader === "function") await loader.call(provider);
}

/**
 * Build the pair, walk it, return the first that comes up. `null` when neither can run.
 *
 * TWO REASONS THE WALK IS NOT JUST A READINESS CHECK. `readiness()` on the local providers gates on
 * the same thing — `navigator.gpu` — so on the machines a fallback exists for it answers the same for
 * all of them, and a readiness-only walk would never reach the second. The differences show up at
 * LOAD: a cross-origin wasm fileset, the GPU delegate refusing a `.task`, an asset the mirror does
 * not hold. So a failed `load()` also walks on, exactly as `ModelRouter` walks on a switchable error,
 * and only the last failure is reported to the person.
 */
export async function pickLocalProvider(options: PickOptions = {}): Promise<LocalPick | null> {
  const onProgress = options.onProgress;
  const report = (r: unknown): void => {
    try {
      onProgress?.(progressLine(r), progressPart(r));
    } catch {
      /* a UI that throws in a progress callback must not abort a download */
    }
  };

  const candidates =
    options.providers ??
    (() => {
      // ONE PROVIDER, SINCE 2026-09-12. The embed used to build a LiteRT provider for Gemma 3 270m
      // and put it in front; that row is `hidden` in `LITERT_CATALOG` now ("hide gemma 3 brain
      // options, they are not good enough"), and a walk whose first step is a withdrawn model is a
      // walk that downloads it. `localProviders()` still owns the ORDER — the PWA has three local
      // providers and this is the one place a caller could get it wrong by listing them itself — so
      // the pair simply became a single entry rather than a hand-written array.
      //
      // AND WHICH ROW IT IS, ASKED RATHER THAN NAMED (2026-09-12). `localAiOffer()` makes the same
      // decision the button's label already made — Qwen3 0.6B under the low-memory library on a
      // phone, Llama 3.2 1B on a computer — so the model that loads is the model the person was
      // shown the size of. Naming `WEBLLM_EMBED_MODEL_ID` here again is exactly how those two drift.
      const offer = localAiOffer();
      const webllm = new WebLLMProvider({
        modelId: offer.modelId,
        onProgress: report,
        // The mirror, from the one module in `embed/src/**` allowed to name a host. It is also the
        // package's own default; passing it means a mirror move in local-ai.ts moves the embed too.
        modelBaseUrl: WEBLLM_MODEL_BASE_URL,
      });
      const ordered = localProviders({ webllm });
      const offers = new Map<LocalProvider, LocalAiOffer>([[webllm, offer]]);
      return ordered.map((provider) => ({ provider, offer: offers.get(provider)! }));
    })();

  let lastError: unknown;
  for (const { provider, offer } of candidates) {
    const readiness = await provider.readiness().catch((err: unknown) => {
      lastError = err;
      return { ready: false as const, reason: "unsupported" as const };
    });
    if (isUnsupported(readiness)) continue;
    try {
      await loadIfPossible(provider);
      return { provider, providerId: provider.id, offer };
    } catch (err) {
      lastError = err;
    }
  }
  if (lastError && onProgress) report({ text: `The local model did not start (${String(lastError)}).` });
  return null;
}
