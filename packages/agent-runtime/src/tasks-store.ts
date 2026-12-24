/**
 * ENTITIES IN THE BROWSER AGENT'S WORKSPACE — the same folders the Mac engine writes, over `AgentFs`.
 *
 *   workspace/tasks/{uuid}/object.json            the entity, in the WORKER's own field names
 *   workspace/tasks/{uuid}/files/{fileId}-{name}  its attachments
 *   workspace/tasks/{uuid}/activity.jsonl         append-only local activity
 *   workspace/task-templates/{slug}/object.json   a template, same contract
 *
 * WHY IT IS WORTH COPYING RATHER THAN INVENTING. A task written here is `@00/shared`'s `TaskObject` —
 * the document the Overblast worker stores as `computers/{cid}/tasks/{taskId}/object.json` and the one
 * the Mac engine writes into an agent's own workspace. So an agent that walks from this browser onto a
 * Mac (a `.00agent` bundle carries `workspace/`) arrives with tasks the engine's own store, routes and
 * panel read with nothing to convert, and the day these sync it is a copy plus a conflict rule rather
 * than a migration. The three properties the folder shape buys are the engine's, word for word:
 *
 *  1. AN ENTITY IS COPYABLE. Every reference inside `object.json` is RELATIVE (`files/{id}-{name}`).
 *  2. AN ENTITY IS GREPPABLE — by a person in the Files pane, and by the agent's own `read`/`grep`.
 *  3. ADDING A FAMILY LATER IS A NEW VALUE OF `kind`, NOT A NEW STORE. Everything below is generic
 *     over the kind for exactly that reason; `documents` and the two group families are declared here
 *     and unwritten, which is what makes them one more value rather than one more module.
 *
 * ── DELETES ARE TOMBSTONES ──────────────────────────────────────────────────────────────────────
 *
 * `deletedAt` goes into `object.json` and the folder STAYS, exactly as in the engine: a removed folder
 * and a folder that has not synced yet are indistinguishable, so a `remove()` here would mean that the
 * day these entities sync, every local delete reads as "never arrived" and comes back.
 *
 * ── WHAT IS DIFFERENT FROM THE ENGINE, AND WHY ──────────────────────────────────────────────────
 *
 *  · EVERY CALL IS ASYNC. `AgentFs` is OPFS underneath and there is no synchronous read of it.
 *  · NO mtime CACHE. The engine caches the parse keyed on `object.json`'s mtime because it answers
 *    HTTP routes at a Mac's request rate; this store answers a pane and a tool, an OPFS read is a
 *    structured-clone away rather than a syscall, and a cache is a second truth to invalidate. The
 *    folder tree is still the index — there is no `index.json` here either.
 *  · CONTAINMENT IS `resolveInSandbox`, not `resolveInWorkspace` + a realpath. There are no symlinks
 *    in OPFS, so the lexical guard IS the guard; the one rule kept identically is that an id which is
 *    not a plain segment is REFUSED, never sanitised — a sanitiser that turned `../x` into `x` would
 *    let two different ids address one folder.
 *  · NO `emitStatus`. A host that wants to know a task moved listens for the `file_changed` event the
 *    tool emits, which is the doorbell this app already has for the file tree.
 */
import type { AgentFs } from "@00/agent-fs";
import type {
  TaskFileRef,
  TaskObject,
  TaskTemplateObject,
  TaskTemplateFieldAudience,
  TemplateValidationError,
} from "@00/shared";
import {
  capturedTemplateFields,
  mergeTemplateData,
  splitTemplateErrors,
  validateTemplateSubmission,
} from "@00/shared";

import { resolveInSandbox } from "./sandbox.js";

/**
 * The entity families this store knows, spelled exactly as the engine's `EntityKind` spells them —
 * they are folder names, and a folder name that differed would be a folder the engine could not read.
 * Only `tasks` and `task-templates` are written this round; the rest are declared so that adding one
 * is a value here and a verb pair, not a second store (see the header).
 */
export type EntityKind =
  | "tasks"
  | "task-templates"
  | "documents"
  | "document-templates"
  | "email-templates"
  | "member-groups"
  | "comms-groups";

/** One line of an entity's `activity.jsonl`. Local facts only, and read by people, never switched on. */
export interface EntityActivity {
  /** ISO-8601. */
  at: string;
  /** A short verb: `created`, `edited`, `assigned`, `done`, `deleted`… Free-form on purpose. */
  kind: string;
  detail?: string;
}

const OBJECT_FILE = "object.json";
const ACTIVITY_FILE = "activity.jsonl";
const FILES_DIR = "files";

/** One attachment's ceiling, the engine's `ENTITY_FILE_MAX_BYTES` so a file that fits there fits here. */
export const ENTITY_FILE_MAX_BYTES = 25 * 1024 * 1024;

/** The status a template-backed task takes while its required answers are not all in yet. */
export const TASK_DRAFT_STATUS = "draft";

/**
 * Where the entities live, and who is writing. One object rather than five arguments, because every
 * function here takes all of it and a positional list is where `agentId` and `workspace` get swapped.
 */
export interface TaskStore {
  fs: AgentFs;
  /** The sandbox root the folders hang under — `workspace` everywhere but a test. */
  workspace: string;
  /** For a test: what `new Date()` would have said. */
  now?: () => Date;
}

function stamp(store: TaskStore): string {
  return (store.now?.() ?? new Date()).toISOString();
}

// ── Ids and names ───────────────────────────────────────────────────────────────────────────────

/**
 * A usable entity id, or not. The engine's regex, character for character.
 *
 * REFUSED, NOT REPAIRED — see the header. It must also survive being a folder name in OPFS and being
 * a path segment in a URL, which is what makes the shape this narrow.
 */
export function entityIdOk(id: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id) && !id.includes("..");
}

/**
 * A fresh client-minted id.
 *
 * A UUID because the sync phase must never renumber anything: an id minted offline in this browser has
 * to be the id the platform stores, or "sync" means "migrate". `crypto.randomUUID` needs a secure
 * context, which `/app` is and a plain-http test page is not, so the fallback derives one from
 * `getRandomValues` rather than leaving an agent with no ids at all.
 */
export function newEntityId(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();
  const bytes = c.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * A template's folder name — a slug of its title, not a UUID, because a template is the one entity a
 * PERSON picks by name and `task-templates/8f3c…/` is a folder nobody can navigate. A collision gets a
 * numeric suffix rather than overwriting the template already there.
 */
export async function slugForTemplate(store: TaskStore, name: string): Promise<string> {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "template";
  let candidate = base;
  for (let n = 2; await entityExists(store, "task-templates", candidate); n += 1) {
    candidate = `${base}-${n}`;
    if (n > 999) return `${base}-${newEntityId().slice(0, 8)}`;
  }
  return candidate;
}

/** Strip a filename down to something safe to sit in a folder. Unlike an id this IS repaired: the name
 *  is a label, and the `{fileId}-` in front of it is what makes the path unique. */
export function sanitizeEntityFilename(name: string): string {
  const cleaned = name
    .replace(/[/\\?%*:|"<> -]/g, "-")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 120);
  return cleaned || "file";
}

// ── Paths, all of them contained ────────────────────────────────────────────────────────────────

/** The kind's folder: `workspace/tasks`. */
export function kindDir(store: TaskStore, kind: EntityKind): string {
  return resolveInSandbox(store.workspace, kind);
}

/** One entity's folder, or null for an id this store will not address. */
export function entityDir(store: TaskStore, kind: EntityKind, id: string): string | null {
  if (!entityIdOk(id)) return null;
  return resolveInSandbox(store.workspace, `${kind}/${id}`);
}

async function isFile(store: TaskStore, path: string): Promise<boolean> {
  return (await store.fs.stat(path))?.kind === "file";
}

/** True when the entity's folder holds an object. A tombstoned entity still exists. */
export async function entityExists(store: TaskStore, kind: EntityKind, id: string): Promise<boolean> {
  const dir = entityDir(store, kind, id);
  return dir ? await isFile(store, `${dir}/${OBJECT_FILE}`) : false;
}

// ── Generic CRUD ────────────────────────────────────────────────────────────────────────────────

/**
 * Read one entity's `object.json`, or null when there is none — or when it will not parse.
 *
 * NEVER THROWS, as in the engine: a corrupt object answers `null`, the same answer as a missing one,
 * because both mean "this store cannot tell you" and neither is worth failing a listing over.
 */
export async function readEntity<T>(store: TaskStore, kind: EntityKind, id: string): Promise<T | null> {
  const dir = entityDir(store, kind, id);
  if (!dir) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(await store.fs.readText(`${dir}/${OBJECT_FILE}`));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  return parsed as T;
}

/** Write one entity's `object.json` whole, pretty-printed — a person opens these in the Files pane. */
export async function writeEntity(
  store: TaskStore,
  kind: EntityKind,
  id: string,
  object: unknown,
): Promise<void> {
  const dir = entityDir(store, kind, id);
  if (!dir) throw new Error(`entity id escapes the workspace: ${JSON.stringify(id)}`);
  await store.fs.mkdir(dir);
  await store.fs.writeFile(`${dir}/${OBJECT_FILE}`, `${JSON.stringify(object, null, 2)}\n`);
}

/**
 * Merge a partial change into an existing object. A key whose incoming value is `undefined` is DROPPED
 * rather than written, so a caller can hand over a wide record of mostly-unset fields without stomping
 * everything it did not mean to touch; an explicit `null` still clears. Null when there is no entity.
 */
export async function patchEntity<T extends object>(
  store: TaskStore,
  kind: EntityKind,
  id: string,
  patch: Record<string, unknown>,
): Promise<T | null> {
  const base = await readEntity<Record<string, unknown>>(store, kind, id);
  if (!base) return null;
  const merged: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) merged[k] = v;
  }
  await writeEntity(store, kind, id, merged);
  return merged as T;
}

/** Every entity of one kind. Tombstones are excluded unless asked for — a caller that wants the
 *  deleted ones is a sync or a vacuum, and has to say so. */
export async function listEntities<T extends { deletedAt?: string | null }>(
  store: TaskStore,
  kind: EntityKind,
  opts?: { includeDeleted?: boolean },
): Promise<T[]> {
  let names: string[];
  try {
    names = (await store.fs.readdir(kindDir(store, kind))).filter((e) => e.kind === "dir").map((e) => e.name);
  } catch {
    return []; // the folder is made on first write — its absence is an empty list, not an error
  }
  const out: T[] = [];
  for (const name of names) {
    if (!entityIdOk(name)) continue; // a stray folder is not an entity; skipped, never repaired
    const obj = await readEntity<T>(store, kind, name);
    if (!obj) continue; // one unreadable folder must not fail the whole listing
    if (!opts?.includeDeleted && obj.deletedAt) continue;
    out.push(obj);
  }
  return out;
}

/** Tombstone an entity — the folder and every byte in it survive. False when there was nothing to do. */
export async function softDeleteEntity(store: TaskStore, kind: EntityKind, id: string): Promise<boolean> {
  const obj = await readEntity<{ deletedAt?: string | null }>(store, kind, id);
  if (!obj || obj.deletedAt) return false;
  const at = stamp(store);
  await patchEntity(store, kind, id, { deletedAt: at, updatedAt: at });
  await appendActivity(store, kind, id, "deleted");
  return true;
}

/** The tombstone's other half — what makes an archive honest rather than a room with no way out.
 *  `deletedAt: null` rather than a deleted key: the platform's own spelling, which the sync replicates. */
export async function restoreEntity(store: TaskStore, kind: EntityKind, id: string): Promise<boolean> {
  const obj = await readEntity<{ deletedAt?: string | null }>(store, kind, id);
  if (!obj || !obj.deletedAt) return false;
  await patchEntity(store, kind, id, { deletedAt: null, updatedAt: stamp(store) });
  await appendActivity(store, kind, id, "restored");
  return true;
}

// ── Attachments ─────────────────────────────────────────────────────────────────────────────────

/**
 * Copy a file that is already in the workspace into an entity's folder, and return its ref.
 *
 * `sourcePath` is sandbox-relative and goes through the same guard as every other model-written path.
 * COPIED, never moved: the agent's own file stays where it wrote it. The ref's `path` is RELATIVE,
 * which is what keeps the folder self-contained — see property 1 in the header.
 *
 * There is deliberately no `bytes` door and no URL door. The engine's has one because its routes carry
 * uploads; here a file arrives by being written into the workspace first, and fetching a URL would be
 * this store quietly acquiring network reach it was never given.
 */
export async function addAttachment(
  store: TaskStore,
  kind: EntityKind,
  id: string,
  input: { sourcePath: string; filename?: string; mimeType?: string; addedBy?: string },
): Promise<{ ok: true; ref: TaskFileRef } | { ok: false; error: string }> {
  const dir = entityDir(store, kind, id);
  if (!dir) return { ok: false, error: "that id is not one this workspace can address" };
  if (!(await isFile(store, `${dir}/${OBJECT_FILE}`))) return { ok: false, error: "no such entity" };

  let src: string;
  try {
    src = resolveInSandbox(store.workspace, input.sourcePath);
  } catch {
    return { ok: false, error: `that path is outside the workspace: ${input.sourcePath}` };
  }
  const stat = await store.fs.stat(src);
  if (!stat) return { ok: false, error: `no such file: ${input.sourcePath}` };
  if (stat.kind !== "file") return { ok: false, error: `not a file: ${input.sourcePath}` };
  if (stat.size > ENTITY_FILE_MAX_BYTES) {
    return {
      ok: false,
      error: `${input.sourcePath} is larger than the ${ENTITY_FILE_MAX_BYTES / (1024 * 1024)} MB limit`,
    };
  }
  const bytes = await store.fs.readFile(src);

  const fileId = newEntityId().replace(/-/g, "").slice(0, 16);
  const filename = sanitizeEntityFilename(input.filename ?? input.sourcePath.split("/").pop() ?? "file");
  const rel = `${FILES_DIR}/${fileId}-${filename}`;
  await store.fs.mkdir(`${dir}/${FILES_DIR}`);
  await store.fs.writeFile(`${dir}/${rel}`, bytes);

  const at = stamp(store);
  const ref: TaskFileRef = {
    id: fileId,
    filename,
    mimeType: input.mimeType ?? "application/octet-stream",
    size: bytes.byteLength,
    addedAt: at,
    addedBy: input.addedBy ?? "local",
    path: rel,
  };
  const obj = await readEntity<{ attachments?: TaskFileRef[] }>(store, kind, id);
  await patchEntity(store, kind, id, { attachments: [...(obj?.attachments ?? []), ref], updatedAt: at });
  await appendActivity(store, kind, id, "file_added", ref.filename);
  return { ok: true, ref };
}

// ── Activity ────────────────────────────────────────────────────────────────────────────────────

/**
 * Append one line to the entity's `activity.jsonl`.
 *
 * JSONL and append-only because that is the one write shape that cannot lose the lines already there:
 * a read-modify-write of a JSON array loses every entry written between the read and the write, and
 * this log is written from a tool, a pane and a drain that can easily overlap. `AgentFs` has no append,
 * so this is read-then-write — which narrows the race rather than closing it, and is the honest cost of
 * the frozen filesystem contract. Best-effort: a log that fails must never take down the write it was
 * describing.
 */
export async function appendActivity(
  store: TaskStore,
  kind: EntityKind,
  id: string,
  activityKind: string,
  detail?: string,
): Promise<void> {
  const dir = entityDir(store, kind, id);
  if (!dir) return;
  const line: EntityActivity = {
    at: stamp(store),
    kind: activityKind,
    ...(detail ? { detail } : {}),
  };
  try {
    const path = `${dir}/${ACTIVITY_FILE}`;
    const existing = (await store.fs.stat(path)) ? await store.fs.readText(path) : "";
    await store.fs.writeFile(path, `${existing}${JSON.stringify(line)}\n`);
  } catch {
    // best-effort by design — see above
  }
}

/** The entity's activity, oldest first, capped at the last `limit` lines. An unparseable line is
 *  skipped: one bad append must not hide the history around it. */
export async function readActivity(
  store: TaskStore,
  kind: EntityKind,
  id: string,
  limit = 200,
): Promise<EntityActivity[]> {
  const dir = entityDir(store, kind, id);
  if (!dir) return [];
  let raw: string;
  try {
    raw = await store.fs.readText(`${dir}/${ACTIVITY_FILE}`);
  } catch {
    return [];
  }
  const out: EntityActivity[] = [];
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line) as EntityActivity;
      if (parsed && typeof parsed.at === "string" && typeof parsed.kind === "string") out.push(parsed);
    } catch {
      // skipped
    }
  }
  return out.slice(-Math.max(1, limit));
}

// ── Tasks ───────────────────────────────────────────────────────────────────────────────────────

/**
 * THE ONE FIELD THIS SIDE ADDS, and why it is an addition rather than a rename.
 *
 * `sourceMessageId` is the inbox `mid` a task was filed from — the id of the message a visitor sent
 * through the panel on the owner's website. There is nowhere on `TaskObject` to put it: the worker has
 * this exact name, on `TaskFileRef`, for the same question about a FILE, so the spelling is borrowed
 * rather than invented and no reader has to learn a second word for "which message was this".
 *
 */
export interface BrowserTaskFields {
  sourceMessageId?: string;
}

/** What a caller may set on a task. Everything else on `TaskObject` is either derived here (`id`,
 *  `createdAt`) or belongs to the platform half and is only ever CARRIED, never authored. */
export type TaskWrite = Partial<
  Omit<TaskObject, "id" | "createdAt" | "updatedAt" | "deletedAt" | "attachments">
> &
  BrowserTaskFields;

/**
 * Create a task. The id is minted here and returned — a caller never supplies one.
 *
 * THE DEFAULTS ARE THE ENGINE'S, field for field (`entity-store.ts::createTask`): an untitled task is
 * `"Untitled task"`, the status is `open`, the priority is `normal`, `tags` is an array and never
 * absent, `attachments` starts empty, and `createdBy` falls back to `local`. A default that differed
 * would be a task that reads differently on the two machines while claiming to be the same document.
 */
export async function createTask(
  store: TaskStore,
  input: TaskWrite,
  opts?: { createdBy?: string },
): Promise<TaskObject> {
  const id = newEntityId();
  const now = stamp(store);
  const task: TaskObject = {
    ...input,
    id,
    title: input.title?.trim() || "Untitled task",
    status: input.status ?? "open",
    priority: input.priority ?? "normal",
    tags: input.tags ?? [],
    attachments: [],
    createdBy: opts?.createdBy ?? input.createdBy ?? "local",
    createdAt: now,
    updatedAt: now,
  };
  await writeEntity(store, "tasks", id, task);
  await appendActivity(store, "tasks", id, "created", task.title);
  return task;
}

/**
 * Apply a change. Null when there is no such task.
 *
 * ONE ACTIVITY LINE PER ACT, which is why the verb and its detail are both the caller's to name: an
 * edit whose log said `edited — assignedTo, assignedToId` and then, from the caller, `assigned — to
 * Zero` is one thing that happened written down twice, and a log a person cannot skim is a log they
 * stop reading. The default is the field list, which is exactly right for an ordinary edit.
 */
export async function updateTask(
  store: TaskStore,
  id: string,
  patch: TaskWrite,
  opts?: { activity?: string; detail?: string },
): Promise<TaskObject | null> {
  if (!(await entityExists(store, "tasks", id))) return null;
  const merged = await patchEntity<TaskObject>(store, "tasks", id, { ...patch, updatedAt: stamp(store) });
  if (!merged) return null;
  await appendActivity(
    store,
    "tasks",
    id,
    opts?.activity ?? "edited",
    opts?.detail ??
      (Object.keys(patch)
        .filter((k) => patch[k as keyof TaskWrite] !== undefined)
        .join(", ") || undefined),
  );
  return merged;
}

export async function getTask(store: TaskStore, id: string): Promise<TaskObject | null> {
  const task = await readEntity<TaskObject>(store, "tasks", id);
  return task && !task.deletedAt ? task : null;
}

/**
 * How a listing is narrowed. A NAMED status matches that word exactly; `all` is how closed work is
 * seen; and the DEFAULT is the work somebody is expected to do — which is the engine's rule and not
 * the word `open`: a folder's writers use whatever word they use (`pending` from a composer, `blocked`
 * typed by a person), and a default that matched `open` letter for letter answered an empty list while
 * holding the rows.
 */
export interface TaskQuery {
  status?: string;
  limit?: number;
  contactId?: string;
  conversationId?: string;
  includeDeleted?: boolean;
  /** A `sourceMessageId` — the inbox `mid` a task was filed from. How the website road stays idempotent. */
  sourceMessageId?: string;
}

/** The words that mean the work is over, in both spellings the two stores use, plus the draft — which
 *  is saved work rather than work anybody is expected to do yet. The engine's set exactly. */
const NOT_IN_THE_DEFAULT_LISTING = new Set([
  "done",
  "completed",
  "canceled",
  "cancelled",
  "archived",
  TASK_DRAFT_STATUS,
]);

/** True when this status means the work is finished (or was dropped, or is still a draft). */
export function taskIsClosed(task: Pick<TaskObject, "status">): boolean {
  return NOT_IN_THE_DEFAULT_LISTING.has((task.status ?? "open").toLowerCase());
}

/** Tasks, newest first. */
export async function listTasks(store: TaskStore, q?: TaskQuery): Promise<TaskObject[]> {
  const all = await listEntities<TaskObject>(store, "tasks", { includeDeleted: q?.includeDeleted });
  const status = q?.status;
  const filtered = all.filter((t) => {
    if (status === undefined) {
      if (taskIsClosed(t)) return false;
    } else if (status !== "all" && (t.status ?? "open").toLowerCase() !== status.toLowerCase()) return false;
    if (q?.contactId && t.contactId !== q.contactId && t.client?.contactId !== q.contactId) return false;
    if (q?.conversationId && t.conversationId !== q.conversationId) return false;
    if (q?.sourceMessageId && sourceMessageIdOf(t) !== q.sourceMessageId) return false;
    return true;
  });
  filtered.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  const limit = Math.min(Math.max(1, q?.limit ?? 50), 500);
  return filtered.slice(0, limit);
}

export function deleteTask(store: TaskStore, id: string): Promise<boolean> {
  return softDeleteEntity(store, "tasks", id);
}

export function restoreTask(store: TaskStore, id: string): Promise<boolean> {
  return restoreEntity(store, "tasks", id);
}

/** Which message a task was filed from, or null. See {@link BrowserTaskFields}. */
export function sourceMessageIdOf(task: TaskObject): string | null {
  const value = (task as TaskObject & BrowserTaskFields).sourceMessageId;
  return typeof value === "string" && value ? value : null;
}

/**
 * The task this message already produced, or null — what makes the website road IDEMPOTENT.
 *
 * Asked of the STORE rather than of a mark in IndexedDB, because the task is the record: a second
 * drain of the same `mid` (a reload's re-read, a browser whose marks were cleared, two tabs) must find
 * the task that exists rather than file a second one, and the folder is the only copy both of those
 * agree on. Tombstoned tasks are excluded — a task the owner threw away is not one to resurrect, and
 * the inbox item it came from is answered or handled by then.
 */
export async function taskForMessage(store: TaskStore, mid: string): Promise<TaskObject | null> {
  const found = await listTasks(store, { status: "all", limit: 500, sourceMessageId: mid });
  return found[0] ?? null;
}

// ── WHO DOES IT — the one convention, pinned here because two surfaces read it ──────────────────

/**
 * THE OPERATOR, as the engine names them.
 *
 * `"operator"` is the literal marker `apps/00d/src/routes/local-tasks.ts` writes into `createdBy` for
 * everything the person themselves files, and `local-process.ts` into `actor`. So it is the word the
 * Mac already reads as "the human who owns this agent", and using it in `assignedTo` means a task
 * assigned to the human here is a task assigned to the human there — with no second vocabulary and no
 * id that resolves to nothing.
 */
export const OWNER_MARKER = "operator";

/** Who a task is for. `human` is also what UNASSIGNED means — see {@link whoDoesIt}. */
export type TaskDoer = "agent" | "human";

/** The agent, as the profile knows it: the two values `assignedToId` / `assignedTo` are filled from. */
export interface AgentIdentity {
  id: string;
  displayName: string;
}

/**
 * WHO DOES THIS TASK, decided from the document's own fields and nothing else.
 *
 * The convention, and it is ONE convention because the Mac engine has to read it the same way:
 *
 *  · **The AGENT does it** when `assignedToId` is the agent's own id (from `profile.json`). Its
 *    `displayName` goes in `assignedTo` beside it, because `assignedTo` is a NAME on a local write
 *    (`group-tasks.ts`: *"`assignedTo` on a locally written task is free text — the name a person
 *    typed"*) and the id is what survives a rename.
 *  · **A HUMAN does it** for anything else: the owner's own name, the `operator` marker, a teammate the
 *    workspace named, or — the ordinary case — NOTHING AT ALL.
 *
 * UNASSIGNED IS HUMAN, and that is the load-bearing half. An agent that treated an empty field as its
 * own work would pick up every task anybody ever filed, including the ones a visitor sent, and the one
 * failure this design must not have is an agent doing something nobody asked it to do. So the agent's
 * claim is POSITIVE and explicit, and the absence of a claim is a person's.
 *
 * The id is compared and the name is not: two people called Ana are two people, and a display name the
 * owner changes in Settings must not silently move their tasks onto the agent.
 */
export function whoDoesIt(task: Pick<TaskObject, "assignedToId">, agent: AgentIdentity): TaskDoer {
  return task.assignedToId && task.assignedToId === agent.id ? "agent" : "human";
}

/**
 * The two fields, as one patch. `human` clears the id and writes the owner marker, rather than clearing
 * both: "nobody" and "the person who owns this agent" are different sentences, and a task the owner
 * took back from the agent should say so on its own face.
 */
export function assignmentPatch(
  doer: TaskDoer,
  agent: AgentIdentity,
  owner?: { displayName?: string },
): Pick<TaskObject, "assignedTo" | "assignedToId"> {
  if (doer === "agent") return { assignedTo: agent.displayName, assignedToId: agent.id };
  return { assignedTo: owner?.displayName?.trim() || OWNER_MARKER, assignedToId: null };
}

// ── The shape a LIST draws ──────────────────────────────────────────────────────────────────────

/** One task as a row: everything a list shows, and nothing it has to re-derive per paint. */
export interface TaskSummary {
  id: string;
  title: string;
  status: string;
  /** True for `done`/`completed`/`cancelled`/`archived`/`draft` — see {@link taskIsClosed}. */
  closed: boolean;
  draft: boolean;
  /** ISO-8601 start, when the task has one. */
  dueAt: string | null;
  /** Who is meant to do it, as the document says it (`assignedTo`). Null when nobody is named. */
  assignedTo: string | null;
  assignedToId: string | null;
  /** Where it came from, for a row's second line: the client's own handle, its channel, or null. */
  source: string | null;
  /** The labels a person filters by. A row shows them, which is the whole reason they are on it. */
  tags: string[];
  /** The inbox `mid`, when this task was filed from a website item. */
  sourceMessageId: string | null;
  createdAt: string | null;
}

/**
 * A task as a row. PURE, and the only reading of a task a list is allowed to have — two components
 * deciding "is this done" two ways is how a counter and a heading come to disagree in front of a
 * person.
 *
 * `source` prefers the client's own handle over the platform name, because "shop.example" is what the
 * owner recognises and "infinite" is a word from our own vocabulary.
 */
export function taskSummary(task: TaskObject): TaskSummary {
  const status = task.status ?? "open";
  return {
    id: task.id,
    title: task.title,
    status,
    closed: taskIsClosed(task),
    draft: status.toLowerCase() === TASK_DRAFT_STATUS,
    dueAt: task.dateTime ?? null,
    assignedTo: task.assignedTo ?? null,
    assignedToId: task.assignedToId ?? null,
    source: task.client?.handle ?? task.client?.platform ?? task.platform ?? null,
    tags: task.tags ?? [],
    sourceMessageId: sourceMessageIdOf(task),
    createdAt: task.createdAt ?? null,
  };
}

// ── Task templates ──────────────────────────────────────────────────────────────────────────────

/** What a caller may set on a template. `version` is owned here. */
export type TaskTemplateWrite = Partial<
  Omit<TaskTemplateObject, "id" | "version" | "createdAt" | "updatedAt" | "deletedAt">
> & { name: string };

/**
 * Create a template — from a filled form, with NO model in the loop.
 *
 * The platform runs an AI reconstruct over a template submission because it is reading a form somebody
 * filled in a chat window. Nothing here needs that: the fields ARE the structure, typed by the person
 * or the agent that defined them, and a local template creation that called out to a brain would be a
 * feature that stops working on a plane for the sake of re-deriving what the form already states.
 *
 * `internal` unless the caller SAID `public`, matching the platform's own default and for the same
 * reason: `public` is a decision about who may file work at you, never one made by omitting a field.
 */
export async function createTaskTemplate(
  store: TaskStore,
  input: TaskTemplateWrite,
  opts?: { createdBy?: string },
): Promise<TaskTemplateObject> {
  const name = input.name.trim() || "Untitled template";
  const id = await slugForTemplate(store, name);
  const now = stamp(store);
  const template: TaskTemplateObject = {
    ...input,
    id,
    name,
    visibility: input.visibility === "public" ? "public" : "internal",
    sections: input.sections ?? [],
    outputs: input.outputs ?? [],
    version: 1,
    createdBy: opts?.createdBy ?? input.createdBy ?? "local",
    createdAt: now,
    updatedAt: now,
  };
  await writeEntity(store, "task-templates", id, template);
  await appendActivity(store, "task-templates", id, "created", name);
  return template;
}

/** Apply a change and bump `version`. The bump is the whole contract: a task filled from this template
 *  froze the number it saw, so an edit here can never rewrite work already filed. */
export async function updateTaskTemplate(
  store: TaskStore,
  id: string,
  patch: Partial<TaskTemplateWrite>,
): Promise<TaskTemplateObject | null> {
  const existing = await readEntity<TaskTemplateObject>(store, "task-templates", id);
  if (!existing) return null;
  const merged = await patchEntity<TaskTemplateObject>(store, "task-templates", id, {
    ...patch,
    version: (existing.version ?? 1) + 1,
    updatedAt: stamp(store),
  });
  if (merged) await appendActivity(store, "task-templates", id, "edited", `v${merged.version}`);
  return merged;
}

export async function getTaskTemplate(store: TaskStore, id: string): Promise<TaskTemplateObject | null> {
  const t = await readEntity<TaskTemplateObject>(store, "task-templates", id);
  return t && !t.deletedAt ? t : null;
}

/**
 * The templates, by name.
 *
 * `visibility` NARROWS, and the narrowing is the whole point of the field. The OPERATOR's surfaces
 * pass nothing and see everything; a surface that serves outsiders asks for `public`. A template
 * stored without the field counts as `internal`, because the default has to fail closed.
 */
export async function listTaskTemplates(
  store: TaskStore,
  opts?: { visibility?: "public" | "internal" },
): Promise<TaskTemplateObject[]> {
  const all = (await listEntities<TaskTemplateObject>(store, "task-templates")).filter(
    (t) => !opts?.visibility || (t.visibility ?? "internal") === opts.visibility,
  );
  all.sort((a, b) => a.name.localeCompare(b.name));
  return all;
}

export function deleteTaskTemplate(store: TaskStore, id: string): Promise<boolean> {
  return softDeleteEntity(store, "task-templates", id);
}

/** Every leaf a template asks for, flattened — the shared walker, so this store and the validator can
 *  never disagree about which leaves exist. */
export function capturedFields(
  template: TaskTemplateObject,
  data: Record<string, unknown>,
): Array<{ fieldId: string; label: string; type: string; value: unknown }> {
  return capturedTemplateFields(template, data);
}

/** How a caller says who is filling the form and what this surface cannot carry. Both relax
 *  REQUIREDNESS only; a value that IS sent is validated either way. */
export interface TemplateFillOptions {
  createdBy?: string;
  ignoreRequiredTypes?: readonly string[];
  /** `'party'` when the filler is a customer on a public surface. */
  callerAudience?: TaskTemplateFieldAudience;
}

/** What filing or editing a template-backed task answered. */
export type TemplateFillResult =
  | {
      ok: true;
      task: TaskObject;
      /** True when the task was saved SHORT of complete and is sitting in `draft`. */
      draft: boolean;
      /** The questions still owed. Empty on a complete fill. */
      missing: TemplateValidationError[];
      /** True when this write completed a draft and promoted it to `open`. */
      promoted?: boolean;
    }
  | { ok: false; error: string; invalid?: TemplateValidationError[]; missing?: string[] };

/**
 * The verdict a submission gets, split the way the platform splits it — and the split is the whole of
 * why `draft` exists:
 *
 *   · MISSING is a form that is not FINISHED. Three of five answers is three things somebody told us;
 *     refusing the write throws them away. Saved as a `draft`, and it promotes itself.
 *   · INVALID is an answer that is WRONG — out of range, off the list, not a date. Refused outright,
 *     because unlike an absence nothing arriving later will fix it.
 */
function judge(
  template: TaskTemplateObject,
  data: Record<string, unknown>,
  opts?: TemplateFillOptions,
): { invalid: TemplateValidationError[]; missing: TemplateValidationError[] } {
  const { errors } = validateTemplateSubmission(template, data, {
    ignoreRequiredTypes: opts?.ignoreRequiredTypes,
    callerAudience: opts?.callerAudience,
  });
  return splitTemplateErrors(errors);
}

/** Every problem at once — a form that reports one per round trip is a form nobody finishes. */
function invalidSentence(invalid: TemplateValidationError[]): string {
  return `these answers were not accepted: ${invalid.map((e) => e.message).join("; ")}`;
}

/** Which required questions a submission left empty, by label. Names them ALL at once. */
export function missingRequiredFields(
  template: TaskTemplateObject,
  data: Record<string, unknown>,
  opts?: { ignoreTypes?: readonly string[]; callerAudience?: TaskTemplateFieldAudience },
): string[] {
  return validateTemplateSubmission(template, data, {
    ignoreRequiredTypes: opts?.ignoreTypes,
    callerAudience: opts?.callerAudience,
  })
    .errors.filter((e) => e.kind === "missing_required")
    .map((e) => e.label);
}

/**
 * File a task from a template. The answers are read straight off `data` and frozen into the task's
 * snapshot at the template's CURRENT version. The title falls back to the template's name, because a
 * task with no title is a row nobody can pick out of a list and "Site survey" beats "Untitled task".
 */
export async function applyTaskTemplate(
  store: TaskStore,
  templateId: string,
  data: Record<string, unknown>,
  extra?: TaskWrite,
  opts?: TemplateFillOptions,
): Promise<TemplateFillResult> {
  const template = await getTaskTemplate(store, templateId);
  if (!template) return { ok: false, error: `no such template: ${templateId}` };
  const { invalid, missing } = judge(template, data, opts);
  if (invalid.length) {
    return { ok: false, error: invalidSentence(invalid), invalid, missing: missing.map((e) => e.label) };
  }
  const task = await createTask(
    store,
    {
      ...extra,
      title: extra?.title?.trim() || template.name,
      // A DRAFT ONLY WHEN SOMETHING IS OWED, and never over a status the caller asked for by name: a
      // caller that says `status: 'done'` is filing something already finished.
      ...(missing.length && !extra?.status ? { status: TASK_DRAFT_STATUS } : {}),
      templateSnapshot: {
        id: template.id,
        version: template.version,
        name: template.name,
        data,
        fields: capturedFields(template, data),
      },
    },
    opts,
  );
  if (missing.length) {
    await appendActivity(
      store,
      "tasks",
      task.id,
      "draft",
      `still needs: ${missing.map((e) => e.label).join(", ")}`,
    );
  }
  return { ok: true, task, draft: (task.status ?? "open") === TASK_DRAFT_STATUS, missing };
}

/**
 * PATCH THE ANSWERS on a template-backed task — and promote it when that completes it.
 *
 * A state a record enters automatically and leaves only by hand is a state records rot in, so the same
 * write that fills the last blank moves the task to `open`. It promotes ONLY from `draft`. The answers
 * MERGE (`null` clears one), because the ordinary case is one answer arriving at a time. The template
 * is re-read LIVE at its current version, exactly as the platform re-reads it: the snapshot froze WHICH
 * form so nobody is switched to a different one mid-answer, not so they answer a stale one.
 */
export async function updateTaskTemplateData(
  store: TaskStore,
  taskId: string,
  patch: Record<string, unknown>,
  opts?: TemplateFillOptions,
): Promise<TemplateFillResult> {
  const task = await getTask(store, taskId);
  if (!task) return { ok: false, error: `no such task: ${taskId}` };
  const snapshot = task.templateSnapshot;
  if (!snapshot?.id) {
    return { ok: false, error: "that task was not filed from a template, so it has no answers to edit" };
  }
  const template = await getTaskTemplate(store, snapshot.id);
  if (!template) {
    return {
      ok: false,
      error: `the form this task was filed from (${snapshot.id}) is no longer in this workspace, so its answers cannot be checked`,
    };
  }
  const merged = mergeTemplateData(snapshot.data ?? {}, patch);
  const { invalid, missing } = judge(template, merged, opts);
  if (invalid.length) {
    return { ok: false, error: invalidSentence(invalid), invalid, missing: missing.map((e) => e.label) };
  }
  const wasDraft = (task.status ?? "open") === TASK_DRAFT_STATUS;
  const promoted = wasDraft && missing.length === 0;
  const updated = await updateTask(store, taskId, {
    ...(promoted ? { status: "open" } : {}),
    templateSnapshot: { ...snapshot, data: merged, fields: capturedFields(template, merged) },
  });
  if (!updated) return { ok: false, error: `no such task: ${taskId}` };
  if (promoted) await appendActivity(store, "tasks", taskId, "promoted", "every required answer is in");
  return {
    ok: true,
    task: updated,
    draft: (updated.status ?? "open") === TASK_DRAFT_STATUS,
    missing,
    ...(promoted ? { promoted: true } : {}),
  };
}
