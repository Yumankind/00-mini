<script setup lang="ts">
/**
 * The last block is the honesty block: whatever is standing in for a real implementation is named
 * here, from the same list the runtime bootstrap fills. It appears only when there IS something to
 * name (QA 2026-09-11, R8): a permanent section headed "What is real", ending "Everything on this
 * screen is the real implementation", is a note to a reviewer rather than product copy — the good
 * case is a screen that says nothing, because nothing is standing in.
 */
import BackupPanel from "./BackupPanel.vue";
import BrainCards from "./BrainCards.vue";
import CompanionCard from "./CompanionCard.vue";
import MacConnectCard from "./MacConnectCard.vue";
import TablerIcon from "./TablerIcon.vue";
import VaultPanel from "./VaultPanel.vue";
import { useT } from "../i18n/vue.js";
import { profile, stubs } from "../state/agent.js";
import { askForReceive, forgetMoveReceipt, moveReceipt, twoLiveCopies } from "../state/move.js";
import { receiptLine } from "../lib/move.js";

defineEmits<{ (e: "move"): void; (e: "website"): void }>();

const { t } = useT();

</script>

<template>
  <div class="h-full ia-scroll">
    <div class="max-w-lg mx-auto px-3 sm:px-5 py-5 space-y-6">
      <div class="flex items-center gap-3">
        <div class="text-2xl">{{ profile?.emoji ?? "🟢" }}</div>
        <div class="min-w-0">
          <div class="text-[15px] font-semibold tracking-tight truncate">
            {{ profile?.displayName ?? t("Your agent") }}
          </div>
          <div class="text-[11px] text-[var(--color-ink-faint)] font-mono truncate">{{ profile?.id }}</div>
        </div>
      </div>

      <div v-if="twoLiveCopies && moveReceipt" class="panel px-3 py-3 space-y-2">
        <div class="flex items-start gap-2">
          <TablerIcon name="alert-triangle" :size="15" class="mt-0.5 shrink-0 text-[var(--color-amber)]" />
          <div class="min-w-0 text-[11px] leading-relaxed text-[var(--color-amber)]">
            {{ receiptLine(moveReceipt) }} {{ t("Two copies of an agent drift apart and nothing merges them.") }}
          </div>
        </div>
        <button type="button" class="ia-btn w-full h-8 text-[11px]" @click="forgetMoveReceipt()">
          {{ t("The Mac's copy is gone — forget this") }}
        </button>
      </div>

      <BrainCards />
      <VaultPanel />

      <section>
        <h2 class="ia-label font-pixel mb-2">{{ t("This machine") }}</h2>
        <div class="panel px-3 py-3 space-y-2">
          <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
            {{ t("Your agent lives in one place at a time. Move it to 00 on your Mac and this browser keeps a receipt — you can bring it back whenever you like.") }}
          </p>
          <button
            type="button"
            class="ia-btn w-full h-8 text-[11px] flex items-center justify-center gap-1.5"
            @click="$emit('move')"
          >
            <TablerIcon name="device-laptop" :size="13" />
            {{ t("Move to my Mac") }}
          </button>
          <button
            type="button"
            class="ia-btn w-full h-8 text-[11px] flex items-center justify-center gap-1.5"
            @click="askForReceive(); $emit('move')"
          >
            <TablerIcon name="download" :size="13" />
            {{ t("Receive an agent") }}
          </button>
        </div>
      </section>

      <section>
        <h2 class="ia-label font-pixel mb-2">{{ t("Your website") }}</h2>
        <div class="panel px-3 py-3 space-y-2">
          <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
            {{ t("One line of HTML puts your agent on your site as a guide for visitors — no account, and nothing of ours running until you ask for it.") }}
          </p>
          <button
            type="button"
            class="ia-btn w-full h-8 text-[11px] flex items-center justify-center gap-1.5"
            @click="$emit('website')"
          >
            <TablerIcon name="world" :size="13" />
            {{ t("Add to my website") }}
          </button>
        </div>
      </section>

      <CompanionCard />

      <MacConnectCard />

      <BackupPanel />

      <section v-if="stubs.length">
        <h2 class="ia-label font-pixel mb-2">{{ t("Standing in for something") }}</h2>
        <div class="panel px-3 py-3">
          <ul class="space-y-1.5">
            <li v-for="stub in stubs" :key="stub" class="flex items-start gap-2 text-[11px] text-[var(--color-amber)]">
              <TablerIcon name="alert-triangle" :size="13" class="mt-0.5 shrink-0" />
              <span class="leading-relaxed">{{ stub }}</span>
            </li>
          </ul>
        </div>
      </section>
    </div>
  </div>
</template>
