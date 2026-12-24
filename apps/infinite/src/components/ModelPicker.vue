<script setup lang="ts">
/**
 * THE PICKER BEHIND THE COMPOSER'S CHIP — every brain that can answer, as tiles that open.
 *
 * WHY ONE COMPONENT FOR TWO PLACES. The Local AI card in Connections and the chip in the composer are
 * asking the same question ("which model runs in this browser") and were answering it with two lists
 * that could drift. `section="local"` renders only the mirror's rows (`LocalModelList.vue`), which is
 * what the card needs; `section="all"` adds the class control, `Automatic`, and the five brains,
 * which is what the composer needs. One markup, one set of words, one download.
 *
 * ── A BRAIN ROW IS A TILE NOW ────────────────────────────────────────────────
 *
 * *"in the model picker, show the selected model inside the brain option tiles, and we click on them
 * to see them all (local AI, overblast brains, sponsored tokens, etc)"*.
 *
 * Until this round a brain row was a NAME and a STATUS, and the models lived elsewhere: the local
 * rows were a flat list under the brains (so a person read seven model names without knowing they all
 * belonged to one of the five rows above them), the workspace's catalogue was a block that appeared
 * under the Overblast row when it happened to be connected, and a key's vendor and model were
 * nowhere. So each row now says which model that brain is set to (`state/brain-tiles.ts`, one rule
 * for this screen and Settings) and opens in place onto ALL of that brain's options.
 *
 * AND THE DOOR IS INSIDE THE TILE. A peer that needs a key, an account or a sign-in used to send
 * somebody to Settings mid-sentence (`askForBrainCard`, which closed the composer's panel and moved
 * the screen). The setup forms are components now — `ByokSetup.vue`, `SponsoredSetup.vue`,
 * `MacAgentList.vue`, the Overblast door in `state/activate-brain.ts::openOverblastDoor` — so the
 * same door opens here, with the thread still behind it.
 *
 * THE TIERS ABOVE ARE LEFT ALONE, and that is deliberate. Speed / Balanced / Quality is a routing
 * preference over the LOCAL chain — `tierModel` walks the mirror's rows by their `small`/`strong`
 * size class (`state/model-choice.ts`) — and the cloud brains have one model at a time rather than a
 * pair to route between. Naming a cloud model under those three would be inventing a second meaning
 * for a switch that already has one.
 *
 * The shape is the 00 web UI's anchored panel (packages/web-vue/src/components/ThinkingPicker.vue):
 * a bordered surface over the void, rows that are buttons, the current one marked rather than styled
 * into a different kind of thing. It is capped in height and scrolls, because five tiles and an open
 * one do not fit above a composer on a 375px screen.
 */
import { computed, nextTick, onMounted, ref } from "vue";
import TablerIcon from "./TablerIcon.vue";
import BrainNeedButton from "./BrainNeedButton.vue";
import ByokSetup from "./ByokSetup.vue";
import CloudModelList from "./CloudModelList.vue";
import CompanionLine from "./CompanionLine.vue";
import LocalModelList from "./LocalModelList.vue";
import MacAgentList from "./MacAgentList.vue";
import OverblastCreditsLine from "./OverblastCreditsLine.vue";
import SponsoredSetup from "./SponsoredSetup.vue";
import { useT } from "../i18n/vue.js";
import { companionHidden } from "../state/companion.js";
import { cards, settings, type BrainCard } from "../state/connections.js";
import { openTile, tileModels, toggleBrainTile } from "../state/brain-tiles.js";
import { activateError, chooseOverblastModel, ensureCloudModels, openOverblastDoor } from "../state/activate-brain.js";
import { macEngines } from "../mac/state.js";
import { autoLine, brainPreference, chipFocus, chooseCloudBrain, setBrainPreference, tiers, useAutomatic } from "../state/model-choice.js";
import type { BrainId } from "../lib/brains.js";

const { t } = useT();

const props = withDefaults(defineProps<{ section?: "all" | "local" }>(), { section: "all" });

const ICONS: Record<string, string> = { local: "cpu", sponsored: "sparkles", overblast: "cloud", byok: "key", remote: "device-laptop" };

const TONE_CLASS = {
  ok: "text-[var(--color-phosphor)]",
  busy: "text-[var(--color-cyan)]",
  warn: "text-[var(--color-amber)]",
  off: "text-[var(--color-ink-dim)]",
} as const;

const showAll = computed(() => props.section === "all");
const isAuto = computed(() => settings.value.selected === "auto");

/** What a setup form inside a tile answered, shown where it happened rather than in Settings. */
const notice = ref<string | null>(null);
const failure = ref<string | null>(null);
function say(message: string, bad = false): void {
  notice.value = bad ? null : message;
  failure.value = bad ? message : null;
}

/**
 * A PRESS ON A TILE OPENS IT; A PRESS ON *USE THIS BRAIN* CHOOSES IT.
 *
 */
function pressBrain(card: BrainCard): void {
  if (card.plan.action === "select") {
    void chooseCloudBrain(card.handle?.id ?? card.peer.id);
    return;
  }
  if (card.plan.action === "setup") toggleBrainTile(card.peer.id);
}

/**
 * THE WORKSPACE'S OWN CATALOGUE, inside the Overblast tile. The list is the activation modal's and
 * the Settings card's (`CloudModelList.vue`): one read, one recommended mark, one write.
 *
 * ONLY WHEN IT IS CONNECTED. A workspace that has not been linked has no model to change and no
 * credential to read a catalogue with; that tile opens onto its sign-in door instead.
 */
const obConnected = computed(() => Boolean(settings.value.overblast?.model));
const obModel = computed(() => settings.value.overblast?.model ?? null);

/**
 * THE CARD THE CHIP SENT SOMEBODY TO (2026-09-24). A chip that says "Granite 4.0 1B · Overblast needs
 * your vault" opens this panel on the Overblast card (`state/model-choice.ts::pressChip`), because
 * that card's button is the fix and it sits below three tier rows and two other tiles.
 */
const tileEls: Partial<Record<BrainId, Element>> = {};
function holdTile(id: BrainId, el: Element | null): void {
  if (el) tileEls[id] = el;
  else delete tileEls[id];
}

onMounted(() => {
  const focus = showAll.value ? chipFocus.value : null;
  if (focus) void nextTick(() => tileEls[focus]?.scrollIntoView?.({ block: "nearest" }));
  // Once per session, and never on the Local AI card's copy of this component: the picker is opened
  // mid-sentence and a fetch on every open would be a request a minute for a price list.
  if (showAll.value && obConnected.value) void ensureCloudModels();
});

/**
 * Choosing a model from a tile chooses THE BRAIN TOO, when that brain can take the next message.
 *
 * Picking "Claude Opus 5" inside the Overblast tile and then finding the answer still coming from the
 * local chain is the same "nothing happens" this picker was fixed for in September: the press is
 * about which brain answers next, and the model is which one of that brain's. A brain that cannot be
 * selected yet (no token, a shut vault) keeps the model write alone, which is what it is worth.
 */
async function pickCloudModel(id: string): Promise<void> {
  if (id === obModel.value) return;
  if (!(await chooseOverblastModel(id))) return;
  const card = cards.value.find((c) => c.peer.id === "overblast");
  if (card && card.plan.action === "select" && !card.selected) await chooseCloudBrain(card.handle?.id ?? "overblast");
}
</script>

<template>
  <div class="text-[12px]">
    <!-- B20: which CLASS the next turns ask for. Not a cap — the run still answers on what is
         ready, and the line under the answer says which class actually did. -->
    <template v-if="showAll">
      <div class="flex items-center justify-between mb-1.5">
        <span class="ia-label font-pixel">{{ t("next turns") }}</span>
      </div>
      <div class="space-y-1 mb-2">
        <button
          v-for="option in tiers"
          :key="option.id"
          type="button"
          class="w-full text-left px-2.5 py-1.5 rounded-lg border transition-colors"
          :class="
            brainPreference === option.id
              ? 'border-[var(--color-phosphor)] bg-[color-mix(in_srgb,var(--color-phosphor)_8%,transparent)]'
              : 'border-[var(--color-line)] hover:bg-[var(--color-panel-2)]'
          "
          :title="option.hint"
          @click="setBrainPreference(option.id)"
        >
          <div class="flex items-center gap-1.5">
            <span class="text-[11px] font-medium" :class="brainPreference === option.id ? 'text-[var(--color-phosphor)]' : ''">
              {{ option.label }}
            </span>
            <TablerIcon v-if="brainPreference === option.id" name="check" :size="12" class="text-[var(--color-phosphor)]" />
          </div>
          <div class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">{{ option.detail }}</div>
        </button>
      </div>

      <div class="ia-label font-pixel mb-1.5">{{ t("brain") }}</div>

      <button
        type="button"
        class="w-full text-left px-2.5 py-2 rounded-lg border mb-1.5"
        :class="isAuto ? 'border-[var(--color-phosphor)] bg-[color-mix(in_srgb,var(--color-phosphor)_8%,transparent)]' : 'border-[var(--color-line)] hover:bg-[var(--color-panel-2)]'"
        @click="useAutomatic()"
      >
        <div class="flex items-center gap-1.5">
          <TablerIcon name="brain" :size="14" class="shrink-0 text-[var(--color-ink-dim)]" />
          <span class="font-medium">{{ t("Automatic") }}</span>
          <TablerIcon v-if="isAuto" name="check" :size="12" class="text-[var(--color-phosphor)]" />
        </div>
        <div class="text-[11px] text-[var(--color-ink-dim)] mt-0.5">{{ autoLine }}</div>
      </button>

      <!-- ONE TILE PER BRAIN: its name, the model it is set to, one line of status — and, when it is
           open, everything that brain offers. A peer this browser cannot run at all is the only
           tile that does not open, and it prints the provider's own reason. -->
      <div
        v-for="card in cards"
        :key="card.peer.id"
        :ref="(el) => holdTile(card.peer.id, el as Element | null)"
        :data-brain="card.peer.id"
        class="rounded-lg border mb-1.5 overflow-hidden"
        :class="[
          card.selected && !isAuto
            ? 'border-[var(--color-phosphor)] bg-[color-mix(in_srgb,var(--color-phosphor)_8%,transparent)]'
            : 'border-[var(--color-line)]',
          card.plan.action === 'blocked' ? 'opacity-60' : '',
        ]"
      >
        <button
          type="button"
          class="w-full text-left px-2.5 py-2 disabled:cursor-not-allowed hover:bg-[var(--color-panel-2)]"
          :disabled="card.plan.action === 'blocked'"
          :title="card.plan.action === 'blocked' ? card.plan.reason : card.status"
          @click="toggleBrainTile(card.peer.id)"
        >
          <div class="flex items-center gap-1.5">
            <TablerIcon :name="ICONS[card.peer.id]" :size="14" class="shrink-0" :class="TONE_CLASS[card.tone]" />
            <span class="font-medium truncate">{{ card.peer.label }}</span>
            <TablerIcon v-if="card.selected && !isAuto" name="check" :size="12" class="text-[var(--color-phosphor)]" />
            <!-- Where the press goes, said before it is pressed. A card with a NEED says it with its
                 own button below instead, so the badge would be the same thing twice. -->
            <span v-if="card.plan.action === 'setup' && !card.need" class="text-[10px] px-1 rounded bg-[var(--color-line)] text-[var(--color-ink-dim)]">
              {{ t("set up") }}
            </span>
            <TablerIcon
              :name="openTile === card.peer.id ? 'chevron-down' : 'chevron-right'"
              :size="13"
              class="ms-auto shrink-0 text-[var(--color-ink-dim)]"
            />
          </div>
          <!-- WHICH MODEL THIS BRAIN IS SET TO, inside the tile. Absent rather than invented on a
               brain that has none to name (`lib/brain-tile.ts`). -->
          <div v-if="tileModels[card.peer.id]" class="text-[11px] text-[var(--color-ink)] truncate mt-0.5">
            {{ tileModels[card.peer.id] }}
          </div>
          <div v-if="!card.need" class="text-[11px] mt-0.5" :class="TONE_CLASS[card.tone]">
            {{ card.plan.action === "blocked" ? card.plan.reason : card.status }}
          </div>
        </button>

        <div v-if="card.need" class="px-2.5 pb-2">
          <BrainNeedButton :card="card" />
        </div>

        <div v-if="openTile === card.peer.id" class="px-2.5 pb-2 pt-2 border-t border-[var(--color-line)] space-y-1.5">
          <!-- CHOOSE THE BRAIN ITSELF, for a tile whose options are not what is being changed. It is
               offered only where the plan says this brain can take the next message. -->
          <button
            v-if="card.plan.action === 'select' && !(card.selected && !isAuto)"
            type="button"
            class="ia-btn w-full h-8 text-[11px]"
            @click="pressBrain(card)"
          >
            {{ t("Use this brain") }}
          </button>

          <!-- Local: the mirror's rows, the same list the Local AI card draws. -->
          <LocalModelList v-if="card.peer.id === 'local'" />

          <!-- Overblast: the workspace's catalogue when it is connected, its sign-in when it is not. -->
          <template v-else-if="card.peer.id === 'overblast'">
            <template v-if="obConnected">
              <!-- What the workspace holds, in full, and the way out when it is too little
                   (2026-09-24). The composer's amount opens the picker on this tile. -->
              <OverblastCreditsLine />
              <div class="ia-label font-pixel mb-1">{{ t("models your workspace runs") }}</div>
              <CloudModelList :current="obModel" :disabled="!!card.unreachable" @pick="pickCloudModel" />
            </template>
            <template v-else>
              <button
                type="button"
                class="ia-btn ia-btn-primary w-full h-8 text-[11px] inline-flex items-center justify-center gap-1.5"
                :disabled="!!card.unreachable"
                :title="card.unreachable ?? card.status"
                @click="openOverblastDoor()"
              >
                {{ t("Connect to your 00 workspace") }}
                <TablerIcon name="external-link" :size="12" />
              </button>
              <p v-if="activateError" class="text-[11px] text-[var(--color-red)]">{{ activateError }}</p>
            </template>
          </template>

          <!-- The key: the Connections card's own form, shared rather than copied. -->
          <ByokSetup
            v-else-if="card.peer.id === 'byok'"
            :disabled="!!card.unreachable"
            @saved="say($event)"
            @failed="say($event, true)"
          />

          <!-- Sponsored: the pool publishes no model to this browser, so the tile is its door — the
               person's sign-in before it is one, and their allowance and last sponsor after. -->
          <SponsoredSetup
            v-else-if="card.peer.id === 'sponsored'"
            :disabled="!!card.unreachable"
            @saved="say($event)"
            @failed="say($event, true)"
          />

          <!-- The Mac: the choice this browser was already offered, where the brain is chosen.
               Enrolling a browser stays on the Mac card — it is done once, at a Mac. -->
          <template v-else>
            <MacAgentList />
            <p v-if="!macEngines.length" class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
              {{ card.peer.needs }}
            </p>
          </template>

          <p v-if="notice" class="text-[11px] text-[var(--color-phosphor)]">{{ notice }}</p>
          <p v-if="failure" class="text-[11px] text-[var(--color-red)]">{{ failure }}</p>
        </div>
      </div>

      <div v-if="!companionHidden" class="px-2.5 py-1.5 mb-1.5 rounded-lg border border-[var(--color-line)]">
        <CompanionLine />
      </div>
    </template>

    <!-- The Local AI card's copy of this component: the rows, and nothing above them. -->
    <LocalModelList v-else />
  </div>
</template>
