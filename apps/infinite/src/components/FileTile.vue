<script setup lang="ts">
/**
 * The rich `FileCard` stays for what the agent WROTE or EDITED — that is the thing a person asked
 * for. A read is context: the icon, the path, a quiet "read" and the line count, and a press opens
 * the same full-screen viewer the card's Open does. `lib/activity.ts` (`fileViews`) decides which
 * file gets which look.
 *
 * The whole line is one button whose label names the file, so a screen reader hears "Open
 * notes/today.md" and a keyboard reaches it like any other control. On a narrow screen the FOLDER
 * part of the path gives way first (an ellipsis in the middle, `tilePath`), so the name stays
 * readable and nothing scrolls sideways.
 *
 * The line count is read at mount, through the same `AgentFs` the card reads with, and only for a
 * file small enough to preview; a file that cannot be read simply shows no count — the line is still
 * a way to open it, and the viewer says what is wrong.
 */
import { computed, onMounted, ref } from "vue";
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { PREVIEW_MAX_BYTES, lineCountOf, tilePath, type FileRef } from "../lib/file-preview.js";
import { agent } from "../state/agent.js";
import { openViewer } from "../state/viewer.js";

const props = defineProps<{ file: FileRef }>();
const { t, tn } = useT();

const parts = computed(() => tilePath(props.file.path));
const lines = ref<number | null>(null);

onMounted(async () => {
  const owned = agent.value;
  if (!owned) return;
  try {
    const stat = await owned.fs.stat(props.file.path);
    if (!stat || stat.size > PREVIEW_MAX_BYTES) return;
    lines.value = lineCountOf(await owned.fs.readText(props.file.path));
  } catch {
    lines.value = null;
  }
});

function open(): void {
  openViewer({ path: props.file.path, op: props.file.op });
}
</script>

<template>
  <button
    type="button"
    class="file-tile w-full min-w-0 flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] hover:bg-[var(--color-panel)] transition-colors"
    :aria-label="t('Open {path}', { path: file.path })"
    :title="file.path"
    @click="open()"
  >
    <TablerIcon name="file-text" :size="13" class="shrink-0 text-[var(--color-ink-faint)]" />
    <span class="min-w-0 flex-1 flex font-mono text-[11.5px] text-[var(--color-ink-dim)]">
      <span v-if="parts.dir" class="min-w-0 truncate shrink-[10]">{{ parts.dir }}</span>
      <span class="min-w-0 truncate text-[var(--color-ink)]">{{ parts.name }}</span>
    </span>
    <span class="shrink-0 text-[11px] text-[var(--color-ink-faint)]">
      {{ t("read") }}<template v-if="lines !== null"> · {{ tn(lines, "{n} line", "{n} lines") }}</template>
    </span>
  </button>
</template>
