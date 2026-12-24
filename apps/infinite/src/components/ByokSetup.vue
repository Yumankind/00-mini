<script setup lang="ts">
/**
 * YOUR OWN KEY, SEALED — the form, once, for the two screens that offer it.
 *
 * It was the tail of `BrainCards.vue` until 2026-09-18, when the composer's picker grew tiles that
 * open in place: *"A brain that needs setup shows its Set up door inside the expanded tile instead of
 * jumping away"*. A second copy of this form in the picker would be a second place to keep the vault
 * rule, the vendor list and the `byokProblem` check in step, and the first thing to drift would be
 * the sentence about what happens to the key.
 *
 * THE RULE IS UNCHANGED AND IS NOT HERE: `saveByok` (`state/connections.ts`) refuses a shut vault,
 * writes the key sealed under `byokSecretName(vendor)` and then chooses the brain. What this file
 * owns is four boxes, the inline vault form for the moment the vault is shut (`VaultInline.vue`), and
 * the one press that seals.
 */
import { computed, onMounted, ref } from "vue";
import TablerIcon from "./TablerIcon.vue";
import VaultInline from "./VaultInline.vue";
import { useT } from "../i18n/vue.js";
import type { ByokVendor } from "@00/agent-models";
import { BYOK_VENDORS, byokProblem } from "../lib/brains.js";
import { agent } from "../state/agent.js";
import { saveByok } from "../state/connections.js";
import { vaultState } from "../state/vault.js";

withDefaults(defineProps<{ disabled?: boolean }>(), { disabled: false });
const emit = defineEmits<{ (e: "saved", message: string): void; (e: "failed", message: string): void }>();

const { t } = useT();

const vendor = ref<ByokVendor>("openai");
const byokKey = ref("");
const byokBase = ref("");
const byokModel = ref("");

const locked = computed(() => !vaultState.value.unlocked);
const keyProblem = computed(() => (byokKey.value ? byokProblem(vendor.value, byokKey.value, byokBase.value) : null));

onMounted(() => {
  // What this browser is already set to, so the form opens on the person's own vendor and model
  // rather than on the first row of the list.
  const saved = agent.value?.settings().byok;
  if (!saved) return;
  vendor.value = saved.vendor;
  byokBase.value = saved.baseUrl ?? "";
  byokModel.value = saved.model;
});

/**
 * THE KEY, SEALED — from the button, and from the vault form the moment the vault opens.
 *
 * One function for both, so making or opening a vault under this form carries straight on into the
 * seal the person was reaching for rather than leaving them to press a button that was disabled a
 * second ago. It guards itself because the vault form can call it with an empty or an unusable box:
 * an unlock is worth doing on its own, and it must never become a `saveByok` of nothing.
 */
async function sealByok(): Promise<void> {
  if (!byokKey.value || keyProblem.value) return;
  try {
    await saveByok(vendor.value, byokKey.value, byokBase.value, byokModel.value);
    byokKey.value = "";
    emit("saved", t("Key sealed in your vault."));
  } catch (err) {
    emit("failed", err instanceof Error ? err.message : String(err));
  }
}
</script>

<template>
  <div class="space-y-2">
    <select v-model="vendor" class="ia-input text-[12px]" :disabled="disabled">
      <option v-for="v in BYOK_VENDORS" :key="v.id" :value="v.id">{{ v.label }}</option>
    </select>
    <input
      v-if="vendor === 'custom'"
      v-model="byokBase"
      class="ia-input text-[12px]"
      placeholder="https://… (OpenAI-compatible base)"
      :disabled="disabled"
    />
    <input v-model="byokModel" class="ia-input text-[12px]" placeholder="Model id" :disabled="disabled" />
    <input v-model="byokKey" type="password" class="ia-input text-[12px] font-mono" placeholder="API key" :disabled="disabled" />
    <p v-if="keyProblem" class="text-[11px] text-[var(--color-amber)]">{{ keyProblem }}</p>
    <!-- The dead end of 2026-09-18, closed the same way everywhere: one line saying why a vault is
         asked for here, then the gate's own create and unlock form, and the typed key sealed the
         moment the vault opens. It used to be an amber sentence beside a disabled button, with
         nothing on the screen that could open anything. -->
    <div v-if="locked" class="rounded-xl border border-[var(--color-line)] px-3 py-2.5">
      <div class="flex items-center gap-2 mb-1.5">
        <TablerIcon name="lock" :size="14" class="shrink-0 text-[var(--color-phosphor)]" />
        <span class="text-[12px] font-semibold">
          {{ vaultState.exists ? t("Unlock your vault") : t("Create your vault") }}
        </span>
      </div>
      <p class="text-[11px] text-[var(--color-amber)] leading-relaxed mb-2">
        {{
          vaultState.exists
            ? t("Unlock your vault first: the key is only ever stored sealed.")
            : t("The key is only ever stored sealed, so this browser needs a vault to hold it.")
        }}
      </p>
      <VaultInline @done="sealByok()" />
    </div>
    <button
      type="button"
      class="ia-btn ia-btn-primary w-full h-8 text-[11px]"
      :disabled="locked || !!keyProblem || !byokKey || disabled"
      @click="sealByok()"
    >
      Seal the key
    </button>
  </div>
</template>
