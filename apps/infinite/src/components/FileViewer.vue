<script setup lang="ts">
/**
 * THE FULL-SCREEN READER — a document, selectable, with a composer anchored to its bottom edge.
 *
 * THE THREE BODIES, and why there is no fourth. Markdown renders through the app's own renderer with
 * a toggle to the source, because a person reading an email wants the email and a person fixing its
 * front-matter wants the characters. Code and plain text are a `<pre>` beside a gutter, coloured by
 * `lib/highlight.ts` — one shared scroll, and the gutter is `user-select: none` so copying a
 * paragraph does not copy the line numbers with it. HTML is SOURCE by default with a Preview toggle
 * that renders it in an opaque `srcdoc` iframe with `sandbox="allow-scripts"` and nothing else —
 * the same pair of flags `PreviewPane` uses and for the same reason: `allow-scripts` with
 * `allow-same-origin` would let the page reach this origin's storage, which is the agent's storage.
 *
 * THE SELECTION IS THE POINT. `selectionchange` is watched while the overlay is open; a selection
 * inside the body raises a pill over it ("Ask about this", "Copy") and fills the chip beside the
 * composer. Where the selection sits in the file is worked out by looking the text up in the source —
 * honest when it is unique and `null` when it is not, which is better than a rendered-DOM offset
 * that is wrong in a way nobody can see.
 *
 * SENDING KEEPS THE VIEWER OPEN. `state/viewer.ts` says why: people ask two or three things about one
 * document. The reply streams into the thread behind the overlay and a line under the composer says
 * so, rather than the overlay vanishing mid-read.
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import Composer from "./Composer.vue";
import MarkdownBlock from "./MarkdownBlock.vue";
import TablerIcon from "./TablerIcon.vue";
import { highlight } from "../lib/highlight.js";
import {
  PREVIEW_MAX_BYTES,
  kindLabel,
  kindOf,
  langOf,
  lineCountOf,
  linesLabel,
  locateLines,
  titleOf,
} from "../lib/file-preview.js";
import { formatSize } from "../lib/files-tree.js";
import { gutter } from "../power/editor.js";
import { agent } from "../state/agent.js";
import { reveal } from "../state/files.js";
import { openWorkspace, setPower } from "../state/layout.js";
import {
  closeViewer,
  setViewerSelection,
  setViewerTotalLines,
  viewerOpen,
  viewerPath,
  viewerSelection,
  viewerTarget,
} from "../state/viewer.js";

const shell = ref<HTMLElement | null>(null);
const bodyEl = ref<HTMLElement | null>(null);
const composer = ref<InstanceType<typeof Composer> | null>(null);

const text = ref<string | null>(null);
const failure = ref<string | null>(null);
const raw = ref(false);
const rendered = ref(false);
const copied = ref(false);
const pill = ref<{ x: number; y: number } | null>(null);

const path = computed(() => viewerPath.value ?? "");
const kind = computed(() => (path.value ? kindOf(path.value) : "text"));
const total = computed(() => (text.value === null ? 0 : lineCountOf(text.value)));
const numbers = computed(() => gutter(text.value ?? ""));
const coloured = computed(() => highlight(text.value ?? "", langOf(path.value)));
/** Markdown shows rendered unless the person asked for the source; HTML is the other way round. */
const showSource = computed(() => (kind.value === "html" ? !rendered.value : raw.value));

async function load(): Promise<void> {
  const owned = agent.value;
  const target = path.value;
  text.value = null;
  failure.value = null;
  raw.value = false;
  rendered.value = false;
  if (!owned || !target) return;
  try {
    const stat = await owned.fs.stat(target);
    if (stat && stat.size > PREVIEW_MAX_BYTES) {
      failure.value = `${formatSize(stat.size)} — too big to open here. The Files pane will still show its head.`;
      return;
    }
    text.value = await owned.fs.readText(target);
    setViewerTotalLines(lineCountOf(text.value));
  } catch (err) {
    failure.value = err instanceof Error ? err.message : String(err);
  }
}

/**
 * Where a selection sits in the source — `lib/file-preview.ts` does the work, because a DOM range in
 * the RENDERED view has no offset back into the file and the matching is worth asserting on.
 */
function rangeOf(selected: string): [number, number] | null {
  return text.value ? locateLines(text.value, selected) : null;
}

function onSelectionChange(): void {
  const host = bodyEl.value;
  const sel = window.getSelection();
  if (!host || !sel || sel.rangeCount === 0 || sel.isCollapsed) {
    setViewerSelection(null);
    pill.value = null;
    return;
  }
  const range = sel.getRangeAt(0);
  if (!host.contains(range.commonAncestorContainer)) return;
  const selected = sel.toString();
  if (!selected.trim()) {
    setViewerSelection(null);
    pill.value = null;
    return;
  }
  setViewerSelection({ text: selected, lines: rangeOf(selected) });
  const box = range.getBoundingClientRect();
  pill.value = { x: box.left + box.width / 2, y: box.top };
}

async function copyAll(): Promise<void> {
  try {
    await navigator.clipboard.writeText(text.value ?? "");
    copied.value = true;
  } catch {
    copied.value = false;
  }
  window.setTimeout(() => {
    copied.value = false;
  }, 1400);
}

async function copySelection(): Promise<void> {
  const selected = window.getSelection()?.toString() ?? "";
  if (!selected) return;
  await navigator.clipboard.writeText(selected).catch(() => undefined);
  pill.value = null;
}

/** The pill's other half: the selection is already in the store, so this only moves the cursor. */
function askAbout(): void {
  pill.value = null;
  composer.value?.focus();
}

function openInEditor(): void {
  const target = path.value;
  closeViewer();
  setPower(true);
  openWorkspace("editor");
  void reveal(target);
}

/** Esc closes; Tab is kept inside, which is what makes this a dialog and not a layer over one. */
function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.preventDefault();
    closeViewer();
    return;
  }
  if (event.key !== "Tab") return;
  const host = shell.value;
  if (!host) return;
  const focusable = Array.from(
    host.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'),
  ).filter((el) => el.offsetParent !== null || el === document.activeElement);
  if (!focusable.length) return;
  const first = focusable[0]!;
  const last = focusable[focusable.length - 1]!;
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

watch(
  () => viewerTarget.value?.path ?? null,
  async (next) => {
    if (!next) {
      document.removeEventListener("selectionchange", onSelectionChange);
      pill.value = null;
      return;
    }
    document.addEventListener("selectionchange", onSelectionChange);
    await load();
    await nextTick();
    shell.value?.focus();
  },
  { immediate: true },
);

/**
 * THE HIGHLIGHT GOES WHEN THE SELECTION GOES.
 *
 * The store spends the selection on the message it was attached to (`state/viewer.ts`), and the
 * browser's own highlight knows nothing about that: left alone, the paragraph stays visibly selected,
 * the next `selectionchange` re-reports it, and the chip comes back for a selection the person
 * believes they have already sent. Collapsing the range here keeps the two halves saying the same
 * thing — including when the chip's ✕ is what cleared it, where taking the highlight away IS the
 * feedback that the ✕ worked.
 */
watch(viewerSelection, (next) => {
  if (next) return;
  const host = bodyEl.value;
  const sel = window.getSelection();
  if (!host || !sel || sel.rangeCount === 0 || sel.isCollapsed) return;
  if (host.contains(sel.getRangeAt(0).commonAncestorContainer)) sel.removeAllRanges();
});

onBeforeUnmount(() => document.removeEventListener("selectionchange", onSelectionChange));
</script>

<template>
  <Teleport to="body">
    <div v-if="viewerOpen" class="fv-backdrop" @mousedown.self="closeViewer()">
      <div
        ref="shell"
        class="fv-shell"
        role="dialog"
        aria-modal="true"
        :aria-label="path"
        tabindex="-1"
        @keydown="onKeydown"
      >
        <header class="fv-head">
          <TablerIcon name="file-text" :size="15" class="shrink-0 text-[var(--color-ink-faint)]" />
          <div class="min-w-0">
            <div class="text-[13px] font-medium truncate">{{ titleOf(path) }}</div>
            <div class="text-[11px] font-mono text-[var(--color-ink-faint)] truncate">
              {{ path }}<template v-if="total"> · {{ linesLabel(total) }}</template>
            </div>
          </div>
          <span class="fv-badge shrink-0">{{ kindLabel(path) }}</span>

          <div class="ml-auto flex items-center gap-1.5 shrink-0">
            <button
              v-if="kind === 'markdown'"
              type="button"
              class="ia-btn h-7 px-2.5 text-[11px] rounded-lg"
              @click="raw = !raw"
            >
              {{ raw ? "Rendered" : "Source" }}
            </button>
            <button
              v-else-if="kind === 'html'"
              type="button"
              class="ia-btn h-7 px-2.5 text-[11px] rounded-lg"
              @click="rendered = !rendered"
            >
              {{ rendered ? "Source" : "Preview" }}
            </button>
            <button type="button" class="ia-btn h-7 px-2.5 text-[11px] rounded-lg" @click="copyAll()">
              {{ copied ? "Copied" : "Copy all" }}
            </button>
            <button type="button" class="ia-btn h-7 px-2.5 text-[11px] rounded-lg fv-hide-sm" @click="openInEditor()">
              Open in editor
            </button>
            <button type="button" class="ia-btn w-8 h-8 rounded-full" title="Close" @click="closeViewer()">
              <TablerIcon name="x" :size="15" />
            </button>
          </div>
        </header>

        <div ref="bodyEl" class="fv-body ia-scroll">
          <p v-if="failure" class="p-4 text-[12.5px] text-[var(--color-amber)]">{{ failure }}</p>
          <p v-else-if="text === null" class="p-4 text-[12.5px] text-[var(--color-ink-faint)] ia-pulse">Reading…</p>

          <!-- HTML, rendered: an opaque frame that can run scripts and reach nothing. -->
          <iframe
            v-else-if="kind === 'html' && !showSource"
            class="fv-frame"
            title="Preview"
            :srcdoc="text"
            sandbox="allow-scripts"
          />

          <!-- Markdown, rendered. -->
          <div v-else-if="kind === 'markdown' && !showSource" class="fv-prose">
            <MarkdownBlock :text="text" />
          </div>

          <!-- Everything else, and every "Source": the file, numbered, selectable. -->
          <div v-else class="fv-code-wrap">
            <pre class="fv-gutter" aria-hidden="true">{{ numbers }}</pre>
            <pre v-if="kind === 'text'" class="fv-code">{{ text }}</pre>
            <pre v-else class="fv-code"><code v-html="coloured" /></pre>
          </div>
        </div>

        <!-- Over the selection on a desk; a bar above the composer on a phone (see style.css). -->
        <div
          v-if="pill"
          class="fv-pill"
          :style="{ left: `${pill.x}px`, top: `${pill.y}px` }"
        >
          <button type="button" @click="askAbout()">
            <TablerIcon name="message-2" :size="12" />
            Ask about this
          </button>
          <span class="fv-pill-sep" />
          <button type="button" @click="copySelection()">
            <TablerIcon name="copy" :size="12" />
            Copy
          </button>
        </div>

        <footer class="fv-foot">
          <Composer ref="composer" compact anchored />
        </footer>
      </div>
    </div>
  </Teleport>
</template>
