/**
 * THE CONSOLIDATED TIMELINE — three sources, one order, and the shape it takes with no telemetry.
 *
 * What is actually at stake here is not "does it concatenate". It is:
 *
 */
import { describe, expect, it } from "vitest";
import { conversationsFrom } from "../src/lib/inbox.js";
import {
  errorPrompt,
  errorRunContext,
  journeyLine,
  journeyLines,
  mergeTimeline,
  scrubErrorMessage,
} from "../src/lib/journey.js";
import type { InboxItem, SessionEvent } from "../src/registry/client.js";

function item(over: Partial<InboxItem> = {}): InboxItem {
  return {
    mid: "iam_1",
    deviceId: "iad_a",
    kind: "message",
    text: "Do you ship to Ireland?",
    contact: null,
    origin: "https://shop.example",
    page: "/pricing",
    createdAt: "2026-09-12T10:00:05.000Z",
    drainedAt: null,
    repliedAt: null,
    reply: null,
    ...over,
  };
}

const events: SessionEvent[] = [
  { t: "2026-09-12T10:00:00.000Z", k: "page", path: "/" },
  { t: "2026-09-12T10:00:02.000Z", k: "click", role: "link", text: "Pricing", sel: "#nav-pricing" },
  { t: "2026-09-12T10:00:03.000Z", k: "page", path: "/pricing" },
  { t: "2026-09-12T10:00:04.000Z", k: "chat", who: "visitor", text: "is there a monthly plan?" },
  { t: "2026-09-12T10:00:04.500Z", k: "chat", who: "agent", text: "Yes — 12 a month." },
  { t: "2026-09-12T10:00:06.000Z", k: "error", msg: "Cannot read properties of null", src: "/app.js", line: 42 },
];

describe("the merge", () => {
  it("puts the three sources in one list, oldest first, across all three clocks", () => {
    const conversation = conversationsFrom([item()])[0];
    const rows = mergeTimeline({ events, sessionId: "s1", conversation });
    expect(rows.map((row) => `${row.at}|${row.kind}`)).toEqual([
      "2026-09-12T10:00:00.000Z|journey",
      "2026-09-12T10:00:02.000Z|journey",
      "2026-09-12T10:00:03.000Z|journey",
      "2026-09-12T10:00:04.000Z|chat",
      "2026-09-12T10:00:04.500Z|chat",
      // The message the visitor sent the OWNER lands between the chat and the error, which is where
      // it happened and is the only place a person could make sense of it.
      "2026-09-12T10:00:05.000Z|item",
      "2026-09-12T10:00:06.000Z|journey",
    ]);
  });

  it("splits a reply off its item, so an answer sent an hour later is an hour later on the list", () => {
    const conversation = conversationsFrom([
      item({ reply: "We do.", repliedAt: "2026-09-12T11:30:00.000Z" }),
    ])[0];
    const rows = mergeTimeline({ events, conversation });
    const kinds = rows.map((row) => row.kind);
    expect(kinds[kinds.length - 1]).toBe("reply");
    expect(rows[rows.length - 1].at).toBe("2026-09-12T11:30:00.000Z");
  });

  it("breaks a tie in one fixed order: what they did, what was said, what was sent, what was answered", () => {
    const sameSecond = "2026-09-12T12:00:00.000Z";
    const conversation = conversationsFrom([
      item({ mid: "iam_9", createdAt: sameSecond, reply: "Sure.", repliedAt: sameSecond, transcript: null }),
    ])[0];
    const rows = mergeTimeline({
      events: [
        { t: sameSecond, k: "chat", who: "visitor", text: "hello?" },
        { t: sameSecond, k: "page", path: "/contact" },
      ],
      conversation,
    });
    // Input order was chat-then-page; the RANK puts the journey first regardless, and the reply last.
    expect(rows.map((row) => row.kind)).toEqual(["journey", "chat", "item", "reply"]);
  });

  it("drops the panel's transcript when the journey already carries the chat", () => {
    const conversation = conversationsFrom([
      item({ transcript: JSON.stringify([{ who: "me", text: "is there a monthly plan?" }]) }),
    ])[0];
    const rows = mergeTimeline({ events, conversation });
    // The same conversation said twice — once as rows, once as a blob — is the failure the rule exists
    // to prevent, and it is invisible in a screenshot because both halves look right on their own.
    expect(rows.some((row) => row.kind === "transcript")).toBe(false);
    expect(rows.filter((row) => row.kind === "chat")).toHaveLength(2);
  });

  it("marks an item nobody has answered, and stops marking it once it is handled", () => {
    const conversation = conversationsFrom([item({ mid: "iam_2" })])[0];
    const open = mergeTimeline({ conversation }).find((row) => row.kind === "item");
    expect(open && open.kind === "item" && open.open).toBe(true);
    const handled = mergeTimeline({ conversation, handled: { iam_2: "2026-09-12T10:05:00.000Z" } }).find(
      (row) => row.kind === "item",
    );
    expect(handled && handled.kind === "item" && handled.open).toBe(false);
  });

  it("gives every row a key that is unique across sessions, so a segment switch repaints cleanly", () => {
    const conversation = conversationsFrom([item()])[0];
    const a = mergeTimeline({ events, sessionId: "s1", conversation }).map((row) => row.id);
    const b = mergeTimeline({ events, sessionId: "s2", conversation }).map((row) => row.id);
    expect(new Set(a).size).toBe(a.length);
    // The journey's keys are the session's; the conversation's are the item's, and those are the same
    // rows either way — which is right, because they are the same items.
    expect(a.filter((id) => id.startsWith("s1:"))).toHaveLength(6);
    expect(b.filter((id) => id.startsWith("s2:"))).toHaveLength(6);
  });
});

describe("the degrade path: no sessions at all", () => {
  const conversation = conversationsFrom([
    item({ transcript: JSON.stringify([{ who: "me", text: "hello" }, { who: "them", text: "hi there" }]) }),
    item({ mid: "iam_2", kind: "lead", text: "call me", createdAt: "2026-09-12T10:02:00.000Z", reply: "Will do.", repliedAt: "2026-09-12T10:03:00.000Z" }),
  ])[0];

  it("is exactly what the website thread showed before this round: transcript, items, replies", () => {
    const rows = mergeTimeline({ conversation });
    expect(rows.map((row) => row.kind)).toEqual(["transcript", "item", "item", "reply"]);
  });

  it("anchors the transcript at the first item, because it has no clock of its own", () => {
    const rows = mergeTimeline({ conversation });
    expect(rows[0].at).toBe("2026-09-12T10:00:05.000Z");
    expect(rows[0].kind === "transcript" && rows[0].rows.map((r) => r.who)).toEqual(["visitor", "agent"]);
  });

  it("is empty rather than broken for a visitor who only browsed and never wrote", () => {
    expect(mergeTimeline({})).toEqual([]);
    expect(mergeTimeline({ conversation: null, events: [] })).toEqual([]);
  });

  it("draws a journey with no conversation at all, which is most visitors", () => {
    const rows = mergeTimeline({ events, sessionId: "s1" });
    expect(rows.map((row) => row.kind)).toEqual(["journey", "journey", "journey", "chat", "chat", "journey"]);
  });
});

describe("the scrubber", () => {
  it("takes the query off a URL, which is where a session token lives", () => {
    expect(scrubErrorMessage("Failed to fetch https://api.example/v1/cart?token=abc123&u=9")).toBe(
      "Failed to fetch https://api.example/v1/cart",
    );
  });

  it("takes the local part off an email but keeps the shape, because the domain is sometimes the clue", () => {
    expect(scrubErrorMessage("invalid address ada@shop.example")).toBe("invalid address …@…");
  });

  it("eats a long token wherever it is", () => {
    expect(scrubErrorMessage("Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9 rejected")).toBe("Bearer … rejected");
  });

  it("collapses a stack trace's newlines into one line", () => {
    expect(scrubErrorMessage("TypeError: x\n  at f (a.js:1)\n  at g (b.js:2)")).toBe("TypeError: x at f (a.js:1) at g (b.js:2)");
  });

  it("leaves an ordinary message exactly as it stands", () => {
    expect(scrubErrorMessage("Cannot read properties of null (reading 'id')")).toBe(
      "Cannot read properties of null (reading 'id')",
    );
  });

  it("answers the empty string for nothing at all, rather than the word undefined", () => {
    expect(scrubErrorMessage(null)).toBe("");
    expect(scrubErrorMessage(undefined)).toBe("");
    expect(scrubErrorMessage("   ")).toBe("");
  });

  it("cuts a very long one on a word boundary", () => {
    const long = scrubErrorMessage("word ".repeat(200));
    expect(long.length).toBeLessThanOrEqual(301);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("what the agent is told", () => {
  it("says the journey in plain English, one line per event", () => {
    expect(events.map(journeyLine)).toEqual([
      "opened /",
      "clicked link Pricing",
      "opened /pricing",
      "",
      "",
      "an error: Cannot read properties of null (/app.js:42)",
    ]);
  });

  it("puts the chat into the context lines with who said what", () => {
    const lines = journeyLines(events);
    expect(lines).toHaveLength(6);
    expect(lines[3]).toContain("Visitor: is there a monthly plan?");
    expect(lines[4]).toContain("Site agent: Yes — 12 a month.");
  });

  it("keeps the TAIL when there is more journey than a small context can hold", () => {
    const many: SessionEvent[] = Array.from({ length: 100 }, (_, i) => ({
      t: `2026-09-12T10:${String(i).padStart(2, "0")}:00.000Z`,
      k: "page" as const,
      path: `/p${i}`,
    }));
    const lines = journeyLines(many, 10);
    expect(lines).toHaveLength(10);
    // The end of the journey is the part next to the thing that broke.
    expect(lines[9]).toContain("/p99");
  });

  it("makes the ERROR ITSELF the person's message, so the thread is titled after it", () => {
    expect(errorPrompt({ message: "Cannot read properties of null" })).toBe("Cannot read properties of null");
    // Never the empty string: a thread with no first message is a thread with no title.
    expect(errorPrompt({ message: "" })).toBe("An error on the website");
  });

  it("scrubs on the way into the context as well as on the way onto the screen", () => {
    const context = errorRunContext(
      { message: "fetch https://api.example/x?token=secret failed", source: "/app.js", line: 42, count: 9, path: "/pricing" },
      ["10:00 opened /pricing"],
      "shop.example",
    );
    expect(context).not.toContain("secret");
    expect(context).toContain("shop.example");
    expect(context).toContain("/pricing");
    expect(context).toContain("9 times");
    expect(context).toContain("10:00 opened /pricing");
    // The paragraph that stops it inventing a fix for code it has not read.
    expect(context).toContain("cannot see this website's source");
  });

  it("says nothing it does not know: no site, no page, no count, no journey", () => {
    const bare = errorRunContext({ message: "Boom" });
    expect(bare).not.toContain("The website:");
    expect(bare).not.toContain("The page:");
    expect(bare).not.toContain("times");
    expect(bare).toContain("Boom");
  });
});
