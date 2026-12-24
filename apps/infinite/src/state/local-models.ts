/**
 * WHY READINESS IS ASKED PER ROW, AND LAZILY. "Already downloaded" is the single fact that changes
 * what a person does on this screen (choose the 2 GB one, or the one that is already here), and the
 * only honest source for it is a provider built for that row asking Cache Storage. Seven of those is
 * seven cache lookups and no network at all — but they are still started AFTER the rows paint, so a
 * pane opens at the speed of the cached catalogue rather than at the speed of IndexedDB.
 *
 * WHY THE ROWS ARE NOT REFRESHED ON A TIMER, unlike the brain cards. The catalogue changes when
 * someone publishes to the mirror, which is not something that happens while a person is looking at
 * a settings pane; the five-minute cache in `lib/litert-catalog.ts` covers it, and a manual refresh
 * is one call away. What DOES change second by second is the download, and that is the brain card's
 * readiness poll, not this list.
 */
import { computed, ref, shallowRef } from "vue";
import { modelRole, toolMode, type Host, type LiteRtCatalogRow, type LocalRuntime, type ModelRole, type ToolMode } from "@00/agent-models";
import { deviceGate, fallthroughRow, onnxBlockedHere, rowSize, rowsForHost, thisHost, type DeviceGate } from "../lib/litert-catalog.js";
import { localLoadBlocked, localLoadCrashCount, resetLocalLoadCrashes } from "./local-crash.js";
import { bytesOnDevice, type Readiness } from "../lib/readiness.js";
import { agent } from "./agent.js";

/** The three runtimes, as their owners spell them. See `LocalModelRow.runtimeTag`. */
const RUNTIME_NAMES: Record<LocalRuntime, string> = { litert: "LiteRT", transformers: "ONNX", webllm: "web-llm" };

export interface LocalModelRow {
  row: LiteRtCatalogRow;
  /** `2.0 GB` from the mirror's bytes, or the package's estimate with a `~`. */
  size: string;
  sizeExact: boolean;
  vision: boolean;
  /**
   * WHAT THIS ROW IS GOOD FOR, in the one word the package derives (2026-09-17).
   *
   * The two tiers (`small` / `strong`) are a size, and a size was never the thing a person choosing a
   * local brain wanted to know. `agent` calls tools the way its own template asks, so it can do the
   * work the agent loop is made of; `vision` can be shown a picture; `chat` can talk. The picker
   * prints it beside the size. It is DERIVED from `tools` and `vision` rather than stored, so a row
   * that gains native tools becomes an agent row by gaining them (`modelRole`).
   */
  role: ModelRole;
  tools: ToolMode;
  /**
   * WHICH RUNTIME ANSWERS, and the sentence that goes with it (2026-09-11).
   *
   * A person picking a local brain is picking a MODEL, so the runtime is not a column — but it is not
   * invisible either, because the trade is real and it is the reason this row exists: the ONNX row is
   * the only one that sees pictures, it is three and a half gigabytes, it is slower than LiteRT, and
   * its download does not resume. `runtimeNote` is the package's own `note` on the row, shown as
   * written rather than composed here, so the caveat lives beside the fact that produced it.
   */
  runtime: LocalRuntime;
  /**
   * THE RUNTIME'S NAME, as a name and not a translated word (2026-09-13).
   *
   * Three runtimes reach this list now, and the difference between them is no longer invisible: a
   * web-llm row's download does not report bytes, an ONNX row is refused outright on Safari, a LiteRT
   * row loads a Google wasm bundle. So the row says which one it is. It is a PRODUCT NAME — "LiteRT",
   * "ONNX", "web-llm" — and so it is not passed through `t()`, for the same reason a licence name and
   * a model label are not: translating it would be inventing a second name for a thing that has one.
   */
  runtimeTag: string;
  runtimeNote?: string;
  /**
   * OFFERED ON A PHONE AS A TRIAL (2026-09-13) — `ModelInfo.phoneTrial`, carried to the screen.
   *
   * The row fits the budget on paper and nothing about a phone's memory can be checked from a page,
   * so the offer says out loud that it is a try and the crash latch stands behind it. It is shown on
   * every harness, not only a phone: a person on a laptop looking at the same list should read the
   * same fact about the row rather than a different one.
   */
  trial: boolean;
  /** A line the row's licence requires to be DISPLAYED (the Llama rows' "Built with Llama"). */
  attribution?: string;
  /**
   * THE ROW IS THIS PERSON'S CHOICE AND NOBODY IS OFFERED IT ANY MORE (2026-09-12).
   *
   * It reaches the list by a different door from every other row: `rowsForHost` dropped it, and
   * `loadLocalRows` put it back BECAUSE it is the chosen one. Showing it is not a mistake — it is the
   * only screen on which that person can see what they are running and move off it — and the line
   * beside it is what makes the difference legible rather than a row that behaves oddly.
   */
  retired: boolean;
  /**
   * THIS ROW HAS TAKEN THIS BROWSER DOWN TWICE (2026-09-12), so nothing loads it without a press.
   *
   * It is per ROW rather than per device on purpose: the memory gate refuses a whole class of
   * hardware in advance, and this is the other half — a model that turned out not to fit THIS
   * browser, on this day, for a reason nobody could have gated on. See `state/local-crash.ts`.
   */
  crashed: boolean;
  selected: boolean;
  /** null until the lazy readiness pass reaches this row. */
  downloaded: boolean | null;
  /** The row's own licence, so the consent line is about the model being chosen, not "local models". */
  licenseName: string;
  licenseUrl: string;
  useRestrictionsUrl?: string;
  termsCopyUrl?: string;
  estimated: boolean;
}

const rowsRef = shallowRef<LocalModelRow[]>([]);
const busy = ref(false);
const failure = ref<string | null>(null);
const origin = ref<"live" | "cached" | "offline" | null>(null);
const notice = ref<string | null>(null);
const loaded = ref(false);

export const localRows = computed(() => rowsRef.value);
export const localRowsBusy = computed(() => busy.value);
export const localRowsError = computed(() => failure.value);
export const localCatalogSource = computed(() => origin.value);
export const localCatalogNotice = computed(() => notice.value);
export const localRowsLoaded = computed(() => loaded.value);

/**
 * The bootstrap's answer, COPIED into a ref rather than read through a computed.
 *
 * `localBrain()` is a method on a plain object held in a `shallowRef`, so a computed over it tracks
 * the ref and not the answer: choosing a model would change what the bootstrap says and leave every
 * screen showing the old choice. One explicit sync, at the two moments the answer can change.
 */
type LocalBrain = ReturnType<NonNullable<typeof agent.value>["localBrain"]>;
const brainRef = ref<LocalBrain | null>(null);

/**
 * WHICH HARNESS THIS TAB IS — derived when the rows are, and read by the picker.
 *
 * It replaced `localPicker` ("does this device get a list at all"), which was the old phone rule
 * wearing a boolean: a phone got one row chosen for it and a sentence instead of a picker. A phone now
 * gets a picker of the rows offered on a phone — two of them today — so what a screen needs to know is
 * not "list or no list" but WHICH harness it is, which is also what filters the rows.
 *
 * A REF, not a computed over `thisHost()`: that function reads the window, which is not reactive, so a
 * computed would cache the first answer for the life of the tab and disagree with the list beside it
 * the moment anything (a rotation, a test) changed the window. One read, at the moment the rows are
 * filtered, is what keeps the sentence and the list saying the same thing.
 */
const hostRef = ref<Host>(thisHost());
/**
 * WHY THIS DEVICE IS OFFERED NOTHING, when it is offered nothing (2026-09-12).
 *
 * A ref for the same reason `hostRef` is one: the question is asked of a `navigator`, which is not
 * reactive. It starts from the PACKAGE's rows so a screen has an answer before any network call, and
 * is re-derived from the rows that actually survived the filter the moment the catalogue lands — so a
 * mirror that starts serving something small enough turns the sentence off by itself.
 */
const gateRef = ref<DeviceGate>(deviceGate());
/**
 * IS THIS BROWSER REFUSED THE ONNX ROWS (2026-09-13) — a ref, for `hostRef`'s reason.
 *
 * A different kind of fact from `gateRef`: that one says this DEVICE is offered nothing at all, this
 * one says one RUNTIME is off here while the rest of the list stands. Both are read off a
 * `navigator`, which is not reactive, so both are copied into a ref at the moment the rows are
 * filtered rather than computed over a function.
 */
const webkitRef = ref(onnxBlockedHere());
export const localHost = computed(() => hostRef.value);
/** True on desktop Safari and every iOS browser: the picker owes them one sentence about ONNX. */
export const localOnnxBlocked = computed(() => webkitRef.value);
/** `"ios"`, `"phone"`, or `null`. The two components turn it into their own `t()`'d sentence. */
export const localGate = computed(() => gateRef.value);
export const localChoice = computed(() => brainRef.value?.choice ?? null);
export const localAvailable = computed(() => brainRef.value?.available ?? false);

/**
 * WHY THE CHOSEN LOCAL BRAIN CANNOT FINISH THE SETUP BY ITSELF, when it cannot (2026-09-17).
 *
 * The first thing a new agent is asked to do is write its own identity file, which is a TOOL CALL,
 * and a row on the prompt fallback may simply never make one: measured on Gemma 4 E2B, the fallback
 * produces a call with no arguments and never a `write`. That is not a failure anybody can debug from
 * the outside, so it is said before it happens.
 *
 * TWO WORDS BECAUSE THEY ARE TWO DIFFERENT SITUATIONS, and only one of them has an answer on this
 * screen. `weak` is a chosen row that cannot act while a row that CAN is right there in the list, so
 * the sentence points at the list. `none` is a device where nothing offered can act at all, where
 * the only honest next step is a cloud brain. A word rather than a sentence, exactly as `localGate`
 * is: the two components that draw this list write their own `t()`'d line from it.
 */
export type LocalToolGap = "weak" | "none";

export const localToolGap = computed<LocalToolGap | null>(() => {
  const chosen = rowsRef.value.find((entry) => entry.selected);
  if (!chosen || chosen.tools === "native") return null;
  return rowsRef.value.some((entry) => entry.tools === "native") ? "weak" : "none";
});

/**
 * THE ONE ROW A DEPLOY WITH NO WEIGHTS OF ITS OWN STILL HAS — as a CARD, not a sentence (2026-09-13).
 *
 * `null` on every ordinary deploy, where the real list is what the picker draws.
 */
export const fallthroughLocalRow = computed<LocalModelRow | null>(() => {
  // `!brainRef.value` is "the boot has not been asked yet", which is NOT the same as "there is no
  // leader" — and `localAvailable` reads both as false. Drawing the card on the first is a card that
  // flashes up on every ordinary deploy in the tick before the first sync.
  if (!brainRef.value || brainRef.value.available) return null;
  const row = fallthroughRow();
  return row ? toRow(row, row.id) : null;
});

/**
 * THE ROWS A SCREEN ACTUALLY DRAWS — the list, or the one row a deploy with no weights still has.
 *
 * It was a computed inside `ModelPicker.vue` until 2026-09-17, when the tier switch above the list
 * started naming rows too (`brainTiers`). Two answers to "which rows are on this screen" is how a
 * switch ends up naming a model the list under it does not offer, so there is one.
 */
export const shownLocalRows = computed<LocalModelRow[]>(() =>
  fallthroughLocalRow.value ? [fallthroughLocalRow.value] : rowsRef.value,
);

/** Re-read the bootstrap's local-brain answer. Safe before boot: it simply stays null. */
export function syncLocalBrain(): void {
  brainRef.value = agent.value?.localBrain() ?? null;
}

function toRow(row: LiteRtCatalogRow, chosenId: string | null, retired = false): LocalModelRow {
  const size = rowSize(row);
  return {
    row,
    retired,
    size: size.text,
    sizeExact: size.exact,
    vision: row.vision === true,
    role: modelRole(row),
    tools: toolMode(row),
    runtime: row.runtime ?? "litert",
    runtimeTag: RUNTIME_NAMES[row.runtime ?? "litert"],
    trial: row.phoneTrial === true,
    // The package's own sentence. Only the Transformers.js row carries one today, and a row with no
    // caveat gets no line rather than a reassuring one nobody wrote.
    runtimeNote: (row as { note?: string }).note,
    crashed: localLoadBlocked(row.id),
    selected: row.id === chosenId,
    downloaded: null,
    licenseName: row.license.name,
    licenseUrl: row.license.url,
    attribution: row.license.attribution,
    useRestrictionsUrl: row.license.useRestrictionsUrl,
    termsCopyUrl: row.license.termsCopyUrl,
    estimated: row.estimated === true,
  };
}

export async function loadLocalRows(force = false): Promise<void> {
  const owned = agent.value;
  if (!owned || busy.value) return;
  syncLocalBrain();
  busy.value = true;
  failure.value = null;
  try {
    const result = await owned.localCatalog(force);
    const chosen = owned.localBrain().choice?.id ?? null;
    // THE HARNESS GATE, BEFORE ANY SIZE RULE (2026-09-11). A phone is shown the rows whose `hosts`
    // include `browser-phone` and a computer the rest; nothing downstream filters by memory again,
    // because two gates is how a row ends up visible in one screen and not the other.
    hostRef.value = thisHost();
    webkitRef.value = onnxBlockedHere();
    // …AND THE MEMORY GATE INSIDE IT (2026-09-12): `rowsForHost` now also asks whether each row's
    // peak fits what a tab on this class of device may hold, which is what leaves an iPhone with an
    // empty list and a sentence rather than a 0.67 GB download that kills the tab.
    const shown = rowsForHost(result.rows, hostRef.value);
    gateRef.value = deviceGate(undefined, undefined, result.rows);
    // …AND ONE ROW THAT GETS PAST IT: the one this person is actually running, when it has since been
    // withdrawn (`hidden`, 2026-09-12). Without this the screen shows a list with nothing marked and
    // no way to tell which brain is answering; with it, the row is last, it is marked chosen, and it
    // carries a line saying it is no longer offered. Only a HIDDEN choice is restored — a row that is
    // merely desktop-only on a phone is a different situation and keeps the old behaviour.
    const withdrawn = chosen && !shown.some((r) => r.id === chosen) ? (result.rows.find((r) => r.id === chosen && r.hidden === true) ?? null) : null;
    rowsRef.value = [...shown.map((row) => toRow(row, chosen)), ...(withdrawn ? [toRow(withdrawn, chosen, true)] : [])];
    origin.value = result.source;
    notice.value = result.notice ?? null;
    loaded.value = true;
    void fillDownloaded();
  } catch (err) {
    failure.value = err instanceof Error ? err.message : String(err);
  } finally {
    busy.value = false;
  }
}

/** The lazy pass: one row at a time, each answer painted as it lands. */
async function fillDownloaded(): Promise<void> {
  const owned = agent.value;
  if (!owned) return;
  for (const entry of rowsRef.value) {
    const readiness: Readiness = await owned.localRowReadiness(entry.row);
    // `bytesOnDevice` AND NOT `readiness.ready` (2026-09-13). LiteRT and ONNX both answer `ready`
    // straight off Cache Storage, so the two were the same thing for them; web-llm cannot — its
    // engine has to be built first — and it reports the bytes as a paused 100 % instead. Reading
    // only `ready` is why a downloaded web-llm row showed no tick and offered no way to remove it.
    rowsRef.value = rowsRef.value.map((r) => (r.row.id === entry.row.id ? { ...r, downloaded: bytesOnDevice(readiness) } : r));
  }
}

export async function chooseLocalModel(row: LiteRtCatalogRow): Promise<string> {
  const owned = agent.value;
  if (!owned) throw new Error("No agent yet.");
  await owned.chooseLocalModel(row);
  syncLocalBrain();
  const chosen = brainRef.value?.choice?.id ?? null;
  rowsRef.value = rowsRef.value.map((r) => ({ ...r, selected: r.row.id === chosen }));
  return row.label;
}

/**
 * REMOVE THIS ROW FROM THIS DEVICE, and then say what is left (2026-09-13).
 *
 * The four things that make up "forget it" are the BOOTSTRAP'S job (`forgetLocalModel`): it owns the
 * provider that knows the cache keys, the crash latch and the settings write. This is the store's
 * half — call it, then reload, because every visible fact about the list has just moved at once: the
 * tick, the crash mark, which row is selected, and (when the removed row was a withdrawn one) whether
 * the row is in the list at all.
 */
export async function forgetLocalRow(row: LiteRtCatalogRow): Promise<string> {
  const owned = agent.value;
  if (!owned) throw new Error("No agent yet.");
  await owned.forgetLocalModel(row);
  syncLocalBrain();
  await loadLocalRows();
  return row.label;
}

/**
 * "Try once more" — the only road past two crashes, and it is a press.
 *
 * It puts the count back and repaints the rows from it, so the mark disappears and the ordinary
 * download button comes back. It does NOT start the download: the person chooses that next, which
 * is what makes this one attempt rather than a retry loop wearing a button.
 */
export async function retryCrashedRow(id: string): Promise<void> {
  await resetLocalLoadCrashes(id);
  rowsRef.value = rowsRef.value.map((r) => (r.row.id === id ? { ...r, crashed: false } : r));
}

/** How many times this row has killed this browser. Read by the picker's sentence. */
export function crashCount(id: string): number {
  return localLoadCrashCount(id);
}

export async function unloadLocal(): Promise<string> {
  const owned = agent.value;
  if (!owned) throw new Error("No agent yet.");
  await owned.unloadLocal();
  return "The GPU is free. The next answer loads the model again.";
}

/** Test seam. */
export function resetLocalModels(): void {
  rowsRef.value = [];
  hostRef.value = thisHost();
  gateRef.value = deviceGate();
  webkitRef.value = onnxBlockedHere();
  busy.value = false;
  failure.value = null;
  origin.value = null;
  notice.value = null;
  loaded.value = false;
  brainRef.value = null;
}
