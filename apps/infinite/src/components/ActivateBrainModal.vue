<script setup lang="ts">
/**
 * ACTIVATE AN OVERBLAST BRAIN — what the free-brain banner's button opens.
 *
 * The banner used to jump to Settings, on the Connections tab, and leave somebody in front of five
 * cards, one of which asks for a base URL, a model id and an `sk-obd` token nobody has. This is the
 * one road through that: pick the model, sign in, pick or make a workspace, put credits in it, and
 * take a token for this browser.
 *
 * WHAT CHANGED THIS AFTERNOON. The three middle steps were console pages opened in a tab, and this
 * modal believed what the person told it about them. The worker registered the `00-mini` client
 *, so the Mini signs in itself now: every step
 * below draws a fact that was READ, the workspace and the credits are made and bought from here, and
 * the token is minted rather than pasted. The paste box is still here, behind a link, for a token
 * that came from somewhere else.
 *
 * WHAT IS HERE AND WHAT IS NOT. Every decision is in `lib/activate-brain.ts` (the list, the mark,
 * the price line, the step machine) and every call is in `state/activate-brain.ts`. This file has
 * one piece of state of its own — whether the model list is being LOOKED at — and it is not a step:
 * the recommended row is preselected, so the machine's own answer for somebody who has chosen is
 * already `signin`, and a person who opened this to change their mind would never see the list.
 *
 * IT LOOKS LIKE THE OTHER MODALS (`ApprovalsModal.vue`): the same floating panel, bottom sheet on a
 * phone and a centred card above `sm`, the same `ia-float` / `ia-btn` vocabulary. It differs in one
 * way and deliberately: this one CAN be dismissed, by the corner, because nothing is blocked on it.
 *
 * NOTHING HERE NAMES A PRICE, A PACK OR A PLAN. The rows carry their own numbers from the proxy's
 * published list, the packs arrive priced from the worker, and a pack the worker could not price is
 * drawn without one.
 *
 * ── THE LAST STEP NO LONGER ENDS AT THE VAULT ────────────────────────────────
 *
 * *"we should be able to create a vault / unlock from the overblast connection flow"*, said in front
 * of this modal on the live site. Step 5 seals the minted token, so it needs an open vault — and
 * what it did about a shut one was print "Unlock your vault first: the token is only ever stored
 * sealed." beside a disabled button, on a screen with no way to unlock anything and none at all to
 * make a vault that had never existed. Four steps of work, and a sentence for a finish. So the step
 * draws `VaultInline.vue` instead: the gate's own create and unlock controls, inline, and the
 * activation carries straight on into the mint the moment they succeed (`continueAfterVault`).
 */
import { computed, ref, watch } from "vue";
import TablerIcon from "./TablerIcon.vue";
import ModelRegionControl from "./ModelRegionControl.vue";
import { regionShownModels as activateShownModels } from "../state/model-region.js";
import VaultInline from "./VaultInline.vue";
import { useT } from "../i18n/vue.js";
import { FILTER_THRESHOLD, type ActivateStep } from "../lib/activate-brain.js";
import { money } from "../lib/overblast-api.js";
import {
  activateAccount,
  activateAllModels,
  activateBalance,
  activateBusy,
  activateBuyRefusal,
  activateCanBuyCredits,
  activateChosenName,
  activateCurrency,
  activateError,
  activateFacts,
  activateFilter,
  activateHasConsole,
  activateListIsFloor,
  activateLoadingModels,
  activateOpen,
  activatePacks,
  activatePasting,
  activatePlan,
  activateReading,
  activateRemembersModel,
  activateStep,
  activateToken,
  activateTokenProblem,
  activateWorkspaces,
  buyCredits,
  chooseActivateWorkspace,
  chooseModel,
  closeActivateBrain,
  continueAfterVault,
  createActivateWorkspace,
  finishActivation,
  finishWithPastedToken,
  setActivateFilter,
  setActivatePasting,
  setActivateToken,
  startOverblastSignIn,
} from "../state/activate-brain.js";
import { refreshVault, vaultState } from "../state/vault.js";

const { t } = useT();

/**
 * IS THE LIST BEING LOOKED AT — the one piece of state this file owns.
 *
 * It starts OPEN for somebody who has not chosen a model, which is step 1 of the ask, and CLOSED for
 * anybody who has: the whole point of remembering the choice and reading the facts on open is that
 * the step they are actually on is the screen they get, not a list they already chose from. Back
 * re-opens it, and Continue closes it again.
 *
 * THE CHOICE AND NOT THE SESSION, because the facts are READ and the choice is REMEMBERED: at the
 * moment this opens, the session is a request in flight and `signedIn` is false for everybody, so a
 * list opened on that would be a list opened on a fact nobody has yet.
 */
const picking = ref(!activateRemembersModel.value);
watch(activateOpen, (open) => {
  if (open) picking.value = !activateRemembersModel.value;
  // WHAT THE VAULT ACTUALLY IS, re-read on every open. The last step draws a create form or an
  // unlock form from this, and a belief left over from boot is the one way that screen could offer
  // the wrong one — or offer nothing at all, which is the dead end this modal had until today.
  if (open) void refreshVault();
});
// A sign-in that lands while the list is open (the return tab reads its facts a moment after the
// modal opens) moves the screen on by itself: the person is past that step now, and a model picker
// standing in front of the step they reached is a dead end.
watch(
  () => activateFacts.value.signedIn,
  (yes) => {
    if (yes) picking.value = false;
  },
);

/** The step on screen: the list while it is being looked at, the machine's answer otherwise. */
const step = computed<ActivateStep>(() =>
  picking.value || activateStep.value === "model" ? "model" : activateStep.value,
);

/**
 * The rail. Each label is its own literal `t()` call rather than a loop over a table, because
 * `scripts/i18n-keys.mjs` reads the source for literals and a key built at runtime is a key no
 * translator is ever given (`test/i18n-files.test.ts` fails on one).
 */
const rail = computed(() => [
  { id: "model" as ActivateStep, label: t("Choose a model"), done: Boolean(activateFacts.value.model) },
  { id: "signin" as ActivateStep, label: t("Sign in to Overblast"), done: activateFacts.value.signedIn },
  { id: "workspace" as ActivateStep, label: t("Create a workspace"), done: Boolean(activateFacts.value.workspaceId) },
  { id: "credits" as ActivateStep, label: t("Add AI credits"), done: activateFacts.value.hasCredits },
  { id: "connect" as ActivateStep, label: t("Connect this browser"), done: activateFacts.value.connected },
]);

/**
 * The WHOLE list decides, not the filtered one: a box that vanished once it had narrowed the list
 * below twelve rows would be a box nobody could clear.
 */
const showFilter = computed(() => activateAllModels.value.length > FILTER_THRESHOLD);

/** The name a first workspace is offered under. The person types over it. */
const workspaceName = ref("");
const nameOrDefault = computed(() => workspaceName.value || t("My agents"));

/** Several workspaces is a question; none is a thing to make. One never reaches this step. */
const mustChoose = computed(() => activateWorkspaces.value.length > 1);

/**
 * The plan's own allowance, as one line, and only when the entitlement carried both halves of it.
 * A plan that includes no credits reports none (the contract is explicit that absent is not zero),
 * and a line about nothing is a line worth leaving out.
 */
const planLine = computed(() => {
  const held = activatePlan.value;
  if (!held || held.plan === "none" || held.creditsIncludedCents === null) return null;
  const left = money(held.creditsRemainingCents ?? held.creditsIncludedCents, activateCurrency.value);
  return left ? { plan: held.plan, credits: left } : null;
});

function onFilter(event: Event): void {
  setActivateFilter((event.target as HTMLInputElement).value);
}

function onToken(event: Event): void {
  setActivateToken((event.target as HTMLInputElement).value);
}

function onName(event: Event): void {
  workspaceName.value = (event.target as HTMLInputElement).value;
}

/**
 * THE LAST STEP CANNOT SEAL ANYTHING THROUGH A SHUT VAULT, and it no longer stops there.
 *
 * `vaultShut` is the whole of the condition — a vault that does not exist yet and one that exists
 * and is locked are both "nowhere to put the token" — and `vaultMissing` decides which of the two
 * forms `VaultInline.vue` is asked to draw and which sentence stands above it. The mint and the
 * paste are both behind it: `continueAfterVault` takes whichever the step is offering the moment the
 * vault opens, so making a vault here finishes the activation rather than merely enabling a button.
 */
const vaultShut = computed(() => !vaultState.value.unlocked);
const vaultMissing = computed(() => !vaultState.value.exists);
</script>

<template>
  <div
    v-if="activateOpen"
    class="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-6"
    style="background: rgba(0, 0, 0, 0.55)"
    role="dialog"
    aria-modal="true"
  >
    <div
      class="ia-float w-full max-w-lg overflow-hidden ia-rise rounded-b-none sm:rounded-2xl flex flex-col"
      :style="{ paddingBottom: 'env(safe-area-inset-bottom)', maxHeight: '88vh' }"
    >
      <div class="flex items-start gap-2.5 px-4 pt-4">
        <TablerIcon name="cloud" :size="18" class="mt-0.5 shrink-0 text-[var(--color-phosphor)]" />
        <div class="min-w-0 flex-1">
          <div class="text-[15px] font-semibold tracking-tight">{{ t("Activate an Overblast brain") }}</div>
          <div class="text-[11px] text-[var(--color-ink-faint)]">
            {{ t("Your workspace credits answer in this browser, on a token only this browser holds.") }}
          </div>
        </div>
        <button type="button" class="ia-btn ia-btn-ghost w-7 h-7 shrink-0" :title="t('Close')" @click="closeActivateBrain()">
          <TablerIcon name="x" :size="13" />
        </button>
      </div>

      <!-- Where the person is. Five rows, and the one they are standing on is the lit one. -->
      <ol class="flex items-center gap-1.5 px-4 pt-3 text-[10px] text-[var(--color-ink-faint)]">
        <li
          v-for="entry in rail"
          :key="entry.id"
          class="flex items-center gap-1 min-w-0"
          :class="entry.id === step ? 'text-[var(--color-phosphor)]' : entry.done ? 'text-[var(--color-ink-dim)]' : ''"
        >
          <TablerIcon v-if="entry.done" name="circle-check" :size="11" class="shrink-0" />
          <span class="truncate">{{ entry.label }}</span>
          <span v-if="entry.id !== 'connect'" aria-hidden="true">›</span>
        </li>
      </ol>

      <div class="px-4 py-3 min-h-0 flex-1 ia-scroll">
        <!-- Step 1: the models the credits brain can run. -->
        <template v-if="step === 'model'">
          <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
            {{ t("Choose the model your workspace credits will run.") }}
          </p>
          <!-- The region first, as on the Mac: it decides which of these rows are offered. -->
          <div class="mt-2">
            <ModelRegionControl />
          </div>
          <p v-if="activateListIsFloor" class="mt-1.5 text-[11px] text-[var(--color-amber)] leading-relaxed">
            {{ t("The full model list could not be read, so these are the ones this brain always serves.") }}
          </p>
          <input
            v-if="showFilter"
            :value="activateFilter"
            class="ia-input text-[12px] w-full mt-2.5"
            :placeholder="t('Filter models')"
            @input="onFilter"
          />
          <p v-if="activateLoadingModels" class="mt-3 text-[11px] text-[var(--color-ink-faint)]">{{ t("Loading…") }}</p>
          <p v-else-if="!activateShownModels.length" class="mt-3 text-[11px] text-[var(--color-ink-faint)]">
            {{ t("No model matches that.") }}
          </p>
          <ul v-else class="mt-2.5 flex flex-col gap-1.5">
            <li v-for="model in activateShownModels" :key="model.id">
              <button
                type="button"
                class="ia-btn w-full text-left px-2.5 py-2 flex items-start gap-2"
                :class="model.id === activateFacts.model ? 'ia-btn-primary' : ''"
                @click="chooseModel(model.id)"
              >
                <span class="min-w-0 flex-1">
                  <span class="block text-[12px] truncate">{{ model.name }}</span>
                  <span class="block text-[10.5px] text-[var(--color-ink-faint)] truncate">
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
                  </span>
                </span>
                <span
                  v-if="model.recommended"
                  class="shrink-0 text-[10px] px-1.5 py-0.5 rounded-md border border-[var(--color-line)]"
                >
                  {{ t("Recommended") }}
                </span>
              </button>
            </li>
          </ul>
        </template>

        <!-- Step 2: this browser's own Overblast sign-in. -->
        <template v-else-if="step === 'signin'">
          <p class="text-[12px] leading-relaxed">
            {{ t("Sign in to Overblast, or make an account. This browser never sees the password.") }}
          </p>
          <p class="mt-2 text-[11px] text-[var(--color-ink-faint)] leading-relaxed">
            {{ t("Opens the Overblast console in a new tab, and it sends you back here when you are done.") }}
          </p>
          <p v-if="!activateHasConsole" class="mt-2 text-[11px] text-[var(--color-amber)] leading-relaxed">
            {{ t("This build has no Overblast console to send you to.") }}
          </p>
        </template>

        <!-- Step 3: which workspace pays, or the first one there is. -->
        <template v-else-if="step === 'workspace'">
          <p v-if="activateAccount" class="text-[11px] text-[var(--color-ink-faint)] leading-relaxed">
            {{ t("Signed in as {email}.", { email: activateAccount.email }) }}
          </p>
          <template v-if="mustChoose">
            <p class="mt-1.5 text-[12px] leading-relaxed">
              {{ t("Which workspace should pay for this browser's answers?") }}
            </p>
            <ul class="mt-2.5 flex flex-col gap-1.5">
              <li v-for="space in activateWorkspaces" :key="space.id">
                <button
                  type="button"
                  class="ia-btn w-full text-left px-2.5 py-2 text-[12px] truncate"
                  @click="chooseActivateWorkspace(space.id)"
                >
                  {{ space.name }}
                </button>
              </li>
            </ul>
          </template>
          <template v-else>
            <p class="mt-1.5 text-[12px] leading-relaxed">
              {{ t("Credits belong to a workspace. Make one to hold them.") }}
            </p>
            <input
              :value="workspaceName"
              class="ia-input text-[12px] w-full mt-2.5"
              :placeholder="t('Workspace name')"
              @input="onName"
            />
          </template>
        </template>

        <!-- Step 4: the credits themselves, priced by the worker and bought from here. -->
        <template v-else-if="step === 'credits'">
          <!-- ONLY THE OWNER BUYS. A member or manager ends here, with the
               worker's own sentence and no pack to press: no checkout is ever started for them. -->
          <p v-if="activateBuyRefusal" class="text-[12px] leading-relaxed">
            {{ t("Only the workspace owner can buy AI credits for this workspace.") }}
          </p>
          <p v-else class="text-[12px] leading-relaxed">
            {{ t("Add AI credits to that workspace. Overblast prices the packs.") }}
          </p>
          <p v-if="activateBalance" class="mt-1.5 text-[11px] text-[var(--color-ink-faint)] leading-relaxed">
            {{ t("This workspace holds {balance}.", { balance: activateBalance }) }}
          </p>
          <p v-if="planLine" class="text-[11px] text-[var(--color-ink-faint)] leading-relaxed">
            {{
              t("Your {plan} plan includes {credits} of credits this period.", {
                plan: planLine.plan,
                credits: planLine.credits,
              })
            }}
          </p>
          <p v-if="activatePlan?.trialEndsAt" class="text-[11px] text-[var(--color-ink-faint)] leading-relaxed">
            {{ t("Your trial ends on {date}.", { date: activatePlan.trialEndsAt.slice(0, 10) }) }}
          </p>
          <template v-if="activateCanBuyCredits">
            <ul v-if="activatePacks.length" class="mt-2.5 flex flex-col gap-1.5">
              <li v-for="pack in activatePacks" :key="pack.pack">
                <button
                  type="button"
                  class="ia-btn w-full text-left px-2.5 py-2 text-[12px]"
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
            <p v-else class="mt-2.5 text-[11px] text-[var(--color-amber)] leading-relaxed">
              {{ t("Overblast is not offering any credit packs right now.") }}
            </p>
            <p class="mt-2 text-[11px] text-[var(--color-ink-faint)] leading-relaxed">
              {{ t("Opens Overblast's checkout in a new tab, and it sends you back here when it is paid.") }}
            </p>
          </template>
        </template>

        <!-- Step 5: the token this browser keeps, minted for it and sealed. -->
        <template v-else-if="step === 'connect'">
          <p class="text-[12px] leading-relaxed">
            {{ t("This browser gets its own revocable token, like a laptop. It is minted now and sealed in your vault.") }}
          </p>
          <template v-if="activatePasting">
            <input
              :value="activateToken"
              type="password"
              class="ia-input text-[12px] font-mono w-full mt-2.5"
              placeholder="sk-obd-…"
              @input="onToken"
            />
            <p v-if="activateTokenProblem" class="mt-1.5 text-[11px] text-[var(--color-amber)]">
              {{ activateTokenProblem }}
            </p>
            <button
              type="button"
              class="mt-1.5 text-[11px] underline text-[var(--color-ink-faint)]"
              @click="setActivatePasting(false)"
            >
              {{ t("Mint a token for this browser instead") }}
            </button>
          </template>
          <button
            v-else
            type="button"
            class="mt-2 text-[11px] underline text-[var(--color-ink-faint)]"
            @click="setActivatePasting(true)"
          >
            {{ t("Paste a token instead") }}
          </button>
          <!-- The vault, made or opened right here. It used to be one amber sentence beside a
               disabled button, which is where this flow ended for anybody whose vault was shut. -->
          <div v-if="vaultShut" class="mt-3 rounded-xl border border-[var(--color-line)] px-3 py-2.5">
            <div class="flex items-center gap-2 mb-1.5">
              <TablerIcon name="lock" :size="14" class="shrink-0 text-[var(--color-phosphor)]" />
              <span class="text-[12px] font-semibold">
                {{ vaultMissing ? t("Create your vault") : t("Unlock your vault") }}
              </span>
            </div>
            <p class="text-[11px] text-[var(--color-amber)] leading-relaxed mb-2">
              {{
                vaultMissing
                  ? t("The token is only ever stored sealed, so this browser needs a vault to hold it.")
                  : t("Unlock your vault first: the token is only ever stored sealed.")
              }}
            </p>
            <VaultInline @done="continueAfterVault()" />
          </div>
          <p v-if="activateChosenName" class="mt-2 text-[11px] text-[var(--color-ink-faint)] leading-relaxed">
            {{ t("{model} will answer your next message.", { model: activateChosenName }) }}
          </p>
        </template>

        <p v-if="activateReading && step !== 'model'" class="mt-2 text-[11px] text-[var(--color-ink-faint)]">
          {{ t("Checking your account…") }}
        </p>
        <p v-if="activateError" class="mt-2 text-[11px] text-[var(--color-red)]">{{ activateError }}</p>
      </div>

      <div class="flex flex-col-reverse sm:flex-row gap-2 px-4 pb-4 border-t border-[var(--color-line)] pt-3">
        <button v-if="step !== 'model'" type="button" class="ia-btn flex-1 h-10 text-[13px]" @click="picking = true">
          {{ t("Back") }}
        </button>

        <button
          v-if="step === 'model'"
          type="button"
          class="ia-btn ia-btn-primary flex-1 h-10 text-[13px]"
          :disabled="!activateFacts.model"
          @click="picking = false"
        >
          {{ t("Continue") }}
        </button>
        <button
          v-else-if="step === 'signin'"
          type="button"
          class="ia-btn ia-btn-primary flex-1 h-10 text-[13px] inline-flex items-center justify-center gap-1.5"
          :disabled="!activateHasConsole || activateBusy"
          @click="startOverblastSignIn()"
        >
          {{ t("Continue with Overblast") }}
          <TablerIcon name="external-link" :size="12" />
        </button>
        <button
          v-else-if="step === 'workspace' && !mustChoose"
          type="button"
          class="ia-btn ia-btn-primary flex-1 h-10 text-[13px]"
          :disabled="activateBusy"
          @click="createActivateWorkspace(nameOrDefault)"
        >
          {{ activateBusy ? t("Saving…") : t("Create a workspace") }}
        </button>
        <button
          v-else-if="step === 'connect'"
          type="button"
          class="ia-btn ia-btn-primary flex-1 h-10 text-[13px]"
          :disabled="activateBusy || vaultShut || (activatePasting && (!!activateTokenProblem || !activateToken))"
          @click="activatePasting ? finishWithPastedToken() : finishActivation()"
        >
          <template v-if="activateBusy">{{ t("Saving…") }}</template>
          <template v-else-if="activatePasting">{{ t("Use this brain") }}</template>
          <template v-else>{{ t("Connect this browser") }}</template>
        </button>
      </div>
    </div>
  </div>
</template>
