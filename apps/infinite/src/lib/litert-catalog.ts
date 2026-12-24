/**
 * WHERE THE LOCAL BRAIN PICKER'S ROWS COME FROM — the mirror, with the package as the fallback.
 *
 * WHY NOT JUST THE PACKAGE'S LIST. `@00/agent-models` ships `LITERT_CATALOG`, and it is a list of
 * names a human typed: it cannot know that a row was published this morning, withdrawn last week, or
 * that the E4B file is 2.96 GB rather than "about 3". `https://dl.0-0.chat/litert/catalog.json`
 * is written by the publish script itself and is the only thing that knows what the host
 * actually serves today. So the mirror decides WHAT IS THERE and the package decides WHAT IT COSTS
 * to run — `mergeMirrorCatalog` joins them on the file name.
 *
 * WHY A CACHE, AND WHY FIVE MINUTES. The document is small and edge-cached, but this app is
 * offline-first and a person opening Connections on a plane must still see the list they downloaded
 * from. Five minutes is short enough that a publish shows up in the session a person is having, and
 * long enough that opening the pane four times in a minute is one request. The cached copy is kept
 * FOREVER as the offline answer and only its freshness expires: a stale document is a far better
 * answer than no document, and the caller is told which it got.
 *
 * WHAT NEVER HAPPENS HERE: no download, no `HEAD`, no probing of the assets. This module fetches one
 * JSON file. Whether a model is already on the device is `readiness()`'s answer, asked of a provider
 * built for that row, and is computed lazily by the caller.
 *
 * THREE RUNTIMES, ONE CATALOGUE (2026-09-11). The package's side of the join is `LOCAL_MODEL_CATALOG`
 * — the LiteRT rows plus the Transformers.js ones — rather than `LITERT_CATALOG`, because a person
 * choosing a local brain is choosing a MODEL and should not have to know which runtime loads it. The
 * row's `runtime` field is how the bootstrap knows which provider to build for the row they picked,
 * and it is the only thing that distinguishes them here.
 */
import {
  LOCAL_MODEL_CATALOG,
  ONNX_PEAK_MULTIPLIER,
  WEBLLM_DEFAULT_MODEL_ID,
  callsToolsNatively,
  mergeMirrorCatalog,
  offeredOn,
  parseMirrorCatalog,
  webllmCatalogFor,
  webllmLocalRows,
  type Host,
  type LiteRtCatalogRow,
  type LiteRtMirrorCatalog,
} from "@00/agent-models";
import { deviceMemoryClass, deviceMemoryGb, fitsBudget, isWebKitBrowser, type DeviceMemoryClass } from "./device-memory.js";
import { LITERT_CATALOG_KEY, kvGet, kvSet } from "./kv.js";

export const CATALOG_TTL_MS = 5 * 60 * 1000;

/**
 * EVERY LOCAL ROW THIS APP KNOWS — the three runtimes in one list (2026-09-13).
 *
 * WHY WEB-LLM'S ROWS ARE HERE NOW. Until today they were invisible to the picker: the list was the
 * LiteRT bundles and the ONNX directories joined to `litert/catalog.json`, and web-llm was something
 * the ROUTER fell through to that nobody could choose. The phone tier made that untenable — the rows
 * an iPhone can actually hold are all web-llm's — so a list that leaves them out is a list that tells
 * a phone there is nothing for it while the thing for it sits in the bundle.
 *
 * THEY DO NOT COME OFF `litert/catalog.json`, AND THEY DO NOT NEED TO. That document is written by
 * the LiteRT publish and describes `.task` bundles and ONNX directories; the WebLLM rows are pinned
 * to their own publish (`webllm/catalog.json`) by a twin guard in the package's tests, which is a
 * check that runs before a release rather than a fetch that runs on a plane. So they are compiled in,
 * they are the same on every visit, and `mergeMirrorCatalog`'s live/cached/offline distinction is
 * about the rows it really applies to.
 *
 * ORDER: the mirror's rows first, web-llm's after. Nothing chooses by position — `phoneRow` and
 * `defaultRow` both decide from fields — but it is the order the two lists are drawn in, and putting
 * the host's own catalogue first is what a person refreshing the list expects to see move.
 */
export function localCatalogRows(mirror: LiteRtMirrorCatalog | null): LiteRtCatalogRow[] {
  return [...mergeMirrorCatalog(mirror, LOCAL_MODEL_CATALOG), ...webllmLocalRows(webllmCatalogFor())];
}

/**
 * THE BRAIN THAT ANSWERS WHEN THIS DEPLOY SERVES NO WEIGHTS OF ITS OWN (2026-09-13).
 *
 */
export function fallthroughRow(): LiteRtCatalogRow | null {
  return webllmLocalRows(webllmCatalogFor()).find((row) => row.id === WEBLLM_DEFAULT_MODEL_ID) ?? null;
}

/** The document the publish script writes, beside the weights it wrote. */
export function catalogUrl(modelBaseUrl: string): string {
  return `${modelBaseUrl.replace(/\/+$/, "")}/catalog.json`;
}

interface CachedCatalog {
  url: string;
  fetchedAt: number;
  doc: LiteRtMirrorCatalog;
}

export interface CatalogResult {
  rows: LiteRtCatalogRow[];
  /** The `modelBaseUrl` the rows are served from — the mirror's own `base` when it answered. */
  base: string;
  /** `live` this minute, `cached` from a copy on this device, `offline` from the package's own list. */
  source: "live" | "cached" | "offline";
  notice?: string;
  noticeUrl?: string;
}

export interface CatalogOptions {
  modelBaseUrl: string;
  fetch?: typeof fetch;
  now?: () => number;
  read?: (key: string) => Promise<CachedCatalog | null>;
  write?: (key: string, value: CachedCatalog) => Promise<void>;
  /** A fetch that never answers must not hold the pane; the package's list is right there. */
  timeoutMs?: number;
  force?: boolean;
}

async function fetchDoc(url: string, opts: CatalogOptions): Promise<LiteRtMirrorCatalog | null> {
  const doFetch = opts.fetch ?? globalThis.fetch;
  if (!doFetch) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 8000);
  try {
    const response = await doFetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    return parseMirrorCatalog(await response.json());
  } catch {
    // Offline, blocked, CORS, a bucket answering HTML: all of them mean the same thing here, and
    // the same thing is what the caller is handed — the rows this app already knows.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The rows, from the freshest source that answered.
 *
 * The order is deliberate: a FRESH cache short-circuits before the network is touched at all, so a
 * pane that polls costs nothing; a stale cache is used only after the network has been asked and
 * failed, so a person online sees a publish rather than yesterday's copy.
 */
export async function loadLiteRtCatalog(opts: CatalogOptions): Promise<CatalogResult> {
  const now = opts.now ?? (() => Date.now());
  const read = opts.read ?? ((key: string) => kvGet<CachedCatalog>(key));
  const write = opts.write ?? ((key: string, value: CachedCatalog) => kvSet(key, value));
  const url = catalogUrl(opts.modelBaseUrl);
  const cached = await read(LITERT_CATALOG_KEY);
  const usable = cached && cached.url === url && cached.doc ? cached : null;

  if (!opts.force && usable && now() - usable.fetchedAt < CATALOG_TTL_MS) {
    return result(usable.doc, "cached", opts.modelBaseUrl);
  }

  const fresh = await fetchDoc(url, opts);
  if (fresh) {
    await write(LITERT_CATALOG_KEY, { url, fetchedAt: now(), doc: fresh });
    return result(fresh, "live", opts.modelBaseUrl);
  }
  if (usable) return result(usable.doc, "cached", opts.modelBaseUrl);
  return { rows: localCatalogRows(null), base: opts.modelBaseUrl, source: "offline" };
}

function result(doc: LiteRtMirrorCatalog, source: "live" | "cached", fallbackBase: string): CatalogResult {
  return {
    rows: localCatalogRows(doc),
    // The host's own `base` wins over the app's setting: it is the URL the catalogue's file names are
    // relative to, and a mirror that moved says so in the document it serves.
    base: doc.base || fallbackBase,
    source,
    notice: doc.notice,
    noticeUrl: doc.noticeUrl,
  };
}

// ── THE HARNESS GATE (2026-09-11) — one question, asked once ─────────────────────────────────────

/**
 * WHICH HARNESS THIS TAB IS, and the rule that replaced a VRAM comparison.
 *
 */
export const PHONE_MAX_WIDTH_PX = 768;

export interface HostView {
  innerWidth?: number;
  matchMedia?: (query: string) => { matches: boolean };
  navigator?: { userAgentData?: { mobile?: boolean } };
}

export function thisHost(view: HostView = globalThis as never): Host {
  const width = view?.innerWidth;
  const narrow = typeof width === "number" ? width < PHONE_MAX_WIDTH_PX : false;
  if (!narrow) return "browser-desktop";
  const coarse = view?.matchMedia ? view.matchMedia("(pointer: coarse)").matches : view?.navigator?.userAgentData?.mobile === true;
  return coarse ? "browser-phone" : "browser-desktop";
}

/**
 * WHAT THIS ROW ACTUALLY NEEDS AT ITS PEAK, in megabytes — the number the memory gate compares.
 *
 * TWO READINGS, AND THE RUNTIME DECIDES WHICH. LiteRT and web-llm publish `vramMb`: a working-set
 * figure their own runtimes measured, already counting the weights and the KV cache, and doubling it
 * would refuse rows that run. Transformers.js publishes no such number; what it has is the exact
 * bytes of the files, and the peak is about twice them (`ONNX_PEAK_MULTIPLIER`, stated with its
 * reason in the package): for one moment the graph exists as a JS `ArrayBuffer` and as ONNX Runtime
 * Web's own copy of it. The larger of the two readings wins for an ONNX row, because a row whose
 * `vramMb` estimate is bigger than twice its files is telling us something the file sizes do not.
 *
 * A mirror row the package has never heard of has neither number and answers 0, which `fitsBudget`
 * reads as "no claim" and lets through — `phoneRow` already refuses to make an `estimated` row a
 * default, and refusing to SHOW it on the strength of a number nobody has would be inventing one.
 */
export function peakMemoryMb(row: LiteRtCatalogRow): number {
  const vram = row.vramMb > 0 ? row.vramMb : 0;
  if (row.runtime !== "transformers") return vram;
  const weights = (row as { sizeBytes?: number }).sizeBytes ?? row.bytes ?? 0;
  return Math.max(vram, Math.round((weights / 1e6) * ONNX_PEAK_MULTIPLIER));
}

/**
 * THE SECOND GATE, beside `offeredOn` and asked in the same breath (2026-09-12).
 *
 * `offeredOn` answers "does this row belong on a device shaped like this one" — a phone or a computer,
 * a fact the catalogue states. This answers "will this device's browser survive loading it", which is
 * a fact about MEMORY that no catalogue can state, because "a phone" is a 1 GB Android and an iPhone
 * whose tab is capped at a fraction of its RAM. Both, always, in `rowsForHost`: one function, one
 * place, so a row cannot be offered by one screen and refused by another.
 */
export function fitsDevice(row: LiteRtCatalogRow, memory: DeviceMemoryClass = deviceMemoryClass(), gb = deviceMemoryGb()): boolean {
  return fitsBudget(peakMemoryMb(row), memory, gb);
}

/**
 * THE THIRD GATE — CAN THIS BROWSER'S ENGINE RUN THE ROW'S RUNTIME AT ALL (2026-09-13).
 *
 * `offeredOn` is about the shape of the device and `fitsDevice` is about its memory; both are about
 * the row and the hardware, and neither can say the thing that is true today: **ONNX Runtime Web is
 * unusable on WebKit**. Its WebGPU backend does not release allocations between graph runs
 * (onnxruntime#26827), so a tab climbs until the OS kills it — on a 240 MB row exactly as on a 3 GB
 * one. It is not a budget, so no number expresses it, and it is not a property of the model, so no
 * catalogue field can carry it. It is one runtime, on one browser engine, for as long as the bug
 * lives.
 *
 * WHAT IT LEAVES. Desktop Safari and every iOS browser keep the LiteRT rows and the WebLLM rows and
 * lose the ONNX ones — which on a phone is no loss at all today, since the only ONNX row offered
 * there is over the memory budget anyway; on a Mac it withdraws the vision row, and the picker says
 * so in one sentence rather than leaving a person to wonder where it went.
 *
 * It is deliberately NOT folded into `fitsDevice`: that function answers "how much memory", this one
 * answers "which engine", and the day the bug is fixed this is deleted whole.
 */
export function runsHere(row: LiteRtCatalogRow, webkit: boolean = isWebKitBrowser()): boolean {
  return !(webkit && row.runtime === "transformers");
}

/** Is this browser refused the ONNX rows — the one fact the picker's sentence needs. */
export function onnxBlockedHere(webkit: boolean = isWebKitBrowser()): boolean {
  return webkit;
}

/**
 * The rows this harness may be shown — `offeredOn`, and since 2026-09-12 whether it fits.
 *
 * Three questions live inside that one call, in this order: is the row offered at all (`hidden`), is
 * it offered on this HARNESS (`hosts`), and does its peak fit what this CLASS OF DEVICE will lend a
 * tab (`fitsDevice`). The first two are facts on the row; the third is a fact about the machine, and
 * it is here rather than in the package because only a browser can ask a `navigator`.
 *
 */
export function rowsForHost(
  rows: LiteRtCatalogRow[],
  host: Host = thisHost(),
  memory: DeviceMemoryClass = deviceMemoryClass(),
  gb = deviceMemoryGb(),
  webkit: boolean = isWebKitBrowser(),
): LiteRtCatalogRow[] {
  // Four questions now, still in one place: offered at all, offered on this HARNESS, fits this
  // CLASS OF DEVICE, and — since 2026-09-13 — runnable by this browser's ENGINE.
  return rows.filter((row) => offeredOn(row, host) && fitsDevice(row, memory, gb) && runsHere(row, webkit));
}

/** Is this tab a phone? The same question as `thisHost`, kept for the boot's one-line read. */
export function isPhone(view: HostView = globalThis as never): boolean {
  return thisHost(view) === "browser-phone";
}

/**
 * The cap a phone's row must fit under — now a TIE-BREAKER, not the gate.
 *
 * `hosts` decides who may be offered a row; this number only orders what is left, and still keeps one
 * promise of its own: a row the package has never heard of (`estimated`, a mirror row with derived
 * numbers) is never handed to a phone as its default, however small the file looked.
 */
export const PHONE_VRAM_CAP_MB = 2000;

/**
 * The row a phone STARTS on: the smallest of the ones offered on a phone.
 *
 */
export function phoneRow(
  rows: LiteRtCatalogRow[],
  capMb = PHONE_VRAM_CAP_MB,
  memory: DeviceMemoryClass = deviceMemoryClass(),
  gb = deviceMemoryGb(),
  webkit: boolean = isWebKitBrowser(),
): LiteRtCatalogRow | null {
  // `rowsForHost` carries the memory gate since 2026-09-12 and the WebKit one since 2026-09-13, so
  // what arrives here is already the rows this phone could actually load.
  const fits = rowsForHost(rows, "browser-phone", memory, gb, webkit).filter((r) => !r.estimated && r.vramMb > 0 && r.vramMb <= capMb);
  if (!fits.length) return null;
  // THE CATALOGUE'S OWN CHOICE FIRST (2026-09-13, `phoneDefault`). "The smallest that fits" was the
  // rule while exactly one row fitted, and the day four did it stopped meaning "the one we are sure
  // of" and started meaning "the weakest" — it would hand a modern iPhone a 360M model on the
  // strength of it being 360M. The preference is written on the row now; this is where it is read,
  // and it is still only a preference: a marked row that does not fit never reaches this line.
  const preferred = fits.find((r) => r.phoneDefault);
  if (preferred) return preferred;
  return fits.reduce((best, row) => (row.vramMb < best.vramMb ? row : best));
}

/**
 * THE ROW A DEVICE THAT HAS NEVER CHOSEN STARTS ON WHEN THE BRAIN HAS WORK TO DO (2026-09-17).
 *
 * WHY IT IS NOT `defaultRow`. That one answers "the smallest thing this machine can run", which was
 * the right question while every local row was equally (in)capable of using a tool. It is not the
 * question a FIRST RUN asks: a new agent's first act is to write its own identity file, and a brain
 * that cannot call a tool cannot do it (measured on 2026-09-17: the prompt fallback on Gemma 4 E2B
 * produces a no-argument call and never a `write`). So the first download is chosen by what a row can
 * DO, `callsToolsNatively` from the package, and not by what it weighs.
 *
 * THE SAME SHAPE AS `phoneRow`, deliberately: the catalogue's own preference first (`agentDefault`,
 * which Granite 4.0 1B carries), then the smallest peak of whatever is left, and `null` when nothing
 * offered on this harness can call a tool at all. That `null` is a real answer and the caller says it
 * out loud rather than swallowing it: see `bootstrap.ts`, where it becomes a line in the Settings
 * pane instead of a brain that would fail at the first step.
 *
 * `estimated` rows are refused for `phoneRow`'s reason: a row the package has never heard of has
 * derived numbers and no `tools` field, so nothing here would be a judgement about the model.
 */
export function agentRow(
  rows: LiteRtCatalogRow[],
  host: Host = thisHost(),
  memory: DeviceMemoryClass = deviceMemoryClass(),
  gb = deviceMemoryGb(),
  webkit: boolean = isWebKitBrowser(),
): LiteRtCatalogRow | null {
  const fits = rowsForHost(rows, host, memory, gb, webkit).filter((row) => !row.estimated && callsToolsNatively(row));
  if (!fits.length) return null;
  return fits.find((row) => row.agentDefault) ?? fits.reduce((best, row) => (peakMemoryMb(row) < peakMemoryMb(best) ? row : best));
}

/**
 * The row a desktop opens on when the person has never chosen: the smallest that carries no gate.
 *
 * SINCE 2026-09-17 THIS IS THE SECOND QUESTION, not the first: the boot asks `agentRow` before it
 * asks this, because a default that cannot call a tool cannot finish the setup it is handed. This is
 * what a device with no tools-capable row falls back to, and it is still what resolves a `preferredId`.
 *
 * A NAMED `preferredId` WINS OVER `hidden` (2026-09-12), and that asymmetry is the point of the flag.
 * The person who is handed a default must never be handed a withdrawn row; the person who already
 * chose one has two gigabytes of it on the device, and resolving their id to `null` would boot them
 * with no brain to punish them for a decision somebody else made. So a hidden row is skipped when
 * this function is CHOOSING and returned when it is LOOKING UP.
 */
export function defaultRow(
  rows: LiteRtCatalogRow[],
  preferredId?: string,
  memory: DeviceMemoryClass = deviceMemoryClass(),
  gb = deviceMemoryGb(),
  webkit: boolean = isWebKitBrowser(),
): LiteRtCatalogRow | null {
  if (preferredId) {
    const chosen = rows.find((r) => r.id === preferredId);
    if (chosen) return chosen;
  }
  // THE MEMORY GATE JOINS `hidden` ON THE CHOOSING SIDE ONLY (2026-09-12), for the same reason and
  // with the same asymmetry: nobody is HANDED a default their device cannot hold, and an id a person
  // named still resolves, because `localChoiceFits` in the boot is where that decision is taken with
  // a sentence attached rather than by returning null here. The WebKit gate joins them on the same
  // side and for the same reason (2026-09-13).
  const offered = rows.filter((row) => !row.hidden && row.runtime !== "webllm" && fitsDevice(row, memory, gb) && runsHere(row, webkit));
  return offered.length ? offered.reduce((best, row) => (row.vramMb < best.vramMb ? row : best)) : null;
}

/** `2.0 GB` from the mirror's exact bytes, or the package's VRAM estimate when it is all there is. */
export function rowSize(row: LiteRtCatalogRow): { text: string; exact: boolean } {
  if (row.bytes) {
    const gb = row.bytes / 1_000_000_000;
    return { text: gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.round(row.bytes / 1_000_000)} MB`, exact: true };
  }
  const gb = row.vramMb / 1000;
  return { text: gb >= 1 ? `~${gb.toFixed(1)} GB` : `~${row.vramMb} MB`, exact: false };
}

/**
 * WHY A SAVED CHOICE CANNOT BE HONOURED ON THIS DEVICE — `null` when it can (2026-09-13).
 *
 *   - the build no longer carries the id at all — a provider for it has no bytes behind it;
 *   - its peak does not fit what a tab on this class of device may hold (`fitsDevice`);
 *   - this browser's engine cannot run its runtime (`runsHere` — ONNX on WebKit).
 *
 * `hidden` IS DELIBERATELY NOT ONE OF THEM. A withdrawn row that fits and runs still answers, and the
 * retired-row road of 2026-09-12 exists exactly so that the person running one keeps running it and
 * is told on the picker that it is a dead end. Taking a working brain away from somebody without
 * being asked is a different thing from refusing to hand them one that cannot work.
 *
 * The caller replaces a stale choice with the device's own default and says so in `stubs`; the
 * string this returns is the "why" half of that sentence.
 */
export function staleLocalChoice(
  choiceId: string | null | undefined,
  rows: LiteRtCatalogRow[],
  memory: DeviceMemoryClass = deviceMemoryClass(),
  gb = deviceMemoryGb(),
  webkit: boolean = isWebKitBrowser(),
): string | null {
  if (!choiceId) return null;
  const row = rows.find((r) => r.id === choiceId);
  if (!row) return "this build no longer serves it";
  if (!fitsDevice(row, memory, gb)) return "it does not fit this device's memory";
  if (!runsHere(row, webkit)) return "this browser's engine cannot run it";
  return null;
}

/**
 * IS THIS DEVICE OFFERED NOTHING AT ALL — and, if so, which sentence it is owed (2026-09-12).
 *
 * `rowsForHost` answers per row; this answers the question a SCREEN has, which is different: when the
 * filtered list comes back empty on a phone, is that a catalogue that has not loaded yet or a device
 * nothing fits? The answer is only ever `null` on a computer, because a computer's gate is its GPU
 * and its own error message, and there is no honest short sentence about it.
 *
 * TWO WORDS RATHER THAN ONE because they are two different facts about the world. `ios` is a hard
 * per-process ceiling nobody can read and nothing will raise this year, so the sentence names the
 * device and points somewhere else. `phone` is a small Android, where a bigger phone genuinely would
 * work, so the sentence must not say "an iPhone" at it.
 *
 * It reads the PACKAGE's rows, not the mirror's, so it can answer before any network call — the
 * caller replaces its answer with one drawn from the live list the moment that list exists.
 */
export type DeviceGate = "ios" | "phone" | null;

export function deviceGate(memory: DeviceMemoryClass = deviceMemoryClass(), gb = deviceMemoryGb(), rows?: LiteRtCatalogRow[]): DeviceGate {
  if (memory === "desktop") return null;
  const offered = rowsForHost(rows ?? localCatalogRows(null), thisHost(), memory, gb);
  if (offered.length) return null;
  return memory === "phone-ios" ? "ios" : "phone";
}
