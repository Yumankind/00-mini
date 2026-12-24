/**
 * AN INBOX ITEM BECOMES AN ESCALATION — the same folder, the same shape, the same answer door.
 *
 * ── THE MAPPING, FIELD BY FIELD, AND THE ONE ADDITION ──────────────────────────────────────────
 *
 *   `id`        the worker's `mid` (`iam_…`) — NOT a fresh nanoid, because the reply route is keyed
 *               on it and a second name for one message is a message that gets answered twice.
 *   `channel`   `"infinite"` — the channel vocabulary is open (the engine's is "uniform across every
 *               inbound channel: Signal, email, Overblast, …"), and this is one more.
 *   `threadId`  the visitor's `deviceId`, which is the only thread there is: a device polls
 *               `devices/me/messages` and sees its own items and their replies.
 *   `from`      the contact the visitor typed, or the device id when they gave none. Never invented.
 *   `question`  the item's text, verbatim and never truncated — the worker refuses long text rather
 *               than clipping it, precisely so this field is what somebody actually wrote.
 *   `status`    `answered` once the worker says `repliedAt`, `pending` until then.
 *   `kind`      THE ONE FIELD `Escalation` DOES NOT HAVE. `message` / `lead` / `task` is the wire's
 *               own distinction and losing it would make a sales lead look like a hello. It is added
 *               additively, the way `remote` was: a reader that does not know it ignores it, and the
 *               engine's `readJsonSafe` keeps unknown fields on the round trip.
 *
 * Nothing here sends anything. Filing an item is a write to the agent's own folder; the reply goes
 * out through `client.reply` only when a person presses the button, which is the approve-before-send
 * door the plan names.
 */
import type { AgentFs } from "@00/agent-fs";
import type { Escalation } from "@00/shared";
import { contactLine, contactOf, type InboxContact } from "../lib/inbox.js";
import type { InboxItem } from "./client.js";

export const ESCALATIONS_DIR = "escalations";

/**
 * `Escalation` plus the six fields the wire has and the shared type does not.
 *
 * ADDITIVE, EVERY ONE OF THEM, and that is the whole compatibility story: the engine's `readJsonSafe`
 * keeps unknown fields across a round trip, a reader that does not know them ignores them, and a file
 * written by the round before this one parses as this type with the five simply absent. Nothing was
 * renamed and nothing moved, so an agent that has been filing items since the first worker round reads
 * back with `from` and `question` exactly where they were.
 *
 *   `kind`        the wire's `message` / `lead` / `task`, which `Escalation` has no field for.
 *   `contact`     the STRUCTURED contact, beside `from`'s one line — so an agent asked to answer a
 *                 lead on the owner's behalf has the email as a field rather than as prose to parse.
 *   `transcript`  what the visitor and the embed said to each other before the item was sent.
 *   `origin`      which website. An agent on three sites has three conversations to keep apart.
 *   `page`        which page they were on. The commonest missing half of "do you ship to Ireland?".
 *   `element`     WHAT THEY POINTED AT (`capabilities.feedback`, 2026-09-12): the selector, the role and
 *                 the words of one element on that page. A sixth additive field, and the reason it has
 *                 to be here as well as on the wire is that this folder IS the app's own copy of its
 *                 inbox — an item that survived the trip without it would lose the whole point of the
 *                 feedback it carries the moment the tab is reloaded.
 *   `taskId`      THE TASK THIS ITEM BECAME (2026-09-12), for an item of kind `task`. The record is in
 *                 `workspace/tasks/{uuid}/`, in the same document the Mac engine and an Overblast
 *                 workspace keep; this is the link from the message to it, so the card in the thread
 *                 reads the task's real status instead of a mark in IndexedDB. Additive like the rest,
 *                 and the task is ALSO findable from its own side (`sourceMessageId`), which is what
 *                 keeps the drain idempotent when this file has not been written yet.
 */
export type InboxEscalation = Escalation & {
  kind: InboxItem["kind"];
  contact?: InboxContact;
  transcript?: string;
  origin?: string;
  page?: string;
  /** `unknown` for the same reason `InboxItem.element` is: `lib/inbox.ts::elementOf` is the one reader. */
  element?: unknown;
  taskId?: string;
};

export function escalationPath(mid: string): string {
  return `${ESCALATIONS_DIR}/${mid}.json`;
}

/** The pure half: one inbox item as one escalation record. No filesystem, so a test can read it. */
export function escalationFor(agentId: string, item: InboxItem): InboxEscalation {
  const contact = contactOf(item);
  return {
    id: item.mid,
    agentId,
    channel: "infinite",
    threadId: item.deviceId,
    // ONE LINE, because `Escalation.from` is one line everywhere else in the platform (a Signal
    // number, an email address) and the engine's own readers print it as it stands. The structured
    // contact is beside it, in `contact`, rather than instead of it.
    from: contactLine(contact) || item.deviceId,
    question: item.text,
    status: item.repliedAt ? "answered" : "pending",
    kind: item.kind,
    createdAt: item.createdAt,
    ...(contact ? { contact } : {}),
    ...(item.transcript ? { transcript: item.transcript } : {}),
    ...(item.origin ? { origin: item.origin } : {}),
    ...(item.page ? { page: item.page } : {}),
    ...(item.element ? { element: item.element } : {}),
    ...(item.reply ? { answer: item.reply } : {}),
    ...(item.repliedAt ? { answeredAt: item.repliedAt } : {}),
  };
}

/**
 * The way back: one filed escalation as the inbox item it was.
 *
 * WHY IT EXISTS. The badge on Settings has to be right on the first paint after a reload, and the
 * conversation a person opens has to show its transcript whether or not the worker is reachable — but
 * the items themselves live in a `ref` that dies with the tab, and re-reading them from the worker is
 * a DRAIN, which is the one thing that must not happen for a badge (see `lib/inbox.ts`'s unread note).
 * The folder is therefore the app's own copy of its inbox, and this is how it is read back.
 *
 * `drainedAt` is stamped from `createdAt` rather than remembered: the item is on disk, so it was
 * delivered, and the field's only reader is the worker's own cap.
 */
export function itemFromEscalation(record: InboxEscalation): InboxItem {
  return {
    mid: record.id,
    deviceId: record.threadId,
    kind: record.kind ?? "message",
    text: record.question,
    contact: record.contact ?? (record.from && record.from !== record.threadId ? record.from : null),
    ...(record.transcript ? { transcript: record.transcript } : {}),
    ...(record.origin ? { origin: record.origin } : {}),
    ...(record.page ? { page: record.page } : {}),
    ...(record.element ? { element: record.element } : {}),
    createdAt: record.createdAt,
    drainedAt: record.createdAt,
    repliedAt: record.answeredAt ?? null,
    reply: record.answer ?? null,
  };
}

/**
 * Write one, creating the folder the browser scaffold does not make.
 *
 * `escalations/` is not in `SCAFFOLD_DIRS` — the browser agent had no inbound channel until now —
 * and `mkdir` creates parents and is not an error on an existing directory, so this is the cheapest
 * correct thing rather than a scaffold change that every existing agent would have missed anyway.
 */
export async function fileEscalation(fs: AgentFs, agentId: string, item: InboxItem): Promise<InboxEscalation> {
  const record = escalationFor(agentId, item);
  await fs.mkdir(ESCALATIONS_DIR);
  await fs.writeFile(escalationPath(item.mid), JSON.stringify(record, null, 2) + "\n");
  return record;
}

/** Read one back, or null. A file that will not parse is a file that is not there, as in the engine. */
export async function readEscalation(fs: AgentFs, mid: string): Promise<InboxEscalation | null> {
  try {
    return JSON.parse(await fs.readText(escalationPath(mid))) as InboxEscalation;
  } catch {
    return null;
  }
}

/**
 * Every item this agent has ever been handed, newest first, as inbox items.
 *
 * Capped, and the cap is on the READ rather than on the folder: the folder is the record and nothing
 * here deletes from it (retention is the worker's job, and a local copy outliving the worker's is the
 * point of having one). A file that will not parse is skipped, as everywhere else in this module.
 */
export async function readEscalations(fs: AgentFs, limit = 400): Promise<InboxItem[]> {
  let names: string[];
  try {
    names = (await fs.readdir(ESCALATIONS_DIR)).filter((e) => e.kind === "file" && e.name.endsWith(".json")).map((e) => e.name);
  } catch {
    // No folder yet: an agent that has never been on a website. Not an error, and not empty-with-a-banner.
    return [];
  }
  const items: InboxItem[] = [];
  for (const name of names) {
    const record = await readEscalation(fs, name.slice(0, -".json".length));
    if (record?.id && record.createdAt) items.push(itemFromEscalation(record));
  }
  return items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0)).slice(0, limit);
}

/** Mark the answer the owner just sent, so the folder and the panel say the same thing after a reload. */
export async function recordReply(fs: AgentFs, mid: string, reply: string, repliedAt: string): Promise<void> {
  const existing = await readEscalation(fs, mid);
  if (!existing) return;
  const next: InboxEscalation = { ...existing, status: "answered", answer: reply, answeredAt: repliedAt };
  await fs.writeFile(escalationPath(mid), JSON.stringify(next, null, 2) + "\n");
}

/**
 * Write the link from a message to the task it became.
 *
 * Silent when there is no record: the task is the thing that matters and it exists either way — it
 * carries the `mid` itself, which is what `taskForMessage` reads — so a missing escalation file costs a
 * shortcut, not a task.
 */
export async function recordTaskId(fs: AgentFs, mid: string, taskId: string): Promise<void> {
  const existing = await readEscalation(fs, mid);
  if (!existing || existing.taskId === taskId) return;
  await fs.writeFile(escalationPath(mid), JSON.stringify({ ...existing, taskId }, null, 2) + "\n");
}
