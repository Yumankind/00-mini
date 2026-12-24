/**
 * THE NAMED BRAINS — factories, not classes, because the difference between them is a base URL.
 *
 * NO CATALOG IS HARDCODED HERE. The house rule is that the platform ships mechanisms and the
 * vocabulary is configuration, so a catalog is a parameter: Overblast's models come from the mint
 * call's own `models` / `defaultModel` fields, OpenRouter's from its
 * live list, and a custom host's from whatever the person points it at. A default list baked in
 * here would be a list that is wrong the week after it is written.
 *
 * WHICH CLASS THESE ARE, given that. Every `ModelInfo` row a
 * caller passes carries its own `class`; a caller who passes NO rows leaves `models()` empty, and
 * `providerClasses()` in router.ts reads that as `strong`. That is the right reading precisely here:
 * the factories in this file are the cloud brains, and a cloud brain is the strong one.
 */

import { AnthropicProvider } from "./anthropic.js";
import type { AnthropicProviderOptions } from "./anthropic.js";
import { OpenAICompatibleProvider } from "./openai-compatible.js";
import type { FetchLike } from "./openai-compatible.js";
import type { ModelInfo, ModelProvider } from "./types.js";

export interface OverblastProviderOptions {
  /** The OpenAI-compatible base, INCLUDING `/v1` — `https://<worker>/ai/v1`. */
  baseUrl: string;
  /** The device token, `sk-obd-<keyId>.<secret>`, minted per browser and revocable per browser. */
  token?: string;
  catalog: ModelInfo[];
  defaultModel?: string;
  fetch?: FetchLike;
  id?: string;
  /**
   * The AI MODEL REGION this agent is pinned to: `eu` or `us` sends `X-Region: <region>` on every request, and absent (global) sends
   * NO header at all. The proxy answers a pinned call from that region or refuses it by name
   * (`model_not_in_region`, `region_unavailable`, …, read in `errors.ts`); it is never retried unpinned,
   * and nothing here falls back to global.
   */
  region?: "eu" | "us";
}

/**
 * The Overblast credits brain.
 *
 * The bearer is a DEVICE token, never the container secret and never a platform key: one browser is
 * one revocable credential, exactly as one laptop is. A 402 from this base carries
 * `insufficient_credits` and the relative `topUp` paths, which `errors.ts` turns into the typed
 * refusal the router falls through on and the UI draws a button from.
 */
export function overblastProvider(options: OverblastProviderOptions): OpenAICompatibleProvider {
  return new OpenAICompatibleProvider({
    id: options.id ?? "overblast",
    baseUrl: options.baseUrl,
    apiKey: options.token,
    catalog: options.catalog,
    // The mint call returns the list strongest-first and its default is always `models[0]`, so the
    // same rule is kept here rather than inventing a second one.
    defaultModel: options.defaultModel ?? options.catalog[0]?.id ?? "",
    fetch: options.fetch,
    ...(options.region === "eu" || options.region === "us" ? { headers: { [MODEL_REGION_HEADER]: options.region } } : {}),
  });
}

/** The header the proxy reads, spelled once for this package (@00/shared `MODEL_REGION_HEADER`). */
export const MODEL_REGION_HEADER = "X-Region";

export type ByokVendor = "openai" | "anthropic" | "openrouter" | "custom";

export interface ByokProviderOptions {
  vendor: ByokVendor;
  apiKey: string;
  baseUrl?: string;
  catalog?: ModelInfo[];
  defaultModel?: string;
  headers?: Record<string, string>;
  fetch?: FetchLike;
  id?: string;
  /** Anthropic only: the `max_tokens` every request carries when the caller names none. */
  maxTokens?: number;
}

/** The vendor bases, with their version segment, since `/chat/completions` is appended to them. */
export const BYOK_BASE_URLS: Record<Exclude<ByokVendor, "custom">, string> = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
};

/**
 * The person's own key, in the person's own browser.
 *
 * OpenRouter gets `usage: { include: true }` in the body: without it the answer carries token counts
 * but no `cost`, and a session that cannot price itself cannot show a person what they are spending.
 * Its dollars become `Usage.costCents` in `openai-compatible.ts`, once, in one place.
 *
 */
export function byokProvider(options: ByokProviderOptions): ModelProvider {
  const catalog = options.catalog ?? [];
  const id = options.id ?? `byok:${options.vendor}`;
  if (options.vendor === "anthropic") {
    const anthropic: AnthropicProviderOptions = {
      id,
      apiKey: options.apiKey,
      baseUrl: options.baseUrl,
      headers: options.headers,
      fetch: options.fetch,
      catalog,
      defaultModel: options.defaultModel ?? catalog[0]?.id ?? "",
      maxTokens: options.maxTokens,
    };
    return new AnthropicProvider(anthropic);
  }
  const baseUrl = options.baseUrl ?? (options.vendor === "custom" ? "" : BYOK_BASE_URLS[options.vendor]);
  if (!baseUrl) throw new Error("A custom BYOK provider needs a baseUrl — the OpenAI-compatible base, including /v1.");
  return new OpenAICompatibleProvider({
    id,
    baseUrl,
    apiKey: options.apiKey,
    headers: options.headers,
    fetch: options.fetch,
    catalog,
    defaultModel: options.defaultModel ?? catalog[0]?.id ?? "",
    extraBody: options.vendor === "openrouter" ? { usage: { include: true } } : undefined,
  });
}
