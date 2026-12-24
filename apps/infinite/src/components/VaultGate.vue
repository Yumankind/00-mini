<script setup lang="ts">
/**
 * The unlock prompt — asked EVERY time the person enters, and the create flow behind it.
 *
 * The passkey option is offered only where the browser will actually do it, and the fall back to a
 * password is one click, never a dead end: an authenticator that refuses PRF is common, and a person
 * who cannot get past this screen has lost their agent.
 *
 * ── WHAT THE QA PASS OF 2026-09-11 CHANGED (B4) ──────────────────────────────────────────────────
 *
 * Two things, and both are about the same false claim. This screen stood in front of the WHOLE agent
 * — chat, files, terminal, git, the export — with one Unlock button and no other control, while the
 * password it asks for encrypts none of those. So:
 *
 *   - it SAYS what is behind it (`vaultScopeLine`), rather than letting a full-screen lock imply it;
 *   - it offers "Continue without unlocking", which seals nothing further and unseals nothing: the
 *     secrets stay shut, the brains that need one keep refusing by name, and Settings → Vault still
 *     offers Unlock;
 *   - and the CREATE path confirms the password in a second field with the length said out loud,
 *     because "nobody can recover it, including us" and one unconfirmed typing cannot share a screen.
 *
 * ── THE FORM ITSELF IS NO LONGER THIS FILE'S (2026-09-18) ────────────────────────────────────────
 *
 * The two fields, the passkey toggle and both calls are `VaultInline.vue`, because the Overblast
 * activation now asks for the same two things in the middle of its own flow and a fourth copy of
 * this form is a fourth place for the password floor to drift. What stays here is what is only the
 * gate's: the heading, and the way past it.
 */
import { computed } from "vue";
import TablerIcon from "./TablerIcon.vue";
import VaultInline from "./VaultInline.vue";
import { useT } from "../i18n/vue.js";
import { skipUnlock, vaultBusy, vaultState, vaultUnlockPrompt } from "../state/vault.js";

const { t } = useT();

const creating = computed(() => !vaultState.value.exists);
</script>

<template>
  <div class="h-full flex items-center justify-center px-6">
    <div class="w-full max-w-sm">
      <div class="flex items-center gap-2.5 mb-1">
        <TablerIcon name="lock" :size="18" class="text-[var(--color-phosphor)]" />
        <h1 class="text-[15px] font-semibold">
          {{ creating ? t("Seal your keys") : vaultUnlockPrompt }}
        </h1>
      </div>

      <VaultInline />

      <!-- The way past, for a vault that already exists. Not offered while CREATING one, because the
           create screen already has one: the note below it says to come back to it in Settings. -->
      <div v-if="!creating" class="mt-4 space-y-1.5">
        <button type="button" class="ia-btn w-full h-8 text-[11px]" :disabled="vaultBusy" @click="skipUnlock()">
          {{ t("Continue without unlocking") }}
        </button>
        <p class="text-[10px] text-[var(--color-ink-dim)] leading-relaxed">
          {{ t("Your secrets stay sealed and the brains that need one cannot answer, by name. Everything else — the chat, your files, the terminal — works as usual. Unlock later in Settings → Vault.") }}
        </p>
      </div>

      <p v-if="creating" class="mt-4 text-[10px] text-[var(--color-ink-dim)] leading-relaxed">
        {{ t("You can skip this and come back to it in Settings — the local brain, your files and your sessions need no vault at all.") }}
      </p>
    </div>
  </div>
</template>
