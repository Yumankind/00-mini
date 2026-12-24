<script setup lang="ts">
/**
 * TASKS — the person's own work and the agent's, in one list, in the thread column.
 *
 * WHAT THIS PANE IS AND IS NOT. It is a reader of `workspace/tasks/` — the folders the Mac engine and an
 * Overblast workspace keep, the same document — and every rule it draws is a function somewhere else:
 * the three groups and the two counters are `lib/tasks-view.ts`, who does a task is `whoDoesIt` in the
 * package (because the Mac has to agree), and the writes are `state/tasks.ts`. It holds no list of its
 * own, so a task the AGENT files while this pane is open appears in it under the person's eyes.
 *
 * IT IS A PANE IN THE THREAD COLUMN, like Settings and like a visitor's conversation, for the reason
 * that round settled: a task is a thing you look at next to the agent you are asking about it, and a
 * modal a stray click dismisses is no place for a list you are working through.
 *
 * THE THREE HEADINGS ARE THE ASK. "For you" first, because the ask's own sentence is that some tasks are
 * the person's; "For the agent" second; "Done" last and collapsed-feeling rather than hidden, because a
 * finished task is a record and a list that swallows them is a list nobody trusts.
 */
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import TablerIcon from "./TablerIcon.vue";
import { useT } from "../i18n/vue.js";
import { dueIn, isLate, rowSource, type TaskRow } from "../lib/tasks-view.js";
import { contactLine } from "../lib/inbox.js";
import {
  addTask,
  assignTask,
  completeTask,
  openTask,
  openTaskActivity,
  openTaskDocument,
  refreshTasks,
  removeTask,
  reopenTask,
  showTask,
  takeNewTaskWanted,
  taskGroups,
  tasksLoading,
  watchTaskChanges,
} from "../state/tasks.js";
import { registryConversations } from "../state/registry.js";
import { startTaskWork } from "../state/website-thread.js";

const { t, tn } = useT();

const emit = defineEmits<{
  /** A task's thread is now the thing on screen: the column must show the chat again. */
  (e: "thread"): void;
  /** The conversation a website task came from, opened where conversations open. */
  (e: "conversation", deviceId: string): void;
}>();

/** The new-task form, which ⌘K's "New task" also opens (`openNewTask`). */
const composing = ref(false);
const draftTitle = ref("");
const draftDoer = ref<"human" | "agent">("human");
const draftDue = ref("");
const titleField = ref<HTMLInputElement | null>(null);
const busy = ref(false);

let stopWatch: (() => void) | null = null;

onMounted(() => {
  void refreshTasks();
  // The agent's own `overblast_task` writes land while this is open; the watch is what shows them.
  stopWatch = watchTaskChanges();
  // ⌘K's "New task" names this destination and asks for the form; taking the flag is what makes it a
  // request rather than a mode the pane would open in for ever after.
  if (takeNewTaskWanted()) {
    composing.value = true;
    void showTask(null);
  }
});
onUnmounted(() => {
  stopWatch?.();
  stopWatch = null;
});

watch(composing, (open) => {
  if (open) requestAnimationFrame(() => titleField.value?.focus());
  else {
    draftTitle.value = "";
    draftDue.value = "";
    draftDoer.value = "human";
  }
});

const groups = computed(() => taskGroups.value);
const nothingAtAll = computed(
  () => !tasksLoading.value && !groups.value.mine.length && !groups.value.agent.length && !groups.value.done.length,
);

const SOURCE_LABELS = computed(() => ({ website: t("your website"), you: t("you") }));

/** "Tomorrow", "in 3 days", "2 days late" — the unit is `dueIn`'s, the words are here and in a file. */
function due(row: TaskRow): string | null {
  const answer = dueIn(row.dueAt, Date.now());
  if (!answer) return null;
  if (answer.unit === "today") return t("Today");
  if (answer.unit === "tomorrow") return t("Tomorrow");
  if (answer.unit === "late") return tn(answer.value, "{n} day late", "{n} days late");
  return tn(answer.value, "in {n} day", "in {n} days");
}

/** A stamp a person reads. The locale is the browser's, because the time is theirs. */
function when(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return at.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** The conversation a website task came from, when this app still holds it. */
const sourceConversation = computed(() => {
  const mid = openTask.value?.sourceMessageId;
  if (!mid) return null;
  return registryConversations.value.find((c) => c.items.some((i) => i.mid === mid)) ?? null;
});

async function file(): Promise<void> {
  if (!draftTitle.value.trim() || busy.value) return;
  busy.value = true;
  try {
    const task = await addTask({ title: draftTitle.value, doer: draftDoer.value, due: draftDue.value });
    composing.value = false;
    if (task) await showTask(task.id);
  } finally {
    busy.value = false;
  }
}

async function act(fn: () => Promise<unknown>): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  try {
    await fn();
  } finally {
    busy.value = false;
  }
}

/** "Do it": the column goes back to the chat FIRST, so the run is watched rather than discovered. */
async function doIt(row: TaskRow): Promise<void> {
  const document = openTaskDocument.value;
  emit("thread");
  await startTaskWork({
    id: row.id,
    title: row.title,
    description: document?.description ?? null,
    sourceMessageId: row.sourceMessageId,
  });
}
</script>

<template>
  <div class="h-full flex flex-col min-h-0">
    <div class="flex-1 min-h-0 ia-scroll">
      <div class="max-w-2xl mx-auto px-3 sm:px-5 py-5 space-y-4">
        <!-- ── ONE TASK, OPEN ─────────────────────────────────────────────────────────────── -->
        <template v-if="openTask">
          <div class="flex items-start gap-2">
            <button
              type="button"
              class="ia-btn ia-btn-ghost w-8 h-8 shrink-0"
              :title="t('Back to your tasks')"
              @click="showTask(null)"
            >
              <TablerIcon name="arrow-left" :size="15" class="ia-flip" />
            </button>
            <div class="min-w-0 flex-1">
              <h1 class="text-[14px] font-semibold leading-snug break-words">{{ openTask.title }}</h1>
              <p class="mt-1 text-[10px] text-[var(--color-ink-dim)] flex items-center gap-1.5 flex-wrap">
                <span class="uppercase tracking-wide font-pixel">
                  {{ openTask.doer === "agent" ? t("For the agent") : t("For you") }}
                </span>
                <span>·</span>
                <span class="font-mono">{{ openTask.status }}</span>
                <template v-if="due(openTask)">
                  <span>·</span>
                  <span :class="isLate(openTask) ? 'text-[var(--color-red)]' : ''">{{ due(openTask) }}</span>
                </template>
                <span>·</span>
                <span>{{ t("from {source}", { source: rowSource(openTask, SOURCE_LABELS) }) }}</span>
              </p>
            </div>
          </div>

          <p
            v-if="openTaskDocument?.description"
            class="text-[13px] leading-relaxed whitespace-pre-wrap break-words"
          >
            {{ openTaskDocument.description }}
          </p>

          <!-- THE PARTY. A visitor is a reference on the task (`client`), never a free-text field, so
               what is shown here is the record's own answer to "whose is this". -->
          <div v-if="openTaskDocument?.client || openTaskDocument?.contactName" class="panel px-3 py-2.5 space-y-1">
            <p class="ia-label">{{ t("Who it is for") }}</p>
            <p class="text-[12px] text-[var(--color-ink)] break-all">
              {{
                contactLine({
                  ...(openTaskDocument.contactName ? { name: openTaskDocument.contactName } : {}),
                  ...(openTaskDocument.contactEmail ? { email: openTaskDocument.contactEmail } : {}),
                  ...(openTaskDocument.contactPhone ? { phone: openTaskDocument.contactPhone } : {}),
                }) || openTaskDocument.client?.handle
              }}
            </p>
            <p v-if="openTaskDocument.client" class="text-[10px] text-[var(--color-ink-faint)]">
              {{ t("Reached on {platform}", { platform: openTaskDocument.client.platform }) }}
            </p>
          </div>

          <!-- Everything a person can do about it. -->
          <div class="flex items-center gap-1.5 flex-wrap">
            <button
              v-if="openTask.doer === 'agent' && !openTask.closed"
              type="button"
              class="ia-btn ia-btn-primary h-7 px-2.5 text-[11px] gap-1.5"
              @click="doIt(openTask)"
            >
              <TablerIcon name="sparkles" :size="12" />
              {{ t("Do it") }}
            </button>
            <button
              v-if="!openTask.closed"
              type="button"
              class="ia-btn h-7 px-2.5 text-[11px] gap-1.5"
              :disabled="busy"
              @click="act(() => assignTask(openTask!.id, openTask!.doer === 'agent' ? 'human' : 'agent'))"
            >
              <TablerIcon name="user-share" :size="12" />
              {{ openTask.doer === "agent" ? t("Assign to me") : t("Assign to the agent") }}
            </button>
            <button
              v-if="!openTask.closed"
              type="button"
              class="ia-btn h-7 px-2.5 text-[11px] gap-1.5"
              :disabled="busy"
              @click="act(() => completeTask(openTask!.id))"
            >
              <TablerIcon name="circle-check" :size="12" />
              {{ t("Mark done") }}
            </button>
            <button
              v-else
              type="button"
              class="ia-btn h-7 px-2.5 text-[11px] gap-1.5"
              :disabled="busy"
              @click="act(() => reopenTask(openTask!.id))"
            >
              <TablerIcon name="rotate" :size="12" />
              {{ t("Reopen it") }}
            </button>
            <button
              v-if="sourceConversation"
              type="button"
              class="ia-btn h-7 px-2.5 text-[11px] gap-1.5"
              @click="emit('conversation', sourceConversation.deviceId)"
            >
              <TablerIcon name="message-2" :size="12" />
              {{ t("Open the conversation") }}
            </button>
            <button
              type="button"
              class="ia-btn ia-btn-ghost h-7 px-2.5 text-[11px] gap-1.5 text-[var(--color-ink-faint)]"
              :disabled="busy"
              @click="act(() => removeTask(openTask!.id))"
            >
              <TablerIcon name="archive" :size="12" />
              {{ t("Archive it") }}
            </button>
          </div>

          <!-- The activity log — the task's own `activity.jsonl`, oldest first, as it is on disk. -->
          <div class="space-y-1.5">
            <p class="ia-label">{{ t("What has happened") }}</p>
            <p v-if="!openTaskActivity.length" class="text-[11px] text-[var(--color-ink-faint)]">
              {{ t("Nothing yet.") }}
            </p>
            <div
              v-for="(line, index) in openTaskActivity"
              :key="`${line.at}-${index}`"
              class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed"
            >
              <span class="font-pixel uppercase tracking-wide text-[var(--color-ink-faint)]">{{ line.kind }}</span>
              <span v-if="line.detail"> — {{ line.detail }}</span>
              <span class="text-[var(--color-ink-faint)]"> · {{ when(line.at) }}</span>
            </div>
          </div>

          <p class="text-[10px] font-mono text-[var(--color-ink-faint)] break-all">
            workspace/tasks/{{ openTask.id }}/object.json
          </p>
        </template>

        <!-- ── THE LIST ──────────────────────────────────────────────────────────────────── -->
        <template v-else>
          <div>
            <h1 class="text-[14px] font-semibold flex items-center gap-2">
              <TablerIcon name="checklist" :size="16" class="text-[var(--color-phosphor)]" />
              {{ t("Tasks") }}
            </h1>
            <p class="mt-1.5 text-[12px] text-[var(--color-ink-dim)] leading-relaxed">
              {{ t("Work you owe and work your agent owes, in your agent's own folders — the same task your Overblast workspace and the 00 Mac app store, so it travels with the agent.") }}
            </p>
          </div>

          <!-- The form. Title, who it is for, and a date if there is one — nothing else, because a
               task somebody is typing into a sidebar is a sentence and a day. -->
          <div v-if="composing" class="panel px-3 py-2.5 space-y-2">
            <input
              ref="titleField"
              v-model="draftTitle"
              type="text"
              class="w-full bg-transparent border-0 outline-none text-[13px] text-[var(--color-ink)] placeholder:text-[var(--color-ink-faint)]"
              :placeholder="t('What needs doing?')"
              @keydown.enter.prevent="file()"
              @keydown.esc="composing = false"
            />
            <div class="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                class="ia-btn h-7 px-2.5 text-[11px]"
                :class="draftDoer === 'human' ? 'ia-btn-on' : 'text-[var(--color-ink-dim)]'"
                :aria-pressed="draftDoer === 'human'"
                @click="draftDoer = 'human'"
              >
                {{ t("For me") }}
              </button>
              <button
                type="button"
                class="ia-btn h-7 px-2.5 text-[11px]"
                :class="draftDoer === 'agent' ? 'ia-btn-on' : 'text-[var(--color-ink-dim)]'"
                :aria-pressed="draftDoer === 'agent'"
                @click="draftDoer = 'agent'"
              >
                {{ t("For the agent") }}
              </button>
              <input
                v-model="draftDue"
                type="date"
                class="ia-btn h-7 px-2 text-[11px] bg-transparent text-[var(--color-ink-dim)]"
                :aria-label="t('Due date (optional)')"
              />
              <button
                type="button"
                class="ia-btn ia-btn-primary h-7 px-2.5 text-[11px] ms-auto"
                :disabled="!draftTitle.trim() || busy"
                @click="file()"
              >
                {{ t("Add the task") }}
              </button>
              <button type="button" class="ia-btn ia-btn-ghost h-7 px-2.5 text-[11px]" @click="composing = false">
                {{ t("Cancel") }}
              </button>
            </div>
          </div>
          <button v-else type="button" class="ia-btn h-8 px-2.5 text-[12px] gap-1.5" @click="composing = true">
            <TablerIcon name="plus" :size="14" />
            {{ t("New task") }}
          </button>

          <p v-if="nothingAtAll" class="text-[11px] text-[var(--color-ink-dim)] leading-relaxed">
            {{ t("No tasks yet. Add one above, or ask your agent for one — “make a task: call the supplier tomorrow”.") }}
          </p>

          <template v-for="group in [
            { id: 'mine', label: t('For you'), rows: groups.mine },
            { id: 'agent', label: t('For the agent'), rows: groups.agent },
            { id: 'done', label: t('Done'), rows: groups.done },
          ]" :key="group.id">
            <div v-if="group.rows.length" class="space-y-1.5">
              <p class="ia-label">{{ group.label }} · {{ group.rows.length }}</p>
              <button
                v-for="row in group.rows"
                :key="row.id"
                type="button"
                class="panel w-full px-3 py-2.5 text-start space-y-1 transition-colors hover:bg-[var(--color-panel-2)]"
                @click="showTask(row.id)"
              >
                <div class="text-[12.5px] leading-snug truncate" :class="row.closed ? 'text-[var(--color-ink-dim)]' : ''">
                  {{ row.title }}
                </div>
                <div class="flex items-center gap-1.5 text-[10px] text-[var(--color-ink-faint)]">
                  <span class="truncate">{{ t("from {source}", { source: rowSource(row, SOURCE_LABELS) }) }}</span>
                  <template v-if="due(row)">
                    <span>·</span>
                    <span :class="isLate(row) ? 'text-[var(--color-red)]' : ''">{{ due(row) }}</span>
                  </template>
                  <span class="ms-auto shrink-0 font-mono">{{ row.status }}</span>
                </div>
              </button>
            </div>
          </template>
        </template>
      </div>
    </div>
  </div>
</template>
