<script setup lang="ts">
/**
 * The balance was already on the Overblast card — `refreshWallet` reads it beside the plan and the
 * channels — and it was a dead number: somebody who read "€0.40 left" on the card had nowhere to go
 * from there but the activation modal's step 4, which is a wizard they had already finished.
 *
 * SO THE SAME STEP IS OFFERED HERE, and it is literally the same call: `buyCredits(pack)` asks the
 * worker for a Stripe checkout for that pack and opens it, with this app's own `?credits=1` return
 * page (`state/activate-brain.ts`). The packs and their prices are the WORKER's — no pack is named on
 * this side, and a workspace whose packs could not be read is told that rather than shown a button
 * that buys something nobody priced.
 *
 * AND THE "OR" OF THE SENTENCE: one link to `<console>/ai-cloud`, carrying the workspace this browser
 * is actually on (`consoleUrl`'s `workspace=`), for everything a card in a phone-sized pane should
 * not try to answer. The path lives in `registry/overblast-link.ts` like every other console address.
 *
 */
import { computed, ref } from "vue";
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { aiCloudPageUrl } from "../registry/overblast-link.js";
import {
  activateBalance,
  activateBusy,
  activateBuyRefusal,
  activateCanBuyCredits,
  activatePacks,
  activateWorkspaceId,
  buyCredits,
} from "../state/activate-brain.js";

const { t } = useT();

/** The packs are shown on a press: a card opened to check a balance is not a shop window. */
const showPacks = ref(false);
const consoleHref = computed(() => aiCloudPageUrl(activateWorkspaceId.value));
</script>

<template>
  <div class="space-y-1.5">
    <div v-if="activateBalance" class="flex items-center gap-1.5 text-[11px] min-w-0">
      <span class="text-[var(--color-ink-dim)] shrink-0">{{ t("Credits") }}</span>
      <span class="min-w-0 truncate flex-1">{{ activateBalance }}</span>
      <button
        v-if="activateCanBuyCredits"
        type="button"
        class="ia-btn h-6 px-2 text-[10px] shrink-0"
        @click="showPacks = !showPacks"
      >
        {{ t("Top up") }}
      </button>
    </div>
    <p v-if="activateBuyRefusal" class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
      {{ t("Only the workspace owner can buy AI credits for this workspace.") }}
    </p>
    <template v-else-if="showPacks && activateCanBuyCredits">
      <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
        {{ t("Add AI credits to that workspace. Overblast prices the packs.") }}
      </p>
      <ul v-if="activatePacks.length" class="flex flex-col gap-1.5">
        <li v-for="pack in activatePacks" :key="pack.pack">
          <button
            type="button"
            class="ia-btn w-full text-left px-2.5 py-2 text-[11px]"
            :disabled="activateBusy"
            @click="buyCredits(pack.pack)"
          >
            <template v-if="pack.price">
              {{ t("Buy the {pack} pack for {price}", { pack: pack.pack, price: pack.price }) }}
            </template>
            <template v-else>{{ t("Buy the {pack} pack", { pack: pack.pack }) }}</template>
          </button>
        </li>
      </ul>
      <p v-else class="text-[11px] text-[var(--color-amber)] leading-relaxed">
        {{ t("Overblast is not offering any credit packs right now.") }}
      </p>
      <p class="text-[11px] text-[var(--color-ink-faint)] leading-relaxed">
        {{ t("Opens Overblast's checkout in a new tab, and it sends you back here when it is paid.") }}
      </p>
    </template>
    <a
      v-if="consoleHref"
      :href="consoleHref"
      target="_blank"
      rel="noopener noreferrer"
      class="inline-flex items-center gap-1 text-[11px] underline text-[var(--color-ink-faint)]"
    >
      {{ t("All Overblast options in the console") }}
      <TablerIcon name="external-link" :size="11" />
    </a>
  </div>
</template>
