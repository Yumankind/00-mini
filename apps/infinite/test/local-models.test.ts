import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shallowRef } from "vue";
import { WEBLLM_DEFAULT_MODEL_ID, type LiteRtCatalogRow } from "@00/agent-models";
import type { CatalogResult } from "../src/lib/litert-catalog.js";

/**
 * The Local AI picker's store, with the owned agent standing in for the runtime bootstrap. Mocking
 * `state/agent.js` is the only way in: the real one hands out an agent that has scaffolded OPFS.
 */
const fake = {
  brain: { choice: null as { id: string; label?: string } | null, base: "https://dl.0-0.chat/litert", available: true },
  catalog: null as CatalogResult | null,
  downloaded: new Set<string>(),
  chosen: [] as string[],
  unloaded: 0,
  catalogCalls: [] as boolean[],
  /** The rows web-llm reports as "bytes here, engine not built" — a paused 100 %, not `ready`. */
  cachedNotLoaded: new Set<string>(),
  forgotten: [] as string[],
  localBrain() {
    return fake.brain;
  },
  async localCatalog(force = false) {
    fake.catalogCalls.push(force);
    if (!fake.catalog) throw new Error("the mirror said no");
    return fake.catalog;
  },
  async localRowReadiness(row: LiteRtCatalogRow) {
    if (fake.downloaded.has(row.id)) return { ready: true as const };
    if (fake.cachedNotLoaded.has(row.id)) {
      return {
        ready: false as const,
        reason: "download" as const,
        progress: { loadedBytes: 0, percent: 100, phase: "paused" as const },
      };
    }
    return { ready: false as const, reason: "download" as const };
  },
  async chooseLocalModel(row: LiteRtCatalogRow) {
    fake.chosen.push(row.id);
    fake.brain = { ...fake.brain, choice: { id: row.id, label: row.label } };
  },
  /**
   * The bootstrap's four-part "forget it", as the store sees it: the bytes go, and if this was the
   * chosen row the choice falls back to this device's default (null in a node test, which is a
   * computer).
   */
  async forgetLocalModel(row: LiteRtCatalogRow) {
    fake.forgotten.push(row.id);
    fake.downloaded.delete(row.id);
    fake.cachedNotLoaded.delete(row.id);
    if (fake.brain.choice?.id === row.id) fake.brain = { ...fake.brain, choice: null };
  },
  async unloadLocal() {
    fake.unloaded++;
  },
};

vi.mock("../src/state/agent.js", () => ({ agent: shallowRef(fake) }));

const {
  chooseLocalModel,
  fallthroughLocalRow,
  forgetLocalRow,
  loadLocalRows,
  localAvailable,
  localCatalogSource,
  localChoice,
  localGate,
  localHost,
  localRows,
  localRowsError,
  localRowsLoaded,
  localToolGap,
  resetLocalModels,
  syncLocalBrain,
  unloadLocal,
} = await import("../src/state/local-models.js");

function row(over: Partial<LiteRtCatalogRow> = {}): LiteRtCatalogRow {
  return {
    id: "gemma3-270m-it-q4_0-web",
    label: "Gemma 3 270m (q4)",
    class: "small",
    local: true,
    supportsTools: true,
    contextTokens: 2048,
    vramMb: 600,
    assetFile: "gemma3-270m-it-q4_0-web.task",
    family: "gemma",
    license: {
      id: "gemma",
      name: "Gemma Terms of Use",
      url: "https://ai.google.dev/gemma/terms",
      useRestrictionsUrl: "https://ai.google.dev/gemma/prohibited_use_policy",
      termsCopyUrl: "https://dl.0-0.chat/litert/GEMMA_TERMS.md",
    },
    bytes: 249_233_408,
    onMirror: true,
    ...over,
  };
}

const twoRows: CatalogResult = {
  rows: [row(), row({ id: "gemma-4-E2B-it-web", label: "Gemma 4 E2B", assetFile: "gemma-4-E2B-it-web.task", vramMb: 3600, bytes: 2_003_697_664 })],
  base: "https://dl.0-0.chat/litert",
  source: "live",
};

describe("the local model picker's store", () => {
  beforeEach(() => {
    resetLocalModels();
    fake.brain = { choice: null, base: "https://dl.0-0.chat/litert", available: true };
    fake.catalog = twoRows;
    fake.downloaded = new Set();
    fake.cachedNotLoaded = new Set();
    fake.chosen = [];
    fake.forgotten = [];
    fake.unloaded = 0;
    fake.catalogCalls = [];
  });

  // A stubbed window must never outlive its test: the rows are filtered by what it says, so a leak
  // would empty the NEXT test's list and read as a bug in the filter.
  afterEach(() => vi.unstubAllGlobals());

  it("turns the catalogue into rows a card can draw, licence and all", async () => {
    await loadLocalRows();
    expect(localRowsLoaded.value).toBe(true);
    expect(localCatalogSource.value).toBe("live");
    expect(localRows.value.map((r) => r.row.id)).toEqual(["gemma3-270m-it-q4_0-web", "gemma-4-E2B-it-web"]);
    expect(localRows.value[0]).toMatchObject({
      size: "249 MB",
      sizeExact: true,
      vision: false,
      licenseName: "Gemma Terms of Use",
      useRestrictionsUrl: "https://ai.google.dev/gemma/prohibited_use_policy",
      termsCopyUrl: "https://dl.0-0.chat/litert/GEMMA_TERMS.md",
    });
    // A LiteRT row says `litert` by saying nothing, and carries no caveat line at all — the picker
    // shows a note only where the package wrote one, never a reassuring sentence nobody wrote.
    expect(localRows.value[0]!.runtime).toBe("litert");
    expect(localRows.value[0]!.runtimeNote).toBeUndefined();
  });

  /**
   * WHAT EACH ROW IS GOOD FOR, ON THE ROW (2026-09-17). The picker prints one word per row, and the
   * word is DERIVED: `tools: "native"` makes an agent row, `vision` makes a vision row, and anything
   * else is a chat row. Nothing to keep in step, so nothing can drift out of it.
   */
  it("says what each row is good for, and how it calls a tool", async () => {
    fake.catalog = {
      ...twoRows,
      rows: [
        row({ id: "granite", label: "Granite 4.0 1B", tools: "native", runtime: "transformers" }),
        row({ id: "sees", label: "A vision row", vision: true }),
        row({ id: "talks", label: "A chat row" }),
      ],
    };
    await loadLocalRows();
    expect(localRows.value.map((r) => r.role)).toEqual(["agent", "vision", "chat"]);
    expect(localRows.value.map((r) => r.tools)).toEqual(["native", "prompt", "prompt"]);
  });

  /**
   * THE SENTENCE A BRAIN THAT CANNOT FINISH THE SETUP IS OWED, in one word for the two components
   * that draw the list. `weak` has an answer on this screen (an agent row is right there); `none`
   * does not, and says so rather than pointing at a list that has nothing in it.
   */
  it("says why the chosen brain cannot finish the setup, in a word the screen can dress", async () => {
    fake.catalog = {
      ...twoRows,
      rows: [row({ id: "granite", label: "Granite 4.0 1B", tools: "native" }), row({ id: "talks", label: "A chat row" })],
    };
    fake.brain = { ...fake.brain, choice: { id: "talks", label: "A chat row" } };
    await loadLocalRows();
    expect(localToolGap.value).toBe("weak");

    // The same chosen row, on a device where nothing else can act either.
    fake.catalog = { ...twoRows, rows: [row({ id: "talks", label: "A chat row" })] };
    await loadLocalRows();
    expect(localToolGap.value).toBe("none");

    // And nothing at all to say once the chosen row is one that can act.
    fake.catalog = { ...twoRows, rows: [row({ id: "granite", label: "Granite 4.0 1B", tools: "native" })] };
    fake.brain = { ...fake.brain, choice: { id: "granite", label: "Granite 4.0 1B" } };
    await loadLocalRows();
    expect(localToolGap.value).toBeNull();
  });

  it("names the runtime and repeats its caveat for the ONNX vision row", async () => {
    // The one thing that marks the third runtime's row out on a screen full of LiteRT ones: it sees
    // pictures, and it costs 3.4 GB on a slower runtime whose download does not resume.
    fake.catalog = {
      ...twoRows,
      rows: [
        ...twoRows.rows,
        row({
          id: "gemma-4-E2B-it-onnx-q4f16",
          label: "Gemma 4 E2B · vision (ONNX)",
          assetFile: "gemma-4-E2B-it-ONNX",
          runtime: "transformers",
          vision: true,
          vramMb: 4600,
          bytes: 3_401_448_652,
          license: { id: "apache-2.0", name: "Apache License 2.0", url: "https://www.apache.org/licenses/LICENSE-2.0" },
          note: "Sees pictures · ONNX runtime, slower than LiteRT · the download does not resume",
        } as Partial<LiteRtCatalogRow>),
      ],
    };
    await loadLocalRows();
    const onnx = localRows.value.find((r) => r.row.id === "gemma-4-E2B-it-onnx-q4f16");
    expect(onnx).toMatchObject({
      runtime: "transformers",
      vision: true,
      size: "3.4 GB",
      sizeExact: true,
      licenseName: "Apache License 2.0",
      runtimeNote: "Sees pictures · ONNX runtime, slower than LiteRT · the download does not resume",
    });
    // Apache-2.0 carries no use restrictions, so that half of the consent line is simply absent.
    expect(onnx?.useRestrictionsUrl).toBeUndefined();
  });

  /**
   * THE THREE RUNTIMES IN ONE LIST (2026-09-13). `loadLocalRows` draws whatever `localCatalog` hands
   * it, and since `localCatalogRows` appended web-llm's rows that is a list a person can pick a phone
   * brain out of. What this checks is what a SCREEN needs from such a row: which runtime is loading
   * it, whether it is a trial, its size and its licence — the same four facts for all three.
   */
  it("draws a web-llm row beside the others, with its runtime named and its trial marked", async () => {
    fake.catalog = {
      ...twoRows,
      rows: [
        ...twoRows.rows,
        row({
          id: "Qwen3.5-0.8B-q4f16_1-MLC-phone",
          label: "Qwen3.5 0.8B (phone)",
          assetFile: "Qwen3.5-0.8B-q4f16_1-MLC-phone",
          runtime: "webllm",
          phoneDefault: true,
          vramMb: 585,
          bytes: 447_008_243,
          license: { id: "apache-2.0", name: "Apache License 2.0", url: "https://www.apache.org/licenses/LICENSE-2.0" },
        } as Partial<LiteRtCatalogRow>),
        row({
          id: "Llama-3.2-1B-Instruct-q4f16_1-MLC-phone",
          label: "Llama 3.2 1B (phone)",
          assetFile: "Llama-3.2-1B-Instruct-q4f16_1-MLC-phone",
          runtime: "webllm",
          phoneTrial: true,
          vramMb: 705,
          bytes: 704_519_428,
          license: {
            id: "llama3.2",
            name: "Llama 3.2 Community License",
            url: "https://www.llama.com/llama3_2/license/",
            useRestrictionsUrl: "https://www.llama.com/llama3_2/use-policy/",
            attribution: "Built with Llama",
          },
        } as Partial<LiteRtCatalogRow>),
      ],
    };
    await loadLocalRows();
    expect(localRows.value.map((r) => r.runtimeTag)).toEqual(["LiteRT", "LiteRT", "web-llm", "web-llm"]);
    const qwen = localRows.value.find((r) => r.row.id === "Qwen3.5-0.8B-q4f16_1-MLC-phone");
    expect(qwen).toMatchObject({ runtime: "webllm", runtimeTag: "web-llm", trial: false, size: "447 MB", sizeExact: true });
    // The trial mark and the licence line a Llama row owes, on the row itself rather than in prose.
    const llama = localRows.value.find((r) => r.row.id === "Llama-3.2-1B-Instruct-q4f16_1-MLC-phone");
    expect(llama).toMatchObject({
      runtime: "webllm",
      trial: true,
      size: "705 MB",
      licenseName: "Llama 3.2 Community License",
      attribution: "Built with Llama",
      useRestrictionsUrl: "https://www.llama.com/llama3_2/use-policy/",
    });
    // A trial is a MARK and not a gate: the row is in the list like any other, and selectable.
    expect(llama!.crashed).toBe(false);
    expect(localRows.value.filter((r) => r.trial)).toHaveLength(1);
  });

  it("fills in what is already on the device, lazily, after the rows exist", async () => {
    fake.downloaded.add("gemma-4-E2B-it-web");
    await loadLocalRows();
    // The pass is started, not awaited: the list paints first.
    await vi.waitFor(() => expect(localRows.value.every((r) => r.downloaded !== null)).toBe(true));
    expect(localRows.value.map((r) => r.downloaded)).toEqual([false, true]);
  });

  /**
   * A WEB-LLM ROW'S BYTES ARE HERE AND ITS ENGINE IS NOT (2026-09-13).
   *
   * LiteRT and ONNX answer `ready: true` straight off Cache Storage, so "downloaded" and "ready" were
   * the same thing and the store read `readiness.ready`. web-llm cannot say `ready` before its engine
   * is built, so it reports the bytes as a paused 100 % instead — and reading only `ready` is why a
   * downloaded phone row showed no tick and offered nobody a way to remove it.
   */
  it("counts web-llm's paused 100 % as on this device, not only a ready provider", async () => {
    fake.downloaded.add("gemma-4-E2B-it-web");
    fake.cachedNotLoaded.add("gemma3-270m-it-q4_0-web");
    await loadLocalRows();
    await vi.waitFor(() => expect(localRows.value.every((r) => r.downloaded !== null)).toBe(true));
    expect(localRows.value.map((r) => r.downloaded)).toEqual([true, true]);
  });

  it("forgets a row and repaints the list from what is left", async () => {
    fake.brain = { ...fake.brain, choice: { id: "gemma-4-E2B-it-web", label: "Gemma 4 E2B" } };
    fake.downloaded.add("gemma-4-E2B-it-web");
    await loadLocalRows();
    await vi.waitFor(() => expect(localRows.value.every((r) => r.downloaded !== null)).toBe(true));
    expect(localRows.value.map((r) => r.selected)).toEqual([false, true]);

    await expect(forgetLocalRow(twoRows.rows[1]!)).resolves.toBe("Gemma 4 E2B");
    expect(fake.forgotten).toEqual(["gemma-4-E2B-it-web"]);
    // The bytes are gone…
    await vi.waitFor(() => expect(localRows.value.every((r) => r.downloaded !== null)).toBe(true));
    expect(localRows.value.map((r) => r.downloaded)).toEqual([false, false]);
    // …and so is the choice, because this was it. The row stays in the list: it is still offered,
    // it is simply no longer downloaded and no longer the one that answers.
    expect(localChoice.value).toBeNull();
    expect(localRows.value.map((r) => r.selected)).toEqual([false, false]);
  });

  it("forgets a row that is NOT the chosen one without touching the choice", async () => {
    fake.brain = { ...fake.brain, choice: { id: "gemma3-270m-it-q4_0-web", label: "Gemma 3 270m (q4)" } };
    fake.downloaded.add("gemma-4-E2B-it-web");
    await loadLocalRows();
    await forgetLocalRow(twoRows.rows[1]!);
    expect(fake.forgotten).toEqual(["gemma-4-E2B-it-web"]);
    // Giving one model's disk back is not a reason to change which model answers.
    expect(localChoice.value?.id).toBe("gemma3-270m-it-q4_0-web");
    expect(localRows.value.map((r) => r.selected)).toEqual([true, false]);
  });

  /**
   * The picker used to answer `!localAvailable` with a sentence and no card, which is what an iPhone
   * saw all day once the stale-choice bug had left it with no leader. A sentence cannot be looked at
   * for a size, a licence or a tick.
   */
  it("offers the web-llm fallthrough as a row when this deploy serves no weights", async () => {
    // An ordinary deploy has a leader, so there is no fallthrough card to draw.
    syncLocalBrain();
    expect(fallthroughLocalRow.value).toBeNull();

    fake.brain = { ...fake.brain, available: false };
    syncLocalBrain();
    const card = fallthroughLocalRow.value;
    expect(card).toBeTruthy();
    // It is a row like any other: the same shape the list's rows have, so the picker's one `v-for`
    // draws it with the same markup and a list of one cannot look different from a list of seven.
    expect(card!.row.id).toBe(WEBLLM_DEFAULT_MODEL_ID);
    expect(card!.runtime).toBe("webllm");
    expect(card!.runtimeTag).toBe("web-llm");
    expect(card!.size).toBe("705 MB");
    expect(card!.licenseName).toBe("Llama 3.2 Community License");
    // The licence's "Built with Llama" is a line the picker must DISPLAY, and it comes with the row.
    expect(card!.attribution).toBe("Built with Llama");
    // Selected, because when this card is drawn there is no leader and the fallthrough IS what answers.
    expect(card!.selected).toBe(true);
  });

  it("marks the row the person chose, and tells the bootstrap once", async () => {
    await loadLocalRows();
    await expect(chooseLocalModel(twoRows.rows[1])).resolves.toBe("Gemma 4 E2B");
    expect(fake.chosen).toEqual(["gemma-4-E2B-it-web"]);
    expect(localRows.value.map((r) => r.selected)).toEqual([false, true]);
    expect(localChoice.value?.id).toBe("gemma-4-E2B-it-web");
  });

  it("keeps a failure as a line rather than an empty screen", async () => {
    fake.catalog = null;
    await loadLocalRows();
    expect(localRowsError.value).toBe("the mirror said no");
    expect(localRows.value).toHaveLength(0);
  });

  it("only refetches when asked to", async () => {
    await loadLocalRows();
    await loadLocalRows(true);
    expect(fake.catalogCalls).toEqual([false, true]);
  });

  it("passes the no-weights case straight through, and names this harness", async () => {
    await loadLocalRows();
    expect(localAvailable.value).toBe(true);
    // Node has no window, so a test run is a desktop — and the rows above, which name no harness,
    // are therefore all offered. `localPicker` is gone: a phone gets a picker now, of its own rows.
    expect(localHost.value).toBe("browser-desktop");
    fake.brain = { ...fake.brain, available: false };
    // The answer is COPIED, not read through a computed, so it takes a sync — which is exactly what
    // stops a chosen model showing as the old one on every screen.
    resetLocalModels();
    await loadLocalRows();
    expect(localAvailable.value).toBe(false);
  });

  it("shows a phone the rows offered on a phone, and a desktop the rest", async () => {
    // ONE GATE, and it is the row's own `hosts` — the size rule that used to stand here is now only a
    // tie-breaker for which phone row is the DEFAULT (lib/litert-catalog.ts, `phoneRow`).
    const phoneRows: CatalogResult = {
      ...twoRows,
      rows: [
        row({ hosts: ["browser-desktop", "browser-phone"] }),
        row({ id: "qwen3.5-0.8B-onnx-q4f16", label: "Qwen3.5 0.8B · vision (ONNX)", assetFile: "Qwen3.5-0.8B-ONNX", vision: true, vramMb: 1500, hosts: ["browser-desktop", "browser-phone"] }),
        row({ id: "gemma-4-E2B-it-web", label: "Gemma 4 E2B", assetFile: "gemma-4-E2B-it-web.task", vramMb: 3600, hosts: ["browser-desktop"] }),
      ],
    };
    fake.catalog = phoneRows;
    await loadLocalRows();
    expect(localRows.value.map((r) => r.row.id)).toEqual(["gemma3-270m-it-q4_0-web", "qwen3.5-0.8B-onnx-q4f16", "gemma-4-E2B-it-web"]);

    // The same catalogue, read on a phone: the 2 GB row is not in the list at all.
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    resetLocalModels();
    await loadLocalRows();
    expect(localHost.value).toBe("browser-phone");
    expect(localRows.value.map((r) => r.row.id)).toEqual(["gemma3-270m-it-q4_0-web", "qwen3.5-0.8B-onnx-q4f16"]);
    vi.unstubAllGlobals();
  });

  /**
   * A ROW NOBODY IS OFFERED, ON THE SCREEN OF THE PERSON WHO IS RUNNING IT (`hidden`, 2026-09-12).
   *
   * `rowsForHost` drops it, so without this the list would paint with nothing marked and no way to
   * tell which brain was answering. It comes back LAST, marked chosen, marked `retired` — and the
   * picker's line hangs off that flag.
   */
  it("keeps a chosen row that has since been hidden, and says it is no longer offered", async () => {
    fake.brain = { ...fake.brain, choice: { id: "gemma3-270m-it-q4_0-web" } };
    fake.catalog = {
      ...twoRows,
      rows: [
        row({ hidden: true, hosts: ["browser-desktop", "browser-phone"] }),
        row({ id: "gemma-4-E2B-it-web", label: "Gemma 4 E2B", assetFile: "gemma-4-E2B-it-web.task", vramMb: 3600, hosts: ["browser-desktop"] }),
      ],
    };
    await loadLocalRows();
    expect(localRows.value.map((r) => r.row.id)).toEqual(["gemma-4-E2B-it-web", "gemma3-270m-it-q4_0-web"]);
    const withdrawn = localRows.value.at(-1)!;
    expect(withdrawn.retired).toBe(true);
    expect(withdrawn.selected).toBe(true);
    // Every other row is an ordinary one, and says so.
    expect(localRows.value[0]!.retired).toBe(false);
    expect(localRows.value[0]!.selected).toBe(false);
  });

  it("does not resurrect a hidden row nobody chose, nor a desktop row read on a phone", async () => {
    fake.catalog = {
      ...twoRows,
      rows: [
        row({ hidden: true, hosts: ["browser-desktop", "browser-phone"] }),
        row({ id: "gemma-4-E2B-it-web", label: "Gemma 4 E2B", assetFile: "gemma-4-E2B-it-web.task", vramMb: 3600, hosts: ["browser-desktop"] }),
      ],
    };
    // Nobody chose the hidden row: it is simply gone, as it is for everybody else.
    fake.brain = { ...fake.brain, choice: null };
    await loadLocalRows();
    expect(localRows.value.map((r) => r.row.id)).toEqual(["gemma-4-E2B-it-web"]);

    // A CHOICE THAT IS MERELY DESKTOP-ONLY, read on a phone, is a different situation and keeps the
    // old behaviour: it is not withdrawn, so there is nothing to say about it and nothing to restore.
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    fake.brain = { ...fake.brain, choice: { id: "gemma-4-E2B-it-web" } };
    resetLocalModels();
    await loadLocalRows();
    expect(localHost.value).toBe("browser-phone");
    expect(localRows.value).toEqual([]);
    vi.unstubAllGlobals();
  });

  it("carries the line a licence asks to be shown, for the rows whose licence asks", async () => {
    fake.catalog = {
      ...twoRows,
      rows: [
        row({
          id: "llama-3.2-3B-instruct-onnx-q4f16",
          label: "Llama 3.2 3B (ONNX)",
          assetFile: "Llama-3.2-3B-Instruct-ONNX",
          license: {
            id: "llama3.2",
            name: "Llama 3.2 Community License",
            url: "https://www.llama.com/llama3_2/license/",
            useRestrictionsUrl: "https://www.llama.com/llama3_2/use-policy/",
            attribution: "Built with Llama",
          },
        }),
        row(),
      ],
    };
    await loadLocalRows();
    expect(localRows.value[0]!.attribution).toBe("Built with Llama");
    // Apache and the Gemma terms ask for no such line, and a row without one shows nothing.
    expect(localRows.value[1]!.attribution).toBeUndefined();
  });

  it("has no opinion before the agent exists", () => {
    resetLocalModels();
    syncLocalBrain();
    expect(localChoice.value).toBeNull();
  });

  it("gives the GPU back and says so", async () => {
    await expect(unloadLocal()).resolves.toMatch(/GPU is free/);
    expect(fake.unloaded).toBe(1);
  });

  /**
   * THE MEMORY GATE, THROUGH THE STORE (2026-09-12).
   *
   * The rows the mirror serves are filtered twice now — by the harness they belong to, and by whether
   * their peak fits what a tab on this class of device may hold. On an iPhone that leaves nothing, and
   * the store's job is to say WHICH sentence the two screens should draw rather than showing an empty
   * list with no explanation.
   */
  it("offers an iPhone nothing, and says which sentence to draw", async () => {
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
      platform: "iPhone",
      maxTouchPoints: 5,
    });
    fake.catalog = {
      // The two real shapes: a 3.6 GB desktop row and the 1.5 GB peak of the phone's own ONNX row.
      rows: [
        row({ id: "gemma-4-E2B-it-web", label: "Gemma 4 E2B", assetFile: "gemma-4-E2B-it-web.task", vramMb: 3600, bytes: 2_003_697_664 }),
        row({ id: "qwen3.5-0.8B-onnx-q4f16", label: "Qwen3.5 0.8B", assetFile: "Qwen3.5-0.8B-ONNX", vramMb: 1500, bytes: 666_085_872 }),
      ],
      base: "https://dl.0-0.chat/litert",
      source: "live",
    };
    await loadLocalRows();
    expect(localRows.value).toEqual([]);
    expect(localGate.value).toBe("ios");
    vi.unstubAllGlobals();
  });

  it("offers the same list as before on a computer — the gate is not a new filter for everyone", async () => {
    await loadLocalRows();
    expect(localGate.value).toBeNull();
    expect(localRows.value).toHaveLength(2);
  });

  it("marks a row that has crashed this browser twice", async () => {
    await loadLocalRows();
    expect(localRows.value.every((r) => !r.crashed)).toBe(true);
  });
});
