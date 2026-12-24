/**
 * THE TWO ROADS INTO `workspace/tasks/`, end to end — the drain's, and the person's.
 *
 * WHY THE WHOLE ROAD AND NOT SIX UNIT TESTS. Everything here is a seam between two stores: a `task` item
 * drained by `state/registry.ts` has to become a FOLDER, exactly once, filed for the person, with the
 * visitor recorded as a reference and the link written back into the escalation record; a task the person
 * types has to land with the engine's own `createdBy`; marking one done has to change the document both
 * the Tasks view and the website card read. None of those can be read off one function, and every one of
 * them is something a person would notice being wrong — a second task for one request most of all.
 *
 * THE RIG is `website-thread.test.ts`'s, kept deliberately parallel: the owned agent stood in for (the
 * real one scaffolds OPFS and none of this is about that), the registry's wire faked so a page of items
 * can be handed over, and this origin's memo faked so the app counts as claimed.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { shallowRef } from "vue";
import { MemoryFs } from "@00/agent-fs";
import { listTasks, readActivity, whoDoesIt, type TaskStore } from "@00/agent-runtime";
import type { AgentEvent, RunOptions } from "@00/agent-runtime";
import type { InboxItem, InboxPage, RegistryResult } from "../src/registry/client.js";
import type { InboxEscalation } from "../src/registry/escalations.js";

const AGENT = { id: "iag_test", displayName: "Zero" };

const wire = { pages: [] as InboxPage[] };

const fake = {
  profile: AGENT,
  fs: new MemoryFs(),
  listeners: [] as ((event: AgentEvent) => void)[],
  runs: [] as RunOptions[],
  runtime: {
    on(listener: (event: AgentEvent) => void) {
      fake.listeners.push(listener);
      return () => undefined;
    },
    async run(opts: RunOptions) {
      fake.runs.push(opts);
      return { sessionId: "s1", text: "", steps: 1, usage: { inputTokens: 0, outputTokens: 0 }, stopped: "final" as const };
    },
    abort() {},
    async listSessions() {
      return [];
    },
    async loadSession() {
      return [];
    },
  },
  setRunContext() {},
  settings: () => ({ selected: "auto" }),
  async saveSettings() {},
  async providers() {
    return [];
  },
  async refreshBrains() {
    return [];
  },
};

vi.mock("../src/state/agent.js", () => ({ agent: shallowRef(fake), profile: shallowRef(AGENT) }));

vi.mock("../src/registry/ref.js", () => ({
  ownRef: async () => "ia_test",
  readAppMemo: async () => ({ appId: "iaa_1", status: "claimed", origin: "https://shop.example", claimedAt: null }),
  writeAppMemo: async () => undefined,
  embedSnippet: () => "",
}));

vi.mock("../src/registry/client.js", () => ({
  createRegistryClient: () => ({
    async drainInbox(): Promise<RegistryResult<InboxPage>> {
      return { ok: true, value: wire.pages.shift() ?? { items: [], cursor: null } };
    },
    async reply(): Promise<RegistryResult<{ repliedAt: string }>> {
      return { ok: true, value: { repliedAt: "2026-09-12T10:00:00.000Z" } };
    },
    async presence(): Promise<RegistryResult<undefined>> {
      return { ok: true, value: undefined };
    },
  }),
}));

vi.mock("../src/registry/link-key.js", () => ({
  LinkKeyUnavailable: class extends Error {},
  linkIdentity: async () => ({ publicKeyB64u: "pub" }),
  linkKeyPossible: () => true,
  signWithLinkKey: async () => "sig",
}));

const { drainInbox, primeInbox, resetRegistryState } = await import("../src/state/registry.js");
const {
  addTask,
  assignTask,
  completeTask,
  dayToIso,
  openTask,
  openTaskActivity,
  openTaskDocument,
  refreshTasks,
  removeTask,
  reopenTask,
  resetTasks,
  showTask,
  takeNewTaskWanted,
  taskGroups,
  taskRows,
  taskStore,
  wantNewTask,
  watchTaskChanges,
  openTaskCounts,
} = await import("../src/state/tasks.js");

function item(over: Partial<InboxItem> = {}): InboxItem {
  return {
    mid: "iam_1",
    deviceId: "iad_a",
    kind: "task",
    text: "Two crates of the 2024, delivered Friday",
    contact: { name: "Ada", email: "ada@example.com" },
    origin: "https://shop.example",
    page: "/wine",
    createdAt: "2026-09-12T09:00:00.000Z",
    drainedAt: null,
    repliedAt: null,
    reply: null,
    ...over,
  };
}

/** The wire hands a page over, exactly as a held drain would. */
async function arrive(...items: InboxItem[]): Promise<void> {
  wire.pages.push({ items, cursor: items[items.length - 1]?.createdAt ?? null });
  await drainInbox();
}

const store = (): TaskStore => taskStore()!;

beforeEach(async () => {
  resetRegistryState();
  resetTasks();
  fake.fs = new MemoryFs();
  fake.listeners = [];
  fake.runs = [];
  wire.pages = [];
  await primeInbox();
});

describe("a visitor's task becomes a folder", () => {
  it("files it once, for the PERSON, with the visitor as a reference", async () => {
    await arrive(item());
    const tasks = await listTasks(store(), { status: "all" });
    expect(tasks).toHaveLength(1);
    const [task] = tasks;
    expect(task.title).toBe("Two crates of the 2024, delivered Friday");
    expect(task.description).toContain("Asked through 00 Mini on shop.example (/wine).");
    expect(task.createdBy).toBe("customer");
    expect(task.client).toEqual({
      platform: "infinite",
      handle: "ada@example.com",
      threadId: "iad_a",
      localOnly: true,
    });
    // NOT the agent's — that is the whole of decision 1, and the card offers "Assign to the agent".
    expect(whoDoesIt(task, AGENT)).toBe("human");
    // On disk, in the convention, where the Mac engine would read it.
    expect(fake.fs.snapshot().map((f) => f.path)).toContain(`workspace/tasks/${task.id}/object.json`);
    // And the activity says a person asked for it, before anything the owner or the agent does.
    expect((await readActivity(store(), "tasks", task.id)).map((l) => l.kind)).toEqual(["created", "customer"]);
  });

  it("writes the link back into the escalation record", async () => {
    await arrive(item());
    const [task] = await listTasks(store(), { status: "all" });
    const record = JSON.parse(await fake.fs.readText("escalations/iam_1.json")) as InboxEscalation;
    expect(record.taskId).toBe(task.id);
    expect(record.kind).toBe("task");
  });

  it("is IDEMPOTENT on the mid: the same item twice is one task", async () => {
    await arrive(item());
    await arrive(item());
    expect(await listTasks(store(), { status: "all" })).toHaveLength(1);
  });

  it("leaves a message or a lead alone — only a task is a task", async () => {
    await arrive(item({ mid: "iam_2", kind: "message", text: "do you ship to Ireland?" }));
    await arrive(item({ mid: "iam_3", kind: "lead", text: "call me about the 2024" }));
    expect(await listTasks(store(), { status: "all" })).toEqual([]);
  });

  it("never loses the ITEM when the task cannot be written", async () => {
    // The item is on disk and in the list by then; a filesystem that refuses the task must not take the
    // message down with it (`fileWebsiteTask` is best-effort, and says why).
    const fs = fake.fs;
    const realMkdir = fs.mkdir.bind(fs);
    fs.mkdir = async (path: string) => {
      if (path.startsWith("workspace/tasks/")) throw new Error("OPFS is gone");
      return await realMkdir(path);
    };
    await arrive(item());
    expect(await fs.stat("escalations/iam_1.json")).not.toBeNull();
    fs.mkdir = realMkdir;
  });

  it("shows up in the view as the person's, and moves when it is handed over", async () => {
    await arrive(item());
    await refreshTasks();
    expect(openTaskCounts.value).toEqual({ mine: 1, agent: 0 });
    expect(taskGroups.value.mine).toHaveLength(1);

    await assignTask(taskRows.value[0].id, "agent");
    expect(openTaskCounts.value).toEqual({ mine: 0, agent: 1 });
    expect(taskRows.value[0].assignedTo).toBe("Zero");
    expect((await readActivity(store(), "tasks", taskRows.value[0].id)).map((l) => l.kind)).toContain("assigned");

    // And back, which writes the operator marker rather than clearing the field to nobody.
    await assignTask(taskRows.value[0].id, "human");
    expect(taskRows.value[0].doer).toBe("human");
    expect(taskRows.value[0].assignedTo).toBe("operator");
  });
});

describe("the person's own tasks", () => {
  it("files one with the engine's operator marker, and opens it", async () => {
    const made = await addTask({ title: "  Call the supplier  ", doer: "human", due: "2026-09-15" });
    expect(made).not.toBeNull();
    await showTask(made!.id);
    expect(openTask.value?.title).toBe("Call the supplier");
    expect(openTaskDocument.value?.createdBy).toBe("operator");
    expect(openTaskDocument.value?.dateTime).toBe(dayToIso("2026-09-15"));
    expect(openTaskActivity.value.map((l) => l.kind)).toEqual(["created"]);
    // A title of nothing is not a task, and nothing is written for it.
    expect(await addTask({ title: "   ", doer: "human" })).toBeNull();
    expect(await listTasks(store(), { status: "all" })).toHaveLength(1);
  });

  it("files one for the agent, which is what the form's second chip means", async () => {
    const made = await addTask({ title: "Draft the reply", doer: "agent", description: "two paragraphs" });
    expect(whoDoesIt(made!, AGENT)).toBe("agent");
    expect(made!.description).toBe("two paragraphs");
  });

  it("turns a date input into an instant at local midday, and refuses anything else", () => {
    // Midnight is the one hour of the day that lands on the wrong side of the date for half the offsets.
    expect(new Date(dayToIso("2026-09-15")!).getHours()).toBe(12);
    expect(dayToIso("15/09/2026")).toBeUndefined();
    expect(dayToIso("")).toBeUndefined();
  });

  it("marks done, reopens, and archives without removing the folder", async () => {
    const made = await addTask({ title: "Call the supplier", doer: "human" });
    await completeTask(made!.id);
    expect(taskGroups.value.done.map((r) => r.status)).toEqual(["done"]);
    expect((await readActivity(store(), "tasks", made!.id)).map((l) => l.kind)).toContain("done");

    await reopenTask(made!.id);
    expect(taskGroups.value.mine).toHaveLength(1);

    await showTask(made!.id);
    await removeTask(made!.id);
    expect(taskRows.value).toEqual([]);
    expect(openTask.value).toBeNull();
    // THE FOLDER STAYS — a tombstone, so the day these sync a delete reads as gone and not as missing.
    expect(fake.fs.snapshot().map((f) => f.path)).toContain(`workspace/tasks/${made!.id}/object.json`);
    expect(await listTasks(store(), { status: "all", includeDeleted: true })).toHaveLength(1);
  });

  it("re-reads when the AGENT's own tool writes a task folder", async () => {
    const stop = watchTaskChanges();
    const made = await addTask({ title: "Typed by hand", doer: "human" });
    // What `overblast_task` rings after a write: the same road the file tree rides.
    const emit = (path: string): void => {
      for (const listener of fake.listeners) listener({ type: "file_changed", path, op: "write" });
    };
    resetTasks();
    expect(taskRows.value).toEqual([]);
    const stopAgain = watchTaskChanges();
    emit(`workspace/tasks/${made!.id}/object.json`);
    await vi.waitFor(() => expect(taskRows.value).toHaveLength(1));
    // A write anywhere else is not this list's business.
    resetTasks();
    const stopThird = watchTaskChanges();
    emit("workspace/notes/today.md");
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(taskRows.value).toEqual([]);
    stop();
    stopAgain();
    stopThird();
  });

  it("carries the palette's request for the form exactly once", () => {
    expect(takeNewTaskWanted()).toBe(false);
    wantNewTask();
    expect(takeNewTaskWanted()).toBe(true);
    expect(takeNewTaskWanted()).toBe(false);
  });
});
