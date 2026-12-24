<script setup lang="ts">
/**
 * THE VAULT, OPENED FROM A BRAIN CARD — a modal around the one form every vault screen shares.
 *
 * THE FORM IS `VaultInline.vue`, NOT A COPY OF IT. It already decides create-or-unlock from the vault
 * itself, offers the passkey only where this browser will do PRF with the password always one click
 * behind it, and fires `done` only when the vault is actually open — and `unlock`/`createVaultWith`,
 * which it calls, already rebuild the brains. This file adds the frame, one line naming the brain
 * that is waiting, and what happens after (`vaultModalDone`).
 *
 * `data-keeps-chip`: the composer chip's panel shuts on any press outside itself (`ModelChip.vue`),
 * and a press inside this modal is not the person leaving the picker — it is them answering it. With
 * the picker still open behind, the card they came from is the first thing they see turn green.
 */
import { computed, onBeforeUnmount, watch } from "vue";
import TablerIcon from "./TablerIcon.vue";
import VaultInline from "./VaultInline.vue";
import { useT } from "../i18n/vue.js";
import { brainLabel } from "../lib/readiness.js";
import { closeVaultModal, vaultModalDone, vaultModalFor } from "../state/brain-need.js";
import { vaultBusy, vaultState } from "../state/vault.js";

const { t } = useT();

const creating = computed(() => !vaultState.value.exists);
const brain = computed(() => (vaultModalFor.value ? brainLabel(vaultModalFor.value) : ""));

function onKey(event: KeyboardEvent): void {
  if (event.key === "Escape" && !vaultBusy.value) closeVaultModal();
}
watch(
  vaultModalFor,
  (open) => {
    if (typeof document === "undefined") return;
    if (open) document.addEventListener("keydown", onKey);
    else document.removeEventListener("keydown", onKey);
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  if (typeof document !== "undefined") document.removeEventListener("keydown", onKey);
});
</script>

<template>
  <div
    v-if="vaultModalFor"
    data-keeps-chip
    class="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-6"
    style="background: rgba(0, 0, 0, 0.55)"
    role="dialog"
    aria-modal="true"
    @click.self="!vaultBusy && closeVaultModal()"
  >
    <div
      class="ia-float w-full max-w-sm overflow-hidden ia-rise rounded-b-none sm:rounded-2xl"
      :style="{ paddingBottom: 'env(safe-area-inset-bottom)', maxHeight: '88vh' }"
    >
      <div class="flex items-start gap-2.5 px-4 pt-4">
        <TablerIcon :name="creating ? 'shield-lock' : 'lock'" :size="18" class="mt-0.5 shrink-0 text-[var(--color-phosphor)]" />
        <div class="min-w-0 flex-1">
          <div class="text-[15px] font-semibold tracking-tight">
            {{ creating ? t("Create your vault") : t("Unlock your vault") }}
          </div>
          <div class="text-[11px] text-[var(--color-ink-faint)]">{{ t("{brain} is waiting on your vault.", { brain }) }}</div>
        </div>
        <button type="button" class="ia-btn ia-btn-ghost w-7 h-7 shrink-0" :title="t('Close')" :disabled="vaultBusy" @click="closeVaultModal()">
          <TablerIcon name="x" :size="13" />
        </button>
      </div>

      <div class="px-4 pt-3 pb-4 ia-scroll overflow-auto">
        <VaultInline @done="vaultModalDone()" />
      </div>
    </div>
  </div>
</template>
