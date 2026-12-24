/**
 * Provider readiness → the one line the UI shows for it.
 *
 * WHY A MODULE AND NOT AN INLINE TERNARY. The same sentence appears in three places — the boot
 * screen's "Local AI · …" progress line, the brain card in Connections and the header
 * chip — and they must never disagree. `readiness()` is also the ONLY thing the contract gives us to
 * distinguish "downloading" from "this browser has no WebGPU", so the mapping from its four reasons
 * to human words is the whole of what the person is told.
 */
import type { ModelProvider } from "@00/agent-models";

export type Readiness = Awaited<ReturnType<ModelProvider["readiness"]>>;
export type ReadyTone = "ok" | "busy" | "warn" | "off";

export function brainLabel(providerId: string): string {
  if (providerId.startsWith("byok:")) {
    const vendor = providerId.slice(5).trim();
    return vendor ? `Your key · ${vendor}` : "Your key";
  }
  switch (providerId) {
    case "local":
      return "Local AI";
    case "sponsored":
      return "Sponsored";
    case "overblast":
      return "Overblast";
    // The card exists before a vendor is picked, and "byok" is jargon on a screen that has none.
    case "byok":
      return "Your key";
    case "remote-mac":
    case "remote":
      return "Your Mac";
    default:
      return providerId;
  }
}

/**
 * The download percentage, from the TYPED `progress` the contract revision of 2026-09-10 added.
 *
 * The sentence-parsing path is kept behind it, and is not dead code: `detail` is still free-form, a
 * provider written against the older contract fills only that, and a percentage a person can see in
 * the status line but not in the bar would be a UI arguing with itself. Typed first, words second,
 * and nothing invented when neither says.
 */
export function downloadPercent(readiness?: Readiness | string): number | null {
  if (typeof readiness === "object") {
    if (readiness.ready) return null;
    const p = readiness.progress;
    // A compile has no percentage; a bar frozen at 100 while it runs is the "stuck" look.
    if (p?.phase === "load") return null;
    if (p?.percent !== undefined) return clampPercent(p.percent);
    // Bytes with no total is an honest "we do not know how far this is": no bar, and the byte count
    // is what a card shows instead.
    if (p && p.totalBytes) return clampPercent((p.loadedBytes / p.totalBytes) * 100);
    return fromDetail(readiness.detail);
  }
  return fromDetail(readiness);
}

function clampPercent(value: number): number | null {
  const n = Math.round(value);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return n;
}

/** "42%", "42", "loading 42.5%" — and a refusal for anything else. */
function fromDetail(detail?: string): number | null {
  if (!detail) return null;
  const m = /(\d{1,3}(?:\.\d+)?)\s*%/.exec(detail) ?? /^\s*(\d{1,3}(?:\.\d+)?)\s*$/.exec(detail);
  if (!m) return null;
  return clampPercent(Number(m[1]));
}

/** `1.4 GB`, `250 MB` — the unit a two-gigabyte model download is honestly measured in. */
export function formatBytes(bytes?: number): string | null {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return null;
  const gb = bytes / 1_000_000_000;
  if (gb >= 1) return `${gb >= 10 ? Math.round(gb) : gb.toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1_000_000))} MB`;
}

/** `1.2 GB of 2.0 GB` while a download is running, or null when there is nothing to say. */
export function progressLine(r: Readiness): string | null {
  if (r.ready || !r.progress) return null;
  const loaded = formatBytes(r.progress.loadedBytes);
  if (!loaded) return null;
  const total = formatBytes(r.progress.totalBytes);
  return total ? `${loaded} of ${total}` : loaded;
}

/**
 * IS ANYTHING ACTUALLY HAPPENING FOR THIS BRAIN — bytes arriving, or the runtime compiling them.
 *
 * THE BLOCKER THIS ANSWERS (QA 2026-09-11, B1). The composer shows **Stop** instead of **Send**
 * while a load is in flight, and "in flight" was "`downloadLine` returned a string". It returned one
 * for a PAUSED download too — a 100 %-downloaded model that is merely not loaded, or a download
 * somebody stopped at 37 % — so after any context overflow, and after any Stop, the composer showed
 * Stop with nothing to stop and there was no way back to Send. It survived a reload, because the
 * paused state does.
 *
 * `progress` is set by the provider "while it is actually fetching" and its `phase` says which wait
 * this is, so the question has a typed answer and needs no timer watching byte counts: absent is
 * nothing started, `paused` is bytes on disk with nothing moving, and `download`/`load` are the two
 * that are really running.
 */
export function loadIsMoving(readiness: Readiness): boolean {
  if (readiness.ready || readiness.reason !== "download") return false;
  const progress = readiness.progress;
  if (!progress) return false;
  if (progress.phase === "paused") return false;
  if (progress.phase === "load") return true;
  /**
   * Phase absent or `download` — bytes arriving, UNLESS THEY HAVE ALL ARRIVED. A provider does not
   * clear `progress` when its last chunk lands, so a finished download stays readable as
   * "downloading · 100% · 700 of 700 MB" for as long as that instance lives. Seen live on
   * 2026-09-11 after a context overflow: the bar sat at 100 % and the composer sat on Stop with
   * nothing to stop, which is B1 wearing the other phase. A download that has reached its own total
   * is over; what happens next is the compile, and that says `load`.
   */
  if (progress.totalBytes !== undefined && progress.loadedBytes >= progress.totalBytes) return false;
  return !(progress.percent !== undefined && progress.percent >= 100);
}

/**
 * ARE THE WEIGHTS ON THIS DEVICE — a different question from "can this brain answer" (2026-09-13).
 *
 * The picker's "on this device" tick and its "Remove from this device" action both ask THIS, and
 * until today they asked `readiness.ready` instead, which is right for the two runtimes that answer
 * `ready: true` from Cache Storage (LiteRT and ONNX both do) and wrong for web-llm, which cannot:
 * its engine has to be built before it can say yes, so a person who had already downloaded 700 MB
 * saw no tick and was offered no way to get the disk back. `WebLLMProvider` now reports the bytes as
 * a PAUSED 100 % (see its `probeCache`), which is the shape the rest of this module already reads as
 * "downloaded, not loaded yet" — so this is that reading, named once, for both callers.
 */
export function bytesOnDevice(r: Readiness): boolean {
  if (r.ready) return true;
  if (r.reason !== "download") return false;
  if (r.progress?.phase !== "paused") return false;
  const pct = downloadPercent(r);
  return pct !== null && pct >= 100;
}

/** The tail of the status line: what this provider needs before it can answer. */
export function readinessPhrase(r: Readiness): string {
  if (r.ready) return "ready";
  switch (r.reason) {
    /**
     * FOUR STATES, NOT ONE WORD (QA 2026-09-11, G4).
     *
     * `download` is the reason a local brain gives for every "the weights are not in this browser",
     * and the card said "downloading" for all of them — before a row had been chosen, before a byte
     * had moved, and after a Stop at 37 % while the chip below it correctly said paused. Three lies
     * from one card, and the chip was honest each time because it reads `progress.phase`. So this
     * reads it too, and the two surfaces cannot disagree again.
     *
     * `progress` is, by the contract, "set while the provider is actually fetching" — so its ABSENCE
     * is the answer to "is anything moving", not a reason to guess. A percentage in the free-form
     * `detail` is still an explicit claim of progress (the pre-2026-09-10 providers had nowhere else
     * to put one) and keeps its sentence; a `detail` with no number in it is not a claim at all.
     */
    case "download": {
      const pct = downloadPercent(r);
      if (r.progress?.phase === "load") return "loading into the GPU";
      if (loadIsMoving(r)) return pct === null ? "downloading" : `downloading ${pct}%`;
      // No typed progress at all: only a percentage a pre-2026-09-10 provider put in `detail` can
      // still say that something is happening, and without one nothing is.
      if (!r.progress) return pct === null ? "not downloaded yet" : `downloading ${pct}%`;
      // Bytes on disk and nothing moving — stopped part-way, or all here and not yet compiled.
      if (pct !== null && pct >= 100) return "downloaded, not loaded yet";
      return pct === null ? "paused — resumes with your next message" : `paused at ${pct}%`;
    }
    case "unsupported":
      return "unsupported here";
    case "credential":
      return r.detail?.trim() || "needs a sign-in";
    case "offline":
      return "offline";
    default:
      return "unavailable";
  }
}

export function statusLine(providerId: string, r: Readiness): string {
  return `${brainLabel(providerId)} · ${readinessPhrase(r)}`;
}

export function statusTone(r: Readiness): ReadyTone {
  if (r.ready) return "ok";
  if (r.reason === "download") return "busy";
  if (r.reason === "unsupported") return "off";
  return "warn";
}

/** A provider that cannot answer yet is still selectable when the only thing missing is a download. */
export function isUsable(r: Readiness): boolean {
  return r.ready;
}
