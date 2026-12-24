/**
 * THE SITES STORE — the held poll, the cursor that belongs to the question, and the routes' own shapes.
 *
 * `sites.test.ts` holds every rule that can be a pure function. This holds the two that cannot:
 *
 *  1. **ONE HELD REQUEST AT A TIME.** `/sessions?wait=25` keeps a connection open for twenty-five
 *     seconds. Nothing is delivered by it — unlike the inbox drain, two of these would lose no items —
 *     but two held connections per open site, four sites deep, is a browser's connection budget spent
 *     on a list nobody is reading. The loop is `createLiveDrain`'s, and this pins that it is used the
 *     way the drain uses it: the next request is only asked for once the last has ANSWERED.
 *  2. **THE CURSOR BELONGS TO THE QUESTION.** `since` means "what is new since the page I already
 *     have". The wire has a `limit`, so a first page assembled for "All" can be sixty visitors who
 *     never typed while "Talked" has plenty further back — filtering that page would show an empty
 *     list for a site with traffic. Changing the site or the segment therefore throws the cursor away
 *     and asks again from the beginning, KEEPING the rows already on screen.
 *
 * Plus the three reads' own request shapes, because a loop is only as good as the request it makes.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, ref } from "vue";
import type { Conversation, HandledMarks } from "../src/lib/inbox.js";
import type {
  ErrorRow,
  RegistryResult,
  SessionDetail,
  SessionsPage,
  SitesAnswer,
  VisitorSession,
} from "../src/registry/client.js";

/** Every request the store made, and the answers a test hands back one at a time. */
const wire = {
  sessionCalls: [] as { origin?: string; since?: string | null; limit?: number; wait?: number }[],
  /** Held open, so the loop can be caught with a request still in the air. */
  pending: [] as ((page: SessionsPage) => void)[],
  siteCalls: 0,
  sites: { sites: [] } as SitesAnswer,
  sitesRefuse: false,
  sessionBodies: {} as Record<string, SessionDetail>,
  errors: [] as ErrorRow[],
  errorCalls: 0,
  bodyCalls: 0,
};

const refusal = { ok: false as const, code: "not_found", message: "off", status: 404 };

vi.mock("../src/state/registry.js", () => {
  const conversations = ref<Conversation[]>([]);
  return {
    registryConversations: computed(() => conversations.value),
    isClaimed: computed(() => true),
    registryClient: () => ({
      async listSites(): Promise<RegistryResult<SitesAnswer>> {
        wire.siteCalls += 1;
        return wire.sitesRefuse ? refusal : { ok: true, value: wire.sites };
      },
      async listSessions(opts: { origin?: string; since?: string | null; limit?: number; wait?: number } = {}) {
        wire.sessionCalls.push(opts);
        return await new Promise<RegistryResult<SessionsPage>>((resolve) => {
          wire.pending.push((page) => resolve({ ok: true, value: page }));
        });
      },
      async getSession(sessionId: string): Promise<RegistryResult<SessionDetail>> {
        wire.bodyCalls += 1;
        const body = wire.sessionBodies[sessionId];
        return body ? { ok: true, value: body } : refusal;
      },
      async listErrors(): Promise<RegistryResult<ErrorRow[]>> {
        wire.errorCalls += 1;
        return { ok: true, value: wire.errors };
      },
    }),
    __conversations: conversations,
  };
});

vi.mock("../src/state/website-thread.js", () => {
  const handled = ref<HandledMarks>({});
  return { inboxHandled: computed(() => handled.value), __handled: handled };
});

const store = await import("../src/state/sites.js");

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function session(over: Partial<VisitorSession> = {}): VisitorSession {
  return {
    sessionId: "s1",
    deviceId: "iad_a",
    origin: "https://shop.example",
    startedAt: "2026-09-12T11:50:00.000Z",
    lastAt: "2026-09-12T11:58:00.000Z",
    lastPath: "/pricing",
    ...over,
  };
}

/** Answer the request that is in flight; nothing else in this file makes the loop turn. */
function answer(page: Partial<SessionsPage> = {}): void {
  wire.pending.shift()?.({ sessions: [], cursor: null, ...page });
}

beforeEach(() => {
  store.resetSitesState();
  wire.sessionCalls = [];
  wire.pending = [];
  wire.siteCalls = 0;
  wire.sites = { sites: [] };
  wire.sitesRefuse = false;
  wire.sessionBodies = {};
  wire.errors = [];
  wire.errorCalls = 0;
  wire.bodyCalls = 0;
});

describe("opening a site", () => {
  it("asks for that origin, holds the request, and asks again only once it has answered", async () => {
    store.openSite("https://shop.example");
    await settle();
    expect(wire.sessionCalls).toHaveLength(1);
    expect(wire.sessionCalls[0]).toMatchObject({ origin: "https://shop.example", wait: 25, limit: store.SESSIONS_PAGE });

    // Still one while the first is in the air — this is the whole point of the loop.
    await settle();
    await settle();
    expect(wire.sessionCalls).toHaveLength(1);

    answer({ sessions: [session()], cursor: "2026-09-12T11:58:00.000Z" });
    await settle();
    expect(wire.sessionCalls).toHaveLength(2);
    // The cursor the page handed back rides on the next request.
    expect(wire.sessionCalls[1].since).toBe("2026-09-12T11:58:00.000Z");
    store.closeSite();
  });

  it("puts the page into the visitor list for that site", async () => {
    store.openSite("https://shop.example");
    await settle();
    answer({ sessions: [session(), session({ sessionId: "s2", deviceId: "iad_b", lastAt: "2026-09-12T11:59:00.000Z" })] });
    await settle();
    expect(store.siteVisitors.value.map((row) => row.deviceId)).toEqual(["iad_b", "iad_a"]);
    expect(store.siteOpenHost.value).toBe("shop.example");
    store.closeSite();
  });

  it("is idempotent: pressing the open row again does not throw the list away and ask afresh", async () => {
    store.openSite("https://shop.example");
    await settle();
    answer({ sessions: [session()] });
    await settle();
    const before = wire.sessionCalls.length;
    store.openSite("https://shop.example");
    await settle();
    expect(wire.sessionCalls).toHaveLength(before);
    expect(store.siteVisitors.value).toHaveLength(1);
    store.closeSite();
  });

  it("stops the loop when the sidebar goes back — the poll is the VIEW's lifetime", async () => {
    store.openSite("https://shop.example");
    await settle();
    expect(store.sitesListening.value).toBe(true);
    store.closeSite();
    answer({ sessions: [] });
    await settle();
    await settle();
    expect(store.sitesListening.value).toBe(false);
    expect(wire.sessionCalls).toHaveLength(1);
    expect(store.siteOpen.value).toBeNull();
  });

  it("drops a page whose site the person has already left, rather than merging it into another list", async () => {
    store.openSite("https://shop.example");
    await settle();
    store.closeSite();
    // The held request answers AFTER Back, which is ordinary inside a twenty-five second hold.
    answer({ sessions: [session()] });
    await settle();
    store.openSite("https://blog.example");
    await settle();
    expect(store.siteVisitors.value).toEqual([]);
    store.closeSite();
  });
});

describe("the segment resets the cursor and keeps the rows", () => {
  it("asks again from the beginning, with the list still on screen", async () => {
    store.openSite("https://shop.example");
    await settle();
    answer({ sessions: [session({ hasChat: true })], cursor: "2026-09-12T11:58:00.000Z" });
    await settle();
    expect(wire.sessionCalls[1].since).toBe("2026-09-12T11:58:00.000Z");

    store.setVisitorFilter("talked");
    await settle();
    const latest = wire.sessionCalls[wire.sessionCalls.length - 1];
    // `null`, which is what `client.ts` drops from the query — the request genuinely carries no cursor.
    expect(latest.since).toBeFalsy();
    // The rows already fetched are NOT thrown away: the reset is not a flash of nothing.
    expect(store.siteVisitors.value).toHaveLength(1);
    expect(store.siteVisitorsFiltered.value).toHaveLength(1);
    store.closeSite();
  });

  it("filters what is on screen, and counts each segment for the chips", async () => {
    store.openSite("https://shop.example");
    await settle();
    answer({
      sessions: [
        session({ sessionId: "s1", deviceId: "iad_quiet" }),
        session({ sessionId: "s2", deviceId: "iad_chatty", hasChat: true }),
        session({ sessionId: "s3", deviceId: "iad_broken", errors: 2 }),
      ],
    });
    await settle();
    expect(store.visitorCounts.value).toMatchObject({ all: 3, talked: 1, person: 0, errors: 1 });
    store.setVisitorFilter("errors");
    expect(store.siteVisitorsFiltered.value.map((r) => r.deviceId)).toEqual(["iad_broken"]);
    store.closeSite();
  });

  it("does nothing at all when the segment pressed is the one already showing", async () => {
    store.openSite("https://shop.example");
    await settle();
    answer({ sessions: [] });
    await settle();
    const before = wire.sessionCalls.length;
    store.setVisitorFilter("all");
    await settle();
    expect(wire.sessionCalls).toHaveLength(before);
    store.closeSite();
  });

  it("starts every site on All, so a segment left on one site does not hide another's traffic", async () => {
    store.openSite("https://shop.example");
    store.setVisitorFilter("person");
    await settle();
    store.openSite("https://blog.example");
    expect(store.visitorFilter.value).toBe("all");
    store.closeSite();
  });
});

describe("a site opened under a bare host, and the origin that arrives later", () => {
  /**
   * FOUND LIVE, 2026-09-12. A site row is a merge, and its two halves spell a website differently: the
   * wire sends `https://shop.example` and the agent's own `escalations/` folder only ever knew the HOST.
   * A row drawn before `/sites` answered therefore carried `shop.example`, `?origin=shop.example` matched
   * nothing at the worker, and a site with five visitors opened as a site with three — the three being
   * the conversations, the two missing ones having only ever browsed. Nothing said anything was wrong.
   */
  it("asks with whatever the row had, then again with the origin the moment /sites answers", async () => {
    const stop = store.startSitesWatch();
    store.openSite("shop.example");
    await settle();
    expect(wire.sessionCalls[0].origin).toBe("shop.example");
    answer({ sessions: [], cursor: "2026-09-12T11:00:00.000Z" });
    await settle();

    wire.sites = {
      sites: [{ origin: "https://shop.example", sessionsToday: 4, activeNow: 0, errorsToday: 0, waiting: 0, lastAt: null }],
    };
    await store.refreshSites();
    await settle();

    const latest = wire.sessionCalls[wire.sessionCalls.length - 1];
    expect(latest.origin).toBe("https://shop.example");
    // The cursor goes with the question: the page it came from was a page for a question the worker
    // did not understand, which is to say no page at all.
    expect(latest.since).toBeFalsy();
    store.closeSite();
    stop();
  });

  it("resolves a host to the origin the wire knows, and leaves an unknown one as it stands", async () => {
    wire.sites = {
      sites: [{ origin: "https://shop.example", sessionsToday: 0, activeNow: 0, errorsToday: 0, waiting: 0, lastAt: null }],
    };
    await store.refreshSites();
    expect(store.originForSite("shop.example")).toBe("https://shop.example");
    expect(store.originForSite("https://shop.example")).toBe("https://shop.example");
    expect(store.originForSite("blog.example")).toBe("blog.example");
    expect(store.originForSite(null)).toBeNull();
  });
});

describe("a refusal is not an empty website", () => {
  it("keeps the rows and says telemetry is off rather than reporting zero visitors", async () => {
    store.openSite("https://shop.example");
    await settle();
    answer({ sessions: [session()] });
    await settle();
    expect(store.siteVisitors.value).toHaveLength(1);

    // The next hold refuses — the loop backs off, and the list is exactly as it was.
    wire.pending.shift()?.({ sessions: [], cursor: null });
    await settle();
    expect(store.siteVisitors.value).toHaveLength(1);
    store.closeSite();
  });

  it("marks the module dark when /sites refuses, which is what makes a zero unsayable", async () => {
    wire.sitesRefuse = true;
    await store.refreshSites();
    expect(store.sitesTelemetryOff.value).toBe(true);
    expect(store.siteList.value).toEqual([]);
  });

  it("draws the sites when it answers, and stops saying the module is dark", async () => {
    wire.sites = {
      sites: [{ origin: "https://shop.example", sessionsToday: 4, activeNow: 1, errorsToday: 0, waiting: 0, lastAt: null }],
    };
    await store.refreshSites();
    expect(store.sitesTelemetryOff.value).toBe(false);
    expect(store.siteList.value.map((row) => row.host)).toEqual(["shop.example"]);
    expect(store.sitesAskedOnce.value).toBe(true);
  });
});

describe("one session's journey", () => {
  it("is fetched once and then held: a record of something that already happened", async () => {
    wire.sessionBodies.s1 = { ...session(), events: [{ t: "2026-09-12T11:50:00.000Z", k: "page", path: "/" }] };
    const first = await store.loadSession("s1");
    expect(first?.events).toHaveLength(1);
    expect(store.sessionBody("s1")).toEqual(first);
    expect(wire.bodyCalls).toBe(1);
    // A second ask is the cache, not a request — a segment press must not cost a round trip.
    expect(await store.loadSession("s1")).toEqual(first);
    expect(wire.bodyCalls).toBe(1);
  });

  it("answers null for a session the worker will not give, and says telemetry is off", async () => {
    expect(await store.loadSession("gone")).toBeNull();
    expect(store.sitesTelemetryOff.value).toBe(true);
    expect(store.sessionBody("gone")).toBeNull();
    expect(store.sessionBody(null)).toBeNull();
  });

  it("finds a visitor's sessions wherever the timeline was opened from", async () => {
    store.openSite("https://shop.example");
    await settle();
    answer({ sessions: [session({ sessionId: "s1", lastAt: "2026-09-12T11:00:00.000Z" }), session({ sessionId: "s2" })] });
    await settle();
    // Newest visit first, which is the order the timeline's session segment shows them in.
    expect(store.sessionsForDevice("iad_a").map((s) => s.sessionId)).toEqual(["s2", "s1"]);
    expect(store.sessionsForDevice("iad_nobody")).toEqual([]);
    expect(store.sessionsForDevice(null)).toEqual([]);
    store.closeSite();
  });

  it("asks ONCE for a visitor opened with no site behind it (⌘K, a toast, a task card)", async () => {
    void store.ensureSessionsFor("iad_a", "https://shop.example");
    await settle();
    expect(wire.sessionCalls).toHaveLength(1);
    // No `wait`: this is one page, not a loop.
    expect(wire.sessionCalls[0].wait).toBeUndefined();
    answer({ sessions: [session()] });
    await settle();
    expect(store.sessionsForDevice("iad_a")).toHaveLength(1);

    await store.ensureSessionsFor("iad_a", "https://shop.example");
    expect(wire.sessionCalls).toHaveLength(1);
  });

  it("costs nothing when there is no origin to ask about", async () => {
    await store.ensureSessionsFor("iad_a", null);
    expect(wire.sessionCalls).toHaveLength(0);
  });
});

describe("the errors", () => {
  it("comes back newest first", async () => {
    wire.errors = [
      { hash: "h1", message: "old", count: 1, firstAt: "2026-09-11T10:00:00.000Z", lastAt: "2026-09-11T10:00:00.000Z" },
      { hash: "h2", message: "new", count: 9, firstAt: "2026-09-12T10:00:00.000Z", lastAt: "2026-09-12T11:00:00.000Z" },
    ];
    await store.refreshErrors();
    expect(store.siteErrors.value.map((row) => row.hash)).toEqual(["h2", "h1"]);
    expect(store.siteErrorsBusy.value).toBe(false);
    expect(wire.errorCalls).toBe(1);
  });
});
