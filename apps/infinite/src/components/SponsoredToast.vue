<script setup lang="ts">
/**
 * ONE LINE ABOUT A PAYMENT, in the place a person's eyes already are.
 *
 * IT IS `WebsiteToast.vue`'s TWIN, down to the class names: that file is where the app's one
 * transient notice was invented and what it says about six seconds and one line holds here. The
 * difference is that this one has nowhere to go, a payment is news and not a destination, so it is a
 * sentence and a dismiss rather than a sentence and an action.
 */
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { dismissSponsoredNotice, sponsoredNotice } from "../state/sponsored.js";

const { t } = useT();
</script>

<template>
  <div v-if="sponsoredNotice" class="ia-toast ia-rise">
    <button type="button" class="ia-toast-line" @click="dismissSponsoredNotice()">
      <!-- The sponsored brain's own icon (`ModelPicker.vue`'s `ICONS`), so the line is read as
           being about that brain and not about the workspace's credits. -->
      <TablerIcon name="sparkles" :size="13" class="text-[var(--color-phosphor)]" />
      <span class="truncate">{{ sponsoredNotice }}</span>
    </button>
    <button type="button" class="ia-toast-x" :title="t('Dismiss')" @click="dismissSponsoredNotice()">
      <TablerIcon name="x" :size="12" />
    </button>
  </div>
</template>
