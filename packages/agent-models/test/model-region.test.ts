/**
 * THE AI MODEL REGION on the Overblast credits brain.
 *
 * Pinned: `eu`/`us` sends `X-Region` on every request and global sends no header at all; only the
 * Overblast brain carries it (a BYOK key talks to its vendor directly); the proxy's four refusals are
 * named, worded, and never switched to another brain (a pinned call is answered in-region or refused).
 */
import { describe, expect, it } from "vitest";
import { MODEL_REGION_HEADER as SHARED_HEADER } from "@00/shared";
import { REGION_REFUSAL_CODES, isRegionRefusal, isSwitchable, regionRefusalOf } from "../src/errors.js";
import { MODEL_REGION_HEADER, byokProvider, overblastProvider } from "../src/providers.js";
import type { ModelInfo } from "../src/types.js";
import { jsonResponse, recordingFetch } from "./helpers.js";

const CATALOG: ModelInfo[] = [{ id: "anthropic/claude-opus-5", label: "Opus 5", class: "strong", local: false, supportsTools: true }];
const OK = { choices: [{ message: { content: "hi" }, finish_reason: "stop" }] };

const headersOf = (init?: RequestInit) => (init?.headers ?? {}) as Record<string, string>;

describe("the region header", () => {
  it("is the shared spelling", () => {
    expect(MODEL_REGION_HEADER).toBe(SHARED_HEADER);
  });

  it("is sent on every Overblast request when a region is set", async () => {
    for (const region of ["eu", "us"] as const) {
      const { fetch, calls } = recordingFetch([jsonResponse(OK)]);
      const p = overblastProvider({ baseUrl: "https://w.example/ai/v1", token: "sk-obd-a.b", catalog: CATALOG, fetch, region });
      await p.chat({ messages: [{ role: "user", content: "hi" }] });
      expect(headersOf(calls[0]?.init)["X-Region"]).toBe(region);
    }
  });

  it("is absent for global: no header at all, never `global`", async () => {
    const { fetch, calls } = recordingFetch([jsonResponse(OK)]);
    const p = overblastProvider({ baseUrl: "https://w.example/ai/v1", token: "sk-obd-a.b", catalog: CATALOG, fetch });
    await p.chat({ messages: [{ role: "user", content: "hi" }] });
    expect(Object.keys(headersOf(calls[0]?.init))).not.toContain("X-Region");
  });

  it("never rides a BYOK brain", async () => {
    const { fetch, calls } = recordingFetch([jsonResponse(OK)]);
    const p = byokProvider({ vendor: "openai", apiKey: "sk-x", catalog: CATALOG, fetch });
    await p.chat({ messages: [{ role: "user", content: "hi" }] });
    expect(Object.keys(headersOf(calls[0]?.init))).not.toContain("X-Region");
  });
});

describe("the proxy's region refusals", () => {
  it("names model_not_in_region with the platform's sentence, and is not switchable", async () => {
    const { fetch } = recordingFetch([
      jsonResponse({ error: "anthropic/claude-opus-5 is not available in the EU region", code: "model_not_in_region", region: "eu", model: "anthropic/claude-opus-5" }, { status: 400 }),
    ]);
    const p = overblastProvider({ baseUrl: "https://w.example/ai/v1", token: "sk-obd-a.b", catalog: CATALOG, fetch, region: "eu" });
    const err = await p.chat({ messages: [{ role: "user", content: "hi" }] }).catch((e: unknown) => e);
    expect(isRegionRefusal(err)).toBe(true);
    expect(isSwitchable(err)).toBe(false);
    expect((err as Error).message).toBe("anthropic/claude-opus-5 is not available in the EU region (model_not_in_region)");
  });

  it("says region_unavailable in our words when the platform sent none, and never switches on the 503", async () => {
    const { fetch } = recordingFetch([jsonResponse({ code: "region_unavailable", region: "eu" }, { status: 503 })]);
    const p = overblastProvider({ baseUrl: "https://w.example/ai/v1", token: "sk-obd-a.b", catalog: CATALOG, fetch, region: "eu" });
    const err = await p.chat({ messages: [{ role: "user", content: "hi" }] }).catch((e: unknown) => e);
    expect(isRegionRefusal(err)).toBe(true);
    expect(isSwitchable(err)).toBe(false);
    expect((err as Error).message).toMatch(/^In-region routing is not enabled for this account yet.*\(region_unavailable\)$/);
  });

  it("reads the older spelling and the error-as-code shape", () => {
    expect(regionRefusalOf({ error: "invalid_region", message: "region must be eu or us" })).toEqual({ code: "invalid_region", message: "region must be eu or us" });
    expect(regionRefusalOf({ error: "unknown_region" })?.code).toBe("invalid_region");
    expect(regionRefusalOf({ error: "insufficient_credits" })).toBeUndefined();
    expect(REGION_REFUSAL_CODES).toEqual(["model_not_in_region", "invalid_region", "region_unavailable", "region_not_supported"]);
  });
});
