import { describe, expect, it } from "vitest";
import {
  answeredByLine,
  autoPick,
  autoSentence,
  brainClassWord,
  brainTiers,
  brainName,
  brainShortName,
  canAnswer,
  chipLabel,
  compactBytes,
  downloadLine,
  loadIsMoving,
  noBrainReason,
  panelOffset,
  pendingDownloadNote,
  runStatusLine,
  stampedBrainName,
  type ChipBrain,
} from "../src/lib/model-chip.js";
import type { Readiness } from "../src/lib/readiness.js";

const ready: Readiness = { ready: true };
const downloading = (loadedBytes: number, totalBytes?: number): Readiness => ({
  ready: false,
  reason: "download",
  progress: { loadedBytes, totalBytes },
});

function brain(over: Partial<ChipBrain> = {}): ChipBrain {
  return { id: "local", peer: "local", readiness: ready, ...over };
}

const LOCAL = brain();
const SPONSORED = brain({ id: "sponsored", peer: "sponsored", readiness: { ready: false, reason: "credential" } });
const BYOK = brain({ id: "byok:anthropic", peer: "byok", readiness: ready });

describe("naming the brain that answers next", () => {
  it("says the model, then where it runs", () => {
    expect(brainName(LOCAL, { localModel: "Gemma 4 E2B" })).toBe("Gemma 4 E2B · local");
    expect(brainName(BYOK, { byokVendor: "anthropic" })).toBe("Claude · your key");
    expect(brainName(brain({ id: "overblast", peer: "overblast" }))).toBe("Overblast · credits");
    // "Sponsored · sponsored" says nothing twice.
    expect(brainName(SPONSORED)).toBe("Sponsored");
  });

  it("falls back to the vendor in the provider id when the settings have not said", () => {
    expect(brainShortName(brain({ id: "byok:openai", peer: "byok" }))).toBe("OpenAI");
    expect(brainShortName(brain({ id: "byok:groq", peer: "byok" }))).toBe("groq");
  });

  it("names the local brain generically until a row has been chosen", () => {
    expect(brainName(LOCAL)).toBe("Local AI · local");
  });

  it("names the Mac's own agent, and says where the thinking happens", () => {
    const mac = brain({ id: "remote-mac", peer: "remote" });
    expect(brainName(mac, { macAgent: "Claude Code" })).toBe("Claude Code · via my Mac");
    // Until this browser has been admitted at a Mac there is no name to use, so it says the truth.
    expect(brainName(mac)).toBe("Your Mac's agent · via my Mac");
    expect(brainShortName(mac, { macAgent: "  " })).toBe("Your Mac's agent");
  });
});

describe("the chip's label rule", () => {
  it("shows the chosen brain, matched by provider id or by peer", () => {
    expect(chipLabel({ selected: "byok:anthropic", brains: [LOCAL, BYOK], byokVendor: "anthropic" })).toMatchObject({
      text: "Claude · your key",
      tone: "ok",
      auto: false,
    });
    expect(chipLabel({ selected: "local", brains: [LOCAL, BYOK], localModel: "Gemma 3 270m" }).text).toBe(
      "Gemma 3 270m · local",
    );
  });

  it("names what Automatic would pick, because that is the brain answering next", () => {
    const label = chipLabel({
      selected: "auto",
      brains: [brain({ readiness: downloading(1) }), BYOK],
      byokVendor: "anthropic",
      localModel: "Gemma 4 E2B",
    });
    // The ready one wins over the one still arriving — that is what the router does.
    expect(label).toMatchObject({ text: "Automatic · Claude", tone: "ok", auto: true });
  });

  it("takes a downloading brain when nothing is ready, and says so in its tone", () => {
    const label = chipLabel({ selected: "auto", brains: [brain({ readiness: downloading(1, 2) }), SPONSORED] });
    expect(label).toMatchObject({ text: "Automatic · Local AI", tone: "busy" });
  });

  it("admits when nothing at all can answer", () => {
    expect(chipLabel({ selected: "auto", brains: [SPONSORED] })).toMatchObject({
      text: "Automatic · nothing ready",
      tone: "warn",
      brain: null,
    });
  });

  it("asks rather than invents when the chosen brain is not in the list", () => {
    expect(chipLabel({ selected: "byok:openai", brains: [LOCAL] }).text).toBe("Choose a brain");
  });

  it("says out loud what Automatic would do", () => {
    expect(autoSentence([LOCAL], { localModel: "Gemma 4 E2B" })).toBe("Would use Gemma 4 E2B.");
    expect(autoSentence([brain({ readiness: downloading(1) })])).toBe("Would use Local AI, once it has downloaded.");
    expect(autoSentence([SPONSORED])).toBe("Nothing is ready yet — set up a brain below.");
    expect(autoPick([SPONSORED])).toBeNull();
  });
});

describe("the download line", () => {
  it("writes the shared unit once", () => {
    expect(compactBytes({ loadedBytes: 103_000_000, totalBytes: 250_000_000 })).toBe("103 of 250 MB");
    expect(compactBytes({ loadedBytes: 1_400_000_000, totalBytes: 2_000_000_000 })).toBe("1.4 of 2.0 GB");
  });

  it("keeps both units when they differ, and gives what it has when the host said no total", () => {
    expect(compactBytes({ loadedBytes: 980_000_000, totalBytes: 2_000_000_000 })).toBe("980 MB of 2.0 GB");
    expect(compactBytes({ loadedBytes: 103_000_000 })).toBe("103 MB");
    expect(compactBytes(undefined)).toBeNull();
    expect(compactBytes({ loadedBytes: 0 })).toBeNull();
  });

  it("is the sentence A6 asks for", () => {
    expect(downloadLine("Gemma 3 270m", downloading(103_000_000, 250_000_000))).toBe(
      "Downloading Gemma 3 270m · 41% · 103 of 250 MB",
    );
  });

  it("drops the percent when nothing can honestly compute one", () => {
    expect(downloadLine("Gemma 3 270m", downloading(103_000_000))).toBe("Downloading Gemma 3 270m · 103 MB");
  });

  it("says nothing at all until bytes move — a zero bar is not a download", () => {
    const notHereYet = { ready: false, reason: "download" } as const;
    expect(downloadLine("Gemma 4 E2B", notHereYet)).toBeNull();
    // The chip keeps naming the brain, and this is the note beside it.
    expect(pendingDownloadNote("Gemma 4 E2B", notHereYet)).toBe("Gemma 4 E2B downloads with your next message");
    expect(pendingDownloadNote("Gemma 3 270m", downloading(1, 2))).toBeNull();
  });

  it("inside a run, says the download is starting rather than going blank", () => {
    expect(runStatusLine("Gemma 4 E2B", { ready: false, reason: "download" })).toBe("Downloading Gemma 4 E2B…");
    expect(runStatusLine("Gemma 3 270m", downloading(103_000_000, 250_000_000))).toBe(
      "Downloading Gemma 3 270m · 41% · 103 of 250 MB",
    );
    expect(runStatusLine("Claude", { ready: true })).toBeNull();
  });

  it("has nothing to say about a brain that is ready or that needs a key", () => {
    expect(downloadLine("Gemma 4 E2B", ready)).toBeNull();
    expect(downloadLine("Claude", { ready: false, reason: "credential" })).toBeNull();
  });
});

/**
 * G9 of the QA pass: the line under every answer read `local-litert · strong` — the module id of the
 * runtime that happened to run, and an internal routing class, on a screen whose whole rule is a
 * person's words.
 */
describe("which brain answered (B20)", () => {
  it("names the brain, the model's LABEL and the class in the picker's word", () => {
    expect(
      answeredByLine({ providerId: "local-litert", model: "gemma-4-E2B-it-web", brainClass: "strong" }, { localModel: "Gemma 4 E2B" }),
    ).toBe("Local AI · Gemma 4 E2B · strong");
    expect(answeredByLine({ providerId: "byok:openai", model: "gpt-4o-mini" }, { byokVendor: "openai" })).toBe(
      "OpenAI · gpt-4o-mini",
    );
  });

  it("never lets a provider id into the prose, whichever runtime answered", () => {
    for (const providerId of ["local", "local-litert", "local-transformers", "local-webllm"]) {
      const line = answeredByLine({ providerId, model: "gemma-4-E2B-it-web", brainClass: "small" });
      expect(line).not.toContain(providerId === "local" ? "local-" : providerId);
      expect(line).toBe("Local AI · small");
    }
    // A local model with no label to hand names no model rather than falling back to its asset id.
    expect(answeredByLine({ providerId: "local-litert", model: "gemma-4-E2B-it-web" })).toBe("Local AI");
    // A brain this app has never heard of still gets words.
    expect(answeredByLine({ providerId: "some-new-runtime", brainClass: "strong" })).toBe("Your brain · strong");
  });

  /**
   * THE SPONSORED ROAD'S IDS ARE ROUTING AND NOT NAMES (2026-09-19). Every id this app sends the
   * pool carries the purse in front of the model, and under an app's model policy it may be
   * `sponsored/auto`, which names a RULE. Neither belongs under somebody's answer, so this is the
   * one provider whose id is not printed as it came.
   */
  it("prints no purse and no rule under a sponsored answer", () => {
    const names = { sponsoredModels: { "anthropic/claude-opus-5": "Claude Opus 5" } };
    // The model the answer's own headers named, under the catalogue's name for it.
    expect(answeredByLine({ providerId: "sponsored", model: "anthropic/claude-opus-5" }, names)).toBe(
      "Sponsored · Claude Opus 5",
    );
    // The same model before anything has corrected the stamp: the purse comes off either way.
    expect(answeredByLine({ providerId: "sponsored", model: "sponsored/anthropic/claude-opus-5" }, names)).toBe(
      "Sponsored · Claude Opus 5",
    );
    // A model the catalogue has no name for keeps the pool's own id, which beats a name invented here.
    expect(answeredByLine({ providerId: "sponsored", model: "sponsored/openai/gpt-6" }, names)).toBe(
      "Sponsored · openai/gpt-6",
    );
    // THE RULE NAMES NOTHING. Both spellings of it, and with the class still drawn beside the brain.
    expect(answeredByLine({ providerId: "sponsored", model: "sponsored/auto" }, names)).toBe("Sponsored");
    expect(answeredByLine({ providerId: "sponsored", model: "auto", brainClass: "strong" }, names)).toBe(
      "Sponsored · strong",
    );
  });

  it("says only what the event carried", () => {
    expect(answeredByLine({ providerId: "sponsored" })).toBe("Sponsored");
    // A provider whose model id IS its own id would otherwise say the same word twice.
    expect(answeredByLine({ providerId: "overblast", model: "overblast" })).toBe("Overblast");
    expect(answeredByLine({ providerId: "remote" }, { macAgent: "Claude Code" })).toBe("Claude Code");
    expect(answeredByLine({ providerId: "byok" })).toBe("Your key");
  });

  /**
   * THE ROUTING WORD, NOT THE TIER SWITCH'S LABEL (2026-09-17). They were the same string until the
   * switch above the picker started saying Speed, Balanced and Quality — words about a CHOICE for the
   * next turns. Under an answer the question is which class actually ran, so this one stays `small`
   * and `strong`, and a tier label leaking into it would be describing a decision as a fact.
   */
  it("spells the class that answered, and never the tier switch's label", () => {
    expect(brainClassWord("small")).toBe("small");
    expect(brainClassWord("strong")).toBe("strong");
    expect(brainTiers().map((row) => row.label)).not.toContain("small");
    expect(stampedBrainName("local-litert")).toBe("Local AI");
  });
});

describe("refusing to start a run, by name", () => {
  it("lets a run start on a brain that is merely downloading", () => {
    expect(canAnswer(downloading(1))).toBe(true);
    expect(noBrainReason([brain({ readiness: downloading(1) }), SPONSORED])).toBeNull();
  });

  it("names every peer's own reason when none of them can", () => {
    const reason = noBrainReason(
      [
        brain({ readiness: { ready: false, reason: "unsupported", detail: "no WebGPU in this browser" } }),
        brain({ id: "byok:openai", peer: "byok", readiness: { ready: false, reason: "credential", detail: "needs a key" } }),
        brain({ id: "overblast", peer: "overblast", readiness: { ready: false, reason: "offline" } }),
      ],
      { byokVendor: "openai" },
    );
    expect(reason).toBe(
      "No brain can answer yet — Local AI no WebGPU in this browser, OpenAI needs a key, Overblast is offline.",
    );
  });

  it("says something when there are no brains at all", () => {
    expect(noBrainReason([])).toBe("No brain is set up yet. Choose one to answer with.");
  });
});

describe("the load phase line", () => {
  it("says loading, not a download stuck at 100 %, and draws no bar", async () => {
    const { downloadPercent } = await import("../src/lib/readiness.js");
    const loading = {
      ready: false as const,
      reason: "download" as const,
      detail: "Loading x into the GPU…",
      progress: { loadedBytes: 4, totalBytes: 4, percent: 100, phase: "load" as const },
    };
    expect(downloadLine("Gemma 4 E2B", loading)).toBe("Loading Gemma 4 E2B into the GPU…");
    expect(downloadPercent(loading)).toBeNull();
  });
});


/**
 * B1 of the QA pass, and the reason the sentence moved: a paused download had a DOWNLOAD LINE, the
 * composer read "there is a download line" as "a load is in flight", and Stop replaced Send for ever
 * after any context overflow or any Stop — across a reload, because the paused state persists.
 */
describe("the paused phase", () => {
  const paused = {
    ready: false as const,
    reason: "download" as const,
    detail: "x is 44 % downloaded — it resumes with your next message.",
    progress: { loadedBytes: 4, totalBytes: 9, percent: 44, phase: "paused" as const },
  };

  it("says how far a stopped download got and that it resumes — as a NOTE, not a download", () => {
    expect(downloadLine("Gemma 4 E2B", paused)).toBeNull();
    expect(pendingDownloadNote("Gemma 4 E2B", paused)).toBe(
      "Gemma 4 E2B · 44% downloaded · resumes with your next message",
    );
  });

  it("says it in bytes when the host gave no total", () => {
    const noTotal = { ready: false as const, reason: "download" as const, progress: { loadedBytes: 64_000_000, phase: "paused" as const } };
    expect(pendingDownloadNote("Gemma 4 E2B", noTotal)).toBe(
      "Gemma 4 E2B · 64 MB downloaded · resumes with your next message",
    );
  });

  it("is not a load in flight, and the four states say so", () => {
    const at = (phase?: "download" | "load" | "paused") => ({
      ready: false as const,
      reason: "download" as const,
      progress: { loadedBytes: 4, totalBytes: 9, percent: 44, ...(phase ? { phase } : {}) },
    });
    // 1. idle — nothing has been asked for.
    expect(loadIsMoving({ ready: false, reason: "download" })).toBe(false);
    // 2. downloading — bytes arriving (and the same with no `phase`, which every older provider meant).
    expect(loadIsMoving(at("download"))).toBe(true);
    expect(loadIsMoving(at())).toBe(true);
    // 3. loading — the runtime compiling them.
    expect(loadIsMoving(at("load"))).toBe(true);
    // 4. paused — bytes on disk, nothing moving. THE ONE THAT SHIPPED THE BLOCKER.
    expect(loadIsMoving(at("paused"))).toBe(false);
    // And a brain that is not waiting on weights at all.
    expect(loadIsMoving({ ready: true })).toBe(false);
    expect(loadIsMoving({ ready: false, reason: "credential" })).toBe(false);
  });

  it("counts a FINISHED download as still, not as moving", () => {
    // Seen live on 2026-09-11: a provider does not clear `progress` when its last chunk lands, so a
    // finished download reads as "downloading · 100% · 700 of 700 MB" for as long as that instance
    // lives — and the composer sat on Stop with nothing to stop. B1 wearing the other phase.
    const full = (over: Record<string, unknown> = {}) => ({
      ready: false as const,
      reason: "download" as const,
      progress: { loadedBytes: 700_000_000, totalBytes: 700_000_000, percent: 100, ...over },
    });
    expect(loadIsMoving(full())).toBe(false);
    expect(loadIsMoving(full({ phase: "download" }))).toBe(false);
    // Bytes and no total: the percentage alone still answers it.
    expect(loadIsMoving({ ready: false, reason: "download", progress: { loadedBytes: 7, percent: 100 } })).toBe(false);
    // The COMPILE that follows it is a wait, and it says so itself.
    expect(loadIsMoving(full({ phase: "load" }))).toBe(true);
    // One byte short is still a download.
    expect(loadIsMoving(full({ loadedBytes: 699_999_999, percent: 99 }))).toBe(true);
    // …and what the chip says instead of a bar with nothing behind it.
    expect(downloadLine("Gemma 3 1B", full())).toBeNull();
    expect(pendingDownloadNote("Gemma 3 1B", full())).toBe(
      "Gemma 3 1B · 100% downloaded · resumes with your next message",
    );
  });

  it("keeps saying something while a RUN is waiting on it — the run resumes it", () => {
    expect(runStatusLine("Gemma 4 E2B", paused)).toBe("Downloading Gemma 4 E2B…");
    expect(runStatusLine("Gemma 4 E2B", { ready: false, reason: "download" })).toBe("Downloading Gemma 4 E2B…");
    expect(runStatusLine("Gemma 4 E2B", { ready: true })).toBeNull();
  });
});

/**
 * The panel is anchored to the CHIP's left edge, and on a phone the chip sits about 65 px in — after
 * the composer's attach button — so a 336 px panel starting at 65 ran past a 375 px screen. The
 * numbers below are the ones measured live in the app.
 */
describe("how far the chip's panel slides", () => {
  // A 375 px iPhone: the chip 65 px in, the panel at the `max-w-[calc(100vw-2rem)]` cap.
  const IPHONE = [65, 336, 375] as const;

  it("slides the panel left by exactly what hangs off the right", () => {
    // 65 + 336 = 401 against a 359 px limit: 42 over, so 42 left. Left edge 23, right edge 359.
    expect(panelOffset(...IPHONE)).toBe(-42);
  });

  it("leaves it alone wherever it already fits — the desktop regression this avoids", () => {
    expect(panelOffset(65, 336, 599)).toBe(0);
    expect(panelOffset(65, 336, 1440)).toBe(0);
    // Exactly on the limit is still fitting.
    expect(panelOffset(65, 336, 417)).toBe(0);
  });

  it("never slides past the left margin, and never returns a positive offset", () => {
    expect(panelOffset(16, 336, 200)).toBe(0);
    expect(panelOffset(0, 336, 200)).toBe(0);
    // A chip 30 px in on a screen too narrow for the panel: it moves the 14 px it has, not the 182
    // the overflow asks for — trading a cut right edge for a cut left one is not a fix.
    expect(panelOffset(30, 336, 200)).toBe(-14);
  });

  it("takes the margin as an argument, and answers 0 for a measurement it cannot believe", () => {
    expect(panelOffset(65, 336, 375, 8)).toBe(-34);
    // `getBoundingClientRect()` on a detached element is all zeros; NaN is what a bad read looks like.
    expect(panelOffset(Number.NaN, 336, 375)).toBe(0);
    expect(panelOffset(65, Number.NaN, 375)).toBe(0);
    expect(panelOffset(65, 336, Number.POSITIVE_INFINITY)).toBe(0);
  });
});
