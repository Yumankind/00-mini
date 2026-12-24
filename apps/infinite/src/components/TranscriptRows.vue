<script setup lang="ts">
/**
 * A VISITOR'S CONVERSATION WITH THE PANEL ON A WEBSITE — the two looks, written once.
 *
 * It is the thread's own pair (ThreadPane.vue): a right-aligned soft bubble for the person, full width
 * and no bubble for the agent, a quiet italic line for a status. A THIRD look for "a conversation
 * somebody else had" would be a second way of drawing the same thing at the same reader.
 *
 * It exists as a component rather than as markup in the two places that need it because there are now
 * two: the website thread in the thread column, and anything else that shows a transcript later. The
 * rows themselves come from `transcriptRows` (`lib/inbox.ts`), which is where the tolerant reading of
 * whatever the worker was handed lives.
 */
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { elementLine, type InboxElement, type TranscriptRow } from "../lib/inbox.js";

const { t } = useT();

const props = defineProps<{
  rows: TranscriptRow[];
  /**
   * WHAT THE VISITOR POINTED AT, when this conversation is feedback (`capabilities.feedback`).
   *
   * Drawn ONCE, above the rows, because the element is a fact about the whole exchange rather than about
   * one line of it — the transcript that travels is a rendering of `visitor:`/`agent:` lines and carries
   * no per-row descriptor, so pinning the card to a row would be pinning it to a guess. Absent on every
   * conversation that is not feedback, which is most of them.
   */
  element?: InboxElement | null;
}>();

const line = (): string | null => elementLine({ element: props.element ?? null }, t);
</script>

<template>
  <div
    v-if="line()"
    class="flex items-center gap-2 text-[11px] text-[var(--color-ink-dim)] border-s-2 ps-2"
    :style="{ borderColor: 'var(--color-amber)' }"
  >
    <TablerIcon name="pointer" :size="12" class="shrink-0 text-[var(--color-amber)]" />
    <span class="truncate">{{ line() }}</span>
  </div>
  <template v-for="(row, index) in rows" :key="`t${index}`">
    <div v-if="row.who === 'visitor'" class="flex justify-end">
      <div
        class="max-w-[85%] rounded-2xl rounded-ee-md px-3.5 py-2.5 text-[13px] whitespace-pre-wrap break-words"
        :style="{ background: 'var(--color-panel)' }"
      >
        {{ row.text }}
      </div>
    </div>
    <div v-else-if="row.who === 'agent'" class="text-[13px] leading-relaxed whitespace-pre-wrap break-words">
      {{ row.text }}
    </div>
    <div v-else class="text-[11px] text-[var(--color-ink-faint)] italic">{{ row.text }}</div>
  </template>
</template>
