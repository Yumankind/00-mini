<script setup lang="ts">
/**
 * MAKE A VAULT, OR OPEN ONE — the controls, once, wherever they are asked for.
 *
 * The controls that CAN supply it already existed twice, in `VaultGate.vue` and `VaultPanel.vue`,
 * and copying them into a third and a fourth place is how the three of them start disagreeing about
 * the password floor, the passkey offer or what a refusal says. So they are here, once, and every
 * screen that needs a vault draws this. The gate keeps what is only the gate's (its heading and
 * "Continue without unlocking"), the pane keeps its list and its travel note, and each flow that is
 * interrupted adds the one line that says why a vault is being asked for in the middle of it.
 *
 * SIX SCREENS AS OF 2026-09-18: the gate, the vault pane, step 5 of `ActivateBrainModal.vue`, the
 * Overblast card's pasted-token fallback, the BYOK card (a key is sealed exactly like a token) and
 * the Mac card's relay key. The last two were the same dead end this file was made to close, found
 * standing in two more places on the same day.
 *
 * NOTHING ABOUT THE CRYPTO OR THE STORAGE IS HERE and none of it changed: `createVaultWith` and
 * `unlock` in `state/vault.ts` are the same two calls the gate has always made, the rules are
 * `lib/vault-policy.ts`, and the WebAuthn ceremony is `lib/webauthn-prf.ts`. This file is the form.
 *
 * WHAT IT DECIDES, and the reason each decision is here rather than in a caller:
 *
 */
import { computed, ref } from "vue";
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { createProblem, passwordStrengthLine, vaultScopeLine } from "../lib/vault-policy.js";
import { agent } from "../state/agent.js";
import { createVaultWith, unlock, vaultBusy, vaultError, vaultState } from "../state/vault.js";

withDefaults(defineProps<{ intro?: boolean; scope?: boolean }>(), { intro: true, scope: true });
const emit = defineEmits<{ (e: "done"): void }>();

const { t } = useT();

const password = ref("");
const confirm = ref("");
const mode = ref<"password" | "passkey">("password");

const creating = computed(() => !vaultState.value.exists);
const passkeyOffered = computed(() => agent.value?.passkeyPossible() ?? false);
const typing = computed(() => creating.value && mode.value === "password");
const problem = computed(() => (typing.value ? createProblem(password.value, confirm.value) : null));
const strength = computed(() => passwordStrengthLine(password.value));
/** A password is typed for every case except the two an authenticator answers by itself. */
const asksForPassword = computed(
  () => !(creating.value && mode.value === "passkey") && vaultState.value.kind !== "passkey",
);

async function submit(): Promise<void> {
  if (creating.value) {
    if (mode.value === "password" && problem.value) return;
    const made =
      mode.value === "passkey"
        ? await createVaultWith("passkey")
        : await createVaultWith("password", password.value);
    if (!made) return;
    password.value = "";
    confirm.value = "";
    emit("done");
    return;
  }
  const ok = await unlock(vaultState.value.kind === "passkey" ? undefined : password.value);
  if (!ok) return;
  password.value = "";
  emit("done");
}
</script>

<template>
  <div>
    <p v-if="intro" class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed mb-2">
      <template v-if="creating">
        {{ t("Keys, tokens and sign-ins are stored only under something you hold — never under something this browser holds for you. Nothing about it is stored, so there is no way to recover it.") }}
      </template>
      <template v-else>
        {{ t("Your vault is asked for every time you come back. Nothing about the password is stored.") }}
      </template>
    </p>
    <!-- The scope, before anything is asked for: this password is not the agent's front door. -->
    <p v-if="scope" class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed mb-3">{{ vaultScopeLine() }}</p>

    <div v-if="creating && passkeyOffered" class="flex gap-1 mb-3">
      <button
        type="button"
        class="ia-btn flex-1 h-8 text-[11px] flex items-center justify-center gap-1.5"
        :class="mode === 'password' ? 'ia-btn-on' : ''"
        @click="mode = 'password'"
      >
        <TablerIcon name="key" :size="13" /> {{ t("Password") }}
      </button>
      <button
        type="button"
        class="ia-btn flex-1 h-8 text-[11px] flex items-center justify-center gap-1.5"
        :class="mode === 'passkey' ? 'ia-btn-on' : ''"
        @click="mode = 'passkey'"
      >
        <TablerIcon name="fingerprint" :size="13" /> {{ t("Passkey") }}
      </button>
    </div>

    <form class="space-y-2" @submit.prevent="submit()">
      <template v-if="asksForPassword">
        <input
          v-model="password"
          type="password"
          class="ia-input text-[13px]"
          :autocomplete="creating ? 'new-password' : 'current-password'"
          :placeholder="t('Password')"
        />
        <input
          v-if="creating"
          v-model="confirm"
          type="password"
          class="ia-input text-[13px]"
          autocomplete="new-password"
          :placeholder="t('Again')"
        />
        <!-- Length only, and said as length: there is no score here that would not be a guess. -->
        <p v-if="typing" class="text-[10px] text-[var(--color-ink-faint)] leading-relaxed">{{ strength }}</p>
      </template>
      <p v-else class="text-[11px] text-[var(--color-ink-dim)]">
        {{ t("Your face or fingerprint, on this device. A passkey-held vault cannot travel — that is what makes it device-bound.") }}
      </p>

      <p v-if="problem" class="text-[11px] text-[var(--color-amber)]">{{ problem }}</p>
      <p v-if="vaultError" class="text-[11px] text-[var(--color-red)]">{{ vaultError }}</p>

      <button type="submit" class="ia-btn ia-btn-primary w-full h-9 text-[12px]" :disabled="vaultBusy || !!problem">
        {{ vaultBusy ? t("Working…") : creating ? t("Create the vault") : t("Unlock") }}
      </button>
    </form>
  </div>
</template>
