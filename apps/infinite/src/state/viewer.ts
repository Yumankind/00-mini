/**
 * WHICH FILE IS OPEN FULL-SCREEN, AND WHAT IS SELECTED INSIDE IT.
 *
 * WHY A STORE AND NOT STATE IN `FileViewer.vue`. Three components need to agree about one thing: a
 * `FileCard` in the thread OPENS the viewer, the viewer's body reports what the person has SELECTED,
 * and the composer anchored to the viewer's bottom edge SPENDS both when it sends. That is the same
 * shape `state/preview.ts` has for the element picker, and it is here for the same reason — the three
 * never see each other's props.
 *
 * WHY THE VIEWER STAYS OPEN AFTER A SEND. The reply streams into the thread
 * BEHIND the overlay, and the obvious alternative — closing on send, so the answer is visible — is
 * wrong for the thing people actually do, which is ask two or three questions about the same
 * document. So the viewer keeps its place, a line under the composer says where the reply went, and
 * Esc is the way out. The SELECTION is still spent (see `takeFileContext`): a paragraph that survived
 * the message it was attached to would silently ride along on the next one.
 *
 * WHY `send()` READS THIS STORE RATHER THAN TAKING AN ARGUMENT. The anchored composer is the same
 * `Composer.vue` the thread uses, and a second send path with its own attachment handling, its own
 * Stop button and its own error line is a second composer to keep in step. The context is attached by
 * `state/conversation.ts` when — and only when — this viewer is open, which is exactly when a message
 * is about the file: the overlay covers the thread, so there is no other composer to type into.
 */
import { computed, ref } from "vue";
import type { FileContext } from "../power/inspector-context.js";
import type { FileOp } from "../lib/file-preview.js";

export interface ViewerTarget {
  path: string;
  op?: FileOp;
}

/** What the body reported about the person's selection. */
export interface ViewerSelection {
  text: string;
  /** 1-based `[first, last]`, when the body could place it; `null` when it could not. */
  lines: [number, number] | null;
}

const target = ref<ViewerTarget | null>(null);
const picked = ref<ViewerSelection | null>(null);
const totalLines = ref<number | null>(null);

export const viewerTarget = computed(() => target.value);
export const viewerOpen = computed(() => target.value !== null);
export const viewerPath = computed(() => target.value?.path ?? null);
export const viewerSelection = computed(() => picked.value);
export const viewerTotalLines = computed(() => totalLines.value);

/** `selection (128 characters)` / `nothing selected` — the chip beside the anchored composer. */
export const viewerSelectionChip = computed(() => {
  const sel = picked.value;
  if (!sel || !sel.text.trim()) return null;
  const n = sel.text.length;
  return `selection (${n} ${n === 1 ? "character" : "characters"})`;
});

export function openViewer(next: ViewerTarget): void {
  // A second file replaces the first AND its selection: a paragraph picked in the email is not a
  // paragraph of the invoice.
  target.value = next;
  picked.value = null;
  totalLines.value = null;
}

export function closeViewer(): void {
  target.value = null;
  picked.value = null;
  totalLines.value = null;
}

/** The body tells the store how long the file is, so a line range has something to be out of. */
export function setViewerTotalLines(total: number | null): void {
  totalLines.value = total;
}

/**
 * What the person has selected right now. An empty or whitespace-only selection CLEARS rather than
 * storing an empty string — a click that collapses a selection has to take the chip away with it, or
 * the composer keeps promising to send something that is no longer highlighted.
 */
export function setViewerSelection(next: ViewerSelection | null): void {
  picked.value = next && next.text.trim() ? next : null;
}

export function clearViewerSelection(): void {
  picked.value = null;
}

/**
 * The context the next message carries, spent as it is read.
 *
 * The PATH survives (the viewer is still open on the same file, and the next question is still about
 * it); the SELECTION does not, for the reason `state/preview.ts` gives at length. `null` when nothing
 * is open, which is every message typed in the thread's own composer.
 */
export function takeFileContext(): FileContext | null {
  const open = target.value;
  if (!open) return null;
  const sel = picked.value;
  picked.value = null;
  return {
    path: open.path,
    ...(sel ? { text: sel.text, lines: sel.lines } : {}),
    total: totalLines.value,
  };
}

/** Test seam, and what a Restore calls: a new agent means the file on screen may not exist. */
export function resetViewer(): void {
  closeViewer();
}
