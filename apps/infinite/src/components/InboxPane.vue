<script setup lang="ts">
/**
 * THE INBOX — THE ARCHIVE. Every conversation this agent has ever been handed, on every website it is
 * on, with the chips, the retention line and the count.
 *
 * IT LOST ITS DETAIL VIEW, and that is the second ask answered (*"can we see that conversation + the
 * task in the main agent? the UX should be seamless"*). A row now opens the conversation in the THREAD
 * COLUMN (`VisitorTimeline.vue`, through App.vue's `showConversation`), which is where a conversation
 * belongs: the same rows, the same composer, the same Back. Two readers of one conversation is exactly
 * how the reply box here and the reply box there would come to answer different items in front of a
 * person — the rules all live in `lib/inbox.ts` and `state/website-thread.ts` now, and this pane is a
 * list and a door.
 *
 * IT NO LONGER OWNS THE DRAIN EITHER. The held loop is the app's (App.vue's mount,
 * `startInboxWatch`), because the sidebar's "Your website" section shows what arrives whether or not
 * this tab is open — and a pane that stopped the loop on unmount would take those live numbers with
 * it. The rule the old lifetime protected is intact: a drained item is filed into `escalations/`
 * before it is shown.
 *
 * THE ROWS ARE CONVERSATIONS, NOT ITEMS (`lib/inbox.ts`). Grouped by the visitor's device, newest
 * first, each carrying the website, the first thing they said, whatever contact they gave, the kind,
 * the time and an unread mark.
 *
 */
import { computed, ref } from "vue";
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import {
  contactLine,
  conversationHeading,
  conversationUnread,
  elementLine,
  filterConversations,
  needsPerson,
  retentionSentence,
  type Conversation,
  type InboxFilter,
} from "../lib/inbox.js";
import type { NotifyKinds } from "../lib/notify.js";
import { describeTone, toneOccasion, TONE_KINDS, type ToneKind } from "../lib/tones.js";
import { pushRefusal } from "../registry/push.js";
import {
  inboxOpened,
  inboxUnreadCount,
  isClaimed,
  registryApp,
  registryCard,
  registryConversations,
  registryError,
  registryRetention,
  registryRetentionHours,
  registryVapidKey,
} from "../state/registry.js";
import {
  notifyPermission,
  notifyPushPossible,
  notifySettings,
  previewTone,
  setNotifyBrowser,
  setNotifyKind,
  setNotifySound,
  setNotifyTone,
} from "../state/notifications.js";
import { inboxHandled } from "../state/website-thread.js";

const { t, tn } = useT();


/**
 * THE THREE KINDS, AS CHECKBOXES. The same three words the filter chips use, on purpose: "Leads" over
 * the list and "Leads" in the switches are the same thing, and a second vocabulary for it would be a
 * person wondering which of the two they just changed.
 */
const KINDS = computed<{ id: keyof NotifyKinds; label: string }[]>(() => [
  { id: "lead", label: t("Leads") },
  { id: "task", label: t("Tasks") },
  { id: "message", label: t("Messages") },
]);

/**
 * THE EIGHT TONES, AS ROWS — the name, when it plays, a Play button and a checkbox each (2026-09-12).
 *
 * The words are `lib/tones.ts`'s, not this pane's: `describeTone` and `toneOccasion` are where the
 * sixteen keys live, so the settings screen and any second surface that ever lists these tones say
 * the same things about them. The list is `TONE_KINDS`, so a ninth motif appears here by existing.
 */
const TONE_ROWS = computed<{ id: ToneKind; label: string; when: string }[]>(() =>
  TONE_KINDS.map((id) => ({ id, label: describeTone(id, t), when: toneOccasion(id, t) })),
);

/** Why the pushed half cannot happen. Reused from the owner panel, keyed here (`registry/push.ts`). */
const pushSentence = computed(() => pushRefusal(registryVapidKey.value, t));
/** A permission the browser has refused is not a switch that failed: it is a browser setting to change. */
const permissionDenied = computed(() => notifyPermission.value === "denied");
const notificationsUnsupported = computed(() => notifyPermission.value === "unsupported");

const emit = defineEmits<{
  (e: "purse"): void;
  /** The row opens in the thread column, not here. App.vue's `showConversation` does it. */
  (e: "open", deviceId: string): void;
}>();

const filter = ref<InboxFilter>("all");

const CHIPS = computed<{ id: InboxFilter; label: string }[]>(() => [
  { id: "all", label: t("All") },
  { id: "lead", label: t("Leads") },
  { id: "task", label: t("Tasks") },
  { id: "message", label: t("Messages") },
]);

const shown = computed(() => filterConversations(registryConversations.value, filter.value));
const retentionLine = computed(() => retentionSentence(registryRetentionHours.value, t));

const kindLabel = (kind: Conversation["kind"]): string =>
  kind === "lead" ? t("Lead") : kind === "task" ? t("Task") : t("Message");

/** A stamp a person reads. The locale is the browser's, because the time is theirs and not the wire's. */
function when(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return at.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

const unread = (conversation: Conversation): boolean => conversationUnread(conversation, inboxOpened.value);
const waiting = (conversation: Conversation): boolean => needsPerson(conversation, inboxHandled.value);
</script>

<template>
  <div class="h-full flex flex-col min-h-0">
    <div class="flex-1 min-h-0 ia-scroll">
      <div class="max-w-2xl mx-auto px-3 sm:px-5 py-5 space-y-4">
        <div>
          <h1 class="text-[14px] font-semibold flex items-center gap-2">
            <TablerIcon name="inbox" :size="16" class="text-[var(--color-phosphor)]" />
            {{ t("Inbox") }}
            <span
              v-if="inboxUnreadCount"
              class="text-[10px] font-pixel px-1.5 py-0.5 rounded-full text-[var(--color-void)]"
              :style="{ background: 'var(--color-phosphor)' }"
            >
              {{ inboxUnreadCount }}
            </span>
          </h1>
          <p class="mt-1.5 text-[12px] text-[var(--color-ink-dim)] leading-relaxed">
            {{ t("Everyone who has spoken to your agent on your websites. Each conversation is filed in your agent's own folder as it arrives, so it is yours even if this tab closes.") }}
          </p>
        </div>

        <section class="panel px-3 py-3 space-y-2.5">
          <h2 class="ia-label font-pixel flex items-center gap-1.5">
            <TablerIcon name="bell" :size="13" />
            {{ t("Notifications") }}
          </h2>

          <!-- NOTIFY THIS BROWSER. Turning it on asks the browser for the permission, from this click,
               which is the only place a browser grants one. -->
          <label class="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              class="mt-0.5 shrink-0"
              :checked="notifySettings.browser"
              :disabled="notificationsUnsupported"
              @change="setNotifyBrowser(($event.target as HTMLInputElement).checked)"
            />
            <span class="min-w-0">
              <span class="text-[12px]">{{ t("Notify this browser") }}</span>
              <!-- THE TWO CASES, ONE KEYED SENTENCE EACH. The first is what works today and needs
                   nothing of ours; the second needs a key from the registry, and with that module dark
                   it simply does not happen — which is what the third sentence says, rather than
                   implying a promise the worker has not made. -->
              <span class="block text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
                {{ t("While this app is open and you are looking at something else, your browser shows a notification.") }}
              </span>
              <span v-if="notifyPushPossible" class="block text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
                {{ t("Your registry publishes a notification key, so this browser is also subscribed and can be told while the app is closed.") }}
              </span>
              <span v-else-if="pushSentence" class="block text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
                {{ pushSentence }}
              </span>
              <span v-if="permissionDenied" class="block text-[11px] text-[var(--color-amber)] leading-relaxed">
                {{ t("This browser has refused notifications for this app. Allow them in the site settings and try again.") }}
              </span>
              <span v-if="notificationsUnsupported" class="block text-[11px] text-[var(--color-amber)] leading-relaxed">
                {{ t("This browser has no notifications at all.") }}
              </span>
            </span>
          </label>

          <!-- PLAY A SOUND, off by default. Turning it on is the gesture that lets the tone be heard
               at all: an AudioContext built before one starts suspended (lib/arrival-sound.ts). -->
          <label class="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              class="mt-0.5 shrink-0"
              :checked="notifySettings.sound"
              @change="setNotifySound(($event.target as HTMLInputElement).checked)"
            />
            <span class="min-w-0">
              <span class="text-[12px]">{{ t("Play a sound") }}</span>
              <span class="block text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
                {{ t("A short tone when something happens, and never twice within ten seconds.") }}
              </span>
            </span>
          </label>

          <!-- ── THE EIGHT TONES. Under the master switch and hidden with it: eight rows of
               checkboxes above a switch that is off would be eight settings about nothing. Each row
               previews, and the preview is the one path that ignores the focus rule below. -->
          <div v-if="notifySettings.sound" class="space-y-1.5 ps-6">
            <div
              v-for="tone in TONE_ROWS"
              :key="tone.id"
              class="flex items-start gap-2"
            >
              <label class="flex items-start gap-2 min-w-0 flex-1 cursor-pointer">
                <input
                  type="checkbox"
                  class="mt-0.5 shrink-0"
                  :checked="notifySettings.tones[tone.id]"
                  @change="setNotifyTone(tone.id, ($event.target as HTMLInputElement).checked)"
                />
                <span class="min-w-0">
                  <span class="text-[11.5px]">{{ tone.label }}</span>
                  <span class="block text-[10.5px] text-[var(--color-ink-faint)] leading-relaxed">{{ tone.when }}</span>
                </span>
              </label>
              <button
                type="button"
                class="ia-btn h-6 px-2 text-[10px] gap-1 shrink-0"
                :title="t('Hear this one')"
                @click="previewTone(tone.id)"
              >
                <TablerIcon name="player-play" :size="11" />
                {{ t("Play") }}
              </button>
            </div>

            <!-- A RULE, NOT A SWITCH, and it is said here because a person who cannot find why the
                 app went quiet will turn the whole thing off. There is deliberately no checkbox: a
                 tone that interrupts a sentence is not a preference anybody would choose. -->
            <p class="text-[10.5px] text-[var(--color-ink-faint)] leading-relaxed">
              {{ t("Quiet while you are typing, and quiet about the conversation you have open. The urgent two still play while you are here; the rest wait until you have stopped.") }}
            </p>
          </div>

          <!-- THE KINDS. Unchecking one is silence about it, not a filter on the numbers — the sidebar
               still counts it, because "do not interrupt me about leads" is not "hide my leads". -->
          <div class="space-y-1">
            <p class="text-[11px] text-[var(--color-ink-dim)]">{{ t("What is worth interrupting you for") }}</p>
            <div class="flex items-center gap-3 flex-wrap">
              <label v-for="kind in KINDS" :key="kind.id" class="flex items-center gap-1.5 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  class="shrink-0"
                  :checked="notifySettings.kinds[kind.id]"
                  @change="setNotifyKind(kind.id, ($event.target as HTMLInputElement).checked)"
                />
                {{ kind.label }}
              </label>
            </div>
            <p class="text-[11px] text-[var(--color-ink-faint)] leading-relaxed">
              {{ t("What you turn off still arrives and is still counted here. You are just not interrupted for it.") }}
            </p>
          </div>
        </section>

        <!-- Retention, and the one way to make it longer. The two fields that do it are in
             Settings → Your website, under Purse: this points at them rather than asking twice. -->
        <div class="panel px-3 py-2.5 space-y-1.5">
          <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">{{ retentionLine }}</p>
          <template v-if="registryRetention === 'free'">
            <p class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
              {{ t("Keep them for 30 days with a linked sponsoredtokens purse or an Overblast cloud plan.") }}
            </p>
            <button type="button" class="ia-btn h-7 px-2 text-[10px]" @click="emit('purse')">
              {{ t("Link a purse") }}
            </button>
          </template>
        </div>

        <p v-if="registryError" class="panel px-3 py-2 text-[11px] text-[var(--color-amber)] leading-relaxed">
          {{ registryError.message }}
          <span class="opacity-60 font-mono">({{ registryError.code }})</span>
        </p>

        <p v-if="!isClaimed" class="panel px-3 py-3 text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
          {{ t("This agent is not claimed on any website yet, so nothing can be sent to it. Settings → Your website has the snippet and the claim.") }}
          <span v-if="registryCard?.status ?? registryApp?.status" class="font-mono opacity-60">
            ({{ registryCard?.status ?? registryApp?.status }})
          </span>
        </p>

        <!-- The chips filter what has been drained. They are deliberately NOT the wire's `kind`
             parameter: there is one cursor per app, so a drain narrowed to leads would step the
             cursor past the messages in the same page and never hand them over (registry/client.ts). -->
        <nav class="flex items-center gap-1.5 flex-wrap" :aria-label="t('Filter the conversations')">
          <button
            v-for="chip in CHIPS"
            :key="chip.id"
            type="button"
            class="ia-btn h-7 px-2.5 text-[11px] rounded-full"
            :class="filter === chip.id ? 'ia-btn-on' : 'text-[var(--color-ink-dim)]'"
            :aria-pressed="filter === chip.id"
            @click="filter = chip.id"
          >
            {{ chip.label }}
          </button>
        </nav>

        <p v-if="!shown.length" class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
          {{ t("No conversations yet. A visitor's first message to your agent arrives here.") }}
        </p>

        <div class="space-y-1.5">
          <button
            v-for="conversation in shown"
            :key="conversation.deviceId"
            type="button"
            class="panel w-full px-3 py-2.5 text-start space-y-1 transition-colors hover:bg-[var(--color-panel-2)]"
            @click="emit('open', conversation.deviceId)"
          >
            <div class="flex items-center gap-2 text-[10px] text-[var(--color-ink-dim)]">
              <span
                v-if="unread(conversation)"
                class="w-1.5 h-1.5 rounded-full shrink-0"
                :style="{ background: 'var(--color-phosphor)' }"
                :title="t('Not opened yet')"
              />
              <span class="uppercase tracking-wide font-pixel">{{ kindLabel(conversation.kind) }}</span>
              <span v-if="conversation.origin" class="truncate">{{ conversation.origin }}</span>
              <span v-if="waiting(conversation)" class="text-[var(--color-phosphor)] shrink-0">{{ t("Needs a person") }}</span>
              <span class="ms-auto shrink-0">{{ when(conversation.updatedAt) }}</span>
            </div>
            <div class="text-[12.5px] leading-snug truncate" :class="unread(conversation) ? 'font-medium' : ''">
              {{ conversationHeading(conversation, t) }}
            </div>
            <!-- What they pointed at, when they pointed at something: one line, under the title, so a
                 run of feedback about one page is readable without opening a single row. -->
            <div
              v-if="elementLine(conversation.items[0], t)"
              class="text-[10px] text-[var(--color-ink-dim)] truncate flex items-center gap-1.5"
            >
              <TablerIcon name="pointer" :size="11" class="shrink-0" />
              {{ elementLine(conversation.items[0], t) }}
            </div>
            <div v-if="conversation.page" class="text-[10px] font-mono text-[var(--color-ink-faint)] truncate">
              {{ conversation.page }}
            </div>
            <div v-if="contactLine(conversation.contact)" class="text-[10px] text-[var(--color-ink-dim)] truncate flex items-center gap-1.5">
              <TablerIcon name="user" :size="11" class="shrink-0" />
              {{ contactLine(conversation.contact) }}
            </div>
            <div class="text-[10px] text-[var(--color-ink-faint)]">
              {{ tn(conversation.items.length, "{n} message", "{n} messages") }}
            </div>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
