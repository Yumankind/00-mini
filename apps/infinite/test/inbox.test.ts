/**
 * THE INBOX'S PURE HALF — grouping, titles, contacts, the unread rule, the transcript and retention.
 *
 * Every one of these is a decision a person sees on a row in Settings → Inbox, and every one of them
 * was written as a function precisely so it could be read here instead of by clicking: which items
 * are one conversation, what a conversation is called, what is printed under the title, whether the
 * badge lights, and which of the two retention sentences is said.
 *
 * Plus the `escalations/` round trip, because that folder is now BOTH the record the agent reads and
 * the app's own copy of its inbox (the badge is built from it after a reload), so an item that does
 * not survive the trip is a conversation that silently loses its transcript and its website.
 */
import { describe, expect, it } from "vitest";
import { MemoryFs } from "@00/agent-fs";
import {
  ACTIVE_WINDOW_MS,
  activeConversations,
  ageOf,
  answeringItem,
  arrivalSentence,
  arrivalToast,
  contactBlock,
  contactLine,
  contactOf,
  conversationHeading,
  conversationsFrom,
  conversationTitle,
  conversationUnread,
  elementLine,
  elementOf,
  DRAFT_KNOWLEDGE_MAX_CHARS,
  DRAFT_PROMPT,
  draftRunContext,
  filterConversations,
  hasReachableContact,
  hostOf,
  isActive,
  needingPerson,
  newestElsewhere,
  needsPerson,
  openItems,
  openKind,
  openedStamp,
  retentionSentence,
  SIDEBAR_ROWS,
  taskRunContext,
  transcriptRows,
  unreadConversations,
  waitingConversations,
  withoutReply,
  withReply,
  FREE_RETENTION_HOURS,
  PAID_RETENTION_HOURS,
} from "../src/lib/inbox.js";
import type { InboxItem } from "../src/registry/client.js";
import {
  escalationFor,
  fileEscalation,
  itemFromEscalation,
  readEscalation,
  readEscalations,
  recordReply,
} from "../src/registry/escalations.js";

/** The plain translator: the key IS the English, so this is what `t` does with no file loaded. */
const en = (text: string, vars?: Record<string, string | number>): string =>
  vars ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole)) : text;

function item(over: Partial<InboxItem> = {}): InboxItem {
  return {
    mid: "iam_1",
    deviceId: "iad_a",
    kind: "message",
    text: "hello",
    contact: null,
    createdAt: "2026-09-11T10:00:00.000Z",
    drainedAt: null,
    repliedAt: null,
    reply: null,
    ...over,
  };
}

/** One descriptor, as the embed builds it (`embed/src/feedback/element.ts`). */
const BUY = {
  selector: "#buy-now",
  tag: "button",
  role: "button",
  text: "Buy now",
  rect: { x: 12, y: 221, w: 96, h: 40 },
  viewport: { w: 1280, h: 800 },
  scrollY: 240,
};

describe("what the visitor pointed at (`capabilities.feedback`, 2026-09-12)", () => {
  it("reads the object the worker sends, and keeps only the four fields the owner reads", () => {
    expect(elementOf(item({ element: BUY }))).toEqual({
      selector: "#buy-now",
      tag: "button",
      role: "button",
      text: "Buy now",
    });
  });

  it("reads a descriptor that arrived as JSON TEXT, because the field crosses a worker we do not build", () => {
    expect(elementOf(item({ element: JSON.stringify(BUY) }))?.selector).toBe("#buy-now");
    // And a string that is not JSON is no element rather than an exception in a pane.
    expect(elementOf(item({ element: "button#buy-now" }))).toBeNull();
  });

  it("is null for every item that carries none, which is most of them", () => {
    expect(elementOf(item())).toBeNull();
    expect(elementOf(item({ element: null }))).toBeNull();
    expect(elementOf(item({ element: [] }))).toBeNull();
    // Nothing to show is not a card headed "Text" with nothing in it.
    expect(elementOf(item({ element: { role: "text" } }))).toBeNull();
  });

  it("drops a role this build has no word for rather than printing a wire value at a person", () => {
    expect(elementOf(item({ element: { ...BUY, role: "spinbutton" } }))?.role).toBe("");
    expect(elementLine(item({ element: { ...BUY, role: "spinbutton" } }), en)).toBe("Text · Buy now");
  });

  it("heads the card with the role and the words, and with the role alone when there are none", () => {
    expect(elementLine(item({ element: BUY }), en)).toBe("Button · Buy now");
    expect(elementLine(item({ element: { ...BUY, role: "image", text: "" } }), en)).toBe("Image");
    expect(elementLine(item({ element: { ...BUY, role: "input" } }), en)).toBe("Field · Buy now");
    expect(elementLine(item(), en)).toBeNull();
  });
});

describe("what a feedback conversation is called", () => {
  it("is the page when the FIRST item pointed at something", () => {
    const list = conversationsFrom([
      item({ mid: "iam_1", element: BUY, page: "/pricing", text: "About Button · Buy now: it is broken" }),
      item({ mid: "iam_2", createdAt: "2026-09-11T11:00:00.000Z", text: "and the price is wrong" }),
    ]);
    expect(conversationHeading(list[0]!, en)).toBe("Feedback on /pricing");
    // `Conversation.title` is UNTOUCHED: it is a stored field, and a title that moved with the owner's
    // language would be a field that changes under a reload.
    expect(list[0]!.title).toBe("About Button · Buy now: it is broken");
  });

  it("is the visitor's own words when they pointed at nothing", () => {
    const list = conversationsFrom([item({ text: "do you ship to Ireland?", page: "/delivery" })]);
    expect(conversationHeading(list[0]!, en)).toBe("do you ship to Ireland?");
  });

  it("is the visitor's own words when they pointed at something LATER, not first", () => {
    // A person who asked about delivery and pointed at something on their way out did not start a
    // feedback conversation, and the row should still say what they came in asking.
    const list = conversationsFrom([
      item({ mid: "iam_1", text: "do you ship to Ireland?" }),
      item({ mid: "iam_2", createdAt: "2026-09-11T11:00:00.000Z", element: BUY, page: "/pricing" }),
    ]);
    expect(conversationHeading(list[0]!, en)).toBe("do you ship to Ireland?");
  });

  it("falls back to the words when the element came with no page at all", () => {
    const list = conversationsFrom([item({ element: BUY, text: "this button is broken" })]);
    expect(conversationHeading(list[0]!, en)).toBe("this button is broken");
  });
});

describe("the contact, in both shapes the wire has had", () => {
  it("reads the structured one and drops the fields the visitor left blank", () => {
    expect(contactOf(item({ contact: { name: "Ada", email: "  ", phone: "+44 7700 900000" } }))).toEqual({
      name: "Ada",
      phone: "+44 7700 900000",
    });
  });

  it("reads the old bare string AS A NAME, never as an email", () => {
    // The first worker round had one free-text field, and an item written then is still on disk. A
    // comma in it is not a schema: guessing which half is the address is how a phone number becomes
    // a mailto.
    expect(contactOf(item({ contact: "Ada, 555-0100" }))).toEqual({ name: "Ada, 555-0100" });
  });

  it("is null for nothing, for an empty string and for an object with nothing in it", () => {
    expect(contactOf(item())).toBeNull();
    expect(contactOf(item({ contact: "   " }))).toBeNull();
    expect(contactOf(item({ contact: {} }))).toBeNull();
  });

  it("prints one line with the app's own middle dot, and nothing at all for no contact", () => {
    expect(contactLine({ name: "Ada", email: "ada@example.com", phone: "+44" })).toBe("Ada · ada@example.com · +44");
    expect(contactLine({ email: "ada@example.com" })).toBe("ada@example.com");
    expect(contactLine(null)).toBe("");
  });

  it("copies as one field per line, so it pastes into a CRM as well as into a mail client", () => {
    expect(contactBlock({ name: "Ada", phone: "+44" })).toBe("Ada\n+44");
    expect(contactBlock(null)).toBe("");
  });

  it("only calls a contact reachable when there is an address or a number in it", () => {
    // The Copy contact button hangs off this: a name on a clipboard is not a lead.
    expect(hasReachableContact({ name: "Ada" })).toBe(false);
    expect(hasReachableContact({ name: "Ada", email: "ada@example.com" })).toBe(true);
    expect(hasReachableContact({ phone: "+44" })).toBe(true);
    expect(hasReachableContact(null)).toBe(false);
  });
});

describe("the website", () => {
  it("shows an origin as a host, port and all", () => {
    expect(hostOf("https://shop.example")).toBe("shop.example");
    expect(hostOf("http://localhost:5173")).toBe("localhost:5173");
  });

  it("shows a string that is not a URL exactly as the worker stored it", () => {
    expect(hostOf("shop.example")).toBe("shop.example");
    expect(hostOf(null)).toBeNull();
    expect(hostOf(undefined)).toBeNull();
  });
});

describe("the title", () => {
  it("is the first message on one line, with the newlines and the double spaces gone", () => {
    expect(conversationTitle("do you ship\n  to  Ireland?")).toBe("do you ship to Ireland?");
  });

  it("cuts a long one on a word boundary and says so with an ellipsis", () => {
    const title = conversationTitle("a ".repeat(80));
    expect(title.endsWith("…")).toBe(true);
    expect(title.length).toBeLessThanOrEqual(73);
    expect(title).not.toContain("\n");
  });

  it("cuts mid-word rather than losing everything when there is no early space", () => {
    const title = conversationTitle("x".repeat(200));
    expect(title).toBe(`${"x".repeat(72)}…`);
  });
});

describe("conversationsFrom: one row per visitor's device", () => {
  const items: InboxItem[] = [
    item({ mid: "iam_3", deviceId: "iad_a", createdAt: "2026-09-11T12:00:00.000Z", kind: "lead", text: "ada@example.com", contact: { email: "ada@example.com" } }),
    item({ mid: "iam_1", deviceId: "iad_a", createdAt: "2026-09-11T10:00:00.000Z", text: "do you ship to Ireland?", origin: "https://shop.example", page: "/delivery" }),
    item({ mid: "iam_2", deviceId: "iad_b", createdAt: "2026-09-11T11:00:00.000Z", kind: "task", text: "call me back", repliedAt: "2026-09-11T11:30:00.000Z", reply: "will do" }),
  ];

  it("groups by device, newest conversation first, items oldest first inside it", () => {
    const list = conversationsFrom(items);
    expect(list.map((c) => c.deviceId)).toEqual(["iad_a", "iad_b"]);
    expect(list[0].items.map((i) => i.mid)).toEqual(["iam_1", "iam_3"]);
    expect(list[0].updatedAt).toBe("2026-09-11T12:00:00.000Z");
  });

  it("titles the conversation with the FIRST thing said, not the last", () => {
    expect(conversationsFrom(items)[0].title).toBe("do you ship to Ireland?");
  });

  it("takes the strongest kind: a lead in a conversation makes the conversation a lead", () => {
    const list = conversationsFrom(items);
    expect(list[0].kind).toBe("lead");
    expect(list[1].kind).toBe("task");
  });

  it("merges the contact forward, because an address given in the third message is the person's", () => {
    expect(conversationsFrom(items)[0].contact).toEqual({ email: "ada@example.com" });
  });

  it("keeps the website and page from the item that carried them, as a host", () => {
    const conversation = conversationsFrom(items)[0];
    expect(conversation.origin).toBe("shop.example");
    expect(conversation.page).toBe("/delivery");
  });

  it("is open while anything is unanswered and closed when everything has a reply", () => {
    const list = conversationsFrom(items);
    expect(list[0].open).toBe(true);
    expect(list[1].open).toBe(false);
  });

  it("drops a duplicate mid — `includeDrained` hands the same item over twice", () => {
    const twice = conversationsFrom([...items, item({ mid: "iam_1", deviceId: "iad_a", text: "do you ship to Ireland?" })]);
    expect(twice[0].items).toHaveLength(2);
  });

  it("takes the newest transcript, and does not let an item without one erase one that has it", () => {
    const list = conversationsFrom([
      item({ mid: "iam_1", transcript: '[{"who":"me","text":"hi"}]', createdAt: "2026-09-11T10:00:00.000Z" }),
      item({ mid: "iam_2", createdAt: "2026-09-11T11:00:00.000Z" }),
    ]);
    expect(list[0].transcript).toBe('[{"who":"me","text":"hi"}]');
  });

  it("filters by the chips, and `all` keeps every one", () => {
    const list = conversationsFrom(items);
    expect(filterConversations(list, "all")).toHaveLength(2);
    expect(filterConversations(list, "lead").map((c) => c.deviceId)).toEqual(["iad_a"]);
    expect(filterConversations(list, "task").map((c) => c.deviceId)).toEqual(["iad_b"]);
    expect(filterConversations(list, "message")).toEqual([]);
  });
});

describe("the unread rule", () => {
  const list = conversationsFrom([
    item({ mid: "iam_1", deviceId: "iad_a", createdAt: "2026-09-11T10:00:00.000Z" }),
    item({ mid: "iam_2", deviceId: "iad_b", createdAt: "2026-09-11T11:00:00.000Z" }),
  ]);

  it("counts a conversation nobody has opened", () => {
    expect(unreadConversations(list, {})).toHaveLength(2);
  });

  it("stops counting one whose stamp is its newest item", () => {
    const opened = { iad_a: "2026-09-11T10:00:00.000Z" };
    expect(unreadConversations(list, opened).map((c) => c.deviceId)).toEqual(["iad_b"]);
  });

  it("counts it again when something newer arrives after it was opened", () => {
    const opened = { iad_a: "2026-09-11T10:00:00.000Z" };
    const grown = conversationsFrom([
      item({ mid: "iam_1", deviceId: "iad_a", createdAt: "2026-09-11T10:00:00.000Z" }),
      item({ mid: "iam_9", deviceId: "iad_a", createdAt: "2026-09-11T13:00:00.000Z" }),
    ]);
    expect(conversationUnread(grown[0], opened)).toBe(true);
  });

  it("stamps the newest thing on screen when a row is opened, and leaves the others alone", () => {
    // `list` reads newest first, so the 11:00 conversation is the one at the top.
    const opened = openedStamp(list.find((c) => c.deviceId === "iad_b")!, { iad_a: "2026-09-11T10:00:00.000Z" });
    expect(opened).toEqual({ iad_a: "2026-09-11T10:00:00.000Z", iad_b: "2026-09-11T11:00:00.000Z" });
    expect(unreadConversations(list, opened)).toEqual([]);
  });
});

describe("the transcript", () => {
  it("reads the panel's own JSON rows, mapping me/them onto visitor/agent", () => {
    expect(
      transcriptRows('[{"who":"me","text":"hi"},{"who":"them","text":"hello"},{"who":"status","text":"Read 2 pages"}]'),
    ).toEqual([
      { who: "visitor", text: "hi" },
      { who: "agent", text: "hello" },
      { who: "status", text: "Read 2 pages" },
    ]);
  });

  it("reads a labelled plain-text one, because a transcript must be readable whatever shape it is in", () => {
    expect(transcriptRows("Visitor: do you ship?\nAgent: we do\nto Ireland too")).toEqual([
      { who: "visitor", text: "do you ship?" },
      { who: "agent", text: "we do\nto Ireland too" },
    ]);
  });

  it("shows an unlabelled blob as the visitor's words rather than throwing it away", () => {
    expect(transcriptRows("just one line")).toEqual([{ who: "visitor", text: "just one line" }]);
  });

  it("is empty for nothing, for whitespace and for JSON that is not rows", () => {
    expect(transcriptRows(null)).toEqual([]);
    expect(transcriptRows("   ")).toEqual([]);
    expect(transcriptRows(undefined)).toEqual([]);
    // `[` and then rubbish: not parseable, so it falls through to the line reader, which finds a line.
    expect(transcriptRows("[not json")).toEqual([{ who: "visitor", text: "[not json" }]);
  });

  it("drops empty rows, so a trailing newline is not a blank bubble", () => {
    expect(transcriptRows('[{"who":"me","text":"hi"},{"who":"me","text":"  "}]')).toEqual([{ who: "visitor", text: "hi" }]);
  });
});

describe("the retention sentence", () => {
  it("says hours on the free tier", () => {
    expect(retentionSentence(FREE_RETENTION_HOURS, en)).toBe("Conversations are kept for 48 hours.");
  });

  it("says 30 days on the paid one, because 720 hours is not a sentence anybody says", () => {
    expect(retentionSentence(PAID_RETENTION_HOURS, en)).toBe("Conversations are kept for 30 days.");
    expect(retentionSentence(2000, en)).toBe("Conversations are kept for 30 days.");
  });

  it("rounds what the worker sent rather than printing a fraction of an hour", () => {
    expect(retentionSentence(47.6, en)).toBe("Conversations are kept for 48 hours.");
    expect(retentionSentence(0, en)).toBe("Conversations are kept for 1 hours.");
  });
});

/**
 * THE SIDEBAR'S TWO NUMBERS AND ITS SHORT LIST (2026-09-11).
 *
 * Every one of these is a sentence on the left of the screen — "2 people talking now", "1 conversation
 * waiting for you", and the rows under them — and every one of them is a rule rather than a feeling,
 * which is the whole reason they are functions here instead of expressions in a template.
 */
describe("talking now", () => {
  const NOW = Date.parse("2026-09-11T12:00:00.000Z");
  const at = (iso: string, over: Partial<InboxItem> = {}): InboxItem => item({ createdAt: iso, ...over });

  it("counts a conversation whose newest message is inside the window", () => {
    const list = conversationsFrom([at("2026-09-11T11:55:00.000Z")]);
    expect(isActive(list[0], NOW)).toBe(true);
    expect(activeConversations(list, NOW)).toHaveLength(1);
  });

  it("stops counting it the moment the window has passed", () => {
    const list = conversationsFrom([at("2026-09-11T11:49:00.000Z")]);
    expect(isActive(list[0], NOW)).toBe(false);
    expect(ACTIVE_WINDOW_MS).toBe(10 * 60_000);
  });

  it("counts the CONVERSATION's newest message, not its first", () => {
    // An hour-old conversation somebody is still in is somebody still talking.
    const list = conversationsFrom([at("2026-09-11T11:00:00.000Z"), at("2026-09-11T11:59:00.000Z", { mid: "iam_2" })]);
    expect(isActive(list[0], NOW)).toBe(true);
  });

  it("reads a clock that is ahead of ours as now, never as never", () => {
    expect(isActive(conversationsFrom([at("2026-09-11T12:00:30.000Z")])[0], NOW)).toBe(true);
  });

  it("does not count a stamp it cannot read", () => {
    expect(isActive(conversationsFrom([at("not a date")])[0], NOW)).toBe(false);
  });
});

describe("needs a person, and waiting for you", () => {
  const three = conversationsFrom([
    item({ mid: "iam_1", deviceId: "iad_a", kind: "message", text: "is anyone there?" }),
    item({ mid: "iam_2", deviceId: "iad_b", kind: "lead", text: "call me", contact: { email: "ada@example.com" } }),
    item({ mid: "iam_3", deviceId: "iad_c", kind: "task", text: "send the invoice" }),
  ]);

  it("counts every unanswered item, whichever kind it is — a message to the owner IS a request for a person", () => {
    expect(three.map((c) => needsPerson(c))).toEqual([true, true, true]);
    expect(waitingConversations(three)).toHaveLength(3);
  });

  it("stops counting one the worker says has an answer", () => {
    const answered = conversationsFrom([item({ repliedAt: "2026-09-11T10:05:00.000Z", reply: "yes" })]);
    expect(needsPerson(answered[0])).toBe(false);
  });

  it("stops counting one the OWNER marked handled, which the worker has no field for", () => {
    const task = conversationsFrom([item({ mid: "iam_task", kind: "task" })]);
    expect(needsPerson(task[0])).toBe(true);
    expect(needsPerson(task[0], { iam_task: "2026-09-11T12:00:00.000Z" })).toBe(false);
  });

  it("badges the row with the strongest thing still OPEN, not with the conversation's own kind", () => {
    const mixed = conversationsFrom([
      item({ mid: "iam_1", kind: "lead", repliedAt: "2026-09-11T10:05:00.000Z", reply: "done" }),
      item({ mid: "iam_2", kind: "message", createdAt: "2026-09-11T10:06:00.000Z" }),
    ]);
    // The conversation IS a lead (the strongest thing in it) and what is waiting is a message.
    expect(mixed[0].kind).toBe("lead");
    expect(openKind(mixed[0])).toBe("message");
    expect(openItems(mixed[0]).map((i) => i.mid)).toEqual(["iam_2"]);
  });

  it("answers null for a conversation with nothing open, so no badge is drawn", () => {
    expect(openKind(conversationsFrom([item({ repliedAt: "x", reply: "y" })])[0])).toBeNull();
  });

  it("caps the sidebar's list and leaves the rest behind one link", () => {
    const many = conversationsFrom(
      Array.from({ length: 12 }, (_, i) => item({ mid: `iam_${i}`, deviceId: `iad_${i}` })),
    );
    expect(needingPerson(many)).toHaveLength(SIDEBAR_ROWS);
    expect(needingPerson(many, {}, 3)).toHaveLength(3);
    // Newest first, as the list itself is.
    expect(needingPerson(many, {}, 1)[0].deviceId).toBe(many[0].deviceId);
  });

  it("answers the NEWEST open item, which is the one the composer sits under", () => {
    const conversation = conversationsFrom([
      item({ mid: "iam_1", text: "first" }),
      item({ mid: "iam_2", text: "second", createdAt: "2026-09-11T10:01:00.000Z" }),
      item({ mid: "iam_3", text: "third", createdAt: "2026-09-11T10:02:00.000Z" }),
    ])[0];
    expect(answeringItem(conversation)?.mid).toBe("iam_3");
    // And each answer hands the next one down, so nothing becomes unanswerable.
    expect(answeringItem(conversation, { iam_3: "now" })?.mid).toBe("iam_2");
    expect(answeringItem(conversation, { iam_3: "now", iam_2: "now", iam_1: "now" })).toBeNull();
    expect(answeringItem(null)).toBeNull();
  });
});

describe("the age on a row", () => {
  const NOW = Date.parse("2026-09-11T12:00:00.000Z");

  it("says now under a minute, then minutes, then hours, then days", () => {
    expect(ageOf("2026-09-11T11:59:30.000Z", NOW)).toEqual({ unit: "now", value: 0 });
    expect(ageOf("2026-09-11T11:55:00.000Z", NOW)).toEqual({ unit: "minutes", value: 5 });
    expect(ageOf("2026-09-11T09:00:00.000Z", NOW)).toEqual({ unit: "hours", value: 3 });
    expect(ageOf("2026-09-09T12:00:00.000Z", NOW)).toEqual({ unit: "days", value: 2 });
  });

  it("never goes backwards, and never throws on a stamp it cannot read", () => {
    expect(ageOf("2026-09-11T12:05:00.000Z", NOW)).toEqual({ unit: "now", value: 0 });
    expect(ageOf("tomorrow", NOW)).toEqual({ unit: "now", value: 0 });
  });
});

describe("the optimistic reply", () => {
  const items = [item({ mid: "iam_1" }), item({ mid: "iam_2" })];

  it("puts the answer on the one item and leaves the others alone", () => {
    const next = withReply(items, "iam_2", "we do", "2026-09-11T12:00:00.000Z");
    expect(next[1]).toMatchObject({ reply: "we do", repliedAt: "2026-09-11T12:00:00.000Z" });
    expect(next[0]).toEqual(items[0]);
    // The list is replaced, not mutated: the store's `ref` has to see a new array.
    expect(next).not.toBe(items);
    expect(items[1].reply).toBeNull();
  });

  it("takes it back off when the worker refuses, because nobody was told anything", () => {
    const sent = withReply(items, "iam_1", "we do", "2026-09-11T12:00:00.000Z");
    expect(withoutReply(sent, "iam_1")[0]).toMatchObject({ reply: null, repliedAt: null });
  });
});

describe("the one toast", () => {
  it("speaks for the newest item of a page, with the website as a host", () => {
    expect(
      arrivalToast(
        [
          item({ mid: "iam_1", origin: "https://shop.example" }),
          item({ mid: "iam_2", kind: "lead", origin: "https://blog.example:8443", createdAt: "2026-09-11T10:05:00.000Z" }),
        ],
        null,
      ),
    ).toEqual({ deviceId: "iad_a", host: "blog.example:8443", kind: "lead" });
  });

  it("says nothing at all about the conversation on screen", () => {
    expect(arrivalToast([item({ deviceId: "iad_a" })], "iad_a")).toBeNull();
    // …and still speaks for the one that is not on screen, in the same page.
    expect(arrivalToast([item({ deviceId: "iad_a" }), item({ mid: "iam_2", deviceId: "iad_b" })], "iad_a")?.deviceId).toBe("iad_b");
  });

  it("says nothing for an empty page, and carries a null host rather than inventing a website", () => {
    expect(arrivalToast([], null)).toBeNull();
    expect(arrivalToast([item()], null)?.host).toBeNull();
  });
});

describe("what the agent is told when it is asked to do a visitor's task", () => {
  const conversation = conversationsFrom([
    item({ mid: "iam_1", text: "can somebody call me?" }),
    item({
      mid: "iam_task",
      kind: "task",
      text: "Book a call on Thursday",
      contact: { name: "Ada", phone: "+44 7700 900000" },
      origin: "https://shop.example",
      page: "/pricing",
      transcript: '[{"who":"me","text":"hi"},{"who":"them","text":"how can I help?"}]',
      createdAt: "2026-09-11T10:02:00.000Z",
    }),
  ])[0];
  const context = taskRunContext(conversation, conversation.items[1]);

  it("says who the agent is working for, and that the owner presses Send", () => {
    expect(context).toContain("working for the owner of this website");
    expect(context).toContain("The owner presses Send — you never send anything to the visitor.");
  });

  it("carries the website, the page, the contact and the transcript", () => {
    expect(context).toContain("The website: shop.example (page /pricing)");
    expect(context).toContain("Ada · +44 7700 900000");
    expect(context).toContain("Visitor: hi");
    expect(context).toContain("Site agent: how can I help?");
  });

  it("carries the conversation's OTHER items, and not the task twice", () => {
    expect(context).toContain("- (message) can somebody call me?");
    expect(context.match(/Book a call on Thursday/g)).toBeNull();
  });

  it("says nothing it was not given: no website line, no contact line, no transcript", () => {
    const bare = conversationsFrom([item({ mid: "iam_only", kind: "task", text: "do the thing" })])[0];
    const plain = taskRunContext(bare, bare.items[0]);
    expect(plain).not.toContain("The website:");
    expect(plain).not.toContain("contact");
    expect(plain).not.toContain("Everything else");
  });
});

describe("what the agent is told in order to DRAFT a reply (2026-09-12)", () => {
  const conversation = conversationsFrom([
    item({ mid: "iam_1", text: "do you ship to Ireland?", origin: "https://shop.example", page: "/delivery" }),
    item({
      mid: "iam_2",
      text: "hello?",
      contact: { name: "Ada", email: "ada@example.com" },
      transcript: '[{"who":"me","text":"hi"},{"who":"them","text":"how can I help?"}]',
      createdAt: "2026-09-11T10:02:00.000Z",
      reply: "we do",
      repliedAt: "2026-09-11T10:03:00.000Z",
    }),
  ])[0];

  it("names the one thing that changes what comes back, and the door that does not move", () => {
    const context = draftRunContext(conversation);
    expect(context).toContain("drafting a reply on behalf of the owner of this website");
    expect(context).toContain("answer in the visitor's language; be brief; do not promise what you cannot know");
    expect(context).toContain("The owner reads your draft in an editable field and presses Send");
  });

  it("carries the website, the contact, the transcript, and EVERY item with its answer", () => {
    const context = draftRunContext(conversation);
    expect(context).toContain("The website: shop.example (page /delivery)");
    expect(context).toContain("Ada · ada@example.com");
    expect(context).toContain("Visitor: hi");
    expect(context).toContain("Site agent: how can I help?");
    // Unlike the task's context, the item being answered is IN the list: a draft is about all of it.
    expect(context).toContain("- (message) do you ship to Ireland?");
    expect(context).toContain("- (message) hello? — already answered: we do");
  });

  it("carries the owner's published knowledge, one block per file", () => {
    const context = draftRunContext(conversation, [
      { path: "PERSONA.md", text: "We are a small shop in Lisbon." },
      { path: "faq/shipping.md", text: "Ireland: three days." },
      // An empty file is not knowledge and does not get a heading of its own.
      { path: "faq/empty.md", text: "   " },
    ]);
    expect(context).toContain("The owner's published knowledge for this site:");
    expect(context).toContain("--- PERSONA.md ---\nWe are a small shop in Lisbon.");
    expect(context).toContain("--- faq/shipping.md ---\nIreland: three days.");
    expect(context).not.toContain("faq/empty.md");
  });

  it("cuts the knowledge at a file boundary and says how much it left out", () => {
    const big = draftRunContext(conversation, [
      { path: "a.md", text: "a".repeat(DRAFT_KNOWLEDGE_MAX_CHARS - 100) },
      { path: "b.md", text: "b".repeat(500) },
      { path: "c.md", text: "c".repeat(500) },
    ]);
    expect(big).toContain("--- a.md ---");
    // Half a FAQ answer is the half that says "we do not" without the sentence that says what happens
    // instead, so b.md is dropped whole rather than cut.
    expect(big).not.toContain("--- b.md ---");
    expect(big).toContain("(2 more published file(s) not shown here.)");
  });

  it("cuts INSIDE the only file when that one file is bigger than the cap, rather than say nothing", () => {
    const one = draftRunContext(conversation, [{ path: "huge.md", text: "x".repeat(DRAFT_KNOWLEDGE_MAX_CHARS * 2) }]);
    expect(one).toContain("--- huge.md ---");
    expect(one).toContain("…");
  });

  it("says nothing it was not given, and drafts on the conversation alone", () => {
    const bare = conversationsFrom([item({ mid: "iam_only", text: "hi" })])[0];
    const plain = draftRunContext(bare);
    expect(plain).not.toContain("The website:");
    expect(plain).not.toContain("published knowledge");
    expect(plain).toContain("- (message) hi");
  });

  it("is asked for by one fixed sentence, which is all the person's message ever is", () => {
    expect(DRAFT_PROMPT).toBe("Draft a reply to this visitor.");
  });
});

describe("the one sentence about an arrival, and the item it is about", () => {
  it("says one whole sentence per kind, never one with the kind substituted in", () => {
    expect(arrivalSentence({ deviceId: "iad_a", host: "shop.example", kind: "message" }, en)).toBe(
      "A visitor on shop.example left a message",
    );
    expect(arrivalSentence({ deviceId: "iad_a", host: "shop.example", kind: "lead" }, en)).toBe(
      "A visitor on shop.example left their details",
    );
    expect(arrivalSentence({ deviceId: "iad_a", host: "shop.example", kind: "task" }, en)).toBe(
      "A visitor on shop.example left a task",
    );
  });

  it("says 'your website' rather than naming a site it does not know", () => {
    expect(arrivalSentence({ deviceId: "iad_a", host: null, kind: "message" }, en)).toBe(
      "A visitor on your website left a message",
    );
  });

  it("says nothing at all when nothing arrived", () => {
    expect(arrivalSentence(null, en)).toBe("");
  });

  it("hands over the newest ITEM elsewhere, which is what a notification's body needs", () => {
    const page = [
      item({ mid: "iam_1", deviceId: "iad_a", text: "first" }),
      item({ mid: "iam_2", deviceId: "iad_b", text: "newest", createdAt: "2026-09-11T10:05:00.000Z" }),
    ];
    expect(newestElsewhere(page, null)?.text).toBe("newest");
    expect(newestElsewhere(page, "iad_b")?.text).toBe("first");
    expect(newestElsewhere(page, "iad_a")?.text).toBe("newest");
    // And nothing at all when the whole page belongs to the conversation on screen.
    expect(newestElsewhere([page[0]], "iad_a")).toBeNull();
    // The toast reads the same item, so the two can never disagree about what arrived.
    expect(arrivalToast(page, null)?.deviceId).toBe(newestElsewhere(page, null)?.deviceId);
  });
});

describe("the escalations file, and the round trip the badge depends on", () => {
  const full = item({
    mid: "iam_full",
    deviceId: "iad_a",
    kind: "lead",
    text: "do you ship to Ireland?",
    contact: { name: "Ada", email: "ada@example.com" },
    transcript: '[{"who":"me","text":"hi"}]',
    origin: "https://shop.example",
    page: "/delivery",
    element: { selector: "#buy-now", tag: "button", role: "button", text: "Buy now" },
  });

  it("writes the six new fields beside the shape the engine already reads", () => {
    const record = escalationFor("agent-1", full);
    expect(record).toMatchObject({
      id: "iam_full",
      agentId: "agent-1",
      channel: "infinite",
      threadId: "iad_a",
      // ONE LINE in `from`, because that is what `Escalation.from` is everywhere else in the platform.
      from: "Ada · ada@example.com",
      question: "do you ship to Ireland?",
      status: "pending",
      kind: "lead",
      contact: { name: "Ada", email: "ada@example.com" },
      transcript: '[{"who":"me","text":"hi"}]',
      origin: "https://shop.example",
      page: "/delivery",
      // The sixth: without it, a reload turns feedback about a button into feedback about nothing.
      element: { selector: "#buy-now", tag: "button", role: "button", text: "Buy now" },
    });
  });

  it("falls back to the device id in `from` when the visitor gave nothing", () => {
    expect(escalationFor("agent-1", item()).from).toBe("iad_a");
    expect(escalationFor("agent-1", item())).not.toHaveProperty("contact");
  });

  it("round-trips one item through the file and back", async () => {
    const fs = new MemoryFs();
    await fileEscalation(fs, "agent-1", full);
    const read = await readEscalation(fs, "iam_full");
    expect(read).not.toBeNull();
    const back = itemFromEscalation(read!);
    expect(back).toEqual({
      mid: "iam_full",
      deviceId: "iad_a",
      kind: "lead",
      text: "do you ship to Ireland?",
      contact: { name: "Ada", email: "ada@example.com" },
      transcript: '[{"who":"me","text":"hi"}]',
      origin: "https://shop.example",
      page: "/delivery",
      element: { selector: "#buy-now", tag: "button", role: "button", text: "Buy now" },
      createdAt: full.createdAt,
      // Stamped from `createdAt`: it is on disk, so it was delivered, and only the worker's cap cares.
      drainedAt: full.createdAt,
      repliedAt: null,
      reply: null,
    });
  });

  it("reads a file written by the round BEFORE the six fields existed", async () => {
    const fs = new MemoryFs();
    await fs.mkdir("escalations");
    await fs.writeFile(
      "escalations/iam_old.json",
      JSON.stringify({
        id: "iam_old",
        agentId: "agent-1",
        channel: "infinite",
        threadId: "iad_old",
        from: "ada@example.com",
        question: "hello",
        status: "answered",
        kind: "message",
        createdAt: "2026-09-10T09:00:00.000Z",
        answer: "hi",
        answeredAt: "2026-09-10T09:30:00.000Z",
      }),
    );
    const [back] = await readEscalations(fs);
    expect(back).toMatchObject({
      mid: "iam_old",
      deviceId: "iad_old",
      // The old one line becomes the name, which is the same rule `contactOf` applies to the wire.
      contact: "ada@example.com",
      repliedAt: "2026-09-10T09:30:00.000Z",
      reply: "hi",
    });
    expect(back.transcript).toBeUndefined();
    expect(conversationsFrom([back])[0].contact).toEqual({ name: "ada@example.com" });
  });

  it("reads the whole folder newest first, and answers nothing for an agent that has none", async () => {
    const fs = new MemoryFs();
    expect(await readEscalations(fs)).toEqual([]);
    await fileEscalation(fs, "agent-1", item({ mid: "iam_1", createdAt: "2026-09-11T10:00:00.000Z" }));
    await fileEscalation(fs, "agent-1", item({ mid: "iam_2", createdAt: "2026-09-11T12:00:00.000Z" }));
    await fs.writeFile("escalations/not-json.json", "{oops");
    const list = await readEscalations(fs);
    expect(list.map((i) => i.mid)).toEqual(["iam_2", "iam_1"]);
  });

  it("records the owner's answer, so the folder and the pane agree after a reload", async () => {
    const fs = new MemoryFs();
    await fileEscalation(fs, "agent-1", full);
    await recordReply(fs, "iam_full", "we do", "2026-09-11T12:00:00.000Z");
    const read = await readEscalation(fs, "iam_full");
    expect(read).toMatchObject({ status: "answered", answer: "we do", answeredAt: "2026-09-11T12:00:00.000Z" });
    // And the six new fields are still there: the reply is a merge, never a rewrite.
    expect(read?.transcript).toBe('[{"who":"me","text":"hi"}]');
    expect(conversationsFrom([itemFromEscalation(read!)])[0].open).toBe(false);
  });
});
