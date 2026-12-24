/**
 * `overblast_task` IN THE BROWSER — the parity guard, the tiers, and every sentence a model reads.
 *
 * THE POINT OF THIS FILE is the first test in it: the action union this placement answers must be the
 * engine's, exactly, and handled ∪ refused must cover it with nothing falling through into "Unknown
 * action". That is the engine's own twin guard (`apps/00d/test/local-task-twin.test.ts`) and the reason
 * it exists is the reason it exists here: a skill written for the Mac must run in a browser unchanged,
 * and the day somebody adds a tenth verb over there this test is what says the browser never learned it.
 *
 * Everything else is about what the model is TOLD. A tool that silently did nothing (`structure_task`
 * with no brain behind it) or silently did something unasked (a task assigned to the agent because a
 * field was blank) is a tool whose answers a person cannot trust, so the sentences are asserted as
 * carefully as the writes.
 */
import { describe, expect, it } from "vitest";
import {
  LOCAL_TASK_ACTIONS,
  LOCAL_TASK_REFUSALS,
  TASK_TOOL_ACTIONS,
  assignArg,
  browserClientRef,
  createTask,
  createTaskTemplate,
  fullTools,
  getTask,
  listTasks,
  overblastTaskTool,
  readActivity,
  taskForModel,
  templateForModel,
  updateTask,
  whoDoesIt,
  type AgentEvent,
  type TaskStore,
  type ToolContext,
} from "../src/index.js";
import { MemoryFs } from "./memory-fs.js";

const AGENT = { id: "iag_1", displayName: "Zero" };
const now = (): Date => new Date("2026-09-12T09:00:00.000Z");

function rig(seed: Record<string, string> = {}) {
  const fs = new MemoryFs(seed);
  const events: AgentEvent[] = [];
  const ctx: ToolContext = { fs, sandbox: "workspace", signal: new AbortController().signal, emit: (e) => events.push(e) };
  const store: TaskStore = { fs, workspace: "workspace", now };
  const tool = overblastTaskTool({ agent: () => AGENT, now });
  const call = async (args: Record<string, unknown>): Promise<string> => (await tool.run(args, ctx)).output;
  return { fs, ctx, store, tool, call, events };
}

describe("the parity guard", () => {
  it("answers the ENGINE's action union, and every name is handled or refused by name", () => {
    // The engine's own list, pasted rather than imported — the engine cannot be imported into a browser
    // package, and a copy that drifts is exactly what this assertion is for.
    const ENGINE_UNION = [
      "list",
      "get",
      "create",
      "edit",
      "request_edit",
      "attach_files",
      "list_templates",
      "create_template",
      "quote",
      "structure_task",
    ];
    expect([...TASK_TOOL_ACTIONS].sort()).toEqual([...ENGINE_UNION].sort());
    expect([...LOCAL_TASK_ACTIONS, ...Object.keys(LOCAL_TASK_REFUSALS)].sort()).toEqual([...ENGINE_UNION].sort());
    // And the schema offers exactly those, so a model cannot be shown a verb nothing implements.
    const enumerated = (overblastTaskTool({ agent: () => AGENT }).schema.parameters as {
      properties: { action: { enum: string[] } };
    }).properties.action.enum;
    expect([...enumerated].sort()).toEqual([...ENGINE_UNION].sort());
  });

  it("refuses the two that need a workspace, naming the CAPABILITY and saying nothing happened", async () => {
    const { call, store } = rig();
    const review = await call({ action: "request_edit", task_id: "x" });
    expect(review).toContain("no review queue here");
    expect(review).toContain("nothing was requested");
    expect(review).toContain("use 'edit'");
    const quote = await call({ action: "quote", task_id: "x" });
    expect(quote).toContain("collect payments");
    expect(quote).toContain("Nothing was quoted");
    expect(await listTasks(store, { status: "all" })).toEqual([]);
  });

  it("names every verb it has when it is asked for one it does not", async () => {
    const { call } = rig();
    const answer = await call({ action: "sell_the_company" });
    expect(answer).toContain('Unknown action "sell_the_company"');
    for (const verb of TASK_TOOL_ACTIONS) expect(answer).toContain(verb);
    expect(await call({})).toContain("Unknown action");
  });

  it("is `safe` to read and `confirm` to write — one name, nine acts, the right tier each", () => {
    const { tool, ctx } = rig();
    expect(tool.tier).toBe("confirm");
    for (const action of ["list", "get", "list_templates"]) {
      expect(tool.tierFor!({ action }, ctx), action).toBe("safe");
    }
    for (const action of ["create", "edit", "create_template", "attach_files", "structure_task", "quote"]) {
      expect(tool.tierFor!({ action }, ctx), action).toBe("confirm");
    }
  });

  it("appears only when the host says who the agent is", () => {
    expect(fullTools().map((t) => t.schema.name)).not.toContain("overblast_task");
    expect(fullTools({ tasks: { agent: () => AGENT } }).map((t) => t.schema.name)).toContain("overblast_task");
  });
});

describe("creating", () => {
  it("writes the task into the folders and rings the file bell", async () => {
    const { call, store, events } = rig();
    const answer = await call({ action: "create", title: "Call the supplier", description: "about the crates" });
    const [task] = await listTasks(store);
    expect(task).toMatchObject({ title: "Call the supplier", description: "about the crates", createdBy: "agent" });
    expect(answer).toContain(`Created task ${task.id} (open)`);
    expect(events).toEqual([
      { type: "file_changed", path: `workspace/tasks/${task.id}/object.json`, op: "write" },
    ]);
  });

  it("defaults to the PERSON, and says whose it is either way", async () => {
    const { call, store } = rig();
    expect(await call({ action: "create", title: "Ring the plumber" })).toContain("the person who owns this agent");
    expect(await call({ action: "create", title: "Draft the reply", assign_to: "me" })).toContain("you to do");
    const all = await listTasks(store);
    const mine = all.find((t) => t.title === "Draft the reply")!;
    const theirs = all.find((t) => t.title === "Ring the plumber")!;
    expect(whoDoesIt(mine, AGENT)).toBe("agent");
    expect(mine.assignedTo).toBe("Zero");
    // UNASSIGNED IS THE PERSON'S, and nothing was written into the two fields to say otherwise.
    expect(whoDoesIt(theirs, AGENT)).toBe("human");
    expect(theirs.assignedToId).toBeUndefined();
  });

  it("refuses a word it does not know rather than guessing who should do the work", async () => {
    const { call, store } = rig();
    const answer = await call({ action: "create", title: "x", assign_to: "the intern" });
    expect(answer).toContain("Nothing was created");
    expect(await listTasks(store)).toEqual([]);
    expect(assignArg(undefined)).toBeNull();
    expect(assignArg("  ")).toBeNull();
    expect(assignArg("SELF")).toBe("agent");
    expect(assignArg("Operator")).toBe("human");
    expect(assignArg("someone else")).toBe("bad");
  });

  it("needs something to go on", async () => {
    const { call } = rig();
    expect(await call({ action: "create" })).toContain("at least a title, a description, or a template_id");
  });

  it("says NOTHING WAS INFERRED when it is handed prose and no title", async () => {
    const { call, store } = rig();
    const answer = await call({ action: "create", description: "the guy on Signal wants the pump replaced next Tuesday" });
    expect(answer).toContain("Nothing was inferred from the text");
    expect(answer).toContain("'edit'");
    const [task] = await listTasks(store);
    // The words are kept exactly as they arrived — a title invented here would be an inference nobody
    // can see, and "next Tuesday" is not a date until something parses it.
    expect(task.title).toBe("Untitled task");
    expect(task.description).toContain("next Tuesday");
    expect(task.dateTime).toBeUndefined();
    // With a title of its own there is nothing to warn about.
    expect(await call({ action: "create", title: "Replace the pump", description: "next Tuesday" })).not.toContain(
      "Nothing was inferred",
    );
  });

  it("files a task under a conversation as a localOnly client ref", async () => {
    const { call, store } = rig();
    await call({ action: "create", title: "Their order", conversation_id: "iad_a" });
    const [task] = await listTasks(store);
    expect(task.conversationId).toBe("iad_a");
    expect(task.client).toEqual({ platform: "infinite", handle: "iad_a", threadId: "iad_a", localOnly: true });
    expect(browserClientRef("iad_b").localOnly).toBe(true);
  });
});

describe("reading", () => {
  it("lists the work still to do, with WHO IS MEANT TO DO IT on every row", async () => {
    const { call, store } = rig();
    await createTask(store, { title: "theirs" });
    await createTask(store, { title: "mine", assignedTo: "Zero", assignedToId: "iag_1" });
    await createTask(store, { title: "finished", status: "done" });
    const answer = await call({ action: "list" });
    expect(answer).toContain('"doer":"human"');
    expect(answer).toContain('"doer":"agent"');
    expect(answer).not.toContain("finished");
    expect(await call({ action: "list", status_filter: "all" })).toContain("finished");
    // `limit` is how many rows come back, and the ceiling is the caller's — 200 at the most.
    expect(JSON.parse(await call({ action: "list", limit: 1 }))).toHaveLength(1);
  });

  it("says which kind of empty a listing is", async () => {
    const { call, store } = rig();
    expect(await call({ action: "list" })).toBe("No open tasks in this agent's workspace.");
    expect(await call({ action: "list", status_filter: "blocked" })).toBe("No tasks match.");
    await createTask(store, { title: "x", conversationId: "iad_a" });
    expect(await call({ action: "list", conversation_id: "iad_b" })).toContain("No open tasks");
    expect(await call({ action: "list", contact_id: "c1" })).toContain("No open tasks");
  });

  it("gets one, and leaves the platform half out of what the model reads", async () => {
    const { call, store } = rig();
    const task = await createTask(store, {
      title: "Order",
      description: "two crates",
      priority: "high",
      tags: ["supplier"],
      dateTime: "2026-09-15T09:00:00.000Z",
      endDateTime: "2026-09-15T10:00:00.000Z",
      locationAddress: "12 Rua Alta",
      contactName: "Ada",
      taskPricing: { total: 4000 },
      client: { platform: "infinite", handle: "iad_a" },
      templateSnapshot: { id: "survey", version: 1, name: "Site survey", data: {}, fields: [] },
    });
    // `attachments` is the store's to write (`addAttachment`) and never a caller's, so it goes on after.
    await updateTask(store, task.id, {
      attachments: [
        { id: "f1", filename: "quote.pdf", mimeType: "application/pdf", size: 8, addedAt: "x", addedBy: "agent", path: "files/f1-quote.pdf" },
      ],
    } as never);
    const answer = await call({ action: "get", task_id: task.id });
    expect(answer).toContain('"locationAddress":"12 Rua Alta"');
    expect(answer).toContain('"template":{"id":"survey","name":"Site survey"}');
    expect(answer).toContain('"attachments":[{"id":"f1","filename":"quote.pdf"}]');
    expect(answer).not.toContain("taskPricing");
    expect(await call({ action: "get" })).toContain("task_id is required");
    expect(await call({ action: "get", task_id: "nope" })).toContain("No task nope");
    // The reduction is a pure function, and a plain task carries none of those keys at all.
    expect(Object.keys(taskForModel(await createTask(store, { title: "bare" }), AGENT))).toEqual([
      "id",
      "title",
      "status",
      "doer",
      "createdAt",
    ]);
  });

  it("truncates a very long answer rather than handing a model 200 kB", async () => {
    const { call, store } = rig();
    for (let i = 0; i < 40; i += 1) await createTask(store, { title: `task ${i}`, description: "x".repeat(600) });
    const answer = await call({ action: "list", limit: 200 });
    expect(answer).toContain("…(truncated)");
  });
});

describe("editing", () => {
  it("applies straight away, and logs an assignment as its own line", async () => {
    const { call, store } = rig();
    const task = await createTask(store, { title: "Order" });
    expect(await call({ action: "edit", task_id: task.id, status: "blocked" })).toBe(`Updated task ${task.id}.`);
    expect((await getTask(store, task.id))!.status).toBe("blocked");

    const moved = await call({ action: "edit", task_id: task.id, assign_to: "me" });
    expect(moved).toContain("now for you to do");
    expect((await readActivity(store, "tasks", task.id)).map((l) => l.kind)).toEqual(["created", "edited", "edited", "assigned"]);
    expect((await readActivity(store, "tasks", task.id)).at(-1)!.detail).toBe("to Zero");

    const back = await call({ action: "edit", task_id: task.id, assign_to: "human" });
    expect(back).toContain("now for the person who owns this agent");
    expect((await getTask(store, task.id))!.assignedToId).toBeNull();
  });

  it("refuses without a task_id, for a task that is not there, and for a word it does not know", async () => {
    const { call, store } = rig();
    const task = await createTask(store, { title: "Order" });
    expect(await call({ action: "edit" })).toContain("task_id is required");
    expect(await call({ action: "edit", task_id: "nope", title: "x" })).toContain("No task nope");
    expect(await call({ action: "edit", task_id: task.id, assign_to: "nobody" })).toContain("Nothing was changed");
    expect((await getTask(store, task.id))!.title).toBe("Order");
  });

  it("takes the owner's own name when the host gives one", async () => {
    const fs = new MemoryFs();
    const ctx: ToolContext = { fs, sandbox: "workspace", signal: new AbortController().signal, emit: () => undefined };
    const tool = overblastTaskTool({ agent: () => AGENT, owner: () => "Sam", now });
    await tool.run({ action: "create", title: "Ring the plumber", assign_to: "human" }, ctx);
    const [task] = await listTasks({ fs, workspace: "workspace" });
    expect(task.assignedTo).toBe("Sam");
  });
});

describe("structure_task", () => {
  it("changes nothing, says so first, and hands the job back with the words to work from", async () => {
    const { call, store } = rig();
    const task = await createTask(store, { title: "Pump", description: "replace it next Tuesday at the mill" });
    const answer = await call({ action: "structure_task", task_id: task.id });
    expect(answer.startsWith("Nothing was changed.")).toBe(true);
    expect(answer).toContain("skip_ai_extraction");
    expect(answer).toContain("next Tuesday at the mill");
    expect(answer).toContain("'edit'");
    expect(await getTask(store, task.id)).toEqual(task);
    expect(await call({ action: "structure_task" })).toContain("task_id is required");
    expect(await call({ action: "structure_task", task_id: "nope" })).toContain("No task nope");
  });
});

describe("templates", () => {
  it("lists them with their questions, and points at how to file one", async () => {
    const { call, store } = rig();
    expect(await call({ action: "list_templates" })).toContain("No task templates in this agent's workspace yet");
    await createTaskTemplate(store, {
      name: "Site survey",
      description: "for a new site",
      sections: [
        {
          id: "s",
          label: "The job",
          fields: [
            { id: "address", label: "Address", type: "text", required: true },
            { id: "kind", label: "Kind", type: "options", options: [{ value: "roof", label: "Roof" }] },
          ],
        },
      ],
    });
    const answer = await call({ action: "list_templates" });
    expect(answer).toContain('"id":"site-survey"');
    expect(answer).toContain('"required":true');
    expect(answer).toContain('"options":["roof"]');
    expect(answer).toContain("template_data keyed by the field ids");
    // The reduction leaves the pricing rules a local template does not have out of it.
    expect(templateForModel({ id: "t", name: "T", visibility: "internal", version: 1, sections: [] }).fields).toEqual([]);
    // `advanced`: said to the model as a question it may skip, never on a required one.
    const tucked = templateForModel({
      id: "t", name: "T", visibility: "internal", version: 1,
      sections: [{ id: "s", label: "S", fields: [
        { id: "notes", label: "Notes", type: "textarea", advanced: true },
        { id: "name", label: "Name", type: "text", required: true, advanced: true },
      ] }],
    }).fields as Array<Record<string, unknown>>;
    expect(tucked.map((f) => f.advanced)).toEqual([true, undefined]);
  });

  it("creates one, internal unless the caller said public", async () => {
    const { call, events } = rig();
    expect(await call({ action: "create_template" })).toContain("template_name is required");
    const answer = await call({
      action: "create_template",
      template_name: "Site survey",
      description: "for a new site",
      sections: [{ id: "s", label: "The job", fields: [{ id: "address", label: "Address", type: "text" }] }],
    });
    expect(answer).toContain("Created template \"Site survey\" (id site-survey, v1)");
    expect(answer).toContain("it is not on any platform");
    expect(events[0]).toMatchObject({ path: "workspace/task-templates/site-survey/object.json" });
    const publicOne = await call({ action: "create_template", template_name: "Ask us", visibility: "public" });
    expect(publicOne).toContain("id ask-us");
  });

  it("files a task from a template, and says which state a partial landed in", async () => {
    const { call, store } = rig();
    await createTaskTemplate(store, {
      name: "Site survey",
      sections: [{ id: "s", label: "The job", fields: [{ id: "address", label: "Address", type: "text", required: true }] }],
    });
    const full = await call({
      action: "create",
      template_id: "site-survey",
      template_data: { address: "12 Rua Alta" },
      assign_to: "me",
    });
    expect(full).toContain("from template site-survey (open)");
    expect(full).toContain("you to do");
    expect(full).not.toContain("draft until");

    const partial = await call({ action: "create", template_id: "site-survey", template_data: {} });
    expect(partial).toContain("(draft)");
    expect(partial).toContain("It is a draft until these are answered: Address");
    expect(partial).toContain("the person who owns this agent");

    expect(await call({ action: "create", template_id: "nope", template_data: {} })).toContain("no such template");
  });
});

describe("attach_files", () => {
  it("copies workspace files in, and refuses a URL by naming what to do instead", async () => {
    const { call, store, fs } = rig({ "workspace/files/quote.pdf": "%PDF" });
    const task = await createTask(store, { title: "Order" });
    const answer = await call({
      action: "attach_files",
      task_id: task.id,
      files: [
        { source: "files/quote.pdf", mime_type: "application/pdf" },
        { source: "https://example.com/x.pdf" },
        { source: "files/missing.pdf" },
        {},
      ],
    });
    expect(answer).toContain("Attached 1 file(s)");
    expect(answer).toContain("no workspace to fetch URLs through");
    expect(answer).toContain("no such file");
    expect(answer).toContain("a file with no source path");
    expect((await getTask(store, task.id))!.attachments).toHaveLength(1);
    expect(fs.paths().some((p) => p.includes(`workspace/tasks/${task.id}/files/`))).toBe(true);
  });

  it("refuses without a task, without files, and when nothing at all could be attached", async () => {
    const { call, store } = rig();
    const task = await createTask(store, { title: "Order" });
    expect(await call({ action: "attach_files" })).toContain("task_id is required");
    expect(await call({ action: "attach_files", task_id: "nope", files: [{ source: "a" }] })).toContain("No task nope");
    expect(await call({ action: "attach_files", task_id: task.id })).toBe("No files given.");
    const none = await call({ action: "attach_files", task_id: task.id, files: [{ source: "nope.pdf" }] });
    expect(none).toContain("Nothing was attached.");
    // A filename of the caller's own choosing is honoured.
    const named = await call({ action: "attach_files", task_id: task.id, files: [{ source: "x" }, { source: "y", filename: "z.txt" }] });
    expect(named).toContain("Nothing was attached.");
  });
});

describe("a filesystem that genuinely failed", () => {
  it("is an error result, not a thrown turn", async () => {
    const fs = new MemoryFs();
    fs.readdir = async () => {
      throw new Error("OPFS is gone");
    };
    fs.writeFile = async () => {
      throw new Error("OPFS is gone");
    };
    const ctx: ToolContext = { fs, sandbox: "workspace", signal: new AbortController().signal, emit: () => undefined };
    const result = await overblastTaskTool({ agent: () => AGENT }).run({ action: "create", title: "x" }, ctx);
    expect(result).toMatchObject({ isError: true, output: "OPFS is gone" });
  });
});
