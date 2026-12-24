/**
 * WHAT A BRAIN TILE SAYS:
 *
 *   *"in the model picker, show the selected model inside the brain option tiles, and we click on
 *   them to see them all (local AI, overblast brains, sponsored tokens, etc)"*
 *
 *   *"also, on the settings, we should see the selected model in the brain tiles, and when we click
 *   we see all options to select, with prices; in overblast show also current credits and a way to
 *   top up overblast credits (or open the webconsole with all overblast options)"*
 *
 * Two altitudes. The pure naming rule (`lib/brain-tile.ts`) with fixtures and no browser at all, and
 * then the two components that draw tiles — the composer's picker and Settings — rendered through
 * `vue/server-renderer`, because "which model does the tile show" is a question about MARKUP and a
 * test that read the file as text would pass on a tile that never mounts.
 *
 * The stale vault under these same rows is `vault-brain-rows.test.ts`; the fake agent both files
 * drive is `brain-helpers.ts`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSSRApp, shallowRef } from "vue";
import { renderToString } from "vue/server-renderer";
import { contextLine, tileModelLine } from "../src/lib/brain-tile.js";
import { CID, OPUS, WORKER, fake, installLocalStorage, resetFake } from "./brain-helpers.js";

// ── The pure rule: what one tile names ────────────────────────────────────────────────────────────

describe("the model a tile names, per brain", () => {
  it("names the local row, the workspace's model, the vendor with its model id and the far agent", () => {
    expect(tileModelLine("local", { localModel: "Granite 4.0 1B · tools (ONNX)" })).toBe("Granite 4.0 1B");
    expect(tileModelLine("overblast", { overblastModel: OPUS, overblastModelName: "Claude Opus 5" })).toBe("Claude Opus 5");
    // And what the workspace holds beside it, when a wallet has been read (2026-09-18): "which
    // brain answers" and "can it still pay" are the two questions a picker is opened with.
    expect(
      tileModelLine("overblast", { overblastModel: OPUS, overblastModelName: "Claude Opus 5", overblastCredits: "$12.50" }),
    ).toBe("Claude Opus 5 · $12.50");
    expect(tileModelLine("overblast", { overblastCredits: "$12.50" })).toBeNull();
    // No catalogue yet: the id is the honest name, never a blank tile.
    expect(tileModelLine("overblast", { overblastModel: OPUS })).toBe(OPUS);
    expect(tileModelLine("byok", { byokVendor: "anthropic", byokModel: "claude-opus-4" })).toBe("Claude · claude-opus-4");
    expect(tileModelLine("byok", { byokVendor: "openai" })).toBe("OpenAI");
    expect(tileModelLine("remote", { macMachine: "Sam's Mac", macAgent: "Zero" })).toBe("Zero · Sam's Mac");
    expect(tileModelLine("remote", { macAgent: "Zero" })).toBe("Zero");
  });

  it("says nothing at all where nothing is known, rather than inventing a model", () => {
    // The sponsored pool publishes no model to this browser today (`buildProviders` hands that peer an
    // empty catalogue), so the tile shows its status line and no second line.
    expect(tileModelLine("sponsored", {})).toBeNull();
    expect(tileModelLine("local", {})).toBeNull();
    expect(tileModelLine("overblast", {})).toBeNull();
    expect(tileModelLine("byok", {})).toBeNull();
    expect(tileModelLine("remote", {})).toBeNull();
    // A pool that ever does report one is drawn like any other chosen model.
    expect(tileModelLine("sponsored", { sponsoredModel: "llama-3.3-70b" })).toBe("llama-3.3-70b");
  });

  it("writes a context window in the catalogue's own numbers, and nothing for a row without one", () => {
    expect(contextLine(200_000)).toBe("200K context");
    expect(contextLine(1_048_576)).toBe("1M context");
    expect(contextLine(8192)).toBe("8K context");
    expect(contextLine(900)).toBe("900 context");
    expect(contextLine(undefined)).toBeNull();
    expect(contextLine(0)).toBeNull();
  });
});

// ── The two components over the stores ────────────────────────────────────────────────────────────

vi.mock("../src/state/agent.js", () => ({ agent: shallowRef(fake), profile: shallowRef(fake.profile) }));
installLocalStorage();

const { askForBrainCard, refreshBrains, resetConnections } = await import("../src/state/connections.js");
const { refreshVault, resetVaultState } = await import("../src/state/vault.js");
const { loadLocalRows, resetLocalModels } = await import("../src/state/local-models.js");
const { openChip, resetModelChoice } = await import("../src/state/model-choice.js");
const { loadCloudModels, refreshFacts, resetActivateBrain } = await import("../src/state/activate-brain.js");
const { openBrainTile, resetBrainTiles } = await import("../src/state/brain-tiles.js");
const ModelPicker = (await import("../src/components/ModelPicker.vue")).default;
const BrainCards = (await import("../src/components/BrainCards.vue")).default;

async function render(component: unknown): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(component as any));
}

const MODELS = [
  { id: OPUS, name: "Claude Opus 5", context_length: 200_000, pricing: { prompt: "0.000015", completion: "0.000075" } },
  { id: "openai/gpt-6", name: "GPT-6" },
];

function catalogue(rows: unknown[] = MODELS) {
  return vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ models: rows }), text: async () => "" })) as unknown as typeof globalThis.fetch;
}

/**
 * A worker that answers the reads the Overblast card makes, keyed on the path.
 *
 * The smallest table that puts a workspace, a balance and a pack on the card:
 * `test/activate-brain.test.ts` owns the contract call for call, and this only needs the card to have
 * something true to draw.
 */
function workspaceServer(): typeof globalThis.fetch {
  const routes: Record<string, unknown> = {
    "GET /openrouter-proxy/models": { models: MODELS },
    "POST /auth/access-token": { token: "jwt", expiresIn: 3600 },
    "POST /v1/session-token": { token: "session-jwt", expiresAt: Math.floor(Date.now() / 1000) + 3600 },
    "GET /api/account/workspaces": { workspaces: [{ id: CID, name: "My agents", role: "owner", status: "active" }] },
    [`GET /api/computers/${CID}/ai-credits`]: {
      computerId: CID,
      aiCreditsBalanceCents: { workspace: 250, account: 1000, total: 1250 },
      aiCreditPacks: [{ pack: "small", priceCents: 2000, currency: "usd" }],
      currency: "usd",
    },
    [`GET /api/computers/${CID}/compute-usage`]: { plan: "overblast", creditsIncludedCents: 1000, creditsRemainingCents: 640 },
    "GET /v1/addons/allowance": { features: [] },
  };
  return vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${(init?.method ?? "GET").toUpperCase()} ${new URL(url).pathname}`;
    const body = routes[key];
    return {
      ok: body !== undefined,
      status: body === undefined ? 404 : 200,
      json: async () => body ?? {},
      text: async () => JSON.stringify(body ?? { error: `no route for ${key}` }),
    };
  }) as unknown as typeof globalThis.fetch;
}

/** A browser whose Overblast brain is connected and whose vault is open. */
async function connected(over: Record<string, unknown> = {}): Promise<void> {
  fake.settingsValue = { selected: "auto", overblast: { baseUrl: `${WORKER}/ai/v1`, model: OPUS }, ...over };
  fake.sealed.set("overblast.deviceToken", "sk-obd-abcdefghijklmnop");
  fake.vault.unlocked = true;
  await refreshVault();
  await refreshBrains();
}

beforeEach(() => {
  resetConnections();
  resetVaultState();
  resetLocalModels();
  resetModelChoice();
  resetActivateBrain();
  resetBrainTiles();
  resetFake();
});

// ── The composer's tiles ──────────────────────────────────────────────────────────────────────────

describe("the picker's brain tiles", () => {
  it("names the model each brain is set to, inside its own tile", async () => {
    await connected({ byok: { vendor: "anthropic", model: "claude-opus-4" } });
    vi.stubGlobal("fetch", catalogue());
    await loadCloudModels(WORKER);
    openChip();
    await loadLocalRows();
    const html = await render(ModelPicker);
    // The local tile names the row this device is set to, the cloud tile the catalogue's own name for
    // the model the workspace runs, and the key tile the vendor with the model id it was given.
    expect(html).toContain("Granite 4.0 1B");
    expect(html).toContain("Claude Opus 5");
    expect(html).toContain("Claude · claude-opus-4");
    vi.unstubAllGlobals();
  });

  /**
   * THE CREDITS, IN THE COMPOSER, the same figure the Settings card prints,
   * from the same formatted value, so the two cannot disagree by a rounding. It is drawn only once
   * something has read a wallet: the picker itself never asks, because a first paint must not wait
   * on a request, and an Overblast answer refreshes it (`state/activate-brain.ts`).
   */
  it("names the workspace's credits beside the model, once a wallet has been read", async () => {
    fake.sealed.set("overblast.session", "obs_test");
    await connected();
    vi.stubGlobal("fetch", workspaceServer());
    await loadCloudModels(WORKER);
    const shut = await render(ModelPicker);
    expect(shut).toContain("Claude Opus 5");
    expect(shut).not.toContain("$12.50");

    await refreshFacts();
    const html = await render(ModelPicker);
    expect(html).toContain("Claude Opus 5 · $12.50");
    vi.unstubAllGlobals();
  });

  it("expands one tile in place, with that brain's whole list and the prices the catalogue gave", async () => {
    await connected({ selected: "overblast" });
    vi.stubGlobal("fetch", catalogue());
    await loadCloudModels(WORKER);
    openBrainTile("overblast");
    const html = await render(ModelPicker);
    expect(html).toContain("GPT-6");
    expect(html).toContain("200K context");
    expect(html).toContain("per million tokens");
    vi.unstubAllGlobals();
  });

  it("puts the local rows inside the local tile, and only when it is open", async () => {
    await refreshBrains();
    openChip();
    await loadLocalRows();
    const shut = await render(ModelPicker);
    expect(shut).not.toContain("Granite 4.0 350M · tools (ONNX)");
    openBrainTile("local");
    const open = await render(ModelPicker);
    expect(open).toContain("Granite 4.0 350M · tools (ONNX)");
    // Free, and how big the download is: the two facts a local row is chosen on.
    expect(open).toContain("free");
  });

  it("offers the setup door inside the tile rather than sending anybody to Settings", async () => {
    await refreshBrains();
    openBrainTile("byok");
    const html = await render(ModelPicker);
    // The BYOK card's own form, shared rather than copied: the vendor list and the key box.
    expect(html).toContain("OpenRouter");
    expect(html).toContain('placeholder="API key"');
  });

  it("keeps Speed, Balanced and Quality above the tiles, untouched", async () => {
    await refreshBrains();
    openChip();
    await loadLocalRows();
    const html = await render(ModelPicker);
    expect(html).toContain("Speed");
    expect(html).toContain("Balanced");
    expect(html).toContain("Quality");
  });
});

// ── Settings ──────────────────────────────────────────────────────────────────────────────────────

describe("the Settings brain cards", () => {
  it("names the selected model on the collapsed header of every card", async () => {
    await connected({ byok: { vendor: "openai", model: "gpt-5-mini" } });
    vi.stubGlobal("fetch", catalogue());
    await loadCloudModels(WORKER);
    const html = await render(BrainCards);
    expect(html).toContain("Claude Opus 5");
    expect(html).toContain("OpenAI · gpt-5-mini");
    vi.unstubAllGlobals();
  });

  it("lists the catalogue with its prices, the credits, a top-up and the console, on the Overblast card", async () => {
    // A browser that is signed in: the session is sealed where `state/overblast-account.ts` keeps it,
    // so the wallet, the packs and the workspace id are READ rather than assumed.
    fake.sealed.set("overblast.session", "obs_test");
    await connected({ selected: "overblast" });
    vi.stubGlobal("fetch", workspaceServer());
    await loadCloudModels(WORKER);
    await refreshFacts();
    askForBrainCard("overblast");
    const html = await render(BrainCards);
    // The list, not a select of names: the prices are the reason it is a list.
    expect(html).toContain("GPT-6");
    expect(html).toContain("per million tokens");
    // What the workspace holds, and the press that adds to it.
    expect(html).toContain("$12.50");
    expect(html).toContain("Top up");
    // And the console link, on the workspace this browser is actually on.
    expect(html).toContain(`/ai-cloud?workspace=${CID}`);
    expect(html).toContain("All Overblast options in the console");
    vi.unstubAllGlobals();
  });
});
