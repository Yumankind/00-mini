<script setup lang="ts">
/**
 * Each card leads with what it NEEDS, because that is the decision the person is making. A remote card
 * offline is greyed with one line of why and its form is disabled rather than hidden — hiding
 * it would make the app look like it has fewer options than it does.
 *
 * Nothing here names a price, a plan or a tier: the house rule is that clients render what the
 * contract sends, and the contract for those is the worker's, not ours.
 *
 * ── THE LOCAL CARD HAS NO SENTENCES OF ITS OWN (QA 2026-09-11, G4) ───────────────────────────────
 *
 * It said "Local AI · downloading" before a row had been chosen and before a byte had moved, "ready"
 * while the weights were still absent, and "downloading 37%" for a download that had been stopped —
 * three lies from one card, while the composer's chip was honest about the same provider every time.
 * The chip was honest because it renders `lib/model-chip.ts` and `lib/readiness.ts`; the card was
 * lying because it wrote its own prose beside a bar it computed itself. So the card now renders those
 * SAME pure functions — one source, and a disagreement between the chip and this card becomes
 * impossible rather than merely unlikely — and its buttons say what the state actually allows:
 * download, stop, choose, or (when the weights are here) unload.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import TablerIcon from "./TablerIcon.vue";
import BrainNeedButton from "./BrainNeedButton.vue";
import ByokSetup from "./ByokSetup.vue";
import CloudModelList from "./CloudModelList.vue";
import OverblastWallet from "./OverblastWallet.vue";
import CloudRunsCard from "./CloudRunsCard.vue";
import ModelRegionControl from "./ModelRegionControl.vue";
import SponsoredSetup from "./SponsoredSetup.vue";
import VaultInline from "./VaultInline.vue";
import { type BrainId } from "../lib/brains.js";
import { agent } from "../state/agent.js";
import {
  brainCardWanted,
  cards,
  chooseBrain,
  connectionsError,
  selectedBrain,
  settings,
  startBrainPolling,
  takeBrainCard,
} from "../state/connections.js";
import { tileModels } from "../state/brain-tiles.js";
import ModelPicker from "./ModelPicker.vue";
import {
  forgetLocalRow,
  loadLocalRows,
  localChoice,
  localGate,
  localRows,
  localRowsLoaded,
  syncLocalBrain,
  unloadLocal,
} from "../state/local-models.js";
import { useT } from "../i18n/vue.js";
import { brainShortName, downloadLine, pendingDownloadNote } from "../lib/model-chip.js";
import { downloadPercent, type Readiness } from "../lib/readiness.js";
import { noteDownloadStopped, preloadBusy, preloadError, preloadLocal } from "../state/model-choice.js";
import { lockedLine, refreshVault, secretsLocked, vaultState } from "../state/vault.js";
import { overblastSignedIn } from "../state/overblast-account.js";
import {
  activateAllModels,
  activateComms,
  activateError,
  chooseOverblastModel,
  activatePasting,
  activatePlan,
  activateReading,
  activateToken,
  activateTokenProblem,
  activateWorkspaceId,
  activateWorkspaceName,
  disconnectOverblast,
  finishWithPastedToken,
  loadCloudModels,
  openOverblastDoor,
  refreshFacts,
  setActivatePasting,
  setActivateToken,
} from "../state/activate-brain.js";
import { commsChips, commsLabel } from "../lib/workspace-comms.js";

const ICONS: Record<BrainId, string> = {
  local: "cpu",
  sponsored: "sparkles",
  overblast: "cloud",
  byok: "key",
  remote: "device-laptop",
};

const TONE_CLASS = {
  ok: "text-[var(--color-phosphor)]",
  busy: "text-[var(--color-cyan)]",
  warn: "text-[var(--color-amber)]",
  off: "text-[var(--color-ink-dim)]",
} as const;

const { t } = useT();

/**
 * THE CARD THAT IS OPEN, and why it is taken here rather than on mount.
 *
 * `takeBrainCard()` answers the peer somebody arrived for (the composer picker's setup row), and
 * reading it in SETUP means the pane's very first paint already has that card open and its own reads
 * already in flight. On mount it was one frame later and one render behind. The scroll still belongs
 * to `onMounted`, because there is no element to scroll to until there is a DOM.
 */
const arrived = takeBrainCard();
const openCard = ref<BrainId | null>(arrived);
const notice = ref<string | null>(null);
const failure = ref<string | null>(null);

const locked = computed(() => !vaultState.value.unlocked);
let stopPolling: (() => void) | null = null;

onMounted(() => {
  // The phone's one-line note is drawn from the bootstrap's answer, which is copied rather
  // than computed — so it is read once here, before anything is opened.
  syncLocalBrain();
  stopPolling = startBrainPolling();
  // The card taken in setup, plus one last look for an ask that landed between setup and mount.
  openWanted(arrived ?? takeBrainCard());
});
onBeforeUnmount(() => stopPolling?.());

/**
 * THE CARD SOMEBODY ARRIVED FOR (2026-09-17) — the far end of the composer picker's setup row.
 *
 * A row in the chip's panel that needs a key, an account or a connection asks for its peer
 * (`askForBrainCard`), App.vue shows Settings, and this pane mounts with the id still waiting. It is
 * TAKEN rather than read, so the next visit to Connections opens on whatever the person left open
 * rather than re-opening a card they dealt with days ago. The watcher is for the pane that is
 * already mounted when the ask lands.
 */
function openWanted(wanted: BrainId | null = takeBrainCard()): void {
  if (!wanted) return;
  openCard.value = wanted;
  cardOpened(wanted);
  // `start`, not `center`: a card that has just been opened is tall, and centring it puts its own
  // name and status line above the top of the pane — the two things the person came to read.
  void nextTick(() => cardEls[wanted]?.scrollIntoView({ block: "start", behavior: "smooth" }));
}
watch(brainCardWanted, (id) => {
  if (id) openWanted();
});

/**
 * WHAT A CARD ASKS FOR THE MOMENT IT IS OPENED, and never before (the rule the mirror's catalogue
 * already kept): a first paint must not wait on a bucket, and a person who never opens a card never
 * asks its peer for anything.
 */
function cardOpened(id: BrainId): void {
  if (id === "local" && !localRowsLoaded.value) void loadLocalRows();
  // Which of the two vault forms a card offers is read from the vault rather than remembered from
  // boot, for the reason the activation modal re-reads it: the wrong one is a dead end again. Both
  // cards that seal something ask — the Overblast fallback and BYOK.
  if (id === "overblast" || id === "byok") void refreshVault();
  if (id !== "overblast") return;
  // The model list is what the paste fallback's model is derived FROM (the recommended row, as the
  // activation modal picks it), and the facts are the workspace, the plan, the wallet and the
  // channels. Both are the activation's own calls, so the card and the modal can never disagree.
  void loadCloudModels();
  void refreshFacts();
}

/** One element per card, so "scroll to it" needs no id attribute and no document query. */
const cardEls: Partial<Record<BrainId, HTMLElement>> = {};
function holdCard(id: BrainId, el: Element | { $el?: unknown } | null): void {
  if (el instanceof HTMLElement) cardEls[id] = el;
  else delete cardEls[id];
}

function toggle(id: BrainId): void {
  openCard.value = openCard.value === id ? null : id;
  notice.value = null;
  failure.value = null;
  if (openCard.value) cardOpened(openCard.value);
}

const localCard = computed(() => cards.value.find((c) => c.peer.id === "local") ?? null);
const localReadiness = computed<Readiness | null>(() => localCard.value?.handle?.readiness ?? null);
/** The row the consent line is about: the chosen one, once the catalogue knows it. */
const chosenRow = computed(() => localRows.value.find((r) => r.selected) ?? null);

const loadedName = computed(() =>
  brainShortName(
    { id: "local", peer: "local", readiness: localReadiness.value ?? { ready: false, reason: "download" } },
    { localModel: settings.value.localModel?.label ?? localChoice.value?.label ?? chosenRow.value?.row.label ?? null },
  ),
);

/** The download in flight, said in `downloadLine`'s words and measured by `downloadPercent`. */
const localDownload = computed(() => {
  const readiness = localReadiness.value;
  if (!readiness) return null;
  const text = downloadLine(loadedName.value, readiness);
  return text ? { text, percent: downloadPercent(readiness) } : null;
});
/** The weights are simply not here, and nothing is fetching them — never a bar at nothing. */
const localPending = computed(() => {
  const readiness = localReadiness.value;
  return readiness ? pendingDownloadNote(loadedName.value, readiness) : null;
});
/** Stopped with the bytes kept: the one state whose button is "resume", not "stop". */
const localPaused = computed(() => {
  const readiness = localReadiness.value;
  return !!readiness && !readiness.ready && readiness.progress?.phase === "paused";
});
/** Bytes actually moving (or compiling) right now — the only state a Stop button belongs in. */
const localMoving = computed(() => localDownload.value !== null && !localPaused.value);
const localHere = computed(() => localReadiness.value?.ready === true);

/**
 * "Remove the download from this device" — the disk's half of Unload (2026-09-13).
 *
 * It goes through the SAME store call the picker's per-row action uses (`forgetLocalRow`), so the
 * card and the list cannot end up meaning two different things by "remove": the leader is unloaded,
 * the bytes are deleted through the runtime that wrote them, the crash latch is reset and the choice
 * falls back to this device's default.
 */
const forgetting = ref(false);
async function removeChosenDownload(): Promise<void> {
  const row = chosenRow.value;
  if (!row || forgetting.value) return;
  forgetting.value = true;
  try {
    await run(async () => {
      await forgetLocalRow(row.row);
      return "The download is gone from this device.";
    });
  } finally {
    forgetting.value = false;
  }
}

function stopDownload(): void {
  // The same two calls the composer's Stop makes, minus the run abort: there is no run here.
  agent.value?.stopLocalLoads();
  noteDownloadStopped();
}

async function run(work: () => Promise<string | void>): Promise<void> {
  notice.value = null;
  failure.value = null;
  try {
    const message = await work();
    notice.value = typeof message === "string" ? message : "Saved.";
  } catch (err) {
    failure.value = err instanceof Error ? err.message : String(err);
  }
}

// ── The Overblast card: one sign-in, then what that workspace is ─────────────────────────────────

/**
 * The three boxes are gone because the flow already answers all three: the base is derived from the
 * worker origin (`brainBaseUrl`), the model is the proxy catalogue's recommended row, and the token
 * is MINTED for this browser at the end of the sign-in. What is left is the one question a person
 * can actually answer, which workspace, and the console is where it is answered.
 *
 * EVERY CALL BELOW IS THE ACTIVATION'S OWN (`state/activate-brain.ts`). Not one line of the sequence
 * is re-implemented here: this card and `ActivateBrainModal.vue` are two doors onto the same road,
 * and the day they forked would be the day one of them stopped minting a revocable token.
 */
const obConnected = computed(() => Boolean(settings.value.overblast?.model));
/** The model the brain actually answers on, which is the one in the settings document. */
const obModelInUse = computed(() => settings.value.overblast?.model ?? null);
/** The plan as the entitlement named it; `none` is a workspace on no plan and is not a name. */
const obPlan = computed(() => {
  const held = activatePlan.value;
  return held && held.plan && held.plan !== "none" ? held.plan : null;
});
/**
 * The two channel chips, or none at all while no allowance has been read. They carry the connected
 * workspace's id, so pressing one opens the console ON THIS WORKSPACE rather than on whichever it
 * had selected last.
 */
const obChips = computed(() => commsChips(activateComms.value, activateWorkspaceId.value));
/** Anything read about the workspace is worth drawing, even before a token has been minted. */
const obKnows = computed(() =>
  Boolean(
    activateWorkspaceName.value || activateWorkspaceId.value || obPlan.value || obModelInUse.value,
  ),
);

/**
 * The card printed the one model id it was connected with and offered no way to change it, so the
 * whole list the activation modal shows at step 1 was reachable only by disconnecting. It was a
 * `<select>` of names for a day, and it is the picker's own list now (`CloudModelList.vue`), because
 * the second half of the same round asked for the options *"with prices"* — and a price, a window and
 * a recommended mark are three things a select cannot hold.
 *
 * A model the workspace is actually running that the catalogue does not list is still named, under
 * the list: a screen that showed some other row as the chosen one would be lying about which brain
 * answers.
 */
const obModelListed = computed(() => activateAllModels.value.some((m) => m.id === obModelInUse.value));

async function pickOverblastModel(id: string): Promise<void> {
  if (!id || id === obModelInUse.value) return;
  notice.value = null;
  failure.value = null;
  const name = activateAllModels.value.find((m) => m.id === id)?.name ?? id;
  if (await chooseOverblastModel(id)) {
    notice.value = t("{model} will answer your next message.", { model: name });
  }
}

const copiedId = ref(false);
async function copyWorkspaceId(): Promise<void> {
  const id = activateWorkspaceId.value;
  if (!id) return;
  try {
    await navigator.clipboard.writeText(id);
    copiedId.value = true;
    setTimeout(() => (copiedId.value = false), 1600);
  } catch {
    /* a browser that refuses the clipboard still shows the id to select by hand */
  }
}

/**
 * THE FRONT DOOR is `openOverblastDoor` (`state/activate-brain.ts`) since 2026-09-18, because the
 * composer's Overblast tile offers it too: a browser with no session goes out to the console's
 * approval page, one that is already signed in has the rest of the sequence to walk, and that
 * decision may not live in two components.
 */
async function connectWorkspace(): Promise<void> {
  notice.value = null;
  failure.value = null;
  await openOverblastDoor();
}

/**
 * The fallback's save, which is the activation's own `finishWithPastedToken` and never a second
 * `saveOverblast` call: the base and the model come from the same two rules the mint uses, and a
 * refusal is REPORTED rather than swallowed, because that function answers false instead of
 * throwing and a green "sealed" line over a token that was not is the one outcome worth a branch.
 */
async function savePastedToken(): Promise<void> {
  notice.value = null;
  failure.value = null;
  if (!(await finishWithPastedToken())) return;
  setActivatePasting(false);
  notice.value = t("Token sealed in your vault.");
}

</script>

<template>
  <section>
    <div class="flex items-center justify-between mb-2">
      <h2 class="ia-label font-pixel">Brain</h2>
      <button
        type="button"
        class="text-[10px]"
        :class="selectedBrain === 'auto' ? 'text-[var(--color-phosphor)]' : 'text-[var(--color-ink-dim)]'"
        @click="chooseBrain('auto')"
      >
        Automatic
      </button>
    </div>

    <p v-if="connectionsError" class="text-[11px] text-[var(--color-red)] mb-2">{{ connectionsError }}</p>

    <p v-if="secretsLocked" class="text-[11px] text-[var(--color-amber)] leading-relaxed mb-2">
      {{ lockedLine }} Unlock it under Vault, below.
    </p>

    <div class="space-y-2">
      <div
        v-for="card in cards"
        :key="card.peer.id"
        :ref="(el) => holdCard(card.peer.id, el as Element | null)"
        class="panel overflow-hidden"
        :class="card.unreachable ? 'ia-unreachable' : ''"
        :style="
          card.selected
            ? { borderColor: 'color-mix(in srgb, var(--color-phosphor) 45%, transparent)' }
            : undefined
        "
      >
        <button type="button" class="w-full flex items-start gap-2.5 px-3 py-2.5 text-left" @click="toggle(card.peer.id)">
          <TablerIcon :name="ICONS[card.peer.id]" :size="17" class="mt-0.5 shrink-0" :class="TONE_CLASS[card.tone]" />
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5">
              <span class="text-[13px] font-medium">{{ card.peer.label }}</span>
              <TablerIcon v-if="card.selected" name="check" :size="12" class="text-[var(--color-phosphor)]" />
            </div>
            <div v-if="tileModels[card.peer.id]" class="text-[11px] text-[var(--color-ink)] truncate">
              {{ tileModels[card.peer.id] }}
            </div>
            <div class="text-[11px]" :class="TONE_CLASS[card.tone]">{{ card.status }}</div>
            <div class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed mt-0.5">
              {{ card.unreachable ?? card.peer.needs }}
            </div>
          </div>
          <TablerIcon
            :name="openCard === card.peer.id ? 'chevron-down' : 'chevron-right'"
            :size="14"
            class="mt-1 shrink-0 text-[var(--color-ink-dim)]"
          />
        </button>

        <!-- The status line's need, pressable (2026-09-24): the same button the composer's picker
             draws, so "unlock your vault" opens the vault here too rather than pointing at a pane. -->
        <div v-if="card.need" class="px-3 pb-2.5">
          <BrainNeedButton :card="card" />
        </div>

        <div v-if="openCard === card.peer.id" class="px-3 pb-3 space-y-2 border-t border-[var(--color-line)] pt-2.5">
          <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">{{ card.peer.blurb }}</p>

          <!-- Local: WHICH model, from the mirror. A phone gets no picker at all. -->
          <template v-if="card.peer.id === 'local'">
            <p v-if="card.tone === 'off'" class="text-[11px] text-[var(--color-amber)]">
              This browser has no WebGPU, so the local brain cannot run here. Everything else still works.
            </p>
            <template v-else>
              <!-- ONE source for every word about this download: `downloadLine` when something is
                   moving, `pendingDownloadNote` when nothing is, and the bar only where there is a
                   percentage to draw. The card invents nothing of its own (G4). -->
              <div v-if="localDownload" class="space-y-1">
                <div v-if="localDownload.percent !== null" class="h-1 rounded-full bg-[var(--color-line)] overflow-hidden">
                  <div class="h-full bg-[var(--color-cyan)]" :style="{ width: `${localDownload.percent}%` }"></div>
                </div>
                <p class="text-[11px] text-[var(--color-ink-dim)]">{{ localDownload.text }}</p>
              </div>
              <p v-else-if="localPending" class="text-[11px] text-[var(--color-ink-dim)]">{{ localPending }}</p>
              <p v-else-if="localHere" class="text-[11px] text-[var(--color-ink-dim)]">
                <span class="text-[var(--color-ink)]">{{ loadedName }}</span> is on this device and loaded.
              </p>

              <!-- The composer's picker, mounted here: one list, one set of words, one download. -->
              <!-- THE MEMORY GATE, said on the card too (2026-09-12) — the same sentence the picker
                   inside it shows, because a person who opened Local AI to find out why nothing is
                   downloading must not have to scroll to the list to be told. -->
              <p v-if="localGate" class="text-[11px] text-[var(--color-amber)] leading-relaxed">
                {{
                  localGate === "ios"
                    ? t("No local brain fits an iPhone's memory yet. Use a stronger brain, your own keys, or 00 on your Mac.")
                    : t("No local brain fits this phone's memory yet. Use a stronger brain, your own keys, or 00 on your Mac.")
                }}
              </p>

              <ModelPicker section="local" />

              <!-- The consent line, about the row that is actually chosen rather than about models
                   in general. The fallback's own licence is named too: the router may reach it. -->
              <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
                <template v-if="chosenRow">
                  {{ chosenRow.row.label }} is published under the
                  <a class="underline" :href="chosenRow.licenseUrl" target="_blank" rel="noopener">{{ chosenRow.licenseName }}</a>
                  <template v-if="chosenRow.useRestrictionsUrl">
                    and its
                    <a class="underline" :href="chosenRow.useRestrictionsUrl" target="_blank" rel="noopener">Prohibited Use Policy</a>
                  </template>
                  <template v-if="chosenRow.termsCopyUrl">
                    (<a class="underline" :href="chosenRow.termsCopyUrl" target="_blank" rel="noopener">copy</a>)</template
                  >. Downloading it accepts them.
                  <template v-if="chosenRow.attribution"> {{ chosenRow.attribution }}.</template>
                </template>
                <template v-else>
                  Local models run under their publishers' licences, named on each row before it downloads.
                </template>
                The fallback model is Llama 3.2, under the
                <a class="underline" href="https://www.llama.com/llama3_2/license/" target="_blank" rel="noopener">Llama 3.2 Community License</a>.
              </p>

              <!-- The buttons ARE the state: stop what is running, resume what was stopped, fetch
                   what is absent, give back what is loaded. Never all four at once. -->
              <!-- No download button on a device nothing fits: the sentence above is the whole of
                   what this card can offer, and a button that starts a load that kills the tab is
                   exactly the thing being removed. -->
              <template v-if="localGate" />
              <button
                v-else-if="localMoving"
                type="button"
                class="ia-btn w-full h-8 text-[11px]"
                @click="stopDownload()"
              >
                Stop the download — the bytes so far are kept
              </button>
              <button
                v-else-if="!localHere"
                type="button"
                class="ia-btn w-full h-8 text-[11px]"
                :disabled="preloadBusy"
                @click="run(() => preloadLocal().then(() => 'Downloading now.'))"
              >
                {{ localPaused ? "Resume the download" : "Download it to this device now" }}
              </button>
              <button
                v-else
                type="button"
                class="ia-btn w-full h-8 text-[11px]"
                @click="run(unloadLocal)"
              >
                Unload — give the GPU back
              </button>

              <button
                v-if="localHere && chosenRow"
                type="button"
                class="ia-btn w-full h-8 text-[11px]"
                :disabled="forgetting"
                @click="removeChosenDownload()"
              >
                {{ forgetting ? t("Removing…") : t("Remove the download from this device") }}
              </button>

              <button
                type="button"
                class="ia-btn w-full h-8 text-[11px]"
                :disabled="card.selected"
                @click="run(() => chooseBrain('local').then(() => 'Local AI will answer.'))"
              >
                {{ card.selected ? "Local AI answers your messages" : "Use the local brain" }}
              </button>
              <p v-if="preloadError" class="text-[11px] text-[var(--color-red)]">{{ preloadError }}</p>
            </template>
          </template>

          <!-- Sponsored: the person signs in ON sponsoredtokens and spends the public pool from here.
               The form is `SponsoredSetup.vue`, because the composer's tile opens the same door and
               two copies of it is two places to keep one flow in step. -->
          <SponsoredSetup
            v-else-if="card.peer.id === 'sponsored'"
            where="settings"
            :disabled="!!card.unreachable"
            @saved="notice = $event"
            @failed="failure = $event"
          />

          <!-- Overblast: one sign-in, and then what that workspace is. The three boxes this card used
               to lead with (a base URL, a model id, a pasted `sk-obd`) are behind the fallback link
               at the bottom: everything they asked for is derived by the flow. -->
          <template v-else-if="card.peer.id === 'overblast'">
            <!-- WHAT WAS READ, and only what was read. Every line is left out while its own fact is
                 missing, so a card that could not reach the worker says less rather than guessing. -->
            <dl v-if="obKnows" class="text-[11px] leading-relaxed">
              <!-- THE NAME, THEN THE ID. The name is what somebody recognises; the id is what every
                   console URL, worker log and support question is keyed on, so it is here too — one
                   muted monospace line under the name, with a copy button beside it. -->
              <div v-if="activateWorkspaceName || activateWorkspaceId" class="flex gap-1.5 min-w-0">
                <dt class="text-[var(--color-ink-dim)] shrink-0">{{ t("Workspace") }}</dt>
                <dd class="min-w-0 flex-1">
                  <span v-if="activateWorkspaceName" class="block truncate">{{ activateWorkspaceName }}</span>
                  <span v-if="activateWorkspaceId" class="flex items-center gap-1 min-w-0">
                    <span class="font-mono text-[10px] text-[var(--color-ink-faint)] truncate">
                      {{ activateWorkspaceId }}
                    </span>
                    <button
                      type="button"
                      class="ia-btn ia-btn-ghost w-5 h-5 shrink-0"
                      :title="t('Copy the workspace id')"
                      @click="copyWorkspaceId()"
                    >
                      <TablerIcon :name="copiedId ? 'check' : 'copy'" :size="11" />
                    </button>
                  </span>
                </dd>
              </div>
              <div v-if="obPlan" class="flex gap-1.5 min-w-0">
                <dt class="text-[var(--color-ink-dim)] shrink-0">{{ t("Plan") }}</dt>
                <dd class="min-w-0 truncate">{{ obPlan }}</dd>
              </div>
            </dl>

            <OverblastWallet v-if="obConnected || activateWorkspaceId" />

            <!-- CLOUD SESSIONS (2026-09-23, dark behind VITE_MINI_CLOUD_SESSIONS): the runs this
                 browser handed to the workspace's cloud, and what came home. -->
            <CloudRunsCard />

            <!-- THE MODEL IS A CHOICE, not a printed id — and since the tiles
                 round it is the same LIST the composer's picker draws (`CloudModelList.vue`) rather
                 than a select of names, because the prices are half the reason anybody opens it. -->
            <template v-if="obModelInUse">
              <!-- WHERE its requests are processed (2026-09-23, the Mac's control): only here, beside
                   the brain on AI credits. The list below is the region's shelf. -->
              <ModelRegionControl :disabled="!!card.unreachable" />
              <div class="ia-label font-pixel">{{ t("models your workspace runs") }}</div>
              <CloudModelList
                :current="obModelInUse"
                :disabled="!!card.unreachable"
                @pick="pickOverblastModel"
              />
              <p v-if="!obModelListed" class="text-[11px] font-mono truncate text-[var(--color-ink-dim)]">
                {{ obModelInUse }}
              </p>
            </template>

            <!-- THE CHANNELS THAT WORKSPACE HAS. Read-only: an active chip goes
                 to the console page where that channel is used, an inactive one to the page where it
                 is turned on, and nothing at all is drawn while no allowance has been read. -->
            <div v-if="obChips.length" class="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span class="text-[var(--color-ink-dim)]">{{ t("Channels") }}</span>
              <template v-for="chip in obChips" :key="chip.id">
                <a
                  v-if="chip.href"
                  :href="chip.href"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--color-line)]"
                  :class="chip.active ? 'text-[var(--color-phosphor)]' : 'text-[var(--color-ink-dim)]'"
                >
                  <TablerIcon v-if="chip.active" name="circle-check" :size="11" />
                  {{ commsLabel(chip.id) }}
                </a>
                <span
                  v-else
                  class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--color-line)]"
                  :class="chip.active ? 'text-[var(--color-phosphor)]' : 'text-[var(--color-ink-dim)]'"
                >
                  {{ commsLabel(chip.id) }}
                </span>
              </template>
            </div>

            <p v-if="activateReading" class="text-[11px] text-[var(--color-ink-faint)]">
              {{ t("Checking your account…") }}
            </p>
            <!-- ONE PLACE A REFUSAL IS SHOWN. Every call this card makes is the activation's, so its
                 error is the one that is true here; copying it into the card's own line would be two
                 places to keep in step and a way to show the same sentence twice. -->
            <p v-if="activateError" class="text-[11px] text-[var(--color-red)]">{{ activateError }}</p>

            <!-- THE FRONT DOOR: one button, and the console answers the rest. -->
            <button
              v-if="!obConnected"
              type="button"
              class="ia-btn ia-btn-primary w-full h-8 text-[11px] inline-flex items-center justify-center gap-1.5"
              :disabled="!!card.unreachable"
              @click="connectWorkspace()"
            >
              {{ t("Connect to your 00 workspace") }}
              <TablerIcon name="external-link" :size="12" />
            </button>

            <button
              v-if="obConnected"
              type="button"
              class="ia-btn w-full h-8 text-[11px]"
              :disabled="card.selected || !!card.unreachable"
              @click="run(() => chooseBrain('overblast').then(() => t('Your workspace answers the next message.')))"
            >
              {{ card.selected ? t("Connected") : t("Use this brain") }}
            </button>

            <!-- DISCONNECT IS BOTH HALVES: the `obs_` session is revoked at the worker
                 (`POST /auth/app-logout`) and this browser's own device token is unsealed with it.
                 The device row stays listed in the console, where a workspace's owner revokes it for
                 good; a token nobody holds any more cannot spend anything in the meantime. -->
            <button
              v-if="obConnected || overblastSignedIn"
              type="button"
              class="ia-btn w-full h-8 text-[11px]"
              @click="run(() => disconnectOverblast().then(() => t('This browser is disconnected from that workspace.')))"
            >
              {{ t("Disconnect") }}
            </button>

            <!-- The operator's own road: a token minted somewhere else. The base and the model are
                 the flow's (`brainBaseUrl`, the catalogue's recommended row), so there is nothing to
                 type but the secret, and the vault rule is the same one it has always been. -->
            <template v-if="activatePasting">
              <input
                :value="activateToken"
                type="password"
                class="ia-input text-[12px] font-mono"
                placeholder="sk-obd-…"
                :disabled="!!card.unreachable"
                @input="setActivateToken(($event.target as HTMLInputElement).value)"
              />
              <p v-if="activateTokenProblem" class="text-[11px] text-[var(--color-amber)]">
                {{ activateTokenProblem }}
              </p>
              <!-- A shut vault is a thing to open here, not a thing to be told about: the same
                   inline form the gate and the activation draw, and the pasted token is saved the
                   moment it opens. -->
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
                      ? t("Unlock your vault first: the token is only ever stored sealed.")
                      : t("The token is only ever stored sealed, so this browser needs a vault to hold it.")
                  }}
                </p>
                <VaultInline @done="savePastedToken()" />
              </div>
              <button
                type="button"
                class="ia-btn w-full h-8 text-[11px]"
                :disabled="locked || !!activateTokenProblem || !activateToken || !!card.unreachable"
                @click="savePastedToken()"
              >
                {{ t("Save the token") }}
              </button>
            </template>
            <button
              v-else
              type="button"
              class="text-[11px] underline text-[var(--color-ink-faint)] self-start"
              @click="setActivatePasting(true)"
            >
              {{ t("Paste a device token instead") }}
            </button>
          </template>

          <!-- The Mac: nothing to set up HERE by design. The session is opened at the Mac by
               the person sitting in front of it, so this card explains and points; the two doors and
               the "Use as a brain" button live on the Mac card below. -->
          <template v-else-if="card.peer.id === 'remote'">
            <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
              The subscription is used on your Mac, by the app you signed in there. This browser only
              asks its agent a question and shows the answer — and it can only ask a Mac that admitted
              it, on the "00 on your Mac and phone" card below.
            </p>
            <button
              type="button"
              class="ia-btn w-full h-8 text-[11px]"
              :disabled="!card.handle?.provider || !!card.unreachable"
              @click="run(() => chooseBrain('remote').then(() => 'Your Mac answers the next message.'))"
            >
              Answer with my Mac
            </button>
          </template>

          <!-- BYOK: the key is written to the vault or it is not stored at all. The form, the vault
               door inside it and the seal are `ByokSetup.vue`, shared with the composer's tile. -->
          <ByokSetup v-else :disabled="!!card.unreachable" @saved="notice = $event" @failed="failure = $event" />

          <p v-if="notice" class="text-[11px] text-[var(--color-phosphor)]">{{ notice }}</p>
          <p v-if="failure" class="text-[11px] text-[var(--color-red)]">{{ failure }}</p>
        </div>
      </div>
    </div>
  </section>
</template>
