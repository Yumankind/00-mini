/**
 * WHICH BRAIN ANSWERS THE NEXT MESSAGE — the composer chip's store.
 *
 * WHY THIS IS NOT A SECOND SOURCE OF TRUTH. The Connections pane already owns the choice
 * (`state/connections.ts`, `selected` in the connection settings) and the local row
 * (`state/local-models.ts`, `localModel` in the same settings), and both are written through the
 * bootstrap so they survive a reload and travel with the agent. This module adds NO storage of its
 * own for either: it reads those two, writes through those two, and holds only what belongs to a
 * composer — whether its panel is open, which class of brain the next turn asks for, and the poll
 * that makes a download visible while a run waits on it.
 *
 * WHY THE DOWNLOAD IS POLLED AND ONLY WHILE SOMETHING IS WAITING. `readiness()` is the only honest
 * source for how far a download has got, it is not pushed, and asking for it rebuilds four small
 * provider objects and reads the vault. That is fine once a second while a person is watching a bar
 * move, and wasteful for the rest of the session — so the watch is started by the two moments that
 * create a wait (a row chosen in the picker, a run in flight) and stopped the moment the wait ends.
 */
import { computed, ref } from "vue";
import { callsToolsNatively, type LiteRtCatalogRow } from "@00/agent-models";
import {
  autoSentence,
  brainTiers,
  chipLabel,
  downloadLine,
  loadIsMoving,
  noBrainReason,
  pendingDownloadNote,
  runStatusLine,
  type BrainPreference,
  type ChipBrain,
  type ChipNames,
  type TierModel,
} from "../lib/model-chip.js";
import { downloadPercent } from "../lib/readiness.js";
import { localCatalogRows, peakMemoryMb } from "../lib/litert-catalog.js";
import { visionNote } from "../lib/attachments.js";
import { sponsoredModelNames } from "../lib/sponsored-models.js";
import { agent } from "./agent.js";
import { brains, chooseBrain, refreshBrains, selectedBrain, settings } from "./connections.js";
import { chooseLocalModel, loadLocalRows, localChoice, localRows, localRowsLoaded, shownLocalRows, syncLocalBrain } from "./local-models.js";
import { chosenMacLabel } from "../mac/transport.js";
import { sponsoredModels } from "./sponsored.js";
import { openBrainTile } from "./brain-tiles.js";
import type { BrainId } from "../lib/brains.js";

/**
 * WHAT A LOCAL PROVIDER CAN DO THAT THE FROZEN CONTRACT DOES NOT PROMISE.
 *
 * `ModelProvider` (packages/agent-models/src/types.ts) has no "fetch the weights now": a download
 * starts when something asks the provider to answer. Both local providers DO have `load()` —
 * `LiteRtProvider.load(signal?)` and `WebLLMProvider.load()` — and the picker's promise is that
 * choosing a row starts the download there and then, not at the next message. So this is a
 * duck-type over the handle the bootstrap already hands us, declared here rather than assumed:
 * a provider without it simply downloads with the next message, and the chip says exactly that.
 */
export interface Preloadable {
  load?(signal?: AbortSignal): Promise<unknown>;
}

const open = ref(false);
const preference = ref<BrainPreference>("auto");
const preloading = ref(false);
const preloadFailure = ref<string | null>(null);
let watchTimer: ReturnType<typeof setInterval> | null = null;
let watchers = 0;

export const chipOpen = computed(() => open.value);
/** `RunOptions.brain` for the next turns — a preference, never a cap. */
export const brainPreference = computed(() => preference.value);
export const preloadError = computed(() => preloadFailure.value);
export const preloadBusy = computed(() => preloading.value);

export function openChip(): void {
  open.value = true;
  // The catalogue is fetched when the picker OPENS, never at boot — the same rule the Local AI card
  // keeps, and the reason a first paint never waits on a bucket.
  if (!localRowsLoaded.value) void loadLocalRows();
}
export function closeChip(): void {
  open.value = false;
  focus.value = null;
}
export function toggleChip(): void {
  if (open.value) closeChip();
  else openChip();
}

/**
 * THE CARD THE PICKER OPENS ON (2026-09-24). When the chip is saying that the chosen brain is not the
 * one answering (`ChipLabel.fallback`), a press on it opens the picker scrolled to that brain's card,
 * where the button that fixes it is — rather than at the top of a list with three tier rows above it.
 */
const focus = ref<BrainId | null>(null);
export const chipFocus = computed(() => focus.value);

/** The chip's own press: open on the brain it is complaining about, when it is complaining. */
export function pressChip(): void {
  if (open.value) {
    closeChip();
    return;
  }
  focus.value = chip.value.fallback?.peer ?? null;
  openChip();
}

/**
 * THE BALANCE BESIDE THE CHIP WAS PRESSED (2026-09-24): open the picker on the Overblast tile, open,
 * because that tile is where the balance is said in full and where a low one offers its way out.
 * A panel that is already open stays open and moves to it.
 */
export function pressCredits(): void {
  focus.value = "overblast";
  openBrainTile("overblast");
  openChip();
}

export function setBrainPreference(next: BrainPreference): void {
  preference.value = next;
}

/** The handles, as the pure module wants them: id, peer, readiness — nothing live. */
const chipBrains = computed<ChipBrain[]>(() =>
  brains.value.map((h) => ({
    id: h.id,
    peer: h.peer,
    readiness: h.readiness,
    // WHO ACTUALLY ANSWERS depends on this (`lib/model-chip.ts::chipLabel`): a chosen handle with no
    // provider is one the router never sees, and the local chain answers in its place.
    hasProvider: Boolean(h.provider),
    need: h.need ?? null,
  })),
);

/** One catalogue row, flattened to what the pure tier rule reads. */
function toTier(row: LiteRtCatalogRow, selected: boolean, downloaded: boolean | null): TierModel {
  return {
    id: row.id,
    label: row.label,
    cls: row.class,
    native: callsToolsNatively(row),
    preferred: row.agentDefault === true,
    weight: peakMemoryMb(row),
    selected,
    downloaded,
  };
}

/**
 * THE ROWS THE THREE TIERS ARE CHOSEN FROM.
 *
 * The picker's own list (`shownLocalRows`), so the switch cannot name a model the rows under it do
 * not offer, and the class walk over them is the pure one (`tierModel`).
 */
const tierRows = computed<TierModel[]>(() => {
  const shown = shownLocalRows.value.map((entry) => toTier(entry.row, entry.selected, entry.downloaded));
  /**
   * AND THE BRAIN THAT IS ACTUALLY LOADED, when the list does not hold it (seen live, 2026-09-17).
   *
   * The picker's rows are the ones OFFERED on this harness, and the leader is whatever the boot
   * settled on: open the app in a window narrower than 768 px with Granite chosen and the list is the
   * phone's four rows while the brain answering is still Granite. The tier lines were then naming
   * SmolLM2 while the chip above them named Granite — the same "two screens, two answers" the local
   * card was fixed for in G4. The leader joins its own class here, from the package's own rows.
   */
  const chosen = localChoice.value;
  if (!chosen || shown.some((row) => row.id === chosen.id)) return shown;
  const leader = localCatalogRows(null).find((row) => row.id === chosen.id);
  return leader ? [toTier(leader, true, null), ...shown] : shown;
});

const localLoading = computed(() => {
  const local = chipBrains.value.find((brain) => brain.peer === "local");
  return preloading.value || (local ? loadIsMoving(local.readiness) : false);
});

/**
 * What the composer's tier switch draws: Speed, Balanced, Quality, and the model under each.
 *
 * `loading` is the leader's own readiness rather than a second timer, so a row that says
 * "downloading" here is the row the chip's bar above is about.
 */
export const tiers = computed(() => brainTiers(tierRows.value, localLoading.value));

const names = computed(() => ({
  /**
   * THE BOOTSTRAP'S LIVE ANSWER FIRST, THE RAW SETTING SECOND (2026-09-13).
   *
   */
  localModel: localChoice.value?.label ?? settings.value.localModel?.label ?? null,
  byokVendor: settings.value.byok?.vendor ?? null,
  macAgent: chosenMacLabel() ?? null,
  // The pool's names for its own models, so the line under a sponsored answer reads "Claude Opus 5"
  // and not the routing id the door was asked with (`lib/model-chip.ts::sponsoredModelName`).
  sponsoredModels: sponsoredModelNames(sponsoredModels.value),
}));

/**
 * The display names every brain line shares — the chip, the picker's rows, and the line under an
 * answer saying which brain wrote it. Exported since 2026-09-11 (QA G9) because `answeredByLine`
 * needs the local ROW'S LABEL to say "Gemma 4 E2B" where it used to say `local-litert`, and the
 * label lives in the connection settings this module already reads.
 */
export const brainNames = computed<ChipNames>(() => names.value);

/** The chip's own line: the brain answering next, and how ready it is. */
export const chip = computed(() =>
  chipLabel({ selected: selectedBrain.value, brains: chipBrains.value, ...names.value }),
);

/** Does the brain answering next spend the Overblast workspace's AI credits? The balance shows then. */
export const chipSpendsCredits = computed(() => chip.value.brain?.peer === "overblast");

/** What `Automatic` would pick, said out loud in the picker. */
export const autoLine = computed(() => autoSentence(chipBrains.value, names.value));

/**
 * The download the next answer is waiting on, if any — the chip's bar and A6's status row, one fact.
 *
 * It is about the brain that would ANSWER, not about every brain: a second local row downloading in
 * the background is not what this message is waiting for.
 */
export const download = computed<{ text: string; percent: number | null } | null>(() => {
  const brain = chip.value.brain;
  if (!brain) return null;
  const line = downloadLine(chipNameOf(brain), brain.readiness);
  if (!line) return null;
  return { text: line, percent: downloadPercent(brain.readiness) };
});

/** The chip's quiet second thought: the weights are not here, and nothing is fetching them yet. */
export const pendingNote = computed(() => {
  const brain = chip.value.brain;
  return brain ? pendingDownloadNote(chipNameOf(brain), brain.readiness) : null;
});

/** What A6's row says while a RUN waits — the download, from the first moment rather than the first byte. */
export const runStatus = computed<{ text: string; percent: number | null } | null>(() => {
  const brain = chip.value.brain;
  if (!brain) return null;
  const line = runStatusLine(chipNameOf(brain), brain.readiness);
  if (!line) return null;
  return { text: line, percent: downloadPercent(brain.readiness) };
});

/**
 * DOES THE BRAIN ANSWERING NEXT SEE PICTURES — `null` when nobody here can honestly say.
 *
 * Only the local catalogue states it per row. A cloud brain's
 * answer lives in the vendor's own catalogue one layer down (`rowVision`, agent-models), which this
 * app does not hold, so it is UNKNOWN rather than assumed — and an unknown says nothing at all,
 * because a warning about a limit a brain may not have is worse than silence.
 */
export const brainSeesPictures = computed<boolean | null>(() => {
  const brain = chip.value.brain;
  if (!brain || brain.peer !== "local") return null;
  const row = localRows.value.find((entry) => entry.selected);
  return row ? row.vision : null;
});

/** The composer's quiet line when the brain cannot see what was attached. */
export const visionNoteLine = computed(() => {
  const brain = chip.value.brain;
  if (!brain) return null;
  return visionNote(chipNameOf(brain), brainSeesPictures.value);
});

function chipNameOf(brain: ChipBrain): string {
  return brain.peer === "local" ? names.value.localModel?.trim() || "the local model" : brain.id;
}

/** Why this message cannot be sent at all — named, with the chip one click away (A6). */
export const runBlockedReason = computed(() => noBrainReason(chipBrains.value, names.value));

// ── Choosing ──────────────────────────────────────────────────────────────────────────────────────

export async function chooseCloudBrain(id: string): Promise<void> {
  await chooseBrain(id);
  closeChip();
}

export async function useAutomatic(): Promise<void> {
  await chooseBrain("auto");
  closeChip();
}

/**
 * A local row, chosen from the composer: the SAME two writes the Connections card makes, so the two
 * pickers cannot disagree — the row into `localModel`, then `local` as the selected brain — and then
 * the download, started here rather than left for the next message.
 */
export async function pickLocalRow(row: LiteRtCatalogRow): Promise<void> {
  await chooseLocalModel(row);
  await chooseBrain("local");
  syncLocalBrain();
  void preloadLocal();
}

/**
 * Start the weights downloading now. Errors are kept and shown, never thrown at the caller: this is
 * started from a click that has already done its real work (the row is chosen either way).
 */
function isAbort(err: unknown): boolean {
  if (err instanceof DOMException) return err.name === "AbortError";
  const text = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return /abort|stopped/i.test(text);
}

/** Told by the composer's Stop; the chip shows it for a moment where the download line was. */
const stoppedNote = ref<string | null>(null);
let stoppedTimer: ReturnType<typeof setTimeout> | undefined;
export const downloadStopped = computed(() => stoppedNote.value);
export function noteDownloadStopped(): void {
  if (!download.value && !preloading.value) return;
  stoppedNote.value = "Download stopped — it resumes from where it was with your next message";
  clearTimeout(stoppedTimer);
  stoppedTimer = setTimeout(() => (stoppedNote.value = null), 4000);
}

/**
 * True while a model is downloading or compiling for the next answer — the composer shows Stop then.
 *
 * IT ASKS THE READINESS, NOT THE LINE (QA 2026-09-11, B1). It used to be
 * `download.value !== null || preloading.value`, and `download` was a SENTENCE: a paused download
 * has one ("Gemma 4 E2B · 100% downloaded · resumes with your next message"), so any context
 * overflow, and any Stop, left the composer showing Stop with nothing to stop — for ever, and across
 * a reload, because the paused state persists. `loadIsMoving` answers the actual question from
 * `progress.phase`: absent is nothing started, `paused` is bytes on disk with nothing moving, and
 * only `download`/`load` are a load in flight. `preloading` stays beside it for the moment between
 * the click on a row and the provider's first report.
 */
export const loadInFlight = computed(() => {
  const brain = chip.value.brain;
  return (brain ? loadIsMoving(brain.readiness) : false) || preloading.value;
});

/**
 * Start the weights downloading now — through the provider the bootstrap handed us, which is
 * `latchedLocal`'s wrapper (2026-09-12). The crash latch is armed and cleared THERE rather than here,
 * because the same load also starts from `chat()` and `stream()` and a latch armed at one door is a
 * latch that is not there when the tab dies at another.
 */
export async function preloadLocal(): Promise<void> {
  const handle = brains.value.find((h) => h.peer === "local");
  const provider = handle?.provider as Preloadable | null | undefined;
  if (!provider?.load) return;
  preloading.value = true;
  preloadFailure.value = null;
  const stop = startDownloadWatch();
  try {
    await provider.load();
    await refreshBrains();
  } catch (err) {
    // A stop is not a failure: the composer's Stop pulled the download and the chip says so quietly.
    if (isAbort(err)) preloadFailure.value = null;
    else preloadFailure.value = err instanceof Error ? err.message : String(err);
    void refreshBrains();
  } finally {
    preloading.value = false;
    stop();
  }
}

// ── The poll that makes a download visible ────────────────────────────────────────────────────────

/**
 * Re-ask readiness while something is waiting on it. Reference-counted, because a run and a preload
 * can both be waiting and the second to finish must not turn the first one's bar off.
 */
export function startDownloadWatch(everyMs = 1000): () => void {
  watchers += 1;
  if (!watchTimer) {
    void refreshBrains();
    watchTimer = setInterval(() => void refreshBrains(), everyMs);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    watchers = Math.max(0, watchers - 1);
    if (watchers === 0 && watchTimer) {
      clearInterval(watchTimer);
      watchTimer = null;
    }
  };
}

/** Readiness this app has not asked for yet — the composer needs it before the first message. */
export async function primeBrains(): Promise<void> {
  if (!agent.value) return;
  // THE SYNC COMES FIRST, AND BEFORE THE EARLY RETURN (2026-09-13). `names.localModel` reads the
  // boot's live answer now, and that answer is COPIED into a ref rather than read through a computed
  // (see `syncLocalBrain`) — so on a session where nothing has opened the picker or the Local AI
  // card, nothing had ever copied it and the chip fell back to the raw setting. This is the composer
  // mounting, which is the earliest moment a chip exists to be wrong.
  syncLocalBrain();
  if (brains.value.length) return;
  await refreshBrains();
}

/** Test seam. */
export function resetModelChoice(): void {
  open.value = false;
  focus.value = null;
  preference.value = "auto";
  preloading.value = false;
  preloadFailure.value = null;
  if (watchTimer) clearInterval(watchTimer);
  watchTimer = null;
  watchers = 0;
}
