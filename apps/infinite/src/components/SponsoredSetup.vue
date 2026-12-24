<script setup lang="ts">
/**
 * SPONSORED — a person signs in on sponsoredtokens.com and spends the public pool here.
 *
 * ── WHAT THIS COMPONENT DOES NOT DECIDE ────────────────────────────────────────────────────────
 *
 * Every call is `state/sponsored.ts`'s, for the reason the Overblast card takes every call from
 * `state/activate-brain.ts`: this form is drawn in TWO places — the Connections card and the
 * composer's picker tile — and a sequence written in the component would be a sequence the other
 * copy could disagree with. WHICH sign-ins the site offers is the site's business and is not named
 * here, because naming them would be this app promising something on somebody else's page.
 *
 * ── THE APP REGISTRATION IS STILL HERE, FOLDED AWAY ────────────────────────────────────────────
 *
 * Registering this browser as a DEVICE of an app is the older road and it still works
 * (`@00/agent-models/src/sponsored.ts` keeps both transports). It is not what a person opening this
 * tile wants, so it is behind a disclosure at the bottom, labelled as what it is. It is not removed:
 * a developer whose app has a pool is a real caller, and the two are different credentials for the
 * same door rather than two versions of one.
 *
 * ── AND THE VAULT IS A FORM, NOT A SENTENCE ────────────────────────────────────────────────────
 *
 * The site's redirect lands in a tab whose vault is locked, so a person can come back holding a
 * token with nowhere to put it. That is the dead end `VaultInline.vue` exists to close, and this
 * draws it exactly as the Overblast card does: the form, and the flow carries straight on the moment
 * the vault opens.
 */
import { computed, onMounted, ref } from "vue";
import TablerIcon from "./TablerIcon.vue";
import VaultInline from "./VaultInline.vue";
import { useT } from "../i18n/vue.js";
import { allowanceLine, allowanceResetLine, paidBalanceLine, paidByLine } from "../lib/sponsored-api.js";
import { isSponsoredAutoRow } from "../lib/sponsored-models.js";
import { agent } from "../state/agent.js";
import { chooseBrain, registerSponsored, selectedBrain } from "../state/connections.js";
import {
  chooseSponsoredModel,
  chooseSponsoredRotate,
  continueSponsoredAfterVault,
  disconnectSponsored,
  refreshSponsoredMe,
  refreshSponsoredModels,
  sponsoredModel,
  sponsoredModels,
  sponsoredAllowance,
  sponsoredApp,
  sponsoredBusy,
  sponsoredError,
  sponsoredHasSite,
  sponsoredLastSponsor,
  sponsoredNeedsVault,
  sponsoredPaid,
  sponsoredPaidBy,
  sponsoredPerson,
  sponsoredRotate,
  sponsoredShortage,
  sponsoredSignedIn,
  startSponsoredSignIn,
  startSponsoredTopUp,
  type SponsoredSignInFrom,
} from "../state/sponsored.js";
import { vaultState } from "../state/vault.js";

/**
 * `where` is WHICH OF THE TWO SCREENS this copy is drawn on, and it exists for the trip out: the
 * site sends the browser back into a freshly booted tab, and the only way that tab can know to open
 * the Connections card again is if the screen that started the sign-in said so on the way out
 * (`state/sponsored.ts::startSponsoredSignIn`). The default is the app, which is where the
 * composer's picker already lives.
 */
const props = withDefaults(defineProps<{ disabled?: boolean; where?: SponsoredSignInFrom }>(), {
  disabled: false,
  where: "app",
});
const emit = defineEmits<{ (e: "saved", message: string): void; (e: "failed", message: string): void }>();

const { t } = useT();

const appId = ref(agent.value?.settings().sponsored?.appId ?? "");
const registering = ref(false);
/** The developer road, folded away until somebody asks for it. */
const showApp = ref(false);

/** What is left, in the pool's own unit, and when it comes back. Either may stand alone. */
const left = computed(() => allowanceLine(sponsoredAllowance.value));
const resets = computed(() => allowanceResetLine(sponsoredAllowance.value));
const sponsor = computed(() => sponsoredLastSponsor.value);
const chosen = computed(() => selectedBrain.value === "sponsored");

/**
 * THE PERSON'S OWN TOKENS, AND THE ONE WAY TO GET MORE.
 *
 * Both lines are optional in the same way and for the same reason: an app that does not let people
 * spend their own tokens has nothing to show and nothing to offer, and the site is the one that says
 * which app this is. BUYING IS A LINK OUT and never a form here, the purchase belongs to
 * sponsoredtokens.com, which already has the person signed in, and this app takes no payment
 * details of anybody's.
 */
const own = computed(() => paidBalanceLine(sponsoredPaid.value, sponsoredAllowance.value));
/**
 * BUYING IS A TRIP NOW, NOT A LINK OUT.
 *
 * It used to be `sponsoredAccountUrl()` in a new tab, which is a person leaving and this app never
 * learning whether they came back with anything. The top-up page takes a `redirect_uri` of ours, so
 * the press starts a trip that ENDS here: `state/sponsored.ts::startSponsoredTopUp` remembers the
 * balance as it stands, the site takes the payment, and the return re-reads what is left.
 *
 * The plain account link survives for exactly one case, and it is not this component's: a browser
 * holding no person token has nobody to top up, and `sponsoredAccountUrl` is then the honest thing
 * to show. Here there is always a token, because this half of the tile is drawn behind
 * `sponsoredSignedIn`.
 */
const canTopUp = computed(() => sponsoredPaid.value?.allowed === true && sponsoredHasSite.value);

/**
 * WHO PAID FOR THE LAST ANSWER, in the sentence that is true of it.
 *
 * Three purses, three sentences (`lib/sponsored-api.ts::paidByLine`), and the link is kept only for
 * the pool's own sponsor: "paid from your own tokens" links to nobody, and an app paying for its
 * people is not a credit line somebody clicks through to.
 */
const payer = computed(() =>
  paidByLine(sponsoredPaidBy.value, { sponsor: sponsor.value?.name, app: sponsoredApp.value?.name }),
);
const payerHref = computed(() => (sponsoredPaidBy.value === "pool" || sponsoredPaidBy.value === null ? sponsor.value?.url ?? "" : ""));

/**
 * THE FREE ROAD COULD NOT PAY.
 *
 * It is the tile's STATUS and not an error: the sign-in worked, the brain is fine, and the one thing
 * that has run out is the money. The sentence is `state/sponsored.ts::sponsoredShortage`, which is
 * the same sentence the failed turn in the thread carries, from the same rule, a shortage worded
 * twice would be two different pieces of advice about the same afternoon.
 *
 * THE TOP-UP LINK IS ALREADY BELOW and is not repeated here. `buyHref` draws it exactly when this
 * app lets a person spend their own balance, which is exactly when the sentence says to add credits;
 * where it does not, the sentence names the reset instead and there is nowhere honest to send
 * anybody, because money bought under that link could not be spent here.
 */
const shortage = computed(() => sponsoredShortage.value);

/**
 * THE ROWS THE POOL WILL ANSWER THIS PERSON ON, asked for when the tile opens and never at boot.
 *
 * The rule the mirror's catalogue and the workspace's both keep: a first paint must not wait on a
 * list, and a person who never opens this tile never asks the pool for anything. It costs one fetch
 * per token per session — `lib/sponsored-models.ts` caches — so opening the tile twice is one read.
 */
onMounted(() => {
  if (sponsoredSignedIn.value) void refreshSponsoredModels();
});

/**
 * A row picked, named as a person reads it.
 *
 * THE LABEL AND NEVER THE ID. What is SENT is `sponsored/<model>`, the prefix is what tells the
 * pool's door to spend the public pool rather than money of the caller's own
 * (`lib/sponsored-models.ts`), and what is SHOWN is the pool's own name for the model. A toast
 * reading "sponsored/anthropic/claude-opus-5 will answer your next message" is this app telling
 * somebody about its routing.
 */
async function pickModel(row: { id: string; label: string }): Promise<void> {
  if (await chooseSponsoredModel(row.id)) {
    // The auto row is named by the short word here, not by its own row label: the picker's label is
    // a sentence explaining what the row is, and a sentence inside a sentence reads as neither.
    const model = isSponsoredAutoRow(row) ? t("Auto") : row.label;
    emit("saved", t("{model} will answer your next message.", { model }));
  }
}

async function signIn(): Promise<void> {
  const target = await startSponsoredSignIn(props.where);
  // A sign-in that could not start has already said why in `sponsoredError`, which is drawn below;
  // one that did start is now in another tab and there is nothing more to say here.
  if (!target && sponsoredError.value) emit("failed", sponsoredError.value);
}

/** The vault just opened with a token in hand: seal it, and let the brain be chosen. */
async function afterVault(): Promise<void> {
  if (await continueSponsoredAfterVault()) await refreshSponsoredMe();
}

async function disconnect(): Promise<void> {
  await disconnectSponsored();
  emit("saved", t("This browser is signed out of sponsored tokens."));
}

async function register(): Promise<void> {
  if (!appId.value.trim() || registering.value) return;
  registering.value = true;
  try {
    const deviceId = await registerSponsored(appId.value);
    // The card's own sentence, kept rather than rewritten: it is an id in a line nobody translates.
    emit("saved", `Registered this browser as device ${deviceId}.`);
  } catch (err) {
    emit("failed", err instanceof Error ? err.message : String(err));
  } finally {
    registering.value = false;
  }
}
</script>

<template>
  <div class="space-y-2">
    <!-- BEFORE: one sentence of what this is, and one button. No number is promised here — what the
         pool allows is the pool's to say, and it is said below once it has said it. -->
    <template v-if="!sponsoredSignedIn">
      <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
        {{ t("Free answers paid for by sponsors, with a line under each answer naming who paid.") }}
      </p>
      <button
        type="button"
        class="ia-btn ia-btn-primary w-full h-8 text-[11px] inline-flex items-center justify-center gap-1.5"
        :disabled="props.disabled || !sponsoredHasSite || sponsoredBusy"
        @click="signIn()"
      >
        {{ t("Sign in with sponsored tokens") }}
        <TablerIcon name="external-link" :size="12" />
      </button>
    </template>

    <!-- AFTER: who is signed in, what is left, and who paid last. Each line is absent while its own
         fact is, so a card that could not reach the site says less rather than guessing. -->
    <template v-else>
      <div class="flex items-center gap-1.5 text-[12px]">
        <TablerIcon name="user" :size="13" class="shrink-0 text-[var(--color-phosphor)]" />
        <span class="truncate">
          {{ sponsoredPerson?.displayName || t("Signed in with sponsored tokens") }}
        </span>
      </div>
      <!-- THE FREE ROAD COULD NOT PAY. Amber and not red: nothing is broken, and the line below says
           what to do about it. The buy link under the allowance is the one this sentence means. -->
      <p v-if="shortage" class="text-[11px] text-[var(--color-amber)] leading-relaxed">{{ shortage }}</p>
      <p v-if="left || resets" class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
        <span v-if="left">{{ left }}</span>
        <span v-if="left && resets"> · </span>
        <span v-if="resets">{{ resets }}</span>
      </p>
      <!-- THE PERSON'S OWN TOKENS, where the app allows them, with the one place they are bought.
           Absent entirely otherwise: an app that does not offer this must not have a shop drawn
           under its allowance. -->
      <p v-if="own" class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">{{ own }}</p>
      <button
        v-if="canTopUp"
        type="button"
        class="inline-flex items-center gap-1 text-[11px] underline text-[var(--color-ink-faint)]"
        :disabled="props.disabled"
        @click="startSponsoredTopUp()"
      >
        {{ t("Top up on sponsoredtokens.com") }}
        <TablerIcon name="external-link" :size="11" />
      </button>

      <!-- WHO PAID FOR THE LAST ANSWER, linked to them where there is somebody to link to. The same
           sentence the thread draws under each answer, from the same key, so the card and the
           receipt cannot word it differently, and the two other purses say which one it was. -->
      <p v-if="payer" class="text-[11px] text-[var(--color-ink-dim)] italic">
        <a v-if="payerHref" :href="payerHref" target="_blank" rel="noopener noreferrer" class="underline">{{ payer }}</a>
        <template v-else>{{ payer }}</template>
      </p>

      <!-- WHICH OF THE POOL'S MODELS ANSWERS. A person's token spends the POOL and nothing else, so
           these ids are the pool's own (`GET /api/v1/models`, resolved for this caller) and never a
           list this app ships. Absent while none has been read, because a picker over nothing is a
           picker that cannot be right. -->
      <template v-if="sponsoredModels.length">
        <div class="ia-label font-pixel">{{ t("models the pool serves") }}</div>
        <div class="space-y-1">
          <template v-for="model in sponsoredModels" :key="model.id">
            <button
              type="button"
              class="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-left text-[11px]"
              :class="
                model.id === sponsoredModel
                  ? 'border-[var(--color-phosphor)] text-[var(--color-phosphor)]'
                  : 'border-[var(--color-line)] text-[var(--color-ink-dim)]'
              "
              :disabled="props.disabled"
              @click="pickModel(model)"
            >
              <TablerIcon v-if="model.id === sponsoredModel" name="check" :size="11" class="shrink-0" />
              <span class="truncate">{{ model.label }}</span>
            </button>
            <!-- THE APP'S OWN RULE, said once, under the one row that is not a model (2026-09-19).
                 It is drawn beside that row rather than over the list because it is true of THAT row
                 and of nothing else, and `lib/sponsored-models.ts` pins the row first, so the note
                 lands at the top of the picker. It promises nothing about WHICH model will answer:
                 that is the app's rule to decide, and what it decided is on the tile afterwards. -->
            <p v-if="isSponsoredAutoRow(model)" class="text-[11px] text-[var(--color-ink-faint)] leading-relaxed pl-2">
              {{ t("The app picks the best model for each message") }}
            </p>
          </template>
        </div>
      </template>

      <label class="flex items-start gap-2 cursor-pointer">
        <input
          type="checkbox"
          class="mt-0.5 shrink-0"
          :checked="sponsoredRotate"
          :disabled="props.disabled"
          @change="chooseSponsoredRotate(($event.target as HTMLInputElement).checked)"
        />
        <span class="min-w-0">
          <span class="text-[12px]">{{ t("Rotate sponsors under answers") }}</span>
          <span class="block text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
            {{ t("After five seconds the newest answer's line names other sponsors of the pool in turn.") }}
          </span>
        </span>
      </label>

      <!-- The token is in hand and the vault is shut: the form, not a sentence about the form. -->
      <div v-if="sponsoredNeedsVault" class="rounded-xl border border-[var(--color-line)] px-3 py-2.5">
        <div class="flex items-center gap-2 mb-1.5">
          <TablerIcon name="lock" :size="14" class="shrink-0 text-[var(--color-phosphor)]" />
          <span class="text-[12px] font-semibold">
            {{ vaultState.exists ? t("Unlock your vault") : t("Create your vault") }}
          </span>
        </div>
        <p class="text-[11px] text-[var(--color-amber)] leading-relaxed mb-2">
          {{
            vaultState.exists
              ? t("Unlock your vault first: the token is only ever stored sealed.")
              : t("The token is only ever stored sealed, so this browser needs a vault to hold it.")
          }}
        </p>
        <VaultInline @done="afterVault()" />
      </div>

      <button
        type="button"
        class="ia-btn w-full h-8 text-[11px]"
        :disabled="chosen || props.disabled || sponsoredNeedsVault"
        @click="chooseBrain('sponsored')"
      >
        {{ chosen ? t("Connected") : t("Use this brain") }}
      </button>
      <button type="button" class="ia-btn w-full h-8 text-[11px]" :disabled="sponsoredBusy" @click="disconnect()">
        {{ t("Disconnect") }}
      </button>
    </template>

    <p v-if="sponsoredError" class="text-[11px] text-[var(--color-red)]">{{ sponsoredError }}</p>

    <!-- The developer's own road, folded away: this browser as a DEVICE of an app, signing. -->
    <button
      v-if="!showApp"
      type="button"
      class="text-[11px] underline text-[var(--color-ink-faint)] self-start"
      @click="showApp = true"
    >
      {{ t("Register this browser for an app") }}
    </button>
    <template v-else>
      <input v-model="appId" class="ia-input text-[12px]" :placeholder="t('App id')" :disabled="props.disabled" />
      <button
        type="button"
        class="ia-btn w-full h-8 text-[11px]"
        :disabled="!appId.trim() || registering || props.disabled"
        @click="register()"
      >
        {{ registering ? t("Working…") : t("Register this browser for an app") }}
      </button>
    </template>
  </div>
</template>
