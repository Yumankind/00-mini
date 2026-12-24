<script setup lang="ts">
/**
 * THE BALANCE, SAID IN FULL, inside the picker's Overblast tile (2026-09-24) — "€12.34 of AI
 * credits" — and, when it is too little to run, the plain sentence and the way out: the console's
 * credits page for this workspace, or, when this browser knows the person is not its owner, the
 * owner (only an owner buys workspace credits). The composer's amount opens the picker here.
 *
 * The figure and the currency are the worker's (`lib/credits-balance.ts`); nothing is priced here.
 */
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { overblastCredits, overblastCreditsAction } from "../state/activate-brain.js";

const { t } = useT();
</script>

<template>
  <div v-if="overblastCredits" class="space-y-1" data-overblast-credits>
    <div
      class="text-[11.5px] tabular-nums"
      :class="overblastCredits.low ? 'text-[var(--color-amber)] font-medium' : 'text-[var(--color-ink)]'"
    >
      {{ t("{amount} of AI credits", { amount: overblastCredits.amount }) }}
    </div>
    <template v-if="overblastCredits.low">
      <p class="text-[11px] text-[var(--color-amber)] leading-relaxed">{{ t("Too few AI credits left to keep going.") }}</p>
      <a
        v-if="overblastCreditsAction?.kind === 'add'"
        :href="overblastCreditsAction.href"
        target="_blank"
        rel="noopener noreferrer"
        class="ia-btn ia-btn-primary w-full h-8 text-[11px] inline-flex items-center justify-center gap-1.5"
      >
        {{ t("Add credits") }}
        <TablerIcon name="external-link" :size="12" />
      </a>
      <p v-else-if="overblastCreditsAction?.kind === 'ask'" class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
        {{ t("Ask the workspace owner to add credits") }}
      </p>
    </template>
  </div>
</template>
