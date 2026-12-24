<script setup lang="ts">
/**
 * WHAT A BRAIN NEEDS, AS A BUTTON — drawn on its card in the composer's picker and in Connections.
 *
 * A SIBLING OF THE TILE'S HEADER, NEVER INSIDE IT: the header is itself a button (it folds the tile),
 * and a button inside a button is markup a browser is allowed to take apart.
 */
import { computed } from "vue";
import TablerIcon from "./TablerIcon.vue";
import { needAction } from "../lib/brain-need.js";
import type { BrainCard } from "../state/connections.js";
import { pressBrainNeed } from "../state/brain-need.js";
import { activateError } from "../state/activate-brain.js";
import { sponsoredError } from "../state/sponsored.js";

const props = defineProps<{ card: BrainCard }>();

const action = computed(() => (props.card.need ? needAction(props.card.peer.id, props.card.need) : null));
/** A sign-in that could not start says why, under the button that tried. */
const failure = computed(() => {
  if (props.card.need !== "sign-in") return null;
  if (props.card.peer.id === "overblast") return activateError.value;
  if (props.card.peer.id === "sponsored") return sponsoredError.value;
  return null;
});
</script>

<template>
  <div v-if="action" class="space-y-1">
    <button
      type="button"
      class="ia-btn ia-btn-primary w-full h-8 text-[11px] inline-flex items-center justify-center gap-1.5"
      :data-need="card.need"
      :title="card.status"
      @click="pressBrainNeed(card)"
    >
      <TablerIcon :name="action.icon" :size="12" />
      {{ action.label }}
    </button>
    <p v-if="failure" class="text-[11px] text-[var(--color-red)]">{{ failure }}</p>
  </div>
</template>
