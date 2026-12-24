/**
 * TASKS AS STATE — the list the sidebar counts, the pane draws and the website card reads.
 *
 * WHY A STORE AND NOT A PANE'S LOCALS, the same reason `state/registry.ts` is one: four surfaces read
 * this list (the sidebar's two counters, the Tasks pane, the website thread's task card, ⌘K) and one of
 * its writers is not a surface at all — the AGENT's own `overblast_task` calls, which land in
 * `workspace/tasks/` while a person is looking at something else. So the list lives here, is re-read
 * when a task folder changes underneath it (`watchTaskChanges`, the same `file_changed` road the file
 * tree already rides), and every write goes through one of the verbs below rather than through a
 * component's own call to the package.
 *
 * THERE IS NO SECOND COPY. The folder is the record — `workspace/tasks/{uuid}/object.json`, the document
 * the Mac engine and an Overblast workspace store — and this module holds a parse of it, nothing more.
 * Nothing here is in IndexedDB: the two marks the website inbox keeps there (`handled`, the task→thread
 * link) are PREFERENCES about this browser, and a task is not.
 */
import { computed, ref } from "vue";
import type { TaskObject } from "@00/shared";
import type { AgentEvent } from "@00/agent-runtime";
import {
  DEFAULT_WORKSPACE,
  assignmentPatch,
  createTask,
  deleteTask,
  getTask,
  listTasks,
  readActivity,
  updateTask,
  type AgentIdentity,
  type EntityActivity,
  type TaskDoer,
  type TaskStore,
  type TaskWrite,
} from "@00/agent-runtime";
import { groupTasks, taskCounts, taskRow, type TaskGroups, type TaskRow } from "../lib/tasks-view.js";
import { agent, profile } from "./agent.js";

const tasks = ref<TaskObject[]>([]);
const loading = ref(false);
const openId = ref<string | null>(null);
const detailActivity = ref<EntityActivity[]>([]);
const composeWanted = ref(false);
let detach: (() => void) | null = null;

/**
 * ⌘K's "New task" ASKED FOR THE FORM, and the pane that holds it is not mounted yet.
 *
 * A flag rather than a template ref, for the reason `state/move.ts`'s `receiveRequested` is one: the
 * palette's job is to name a destination, the pane opens a moment later, and a `ref` on a component
 * that does not exist yet is a `nextTick` dance that breaks the first time the pane is slow. The pane
 * reads this once on mount and clears it, so it is a request and never a mode.
 */
export const newTaskWanted = computed(() => composeWanted.value);

export function wantNewTask(): void {
  composeWanted.value = true;
}

export function takeNewTaskWanted(): boolean {
  const wanted = composeWanted.value;
  composeWanted.value = false;
  return wanted;
}

/** Who the agent is, for every `whoDoesIt` this module's readers make. */
function identity(): AgentIdentity {
  const p = profile.value;
  return { id: p?.id ?? "", displayName: p?.displayName ?? "" };
}

/**
 * The store, or null when there is no agent yet.
 *
 * `DEFAULT_WORKSPACE` and not a string of our own: the tool the agent writes with is built on the same
 * constant, and a pane reading a different folder from the one the agent writes into is a pane that is
 * always empty.
 */
export function taskStore(): TaskStore | null {
  const owned = agent.value;
  return owned ? { fs: owned.fs, workspace: DEFAULT_WORKSPACE } : null;
}

/** Every task this agent holds, finished ones included — the pane's three groups come off this. */
export const taskRows = computed<TaskRow[]>(() => tasks.value.map((t) => taskRow(t, identity())));
export const taskGroups = computed<TaskGroups>(() => groupTasks(taskRows.value));
/** The sidebar's two numbers: open work, split by who owes it. */
export const openTaskCounts = computed(() => taskCounts(taskRows.value));
export const tasksLoading = computed(() => loading.value);
/** Which task the pane has open, as a row. Null for the list. */
export const openTask = computed<TaskRow | null>(
  () => taskRows.value.find((r) => r.id === openId.value) ?? null,
);
/** The open task's own document — the description, the party, everything a row does not carry. */
export const openTaskDocument = computed<TaskObject | null>(
  () => tasks.value.find((t) => t.id === openId.value) ?? null,
);
export const openTaskActivity = computed<EntityActivity[]>(() => detailActivity.value);

/**
 * Read the folders.
 *
 * `status: "all"` because this app draws the done list too, and the store's default listing is the work
 * still owed. 500 is the store's own ceiling and there is no paging here: an agent with more than five
 * hundred tasks wants a search, and inventing one now would be a page nobody asked for.
 */
export async function refreshTasks(): Promise<void> {
  const store = taskStore();
  if (!store) return;
  loading.value = true;
  try {
    tasks.value = await listTasks(store, { status: "all", limit: 500 });
  } finally {
    loading.value = false;
  }
}

/**
 * RE-READ WHEN A TASK FOLDER MOVES — including when the AGENT is what moved it.
 *
 * The runtime emits `file_changed` for every write a tool makes, and `overblast_task` rings it with the
 * `object.json` it wrote (`tools-tasks.ts`'s `ring`). So this is the same road `state/files.ts` uses for
 * the tree, narrowed to the one folder: a pane that only refreshed on its own open would show a person
 * a list that is a minute older than the answer the agent just gave them.
 */
export function watchTaskChanges(): () => void {
  const owned = agent.value;
  if (!owned || detach) return () => undefined;
  detach = owned.runtime.on((event: AgentEvent) => {
    if (event.type !== "file_changed") return;
    if (!event.path.startsWith(`${DEFAULT_WORKSPACE}/tasks/`)) return;
    void refreshTasks();
    if (openId.value) void loadActivity(openId.value);
  });
  return () => {
    detach?.();
    detach = null;
  };
}

// ── One task, open ──────────────────────────────────────────────────────────────────────────────

async function loadActivity(id: string): Promise<void> {
  const store = taskStore();
  detailActivity.value = store ? await readActivity(store, "tasks", id, 100) : [];
}

export async function showTask(id: string | null): Promise<void> {
  openId.value = id;
  detailActivity.value = [];
  if (id) await loadActivity(id);
}

// ── The writes ──────────────────────────────────────────────────────────────────────────────────

/**
 * Every write goes through here: the store call, then a re-read.
 *
 * The re-read is not a refresh-because-something-might-have-changed — it is how the list stays the
 * folder's own answer rather than this module's guess at it. `file_changed` only fires for a TOOL's
 * writes, and these are the app's.
 */
async function write<T>(fn: (store: TaskStore) => Promise<T>): Promise<T | null> {
  const store = taskStore();
  if (!store) return null;
  const result = await fn(store);
  await refreshTasks();
  if (openId.value) await loadActivity(openId.value);
  return result;
}

/** What the ⌘K form and the pane's composer send. */
export interface NewTaskInput {
  title: string;
  doer: TaskDoer;
  /** A `yyyy-mm-dd` from a date input, or empty. Turned into the document's own ISO-8601 `dateTime`. */
  due?: string;
  description?: string;
}

/**
 * File a task the PERSON typed.
 *
 * `createdBy: "operator"` — the engine's own marker for something the person themselves filed, beside
 * `agent` for the tool's writes and `customer` for a visitor's. Which of the three wrote a task is a
 * question an operator asks months later, and the three words are the engine's.
 *
 * The date arrives as a day and is stored as an instant at LOCAL midday rather than midnight: a date
 * input has no zone, and midnight is the one hour of the day that lands on the wrong side of the date
 * line for half the world's offsets.
 */
export function addTask(input: NewTaskInput): Promise<TaskObject | null> {
  const title = input.title.trim();
  if (!title) return Promise.resolve(null);
  return write(async (store) => {
    const write_: TaskWrite = {
      title,
      ...(input.description?.trim() ? { description: input.description.trim() } : {}),
      ...(input.due ? { dateTime: dayToIso(input.due) } : {}),
      ...assignmentPatch(input.doer, identity()),
    };
    return await createTask(store, write_, { createdBy: "operator" });
  });
}

/** `2026-09-15` → an ISO instant at local midday. See {@link addTask}. */
export function dayToIso(day: string): string | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.trim());
  if (!match) return undefined;
  const at = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0);
  return Number.isNaN(at.getTime()) ? undefined : at.toISOString();
}

/**
 * MARK IT DONE — `status: "done"`, which is the word both stores read as finished.
 *
 * Not a tombstone: a finished task is a record of work that happened, and the archive is what `deletedAt`
 * is for (`removeTask`). The activity line is separate from the edit's own, because "done" is the event
 * somebody will look for in the log.
 */
export function completeTask(id: string): Promise<TaskObject | null> {
  return write((store) => updateTask(store, id, { status: "done" }, { activity: "done", detail: "" }));
}

/** Back to open, for a task marked done by mistake. */
export function reopenTask(id: string): Promise<TaskObject | null> {
  return write((store) => updateTask(store, id, { status: "open" }, { activity: "reopened", detail: "" }));
}

/**
 * Move a task between the person and the agent.
 *
 * The two fields are written by `assignmentPatch`, which is the one place the convention lives — and
 * the activity line names who it went to, because "who is meant to do this" is the question the log is
 * asked most often.
 */
export function assignTask(id: string, doer: TaskDoer): Promise<TaskObject | null> {
  return write((store) =>
    updateTask(store, id, assignmentPatch(doer, identity()), {
      activity: "assigned",
      detail: doer === "agent" ? `to ${identity().displayName}` : "to you",
    }),
  );
}

/** Tombstone one. The folder stays — see the store's header for why a delete here is never an `rm`. */
export async function removeTask(id: string): Promise<void> {
  await write((store) => deleteTask(store, id));
  if (openId.value === id) await showTask(null);
}

/** One task's document, read fresh — for a caller that needs it before the list has been re-read. */
export function readTask(id: string): Promise<TaskObject | null> {
  const store = taskStore();
  return store ? getTask(store, id) : Promise.resolve(null);
}

/** Test seam, and the day an agent is replaced by a restore. */
export function resetTasks(): void {
  tasks.value = [];
  loading.value = false;
  openId.value = null;
  detailActivity.value = [];
  composeWanted.value = false;
  detach?.();
  detach = null;
}
