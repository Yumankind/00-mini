<script setup lang="ts">
/**
 * THE INBOX — every channel the connected workspace has, in one list.
 *
 * THIS IS NOT `InboxPane.vue`, which is the archive of strangers who wrote to THIS agent through the
 * embed on its owner's websites. This one is the connected Overblast workspace's real channels. The
 * two share a word and nothing else; `lib/comms-inbox.ts` says more about why the names are a trap.
 *
 * ── THREE SCREENS, AND THE GATE DECIDES WHICH ──────────────────────────────────────────────────
 *
 * No workspace, no channels, or the list. The first two are the same panel with different words and
 * a different button, because they are the same sentence at two distances: "there is nothing
 * connected" and "what is connected cannot do this yet". NO PRICE IS WRITTEN IN EITHER OF THEM —
 * the house rule (`docs/…/no-hardcoded-business-models`) and the reason the Overblast card names no
 * plan: what a channel costs is the console's page to say, from what the worker serves it, and a
 * number typed here is a number that goes stale in a file nobody thinks to check.
 *
 * ── A ROW OPENS IN THIS SAME COLUMN ────────────────────────────────────────────────────────────
 *
 * The thread replaces the list rather than opening beside it, which is `TasksPane.vue`'s shape and
 * the right one for a pane that is already one column of three on a desk and the whole screen on a
 * phone. Back is one press and the filters are where they were, because they are state in the store
 * and not in this component.
 *
 * ── AND THE DRAFT BUTTON DOES NOT SEND ─────────────────────────────────────────────────────────
 *
 * "Ask your agent" streams into the field and stops. Send is a separate press by a person, which is
 * the one door this round deliberately does not move.
 */
import { computed, onBeforeUnmount, onMounted } from "vue";
import TablerIcon from "./TablerIcon.vue";
import VisitEventRow from "./VisitEventRow.vue";
import { useT } from "../i18n/vue.js";
import {
  COMMS_FILTERS,
  allChannelsLabel,
  channelLabel,
  rowBadge,
  type CommsChannel,
  type CommsRow,
} from "../lib/comms-inbox.js";
import { plansPageUrl, socialPageUrl } from "../registry/overblast-link.js";
import {
  closeCommsConversation,
  closeCommsInbox,
  commsAutoReply,
  setCommsAutoReplyOff,
  commsComposer,
  commsDrafting,
  commsError,
  commsGate,
  commsLoading,
  commsOpenRow,
  commsPartial,
  commsReplyDoor,
  commsRows,
  commsSendError,
  commsSending,
  commsShownRows,
  commsHasJourney,
  commsJourneyShown,
  commsThread,
  commsThreadError,
  commsThreadLoading,
  commsThreadRows,
  toggleCommsJourney,
  commsUnreadCount,
  commsUnreadOnly,
  commsChannel,
  commsQuery,
  draftCommsReply,
  loadComms,
  openCommsConversation,
  openCommsInbox,
  sendCommsReply,
  setCommsChannel,
  setCommsComposer,
  setCommsQuery,
  toggleCommsUnreadOnly,
} from "../state/comms-inbox.js";
import { activateWorkspaceId, activateWorkspaceName, startOverblastSignIn } from "../state/activate-brain.js";
import { overblastSignedIn } from "../state/overblast-account.js";

const { t, tn } = useT();

/**
 * THE COMPOSER IS THE STORE'S (2026-09-18), not this component's.
 *
 * It was a local `ref` while the only writers were the keyboard and the draft button. `inbox_draft`
 * is a third: the agent fills the box for a conversation and opens it, which a component cannot be
 * asked to do from outside. `state/comms-inbox.ts` says the rest.
 */
const draft = computed({
  get: () => commsComposer.value,
  set: (next: string) => setCommsComposer(next),
});

/**
 * The console's two pages. Null on a build with no console, and the panel then says where to go
 * instead of drawing a button that goes nowhere — the rule every link in `registry/overblast-link.ts`
 * keeps.
 *
 */
const plansHref = computed(() => plansPageUrl(activateWorkspaceId.value));
const socialHref = computed(() => socialPageUrl(activateWorkspaceId.value));

const workspaceChip = computed(() => {
  const id = activateWorkspaceId.value;
  const name = activateWorkspaceName.value;
  if (!name && !id) return null;
  return { label: name ?? id ?? "", id: id ?? "" };
});

/** The chip row: "All" and the four channels, in the order the filter list gives them. */
const chips = computed(() =>
  COMMS_FILTERS.map((id) => ({ id, label: id ? channelLabel(id) : allChannelsLabel() })),
);

/**
 * A channel switched on with no account connected to it: the list is empty and CORRECT. A line under
 * a working screen, never a wall — the person is entitled to the inbox, and the inbox is empty.
 */
const nothingConnected = computed(
  () => commsGate.value === "ready" && !commsLoading.value && !commsError.value && commsRows.value.length === 0,
);

/** The composer is a field and a Send when this row has a door, and a sentence when it has none. */
const canReply = computed(() => commsReplyDoor.value?.kind !== "none" && commsReplyDoor.value !== null);
const noReplyReason = computed(() =>
  commsReplyDoor.value?.kind === "none" ? commsReplyDoor.value.why : null,
);

/** The time on a row, in the reader's own locale. A row with no clock shows nothing rather than "—". */
function when(at: number | null): string {
  if (!at) return "";
  try {
    return new Date(at).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
  } catch {
    return "";
  }
}

function openRow(row: CommsRow): void {
  void openCommsConversation(row.id);
}

function chip(id: CommsChannel | null): void {
  setCommsChannel(id);
}

async function send(): Promise<void> {
  const body = draft.value;
  if (!body.trim()) return;
  if (await sendCommsReply(body)) draft.value = "";
}

/** The draft streams straight into the field, and the person may type over it while it does. */
function askAgent(): void {
  void draftCommsReply((text) => {
    draft.value = text;
  });
}

onMounted(() => {
  void openCommsInbox();
});

// THE POLL STOPS WHEN THE MODE IS LEFT, which is what `closeCommsInbox` is for. Unlike the registry's
// held drain — which runs for the life of the app because the sidebar shows what it finds — nothing
// outside this pane reads these rows, so a tick that carried on would be a request a minute for a
// list nobody is looking at.
onBeforeUnmount(() => {
  closeCommsInbox();
});
</script>

<template>
  <div class="h-full flex flex-col min-h-0">
    <div class="flex-1 min-h-0 ia-scroll">
      <div class="max-w-2xl mx-auto px-3 sm:px-5 py-5 space-y-4">
        <!-- ── THE PAYWALL: no workspace, or one with no channels ─────────────────────────────── -->
        <template v-if="commsGate !== 'ready'">
          <div class="panel px-4 py-4 space-y-3">
            <div class="flex items-center gap-2">
              <TablerIcon name="inbox" :size="18" />
              <h1 class="text-[14px] font-semibold tracking-tight">
                {{ commsGate === "no-workspace" ? t("One inbox for every channel") : t("Your workspace has no channels yet") }}
              </h1>
            </div>

            <p class="text-[12px] text-[var(--color-ink-dim)] leading-relaxed">
              {{
                commsGate === "no-workspace"
                  ? t("Connect a 00 workspace and the messages it receives arrive here, whichever channel they came in on.")
                  : t("This workspace is connected, but no channel is switched on for it yet. The console is where that is done.")
              }}
            </p>

            <ul class="space-y-1.5 text-[12px] text-[var(--color-ink)]">
              <li class="flex items-start gap-2">
                <TablerIcon name="check" :size="13" class="mt-0.5 shrink-0 text-[var(--color-phosphor)]" />
                <span>{{ t("One social account of your choice (Instagram, Facebook, TikTok and more), more as add-ons") }}</span>
              </li>
              <li class="flex items-start gap-2">
                <TablerIcon name="check" :size="13" class="mt-0.5 shrink-0 text-[var(--color-phosphor)]" />
                <span>{{ t("Email inbox") }}</span>
              </li>
              <li class="flex items-start gap-2">
                <TablerIcon name="check" :size="13" class="mt-0.5 shrink-0 text-[var(--color-phosphor)]" />
                <span>{{ t("Shared phone line with an AI voice agent, inbound and outbound") }}</span>
              </li>
              <li class="flex items-start gap-2">
                <TablerIcon name="check" :size="13" class="mt-0.5 shrink-0 text-[var(--color-phosphor)]" />
                <span>{{ t("Website chat: your public agent on your site and chat links") }}</span>
              </li>
              <li class="flex items-start gap-2">
                <TablerIcon name="check" :size="13" class="mt-0.5 shrink-0 text-[var(--color-phosphor)]" />
                <span>{{ t("Unified inbox, publishing and scheduling posts, AI auto-replies 24/7") }}</span>
              </li>
              <li class="flex items-start gap-2">
                <TablerIcon name="check" :size="13" class="mt-0.5 shrink-0 text-[var(--color-phosphor)]" />
                <span>{{ t("A free trial on your first workspace") }}</span>
              </li>
            </ul>

            <p class="text-[11px] text-[var(--color-ink-faint)]">
              {{ t("What each one costs is on the plan page.") }}
            </p>

            <!-- THE FRONT DOOR: the same sign-in the Overblast card starts, and never a second copy
                 of it. A browser that has signed in already but reaches no workspace is sent to the
                 console too, because making one is that page's job and not this pane's. -->
            <button
              v-if="commsGate === 'no-workspace' && !overblastSignedIn"
              type="button"
              class="ia-btn ia-btn-primary w-full h-8 text-[11px] inline-flex items-center justify-center gap-1.5"
              @click="startOverblastSignIn()"
            >
              {{ t("Connect to your 00 workspace") }}
              <TablerIcon name="external-link" :size="12" />
            </button>
            <a
              v-else-if="plansHref"
              class="ia-btn ia-btn-primary w-full h-8 text-[11px] inline-flex items-center justify-center gap-1.5"
              :href="plansHref"
              target="_blank"
              rel="noopener noreferrer"
            >
              {{ t("See what your workspace can add") }}
              <TablerIcon name="external-link" :size="12" />
            </a>
            <p v-else class="text-[11px] text-[var(--color-ink-faint)]">
              {{ t("This build has no Overblast console to open.") }}
            </p>
          </div>
        </template>

        <!-- ── ONE CONVERSATION, OPEN ─────────────────────────────────────────────────────────── -->
        <template v-else-if="commsOpenRow">
          <div class="flex items-start gap-2">
            <button
              type="button"
              class="ia-btn ia-btn-ghost w-8 h-8 shrink-0"
              :title="t('Back to the inbox')"
              @click="closeCommsConversation()"
            >
              <TablerIcon name="arrow-left" :size="15" class="ia-flip" />
            </button>
            <div class="min-w-0 flex-1">
              <h1 class="text-[14px] font-semibold leading-snug break-words">{{ commsOpenRow.name }}</h1>
              <p class="mt-1 text-[10px] text-[var(--color-ink-dim)] flex items-center gap-1.5 flex-wrap">
                <span class="uppercase tracking-wide font-pixel">{{ rowBadge(commsOpenRow) }}</span>
                <template v-if="commsOpenRow.handle">
                  <span>·</span>
                  <span class="break-all">{{ commsOpenRow.handle }}</span>
                </template>
              </p>
              <p v-if="commsOpenRow.subject" class="mt-1 text-[12px] text-[var(--color-ink)] break-words">
                {{ commsOpenRow.subject }}
              </p>
            </div>
            <!-- THE TOGGLE IS ONLY THERE WHERE THERE IS SOMETHING TO TOGGLE: a thread from the
                 workspace's own web chat has no visitor behind it, and a control that did nothing
                 would be a promise this screen cannot keep. -->
            <button
              v-if="commsHasJourney"
              type="button"
              class="ia-btn ia-btn-ghost h-7 px-2 text-[10px] gap-1.5 shrink-0"
              :class="commsJourneyShown ? 'ia-btn-on' : ''"
              @click="toggleCommsJourney()"
            >
              <TablerIcon name="history" :size="12" />
              {{ commsJourneyShown ? t("Hide the journey") : t("Show the journey") }}
            </button>
          </div>

          <!-- WHO ANSWERS THIS CONVERSATION (2026-09-23). Auto-replies are the workspace's PUBLIC agent
               in the cloud, never this tab: the line says whether it is answering here, and the
               owner (auto-reply:manage, the worker's own check) may switch it off for this ONE
               conversation, so a person answers. Channel-wide switches stay in the console. -->
          <div
            v-if="commsAutoReply.channelOn !== null || commsAutoReply.conversationOff !== null"
            class="flex items-center gap-2 flex-wrap text-[11px] text-[var(--color-ink-dim)]"
          >
            <TablerIcon name="cloud" :size="13" class="shrink-0" />
            <span v-if="commsAutoReply.conversationOff === true">{{ t("The public agent is off here: a person answers.") }}</span>
            <span v-else-if="commsAutoReply.channelOn === false">{{ t("The public agent is off on this channel.") }}</span>
            <span v-else-if="commsAutoReply.channelOn === true">{{ t("The public agent answers this conversation.") }}</span>
            <button
              v-if="commsAutoReply.canToggle && commsAutoReply.channelOn !== false"
              type="button"
              class="ia-btn ia-btn-ghost h-6 px-2 text-[10px]"
              :disabled="commsAutoReply.busy"
              @click="setCommsAutoReplyOff(commsAutoReply.conversationOff !== true)"
            >
              {{ commsAutoReply.conversationOff === true ? t("Switch it back on") : t("Switch it off here") }}
            </button>
          </div>
          <p v-if="commsAutoReply.error" class="text-[11px] text-[var(--color-ink-faint)] break-words">
            {{ commsAutoReply.error }}
          </p>

          <p v-if="commsThreadLoading" class="text-[11px] text-[var(--color-ink-faint)]">
            {{ t("Reading the conversation…") }}
          </p>
          <!-- THE WORKER'S OWN SENTENCE, verbatim. Several of these doors refuse a caller holding an
               account session rather than a workspace key, and the refusal says exactly that — a
               house phrase in its place would throw away the only accurate thing on the screen. -->
          <p v-if="commsThreadError" class="text-[11px] text-[var(--color-red)] break-words">
            {{ commsThreadError }}
          </p>

          <!-- What the list row already knew, when the thread itself could not be read. It is one
               real message and it is better than a blank column. -->
          <div
            v-if="!commsThread.length && !commsThreadLoading && commsOpenRow.preview"
            class="panel px-3 py-2.5 space-y-1"
          >
            <p class="ia-label">{{ t("The last thing they said") }}</p>
            <p class="text-[12px] leading-relaxed whitespace-pre-wrap break-words">{{ commsOpenRow.preview }}</p>
          </div>

          <div v-if="commsThreadRows.length" class="space-y-2">
            <template v-for="row in commsThreadRows" :key="row.id">
              <div
                v-if="row.kind === 'message'"
                class="panel px-3 py-2.5 space-y-1"
                :class="row.message.who === 'us' ? 'ms-6' : 'me-6'"
              >
                <p class="text-[10px] text-[var(--color-ink-faint)] flex items-center gap-1.5 flex-wrap">
                  <span class="uppercase tracking-wide font-pixel">
                    {{ row.message.who === "us" ? t("Your workspace") : t("Them") }}
                  </span>
                  <template v-if="row.message.from">
                    <span>·</span>
                    <span class="break-all">{{ row.message.from }}</span>
                  </template>
                  <template v-if="when(row.message.at)">
                    <span>·</span>
                    <span>{{ when(row.message.at) }}</span>
                  </template>
                </p>
                <p class="text-[12px] leading-relaxed whitespace-pre-wrap break-words">{{ row.message.text }}</p>
              </div>
              <VisitEventRow v-else :event="row.event" class="px-3" />
            </template>
          </div>

          <!-- ── THE COMPOSER ──────────────────────────────────────────────────────────────────── -->
          <div class="panel px-3 py-2.5 space-y-2">
            <template v-if="canReply">
              <textarea
                v-model="draft"
                class="ia-input w-full text-[12px] leading-relaxed"
                rows="4"
                :placeholder="t('Write a reply…')"
              />
              <div class="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  class="ia-btn ia-btn-primary h-7 px-2.5 text-[11px] gap-1.5"
                  :disabled="commsSending || !draft.trim()"
                  @click="send()"
                >
                  <TablerIcon name="send" :size="12" />
                  {{ commsSending ? t("Sending…") : t("Send") }}
                </button>
                <!-- ASK YOUR AGENT: the draft lands in the field above, editable while it streams,
                     and nothing is sent until the button to its left is pressed by a person. -->
                <button
                  type="button"
                  class="ia-btn h-7 px-2.5 text-[11px] gap-1.5"
                  :disabled="commsDrafting"
                  @click="askAgent()"
                >
                  <TablerIcon name="sparkles" :size="12" />
                  {{ commsDrafting ? t("Drafting…") : t("Ask your agent") }}
                </button>
              </div>
              <p class="text-[10px] text-[var(--color-ink-faint)]">
                {{ t("Your agent writes a draft into the box. Nothing is sent until you press Send.") }}
              </p>
            </template>

            <template v-else>
              <p class="text-[12px] text-[var(--color-ink-dim)]">{{ noReplyReason }}</p>
              <a
                v-if="socialHref"
                class="ia-btn h-7 px-2.5 text-[11px] gap-1.5 inline-flex items-center"
                :href="socialHref"
                target="_blank"
                rel="noopener noreferrer"
              >
                {{ t("Open the console") }}
                <TablerIcon name="external-link" :size="12" />
              </a>
            </template>

            <p v-if="commsSendError" class="text-[11px] text-[var(--color-red)] break-words">
              {{ commsSendError }}
            </p>
          </div>
        </template>

        <!-- ── THE LIST ───────────────────────────────────────────────────────────────────────── -->
        <template v-else>
          <div class="flex items-center gap-2">
            <TablerIcon name="inbox" :size="18" />
            <h1 class="text-[14px] font-semibold tracking-tight">{{ t("Inbox") }}</h1>
            <!-- WHOSE INBOX THIS IS: the workspace's name, with its id where a pointer can reach it.
                 The id is never the headline — it is a `ws_…` nobody recognises — but it is the thing
                 a person reads out when two workspaces are called almost the same. -->
            <span
              v-if="workspaceChip"
              class="min-w-0 truncate text-[10px] px-1.5 py-0.5 rounded-md border border-[var(--color-line)] text-[var(--color-ink-dim)]"
              :title="workspaceChip.id"
            >
              {{ workspaceChip.label }}
            </span>
            <button
              type="button"
              class="ia-btn ia-btn-ghost w-7 h-7 ms-auto shrink-0"
              :title="t('Read it again now')"
              :disabled="commsLoading"
              @click="loadComms()"
            >
              <TablerIcon name="refresh" :size="14" />
            </button>
          </div>

          <!-- The chips, then the search, then the toggle: narrowest control first. -->
          <div class="flex items-center gap-1 flex-wrap">
            <button
              v-for="item in chips"
              :key="item.id ?? 'all'"
              type="button"
              class="ia-btn ia-btn-ghost h-7 px-2.5 text-[11px]"
              :class="commsChannel === item.id ? 'ia-btn-on' : ''"
              @click="chip(item.id)"
            >
              {{ item.label }}
            </button>
          </div>

          <div class="flex items-center gap-1.5">
            <input
              class="ia-input flex-1 h-8 text-[12px]"
              type="search"
              :value="commsQuery"
              :placeholder="t('Search names, subjects and messages')"
              @input="setCommsQuery(($event.target as HTMLInputElement).value)"
            />
            <button
              type="button"
              class="ia-btn ia-btn-ghost h-8 px-2.5 text-[11px] shrink-0"
              :class="commsUnreadOnly ? 'ia-btn-on' : ''"
              @click="toggleCommsUnreadOnly()"
            >
              {{ t("Unread") }}
              <span v-if="commsUnreadCount" class="ms-1 text-[var(--color-ink-faint)]">{{ commsUnreadCount }}</span>
            </button>
          </div>

          <p v-if="commsLoading" class="text-[11px] text-[var(--color-ink-faint)]">
            {{ t("Reading your workspace's messages…") }}
          </p>
          <p v-if="commsError" class="text-[11px] text-[var(--color-red)] break-words">{{ commsError }}</p>
          <!-- SAID OUT LOUD, because a partial list that looked whole would read as a workspace where
               every answered conversation had been deleted. -->
          <p v-if="commsPartial" class="text-[11px] text-[var(--color-ink-dim)]">
            {{ t("Your workspace can only serve what is unread right now, so that is what this shows.") }}
          </p>

          <!-- A channel on with nothing connected to it. A line, not a wall. -->
          <div v-if="nothingConnected" class="panel px-3 py-2.5 space-y-1.5">
            <p class="text-[12px] text-[var(--color-ink-dim)]">
              {{ t("Nothing has arrived yet. Connect an account and its messages land here.") }}
            </p>
            <a
              v-if="socialHref"
              class="text-[11px] underline text-[var(--color-ink-dim)] inline-flex items-center gap-1"
              :href="socialHref"
              target="_blank"
              rel="noopener noreferrer"
            >
              {{ t("Connect an account in the console") }}
              <TablerIcon name="external-link" :size="11" />
            </a>
          </div>

          <p
            v-else-if="!commsShownRows.length && commsRows.length"
            class="text-[12px] text-[var(--color-ink-dim)]"
          >
            {{ t("Nothing here matches that.") }}
          </p>

          <div class="space-y-1.5">
            <button
              v-for="row in commsShownRows"
              :key="row.id"
              type="button"
              class="panel w-full px-3 py-2.5 text-start space-y-1"
              @click="openRow(row)"
            >
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="uppercase tracking-wide font-pixel text-[9px] text-[var(--color-ink-faint)]">
                  {{ rowBadge(row) }}
                </span>
                <span
                  v-if="row.unread"
                  class="text-[var(--color-void)] text-[9px] font-pixel leading-none flex items-center justify-center min-w-[1.05rem] h-[1.05rem] px-1 rounded-full"
                  :style="{ background: 'var(--color-phosphor)' }"
                  :title="tn(row.unread, '{n} message you have not read', '{n} messages you have not read')"
                >
                  {{ row.unread }}
                </span>
                <span v-if="when(row.at)" class="ms-auto text-[10px] text-[var(--color-ink-faint)]">
                  {{ when(row.at) }}
                </span>
              </div>
              <p class="text-[12.5px] font-semibold leading-tight truncate">{{ row.name }}</p>
              <p v-if="row.subject" class="text-[11px] text-[var(--color-ink)] truncate">{{ row.subject }}</p>
              <p v-if="row.preview" class="text-[11px] text-[var(--color-ink-dim)] line-clamp-2 break-words">
                {{ row.preview }}
              </p>
            </button>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>
