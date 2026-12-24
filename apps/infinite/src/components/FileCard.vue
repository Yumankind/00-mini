<script setup lang="ts">
/**
 * A DOCUMENT THE AGENT JUST WROTE, IN THE THREAD.
 *
 * "Write a short email to Ana" used to end as one grey line saying `Edited 1 file`. The email existed
 * and was invisible: to read it a person opened the workspace, found the tree, found the file and
 * read it in an editor. This is the card that ends that — the first twelve lines of what was written,
 * in the conversation, where the request was made.
 *
 * IT READS THE FILE, IT DOES NOT REPLAY THE TOOL. The tool's output says "Wrote 12 lines"; the
 * arguments that carried the content are long gone (`lib/conversation.ts` explains why the reducer
 * does not keep them). So the card reads the CURRENT file through the same `AgentFs` the tools use,
 * at mount, which is also the right answer when a later turn edited it: a card showing what was
 * written an hour ago next to a file that says something else is a card that lies. When the read
 * fails — the agent moved the file, or a turn deleted it — the tool's own output is the fallback and
 * the card says which it is showing.
 *
 * THE WHOLE CARD OPENS THE VIEWER, EXCEPT WHEN IT DOES NOT. A click opens the full-screen reader,
 * because that is what a person means by clicking a preview. Two clicks do not: a click that ENDS A
 * DRAG over the excerpt is somebody selecting a sentence to copy, and a click on a button in the
 * footer is that button. Both are checked before the overlay opens, because an overlay that eats a
 * half-made selection is worse than no overlay.
 */
import { computed, onMounted, ref } from "vue";
import MarkdownBlock from "./MarkdownBlock.vue";
import TablerIcon from "./TablerIcon.vue";
import { fileOpLabel } from "../lib/activity.js";
import {
  PREVIEW_MAX_BYTES,
  excerpt,
  fencedExcerpt,
  kindLabel,
  kindOf,
  lineCountOf,
  linesLabel,
  moreLabel,
  titleOf,
  type FileRef,
} from "../lib/file-preview.js";
import { formatSize } from "../lib/files-tree.js";
import { agent } from "../state/agent.js";
import { openViewer } from "../state/viewer.js";
import { useT } from "../i18n/vue.js";

const props = defineProps<{ file: FileRef }>();
const { t } = useT();

const text = ref<string | null>(null);
const oversize = ref<number | null>(null);
const fromDetail = ref(false);
const failure = ref<string | null>(null);
/**
 * THE FILE IS NOT THERE, as distinct from a read that failed (2026-09-24). Only an answer of "no such
 * file" from `stat` earns "no longer in the workspace"; a read that throws on a file that IS there
 * says it could not be read and why. The card used to say the first for both, and said it about a
 * file the agent had just written.
 */
const missing = ref(false);
const copied = ref(false);

const kind = computed(() => kindOf(props.file.path));
const cut = computed(() => excerpt(text.value ?? "", { lines: 12, chars: 800 }));
const total = computed(() => (text.value === null ? 0 : lineCountOf(text.value)));

/**
 * Markdown is rendered as markdown; everything with a language goes through the SAME renderer inside
 * a fence, which is how the excerpt gets the highlighter without this component knowing the
 * highlighter exists. Plain text is a `<pre>`: a paragraph of an email is not code and colouring it
 * would be an invention.
 */
const body = computed(() => {
  if (kind.value === "markdown") return cut.value.text;
  return fencedExcerpt(props.file.path, cut.value.text);
});

onMounted(async () => {
  const owned = agent.value;
  if (!owned) return;
  try {
    const stat = await owned.fs.stat(props.file.path);
    if (!stat) missing.value = true;
    if (stat && stat.size > PREVIEW_MAX_BYTES) {
      oversize.value = stat.size;
      text.value = "";
      return;
    }
    text.value = await owned.fs.readText(props.file.path);
  } catch (err) {
    // The file is gone, or was never there. The tool's own output is the honest second best, and the
    // card says so rather than passing it off as the file.
    failure.value = err instanceof Error ? err.message : String(err);
    if (props.file.detail) {
      text.value = props.file.detail;
      fromDetail.value = true;
    }
  }
});

function open(): void {
  openViewer({ path: props.file.path, op: props.file.op });
}

/** A click that ended a drag is a selection, not a request to open anything. */
function onClick(event: MouseEvent): void {
  if ((event.target as HTMLElement | null)?.closest("button, a")) return;
  if ((window.getSelection()?.toString() ?? "").trim()) return;
  open();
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
</script>

<template>
  <div
    class="fv-card rounded-xl border border-[var(--color-line)] overflow-hidden"
    :style="{ background: 'var(--color-card)' }"
    role="button"
    tabindex="0"
    :aria-label="`Open ${file.path}`"
    @click="onClick"
    @keydown.enter.prevent="open()"
    @keydown.space.prevent="open()"
  >
    <div class="flex items-center gap-2 px-3 py-2 border-b border-[var(--color-line)]">
      <TablerIcon name="file-text" :size="14" class="shrink-0 text-[var(--color-ink-faint)]" />
      <span class="text-[12.5px] font-medium truncate">{{ titleOf(file.path) }}</span>
      <span class="fv-badge shrink-0">{{ kindLabel(file.path) }}</span>
      <span class="ml-auto text-[11px] font-mono text-[var(--color-ink-faint)] truncate max-w-[45%]" :title="file.path">
        {{ file.path }}
      </span>
    </div>

    <!-- Too big to put on a screen: said plainly, with the door to the editor still open. -->
    <p v-if="oversize !== null" class="px-3 py-3 text-[12px] text-[var(--color-amber)]">
      {{ formatSize(oversize) }} — too big to preview here.
    </p>
    <p v-else-if="text === null && failure && missing" class="px-3 py-3 text-[12px] text-[var(--color-ink-dim)]">
      This file is no longer in the workspace.
    </p>
    <p v-else-if="text === null && failure" class="px-3 py-3 text-[12px] text-[var(--color-ink-dim)] break-words">
      {{ t("This file could not be read: {reason}", { reason: failure }) }}
    </p>
    <div v-else-if="text === null" class="px-3 py-3 text-[12px] text-[var(--color-ink-faint)] ia-pulse">Reading…</div>
    <div v-else class="fv-excerpt px-3 py-2.5">
      <pre v-if="kind === 'text'" class="fv-pre text-[12px] leading-[1.6]">{{ cut.text }}</pre>
      <MarkdownBlock v-else :text="body" small />
    </div>

    <div class="flex items-center gap-2 px-3 py-2 border-t border-[var(--color-line)] text-[11px]">
      <button type="button" class="ia-btn h-6 px-2 rounded-lg text-[11px]" @click="open()">Open</button>
      <span class="text-[var(--color-ink-faint)]">
        {{ kindLabel(file.path) }} · {{ fileOpLabel(file.op) }}
        <template v-if="text !== null && oversize === null"> · {{ linesLabel(total) }}</template>
        <template v-if="moreLabel(cut)"> · {{ moreLabel(cut) }} not shown</template>
      </span>
      <button
        v-if="text"
        type="button"
        class="ml-auto shrink-0 flex items-center gap-1 text-[var(--color-ink-dim)] hover:text-[var(--color-ink)]"
        @click="copyAll()"
      >
        <TablerIcon name="copy" :size="12" />
        {{ copied ? "Copied" : "Copy" }}
      </button>
    </div>

    <p v-if="fromDetail" class="px-3 pb-2 text-[11px] text-[var(--color-amber)]">
      Showing what the tool reported — the file itself could not be read.
    </p>
  </div>
</template>
