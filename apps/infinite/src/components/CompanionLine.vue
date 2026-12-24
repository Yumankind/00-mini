<script setup lang="ts">
/**
 * THE ONE LINE ABOUT THIS COMPUTER — wherever it is said.
 *
 * The card in Connections and the brain picker behind the composer's chip both have to answer "is
 * 00 on this computer there?", and before this only the card did — so the picker, which is where the
 * question actually comes up, showed nothing at all while the probe quietly gave up behind it.
 *
 * WHAT IS HERE AND WHAT IS NOT. The state → kind mapping is `lib/companion-line.ts`, pure and
 * tested; the ladder is `companion/schedule.ts`; this file is the WORDS, and it is the only place
 * they exist, because `t()` needs a literal at the call site (scripts/i18n-keys.mjs reads these) and
 * a second copy of a sentence is a second sentence the day one of them is edited.
 *
 * THE BUTTON IS PART OF THE LINE, not a decision each screen makes: `retry` comes off the state, so
 * a screen cannot offer Retry while the probe is still climbing, and cannot fail to offer it once it
 * has stopped.
 */
import { computed } from "vue";
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { companionLineState, retryCompanion } from "../state/companion.js";

const { t } = useT();

const line = computed(() => companionLineState.value);

const TONE_CLASS = {
  ok: "text-[var(--color-phosphor)]",
  busy: "text-[var(--color-ink-dim)]",
  warn: "text-[var(--color-amber)]",
  off: "text-[var(--color-ink-dim)]",
} as const;

/** The words. One `t()` literal per kind, which is what makes them extractable. */
const text = computed(() => {
  switch (line.value.kind) {
    case "looking":
      return t("Looking for 00 on this computer…");
    case "gave-up":
      return t("00 on this computer is not answering. Start it and retry.");
    case "found":
      return t("00 on this computer is running — connect it in Connections.");
    case "connected":
      return t("Connected");
    default:
      return "";
  }
});
</script>

<template>
  <div v-if="line.kind !== 'hidden'" class="flex items-center gap-1.5 flex-wrap text-[11px]">
    <TablerIcon name="plug-connected" :size="13" class="shrink-0" :class="TONE_CLASS[line.tone]" />
    <span :class="[TONE_CLASS[line.tone], line.kind === 'looking' ? 'ia-pulse' : '']">{{ text }}</span>
    <button
      v-if="line.retry"
      type="button"
      class="ia-btn h-6 px-2 text-[10px] ms-auto shrink-0"
      @click.stop="retryCompanion()"
    >
      {{ t("Retry") }}
    </button>
  </div>
</template>
