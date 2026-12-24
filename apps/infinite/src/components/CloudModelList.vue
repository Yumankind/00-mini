<script setup lang="ts">
/**
 * THE MODELS A CONNECTED WORKSPACE RUNS — one list, drawn wherever the question is asked.
 *
 * The list is `activateAllModels`, read by `loadCloudModels`/`ensureCloudModels`, so this component
 * fetches nothing: whoever mounts it decides when a price list is worth a request.
 */
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { contextLine } from "../lib/brain-tile.js";
import { activateAllModels, activateBusy, activateListIsFloor, activateLoadingModels } from "../state/activate-brain.js";
import { modelRegion, pendingRegion, regionModels } from "../state/model-region.js";

withDefaults(defineProps<{ current?: string | null; disabled?: boolean }>(), { current: null, disabled: false });
const emit = defineEmits<{ (e: "pick", id: string): void }>();

const { t } = useT();

function pick(id: string, current: string | null | undefined): void {
  if (id === current) return;
  emit("pick", id);
}
</script>

<template>
  <div>
    <!-- The list could not be read, so it is the rows this brain always serves. One sentence, shared
         by every screen that draws the list, because it is the same list and the same failure. -->
    <p v-if="activateListIsFloor" class="text-[11px] text-[var(--color-amber)] leading-relaxed mb-1">
      {{ t("The full model list could not be read, so these are the ones this brain always serves.") }}
    </p>
    <p v-else-if="activateLoadingModels && !activateAllModels.length" class="text-[11px] text-[var(--color-ink-dim)] mb-1">
      {{ t("Loading…") }}
    </p>
    <!-- THE REGION'S SHELF (2026-09-23): only the models the chosen region serves, and a line when it
         serves none of this menu yet. `regionModels` is `activateAllModels` for Global. -->
    <p v-if="activateAllModels.length && !regionModels.length" class="text-[11px] text-[var(--color-ink-dim)] mb-1">
      {{ t("No model on this menu is served in the {region} yet.", { region: (pendingRegion ?? modelRegion).toUpperCase() }) }}
    </p>
    <div class="space-y-1 max-h-48 overflow-y-auto ia-scroll">
      <button
        v-for="{ row: model, unknown } in regionModels"
        :key="model.id"
        type="button"
        class="w-full text-left px-2.5 py-1.5 rounded-lg border"
        :class="
          model.id === current
            ? 'border-[var(--color-phosphor)] bg-[color-mix(in_srgb,var(--color-phosphor)_8%,transparent)]'
            : 'border-[var(--color-line)] hover:bg-[var(--color-panel-2)]'
        "
        :disabled="activateBusy || disabled"
        :title="activateBusy ? t('Saving…') : model.id"
        @click="pick(model.id, current)"
      >
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="text-[12px] font-medium">{{ model.name }}</span>
          <TablerIcon v-if="model.id === current" name="check" :size="12" class="text-[var(--color-phosphor)]" />
          <span
            v-if="model.recommended"
            class="text-[10px] px-1 rounded bg-[color-mix(in_srgb,var(--color-phosphor)_20%,transparent)] text-[var(--color-phosphor)]"
          >
            {{ t("Recommended") }}
          </span>
          <!-- How much it can be told at once, where the row said so. It is the second question after
               the price on a brain that is paid for by the token. -->
          <span v-if="contextLine(model.context)" class="text-[10px] px-1 rounded bg-[var(--color-line)] text-[var(--color-ink-dim)]">
            {{ contextLine(model.context) }}
          </span>
          <!-- The platform could not say whether the region serves it: offered, marked, and the proxy
               is the final judge. Never hidden: unknown is not "not available". -->
          <span v-if="unknown" class="text-[10px] px-1 rounded bg-[var(--color-line)] text-[var(--color-amber)]">
            {{ t("Region availability unconfirmed") }}
          </span>
        </div>
        <div v-if="model.provider || model.price" class="text-[11px] text-[var(--color-ink-dim)] mt-0.5">
          <template v-if="model.provider">{{ model.provider }}</template>
          <template v-if="model.provider && model.price"> · </template>
          <template v-if="model.price">
            {{
              t("{input} in / {output} out per million tokens", {
                input: model.price.input,
                output: model.price.output,
              })
            }}
          </template>
        </div>
      </button>
    </div>
  </div>
</template>
