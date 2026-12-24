/**
 * A VISITOR'S TASK BECOMES A REAL TASK — the website road into `workspace/tasks/`.
 *
 * ── THE FIELDS ARE `light-tasks.ts`'s, BECAUSE THIS IS THE SAME EVENT ───────────────────────────
 *
 * A stranger asking the operator for something is exactly what the engine's public door files
 * (`createSimpleRequest` → `customerFields`), and the shape is copied rather than re-decided:
 *
 *   `client`                 a `TaskClientRef` — the customer is a REFERENCE, never a free-text field.
 *                            `platform: "infinite"`, `handle` the visitor's email if they gave one and
 *                            their device otherwise (the engine's own rule: the address on email, the
 *                            thread id everywhere else — email files a thread per subject, so an
 *                            address is what keeps one person's requests together), `threadId` the
 *                            device, and `localOnly: true` because no workspace channel can reach a
 *                            browser device. That last flag is what stops a later sync reading an email
 *                            off a local task and treating it as a contact it may message or bill.
 *   `platform`               the channel, beside the ref, as the worker keeps both.
 *   `conversationId`         the device — the live link, the thread this task is attached to.
 *   `originConversationId`   the same, stamped once and never rewritten: where it was born.
 *   `contactName/Email/Phone` what the visitor typed, in the worker's own three fields.
 *   `createdBy: "customer"`  the engine's `CUSTOMER_CREATOR`, so the operator can tell forever which
 *                            tasks came in through a public door.
 *   `tags: ["request", host]` the engine's `SIMPLE_REQUEST_TAG`, plus the website — see `rowSource`.
 *
 * ── AND THE THREE DECISIONS THAT ARE THIS ROAD'S OWN ───────────────────────────────────────────
 *
 *  1. **ASSIGNED TO THE HUMAN.** A task a stranger asked for is the owner's to look at, so it is filed
 *     for the person and the card offers **Assign to the agent** rather than Do it. The agent does not
 *     pick up a stranger's work because it happened to be drained while the tab was open — that is the
 *     one failure this whole convention is arranged against (`whoDoesIt`, "unassigned is human").
 *  2. **THE WORDS ARE THE VISITOR'S, AND THE PROVENANCE IS APPENDED.** The description is what they
 *     wrote, whole and first, because a request in a customer's own words is the evidence of what they
 *     asked for; the website and page follow after a blank line, which is a fact about where they said
 *     it rather than a rewrite of what they said. There is no field on the task document for a page.
 *  3. **IDEMPOTENT ON THE `mid`.** Asked of the STORE (`taskForMessage`), not of a browser mark: the
 *     same item is handed back by a reload's re-read of `escalations/`, and one visitor's request must
 *     not become four tasks because the tab was reopened four times.
 */
import type { TaskObject } from "@00/shared";
import { appendActivity, createTask, taskForMessage, type TaskStore, type TaskWrite } from "@00/agent-runtime";
import { contactOf, hostOf, conversationTitle, type InboxContact } from "../lib/inbox.js";
import { WEBSITE_TASK_TAG } from "../lib/tasks-view.js";
import type { InboxItem } from "./client.js";

/** The title: the first line of what they wrote, on one line, cut where a title is cut. */
export function titleFromText(text: string): string {
  const firstLine = text.split(/\r?\n/).find((line) => line.trim()) ?? "";
  return conversationTitle(firstLine) || conversationTitle(text) || "A request from your website";
}

/**
 * The description: their words, then where they said them.
 *
 * The separator is a blank line and the provenance is one sentence, so a person reading the task sees
 * the request first and the site second — and so that nothing of ours is ever mistaken for something
 * the visitor typed.
 */
export function descriptionFor(item: InboxItem): string {
  const host = hostOf(item.origin);
  if (!host) return item.text;
  return `${item.text}\n\nAsked through 00 Mini on ${host}${item.page ? ` (${item.page})` : ""}.`;
}

/** The fields a task filed from a website item carries. Pure, so the mapping can be read by a test. */
export function websiteTaskFields(item: InboxItem, contact: InboxContact | null): TaskWrite {
  const host = hostOf(item.origin);
  const handle = contact?.email?.trim() || item.deviceId;
  return {
    title: titleFromText(item.text),
    description: descriptionFor(item),
    sourceMessageId: item.mid,
    client: { platform: "infinite", handle, threadId: item.deviceId, localOnly: true },
    platform: "infinite",
    conversationId: item.deviceId,
    originConversationId: item.deviceId,
    ...(contact?.name ? { contactName: contact.name } : {}),
    ...(contact?.email ? { contactEmail: contact.email } : {}),
    ...(contact?.phone ? { contactPhone: contact.phone } : {}),
    tags: host ? [WEBSITE_TASK_TAG, host] : [WEBSITE_TASK_TAG],
  };
}

/**
 * File the task, or hand back the one this message already made.
 *
 * `created` says which of the two happened, because the caller has a record to write either way and a
 * second write of the same task id is not news. Nothing here is assigned to the agent — decision 1.
 */
export async function taskFromInboxItem(
  store: TaskStore,
  item: InboxItem,
): Promise<{ task: TaskObject; created: boolean }> {
  const existing = await taskForMessage(store, item.mid);
  if (existing) return { task: existing, created: false };
  const contact = contactOf(item);
  const task = await createTask(store, websiteTaskFields(item, contact), { createdBy: "customer" });
  // The engine's own `customer` activity line: a PERSON, not the agent, is behind this record, and the
  // detail view shows it above everything the owner or the agent did afterwards.
  await appendActivity(
    store,
    "tasks",
    task.id,
    "customer",
    `asked for by ${contact?.name || contact?.email || contact?.phone || item.deviceId} through your website`,
  );
  return { task, created: true };
}
