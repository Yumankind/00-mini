/**
 * THE STATS MODE: its address, and the three pages it can be (2026-09-18).
 *
 * The shaping is `site-stats.test.ts`. What is pinned here is the SCREEN, rendered through
 * `vue/server-renderer` exactly as the landing's bands are: `setup()` and the template run in node,
 * so a missing import or a state module that reaches for `window` at load time fails here rather
 * than on a deployed page.
 *
 * Three states and one rule each:
 *
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSSRApp, ref } from "vue";
import { renderToString } from "vue/server-renderer";
import { STATS_PATH, isAppUrl, isStatsUrl } from "../src/mini/nav.js";
import type { FeedbackRow, SiteStats, StatsDay, VisitRow } from "../src/lib/site-stats.js";

const day = (date: string, over: Partial<StatsDay> = {}): StatsDay => ({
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

const STATS: SiteStats = {
  days: 7,
  perDay: [day("2026-09-17", { visits: 3, visitors: 2, pageViews: 9 }), day("2026-09-18", { visits: 5, visitors: 4, pageViews: 20, feedback: 1 })],
  totals: null,
  topPages: [{ path: "/pricing", count: 11 }],
  entryPaths: [{ path: "/", count: 6 }],
  now: { visitors: 2, sessions: [] },
  apps: ["https://shop.example"],
};

const VISIT: VisitRow = {
  sid: "s_1",
  appId: "iaa_a",
  startedAt: "2026-09-18T10:00:00.000Z",
  endedAt: "2026-09-18T10:05:00.000Z",
  pages: 3,
  chats: 1,
  errors: 0,
  entryPath: "/pricing",
  events: [],
};

const FEEDBACK: FeedbackRow = {
  mid: "m1",
  appId: "iaa_a",
  kind: "message",
  text: "the price here is wrong",
  page: "/pricing",
  element: { selector: "#price", role: "text", label: "€19" },
  createdAt: "2026-09-18T10:02:00.000Z",
  handledAt: null,
  repliedAt: null,
  conversationId: "webchat_ia-iaa_a-iad_b",
  deviceId: "iad_b",
};

vi.mock("../src/state/site-stats.js", async () => {
  const { ref: r } = await import("vue");
  return {
    statsSource: r<"workspace" | "owner" | "none">("none"),
    siteStats: r<SiteStats | null>(null),
    siteVisits: r<VisitRow[]>([]),
    siteFeedback: r<FeedbackRow[]>([]),
    statsDays: r(7),
    statsLoading: r(false),
    statsError: r<string | null>(null),
    openVisitId: r<string | null>(null),
    openVisitDetail: r<VisitRow | null>(null),
    openVisitLoading: r(false),
    openSiteStats: async () => {},
    loadSiteStats: async () => {},
    setStatsDays: () => {},
    openVisit: async () => {},
    closeVisit: () => {},
  };
});

vi.mock("../src/state/activate-brain.js", async () => {
  const { ref: r } = await import("vue");
  return { activateWorkspaceId: r<string | null>(null), activateWorkspaceName: r("") };
});

vi.mock("../src/state/comms-inbox.js", () => ({ openCommsConversation: async () => {} }));
vi.mock("../src/state/destination.js", () => ({ setDestination: () => {} }));

const store = (await import("../src/state/site-stats.js")) as unknown as {
  statsSource: { value: "workspace" | "owner" | "none" };
  siteStats: { value: SiteStats | null };
  siteVisits: { value: VisitRow[] };
  siteFeedback: { value: FeedbackRow[] };
};
const brain = (await import("../src/state/activate-brain.js")) as unknown as {
  activateWorkspaceId: { value: string | null };
  activateWorkspaceName: { value: string };
};
const { default: StatsPane } = await import("../src/components/StatsPane.vue");

function shown(html: string): string {
  return html.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
}

async function render(): Promise<string> {
  return shown(await renderToString(createSSRApp(StatsPane)));
}

beforeEach(() => {
  store.statsSource.value = "none";
  store.siteStats.value = null;
  store.siteVisits.value = [];
  store.siteFeedback.value = [];
  brain.activateWorkspaceId.value = null;
  brain.activateWorkspaceName.value = "";
});

describe("where the mode lives", () => {
  it("is one of the app's own URLs, like the inbox beside it", () => {
    expect(STATS_PATH).toBe("/stats");
    expect(isStatsUrl("/stats")).toBe(true);
    expect(isStatsUrl("/stats/")).toBe(true);
    expect(isAppUrl("/stats")).toBe(true);
  });

  it("is not the landing, and is not a path that merely starts with it", () => {
    expect(isStatsUrl("/")).toBe(false);
    expect(isStatsUrl("/statshop")).toBe(false);
    expect(isStatsUrl("/stats/visits")).toBe(false);
    expect(isStatsUrl("::::")).toBe(false);
  });
});

describe("with nothing to count", () => {
  it("points at the install journey and names no price", async () => {
    const html = await render();
    expect(html).toContain("See what visitors do");
    expect(html).toContain("Add to my website");
    expect(html).not.toMatch(/[$€£]\s?\d/);
    // Nothing of the page itself: a chart with no numbers behind it is furniture.
    expect(html).not.toContain("Recent visits");
  });
});

describe("with a workspace", () => {
  beforeEach(() => {
    store.statsSource.value = "workspace";
    brain.activateWorkspaceId.value = "ws_1";
    brain.activateWorkspaceName.value = "Studio Vela";
    store.siteStats.value = STATS;
    store.siteVisits.value = [VISIT];
    store.siteFeedback.value = [FEEDBACK];
  });

  it("draws the counters, the series, the pages and the visits", async () => {
    const html = await render();
    expect(html).toContain("Studio Vela");
    expect(html).toContain("Top pages");
    expect(html).toContain("/pricing");
    expect(html).toContain("Where visits start");
    expect(html).toContain("Recent visits");
    // The bars are `<rect>`s of this app's own, one per day, and the period's ends are labelled.
    expect(html.match(/<rect /g)).toHaveLength(2);
    expect(html).toContain("2026-09-17");
    // Two people on the site right now, said beside the period rather than inside it.
    expect(html).toContain("On the site now");
  });

  it("draws a counter nobody counted nowhere at all", async () => {
    const html = await render();
    // Feedback happened once, so it is a tile; leads and tasks did not, so they are not zeros.
    expect(html).toContain("Feedback");
    expect(html).not.toContain("Leads");
    expect(html).not.toContain("Tasks");
  });

  it("lists the feedback with its page, its element and a way into the conversation", async () => {
    const html = await render();
    expect(html).toContain("Website feedback");
    expect(html).toContain("the price here is wrong");
    expect(html).toContain("/pricing");
    expect(html).toContain("€19");
    expect(html).toContain("Needs a person");
    expect(html).toContain("Open the conversation");
  });

  it("says a piece of feedback has been answered rather than leaving it open", async () => {
    store.siteFeedback.value = [{ ...FEEDBACK, repliedAt: "2026-09-18T11:00:00.000Z" }];
    const html = await render();
    expect(html).toContain("Replied");
    expect(html).not.toContain("Needs a person");
  });

  it("says so when nothing has been sent about a page", async () => {
    store.siteFeedback.value = [];
    expect(await render()).toContain("Nothing has been sent about a page yet.");
  });
});

describe("with a claimed link and no workspace", () => {
  beforeEach(() => {
    store.statsSource.value = "owner";
    store.siteStats.value = { ...STATS, entryPaths: [] };
    store.siteVisits.value = [VISIT];
  });

  it("draws the same page, without the section that road cannot serve", async () => {
    const html = await render();
    expect(html).toContain("Recent visits");
    expect(html).toContain("Top pages");
    // No feedback door and no entry paths on this road: an empty section would read as "nobody sent
    // any", which is a different fact.
    expect(html).not.toContain("Website feedback");
    expect(html).not.toContain("Where visits start");
    // And no workspace chip, because there is no workspace to name.
    expect(html).not.toContain("Studio Vela");
  });
});
