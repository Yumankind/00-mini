/**
 * Three layers, in the order they decide anything: the pure rules (`lib/model-chip.ts`) with a fake
 * catalogue and no browser at all; the stores over them (`state/local-models.ts`,
 * `state/model-choice.ts`, `state/connections.ts`) with the owned agent standing in for the
 * bootstrap, exactly as `model-choice.test.ts` does it; and the picker itself, rendered through
 * `vue/server-renderer` so a row that offers no press fails here rather than on a deployed page.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSSRApp, shallowRef } from "vue";
import { renderToString } from "vue/server-renderer";
import type { LiteRtCatalogRow } from "@00/agent-models";
import type { CatalogResult } from "../src/lib/litert-catalog.js";
import type { Readiness } from "../src/lib/readiness.js";
import { brainRowPlan, brainTiers, shortModelName, tierModel, type TierModel } from "../src/lib/model-chip.js";

// ── The pure rules ────────────────────────────────────────────────────────────────────────────────

function tier(over: Partial<TierModel> = {}): TierModel {
  return {
    id: "granite-350m",
    label: "Granite 4.0 350M · tools (ONNX)",
    cls: "small",
    native: true,
    preferred: false,
    weight: 1000,
    selected: false,
    downloaded: true,
    ...over,
  };
}

const SMALL = tier();
const STRONG = tier({ id: "granite-1b", label: "Granite 4.0 1B · tools (ONNX)", cls: "strong", preferred: true, weight: 2500 });
const CHATTY = tier({ id: "gemma-4-e2b", label: "Gemma 4 E2B", cls: "small", native: false, weight: 3600 });

describe("which local model a tier means on this device", () => {
  it("takes the catalogue's own choice for the class, then the smallest row that can call a tool", () => {
    const rows = [CHATTY, SMALL, STRONG];
    expect(tierModel(rows, "strong")?.id).toBe("granite-1b");
    // Gemma is in the small class and lighter on nothing: what decides is that it cannot act.
    expect(tierModel(rows, "small")?.id).toBe("granite-350m");
  });

  it("takes the row this device is set to before anything else, in its own class", () => {
    const rows = [SMALL, tier({ id: "smol-360m", label: "SmolLM2 360M", weight: 376, selected: true })];
    expect(tierModel(rows, "small")?.id).toBe("smol-360m");
  });

  it("falls through to the other class, because that is what the router does with it", () => {
    // One small row and no strong one: a `strong` turn answers on the small row (`classActuallyUsed`).
    expect(tierModel([SMALL], "strong")?.id).toBe("granite-350m");
    expect(tierModel([], "small")).toBeNull();
  });

  it("falls back to the lightest row when nothing offered can call a tool", () => {
    const heavy = tier({ id: "heavy", label: "Heavy", native: false, weight: 4000 });
    expect(tierModel([heavy, CHATTY], "small")?.id).toBe("gemma-4-e2b");
  });
});

describe("the tier switch's words", () => {
  it("is Speed, Balanced and Quality, in that order, and keeps the router's ids", () => {
    expect(brainTiers([SMALL, STRONG]).map((row) => [row.id, row.label])).toEqual([
      ["small", "Speed"],
      ["auto", "Balanced"],
      ["strong", "Quality"],
    ]);
  });

  it("names the model each tier means, without the row's own footnotes", () => {
    const rows = brainTiers([CHATTY, SMALL, STRONG]);
    expect(rows.map((row) => row.detail)).toEqual([
      "Granite 4.0 350M",
      "Granite 4.0 350M for quick questions, Granite 4.0 1B after a tool result",
      "Granite 4.0 1B",
    ]);
  });

  it("names one model on a device that has only one, rather than naming it twice", () => {
    expect(brainTiers([SMALL]).map((row) => row.detail)).toEqual([
      "Granite 4.0 350M",
      "Granite 4.0 350M",
      "Granite 4.0 350M",
    ]);
  });

  it("says what is not here yet, and what is arriving", () => {
    const absent = [tier({ downloaded: false }), tier({ ...STRONG, downloaded: false })];
    expect(brainTiers(absent).map((row) => row.detail)).toEqual([
      "Granite 4.0 350M · not downloaded",
      "Granite 4.0 350M for quick questions, Granite 4.0 1B after a tool result",
      "Granite 4.0 1B · not downloaded",
    ]);
    // Bytes are moving, and it is the row this device is set to that they are moving for.
    const moving = [tier({ downloaded: false, selected: true })];
    expect(brainTiers(moving, true)[0]?.detail).toBe("Granite 4.0 350M · downloading");
    // …and never for the row nothing is fetching.
    expect(brainTiers([tier({ downloaded: false })], true)[0]?.detail).toBe("Granite 4.0 350M · not downloaded");
  });

  it("keeps the old sentence where this device has no local model to name at all", () => {
    expect(brainTiers([]).map((row) => row.detail)).toEqual([
      "Always the fast brain, even for planning.",
      "Small for a quick question, strong after a tool result.",
      "Always the capable brain, even for one-liners.",
    ]);
    // The sentence is the row's title either way, so hovering still says what the preference does.
    expect(brainTiers([SMALL])[0]?.hint).toBe("Always the fast brain, even for planning.");
  });

  it("cuts a label at its first footnote and never rewrites it", () => {
    expect(shortModelName("Granite 4.0 1B · tools (ONNX)")).toBe("Granite 4.0 1B");
    expect(shortModelName("Qwen3.5 0.8B (phone)")).toBe("Qwen3.5 0.8B (phone)");
    // A label with nothing before its first `·` keeps what it has: the cut never empties a name.
    expect(shortModelName(" · ")).toBe("·");
  });
});

describe("what a press on a brain row does", () => {
  const ready: Readiness = { ready: true };

  it("chooses the brain that can take the next message", () => {
    expect(brainRowPlan({ readiness: ready, hasProvider: true })).toEqual({ action: "select" });
    // The weights are on the device and only the load is left: that brain answers.
    const cached: Readiness = { ready: false, reason: "download", progress: { loadedBytes: 700, percent: 100, phase: "paused" } };
    expect(brainRowPlan({ readiness: cached, hasProvider: true })).toEqual({ action: "select" });
  });

  it("sends a peer that is missing something to its own card", () => {
    const needs = (detail: string): Readiness => ({ ready: false, reason: "credential", detail });
    for (const detail of ["needs a passkey account", "unlock your vault", "needs a key", "connect this browser to your Mac"]) {
      expect(brainRowPlan({ readiness: needs(detail), hasProvider: false })).toEqual({ action: "setup" });
    }
    // Local AI with no weights on the device: the card is where the download button is.
    expect(brainRowPlan({ readiness: { ready: false, reason: "download" }, hasProvider: true })).toEqual({ action: "setup" });
  });

  it("refuses, with the provider's own reason, what this browser cannot run at all", () => {
    expect(
      brainRowPlan({ readiness: { ready: false, reason: "unsupported", detail: "no WebGPU in this browser" }, hasProvider: true }),
    ).toEqual({ action: "blocked", reason: "no WebGPU in this browser" });
    expect(brainRowPlan({ readiness: { ready: false, reason: "unsupported" }, hasProvider: true })).toEqual({
      action: "blocked",
      reason: "This brain cannot run in this browser.",
    });
    expect(brainRowPlan({ readiness: ready, hasProvider: true, unreachable: "offline since 14:02" })).toEqual({
      action: "blocked",
      reason: "offline since 14:02",
    });
  });

  it("never answers with nothing — every readiness has one of the three", () => {
    const every: Readiness[] = [
      ready,
      { ready: false, reason: "download" },
      { ready: false, reason: "credential" },
      { ready: false, reason: "offline" },
      { ready: false, reason: "unsupported" },
    ];
    for (const readiness of every) {
      expect(["select", "setup", "blocked"]).toContain(brainRowPlan({ readiness, hasProvider: true }).action);
    }
  });
});

// ── The stores, and the picker over them ──────────────────────────────────────────────────────────

interface Handle {
  id: string;
  peer: "local" | "sponsored" | "overblast" | "byok" | "remote";
  provider: unknown;
  readiness: Readiness;
}

function row(over: Partial<LiteRtCatalogRow> = {}): LiteRtCatalogRow {
  return {
    id: "granite-4.0-350m-onnx-fp16",
    label: "Granite 4.0 350M · tools (ONNX)",
    class: "small",
    local: true,
    supportsTools: true,
    tools: "native",
    contextTokens: 4096,
    vramMb: 1000,
    assetFile: "granite-4.0-350m-ONNX-web",
    family: "granite",
    license: { id: "apache-2.0", name: "Apache 2.0", url: "https://www.apache.org/licenses/LICENSE-2.0" },
    bytes: 713_000_000,
    onMirror: true,
    ...over,
  };
}

const CATALOGUE: CatalogResult = {
  rows: [
    row(),
    row({
      id: "granite-4.0-1b-onnx-q4",
      label: "Granite 4.0 1B · tools (ONNX)",
      class: "strong",
      agentDefault: true,
      vramMb: 2500,
      bytes: 1_790_000_000,
      assetFile: "granite-4.0-1b-ONNX-web",
    }),
  ],
  base: "https://dl.0-0.chat/litert",
  source: "live",
};

const fake = {
  settingsValue: { selected: "auto" } as Record<string, unknown>,
  handles: [] as Handle[],
  catalog: CATALOGUE,
  downloaded: new Set<string>(),
  settings: () => fake.settingsValue,
  async saveSettings(next: Record<string, unknown>) {
    fake.settingsValue = next;
  },
  async providers() {
    return fake.handles;
  },
  async refreshBrains() {
    return fake.handles;
  },
  localBrain: (): { choice: { id: string; label?: string } | null; picker: boolean; base: string; available: boolean } => ({
    choice: null,
    picker: true,
    base: "https://dl.0-0.chat/litert",
    available: true,
  }),
  async localCatalog() {
    return fake.catalog;
  },
  async localRowReadiness(entry: LiteRtCatalogRow): Promise<Readiness> {
    return fake.downloaded.has(entry.id) ? { ready: true } : { ready: false, reason: "download" };
  },
  async chooseLocalModel() {},
};

vi.mock("../src/state/agent.js", () => ({ agent: shallowRef(fake) }));

const { brainCardWanted, cards, refreshBrains, resetConnections, takeBrainCard } = await import("../src/state/connections.js");
const { loadLocalRows, resetLocalModels } = await import("../src/state/local-models.js");
const { openChip, resetModelChoice, tiers } = await import("../src/state/model-choice.js");
/** The Overblast catalogue the picker's cloud row opens into. */
const { activateListIsFloor, loadCloudModels, resetActivateBrain } = await import("../src/state/activate-brain.js");
/** Which tile is open — the disclosure the brain rows became on 2026-09-18. */
const { openBrainTile, resetBrainTiles } = await import("../src/state/brain-tiles.js");
const ModelPicker = (await import("../src/components/ModelPicker.vue")).default;

async function render(): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return await renderToString(createSSRApp(ModelPicker as any));
}

/** The five peers as a browser that has set none of them up sees them. */
function untouched(): Handle[] {
  return [
    { id: "local", peer: "local", provider: {}, readiness: { ready: false, reason: "download" } },
    { id: "sponsored", peer: "sponsored", provider: null, readiness: { ready: false, reason: "credential", detail: "needs a passkey account" } },
    { id: "overblast", peer: "overblast", provider: null, readiness: { ready: false, reason: "credential", detail: "unlock your vault" } },
    { id: "byok", peer: "byok", provider: null, readiness: { ready: false, reason: "credential", detail: "unlock your vault" } },
    { id: "remote-mac", peer: "remote", provider: null, readiness: { ready: false, reason: "credential", detail: "connect this browser to your Mac" } },
  ];
}

beforeEach(() => {
  resetConnections();
  resetLocalModels();
  resetModelChoice();
  resetActivateBrain();
  resetBrainTiles();
  fake.settingsValue = { selected: "auto" };
  fake.handles = untouched();
  fake.catalog = CATALOGUE;
  fake.downloaded = new Set();
  fake.localBrain = () => ({ choice: null, picker: true, base: "https://dl.0-0.chat/litert", available: true });
});

describe("the tier switch over the real catalogue", () => {
  it("names the two Granite rows a desktop is offered, and says the weights are not here", async () => {
    openChip();
    await loadLocalRows();
    await vi.waitFor(() => expect(tiers.value[0]?.detail).toContain("not downloaded"));
    expect(tiers.value.map((option) => option.label)).toEqual(["Speed", "Balanced", "Quality"]);
    expect(tiers.value[0]?.detail).toBe("Granite 4.0 350M · not downloaded");
    expect(tiers.value[1]?.detail).toBe("Granite 4.0 350M for quick questions, Granite 4.0 1B after a tool result");
    expect(tiers.value[2]?.detail).toBe("Granite 4.0 1B · not downloaded");
  });

  it("drops the state the moment the bytes are here", async () => {
    fake.downloaded = new Set(["granite-4.0-350m-onnx-fp16", "granite-4.0-1b-onnx-q4"]);
    await loadLocalRows();
    await vi.waitFor(() => expect(tiers.value[2]?.detail).toBe("Granite 4.0 1B"));
    expect(tiers.value[0]?.detail).toBe("Granite 4.0 350M");
  });

  it("names one model on a catalogue of one", async () => {
    fake.catalog = { ...CATALOGUE, rows: [row()] };
    fake.downloaded = new Set(["granite-4.0-350m-onnx-fp16"]);
    await loadLocalRows();
    await vi.waitFor(() => expect(tiers.value[2]?.detail).toBe("Granite 4.0 350M"));
    expect(tiers.value.map((option) => option.detail)).toEqual([
      "Granite 4.0 350M",
      "Granite 4.0 350M",
      "Granite 4.0 350M",
    ]);
  });

  /**
   * SEEN LIVE on 2026-09-17, in a 520 px window: the harness gate hands the picker the PHONE's rows
   * while the brain the boot settled on is still Granite, and the tier lines named SmolLM2 under a
   * chip that named Granite. The leader is a candidate in its own class wherever it came from.
   */
  it("names the brain that is actually loaded, even when this harness is not offered it", async () => {
    fake.catalog = { ...CATALOGUE, rows: [row({ id: "smol-360m-phone", label: "SmolLM2 360M (phone)", vramMb: 376, tools: undefined })] };
    fake.localBrain = () => ({ choice: { id: "granite-4.0-1b-onnx-q4", label: "Granite 4.0 1B · tools (ONNX)" }, picker: true, base: "", available: true });
    await loadLocalRows();
    await vi.waitFor(() => expect(tiers.value[2]?.detail).toContain("Granite 4.0 1B"));
    expect(tiers.value[0]?.detail).toBe("SmolLM2 360M (phone) · not downloaded");
    expect(tiers.value[1]?.detail).toBe("SmolLM2 360M (phone) for quick questions, Granite 4.0 1B after a tool result");
  });

  it("keeps the preference sentences on a catalogue of none", async () => {
    fake.catalog = { ...CATALOGUE, rows: [] };
    await loadLocalRows();
    expect(tiers.value[0]?.detail).toBe("Always the fast brain, even for planning.");
  });
});

describe("the brain rows in the composer's picker", () => {
  it("was a write to `selected` and nothing else, ready or not — the bug being fixed", async () => {
    // The row that a person with no passkey account presses. Before 2026-09-17 this chose the peer:
    // `selected` was written, the panel shut, and the runtime went on answering on the local chain
    // because there was no provider to hand it. The plan is what stops that.
    await refreshBrains();
    const sponsored = cards.value.find((card) => card.peer.id === "sponsored");
    expect(sponsored?.handle?.provider).toBeNull();
    expect(sponsored?.plan).toEqual({ action: "setup" });
  });

  it("selects the brain that is ready, and sends every unset peer to its own card", async () => {
    fake.handles = [{ ...untouched()[0]!, readiness: { ready: true } }, ...untouched().slice(1)];
    await refreshBrains();
    const plans = Object.fromEntries(cards.value.map((card) => [card.peer.id, card.plan.action]));
    expect(plans).toEqual({ local: "select", sponsored: "setup", overblast: "setup", byok: "setup", remote: "setup" });
  });

  it("disables the peer this browser cannot run, with the provider's reason on it", async () => {
    fake.handles = untouched().map((handle) =>
      handle.peer === "local" ? { ...handle, readiness: { ready: false, reason: "unsupported", detail: "no WebGPU here" } } : handle,
    );
    await refreshBrains();
    const local = cards.value.find((card) => card.peer.id === "local");
    expect(local?.plan).toEqual({ action: "blocked", reason: "no WebGPU here" });
    const html = await render();
    expect(html).toContain("no WebGPU here");
    expect(html).toContain("disabled");
  });

  it("asks App.vue for the card, and hands the id over exactly once", async () => {
    const { askForBrainCard } = await import("../src/state/connections.js");
    askForBrainCard("overblast");
    expect(brainCardWanted.value).toBe("overblast");
    expect(takeBrainCard()).toBe("overblast");
    expect(takeBrainCard()).toBeNull();
  });

  /**
   * The mark stayed; the DESTINATION changed on 2026-09-18. It used to read "Set this brain up in
   * Connections" and close the composer's panel to go there; the door is inside the tile now, so the
   * badge says what the tile opens onto and the title is the peer's own status line.
   */
  it("marks the rows that lead to a setup, so the press is not a surprise", async () => {
    await refreshBrains();
    const html = await render();
    expect(html).toContain("Sponsored");
    expect(html).toContain("set up");
    expect(html).not.toContain("Set this brain up in Connections");
    // The peer's own reason, on the tile that is about it.
    expect(html).toContain("needs a passkey account");
  });
});

/**
 * THE TIERS ARE DELIBERATELY UNTOUCHED, and the assertion below is what keeps that a decision rather
 * than an oversight: Speed / Balanced / Quality walks the mirror's rows by their `small`/`strong`
 * size class, and the cloud brain has one model at a time rather than a pair to route between.
 */
describe("the Overblast catalogue in the picker", () => {
  const WORKER = "https://brain.deployd.network";
  const OPUS = "anthropic/claude-opus-5";

  function catalogue(rows: unknown[] = [{ id: OPUS, name: "Claude Opus 5" }, { id: "openai/gpt-6", name: "GPT-6" }]) {
    return vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ models: rows }),
      text: async () => "",
    })) as unknown as typeof globalThis.fetch;
  }

  /**
   * A browser whose Overblast brain is connected, with its tile OPEN.
   *
   * The tile is the change of 2026-09-18: a brain's options live inside its own disclosure now, so a
   * catalogue that is on screen without a press would be the old flat list wearing a border.
   */
  async function connected(): Promise<void> {
    fake.settingsValue = { selected: "overblast", overblast: { baseUrl: `${WORKER}/ai/v1`, model: OPUS } };
    fake.handles = untouched().map((handle) =>
      handle.peer === "overblast" ? { ...handle, provider: {}, readiness: { ready: true } } : handle,
    );
    await refreshBrains();
    openBrainTile("overblast");
  }

  it("lists the catalogue under the Overblast row, with the recommended mark and the one in use", async () => {
    await connected();
    vi.stubGlobal("fetch", catalogue());
    await loadCloudModels(WORKER);
    const html = await render();
    expect(html).toContain("models your workspace runs");
    expect(html).toContain("Claude Opus 5");
    expect(html).toContain("GPT-6");
    expect(html).toContain("Recommended");
    vi.unstubAllGlobals();
  });

  it("offers the sign-in instead, while no workspace is connected", async () => {
    await refreshBrains();
    openBrainTile("overblast");
    vi.stubGlobal("fetch", catalogue());
    await loadCloudModels(WORKER);
    const html = await render();
    expect(html).toContain("Overblast");
    expect(html).not.toContain("models your workspace runs");
    expect(html).not.toContain("Claude Opus 5");
    // The door, inside the tile: a browser with nothing connected has a sign-in, not a catalogue.
    expect(html).toContain("Connect to your 00 workspace");
    vi.unstubAllGlobals();
  });

  it("falls back to the rows this brain always serves when the read is refused, never an empty list", async () => {
    await connected();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}), text: async () => "" })) as unknown as typeof globalThis.fetch,
    );
    await loadCloudModels(WORKER);
    expect(activateListIsFloor.value).toBe(true);
    const html = await render();
    expect(html).toContain("The full model list could not be read, so these are the ones this brain always serves.");
    // The floor is three models this brain really does serve, so the control is never empty.
    expect(html).toContain("models your workspace runs");
    vi.unstubAllGlobals();
  });

  it("leaves Speed, Balanced and Quality naming local models only", async () => {
    await connected();
    vi.stubGlobal("fetch", catalogue());
    await loadCloudModels(WORKER);
    await loadLocalRows();
    for (const option of tiers.value) expect(option.detail).not.toContain("Claude Opus 5");
    vi.unstubAllGlobals();
  });
});

describe("the picker's markup", () => {
  const source = readFileSync(new URL("../src/components/ModelPicker.vue", import.meta.url), "utf8");
  // The mirror's rows moved into their own component on 2026-09-18 so a tile could hold them; the
  // rule is about the picker a person sees, so it is read over both halves of it.
  const rows = readFileSync(new URL("../src/components/LocalModelList.vue", import.meta.url), "utf8");
  const buttons = [...`${source}\n${rows}`.matchAll(/<button\b[\s\S]*?>/g)].map((match) => match[0]);

  it("has a button for every press it draws", () => {
    expect(buttons.length).toBeGreaterThan(5);
    const silent = buttons.filter((button) => !/@click/.test(button));
    expect(silent).toEqual([]);
  });

  it("gives every disabled button a reason to show for itself", () => {
    for (const button of buttons.filter((b) => /:disabled/.test(b))) {
      expect(button, button.slice(0, 80)).toMatch(/:title|:disabled="localRowsBusy"|:disabled="removing !== null"/);
    }
  });

  it("sends a brain row through the plan and never straight to a choice", () => {
    expect(source).toContain('@click="pressBrain(card)"');
    expect(source).not.toContain('@click="choose(card.handle?.id ?? card.peer.id)"');
  });
});
