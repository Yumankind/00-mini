/**
 * THE CRASH LATCH — the second half of the iPhone fix (2026-09-12).
 *
 * WHAT HAPPENED. A local model load took an iPhone Safari tab down. Safari reloaded the page, the app
 * went straight back to the same load, and it took the tab down again — until Safari stopped trying
 * and showed "A problem repeatedly occurred". The memory gate (`lib/device-memory.ts`) is what stops
 * a row that cannot fit from being offered in the first place; this is what stops ANY load that
 * killed the tab from being tried a third time, including one the gate thought would fit, on a device
 * nobody anticipated, in a browser that was already holding something else.
 *
 * THE MECHANISM, AND WHY IT IS A LATCH RATHER THAN AN ERROR HANDLER. A tab that is killed runs no
 * code: no `catch`, no `finally`, no listener. The only thing that survives is what was written
 * BEFORE. So a load writes `{ id, phase, at }` to the settings KV before it starts and deletes it
 * when it finishes or is stopped cleanly; a latch found at the NEXT boot is a load that started and
 * never reached either end, which for a model load is a crash. That is the whole idea, and it is why
 * it is written first rather than reported last.
 *
 * `pagehide` AND `visibilitychange` MUST NOT CLEAR IT, and this is the part that is easy to get
 * wrong. Neither fires reliably when a process is killed — on iOS a jetsam kill fires nothing at all —
 * so a "tidy up on the way out" listener would clear the latch on every ordinary tab switch and
 * clear NOTHING on the one occasion it mattered. It would look like it worked and would never work.
 * Only a clean finish clears it.
 *
 * TWO, NOT ONE. One crash is a coincidence worth allowing: a phone that was low on memory because of
 * something else, a browser that had just been asked for a camera, a tab that was killed for being in
 * the background. Two is a pattern, and the second one costs the person the same minute the first
 * one did. At two the row is marked in the picker, it is never loaded or resumed without a person
 * asking, and "Try once more" — a deliberate press, never an automatic retry — puts the count back.
 */
import { computed, ref } from "vue";
import { LOCAL_LOAD_CRASHES_KEY, LOCAL_LOAD_LATCH_KEY, kvDelete, kvGet, kvSet } from "../lib/kv.js";

/** What is written before the bytes move. `phase` is for the sentence, `at` for a human reading the KV. */
export interface LoadLatch {
  id: string;
  phase: "download" | "load";
  at: number;
}

/** How many times each row has taken this browser down. Absent is zero. */
export type CrashCounts = Record<string, number>;

/** Two. Stated once, so the picker's sentence and the gate cannot disagree about the number. */
export const CRASH_LIMIT = 2;

export interface CrashVerdict {
  /** The count for this row INCLUDING a latch left behind by the previous visit. */
  crashes: number;
  /** True when the latch belongs to this row — i.e. this boot is the one that must record it. */
  counted: boolean;
  /** Two strikes: never load or resume this row on this browser again unless a person asks. */
  blocked: boolean;
}

/**
 * THE WHOLE JUDGEMENT, PURE — a latch, the counts, and the row being asked about.
 *
 * It is separate from the storage for the usual reason and for one specific one: the interesting
 * cases are "a latch for a DIFFERENT row" (which says nothing about this one) and "the second
 * crash", and both are one line to write down here and a browser to kill to reproduce otherwise.
 *
 * A latch for another row is not this row's problem and is not counted against it — it is counted
 * against ITS row, by the same call made for that id. One latch, one row, one boot.
 */
export function crashVerdict(latch: LoadLatch | null | undefined, counts: CrashCounts, id: string): CrashVerdict {
  const counted = Boolean(latch && latch.id === id);
  const before = Math.max(0, Math.trunc(counts[id] ?? 0));
  const crashes = counted ? before + 1 : before;
  return { crashes, counted, blocked: crashes >= CRASH_LIMIT };
}

// ── The store ────────────────────────────────────────────────────────────────────────────────────

const counts = ref<CrashCounts>({});
const loaded = ref(false);

/** What this browser knows about local loads that ended badly. Read by the picker and the boot. */
export const localLoadCrashes = computed<CrashCounts>(() => counts.value);

/**
 * READ THE LATCH AND FOLD IT IN — called once, at boot, before anything can start a load.
 *
 * It deletes the latch as it counts it, so a boot that is itself interrupted before any load starts
 * does not count the same crash twice. The count it wrote is what survives.
 */
export async function recordBootCrash(): Promise<CrashCounts> {
  const latch = await kvGet<LoadLatch>(LOCAL_LOAD_LATCH_KEY);
  const stored = (await kvGet<CrashCounts>(LOCAL_LOAD_CRASHES_KEY)) ?? {};
  let next = { ...stored };
  if (latch?.id) {
    const verdict = crashVerdict(latch, stored, latch.id);
    next = { ...stored, [latch.id]: verdict.crashes };
    await kvSet(LOCAL_LOAD_CRASHES_KEY, next);
    await kvDelete(LOCAL_LOAD_LATCH_KEY);
  }
  counts.value = next;
  loaded.value = true;
  return next;
}

/** Is this row refused on this browser? False for every row until the boot has read the counts. */
export function localLoadBlocked(id: string | null | undefined): boolean {
  if (!id) return false;
  return crashVerdict(null, counts.value, id).blocked;
}

/** How many times this row has done it — what the picker's sentence counts. */
export function localLoadCrashCount(id: string | null | undefined): number {
  return id ? crashVerdict(null, counts.value, id).crashes : 0;
}

/**
 * ARM THE LATCH. Called immediately before a load or a download starts, and awaited: a latch written
 * after the bytes start moving is a latch that may not be there when the tab dies.
 */
export async function armLocalLoad(id: string, phase: LoadLatch["phase"] = "download"): Promise<void> {
  await kvSet(LOCAL_LOAD_LATCH_KEY, { id, phase, at: Date.now() } satisfies LoadLatch);
}

/**
 * A CLEAN FINISH — the only thing that clears it.
 *
 * Called when a load resolves, when it is stopped by a person, and when it fails with an error the
 * app actually caught. That last one is a judgement: an error that was caught is by definition not a
 * crash, and counting it would block a row because a mirror was down.
 */
export async function clearLocalLoad(): Promise<void> {
  await kvDelete(LOCAL_LOAD_LATCH_KEY);
}

/**
 * "Try once more" — a person, deliberately, putting the count back to nothing.
 *
 * It is the only way past two, and it is one attempt in the sense that matters: if that attempt
 * crashes too, the next boot counts it as the first of a new pair.
 */
export async function resetLocalLoadCrashes(id: string): Promise<void> {
  const next = { ...counts.value };
  delete next[id];
  counts.value = next;
  await kvSet(LOCAL_LOAD_CRASHES_KEY, next);
  await kvDelete(LOCAL_LOAD_LATCH_KEY);
}

/** Test seam. */
export function resetLocalCrashState(): void {
  counts.value = {};
  loaded.value = false;
}
