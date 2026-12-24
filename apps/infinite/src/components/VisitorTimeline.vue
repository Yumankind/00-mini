<script setup lang="ts">
/**
 * ONE VISITOR, WHOLE — the journey, the chat, what they sent the owner and what was answered, in one
 * list ordered by time.
 *
 * ── IT IS `WebsiteThread.vue`, GROWN — NOT A SECOND COMPONENT ──────────────────────────────────
 *
 * This file IS the website thread of 2026-09-11 with a journey merged into its body. That is a decision
 * and not an accident: a second "timeline" component beside a "thread" component would mean the same
 * visitor reads two different ways depending on whether a worker module happens to be on, the task card
 * and the feedback card would have to exist twice, and the reply composer would be forked. So there is
 * one component, and `mergeTimeline` (`lib/journey.ts`) is where the two shapes meet — with no session
 * events it produces exactly what the thread produced before: the panel's transcript, then the items,
 * then their replies. THE DEGRADE PATH IS THE MERGE FUNCTION RETURNING FEWER ROWS, and nothing else.
 *
 * ── THE HEADER IS THE VISITOR, NOT THE CONVERSATION ────────────────────────────────────────────
 *
 * It used to be headed with what they said first. It is headed with WHO they are now — a face and a
 * handle that are the same everywhere for the same device (`lib/visitor.ts`) — because this list is no
 * longer only the messages: a visitor who never typed a word has a header, a journey and no
 * conversation at all, and "Feedback on /pricing" as a title for them would be nothing.
 *
 * ── THE RETENTION SENTENCE LEFT ────────────────────────────────────────────────────────────────
 *
 * It is a fact about the SITE's data, so it is said once at the top of the site's visitor list
 * (`SiteVisitors.vue`) rather than on every visitor's header.
 */
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import Composer from "./Composer.vue";
import TablerIcon from "./TablerIcon.vue";
import TranscriptRows from "./TranscriptRows.vue";
import VisitorFace from "./VisitorFace.vue";
import { useT } from "../i18n/vue.js";
import {
  contactBlock,
  contactLine,
  elementLine,
  elementOf,
  hasReachableContact,
  hostOf,
  itemAnswered,
  roleWord,
  type Conversation,
} from "../lib/inbox.js";
import { journeyLines, mergeTimeline, scrubErrorMessage, type TimelineRow } from "../lib/journey.js";
import { visitorIdentity } from "../lib/visitor.js";
import type { InboxItem, SessionEvent, VisitorSession } from "../registry/client.js";
import { open as openStoredSession } from "../state/sessions.js";
import { ensureSessionsFor, loadSession, sessionBody, sessionsForDevice, siteOpen } from "../state/sites.js";
import { assignTask, completeTask, refreshTasks, taskRows, watchTaskChanges } from "../state/tasks.js";
import type { TaskRow } from "../lib/tasks-view.js";
import {
  closeWebsiteConversation,
  inboxHandled,
  markHandled,
  startErrorThread,
  startTaskThread,
  taskAnswer,
  taskLinkFor,
  taskStarted,
  useConversation,
  websiteConversation,
  websiteDevice,
} from "../state/website-thread.js";

const { t } = useT();

const emit = defineEmits<{
  /** Back to the agent's own thread, which was never unloaded. */
  (e: "back"): void;
  /** A thread is now the thing on screen — a task's, or an error's: the column must show the chat again. */
  (e: "thread"): void;
}>();

/**
 * The composable, shared with the Inbox pane's list and not forked (`state/website-thread.ts`). Only
 * `reply` is taken: the ITEMS reach the screen through `mergeTimeline`, which is where they are put in
 * order beside everything else that happened.
 */
const { reply } = useConversation(() => websiteDevice.value);
const composer = ref<InstanceType<typeof Composer> | null>(null);
const copied = ref(false);

const current = computed<Conversation | null>(() => websiteConversation.value);
const device = computed(() => websiteDevice.value);
const identity = computed(() => (device.value ? visitorIdentity(device.value) : null));

// ── The sessions, and which one is on screen ────────────────────────────────────────────────────

const sessions = computed<VisitorSession[]>(() => sessionsForDevice(device.value));
/** Null means "the newest", so a visitor whose newest visit is still turning never needs a press. */
const picked = ref<string | null>(null);
const activeSessionId = computed(() => picked.value ?? sessions.value[0]?.sessionId ?? null);
const detail = computed(() => sessionBody(activeSessionId.value));
const activeSession = computed<VisitorSession | null>(
  () => sessions.value.find((s) => s.sessionId === activeSessionId.value) ?? detail.value ?? null,
);

/**
 * THE ONE LIST. Everything about ordering, ties and the transcript fallback is in `mergeTimeline`, so
 * this component draws rows and decides nothing about which rows there are.
 */
const timeline = computed<TimelineRow[]>(() =>
  mergeTimeline({
    events: detail.value?.events ?? [],
    sessionId: activeSessionId.value,
    conversation: current.value,
    handled: inboxHandled.value,
  }),
);

/** The header's two ends, from whichever source reaches further back and further forward. */
const firstSeen = computed(() => {
  const stamps = [
    ...sessions.value.map((s) => s.startedAt),
    ...(current.value ? [current.value.items[0]?.createdAt] : []),
  ].filter(Boolean) as string[];
  return stamps.sort()[0] ?? null;
});
const lastSeen = computed(() => {
  const stamps = [
    ...sessions.value.map((s) => s.lastAt),
    ...(current.value ? [current.value.updatedAt] : []),
  ].filter(Boolean) as string[];
  return stamps.sort()[stamps.length - 1] ?? null;
});

/** The website, as a host, from whichever source this visitor has (see the header's note). */
const siteName = computed(() => current.value?.origin ?? hostOf(activeSession.value?.origin ?? null));

/** `1280×720 · pt-BR · from google.com` — facts, so nothing here is a key but the joining. */
const deviceLine = computed(() => {
  const session = activeSession.value;
  if (!session) return "";
  const parts: string[] = [];
  if (session.viewport?.w && session.viewport?.h) parts.push(`${session.viewport.w}×${session.viewport.h}`);
  if (session.lang) parts.push(session.lang);
  if (session.referrerHost) parts.push(session.referrerHost);
  return parts.join(" · ");
});

/**
 * The sessions this visitor has had, as a segment — and only when there is more than one to choose.
 *
 * A segment over a single visit is a control that does nothing, and the whole reason the segment exists
 * is that the LIST is one visit: a journey is a tab's story, and two tabs a week apart merged into one
 * scroll would be a story nobody lived.
 */
const showSessions = computed(() => sessions.value.length > 1);

watch(
  device,
  (deviceId) => {
    picked.value = null;
    if (!deviceId) return;
    // The conversation's origin is a HOST; the open site's is a full origin, which is what the wire
    // matches on. Prefer the origin where there is one, and ask once (`ensureSessionsFor`).
    void ensureSessionsFor(deviceId, siteOpen.value ?? current.value?.origin ?? null);
  },
  { immediate: true },
);

watch(
  activeSessionId,
  (id) => {
    if (id) void loadSession(id);
  },
  { immediate: true },
);

// ── The rows a person can act on ────────────────────────────────────────────────────────────────

const kindLabel = (kind: Conversation["kind"]): string =>
  kind === "lead" ? t("Lead") : kind === "task" ? t("Task") : t("Message");

/** A stamp a person reads. The locale is the browser's, because the time is theirs and not the wire's. */
function when(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return at.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** The time alone, for a row inside a journey that is already headed with its day. */
function clock(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

const answered = (item: InboxItem): boolean => itemAnswered(item, inboxHandled.value);

/**
 * WHAT A CLICK WAS ON, in the owner's own language.
 *
 */
function clickedWhat(event: SessionEvent): string {
  const words = [event.role ? roleWord(event.role, t) : "", (event.text ?? "").trim()].filter(Boolean);
  return words.length ? words.join(" · ") : (event.sel ?? "");
}

async function copyContact(): Promise<void> {
  const block = contactBlock(current.value?.contact ?? null);
  if (!block) return;
  try {
    await navigator.clipboard.writeText(block);
    copied.value = true;
    setTimeout(() => (copied.value = false), 2000);
  } catch {
    // A clipboard the browser will not give is not worth a banner: the fields are on screen, selectable.
  }
}

/** "Do it": the column goes back to the chat FIRST, so the run is watched rather than discovered. */
async function doIt(item: InboxItem): Promise<void> {
  const conversation = current.value;
  if (!conversation) return;
  emit("thread");
  await startTaskThread(conversation, item);
}

/**
 * "ASK THE AGENT" on an error in the journey — the same road a task takes, with the journey as context.
 *
 * The lines are the events UP TO AND INCLUDING the error and never the ones after it: what the agent is
 * being asked is "why did this break", and the three clicks the visitor made afterwards are not part of
 * the answer — they are what they did about it.
 */
async function askAboutError(row: TimelineRow): Promise<void> {
  if (row.kind !== "journey") return;
  const events = detail.value?.events ?? [];
  const upTo = events.slice(0, Math.max(0, events.indexOf(row.event) + 1));
  emit("thread");
  await startErrorThread(
    {
      message: row.event.msg ?? "",
      source: row.event.src ?? null,
      line: row.event.line ?? null,
      path: lastPathBefore(events, row.event),
      lastAt: row.at,
    },
    journeyLines(upTo),
    current.value?.origin ?? activeSession.value?.origin ?? null,
  );
}

/** Which page the visitor was on when something happened — the newest `page` event before it. */
function lastPathBefore(events: SessionEvent[], event: SessionEvent): string | null {
  const index = events.indexOf(event);
  for (let i = index; i >= 0; i--) if (events[i].k === "page" && events[i].path) return events[i].path ?? null;
  return activeSession.value?.lastPath ?? null;
}

async function openTaskThread(item: InboxItem): Promise<void> {
  const link = taskLinkFor(item.mid);
  if (!link?.sessionId) return;
  emit("thread");
  await openStoredSession(link.sessionId);
}

/**
 * "Done" is a reply when the box is empty, a mark always, and a COMPLETED TASK as well: a task the
 * owner did themselves still owes the person who asked for it one line, and "Done." is the line.
 */
async function done(item: InboxItem): Promise<void> {
  if (!answered(item)) await reply(t("Done."));
  await markHandled(item.mid);
  const task = taskFor(item.mid);
  if (task && !task.closed) await completeTask(task.id);
}

/** The task this item became, found by the `mid` the record itself carries (`sourceMessageId`). */
function taskFor(mid: string): TaskRow | null {
  return taskRows.value.find((row) => row.sourceMessageId === mid) ?? null;
}

async function handOver(item: InboxItem): Promise<void> {
  const task = taskFor(item.mid);
  if (task) await assignTask(task.id, "agent");
}

/** May the agent be pointed at this one? An item with no record keeps the pre-2026-09-12 behaviour. */
function canDoIt(item: InboxItem): boolean {
  const task = taskFor(item.mid);
  return task ? task.doer === "agent" && !task.closed : true;
}

/** Offer the agent's answer to the composer. The owner reads it and presses Send — never this. */
function offer(item: InboxItem): void {
  const answer = taskAnswer(item.mid);
  if (answer) composer.value?.fill(answer);
}

function back(): void {
  closeWebsiteConversation();
  emit("back");
}

const copiedSelector = ref("");
async function copySelector(item: InboxItem): Promise<void> {
  const selector = elementOf(item)?.selector;
  if (!selector) return;
  try {
    await navigator.clipboard.writeText(selector);
    copiedSelector.value = item.mid;
    setTimeout(() => (copiedSelector.value = ""), 2000);
  } catch {
    // The selector is on screen and selectable; a failed clipboard is not worth a second control.
  }
}

let stopTaskWatch: (() => void) | null = null;
onMounted(() => {
  void refreshTasks();
  stopTaskWatch = watchTaskChanges();
});
onUnmounted(() => {
  stopTaskWatch?.();
  stopTaskWatch = null;
});
</script>

<template>
  <div v-if="device" class="h-full flex flex-col min-h-0">
    <!-- Who this is, where they were, and how to reach them. -->
    <div class="shrink-0 flex items-start gap-2 px-3 sm:px-5 py-3 border-b border-[var(--color-line)]">
      <button type="button" class="ia-btn ia-btn-ghost w-8 h-8 shrink-0" :title="t('Back to your thread')" @click="back()">
        <TablerIcon name="arrow-left" :size="15" class="ia-flip" />
      </button>
      <div class="shrink-0 pt-0.5">
        <VisitorFace :device-id="device" :size="40" paper="var(--color-void)" />
      </div>
      <div class="min-w-0 flex-1">
        <div class="text-[13px] font-medium truncate">
          {{ current?.contact?.name ?? identity?.label }}
        </div>
        <div class="text-[10px] text-[var(--color-ink-dim)] truncate">
          <template v-if="current?.contact?.name">{{ identity?.label }} · </template>
          <template v-if="siteName">{{ siteName }}</template>
          <template v-if="deviceLine"> · {{ deviceLine }}</template>
        </div>
        <div v-if="contactLine(current?.contact ?? null)" class="text-[10px] text-[var(--color-ink-dim)] break-all">
          {{ contactLine(current?.contact ?? null) }}
        </div>
        <div class="text-[10px] text-[var(--color-ink-faint)] leading-relaxed truncate">
          <template v-if="firstSeen">{{ t("First seen {when}", { when: when(firstSeen) }) }}</template>
          <template v-if="firstSeen && lastSeen"> · </template>
          <template v-if="lastSeen">{{ t("Last seen {when}", { when: when(lastSeen) }) }}</template>
        </div>
      </div>
      <!-- Only when there is something to reach them BY: a name on a clipboard is not a contact. -->
      <button
        v-if="hasReachableContact(current?.contact ?? null)"
        type="button"
        class="ia-btn h-8 px-2 text-[10px] gap-1.5 shrink-0"
        @click="copyContact()"
      >
        <TablerIcon :name="copied ? 'circle-check' : 'copy'" :size="12" />
        {{ copied ? t("Copied") : t("Copy contact") }}
      </button>
    </div>

    <!-- Which visit. Newest first, and absent entirely for a visitor who has had one. -->
    <div v-if="showSessions" class="shrink-0 px-3 sm:px-5 py-2 border-b border-[var(--color-line)] flex items-center gap-1 overflow-x-auto ia-scroll">
      <span class="ia-label shrink-0 me-1">{{ t("Visits") }}</span>
      <button
        v-for="session in sessions"
        :key="session.sessionId"
        type="button"
        class="h-6 px-2 rounded-full text-[10.5px] shrink-0 transition-colors border"
        :class="
          activeSessionId === session.sessionId
            ? 'border-transparent bg-[var(--color-panel-2)] text-[var(--color-ink)]'
            : 'border-[var(--color-line)] text-[var(--color-ink-dim)] hover:text-[var(--color-ink)]'
        "
        @click="picked = session.sessionId"
      >
        {{ when(session.startedAt) }}
      </button>
    </div>

    <div class="flex-1 min-h-0 ia-scroll px-3 sm:px-5 py-4">
      <div class="max-w-[44rem] mx-auto space-y-3">
        <p v-if="!timeline.length" class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
          {{ t("Nothing to show for this visitor yet.") }}
        </p>

        <template v-for="row in timeline" :key="row.id">
          <!-- ── THE JOURNEY ───────────────────────────────────────────────────────────────────
               Quiet by design: it is the thing the visitor did, not the thing they said, and a page
               view drawn as loudly as a message would bury the message. -->
          <template v-if="row.kind === 'journey'">
            <div
              v-if="row.event.k === 'page'"
              class="flex items-center gap-2 text-[11px] text-[var(--color-ink-dim)] pt-1"
            >
              <TablerIcon name="chevron-right" :size="12" class="shrink-0 ia-flip" />
              <span class="font-mono truncate">{{ row.event.path }}</span>
              <span class="ms-auto shrink-0 text-[10px] text-[var(--color-ink-faint)]">{{ clock(row.at) }}</span>
            </div>

            <!-- An error is the one journey row that is loud, and the one with something to do about it. -->
            <div
              v-else-if="row.event.k === 'error' || row.event.k === 'warn'"
              class="panel px-3 py-2 space-y-1.5"
              :style="{
                borderColor:
                  row.event.k === 'error'
                    ? 'color-mix(in srgb, var(--color-red) 40%, var(--color-line))'
                    : 'color-mix(in srgb, var(--color-amber) 40%, var(--color-line))',
              }"
            >
              <div class="flex items-start gap-2">
                <TablerIcon
                  name="alert-triangle"
                  :size="13"
                  class="mt-0.5 shrink-0"
                  :class="row.event.k === 'error' ? 'text-[var(--color-red)]' : 'text-[var(--color-amber)]'"
                />
                <div class="min-w-0 flex-1">
                  <div class="text-[11.5px] leading-snug break-words">{{ scrubErrorMessage(row.event.msg) }}</div>
                  <div v-if="row.event.src" class="text-[10px] font-mono text-[var(--color-ink-faint)] truncate">
                    {{ row.event.src }}<template v-if="row.event.line">:{{ row.event.line }}</template>
                  </div>
                </div>
                <span class="shrink-0 text-[10px] text-[var(--color-ink-faint)]">{{ clock(row.at) }}</span>
              </div>
              <button type="button" class="ia-btn h-6 px-2 text-[10px] gap-1.5" @click="askAboutError(row)">
                <TablerIcon name="sparkles" :size="11" />
                {{ t("Ask the agent") }}
              </button>
            </div>

            <div v-else class="flex items-center gap-2 text-[11px] text-[var(--color-ink-faint)]">
              <TablerIcon
                :name="
                  row.event.k === 'click'
                    ? 'pointer'
                    : row.event.k === 'scroll'
                      ? 'arrow-down'
                      : row.event.k === 'resize'
                        ? 'layout-columns'
                        : row.event.k === 'hidden'
                          ? 'external-link'
                          : 'arrow-back-up'
                "
                :size="11"
                class="shrink-0"
              />
              <span class="truncate">
                <template v-if="row.event.k === 'click'">{{ t("Clicked {what}", { what: clickedWhat(row.event) }) }}</template>
                <template v-else-if="row.event.k === 'scroll'">{{ t("Scrolled {depth}% down", { depth: Math.round(row.event.depth ?? 0) }) }}</template>
                <template v-else-if="row.event.k === 'resize'">{{ t("Window {w}×{h}", { w: row.event.w ?? 0, h: row.event.h ?? 0 }) }}</template>
                <template v-else-if="row.event.k === 'hidden'">{{ t("Left the tab") }}</template>
                <template v-else>{{ t("Came back to the tab") }}</template>
              </span>
              <span class="ms-auto shrink-0 text-[10px]">{{ clock(row.at) }}</span>
            </div>
          </template>

          <!-- ── THE CHAT, in the thread's own two looks, one row at a time. ─────────────────── -->
          <TranscriptRows v-else-if="row.kind === 'chat'" :rows="[{ who: row.who, text: row.text }]" />

          <!-- ── THE PANEL'S OWN TRANSCRIPT, where the journey carries no chat (the degrade path). -->
          <template v-else-if="row.kind === 'transcript'">
            <p class="ia-label">{{ t("On the website") }}</p>
            <TranscriptRows :rows="row.rows" :element="row.element" />
          </template>

          <!-- ── SENT TO THE OWNER ────────────────────────────────────────────────────────────── -->
          <div v-else-if="row.kind === 'item'" class="space-y-1.5 pt-1">
            <div class="flex items-center gap-2 text-[10px] text-[var(--color-ink-dim)]">
              <span class="uppercase tracking-wide font-pixel">{{ kindLabel(row.item.kind) }}</span>
              <span>{{ when(row.at) }}</span>
              <!-- THE "NEEDS A PERSON" MARKER, on the row it belongs to rather than on the header: a
                   visitor can have one answered lead and one open task, and a header could only say one
                   of those things. -->
              <span v-if="row.open" class="flex items-center gap-1 text-[var(--color-amber)]">
                <span class="w-1.5 h-1.5 rounded-full" :style="{ background: 'var(--color-amber)' }" />
                {{ t("Needs a person") }}
              </span>
              <span v-else-if="row.item.kind !== 'task'" class="text-[var(--color-ink-faint)]">· {{ t("Handled") }}</span>
            </div>

            <!-- A TASK IS A CARD. Everything a person can do about it is on the card itself. -->
            <div
              v-if="row.item.kind === 'task'"
              class="panel px-3 py-2.5 space-y-2"
              :style="{ borderColor: 'color-mix(in srgb, var(--color-cyan) 35%, var(--color-line))' }"
            >
              <div class="flex items-start gap-2">
                <TablerIcon name="tools" :size="14" class="mt-0.5 shrink-0 text-[var(--color-cyan)]" />
                <p class="text-[13px] leading-relaxed whitespace-pre-wrap break-words min-w-0">{{ row.item.text }}</p>
              </div>
              <p v-if="taskFor(row.item.mid)" class="text-[10px] text-[var(--color-ink-faint)]">
                {{
                  taskFor(row.item.mid)!.doer === "agent"
                    ? t("In your tasks, for the agent · {status}", { status: taskFor(row.item.mid)!.status })
                    : t("In your tasks, for you · {status}", { status: taskFor(row.item.mid)!.status })
                }}
              </p>
              <div class="flex items-center gap-1.5 flex-wrap">
                <!-- ASSIGN BEFORE DO IT: a visitor's task is filed for the PERSON (2026-09-12). -->
                <button
                  v-if="taskFor(row.item.mid) && taskFor(row.item.mid)!.doer === 'human' && !taskFor(row.item.mid)!.closed"
                  type="button"
                  class="ia-btn h-7 px-2.5 text-[11px] gap-1.5"
                  @click="handOver(row.item)"
                >
                  <TablerIcon name="user-share" :size="12" />
                  {{ t("Assign to the agent") }}
                </button>
                <button
                  v-else-if="canDoIt(row.item) && !taskStarted(row.item.mid)"
                  type="button"
                  class="ia-btn ia-btn-primary h-7 px-2.5 text-[11px] gap-1.5"
                  @click="doIt(row.item)"
                >
                  <TablerIcon name="sparkles" :size="12" />
                  {{ t("Do it") }}
                </button>
                <template v-else-if="taskStarted(row.item.mid)">
                  <button
                    type="button"
                    class="ia-btn h-7 px-2.5 text-[11px] gap-1.5"
                    :disabled="!taskLinkFor(row.item.mid)?.sessionId"
                    @click="openTaskThread(row.item)"
                  >
                    <TablerIcon name="message-2" :size="12" />
                    {{ t("Open the thread") }}
                  </button>
                  <span v-if="!taskAnswer(row.item.mid)" class="text-[10px] text-[var(--color-cyan)] ia-pulse">
                    {{ t("Working on it") }}
                  </span>
                  <button
                    v-else
                    type="button"
                    class="ia-btn h-7 px-2.5 text-[11px] gap-1.5 text-[var(--color-phosphor)]"
                    @click="offer(row.item)"
                  >
                    <TablerIcon name="send" :size="12" />
                    {{ t("Send this answer to the visitor") }}
                  </button>
                </template>
                <button
                  v-if="!answered(row.item)"
                  type="button"
                  class="ia-btn h-7 px-2.5 text-[11px] gap-1.5"
                  @click="done(row.item)"
                >
                  <TablerIcon name="circle-check" :size="12" />
                  {{ t("Done") }}
                </button>
                <span v-else class="text-[10px] text-[var(--color-ink-faint)]">{{ t("Handled") }}</span>
              </div>
            </div>

            <!-- WHAT THEY POINTED AT, quoted above their own words (`capabilities.feedback`). -->
            <div
              v-if="elementLine(row.item, t)"
              class="panel px-3 py-2 space-y-1.5"
              :style="{ borderColor: 'color-mix(in srgb, var(--color-amber) 40%, var(--color-line))' }"
            >
              <div class="flex items-start gap-2">
                <TablerIcon name="pointer" :size="13" class="mt-0.5 shrink-0 text-[var(--color-amber)]" />
                <div class="min-w-0 flex-1 space-y-0.5">
                  <div v-if="row.item.page" class="text-[10px] font-mono text-[var(--color-ink-faint)] truncate">
                    {{ row.item.page }}
                  </div>
                  <div class="text-[11.5px] font-medium leading-snug break-words">{{ elementLine(row.item, t) }}</div>
                </div>
              </div>
              <div class="flex items-center gap-1.5">
                <button type="button" class="ia-btn h-6 px-2 text-[10px] gap-1.5" @click="copySelector(row.item)">
                  <TablerIcon :name="copiedSelector === row.item.mid ? 'circle-check' : 'copy'" :size="11" />
                  {{ copiedSelector === row.item.mid ? t("Copied") : t("Copy selector") }}
                </button>
                <span class="text-[10px] font-mono text-[var(--color-ink-faint)] truncate">
                  {{ elementOf(row.item)?.selector }}
                </span>
              </div>
            </div>

            <!-- Anything else is what the visitor said, in the thread's own bubble. -->
            <div v-if="row.item.kind !== 'task'" class="flex justify-end">
              <div
                class="max-w-[85%] rounded-2xl rounded-ee-md px-3.5 py-2.5 text-[13px] whitespace-pre-wrap break-words"
                :style="{ background: 'var(--color-panel)' }"
              >
                {{ row.item.text }}
              </div>
            </div>
          </div>

          <!-- ── THE OWNER'S ANSWER, at the moment it was sent. ──────────────────────────────── -->
          <div v-else-if="row.kind === 'reply'" class="space-y-0.5">
            <div class="text-[10px] text-[var(--color-ink-faint)]">{{ t("You answered · {when}", { when: when(row.at) }) }}</div>
            <div class="text-[13px] leading-relaxed whitespace-pre-wrap break-words text-[var(--color-phosphor)]">
              {{ row.text }}
            </div>
          </div>
        </template>

        <p
          v-if="activeSession?.truncated"
          class="text-[10px] text-[var(--color-ink-faint)] leading-relaxed pt-2"
        >
          {{ t("The start of this visit is no longer kept.") }}
        </p>
      </div>
    </div>

    <!-- The reply, where the composer always is. A visitor who has sent nothing has nothing to answer,
         and the composer's own Send is already disabled without an open item — so it is shown rather
         than hidden, because a column whose composer appears and disappears under the same header is a
         column a person stops trusting. -->
    <div class="shrink-0 px-3 sm:px-5 pb-4 pt-2" :style="{ background: 'var(--color-void)' }">
      <div class="max-w-[44rem] mx-auto">
        <Composer ref="composer" mode="reply" compact />
      </div>
    </div>
  </div>
</template>
