<script setup lang="ts">
/**
 * Drawn only beside the Overblast brain, the one on AI credits. What a press MEANS (save it, or wait
 * for a model the region serves) is `state/model-region.ts`'s. The note under it says what the region
 * does NOT govern, in the Mac's words: an on-device model never leaves this device, so it has no region.
 *
 * NOT IN THE EMBED. 00 Mini for Websites answers on the site owner's brain, never the visitor's
 * choice; `test/embed/tool-allowlist.test.ts` keeps this control and the header out of it.
 */
import { computed } from "vue";
import { pinnedModelRegion } from "@00/shared";
import { useT } from "../i18n/vue.js";
import { REGION_CHOICES } from "../lib/model-region.js";
import { chooseModelRegion, modelRegion, pendingRegion, regionNote, regionSaving } from "../state/model-region.js";

defineProps<{ disabled?: boolean }>();

const { t } = useT();

const shown = computed(() => pendingRegion.value ?? modelRegion.value);

const explanation = computed(() => {
  switch (pinnedModelRegion(shown.value)) {
    case "eu":
      return t("EU: requests are processed in the EU by providers located there. Only models served in the EU are listed.");
    case "us":
      return t("US: requests are processed in the US by providers located there. Only models served in the US are listed.");
    default:
      return t("Global: requests go to whichever provider serves the model, wherever it is.");
  }
});

function label(id: string, fallback: string): string {
  return id === "global" ? t("Global") : fallback;
}
</script>

<template>
  <div class="space-y-1" data-model-region>
    <div class="flex items-center gap-2 flex-wrap">
      <span class="ia-label font-pixel">{{ t("Region") }}</span>
      <div class="inline-flex rounded-lg border border-[var(--color-line)] overflow-hidden" role="radiogroup" :aria-label="t('Region')">
        <button
          v-for="c in REGION_CHOICES"
          :key="c.id"
          type="button"
          role="radio"
          :aria-checked="shown === c.id"
          :disabled="disabled || regionSaving"
          class="px-2 h-6 text-[10px] disabled:opacity-40"
          :class="
            shown === c.id
              ? pendingRegion === c.id
                ? 'bg-[var(--color-panel-2)] text-[var(--color-amber)]'
                : 'bg-[var(--color-phosphor)] text-[var(--color-on-ink)]'
              : 'text-[var(--color-ink-dim)] hover:text-[var(--color-ink)]'
          "
          @click="chooseModelRegion(c.id)"
        >
          {{ label(c.id, c.label) }}
        </button>
      </div>
    </div>
    <p class="text-[11px] text-[var(--color-ink-dim)] leading-snug">{{ explanation }}</p>
    <p v-if="regionNote" class="text-[11px] text-[var(--color-amber)] leading-snug">{{ regionNote }}</p>
    <p class="text-[10px] text-[var(--color-ink-faint)] leading-snug">
      {{ t("Applies to this agent's models on AI credits. A local model never leaves this device, so it has no region.") }}
    </p>
  </div>
</template>
