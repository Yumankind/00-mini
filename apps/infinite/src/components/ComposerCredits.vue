<script setup lang="ts">
/**
 * Shown whenever the brain answering next spends the Overblast workspace's credits
 * (`chipSpendsCredits`), on every screen size: the amount alone (`€12.34`), because on a phone the
 * strip is already an attach button, the chip and Send — the chip truncates first (`min-w-0` there),
 * this never does (`shrink-0` here). The full sentence is its tooltip and its accessible name.
 *
 * LOW is the warning colour, and a press opens the picker on the Overblast tile, open, where the
 * balance is said in full with its way out ("Add credits", or "Ask the workspace owner…").
 * Nothing is drawn until a wallet has been read: no placeholder figure, ever.
 */
import { computed } from "vue";
import { useT } from "../i18n/vue.js";
import { overblastCredits } from "../state/activate-brain.js";
import { chipSpendsCredits, pressCredits } from "../state/model-choice.js";

const { t } = useT();

const shown = computed(() => (chipSpendsCredits.value ? overblastCredits.value : null));
const label = computed(() => {
  const state = shown.value;
  if (!state) return "";
  const line = t("{amount} of AI credits", { amount: state.amount });
  return state.low ? `${line} — ${t("Too few AI credits left to keep going.")}` : line;
});
</script>

<template>
  <button
    v-if="shown"
    type="button"
    data-composer-credits
    class="h-7 shrink-0 flex items-center rounded-lg px-1.5 text-[11.5px] tabular-nums transition-colors hover:bg-[var(--color-panel-2)]"
    :class="shown.low ? 'text-[var(--color-amber)] font-medium' : 'text-[var(--color-ink-dim)]'"
    :title="label"
    :aria-label="label"
    @click="pressCredits()"
  >
    {{ shown.amount }}
  </button>
</template>
