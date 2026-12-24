/**
 * THE TASKS VIEW'S PURE HALF, and the website road's mapping.
 *
 * Every one of these is a decision a person reads off a row or a heading — which list a task lands in,
 * what the counters say, where a row says it came from, and how a due date is spoken — and every one of
 * them was written as a function precisely so it could be read here instead of by clicking. The website
 * half is here too because its whole contract is a FIELD MAPPING: a task filed from a visitor's message
 * has to carry what `light-tasks.ts` carries, and a field quietly dropped is a customer the operator
 * cannot reach on a record that says it came from nobody.
 */
import { describe, expect, it } from "vitest";
import type { TaskObject } from "@00/shared";
import { assignmentPatch, taskSummary, OWNER_MARKER, type BrowserTaskFields } from "@00/agent-runtime";
import {
  WEBSITE_TASK_TAG,
  dueIn,
  groupTasks,
  isLate,
  rowSource,
  taskCounts,
  taskRow,
} from "../src/lib/tasks-view.js";
import { descriptionFor, titleFromText, websiteTaskFields } from "../src/registry/website-tasks.js";
import type { InboxItem } from "../src/registry/client.js";

const AGENT = { id: "iag_1", displayName: "Zero" };
const LABELS = { website: "your website", you: "you" };

/** `BrowserTaskFields` is the one field this side adds, so a fixture has to be able to set it. */
function task(over: Partial<TaskObject> & BrowserTaskFields = {}): TaskObject {
  return { id: "t1", title: "A task", status: "open", createdAt: "2026-09-12T09:00:00.000Z", ...over };
}

function item(over: Partial<InboxItem> = {}): InboxItem {
  return {
    mid: "iam_1",
    deviceId: "iad_a",
    kind: "task",
    text: "I'd like two crates of the 2024 delivered on Friday",
    contact: null,
    createdAt: "2026-09-12T09:00:00.000Z",
    drainedAt: null,
    repliedAt: null,
    reply: null,
    ...over,
  };
}

describe("who a row is for", () => {
  it("reads the document's own two fields, and unassigned is the PERSON", () => {
    expect(taskRow(task({ ...assignmentPatch("agent", AGENT) }), AGENT).doer).toBe("agent");
    expect(taskRow(task({ ...assignmentPatch("human", AGENT) }), AGENT).doer).toBe("human");
    expect(taskRow(task(), AGENT).doer).toBe("human");
    expect(taskRow(task({ assignedTo: OWNER_MARKER }), AGENT).doer).toBe("human");
    // The row is the store's summary plus that one word, so nothing re-derives a status.
    expect(taskRow(task(), AGENT)).toMatchObject({ ...taskSummary(task()), doer: "human" });
  });
});

describe("the three groups", () => {
  const rows = [
    taskRow(task({ id: "a", title: "mine", createdAt: "2026-09-10T09:00:00.000Z" }), AGENT),
    taskRow(task({ id: "b", title: "theirs", ...assignmentPatch("agent", AGENT), createdAt: "2026-09-11T09:00:00.000Z" }), AGENT),
    taskRow(task({ id: "c", title: "newest of mine", createdAt: "2026-09-12T09:00:00.000Z" }), AGENT),
    taskRow(task({ id: "d", title: "finished", status: "done" }), AGENT),
    taskRow(task({ id: "e", title: "agent finished", status: "completed", ...assignmentPatch("agent", AGENT) }), AGENT),
    taskRow(task({ id: "f", title: "a draft", status: "draft" }), AGENT),
  ];

  it("splits open work by who owes it, newest first", () => {
    const groups = groupTasks(rows);
    expect(groups.mine.map((r) => r.title)).toEqual(["newest of mine", "mine"]);
    expect(groups.agent.map((r) => r.title)).toEqual(["theirs"]);
  });

  it("puts every CLOSED task in one Done list, whoever it was for", () => {
    // A finished task has no business under "For you" with a line through it — and a draft is saved
    // work rather than work anybody is expected to do, which is the store's own rule.
    expect(groupTasks(rows).done.map((r) => r.title)).toEqual(["finished", "agent finished", "a draft"]);
  });

  it("counts only what is still open", () => {
    expect(taskCounts(rows)).toEqual({ mine: 2, agent: 1 });
    expect(taskCounts([])).toEqual({ mine: 0, agent: 0 });
  });
});

describe("where a row came from", () => {
  it("prefers the website tag, falls back to a sentence, and says `you` for the owner's own work", () => {
    const fromSite = taskRow(
      task({ tags: [WEBSITE_TASK_TAG, "shop.example"], sourceMessageId: "iam_1" }),
      AGENT,
    );
    expect(rowSource(fromSite, LABELS)).toBe("shop.example");
    // An item whose worker never said which site it was on: a sentence, not an invented domain.
    const noHost = taskRow(task({ tags: [WEBSITE_TASK_TAG], sourceMessageId: "iam_1" }), AGENT);
    expect(rowSource(noHost, LABELS)).toBe("your website");
    expect(rowSource(taskRow(task(), AGENT), LABELS)).toBe("you");
    // A tag a person typed with a space in it is a label, not a host.
    expect(rowSource(taskRow(task({ tags: ["for the shop"] }), AGENT), LABELS)).toBe("you");
  });
});

describe("a due date, as time left", () => {
  const now = Date.parse("2026-09-12T12:00:00.000Z");

  it("speaks in days, and says today and tomorrow by name", () => {
    expect(dueIn(null, now)).toBeNull();
    expect(dueIn("not a date", now)).toBeNull();
    expect(dueIn("2026-09-12T23:00:00.000Z", now)).toEqual({ unit: "today", value: 0 });
    expect(dueIn("2026-09-13T01:00:00.000Z", now)).toEqual({ unit: "tomorrow", value: 1 });
    expect(dueIn("2026-09-15T09:00:00.000Z", now)).toEqual({ unit: "days", value: 3 });
    expect(dueIn("2026-09-10T09:00:00.000Z", now)).toEqual({ unit: "late", value: 2 });
  });

  it("is late only while the work is still owed", () => {
    const overdue = task({ dateTime: "2026-09-10T09:00:00.000Z" });
    expect(isLate(taskRow(overdue, AGENT), now)).toBe(true);
    expect(isLate(taskRow({ ...overdue, status: "done" }, AGENT), now)).toBe(false);
    expect(isLate(taskRow(task(), AGENT), now)).toBe(false);
  });
});

describe("a visitor's message as a task", () => {
  it("takes its title from the first line and keeps the whole text as the description", () => {
    expect(titleFromText("Two crates please\n\nand the invoice to accounts")).toBe("Two crates please");
    expect(titleFromText("   ")).toBe("A request from your website");
    expect(titleFromText("x".repeat(200)).endsWith("…")).toBe(true);
  });

  it("appends the website AFTER their own words, never over them", () => {
    const said = "I'd like two crates";
    expect(descriptionFor(item({ text: said }))).toBe(said);
    const withSite = descriptionFor(item({ text: said, origin: "https://shop.example", page: "/wine" }));
    expect(withSite.startsWith(said)).toBe(true);
    expect(withSite).toContain("Asked through 00 Mini on shop.example (/wine).");
  });

  it("files the customer as a REFERENCE, the way the engine's public door does", () => {
    const fields = websiteTaskFields(
      item({ origin: "https://shop.example" }),
      { name: "Ada Lovelace", email: "ada@example.com", phone: "+351 900 000 000" },
    );
    expect(fields).toMatchObject({
      sourceMessageId: "iam_1",
      platform: "infinite",
      conversationId: "iad_a",
      originConversationId: "iad_a",
      contactName: "Ada Lovelace",
      contactEmail: "ada@example.com",
      contactPhone: "+351 900 000 000",
      tags: [WEBSITE_TASK_TAG, "shop.example"],
    });
    // The handle is the EMAIL when they gave one — the engine's rule, so one person's requests do not
    // split across threads — and `localOnly` is what stops a sync treating it as a workspace contact.
    expect(fields.client).toEqual({
      platform: "infinite",
      handle: "ada@example.com",
      threadId: "iad_a",
      localOnly: true,
    });
    // NOTHING IS ASSIGNED: a stranger's request is the person's to look at, and unassigned is theirs.
    expect(fields.assignedToId).toBeUndefined();
    expect(fields.assignedTo).toBeUndefined();
  });

  it("falls back to the device when the visitor gave no address, and carries no contact fields", () => {
    const fields = websiteTaskFields(item(), null);
    expect(fields.client?.handle).toBe("iad_a");
    expect(fields.contactName).toBeUndefined();
    expect(fields.tags).toEqual([WEBSITE_TASK_TAG]);
  });
});
