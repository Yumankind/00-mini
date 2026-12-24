<script setup lang="ts">
/**
 *   - UNLOCK (B4). A locked vault could only be opened at the full-screen gate, so a person who chose
 *     "Continue without unlocking" had no way back in without reloading the tab. The same prompt
 *     lives here now, with the wrong-password count the store keeps.
 *   - ADD A SECRET (G5). The only writer into this vault was "Seal the key" on the BYOK card, which
 *     left an SSH key or a plain API token with no road in at all. The name rule is the RUNTIME's
 *     (`${secret:NAME}`, packages/agent-runtime/src/secrets.ts), so a name this form accepts is a name
 *     a tool argument can actually carry — and the line under the form says how to spend it.
 *
 * The travel note is here rather than in the export flow because it is a property of the vault, and
 * someone deciding how to seal it should know before they are standing in front of a download. It is
 * ONE sentence now (R9): the old pane said the default and the exception in two lines that read as
 * opposites.
 *
 * STAYING UNLOCKED ACROSS A RELOAD (2026-09-18) is the one control here that changes what the vault
 * DOES rather than what it holds, so it is drawn with the sentence that says what it trades. The
 * window itself is the vault's own setting and every rule about it is the runtime package's; this is
 * a `<select>` over the four choices that package publishes.
 *
 * THE TWO FORMS THAT MAKE AND OPEN THE VAULT ARE `VaultInline.vue` (2026-09-18) — the same component
 * the gate and the Overblast activation draw, so the password floor, the passkey offer and the words
 * a refusal uses cannot drift between the four screens that ask for them.
 */
import { computed, ref } from "vue";
import TablerIcon from "./TablerIcon.vue";
import VaultInline from "./VaultInline.vue";
import { useT } from "../i18n/vue.js";
import { vaultScopeLine, secretNameProblem, secretUsageLine } from "../lib/vault-policy.js";
import {
  VAULT_STAY_CHOICES_MS,
  addSecret,
  lockNow,
  lockedLine,
  removeSecret,
  secretNames,
  secretsLocked,
  setStayUnlocked,
  vaultBusy,
  vaultError,
  vaultIdleLine,
  vaultKindLabel,
  vaultState,
  vaultStayUnlockedMs,
  vaultTravelNote,
} from "../state/vault.js";

const { t } = useT();

const showCreate = ref(false);

// ── Adding a secret (G5) ──────────────────────────────────────────────────────────────────────────
const newName = ref("");
const newValue = ref("");
const added = ref<string | null>(null);
const nameProblem = computed(() => secretNameProblem(newName.value, secretNames.value));
const usage = computed(() => secretUsageLine(newName.value));

// ── Staying unlocked across a reload ──────────────────────────────────────────────────────────────
/** The four choices, as the `<select>` draws them. `0` is Off; the rest are said in minutes. */
const stayChoices = computed(() =>
  VAULT_STAY_CHOICES_MS.map((ms) => ({
    ms,
    label: ms === 0 ? t("Off") : t("{n} minutes", { n: String(ms / 60000) }),
  })),
);

async function chooseStay(event: Event): Promise<void> {
  await setStayUnlocked(Number((event.target as HTMLSelectElement).value));
}

async function seal(): Promise<void> {
  if (nameProblem.value || !newValue.value) return;
  const name = newName.value.trim();
  if (await addSecret(name, newValue.value)) {
    added.value = name;
    newName.value = "";
    newValue.value = "";
  }
}
</script>

<template>
  <section>
    <h2 class="ia-label font-pixel mb-2">Vault</h2>
    <div class="panel px-3 py-3 space-y-2.5">
      <div class="flex items-center gap-2">
        <TablerIcon
          :name="vaultState.unlocked ? 'lock-open' : 'lock'"
          :size="16"
          :class="vaultState.unlocked ? 'text-[var(--color-phosphor)]' : 'text-[var(--color-ink-dim)]'"
        />
        <div class="min-w-0 flex-1">
          <div class="text-[12px]">{{ vaultKindLabel }}</div>
          <div class="text-[11px] text-[var(--color-ink-dim)]">
            {{ vaultState.exists ? (vaultState.unlocked ? "Unlocked" : "Locked") : "Nothing sealed yet" }}
          </div>
        </div>
        <button
          v-if="vaultState.unlocked"
          type="button"
          class="ia-btn h-7 px-2.5 text-[11px] shrink-0"
          @click="lockNow()"
        >
          Lock now
        </button>
      </div>

      <p v-if="vaultIdleLine" class="text-[11px] text-[var(--color-amber)]">{{ vaultIdleLine }}</p>
      <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">{{ vaultTravelNote }}</p>
      <p v-if="vaultState.exists" class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
        {{ vaultScopeLine() }}
      </p>

      <!-- Locked: what that means, and the way back in — the gate is not the only door any more.
           The scope line is already above, and the pane says why it is shut in its own words. -->
      <template v-if="secretsLocked">
        <p class="text-[11px] text-[var(--color-amber)] leading-relaxed">{{ lockedLine }}</p>
        <VaultInline :intro="false" :scope="false" />
      </template>

      <div v-if="secretNames.length" class="space-y-1">
        <div
          v-for="name in secretNames"
          :key="name"
          class="flex items-center gap-2 rounded-lg px-2 py-1.5"
          :style="{ background: 'color-mix(in srgb, var(--color-panel-2) 45%, transparent)' }"
        >
          <TablerIcon name="key" :size="13" class="text-[var(--color-ink-dim)] shrink-0" />
          <span class="text-[11px] font-mono truncate">{{ name }}</span>
          <span class="ml-auto text-[10px] text-[var(--color-ink-dim)] shrink-0">sealed</span>
          <button
            type="button"
            class="ia-btn w-6 h-6 flex items-center justify-center shrink-0"
            :disabled="!vaultState.unlocked"
            title="Forget this secret"
            @click="removeSecret(name)"
          >
            <TablerIcon name="trash" :size="12" />
          </button>
        </div>
        <p class="text-[10px] text-[var(--color-ink-dim)] leading-relaxed">
          Your agent sees these names and never the values; a tool resolves a value at the moment it
          uses it.
        </p>
      </div>

      <!-- HOW LONG A RELOAD MAY SKIP THE PASSWORD, and what that costs, in one line under it. Only
           over an unlocked vault: this decides how a LOCKED one may be opened without a password,
           and a setting a shut vault could change is a setting anybody at the keyboard could. -->
      <div v-if="vaultState.unlocked" class="space-y-1 pt-1">
        <label class="ia-label font-pixel block" for="vault-stay">{{ t("Stay unlocked after a reload") }}</label>
        <!-- The chosen row is marked on the OPTION and not with a `:value` on the select: a select's
             value is a DOM property, so a bound one renders nothing at all server side and the panel
             would draw the window as Off on first paint whatever the vault says. -->
        <select id="vault-stay" class="ia-input text-[12px]" :disabled="vaultBusy" @change="chooseStay($event)">
          <option
            v-for="choice in stayChoices"
            :key="choice.ms"
            :value="String(choice.ms)"
            :selected="choice.ms === vaultStayUnlockedMs"
          >
            {{ choice.label }}
          </option>
        </select>
        <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
          {{
            t(
              "Inside that window, anybody at this browser can spend your sealed keys without the password, which is what the tab you left open already allowed.",
            )
          }}
        </p>
      </div>

      <!-- G5: anything can go in, not only a BYOK key. Names only, on the way in and on the way out. -->
      <form v-if="vaultState.unlocked" class="space-y-2 pt-1" @submit.prevent="seal()">
        <div class="ia-label font-pixel">Add a secret</div>
        <input
          v-model="newName"
          class="ia-input text-[12px] font-mono"
          placeholder="NAME (e.g. GITHUB_TOKEN)"
          autocomplete="off"
          spellcheck="false"
        />
        <input
          v-model="newValue"
          type="password"
          class="ia-input text-[12px] font-mono"
          placeholder="The value — stored sealed, never shown again"
          autocomplete="off"
        />
        <p v-if="newName && nameProblem" class="text-[11px] text-[var(--color-amber)]">{{ nameProblem }}</p>
        <p class="text-[10px] text-[var(--color-ink-dim)] leading-relaxed font-mono">{{ usage }}</p>
        <button
          type="submit"
          class="ia-btn w-full h-8 text-[11px]"
          :disabled="vaultBusy || !!nameProblem || !newValue"
        >
          Seal it
        </button>
        <p v-if="added" class="text-[11px] text-[var(--color-phosphor)]">{{ added }} · sealed</p>
      </form>

      <template v-if="!vaultState.exists">
        <button type="button" class="ia-btn w-full h-8 text-[11px]" @click="showCreate = !showCreate">
          Create a vault
        </button>
        <VaultInline v-if="showCreate" @done="showCreate = false" />
      </template>

      <p v-if="vaultError" class="text-[11px] text-[var(--color-red)]">{{ vaultError }}</p>
    </div>
  </section>
</template>
