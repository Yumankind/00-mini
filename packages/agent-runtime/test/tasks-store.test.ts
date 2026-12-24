/**
 * THE BROWSER'S TASK FOLDERS — the engine's convention, asserted rather than assumed.
 *
 */
import { describe, expect, it } from "vitest";
import type { TaskTemplateObject } from "@00/shared";
import {
  OWNER_MARKER,
  TASK_DRAFT_STATUS,
  addAttachment,
  appendActivity,
  applyTaskTemplate,
  assignmentPatch,
  capturedFields,
  createTask,
  createTaskTemplate,
  deleteTask,
  deleteTaskTemplate,
  entityDir,
  entityExists,
  entityIdOk,
  getTask,
  getTaskTemplate,
  kindDir,
  listEntities,
  listTaskTemplates,
  listTasks,
  missingRequiredFields,
  newEntityId,
  patchEntity,
  readActivity,
  readEntity,
  restoreTask,
  sanitizeEntityFilename,
  slugForTemplate,
  softDeleteEntity,
  sourceMessageIdOf,
  taskForMessage,
  taskIsClosed,
  taskSummary,
  updateTask,
  updateTaskTemplate,
  updateTaskTemplateData,
  whoDoesIt,
  writeEntity,
  type TaskStore,
} from "../src/index.js";
import { MemoryFs } from "./memory-fs.js";

const AGENT = { id: "iag_1", displayName: "Zero" };

function storeFor(seed: Record<string, string> = {}): { store: TaskStore; fs: MemoryFs } {
  const fs = new MemoryFs(seed);
  let tick = 0;
  return {
    fs,
    // A clock that moves, so `createdAt` and `updatedAt` can be told apart without a sleep.
    store: { fs, workspace: "workspace", now: () => new Date(1_757_000_000_000 + tick++ * 1000) },
  };
}

/** The one form the template tests fill: one required answer, one optional. */
const FORM: TaskTemplateObject = {
  id: "survey",
  name: "Site survey",
  visibility: "internal",
  version: 1,
  sections: [
    {
      id: "s1",
      label: "The job",
      fields: [
        { id: "address", label: "Address", type: "text", required: true },
        { id: "notes", label: "Notes", type: "textarea" },
      ],
    },
  ],
};

describe("ids and names", () => {
  it("refuses an id that is not a plain segment, rather than repairing it", () => {
    expect(entityIdOk("8f3c-1")).toBe(true);
    expect(entityIdOk("a.b_c-1")).toBe(true);
    for (const bad of ["../x", "a/b", ".hidden", "", "a..b", `a${"x".repeat(200)}`]) {
      expect(entityIdOk(bad), bad).toBe(false);
    }
    // And the refusal reaches the paths: an unaddressable id is `null`, never a guess at a folder.
    const { store } = storeFor();
    expect(entityDir(store, "tasks", "../escape")).toBeNull();
    expect(kindDir(store, "tasks")).toBe("workspace/tasks");
    expect(entityDir(store, "tasks", "ok")).toBe("workspace/tasks/ok");
  });

  it("mints a UUID — the id the platform must be able to store unchanged", () => {
    const id = newEntityId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(newEntityId()).not.toBe(id);
  });

  it("falls back to getRandomValues where randomUUID is not there (a plain-http page)", () => {
    const real = globalThis.crypto;
    // A crypto with only the half every context has. The v4 bits still have to be right, because the
    // id travels to a platform that stores it as a uuid column.
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      value: { getRandomValues: (a: Uint8Array) => a.fill(0xab) },
    });
    try {
      expect(newEntityId()).toBe("abababab-abab-4bab-abab-abababababab");
    } finally {
      Object.defineProperty(globalThis, "crypto", { configurable: true, value: real });
    }
  });

  it("slugs a template by its name and suffixes a collision rather than overwriting", async () => {
    const { store } = storeFor();
    expect(await slugForTemplate(store, "Site Survey!")).toBe("site-survey");
    expect(await slugForTemplate(store, "   ")).toBe("template");
    await createTaskTemplate(store, { name: "Site survey" });
    expect(await slugForTemplate(store, "Site survey")).toBe("site-survey-2");
  });

  it("repairs a FILENAME, because a name is a label and the id in front of it is what is unique", () => {
    expect(sanitizeEntityFilename("../my photo:1.png")).toBe("-my-photo-1.png");
    expect(sanitizeEntityFilename("")).toBe("file");
    expect(sanitizeEntityFilename("x".repeat(200))).toHaveLength(120);
  });
});

describe("the convention on disk", () => {
  it("writes workspace/tasks/{uuid}/object.json and nothing else", async () => {
    const { store, fs } = storeFor();
    const task = await createTask(store, { title: "Call the supplier" });
    expect(fs.paths()).toEqual([
      `workspace/tasks/${task.id}/activity.jsonl`,
      `workspace/tasks/${task.id}/object.json`,
    ]);
    // Pretty-printed, because a person opens this in the Files pane.
    expect(fs.readSync(`workspace/tasks/${task.id}/object.json`)).toContain('\n  "title": "Call the supplier"');
  });

  it("fills the engine's own defaults, field for field", async () => {
    const { store } = storeFor();
    const task = await createTask(store, {});
    expect(task).toMatchObject({
      title: "Untitled task",
      status: "open",
      priority: "normal",
      tags: [],
      attachments: [],
      createdBy: "local",
    });
    expect(task.createdAt).toBe(task.updatedAt);
    expect((await createTask(store, { title: "  x  " })).title).toBe("x");
    expect((await createTask(store, {}, { createdBy: "agent" })).createdBy).toBe("agent");
    expect((await createTask(store, { createdBy: "customer" })).createdBy).toBe("customer");
  });

  it("has no index: a folder dropped in by hand is simply there, and a stray one is skipped", async () => {
    const { store, fs } = storeFor();
    fs.writeSync(
      "workspace/tasks/f1e2d3c4-0000-4000-8000-000000000001/object.json",
      JSON.stringify({ id: "f1e2d3c4-0000-4000-8000-000000000001", title: "Dropped in" }),
    );
    fs.writeSync("workspace/tasks/.tmp/object.json", JSON.stringify({ id: ".tmp", title: "not an entity" }));
    fs.writeSync("workspace/tasks/broken/object.json", "{ this is not json");
    const listed = await listTasks(store);
    expect(listed.map((t) => t.title)).toEqual(["Dropped in"]);
  });

  it("answers an empty list for a workspace that has never held a task", async () => {
    const { store } = storeFor();
    expect(await listTasks(store)).toEqual([]);
    expect(await listTaskTemplates(store)).toEqual([]);
    expect(await getTask(store, "nope")).toBeNull();
    expect(await entityExists(store, "tasks", "nope")).toBe(false);
  });

  it("reads a corrupt or non-object file as absent rather than throwing", async () => {
    const { store, fs } = storeFor();
    fs.writeSync("workspace/tasks/aa/object.json", "[1,2,3]");
    expect(await readEntity(store, "tasks", "aa")).toBeNull();
    expect(await readEntity(store, "tasks", "../x")).toBeNull();
    await expect(writeEntity(store, "tasks", "../x", {})).rejects.toThrow(/escapes the workspace/);
    expect(await patchEntity(store, "tasks", "missing", { title: "x" })).toBeNull();
  });
});

describe("reading and writing one task", () => {
  it("patches without stomping, and an explicit null still clears", async () => {
    const { store } = storeFor();
    const task = await createTask(store, { title: "Order", description: "two crates" });
    const next = await updateTask(store, task.id, { title: "Order", description: undefined, dateTime: null });
    expect(next).toMatchObject({ title: "Order", description: "two crates", dateTime: null });
    expect(next!.updatedAt).not.toBe(task.updatedAt);
    expect(await updateTask(store, "nope", { title: "x" })).toBeNull();
  });

  it("narrows a listing the way the engine narrows it — and the DEFAULT is not the word open", async () => {
    const { store } = storeFor();
    await createTask(store, { title: "pending one", status: "pending" });
    await createTask(store, { title: "finished", status: "done" });
    await createTask(store, { title: "a draft", status: TASK_DRAFT_STATUS });
    await createTask(store, { title: "for Ada", contactId: "c1" });
    await createTask(store, { title: "in a thread", conversationId: "iad_a" });

    // `pending` is still somebody's work, `done` and `draft` are not.
    expect((await listTasks(store)).map((t) => t.title)).toEqual(["in a thread", "for Ada", "pending one"]);
    expect((await listTasks(store, { status: "all" })).map((t) => t.title)).toHaveLength(5);
    expect((await listTasks(store, { status: "DONE" })).map((t) => t.title)).toEqual(["finished"]);
    expect((await listTasks(store, { contactId: "c1" })).map((t) => t.title)).toEqual(["for Ada"]);
    expect((await listTasks(store, { conversationId: "iad_a" })).map((t) => t.title)).toEqual(["in a thread"]);
    expect(await listTasks(store, { conversationId: "nobody" })).toEqual([]);
    expect(await listTasks(store, { limit: 1 })).toHaveLength(1);
    // Newest first, whatever order the folder listed them in.
    expect((await listTasks(store, { status: "all" }))[0].title).toBe("in a thread");
  });

  it("matches a client's contactId through the client ref as well as the flat field", async () => {
    const { store } = storeFor();
    await createTask(store, { title: "by ref", client: { platform: "infinite", contactId: "c9" } });
    expect((await listTasks(store, { contactId: "c9" })).map((t) => t.title)).toEqual(["by ref"]);
  });

  it("tombstones rather than removing, and restores", async () => {
    const { store, fs } = storeFor();
    const task = await createTask(store, { title: "Mistake" });
    expect(await deleteTask(store, task.id)).toBe(true);
    // THE FOLDER STAYS: a removed folder and one that has never synced are indistinguishable.
    expect(fs.readSync(`workspace/tasks/${task.id}/object.json`)).toContain('"deletedAt"');
    expect(await getTask(store, task.id)).toBeNull();
    expect(await listTasks(store, { status: "all" })).toEqual([]);
    expect(await listTasks(store, { status: "all", includeDeleted: true })).toHaveLength(1);
    // Idempotent both ways, and `deletedAt: null` is the platform's own spelling for "back".
    expect(await deleteTask(store, task.id)).toBe(false);
    expect(await restoreTask(store, task.id)).toBe(true);
    expect(await restoreTask(store, task.id)).toBe(false);
    expect((await getTask(store, task.id))!.deletedAt).toBeNull();
    expect(await softDeleteEntity(store, "tasks", "nope")).toBe(false);
  });
});

describe("activity", () => {
  it("is append-only JSONL, oldest first, and one bad line hides nothing around it", async () => {
    const { store, fs } = storeFor();
    const task = await createTask(store, { title: "Order" });
    await updateTask(store, task.id, { status: "blocked" });
    fs.writeSync(
      `workspace/tasks/${task.id}/activity.jsonl`,
      `${fs.readSync(`workspace/tasks/${task.id}/activity.jsonl`)}not json\n{"at":"z","kind":"later"}\n`,
    );
    const lines = await readActivity(store, "tasks", task.id);
    expect(lines.map((l) => l.kind)).toEqual(["created", "edited", "later"]);
    expect(lines[0].detail).toBe("Order");
    expect(lines[1].detail).toBe("status");
    expect(await readActivity(store, "tasks", task.id, 1)).toHaveLength(1);
  });

  it("answers nothing for an entity with no log, and never throws for a bad id", async () => {
    const { store } = storeFor();
    expect(await readActivity(store, "tasks", "nope")).toEqual([]);
    expect(await readActivity(store, "tasks", "../x")).toEqual([]);
    await appendActivity(store, "tasks", "../x", "ignored");
  });
});

describe("attachments", () => {
  it("copies a workspace file in and records a RELATIVE ref", async () => {
    const { store, fs } = storeFor({ "workspace/files/quote.pdf": "%PDF-1.4" });
    const task = await createTask(store, { title: "Order" });
    const res = await addAttachment(store, "tasks", task.id, { sourcePath: "files/quote.pdf", mimeType: "application/pdf" });
    expect(res.ok).toBe(true);
    const ref = (res as { ok: true; ref: { id: string; path?: string; size: number } }).ref;
    expect(ref.path).toBe(`files/${ref.id}-quote.pdf`);
    // The bytes are IN the task's folder, and the source is still where the agent wrote it.
    expect(fs.readSync(`workspace/tasks/${task.id}/${ref.path}`)).toBe("%PDF-1.4");
    expect(fs.readSync("workspace/files/quote.pdf")).toBe("%PDF-1.4");
    expect((await getTask(store, task.id))!.attachments).toHaveLength(1);
    expect(ref.size).toBe(8);
  });

  it("refuses a path outside the workspace, a missing file, a directory and a bad id", async () => {
    const { store } = storeFor({ "workspace/dir/a.txt": "x" });
    const task = await createTask(store, { title: "Order" });
    const refuse = async (sourcePath: string): Promise<string> => {
      const res = await addAttachment(store, "tasks", task.id, { sourcePath });
      return res.ok ? "attached" : res.error;
    };
    expect(await refuse("../../vault.json")).toMatch(/outside the workspace/);
    expect(await refuse("nope.txt")).toMatch(/no such file/);
    expect(await refuse("dir")).toMatch(/not a file/);
    const bad = await addAttachment(store, "tasks", "../x", { sourcePath: "dir/a.txt" });
    expect(bad).toMatchObject({ ok: false, error: expect.stringContaining("not one this workspace can address") });
    const gone = await addAttachment(store, "tasks", "f1e2d3c4-0000-4000-8000-0000000000ff", { sourcePath: "dir/a.txt" });
    expect(gone).toMatchObject({ ok: false, error: "no such entity" });
  });

  it("refuses a file over the engine's own ceiling", async () => {
    const { store, fs } = storeFor();
    const task = await createTask(store, { title: "Order" });
    fs.writeSync("workspace/huge.bin", "z".repeat(26 * 1024 * 1024));
    const res = await addAttachment(store, "tasks", task.id, { sourcePath: "huge.bin" });
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining("25 MB limit") });
  });
});

describe("who does it", () => {
  it("is the agent ONLY when the agent's own id is on the task", async () => {
    const { store } = storeFor();
    const mine = await createTask(store, { title: "mine", ...assignmentPatch("agent", AGENT) });
    const theirs = await createTask(store, { title: "theirs", ...assignmentPatch("human", AGENT) });
    const nobody = await createTask(store, { title: "nobody" });
    expect(whoDoesIt(mine, AGENT)).toBe("agent");
    expect(whoDoesIt(theirs, AGENT)).toBe("human");
    // UNASSIGNED IS HUMAN — the load-bearing half: an agent must not pick up work nobody gave it.
    expect(whoDoesIt(nobody, AGENT)).toBe("human");
    // A teammate the workspace named is a human too, and a different agent's id is not this agent.
    expect(whoDoesIt({ assignedToId: "wm_42" }, AGENT)).toBe("human");
  });

  it("writes the agent's name beside its id, and the operator marker for a person", () => {
    expect(assignmentPatch("agent", AGENT)).toEqual({ assignedTo: "Zero", assignedToId: "iag_1" });
    expect(assignmentPatch("human", AGENT)).toEqual({ assignedTo: OWNER_MARKER, assignedToId: null });
    expect(assignmentPatch("human", AGENT, { displayName: "Sam" })).toEqual({ assignedTo: "Sam", assignedToId: null });
    expect(assignmentPatch("human", AGENT, { displayName: "  " })).toEqual({ assignedTo: OWNER_MARKER, assignedToId: null });
  });

  it("compares the id and never the name, so a rename cannot move somebody's work", () => {
    expect(whoDoesIt({ assignedToId: "iag_1" }, { id: "iag_1", displayName: "Renamed" })).toBe("agent");
    expect(whoDoesIt({ assignedToId: "iag_other" }, { id: "iag_1", displayName: "Zero" })).toBe("human");
  });
});

describe("the row a list draws", () => {
  it("says what is closed, what is a draft, who it is for and where it came from", async () => {
    const { store } = storeFor();
    const task = await createTask(store, {
      title: "Order two crates",
      dateTime: "2026-09-15T09:00:00.000Z",
      sourceMessageId: "iam_7",
      client: { platform: "infinite", handle: "shop.example", localOnly: true },
      ...assignmentPatch("agent", AGENT),
    });
    expect(taskSummary(task)).toEqual({
      id: task.id,
      title: "Order two crates",
      status: "open",
      closed: false,
      draft: false,
      dueAt: "2026-09-15T09:00:00.000Z",
      assignedTo: "Zero",
      assignedToId: "iag_1",
      source: "shop.example",
      sourceMessageId: "iam_7",
      tags: [],
      createdAt: task.createdAt ?? null,
    });
    const done = await createTask(store, { title: "done", status: "cancelled" });
    expect(taskSummary(done)).toMatchObject({ closed: true, draft: false, dueAt: null, source: null, assignedTo: null });
    const draft = await createTask(store, { title: "d", status: TASK_DRAFT_STATUS, platform: "telegram" });
    expect(taskSummary(draft)).toMatchObject({ closed: true, draft: true, source: "telegram" });
    expect(taskIsClosed({ status: undefined })).toBe(false);
  });

  it("prefers the client's handle, then its platform, then the flat platform field", async () => {
    const { store } = storeFor();
    const byPlatform = await createTask(store, { title: "x", client: { platform: "signal" } });
    expect(taskSummary(byPlatform).source).toBe("signal");
  });
});

describe("a task filed from a website message", () => {
  it("finds the task a mid already produced, and never a tombstoned one", async () => {
    const { store } = storeFor();
    const first = await createTask(store, { title: "Order", sourceMessageId: "iam_1" });
    expect(sourceMessageIdOf(first)).toBe("iam_1");
    expect((await taskForMessage(store, "iam_1"))!.id).toBe(first.id);
    expect(await taskForMessage(store, "iam_2")).toBeNull();
    // A task with no source is never anybody's twin.
    const plain = await createTask(store, { title: "own work" });
    expect(sourceMessageIdOf(plain)).toBeNull();
    await deleteTask(store, first.id);
    expect(await taskForMessage(store, "iam_1")).toBeNull();
  });
});

describe("templates", () => {
  it("is created internal unless the caller SAID public, and bumps its version on every edit", async () => {
    const { store } = storeFor();
    const template = await createTaskTemplate(store, { name: "Site survey", sections: FORM.sections });
    expect(template).toMatchObject({ id: "site-survey", visibility: "internal", version: 1, outputs: [] });
    expect((await createTaskTemplate(store, { name: "Public form", visibility: "public" })).visibility).toBe("public");
    expect((await createTaskTemplate(store, { name: "  " })).name).toBe("Untitled template");
    const edited = await updateTaskTemplate(store, "site-survey", { description: "for a new site" });
    expect(edited).toMatchObject({ version: 2, description: "for a new site" });
    expect(await updateTaskTemplate(store, "nope", {})).toBeNull();
    expect((await readActivity(store, "task-templates", "site-survey")).map((l) => l.kind)).toEqual([
      "created",
      "edited",
    ]);
  });

  it("lists by name, narrows by visibility only when asked, and reads an absent field as internal", async () => {
    const { store, fs } = storeFor();
    await createTaskTemplate(store, { name: "Zebra" });
    await createTaskTemplate(store, { name: "Apple", visibility: "public" });
    fs.writeSync("workspace/task-templates/old/object.json", JSON.stringify({ id: "old", name: "Before visibility" }));
    expect((await listTaskTemplates(store)).map((t) => t.name)).toEqual(["Apple", "Before visibility", "Zebra"]);
    expect((await listTaskTemplates(store, { visibility: "public" })).map((t) => t.name)).toEqual(["Apple"]);
    expect((await listTaskTemplates(store, { visibility: "internal" })).map((t) => t.name)).toEqual([
      "Before visibility",
      "Zebra",
    ]);
    expect((await getTaskTemplate(store, "apple"))!.name).toBe("Apple");
    expect(await deleteTaskTemplate(store, "apple")).toBe(true);
    // A tombstoned template is gone from every read, exactly as a task is.
    expect(await getTaskTemplate(store, "apple")).toBeNull();
    expect((await listTaskTemplates(store)).map((t) => t.name)).toEqual(["Before visibility", "Zebra"]);
  });

  it("freezes the snapshot at the version it was filled at, and captures the leaves", async () => {
    const { store } = storeFor();
    await createTaskTemplate(store, { name: "Site survey", sections: FORM.sections });
    const filed = await applyTaskTemplate(store, "site-survey", { address: "12 Rua Alta", notes: "gate code 40" });
    expect(filed.ok).toBe(true);
    if (!filed.ok) return;
    expect(filed.draft).toBe(false);
    expect(filed.task.title).toBe("Site survey");
    expect(filed.task.templateSnapshot).toMatchObject({ id: "site-survey", version: 1, name: "Site survey" });
    expect(filed.task.templateSnapshot!.fields.map((f) => f.value)).toEqual(["12 Rua Alta", "gate code 40"]);
    // An edit to the template afterwards cannot rewrite work already filed.
    await updateTaskTemplate(store, "site-survey", { description: "changed" });
    expect((await getTask(store, filed.task.id))!.templateSnapshot!.version).toBe(1);
    expect(capturedFields(FORM, { address: "x" }).map((f) => f.fieldId)).toEqual(["address", "notes"]);
  });

  it("refuses a template that is not there", async () => {
    const { store } = storeFor();
    expect(await applyTaskTemplate(store, "nope", {})).toMatchObject({ ok: false, error: "no such template: nope" });
  });

  it("SAVES a partial as a draft, names every missing answer, and promotes when the last one lands", async () => {
    const { store } = storeFor();
    await createTaskTemplate(store, { name: "Site survey", sections: FORM.sections });
    const partial = await applyTaskTemplate(store, "site-survey", { notes: "they will call" });
    expect(partial.ok).toBe(true);
    if (!partial.ok) return;
    expect(partial.draft).toBe(true);
    expect(partial.task.status).toBe(TASK_DRAFT_STATUS);
    expect(partial.missing.map((m) => m.label)).toEqual(["Address"]);
    expect((await readActivity(store, "tasks", partial.task.id)).map((l) => l.kind)).toEqual(["created", "draft"]);
    expect(missingRequiredFields(FORM, {})).toEqual(["Address"]);

    // The answers MERGE, and the write that fills the last blank promotes the task by itself.
    const filled = await updateTaskTemplateData(store, partial.task.id, { address: "12 Rua Alta" });
    expect(filled).toMatchObject({ ok: true, draft: false, promoted: true });
    const after = (await getTask(store, partial.task.id))!;
    expect(after.status).toBe("open");
    expect(after.templateSnapshot!.data).toEqual({ notes: "they will call", address: "12 Rua Alta" });
    expect((await readActivity(store, "tasks", partial.task.id)).map((l) => l.kind)).toContain("promoted");
  });

  it("keeps a status the caller asked for by name rather than demoting it to a draft", async () => {
    const { store } = storeFor();
    await createTaskTemplate(store, { name: "Site survey", sections: FORM.sections });
    const filed = await applyTaskTemplate(store, "site-survey", {}, { status: "done", title: "already done" });
    expect(filed).toMatchObject({ ok: true, draft: false });
    if (!filed.ok) return;
    expect(filed.task.status).toBe("done");
    expect(filed.task.title).toBe("already done");
  });

  it("refuses an answer that is WRONG, whole, and writes nothing", async () => {
    const { store } = storeFor();
    await createTaskTemplate(store, {
      name: "Counts",
      sections: [{ id: "s", label: "s", fields: [{ id: "n", label: "How many", type: "number", min: 1, max: 5 }] }],
    });
    const res = await applyTaskTemplate(store, "counts", { n: 900 });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toMatch(/were not accepted/);
    expect(res.invalid).toHaveLength(1);
    expect(await listTasks(store, { status: "all" })).toEqual([]);
  });

  it("refuses to edit answers a task does not have, and says which of the two reasons it is", async () => {
    const { store, fs } = storeFor();
    const plain = await createTask(store, { title: "no form here" });
    expect(await updateTaskTemplateData(store, "nope", {})).toMatchObject({ ok: false, error: "no such task: nope" });
    expect(await updateTaskTemplateData(store, plain.id, {})).toMatchObject({
      ok: false,
      error: expect.stringContaining("was not filed from a template"),
    });
    await createTaskTemplate(store, { name: "Site survey", sections: FORM.sections });
    const filed = await applyTaskTemplate(store, "site-survey", { address: "x" });
    if (!filed.ok) return;
    await fs.remove("workspace/task-templates/site-survey");
    expect(await updateTaskTemplateData(store, filed.task.id, { notes: "y" })).toMatchObject({
      ok: false,
      error: expect.stringContaining("no longer in this workspace"),
    });
  });

  it("refuses an invalid later answer without touching the good ones already stored", async () => {
    const { store } = storeFor();
    await createTaskTemplate(store, {
      name: "Counts",
      sections: [
        { id: "s", label: "s", fields: [{ id: "n", label: "How many", type: "number", min: 1, max: 5, required: true }] },
      ],
    });
    const filed = await applyTaskTemplate(store, "counts", { n: 2 });
    if (!filed.ok) return;
    expect(await updateTaskTemplateData(store, filed.task.id, { n: 900 })).toMatchObject({ ok: false });
    expect((await getTask(store, filed.task.id))!.templateSnapshot!.data).toEqual({ n: 2 });
  });
});

describe("the generic half", () => {
  it("is generic over the kind: another family is a value, not a store", async () => {
    const { store, fs } = storeFor();
    await writeEntity(store, "documents", "d1", { id: "d1", title: "Contract" });
    await appendActivity(store, "documents", "d1", "generated");
    expect(await listEntities(store, "documents")).toEqual([{ id: "d1", title: "Contract" }]);
    expect(fs.paths()).toContain("workspace/documents/d1/activity.jsonl");
    expect(await softDeleteEntity(store, "documents", "d1")).toBe(true);
    expect(await listEntities(store, "documents")).toEqual([]);
  });
});
