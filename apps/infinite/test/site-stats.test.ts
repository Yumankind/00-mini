/**
 * WHAT HAPPENED ON THE WEBSITES, AS RULES (2026-09-18).
 *
 * `lib/site-stats.ts` is the whole of the Stats page's thinking and half of the inbox's, and every
 * one of its inputs crosses a wire this app does not control. So the four things that can break
 * quietly each get a `describe`:
 *
 *  1. **The worker's spelling, and the brief's.** The doors shipped with `daily`, `onNow` and
 *     `topEntryPaths` where the plan said `perDay`, `now` and `entryPaths`, and this app is pointed
 *     at more than one deployment. Both are read, and a field nobody sent reads as absent.
 *  2. **The clock.** A stored event's `t` is a DURATION in milliseconds from its session's start. An
 *     offset read as an epoch puts every journey in January 1970, which looks like a sorting bug
 *     three components away.
 *  3. **The merge.** The journey is interleaved with the messages by time, and a row with no clock
 *     must keep its place rather than float to the top of somebody's thread.
 *  4. **The bars.** `y` measured from the wrong edge draws the chart upside down, which is the kind
 *     of thing a person notices and a test does not, unless the geometry is a pure function.
 */
import { describe, expect, it } from "vitest";
import type { CommsMessage } from "../src/lib/comms-inbox.js";
import {
  barChart,
  dayKeys,
  embedConversation,
  feedbackEvents,
  feedbackForConversation,
  interleaveJourney,
  isEmbedConversation,
  liveVisitors,
  readFeedback,
  readJourney,
  readSiteStats,
  readVisitDetail,
  readVisitRows,
  statsFromOwnerReads,
  statsTotals,
  visitFromSession,
  type StatsDay,
} from "../src/lib/site-stats.js";
import type { SessionDetail, VisitorSession } from "../src/registry/client.js";

const DAY = (date: string, over: Partial<StatsDay> = {}): StatsDay => ({
  date,
  visits: 0,
  visitors: 0,
  pageViews: 0,
  chats: 0,
  feedback: 0,
  errors: 0,
  leads: 0,
  tasks: 0,
  ...over,
});

describe("the summary, in either spelling", () => {
  it("reads the worker's own shape: daily, totals, onNow, topEntryPaths", () => {
    const stats = readSiteStats(
      {
        days: 30,
        from: "2026-08-19",
        to: "2026-09-18",
        totals: { visits: 9, visitors: 4, pageViews: 30, chats: 2, errors: 1, feedback: 3, leads: 0, tasks: 1 },
        daily: [
          { day: "2026-09-17", visits: 4, visitors: 3, pageViews: 12, chats: 1, errors: 1, feedback: 2, leads: 0, tasks: 0 },
          { day: "2026-09-18", visits: 5, visitors: 2, pageViews: 18, chats: 1, errors: 0, feedback: 1, leads: 0, tasks: 1 },
        ],
        topPages: [{ path: "/pricing", views: 11, visits: 7 }],
        topEntryPaths: [{ path: "/", views: 6 }],
        onNow: { visitors: 2, sessions: [{ sid: "s1", startedAt: "2026-09-18T10:00:00.000Z" }] },
        apps: [{ appId: "iaa_a", ref: "ia_a", origins: ["https://shop.example"] }],
      },
      7,
    );
    expect(stats.days).toBe(30);
    expect(stats.perDay.map((day) => day.date)).toEqual(["2026-09-17", "2026-09-18"]);
    expect(stats.perDay[1]?.tasks).toBe(1);
    expect(stats.topPages).toEqual([{ path: "/pricing", count: 11 }]);
    expect(stats.entryPaths).toEqual([{ path: "/", count: 6 }]);
    expect(stats.now.visitors).toBe(2);
    expect(stats.now.sessions).toHaveLength(1);
    expect(stats.apps).toEqual(["https://shop.example"]);
    // The worker's own totals win over the sum of the days: `visitors` counts devices, and a device
    // that came back on two days is two days and one visitor.
    expect(statsTotals(stats).visitors).toBe(4);
  });

  it("reads the brief's spelling too, and falls back to the period that was asked for", () => {
    const stats = readSiteStats(
      {
        perDay: [{ date: "2026-09-18", visits: 3 }],
        entryPaths: ["/"],
        now: [{ site: "https://shop.example", visitors: 2 }],
      },
      7,
    );
    expect(stats.days).toBe(7);
    expect(stats.perDay[0]?.visits).toBe(3);
    expect(stats.entryPaths).toEqual([{ path: "/", count: 0 }]);
    expect(liveVisitors(stats)).toBe(2);
    // Nothing sent its own totals, so the days are added up and said to be a sum.
    expect(stats.totals).toBeNull();
    expect(statsTotals(stats).visits).toBe(3);
  });

  it("answers an empty shape rather than throwing on one it has never seen", () => {
    const stats = readSiteStats({ error: "nope" }, 30);
    expect(stats.perDay).toEqual([]);
    expect(stats.now).toEqual({ visitors: 0, sessions: [] });
    expect(liveVisitors(null)).toBe(0);
  });
});

describe("a visit and its events", () => {
  const session = {
    sid: "s_1",
    appId: "iaa_a",
    startedAt: "2026-09-18T10:00:00.000Z",
    endedAt: "2026-09-18T10:05:00.000Z",
    pages: 3,
    chats: 1,
    errors: 1,
    entryPath: "/pricing",
    events: [
      { t: 0, k: "page", path: "/pricing" },
      { t: 60_000, k: "click", sel: "#buy", role: "button", text: "Buy" },
      { t: 120_000, k: "error", msg: "TypeError: x is not a function" },
    ],
  };

  it("reads a stored event's `t` as milliseconds since the session started", () => {
    const visit = readVisitDetail({ session });
    expect(visit?.events.map((event) => event.at)).toEqual([
      "2026-09-18T10:00:00.000Z",
      "2026-09-18T10:01:00.000Z",
      "2026-09-18T10:02:00.000Z",
    ]);
    expect(visit?.events[1]).toMatchObject({ kind: "click", selector: "#buy", role: "button", label: "Buy" });
    expect(visit?.events[2]?.text).toContain("TypeError");
  });

  it("drops an offset it cannot place on a clock rather than drawing it in 1970", () => {
    const visit = readVisitDetail({ session: { ...session, startedAt: "" } });
    expect(visit?.events).toEqual([]);
  });

  it("reads the list newest first, whatever order it arrived in", () => {
    const rows = readVisitRows({
      sessions: [
        { sid: "a", startedAt: "2026-09-17T10:00:00.000Z" },
        { sid: "b", startedAt: "2026-09-18T10:00:00.000Z" },
      ],
      cursor: null,
    });
    expect(rows.map((row) => row.sid)).toEqual(["b", "a"]);
  });

  it("flattens a journey's sessions into one list on one clock", () => {
    const events = readJourney({
      conversationId: "webchat_ia-iaa_a-iad_b",
      appId: "iaa_a",
      deviceId: "iad_b",
      sessions: [
        { sid: "s2", startedAt: "2026-09-18T12:00:00.000Z", events: [{ t: 0, k: "page", path: "/thanks" }] },
        { sid: "s1", startedAt: "2026-09-18T10:00:00.000Z", events: [{ t: 0, k: "page", path: "/pricing" }] },
      ],
    });
    expect(events.map((event) => event.path)).toEqual(["/pricing", "/thanks"]);
  });

  it("reads the owner-signed road's own spelling into the same row", () => {
    const owner: SessionDetail = {
      sessionId: "s_owner",
      deviceId: "iad_b",
      origin: "https://shop.example",
      startedAt: "2026-09-18T10:00:00.000Z",
      lastAt: "2026-09-18T10:09:00.000Z",
      pages: 2,
      errors: 0,
      hasChat: true,
      lastPath: "/pricing",
      events: [{ t: "2026-09-18T10:01:00.000Z", k: "click", sel: "#buy", role: "button", text: "Buy" }],
    };
    const visit = visitFromSession(owner);
    expect(visit.sid).toBe("s_owner");
    expect(visit.chats).toBe(1);
    expect(visit.events[0]).toMatchObject({ kind: "click", label: "Buy", at: "2026-09-18T10:01:00.000Z" });
  });
});

describe("the same page without a workspace", () => {
  const sessions: VisitorSession[] = [
    {
      sessionId: "s1",
      deviceId: "iad_a",
      origin: "https://shop.example",
      startedAt: "2026-09-18T09:00:00.000Z",
      lastAt: "2026-09-18T09:10:00.000Z",
      pages: 4,
      errors: 1,
      hasChat: true,
      lastPath: "/pricing",
    },
    {
      sessionId: "s2",
      deviceId: "iad_a",
      origin: "https://shop.example",
      startedAt: "2026-09-18T11:00:00.000Z",
      lastAt: "2026-09-18T11:02:00.000Z",
      pages: 1,
      errors: 0,
      lastPath: "/pricing",
    },
  ];

  it("buckets the visits by day and counts a device once a day", () => {
    const stats = statsFromOwnerReads({
      sessions,
      sites: [{ origin: "https://shop.example", sessionsToday: 2, activeNow: 1, errorsToday: 1, waiting: 0, lastAt: null }],
      days: 2,
      now: Date.parse("2026-09-18T12:00:00.000Z"),
    });
    const today = stats.perDay.at(-1)!;
    expect(today.date).toBe("2026-09-18");
    expect(today.visits).toBe(2);
    expect(today.visitors).toBe(1);
    expect(today.pageViews).toBe(5);
    expect(today.chats).toBe(1);
    expect(stats.topPages).toEqual([{ path: "/pricing", count: 2 }]);
    expect(stats.now.visitors).toBe(1);
  });

  it("says nothing at all about what that road cannot know", () => {
    const stats = statsFromOwnerReads({ sessions, days: 7, now: Date.parse("2026-09-18T12:00:00.000Z") });
    // Feedback and leads live in the workspace's own inbox, and an entry path is not in a session
    // row: zero would read as "nobody sent any", which is a different fact.
    expect(stats.entryPaths).toEqual([]);
    expect(stats.totals).toBeNull();
    expect(dayKeys(7, Date.parse("2026-09-18T12:00:00.000Z"))).toHaveLength(7);
  });
});

describe("the feedback", () => {
  const items = {
    items: [
      {
        mid: "m1",
        appId: "iaa_a",
        kind: "message",
        text: "the price here is wrong",
        page: "/pricing",
        element: { selector: "#price", role: "text", label: "€19" },
        createdAt: "2026-09-18T10:02:00.000Z",
        conversationId: "webchat_ia-iaa_a-iad_b",
        deviceId: "iad_b",
      },
      {
        mid: "m2",
        appId: "iaa_a",
        kind: "message",
        text: "nice site",
        page: "/",
        element: null,
        createdAt: "2026-09-18T11:00:00.000Z",
        repliedAt: "2026-09-18T11:05:00.000Z",
        deviceId: "iad_c",
      },
    ],
    cursor: null,
  };

  it("reads the rows newest first, with or without an element", () => {
    const rows = readFeedback(items);
    expect(rows.map((row) => row.mid)).toEqual(["m2", "m1"]);
    expect(rows[1]?.element).toEqual({ selector: "#price", role: "text", label: "€19" });
    expect(rows[0]?.element).toBeNull();
    expect(rows[0]?.repliedAt).toBe("2026-09-18T11:05:00.000Z");
    // A drained item is not a handled one, and the reader must not promote one into the other.
    expect(readFeedback({ items: [{ mid: "m3", text: "x", drainedAt: "2026-09-18T11:00:00.000Z" }] })[0]?.handledAt).toBeNull();
  });

  it("finds the rows of one thread by its conversation or by its device", () => {
    const rows = readFeedback(items);
    expect(feedbackForConversation(rows, "webchat_ia-iaa_a-iad_b").map((row) => row.mid)).toEqual(["m1"]);
    expect(feedbackForConversation(rows, "webchat_ia-iaa_a-iad_c").map((row) => row.mid)).toEqual(["m2"]);
    expect(feedbackForConversation(rows, "webchat_slack_x")).toEqual([]);
  });

  it("turns a row into the journey event it always was", () => {
    const [event] = feedbackEvents(readFeedback(items).slice(1));
    expect(event).toMatchObject({ kind: "feedback", path: "/pricing", selector: "#price", text: "the price here is wrong" });
  });

  it("knows which conversation ids have a visitor behind them", () => {
    expect(isEmbedConversation("webchat_ia-iaa_a-iad_b")).toBe(true);
    expect(isEmbedConversation("webchat_site_x")).toBe(false);
    expect(embedConversation("webchat_ia-iaa_a-iad_b")).toEqual({ appId: "iaa_a", deviceId: "iad_b" });
    expect(embedConversation("webchat_ia-nodash")).toBeNull();
  });
});

describe("the thread, with the journey in it", () => {
  const message = (id: string, at: number | null, text: string): CommsMessage => ({
    id,
    who: "them",
    text,
    at,
    from: null,
  });

  it("puts each event where it happened, and the event before the sentence about it", () => {
    const rows = interleaveJourney(
      [message("m1", Date.parse("2026-09-18T10:05:00.000Z"), "is this in stock?")],
      [
        { at: "2026-09-18T10:00:00.000Z", kind: "page", path: "/pricing" },
        { at: "2026-09-18T10:05:00.000Z", kind: "click", label: "Buy" },
        { at: "2026-09-18T10:09:00.000Z", kind: "page", path: "/thanks" },
      ],
    );
    expect(rows.map((row) => row.kind)).toEqual(["event", "event", "message", "event"]);
  });

  it("keeps a message with no clock where it was rather than floating it to the top", () => {
    const rows = interleaveJourney(
      [message("m1", Date.parse("2026-09-18T10:05:00.000Z"), "first"), message("m2", null, "second")],
      [{ at: "2026-09-18T10:09:00.000Z", kind: "page", path: "/thanks" }],
    );
    expect(rows.map((row) => (row.kind === "message" ? row.message.text : row.event.path))).toEqual([
      "first",
      "second",
      "/thanks",
    ]);
  });

  it("is the messages and nothing else when the journey is hidden", () => {
    const rows = interleaveJourney([message("m1", 1, "hello")], []);
    expect(rows).toHaveLength(1);
  });
});

describe("the bars", () => {
  it("measures height from the tallest day and `y` from the top edge", () => {
    const chart = barChart([DAY("2026-09-17", { visits: 2 }), DAY("2026-09-18", { visits: 4 })], "visits", {
      width: 100,
      height: 40,
      gap: 0,
    });
    expect(chart.max).toBe(4);
    expect(chart.bars[0]).toMatchObject({ x: 0, w: 50, h: 20, y: 20 });
    expect(chart.bars[1]).toMatchObject({ x: 50, w: 50, h: 40, y: 0 });
  });

  it("draws nothing at all for a period in which nothing happened", () => {
    const chart = barChart([DAY("2026-09-18")], "visits");
    expect(chart.max).toBe(0);
    expect(chart.bars[0]?.h).toBe(0);
    expect(barChart([], "visits").bars).toEqual([]);
  });
});
