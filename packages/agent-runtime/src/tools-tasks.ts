/**
 * `overblast_task`, IN A BROWSER — the same tool, the same ten action names, a third store behind them.
 *
 * The engine's tool is one tool with one action list, and which store answers is decided by whether the
 * agent has an Overblast workspace behind it; the model is never told there are two
 * (`apps/00d/src/local-task-actions.ts`). This is the THIRD placement of the same name, and the rule
 * does not change: an agent whose skills stop transferring the day it is opened in a browser instead of
 * on a Mac is an agent whose skills were never portable. So the names, the parameters, the action union
 * and the two refusals are the engine's, copied rather than re-imagined, and the store underneath is
 * `tasks-store.ts` over `AgentFs`.
 *
 * SEVEN OF THEM RUN AGAINST THE FOLDERS (`list`, `get`, `create`, `edit`, `attach_files`,
 * `list_templates`, `create_template`) — the engine's whole local set. `structure_task` is the eighth
 * and is answered rather than refused, because it exists ONLY on the local side and what it needs is a
 * model rather than a workspace (see the paragraph below). The last two are refused with the engine's
 * own sentences, which name the CAPABILITY that is missing rather than the product:
 *
 *   · `request_edit` routes somebody ELSE's change through a team's review rule. There is no team and no
 *     review queue in a browser, and quietly applying the change instead would hand the agent authority
 *     it was specifically not given.
 *   · `quote` states a price a client accepts and pays. Both halves need a workspace — a number written
 *     into a local file is not a quote, it is a note.
 *
 * ── WHAT IS HONESTLY DIFFERENT, AND IS SAID OUT LOUD RATHER THAN FAKED ──────────────────────────
 *
 * `structure_task` and `create`'s free-text extraction call a MODEL on the Mac (`local-task-extract.ts`,
 * the agent's own brain, the operator's own spend). Here the tool has no model handle at all — it is
 * built from `fullTools()`, which is a table of tools and not a loop — so the extraction pass is the
 * worker's `skip_ai_extraction` case, permanently: the task lands exactly as it was written. That is
 * stated in `structure_task`'s own answer and in the tool's description, because the alternative is a
 * model being told it structured something when nothing parsed a date. A browser agent that wants
 * "next Tuesday" turned into a date has the whole conversation to do it in — it is the one writing the
 * arguments — and a title it composes itself is a title, not an inference nobody can see.
 *
 * ── THE TIERS ARE THE ENGINE'S ──────────────────────────────────────────────────────────────────
 *
 * A read is `safe`, a write is `confirm` — `tierFor` per call, because one tool name covering nine acts
 * must not ask a person to approve a listing. `write`/`edit`/`remember` are `confirm` for the same
 * reason: they change something that travels in every bundle.
 */
import type { TaskClientRef, TaskObject, TaskTemplateObject } from "@00/shared";
import type { AgentFs } from "@00/agent-fs";

import type { PermissionTier, Tool, ToolContext } from "./api.js";
import { resolveInSandbox } from "./sandbox.js";
import {
  addAttachment,
  applyTaskTemplate,
  appendActivity,
  assignmentPatch,
  createTask,
  createTaskTemplate,
  getTask,
  listTaskTemplates,
  listTasks,
  updateTask,
  whoDoesIt,
  type AgentIdentity,
  type TaskStore,
  type TaskWrite,
} from "./tasks-store.js";

/** The actions the local store answers, spelled as the engine spells them. */
export const LOCAL_TASK_ACTIONS = [
  "list",
  "get",
  "create",
  "edit",
  "attach_files",
  "list_templates",
  "create_template",
  "structure_task",
] as const;

/**
 * The actions that need a workspace, each with the sentence the model gets instead — the engine's own
 * words, because a refusal a person is read out loud should not depend on which host they are on.
 */
export const LOCAL_TASK_REFUSALS: Readonly<Record<string, string>> = {
  request_edit:
    "'request_edit' asks a TEAM to review somebody else's change, and this agent has no Overblast " +
    "workspace — there is no review queue here and no one to notify, so nothing was requested. " +
    "Connect an Overblast workspace to have changes reviewed and the client messaged. If this is your " +
    "operator's own change to make, use 'edit': that applies straight away, here, offline.",
  quote:
    "'quote' states a price a client accepts and pays, and this agent has no Overblast workspace — " +
    "connect one to quote work and collect payments. Nothing was quoted. You can still write the " +
    "number into the task's description with 'edit'; it just isn't a quote anyone can pay.",
};

/** Every name the tool accepts — the union the engine's twin guard pins. */
export const TASK_TOOL_ACTIONS = [...LOCAL_TASK_ACTIONS, ...Object.keys(LOCAL_TASK_REFUSALS)] as const;

/** The actions that only READ. Everything else writes, and writes are `confirm`. */
const READ_ONLY = new Set(["list", "get", "list_templates"]);

/** The parameters this tool reads — the engine's own, narrowed to what a browser store can act on. */
export interface TaskToolParams {
  action?: string;
  task_id?: string;
  title?: string;
  description?: string;
  files?: Array<{ source?: string; filename?: string; mime_type?: string }>;
  date_time?: string;
  end_datetime?: string;
  location_address?: string;
  tags?: string[];
  status?: string;
  assign_to?: string;
  template_id?: string;
  template_data?: Record<string, unknown>;
  status_filter?: string;
  conversation_id?: string;
  contact_id?: string;
  limit?: number;
  template_name?: string;
  sections?: Array<Record<string, unknown>>;
  visibility?: string;
  skip_ai_extraction?: boolean;
}

export interface TaskToolOptions {
  /**
   * WHO THE AGENT IS — `profile.json`'s `id` and `displayName`, which is what `assignedToId` /
   * `assignedTo` carry when a task is the agent's own (`whoDoesIt`). A function rather than a value
   * because the name is edited while the app is open (Settings → Looks) and a tool built at boot with a
   * copy of it would assign work to a name the person has since changed.
   */
  agent: () => AgentIdentity;
  /** The person's own display name, for a task assigned back to them. Absent ⇒ the `operator` marker. */
  owner?: () => string | undefined;
  now?: () => Date;
}

const JSON_OUT_MAX = 12_000;

function short(value: unknown): string {
  const s = JSON.stringify(value);
  return s.length > JSON_OUT_MAX ? `${s.slice(0, JSON_OUT_MAX)}…(truncated)` : s;
}

/**
 * The shape a task is shown to the model in — the engine's `localTaskForModel`, plus the one line this
 * placement adds: WHO IS MEANT TO DO IT.
 *
 * The platform half is left out on purpose: a listing full of `taskPricing: null` teaches the model to
 * ask about pricing it cannot get. `doer` is derived rather than stored, so it can never disagree with
 * the two assignment fields it is derived from.
 */
export function taskForModel(t: TaskObject, agent: AgentIdentity): Record<string, unknown> {
  return {
    id: t.id,
    title: t.title,
    ...(t.description ? { description: t.description } : {}),
    status: t.status ?? "open",
    doer: whoDoesIt(t, agent),
    ...(t.assignedTo ? { assignedTo: t.assignedTo } : {}),
    ...(t.priority && t.priority !== "normal" ? { priority: t.priority } : {}),
    ...(t.tags?.length ? { tags: t.tags } : {}),
    ...(t.dateTime ? { dateTime: t.dateTime } : {}),
    ...(t.endDateTime ? { endDateTime: t.endDateTime } : {}),
    ...(t.locationAddress ? { locationAddress: t.locationAddress } : {}),
    ...(t.client ? { client: t.client } : {}),
    ...(t.contactName ? { contactName: t.contactName } : {}),
    ...(t.attachments?.length
      ? { attachments: t.attachments.map((f) => ({ id: f.id, filename: f.filename })) }
      : {}),
    ...(t.templateSnapshot ? { template: { id: t.templateSnapshot.id, name: t.templateSnapshot.name } } : {}),
    createdAt: t.createdAt,
  };
}

/** The same reduction for a template: the model needs the questions, not pricing rules nothing here has. */
export function templateForModel(t: TaskTemplateObject): Record<string, unknown> {
  return {
    id: t.id,
    name: t.name,
    ...(t.description ? { description: t.description } : {}),
    visibility: t.visibility,
    version: t.version,
    fields: (t.sections ?? []).flatMap((s) =>
      (s.fields ?? []).map((f) => ({
        id: f.id,
        label: f.label,
        type: f.type,
        ...(f.required ? { required: true } : {}),
        // Tucked under More options on the forms: a question the model may skip unless it comes up.
        ...(f.advanced === true && !f.required ? { advanced: true } : {}),
        ...(f.options?.length ? { options: f.options.map((o) => o.value) } : {}),
      })),
    ),
  };
}

/**
 * `assign_to` — the one parameter this placement adds, and it is the ask's own question ("some tasks are
 * for the HUMAN to do, not the agent").
 *
 * Three words: `me` / `agent` / `human`. `me` is the agent saying "I'll do it" — it is the word a model
 * writing in the first person reaches for, and the ambiguity is worth naming: to the MODEL, "me" is the
 * agent. `human` and `you` both mean the person. Anything else is refused rather than guessed, because a
 * typo that silently assigned work to nobody is the failure this parameter exists to prevent.
 */
export function assignArg(value: string | undefined): "agent" | "human" | null | "bad" {
  if (value === undefined) return null;
  const word = value.trim().toLowerCase();
  if (!word) return null;
  if (word === "me" || word === "agent" || word === "self") return "agent";
  if (word === "human" || word === "you" || word === "owner" || word === "operator" || word === "person") {
    return "human";
  }
  return "bad";
}

/** The writable fields, read off the tool's params. */
function fieldsFrom(params: TaskToolParams, opts: TaskToolOptions): TaskWrite {
  const doer = assignArg(params.assign_to);
  return {
    title: params.title,
    description: params.description,
    dateTime: params.date_time,
    endDateTime: params.end_datetime,
    locationAddress: params.location_address,
    ...(params.tags?.length ? { tags: params.tags } : {}),
    status: params.status,
    ...(params.contact_id ? { contactId: params.contact_id } : {}),
    ...(params.conversation_id ? { conversationId: params.conversation_id } : {}),
    ...(doer === "agent" || doer === "human"
      ? assignmentPatch(doer, opts.agent(), { displayName: opts.owner?.() })
      : {}),
  };
}

/** The client ref a task written in this browser carries, when the agent named a conversation. */
export function browserClientRef(conversationId: string): TaskClientRef {
  // `localOnly`, always: a conversation this browser knows is a visitor's device or a thread of its
  // own, and no workspace channel can reach either. Recording that plainly is what stops a later sync
  // reading a handle off a local task and treating it as a contact it may message or bill.
  return { platform: "infinite", handle: conversationId, threadId: conversationId, localOnly: true };
}

function storeFor(ctx: ToolContext, opts: TaskToolOptions): TaskStore {
  return { fs: ctx.fs as AgentFs, workspace: ctx.sandbox, ...(opts.now ? { now: opts.now } : {}) };
}

/** The doorbell the app's panes listen on: a task folder moved, so re-read the list. */
function ring(ctx: ToolContext, store: TaskStore, kind: "tasks" | "task-templates", id: string): void {
  ctx.emit({ type: "file_changed", path: `${resolveInSandbox(store.workspace, `${kind}/${id}`)}/object.json`, op: "write" });
}

/**
 * Run one action against the browser store and return the text the model sees.
 *
 * Never throws for a caller's mistake — every refusal is a sentence. The tool's own wrapper is the
 * backstop for a filesystem that genuinely failed.
 */
export async function runTaskAction(
  ctx: ToolContext,
  params: TaskToolParams,
  opts: TaskToolOptions,
): Promise<string> {
  const refusal = LOCAL_TASK_REFUSALS[String(params.action)];
  if (refusal) return refusal;
  const store = storeFor(ctx, opts);
  const agent = opts.agent();

  switch (params.action) {
    case "list_templates": {
      const templates = await listTaskTemplates(store);
      if (!templates.length) {
        return (
          "No task templates in this agent's workspace yet. Create one with 'create_template' — give it " +
          "a template_name and the sections/fields it should ask for. There is no workspace behind this " +
          "agent, so templates live in its own folders and work offline."
        );
      }
      return (
        `${short(templates.map(templateForModel))}\n\nTo use one: 'create' with template_id=<id> and ` +
        `template_data keyed by the field ids above.`
      );
    }

    case "create_template": {
      const name = params.template_name?.trim();
      if (!name) return "template_name is required for 'create_template'.";
      // `internal` unless the caller SAID `public`, exactly as the platform defaults — even though
      // nothing here is reachable from the internet. The field travels with the template, and one that
      // synced up as `public` because a local default was lax would publish a form nobody meant to.
      const visibility = params.visibility === "public" ? "public" : "internal";
      const template = await createTaskTemplate(
        store,
        {
          name,
          ...(params.description ? { description: params.description } : {}),
          sections: (params.sections ?? []) as never,
          visibility,
        },
        { createdBy: "agent" },
      );
      ring(ctx, store, "task-templates", template.id);
      return (
        `Created template "${template.name}" (id ${template.id}, v${template.version}) in this agent's ` +
        `own workspace — it is not on any platform, and it works with no connection. To file a task ` +
        `from it: 'create' with template_id=${template.id} and template_data keyed by its field ids.`
      );
    }

    case "list": {
      const want = Math.min(Math.max(1, params.limit ?? 25), 200);
      const tasks = await listTasks(store, {
        // Not `?? "open"`: an omitted status means the store's own default listing — everything still to
        // do, whatever word its writer used for it.
        ...(params.status_filter ? { status: params.status_filter } : {}),
        limit: want,
        ...(params.contact_id ? { contactId: params.contact_id } : {}),
        ...(params.conversation_id ? { conversationId: params.conversation_id } : {}),
      });
      if (!tasks.length) {
        return params.status_filter && params.status_filter !== "open"
          ? "No tasks match."
          : "No open tasks in this agent's workspace.";
      }
      return short(tasks.map((t) => taskForModel(t, agent)));
    }

    case "get": {
      if (!params.task_id) return "task_id is required for 'get'.";
      const task = await getTask(store, params.task_id);
      if (!task) return `No task ${params.task_id} in this agent's workspace.`;
      return short(taskForModel(task, agent));
    }

    case "create": {
      if (!params.title && !params.description && !params.template_id) {
        return "A task needs at least a title, a description, or a template_id.";
      }
      const doer = assignArg(params.assign_to);
      if (doer === "bad") {
        return `assign_to is 'me' (you, the agent) or 'human' (the person who owns this agent) — not ${JSON.stringify(params.assign_to)}. Nothing was created.`;
      }
      const write = fieldsFrom(params, opts);
      if (params.conversation_id) write.client = browserClientRef(params.conversation_id);

      if (params.template_id) {
        const res = await applyTaskTemplate(store, params.template_id, params.template_data ?? {}, write, {
          createdBy: "agent",
        });
        if (!res.ok) return res.error;
        ring(ctx, store, "tasks", res.task.id);
        // A partial fill lands a DRAFT rather than being refused, so the answer has to say which state
        // it landed in — otherwise the operator reads "Created" and assumes it is live work.
        return (
          `Created task ${res.task.id} from template ${params.template_id} (${res.task.status}), for ` +
          `${whoDoesIt(res.task, agent) === "agent" ? "you to do" : "the person who owns this agent"}.` +
          (res.missing.length
            ? ` It is a draft until these are answered: ${res.missing.map((m) => m.label).join(", ")}. ` +
              `Edit it with the answers and it becomes open by itself.`
            : "")
        );
      }
      const task = await createTask(store, write, { createdBy: "agent" });
      ring(ctx, store, "tasks", task.id);
      return (
        `Created task ${task.id} (${task.status}) in this agent's own workspace, for ` +
        `${whoDoesIt(task, agent) === "agent" ? "you to do" : "the person who owns this agent"}.` +
        // The skip rule, said rather than hidden — see the header.
        (!params.title && params.description && !params.date_time
          ? ` Nothing was inferred from the text: this host has no model behind the tool, so the title ` +
            `and the date are exactly what you sent. If "${task.title}" is not the title you meant, or a ` +
            `date was mentioned in the description, fix both with 'edit'.`
          : "")
      );
    }

    /**
     * `structure_task` — on the Mac this re-reads a task's own prose on the agent's own model and fills
     * the fields it can. There is no model behind a tool table, so what it does here is say so and name
     * the road that works: the agent is already reading the task, and 'edit' is how what it works out
     * gets written down. Nothing is changed, which is why the sentence says that first.
     */
    case "structure_task": {
      if (!params.task_id) return "task_id is required for 'structure_task'.";
      const existing = await getTask(store, params.task_id);
      if (!existing) return `No task ${params.task_id} in this agent's workspace.`;
      return (
        `Nothing was changed. On a Mac this action re-reads the task on the agent's own model and fills ` +
        `the fields it can; in this browser the tool has no model behind it, so there is no extraction ` +
        `pass to run — the same result as the worker's skip_ai_extraction. Do it yourself instead: the ` +
        `task reads "${existing.title}"${existing.description ? ` — ${existing.description.slice(0, 400)}` : ""}. ` +
        `Work out the title, the date (date_time, ISO-8601) and the place from that and write them with ` +
        `'edit'; that is the same result, and the person can see how you got there.`
      );
    }

    case "edit": {
      if (!params.task_id) return "task_id is required for 'edit'.";
      const doer = assignArg(params.assign_to);
      if (doer === "bad") {
        return `assign_to is 'me' (you, the agent) or 'human' (the person who owns this agent) — not ${JSON.stringify(params.assign_to)}. Nothing was changed.`;
      }
      const task = await updateTask(store, params.task_id, fieldsFrom(params, opts));
      if (!task) return `No task ${params.task_id} in this agent's workspace.`;
      ring(ctx, store, "tasks", task.id);
      if (doer) {
        await appendActivity(
          store,
          "tasks",
          task.id,
          "assigned",
          doer === "agent" ? `to ${agent.displayName}` : "to the person who owns this agent",
        );
      }
      return (
        `Updated task ${params.task_id}.` +
        (doer ? ` It is now for ${doer === "agent" ? "you to do" : "the person who owns this agent"}.` : "")
      );
    }

    case "attach_files": {
      if (!params.task_id) return "task_id is required for 'attach_files'.";
      if (!(await getTask(store, params.task_id))) {
        return `No task ${params.task_id} in this agent's workspace.`;
      }
      const files = params.files ?? [];
      if (!files.length) return "No files given.";
      const attached: string[] = [];
      const refused: string[] = [];
      for (const f of files.slice(0, 10)) {
        const source = typeof f.source === "string" ? f.source : "";
        if (!source) {
          refused.push("a file with no source path");
          continue;
        }
        if (/^https?:/i.test(source)) {
          // The platform fetches a URL on the agent's behalf. Nothing here does, and downloading it
          // silently would be this tool quietly acquiring network reach it was never given.
          refused.push(
            `${source}: this agent has no workspace to fetch URLs through — save the file into the workspace first, then attach the path.`,
          );
          continue;
        }
        const res = await addAttachment(store, "tasks", params.task_id, {
          sourcePath: source,
          ...(f.filename ? { filename: f.filename } : {}),
          ...(f.mime_type ? { mimeType: f.mime_type } : {}),
          addedBy: "agent",
        });
        if (res.ok) attached.push(res.ref.filename);
        else refused.push(`${source}: ${res.error}`);
      }
      if (!attached.length) return `Nothing was attached.\n${refused.join("\n")}`;
      ring(ctx, store, "tasks", params.task_id);
      return (
        `Attached ${attached.length} file(s) to task ${params.task_id}: ${attached.join(", ")}.` +
        (refused.length ? `\nNot attached:\n${refused.join("\n")}` : "")
      );
    }

    default:
      return (
        `Unknown action ${JSON.stringify(String(params.action ?? ""))}. This tool does: ` +
        `${TASK_TOOL_ACTIONS.join(", ")}.`
      );
  }
}

/**
 * The tool, as the runtime registers it.
 *
 * The description is the engine's sentence about what the tool IS, plus the two things that are true
 * only here: where the tasks live (this agent's own folders, no account) and that nothing is inferred
 * from prose. A model that is told the truth about extraction writes the date into `date_time` itself;
 * one that is not writes prose and believes a parser read it.
 */
export function overblastTaskTool(opts: TaskToolOptions): Tool {
  return {
    tier: "confirm",
    tierFor(args: Record<string, unknown>): PermissionTier {
      return READ_ONLY.has(String(args.action)) ? "safe" : "confirm";
    },
    schema: {
      name: "overblast_task",
      description:
        "Tasks — the person's own work, and anything a visitor asked them for. Stored in this agent's " +
        "own folders (workspace/tasks/), in the same document an Overblast workspace and the 00 Mac app " +
        "store, so a task written here is readable anywhere this agent goes. Actions: list, get, create, " +
        "edit, attach_files, list_templates, create_template, structure_task. SOME TASKS ARE FOR THE " +
        "PERSON, NOT FOR YOU: assign_to='me' means you do it, assign_to='human' means they do, and a " +
        "task with no assignment is theirs. Nothing here reads prose for you — no date or title is " +
        "inferred from a description on this host, so send date_time yourself (ISO-8601) when a date was " +
        "mentioned.",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: [...TASK_TOOL_ACTIONS],
            description: "What to do. 'request_edit' and 'quote' need an Overblast workspace and are refused here.",
          },
          task_id: { type: "string", description: "The task, for get / edit / attach_files / structure_task." },
          title: { type: "string", description: "The task's title — a few words naming the work." },
          description: { type: "string", description: "What the work is, in full." },
          assign_to: {
            type: "string",
            enum: ["me", "human"],
            description: "'me' = you, the agent, do it. 'human' = the person who owns this agent does it. Absent leaves it as it is; a new task with neither is the person's.",
          },
          date_time: { type: "string", description: "ISO-8601 start / due date. Work it out yourself — nothing parses prose here." },
          end_datetime: { type: "string", description: "ISO-8601 end." },
          location_address: { type: "string", description: "Where." },
          tags: { type: "array", items: { type: "string" }, description: "Labels a person filters by." },
          status: { type: "string", description: "open, done, blocked — whatever word the person uses." },
          files: {
            type: "array",
            description: "For attach_files: files already in the workspace. A URL is refused — save it first.",
            items: {
              type: "object",
              properties: {
                source: { type: "string", description: "Workspace path, relative to the workspace folder." },
                filename: { type: "string" },
                mime_type: { type: "string" },
              },
              required: ["source"],
            },
          },
          template_id: { type: "string", description: "File the task from this form." },
          template_data: { type: "object", description: "The form's answers, keyed by field id." },
          template_name: { type: "string", description: "For create_template: the form's name." },
          sections: { type: "array", items: { type: "object" }, description: "For create_template: its sections and fields." },
          visibility: { type: "string", enum: ["internal", "public"], description: "A template is internal unless you say public." },
          status_filter: { type: "string", description: "For list: a status word, or 'all' to include finished work." },
          conversation_id: { type: "string", description: "The conversation this task belongs to." },
          contact_id: { type: "string" },
          limit: { type: "number", description: "For list: how many, up to 200." },
          skip_ai_extraction: { type: "boolean", description: "Accepted for compatibility with the Mac; nothing is extracted here either way." },
        },
        required: ["action"],
      },
    },
    async run(args, ctx) {
      try {
        return { output: await runTaskAction(ctx, args as TaskToolParams, opts) };
      } catch (err) {
        return { output: err instanceof Error ? err.message : String(err), isError: true };
      }
    },
  };
}
