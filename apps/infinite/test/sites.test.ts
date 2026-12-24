/**
 * ONE ROW PER DOMAIN, ONE ROW PER VISITOR — and the merge rule each number obeys.
 *
 */
import { describe, expect, it } from "vitest";
import { conversationsFrom } from "../src/lib/inbox.js";
import {
  filterVisitors,
  mergeSessions,
  siteRows,
  visitorActive,
  visitorRowFor,
  visitorRows,
} from "../src/lib/sites.js";
import type { InboxItem, SiteRow, VisitorSession } from "../src/registry/client.js";

const NOW = Date.parse("2026-09-12T12:00:00.000Z");
const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString();

function item(over: Partial<InboxItem> = {}): InboxItem {
  return {
    mid: "iam_1",
    deviceId: "iad_a",
    kind: "message",
    text: "hello",
    contact: null,
    origin: "https://shop.example",
    page: "/pricing",
    createdAt: ago(2),
    drainedAt: null,
    repliedAt: null,
    reply: null,
    ...over,
  };
}

function session(over: Partial<VisitorSession> = {}): VisitorSession {
  return {
    sessionId: "s1",
    deviceId: "iad_a",
    origin: "https://shop.example",
    startedAt: ago(10),
    lastAt: ago(2),
    pages: 3,
    clicks: 5,
    errors: 0,
    hasChat: false,
    hasOpenInbox: false,
    lastPath: "/pricing",
    ...over,
  };
}

const wireSite = (over: Partial<SiteRow> = {}): SiteRow => ({
  origin: "https://shop.example",
  sessionsToday: 12,
  activeNow: 2,
  errorsToday: 3,
  waiting: 4,
  lastAt: ago(1),
  ...over,
});

describe("the per-domain rows", () => {
  it("takes the traffic from the wire and the WAITING count from this browser", () => {
    // The handled marks live here and the worker cannot know about them: an owner who pressed Done
    // must not be told three things are still waiting.
    const conversations = conversationsFrom([item(), item({ mid: "iam_2", deviceId: "iad_b" })]);
    const rows = siteRows([wireSite()], conversations, { iam_2: ago(1) }, NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      host: "shop.example",
      origin: "https://shop.example",
      activeNow: 2,
      sessionsToday: 12,
      errorsToday: 3,
      waiting: 1,
      live: true,
    });
  });

  it("keeps a website the wire has never heard of, off the agent's own escalations", () => {
    const conversations = conversationsFrom([item({ origin: "https://blog.example" })]);
    const rows = siteRows([], conversations, {}, NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      host: "blog.example",
      // The host IS the origin here: there is no telemetry row to take a full origin from.
      origin: "blog.example",
      waiting: 1,
      sessionsToday: 0,
      errorsToday: 0,
      live: false,
    });
  });

  it("falls back to 'wrote recently' for activeNow where there is no telemetry, and says so with `live`", () => {
    const fresh = conversationsFrom([item({ origin: "https://blog.example", createdAt: ago(1) })]);
    const stale = conversationsFrom([item({ origin: "https://old.example", createdAt: ago(600) })]);
    const rows = siteRows([], [...fresh, ...stale], {}, NOW);
    expect(rows.find((r) => r.host === "blog.example")).toMatchObject({ activeNow: 1, live: false });
    expect(rows.find((r) => r.host === "old.example")).toMatchObject({ activeNow: 0, live: false });
  });

  it("is one row per website however the two sides spell the origin", () => {
    // `Conversation.origin` is already a host; the wire's is a full origin. Both go through `hostOf`,
    // because two spellings of one website would show an owner their shop twice.
    const conversations = conversationsFrom([item({ origin: "https://shop.example" })]);
    const rows = siteRows([wireSite({ origin: "https://shop.example/" })], conversations, {}, NOW);
    expect(rows).toHaveLength(1);
  });

  it("sorts by what is happening: on the site now, then waiting, then most recently touched", () => {
    const rows = siteRows(
      [
        wireSite({ origin: "https://quiet.example", activeNow: 0, waiting: 0, lastAt: ago(5) }),
        wireSite({ origin: "https://busy.example", activeNow: 5, waiting: 0, lastAt: ago(90) }),
        wireSite({ origin: "https://waiting.example", activeNow: 0, waiting: 0, lastAt: ago(1) }),
      ],
      conversationsFrom([item({ origin: "https://waiting.example" })]),
      {},
      NOW,
    );
    expect(rows.map((r) => r.host)).toEqual(["busy.example", "waiting.example", "quiet.example"]);
  });

  it("never shows a number the wire did not send as anything but zero", () => {
    const rows = siteRows(
      [{ origin: "https://x.example", sessionsToday: NaN, activeNow: -3, errorsToday: undefined as never, waiting: 0, lastAt: null }],
      [],
      {},
      NOW,
    );
    expect(rows[0]).toMatchObject({ sessionsToday: 0, activeNow: 0, errorsToday: 0, waiting: 0, lastAt: null });
  });

  it("is empty, not broken, when there is neither telemetry nor a single conversation", () => {
    expect(siteRows([], [], {}, NOW)).toEqual([]);
  });
});

describe("the visitor rows", () => {
  it("joins a session and a conversation on the device id: one visitor, not two", () => {
    const rows = visitorRows([session()], conversationsFrom([item()]), {});
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ deviceId: "iad_a", hasConversation: true, hasChat: true, needsPerson: true });
    expect(rows[0].sessions).toHaveLength(1);
  });

  it("keeps a visitor who only browsed — Sam's 'with or without conversation'", () => {
    const rows = visitorRows([session({ deviceId: "iad_z", sessionId: "s9" })], [], {});
    expect(rows[0]).toMatchObject({ deviceId: "iad_z", hasConversation: false, hasChat: false, needsPerson: false });
    expect(rows[0].lastPath).toBe("/pricing");
  });

  it("keeps a visitor who only wrote, which is the whole no-telemetry shape", () => {
    const rows = visitorRows([], conversationsFrom([item({ deviceId: "iad_q" })]), {});
    expect(rows[0]).toMatchObject({ deviceId: "iad_q", hasConversation: true, hasChat: true, needsPerson: true });
    expect(rows[0].sessions).toEqual([]);
    expect(rows[0].lastPath).toBe("/pricing");
  });

  it("gives everybody a stable handle and prefers a real name when they gave one", () => {
    const named = conversationsFrom([item({ contact: { name: "Ada Lovelace", email: "ada@example.com" } })]);
    const rows = visitorRows([session()], named, {});
    expect(rows[0].contactName).toBe("Ada Lovelace");
    expect(rows[0].identity.label).toMatch(/^\S+ · [a-z0-9]{2}$/);
  });

  it("reads 'needs a person' locally where there is a conversation, and off the session where there is not", () => {
    const handled = { iam_1: ago(1) };
    expect(visitorRows([session()], conversationsFrom([item()]), handled)[0].needsPerson).toBe(false);
    // No conversation drained yet: the session's own flag is all there is, and it is believed.
    expect(visitorRows([session({ deviceId: "iad_n", hasOpenInbox: true })], [], handled)[0].needsPerson).toBe(true);
  });

  it("adds up the errors of every session a visitor has had", () => {
    const rows = visitorRows(
      [session({ sessionId: "s1", errors: 2 }), session({ sessionId: "s2", errors: 3, lastAt: ago(1) })],
      [],
      {},
    );
    expect(rows[0].errors).toBe(5);
    // Newest visit first, which is the order the timeline's session segment shows them in.
    expect(rows[0].sessions.map((s) => s.sessionId)).toEqual(["s2", "s1"]);
  });

  it("sorts by the freshest thing known about them, from either source", () => {
    const rows = visitorRows(
      [session({ deviceId: "iad_a", sessionId: "s1", lastAt: ago(30) })],
      conversationsFrom([item({ deviceId: "iad_b", mid: "iam_b", createdAt: ago(1) })]),
      {},
    );
    expect(rows.map((r) => r.deviceId)).toEqual(["iad_b", "iad_a"]);
  });

  it("counts somebody as on the site now on the same ten-minute window the plan promises", () => {
    expect(visitorActive({ lastAt: ago(9) }, NOW)).toBe(true);
    expect(visitorActive({ lastAt: ago(11) }, NOW)).toBe(false);
    expect(visitorActive({ lastAt: "" }, NOW)).toBe(false);
  });

  it("finds one row by device, for the surfaces that hold an id rather than a row", () => {
    const rows = visitorRows([session()], [], {});
    expect(visitorRowFor(rows, "iad_a")?.deviceId).toBe("iad_a");
    expect(visitorRowFor(rows, "iad_nope")).toBeNull();
    expect(visitorRowFor(rows, null)).toBeNull();
  });
});

describe("the segment", () => {
  const rows = visitorRows(
    [
      session({ deviceId: "iad_quiet", sessionId: "s1" }),
      session({ deviceId: "iad_chatty", sessionId: "s2", hasChat: true }),
      session({ deviceId: "iad_broken", sessionId: "s3", errors: 4 }),
    ],
    conversationsFrom([item({ deviceId: "iad_asking", mid: "iam_x" })]),
    {},
  );

  it("keeps everything under All", () => {
    expect(filterVisitors(rows, "all")).toHaveLength(4);
  });

  it("keeps the ones who said something under Talked — from either side", () => {
    expect(filterVisitors(rows, "talked").map((r) => r.deviceId).sort()).toEqual(["iad_asking", "iad_chatty"]);
  });

  it("keeps only the ones with something unanswered under Needs a person", () => {
    expect(filterVisitors(rows, "person").map((r) => r.deviceId)).toEqual(["iad_asking"]);
  });

  it("keeps only the ones who hit something under Errors", () => {
    expect(filterVisitors(rows, "errors").map((r) => r.deviceId)).toEqual(["iad_broken"]);
  });
});

describe("a page of sessions into the list on screen", () => {
  it("lets the NEW copy win: a held poll answers precisely because a row has changed", () => {
    const before = [session({ sessionId: "s1", pages: 3, lastAt: ago(10) })];
    const after = mergeSessions(before, [session({ sessionId: "s1", pages: 7, lastAt: ago(1) })]);
    expect(after).toHaveLength(1);
    expect(after[0].pages).toBe(7);
  });

  it("does not show a visitor twice when the cursor has been thrown away and a page re-read", () => {
    const held = [session({ sessionId: "s1" }), session({ sessionId: "s2", deviceId: "iad_b", lastAt: ago(5) })];
    expect(mergeSessions(held, held)).toHaveLength(2);
  });

  it("keeps the list newest first however the page arrived", () => {
    const merged = mergeSessions(
      [session({ sessionId: "old", lastAt: ago(90) })],
      [session({ sessionId: "new", lastAt: ago(1) }), session({ sessionId: "mid", lastAt: ago(30) })],
    );
    expect(merged.map((s) => s.sessionId)).toEqual(["new", "mid", "old"]);
  });
});
