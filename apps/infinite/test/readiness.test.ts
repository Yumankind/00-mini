import { describe, expect, it } from "vitest";
import {
  brainLabel,
  bytesOnDevice,
  downloadPercent,
  formatBytes,
  isUsable,
  progressLine,
  readinessPhrase,
  statusLine,
  statusTone,
} from "../src/lib/readiness.js";

describe("readiness → status line", () => {
  it("labels the four peers of the plan", () => {
    expect(brainLabel("local")).toBe("Local AI");
    expect(brainLabel("sponsored")).toBe("Sponsored");
    expect(brainLabel("overblast")).toBe("Overblast");
    expect(brainLabel("byok:openai")).toBe("Your key · openai");
    expect(brainLabel("byok:")).toBe("Your key");
    // The card exists before a vendor is chosen; "byok" is jargon on a screen that carries none.
    expect(brainLabel("byok")).toBe("Your key");
    expect(brainLabel("something-else")).toBe("something-else");
  });

  it("says the three lines the plan asks for, verbatim", () => {
    expect(statusLine("local", { ready: true })).toBe("Local AI · ready");
    expect(statusLine("local", { ready: false, reason: "download", detail: "42%" })).toBe(
      "Local AI · downloading 42%",
    );
    expect(statusLine("local", { ready: false, reason: "unsupported" })).toBe("Local AI · unsupported here");
  });

  it("drops the percentage rather than inventing one", () => {
    // G4 of the QA pass: `download` with NO `progress` is not a download in flight — the contract
    // sets `progress` "while the provider is actually fetching", so its absence is the answer rather
    // than a reason to guess, and the card said "downloading" before a byte had moved.
    expect(readinessPhrase({ ready: false, reason: "download" })).toBe("not downloaded yet");
    expect(readinessPhrase({ ready: false, reason: "download", detail: "fetching shards" })).toBe("not downloaded yet");
    // A percentage in `detail` IS a claim of progress (the older providers had nowhere else to put
    // one), and keeps the sentence it always had.
    expect(readinessPhrase({ ready: false, reason: "download", detail: "42%" })).toBe("downloading 42%");
  });

  /**
   * G4: "Local AI · downloading" with nothing downloading, "· ready" with the weights absent, and
   * "· downloading 37%" after a Stop while the chip below it said paused. The card reads this
   * function, the chip reads `lib/model-chip.ts`, and both now read `progress.phase`.
   */
  it("tells the three still-not-here states apart, the way the chip already did", () => {
    const at = (phase: "download" | "load" | "paused") => ({
      ready: false as const,
      reason: "download" as const,
      progress: { loadedBytes: 37, totalBytes: 100, percent: 37, phase },
    });
    // 1. Nothing chosen, nothing moving.
    expect(statusLine("local", { ready: false, reason: "download" })).toBe("Local AI · not downloaded yet");
    // 2. Bytes really arriving.
    expect(statusLine("local", at("download"))).toBe("Local AI · downloading 37%");
    // 3. Stopped at 37 %, bytes kept — the card used to say it was still downloading.
    expect(statusLine("local", at("paused"))).toBe("Local AI · paused at 37%");
    expect(readinessPhrase({ ready: false, reason: "download", progress: { loadedBytes: 9, phase: "paused" } })).toBe(
      "paused — resumes with your next message",
    );
    // And the compile, which has no percentage to give.
    expect(statusLine("local", at("load"))).toBe("Local AI · loading into the GPU");
    // The one seen live on 2026-09-11: every byte in, nothing compiled, `progress` never cleared.
    expect(
      statusLine("local", {
        ready: false,
        reason: "download",
        progress: { loadedBytes: 700_000_000, totalBytes: 700_000_000, percent: 100 },
      }),
    ).toBe("Local AI · downloaded, not loaded yet");
  });

  it("reads a percentage out of whatever a provider put in `detail`", () => {
    expect(downloadPercent("42%")).toBe(42);
    expect(downloadPercent("loading 42.5%")).toBe(43);
    expect(downloadPercent("  7 ")).toBe(7);
    expect(downloadPercent("0%")).toBe(0);
    expect(downloadPercent("100%")).toBe(100);
  });

  it("refuses a percentage it cannot believe", () => {
    expect(downloadPercent(undefined)).toBeNull();
    expect(downloadPercent("")).toBeNull();
    expect(downloadPercent("soon")).toBeNull();
    expect(downloadPercent("101%")).toBeNull();
    expect(downloadPercent("-5")).toBeNull();
  });

  it("prefers a provider's own words for a missing credential", () => {
    expect(readinessPhrase({ ready: false, reason: "credential" })).toBe("needs a sign-in");
    expect(readinessPhrase({ ready: false, reason: "credential", detail: "needs a device token" })).toBe(
      "needs a device token",
    );
    expect(readinessPhrase({ ready: false, reason: "credential", detail: "   " })).toBe("needs a sign-in");
  });

  it("says offline when that is the reason", () => {
    expect(statusLine("overblast", { ready: false, reason: "offline" })).toBe("Overblast · offline");
  });

  it("tones a card by what is missing", () => {
    expect(statusTone({ ready: true })).toBe("ok");
    expect(statusTone({ ready: false, reason: "download" })).toBe("busy");
    expect(statusTone({ ready: false, reason: "credential" })).toBe("warn");
    expect(statusTone({ ready: false, reason: "offline" })).toBe("warn");
    expect(statusTone({ ready: false, reason: "unsupported" })).toBe("off");
  });

  // ── The typed `progress` of the contract revision, 2026-09-10 ────────────────────────────────

  it("reads the percentage out of the typed progress, in preference to any sentence", () => {
    expect(
      downloadPercent({ ready: false, reason: "download", detail: "9%", progress: { loadedBytes: 5, totalBytes: 10, percent: 50 } }),
    ).toBe(50);
    // No percent, but a total: computed rather than parsed.
    expect(downloadPercent({ ready: false, reason: "download", progress: { loadedBytes: 1, totalBytes: 4 } })).toBe(25);
    expect(statusLine("local", { ready: false, reason: "download", progress: { loadedBytes: 1, totalBytes: 4 } })).toBe(
      "Local AI · downloading 25%",
    );
  });

  it("invents no percentage from bytes with no total, and none at all when ready", () => {
    expect(downloadPercent({ ready: false, reason: "download", progress: { loadedBytes: 900 } })).toBeNull();
    expect(downloadPercent({ ready: true })).toBeNull();
    expect(downloadPercent({ ready: false, reason: "credential" })).toBeNull();
  });

  it("still reads a percentage a provider only put into words", () => {
    expect(downloadPercent({ ready: false, reason: "download", detail: "42%" })).toBe(42);
  });

  it("says the bytes in the unit a two-gigabyte model is measured in", () => {
    expect(formatBytes(249_233_408)).toBe("249 MB");
    expect(formatBytes(2_003_697_664)).toBe("2.0 GB");
    expect(formatBytes(12_000_000_000)).toBe("12 GB");
    expect(formatBytes(0)).toBeNull();
    expect(formatBytes(undefined)).toBeNull();
  });

  it("shows `x of y` while a download runs, and nothing when there is nothing to say", () => {
    expect(progressLine({ ready: false, reason: "download", progress: { loadedBytes: 1_000_000_000, totalBytes: 2_000_000_000 } })).toBe(
      "1.0 GB of 2.0 GB",
    );
    expect(progressLine({ ready: false, reason: "download", progress: { loadedBytes: 500_000_000 } })).toBe("500 MB");
    expect(progressLine({ ready: false, reason: "download", progress: { loadedBytes: 0 } })).toBeNull();
    expect(progressLine({ ready: false, reason: "download" })).toBeNull();
    expect(progressLine({ ready: true })).toBeNull();
  });

  it("only calls a provider usable when it says it is ready", () => {
    expect(isUsable({ ready: true })).toBe(true);
    expect(isUsable({ ready: false, reason: "download", detail: "99%" })).toBe(false);
  });

  /**
   * ARE THE BYTES HERE — a different question from "can it answer" (2026-09-13).
   *
   * The picker's tick and its "Remove from this device" action both ask this one, and both used to
   * read `readiness.ready` — right for LiteRT and ONNX, which answer `ready` straight off Cache
   * Storage, and wrong for web-llm, whose engine has to be BUILT before it can say yes. So a person
   * with 700 MB of downloaded weights saw no tick and was offered no way to get the disk back.
   */
  describe("bytes on the device", () => {
    it("counts a loaded provider, because loaded implies downloaded", () => {
      expect(bytesOnDevice({ ready: true })).toBe(true);
    });

    it("counts web-llm's paused 100 %, which is how it says `here, not loaded`", () => {
      expect(bytesOnDevice({ ready: false, reason: "download", progress: { loadedBytes: 0, percent: 100, phase: "paused" } })).toBe(true);
    });

    it("does not count a download that merely stopped part-way", () => {
      expect(bytesOnDevice({ ready: false, reason: "download", progress: { loadedBytes: 37, totalBytes: 100, phase: "paused" } })).toBe(false);
      // Nor one that is still running at 100 % — `download` is the phase of bytes in flight, and the
      // provider does not clear `progress` when the last chunk lands (see `loadIsMoving`).
      expect(bytesOnDevice({ ready: false, reason: "download", progress: { loadedBytes: 0, percent: 100, phase: "download" } })).toBe(false);
      expect(bytesOnDevice({ ready: false, reason: "download" })).toBe(false);
    });

    it("says nothing about a provider that is refused rather than absent", () => {
      // A crash-latched or WebGPU-less provider answers `unsupported`; whether its bytes are on the
      // disk is a question it is not being asked and cannot answer.
      expect(bytesOnDevice({ ready: false, reason: "unsupported", detail: "no WebGPU" })).toBe(false);
      expect(bytesOnDevice({ ready: false, reason: "offline" })).toBe(false);
    });
  });
});
