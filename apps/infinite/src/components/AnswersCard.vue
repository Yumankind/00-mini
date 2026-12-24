<script setup lang="ts">
/**
 * A PERSON'S ANSWERS TO THE AGENT'S FORM, as they read them — never as the JSON the agent reads.
 *
 * The message itself is a ```00-answers block (`lib/ask-form.ts`, `answersMessage`), because the
 * agent reads its answers by id and a session reopened later must replay exactly what was sent. The
 * thread draws that block as the questions and what came back, in the person's own bubble, and keeps
 * whatever they wrote around the block (a hand-typed note after it) as ordinary text under it.
 */
import { computed } from "vue";
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { summaryLines, type AskAnswer } from "../lib/ask-form.js";

const props = defineProps<{ answers: AskAnswer[]; remainder?: string }>();
const { t } = useT();
const lines = computed(() => summaryLines(props.answers));
</script>

<template>
  <div class="rounded-2xl rounded-ee-md px-3.5 py-2.5 text-[13px] min-w-0" :style="{ background: 'var(--color-panel)' }">
    <div class="flex items-center gap-1.5 text-[11px] text-[var(--color-ink-faint)]">
      <TablerIcon name="checklist" :size="12" class="shrink-0" />
      {{ t("Your answers") }}
    </div>
    <dl class="mt-1.5 space-y-1.5">
      <div v-for="line in lines" :key="line.id" class="min-w-0">
        <dt class="text-[12px] text-[var(--color-ink-dim)] break-words">{{ line.prompt }}</dt>
        <dd class="break-words whitespace-pre-wrap" :class="line.skipped ? 'text-[var(--color-ink-faint)] italic' : ''">
          {{ line.skipped ? t("Skipped") : line.value }}
        </dd>
      </div>
    </dl>
    <p v-if="remainder" class="mt-2 whitespace-pre-wrap break-words">{{ remainder }}</p>
  </div>
</template>
