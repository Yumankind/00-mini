/**
 * Three layers, in the order they decide anything: the pure rules (`lib/comms-inbox.ts`) over plain
 * values with no network at all; the store (`state/comms-inbox.ts`) driven by a fake worker and an
 * owned agent stood up exactly as `activate-brain.test.ts` does it; and the pane, rendered through
 * `vue/server-renderer` so a missing import or a module that touches `window` at load time fails
 * here rather than on a deployed page.
 *
 * THE FAKE WORKER is `activate-brain.test.ts`'s, routing table and all: keyed `"<METHOD> <path>"`,
 * recording the auth header of every call. It is copied rather than shared because that file's rig
 * also stands up a brain picker, a model catalogue and a vault full of device tokens, none of which
 * this screen has anything to do with — and a rig two suites pull in opposite directions is a rig
 * that grows a flag per suite.
 *
 * WHAT IS WORTH PINNING, and all of it is something a person would notice:
 *
 *  1. **The auth header on every door.** The inbox is `/v1` and `/v1` verifies only the session JWT.
 *     Sending the internal one is a 401 on a credential this browser holds, it is a mistake that
 *     already shipped once (see the commit that added `mintSessionJwt`), and a route table keyed on
 *     the path cannot catch it. So the header is asserted per call, not just the sequence.
 *  2. **The door each channel opens.** Several of the obvious conversation routes refuse a session
 *     caller by design. The ones this side may knock on are not the ones a reader reaches for first,
 *     which is exactly why they are a test and not a comment.
 *  3. **The gate.** Three states, decided from the activation's own facts, and never a guess.
 *  4. **Nothing is sent that nobody pressed Send on.** The draft is text handed to a callback.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSSRApp, shallowRef } from "vue";
import { renderToString } from "vue/server-renderer";
import {
  COMMS_DRAFT_PROMPT,
  COMMS_FILTERS,
  channelOf,
  commsDraftContext,
  cursorFor,
  filterCommsRows,
  matchesQuery,
  mergeCommsRows,
  readCommsRow,
  readCommsRows,
  readReceiptPath,
  readThreadMessages,
  replyBody,
  replyDoor,
  rowBadge,
  sortCommsRows,
  threadDoor,
  timeOf,
  unreadTotal,
  type CommsRow,
} from "../src/lib/comms-inbox.js";
import { WEBCHAT_THREAD_LIMIT, webchatThreadPath } from "../src/lib/comms-api.js";
import { INBOX_PATH, isAppUrl, isInboxUrl } from "../src/mini/nav.js";

// ── The rig ─────────────────────────────────────────────────────────────────────────────────────

interface Handle {
  id: string;
  peer: string;
  provider: unknown;
  readiness: { ready: boolean; reason?: string };
}

/** The owned agent, as much of it as this screen touches: a vault with a session in it, and a run. */
const fake = {
  settingsValue: { selected: "auto" } as Record<string, unknown>,
  handles: [] as Handle[],
  sealed: new Map<string, string>(),
  settings: () => fake.settingsValue,
  async saveSettings(next: Record<string, unknown>) {
    fake.settingsValue = next;
  },
  async providers() {
    return fake.handles;
  },
  async refreshBrains() {
    return fake.handles;
  },
  vault: {
    unlocked: true,
    async set(name: string, value: string) {
      fake.sealed.set(name, value);
    },
    async get(name: string) {
      return fake.sealed.get(name) ?? "";
    },
    async remove(name: string) {
      fake.sealed.delete(name);
    },
  },
  localBrain: () => ({ choice: null, picker: true, base: "https://dl.0-0.chat/litert", available: true }),
};

vi.mock("../src/state/agent.js", () => ({ agent: shallowRef(fake) }));

/**
 * THE RUN IS STUBBED WHOLE, at `state/conversation.ts`, and not at the runtime beneath it.
 *
 * What this screen owes the draft button is one call and one contract: a prompt, a run context, a
 * stream of text, and nothing written anywhere. `runHidden` IS that contract and it has its own test
 * (`reply-draft.test.ts` pins the four things about it that matter). Standing up a whole runtime here
 * to watch it be called would be testing that file from this one.
 */
const runs: { prompt: string; context: string | null }[] = [];
let runAnswer: { text: string; providerId: string | null; blocked: string | null; error: string | null } = {
  text: "a draft",
  providerId: "local",
  blocked: null,
  error: null,
};
/**
 * A GATE BETWEEN THE RUN STARTING AND THE FIRST TOKEN ARRIVING. Resolved by default, so every test
 * but one sees an instant draft; held by the walk-away test, because a draft that has already
 * finished streaming is a draft nobody can walk away from, and walking away is the whole rule.
 */
let runGate: Promise<void> = Promise.resolve();
vi.mock("../src/state/conversation.js", () => ({
  runHidden: async (options: { prompt: string; context: string | null; onText?: (t: string) => void }) => {
    runs.push({ prompt: options.prompt, context: options.context });
    await runGate;
    if (runAnswer.text) options.onText?.(runAnswer.text);
    return runAnswer;
  },
}));

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  },
});

const { resetConnections } = await import("../src/state/connections.js");
const { refreshFacts, resetActivateBrain } = await import("../src/state/activate-brain.js");
const { OVERBLAST_SESSION_SECRET, resetOverblastAccount } = await import("../src/state/overblast-account.js");
const {
  COMMS_POLL_MS,
  closeCommsConversation,
  commsDrafting,
  commsError,
  commsGate,
  commsOpenRow,
  commsPartial,
  commsReplyDoor,
  commsRows,
  commsSendError,
  commsShownRows,
  commsHasJourney,
  commsThread,
  commsThreadError,
  commsThreadRows,
  commsUnreadCount,
  toggleCommsJourney,
  draftCommsReply,
  loadComms,
  openCommsConversation,
  openCommsInbox,
  pollComms,
  resetCommsInbox,
  sendCommsReply,
  setCommsChannel,
  setCommsQuery,
  toggleCommsUnreadOnly,
} = await import("../src/state/comms-inbox.js");
const CommsInboxPane = (await import("../src/components/CommsInboxPane.vue")).default;

const CID = "ws-a";
const SESSION = "obs_abcdefgh.0123456789";
const JWT = "eyJ.header.signature";
const SESSION_JWT = "eyJ.session.signature";

interface Seen {
  key: string;
  url: string;
  body: Record<string, unknown> | null;
  auth: string | null;
}

let seen: Seen[] = [];

function server(routes: Record<string, unknown>): typeof globalThis.fetch {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const method = (init?.method ?? "GET").toUpperCase();
    const key = `${method} ${new URL(url).pathname}`;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    seen.push({
      key,
      url: String(url),
      body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null,
      auth: headers.authorization ?? null,
    });
    const route = routes[key];
    if (route === undefined) {
      return { ok: false, status: 404, text: async () => JSON.stringify({ error: `no route for ${key}` }) };
    }
    const pair = Array.isArray(route) && typeof route[0] === "number" ? (route as [number, unknown]) : null;
    const status = pair ? pair[0] : 200;
    const body = pair ? pair[1] : route;
    return { ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) };
  }) as unknown as typeof globalThis.fetch;
}

/** One conversation on the wire, in the shape the worker's verbatim Firestore element has. */
function wireRow(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "conv_1",
    platform: "instagram",
    contactName: "Ada",
    username: "@ada",
    lastMessage: "do you ship to Ireland?",
    lastMessageAt: "2026-09-18T10:00:00.000Z",
    unreadCount: 2,
    ...over,
  };
}

/** The routes the sign-in needs, plus whatever the inbox call under test needs on top. */
function worker(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    "POST /auth/access-token": { token: JWT, expiresIn: 3600 },
    "POST /v1/session-token": { token: SESSION_JWT, expiresAt: Math.floor(Date.now() / 1000) + 3600, computers: {} },
    "GET /api/account/workspaces": { workspaces: [{ id: CID, name: "My agents", role: "owner", status: "active" }] },
    [`GET /api/computers/${CID}/ai-credits`]: {
      computerId: CID,
      aiCreditsBalanceCents: { workspace: 250, account: 1000, total: 1250 },
      aiCreditPacks: [],
      currency: "usd",
    },
    [`GET /api/computers/${CID}/compute-usage`]: { plan: "overblast", creditsIncludedCents: 1000, creditsRemainingCents: 640 },
    "GET /v1/addons/allowance": {
      features: [
        { feature: "social", active: true, status: "active", planExpiresAt: null },
        { feature: "phone", active: false, status: "none", planExpiresAt: null },
      ],
    },
    "GET /v1/conversations": { conversations: [wireRow()] },
    ...over,
  };
}

/** A browser signed in, with a workspace whose channels are live. */
async function connected(over: Record<string, unknown> = {}): Promise<void> {
  fake.sealed.set(OVERBLAST_SESSION_SECRET, SESSION);
  vi.stubGlobal("fetch", server(worker(over)));
  await refreshFacts();
}

beforeEach(() => {
  store.clear();
  seen = [];
  runs.length = 0;
  runAnswer = { text: "a draft", providerId: "local", blocked: null, error: null };
  runGate = Promise.resolve();
  resetCommsInbox();
  resetActivateBrain();
  resetConnections();
  resetOverblastAccount();
  fake.sealed.clear();
  fake.vault.unlocked = true;
});

afterEach(() => {
  resetCommsInbox();
  resetActivateBrain();
  resetConnections();
  resetOverblastAccount();
  vi.unstubAllGlobals();
});

// ── The route ───────────────────────────────────────────────────────────────────────────────────

describe("where the mode lives", () => {
  it("is one of the app's own URLs, so the agent and the vault are already there", () => {
    expect(INBOX_PATH).toBe("/inbox");
    expect(isInboxUrl("/inbox")).toBe(true);
    expect(isInboxUrl("/inbox/")).toBe(true);
    // THE APP, not a sixth screen: the credential it reads with is sealed behind the vault gate and
    // the agent it offers for a draft is this one, booted.
    expect(isAppUrl("/inbox")).toBe(true);
  });

  it("is not the landing, and is not any path that merely starts with it", () => {
    expect(isInboxUrl("/")).toBe(false);
    expect(isInboxUrl("/inboxes")).toBe(false);
    expect(isInboxUrl("/inbox/thread")).toBe(false);
    expect(isInboxUrl("::::")).toBe(false);
  });
});

// ── The rows ────────────────────────────────────────────────────────────────────────────────────

describe("reading a conversation off the wire", () => {
  it("derives the channel from the platform, the way the worker's own `conversationKindOf` does", () => {
    expect(channelOf("email")).toBe("email");
    expect(channelOf("website")).toBe("webchat");
    expect(channelOf("phone")).toBe("phone");
    expect(channelOf("instagram")).toBe("social");
    // An unknown platform is social, which is that function's default and the only answer that keeps
    // a new channel's messages VISIBLE rather than hiding them behind a chip nobody can select.
    expect(channelOf("some-new-network")).toBe("social");
    expect(channelOf(undefined)).toBe("social");
  });

  it("prefers the channel the worker stated, because the whole list feed does not stamp one", () => {
    // `enrichConversationRows` stamps `channel` on `/unread` and `/changed`; `GET /conversations`
    // serves the stored document, and a document hydrated before that field existed has none.
    expect(channelOf("something-odd", "email")).toBe("email");
    expect(readCommsRow(wireRow({ platform: "", channel: "webchat" }))?.channel).toBe("webchat");
  });

  it("names the correspondent by what they asked to be called, in that order", () => {
    expect(readCommsRow(wireRow())?.name).toBe("Ada");
    expect(readCommsRow(wireRow({ contactName: "" }))?.name).toBe("@ada");
    expect(readCommsRow(wireRow({ contactName: "", username: "", email: "a@b.c" }))?.name).toBe("a@b.c");
    expect(readCommsRow(wireRow({ contactName: "", username: "", email: "", phoneNumber: "+351" }))?.name).toBe("+351");
    // Nothing at all still draws: the channel's own word, never a blank line.
    expect(readCommsRow({ id: "c", platform: "email" })?.name).toBe("Email");
  });

  it("never repeats the name as the handle", () => {
    const row = readCommsRow(wireRow({ contactName: "", username: "", email: "a@b.c" }));
    expect(row?.name).toBe("a@b.c");
    expect(row?.handle).toBeNull();
    expect(readCommsRow(wireRow())?.handle).toBe("@ada");
  });

  it("drops a row with no id, and nothing else", () => {
    // An id is not a thing the screen SHOWS — it is the address of the thread, the read receipt and
    // the reply. A row that cannot be opened only wastes a press.
    expect(readCommsRow(wireRow({ id: "" }))).toBeNull();
    expect(readCommsRow(null)).toBeNull();
    expect(readCommsRow("not an object")).toBeNull();
    // Everything else has a fallback.
    expect(readCommsRow({ id: "c" })).toMatchObject({ id: "c", preview: "", at: null, unread: 0 });
  });

  it("reads an email row's thread and subject, which the worker joins on at hydration", () => {
    const row = readCommsRow(
      wireRow({ platform: "email", contactName: "", username: "", fromEmail: "ada@example.com", threadId: "th_9", subject: "Delivery" }),
    );
    expect(row).toMatchObject({ channel: "email", name: "ada@example.com", threadId: "th_9", subject: "Delivery" });
  });

  it("counts the unread as a number whatever the wire sent", () => {
    expect(readCommsRow(wireRow({ unreadCount: undefined }))?.unread).toBe(0);
    expect(readCommsRow(wireRow({ unreadCount: "3" }))?.unread).toBe(0);
    expect(readCommsRow(wireRow({ unreadCount: -4 }))?.unread).toBe(0);
    expect(readCommsRow(wireRow({ unreadCount: 2.6 }))?.unread).toBe(3);
  });

  it("reads a clock however it was spelled, and calls an unreadable one null", () => {
    expect(timeOf("2026-09-18T10:00:00.000Z")).toBe(Date.parse("2026-09-18T10:00:00.000Z"));
    expect(timeOf(1_700_000_000_000)).toBe(1_700_000_000_000);
    expect(timeOf("whenever")).toBeNull();
    expect(timeOf(null)).toBeNull();
  });

  it("sorts the whole answer newest first rather than trusting the feed's order", () => {
    // `/unread` is openly ordered fewest-unread-first, and this screen merges it with `/changed`. A
    // list whose order depends on which read answered last reshuffles under a cursor.
    const rows = readCommsRows({
      conversations: [
        wireRow({ id: "a", lastMessageAt: "2026-09-18T09:00:00.000Z" }),
        wireRow({ id: "b", lastMessageAt: "2026-09-18T11:00:00.000Z" }),
        wireRow({ id: "c", lastMessageAt: undefined, lastSeenAt: undefined, updatedAt: undefined }),
      ],
    });
    expect(rows.map((r) => r.id)).toEqual(["b", "a", "c"]);
  });

  it("takes a bare array too, and a body that is not a list at all", () => {
    expect(readCommsRows([wireRow()]).length).toBe(1);
    expect(readCommsRows({})).toEqual([]);
    expect(readCommsRows(null)).toEqual([]);
  });
});

// ── The badge ───────────────────────────────────────────────────────────────────────────────────

describe("the badge on a row", () => {
  it("names the platform only when the channel does not already say it", () => {
    expect(rowBadge(readCommsRow(wireRow())!)).toBe("Social · instagram");
    // "Email · email" and "Phone · phone" are the same word twice: those platforms ARE their channel.
    expect(rowBadge(readCommsRow(wireRow({ platform: "email" }))!)).toBe("Email");
    expect(rowBadge(readCommsRow(wireRow({ platform: "phone" }))!)).toBe("Phone");
    expect(rowBadge(readCommsRow(wireRow({ platform: "website" }))!)).toBe("Web chat");
  });

  it("offers All and the four channels as the chip row", () => {
    expect(COMMS_FILTERS).toEqual([null, "email", "social", "phone", "webchat"]);
  });
});

// ── Filtering and searching ─────────────────────────────────────────────────────────────────────

describe("the filters over the loaded rows", () => {
  const rows = [
    readCommsRow(wireRow({ id: "s", platform: "instagram", contactName: "Ada", lastMessage: "delivery to Cork?" }))!,
    readCommsRow(wireRow({ id: "e", platform: "email", contactName: "", fromEmail: "bo@x.io", subject: "Invoice", unreadCount: 0 }))!,
    readCommsRow(wireRow({ id: "p", platform: "phone", contactName: "", phoneNumber: "+351911", unreadCount: 0 }))!,
  ];

  it("narrows to one channel, and All narrows to nothing", () => {
    expect(filterCommsRows(rows, { channel: "email", query: "", unreadOnly: false }).map((r) => r.id)).toEqual(["e"]);
    expect(filterCommsRows(rows, { channel: null, query: "", unreadOnly: false }).length).toBe(3);
  });

  it("keeps only what is unread when the toggle is on", () => {
    expect(filterCommsRows(rows, { channel: null, query: "", unreadOnly: true }).map((r) => r.id)).toEqual(["s"]);
    expect(unreadTotal(rows)).toBe(1);
  });

  it("searches names, handles, subjects and previews, and every word must land somewhere", () => {
    expect(matchesQuery(rows[0]!, "ada")).toBe(true);
    expect(matchesQuery(rows[0]!, "CORK")).toBe(true);
    expect(matchesQuery(rows[1]!, "invoice")).toBe(true);
    expect(matchesQuery(rows[2]!, "911")).toBe(true);
    // Each word may match a DIFFERENT field: "ada delivery" is how a person searches an inbox, and a
    // single-substring search over the four fields joined would fail it.
    expect(matchesQuery(rows[0]!, "ada delivery")).toBe(true);
    expect(matchesQuery(rows[0]!, "ada invoice")).toBe(false);
    expect(matchesQuery(rows[0]!, "   ")).toBe(true);
  });

  it("applies all three at once", () => {
    expect(
      filterCommsRows(rows, { channel: "social", query: "cork", unreadOnly: true }).map((r) => r.id),
    ).toEqual(["s"]);
    expect(filterCommsRows(rows, { channel: "email", query: "cork", unreadOnly: false })).toEqual([]);
  });
});

// ── The cursor ──────────────────────────────────────────────────────────────────────────────────

describe("the watermark and the merge", () => {
  it("is the newest thing seen, as ISO, and null when nothing carries a clock", () => {
    const rows = readCommsRows({
      conversations: [wireRow({ id: "a", lastMessageAt: "2026-09-18T09:00:00.000Z" }), wireRow({ id: "b" })],
    });
    expect(cursorFor(rows)).toBe("2026-09-18T10:00:00.000Z");
    // NULL IS A REAL ANSWER. `/changed` refuses a missing `since` by name rather than defaulting it,
    // because every candidate default is a lie a client would act on.
    expect(cursorFor([])).toBeNull();
  });

  it("replaces a row by id and appends one it has never seen", () => {
    const first = readCommsRows({ conversations: [wireRow({ id: "a", unreadCount: 1 })] });
    const moved = readCommsRows({
      conversations: [
        wireRow({ id: "a", unreadCount: 5, lastMessage: "and one more thing", lastMessageAt: "2026-09-18T12:00:00.000Z" }),
        wireRow({ id: "b", lastMessageAt: "2026-09-18T11:00:00.000Z" }),
      ],
    });
    const merged = mergeCommsRows(first, moved);
    expect(merged.map((r) => r.id)).toEqual(["a", "b"]);
    // The INCOMING copy wins: keeping the older one because it arrived first is how a poll produces
    // a list that never changes.
    expect(merged[0]).toMatchObject({ unread: 5, preview: "and one more thing" });
  });

  it("changes nothing when nothing moved", () => {
    const rows = readCommsRows({ conversations: [wireRow()] });
    expect(mergeCommsRows(rows, [])).toBe(rows);
  });

  it("sorts with no clock last rather than first", () => {
    const rows: CommsRow[] = [
      { ...readCommsRow(wireRow({ id: "n" }))!, at: null },
      readCommsRow(wireRow({ id: "d" }))!,
    ];
    expect(sortCommsRows(rows).map((r) => r.id)).toEqual(["d", "n"]);
  });
});

// ── The doors ───────────────────────────────────────────────────────────────────────────────────

describe("which worker door a channel opens", () => {
  const social = readCommsRow(wireRow())!;
  const webchat = readCommsRow(wireRow({ id: "wc", platform: "website" }))!;
  const email = readCommsRow(wireRow({ id: "em", platform: "email", threadId: "th_9" }))!;
  const phone = readCommsRow(wireRow({ id: "ph", platform: "phone" }))!;

  it("sends social to the computer-scoped proxy, NOT to the key-only route", () => {
    // `/v1/conversations/:id/messages` is the obvious spelling and is the one that refuses us: it
    // answers a session caller `401 This endpoint requires a workspace-scoped API key` by design.
    expect(threadDoor(social, CID)).toEqual({ kind: "social", path: `/v1/w/conversations/conv_1/messages?computerId=${CID}` });
    expect(replyDoor(social, CID)).toEqual({ kind: "social", path: `/v1/w/dm/conv_1?computerId=${CID}` });
  });

  /**
   * A WEB CHAT IS READ FROM THE WORKSPACE'S OWN TRANSCRIPT and answered through the DM door.
   *
   * The conversation happened on the workspace's own website, so there is no provider holding it and
   * the social proxy has nothing to forward. The worker now serves the stored transcript to a
   * session caller directly; the reply still goes out the way the visitor's widget is served.
   */
  it("reads a web chat from the transcript door, and still replies through the DM one", () => {
    const stored = readCommsRow(wireRow({ id: "webchat_ia-1", platform: "website" }))!;
    expect(threadDoor(stored, CID)).toEqual({
      kind: "webchat",
      path: `/v1/w/webchat/conversations/webchat_ia-1/messages?computerId=${CID}&limit=50`,
    });
    expect(replyDoor(stored, CID)).toEqual({ kind: "social", path: `/v1/w/dm/webchat_ia-1?computerId=${CID}` });
  });

  it("keeps the old door for a web chat row whose id is not a `webchat_` one", () => {
    // The route answers `400 not_webchat` to anything else, and the channel is DERIVED from the
    // `website` platform — so a row minted before the prefix existed keeps the door it has always
    // had rather than earning a refusal.
    expect(threadDoor(webchat, CID)).toEqual({ kind: "social", path: `/v1/w/conversations/wc/messages?computerId=${CID}` });
  });

  it("builds the transcript path inside the worker's own limits", () => {
    expect(webchatThreadPath(CID, "webchat_x")).toBe(
      `/v1/w/webchat/conversations/webchat_x/messages?computerId=${CID}&limit=${WEBCHAT_THREAD_LIMIT}`,
    );
    expect(WEBCHAT_THREAD_LIMIT).toBe(50);
    // 1..50 at the worker, so a caller asking for more or for none of it is clamped here.
    expect(webchatThreadPath(CID, "webchat_x", 500)).toContain("&limit=50");
    expect(webchatThreadPath(CID, "webchat_x", 0)).toContain("&limit=50");
    expect(webchatThreadPath(CID, "webchat_x", -3)).toContain("&limit=1");
    expect(webchatThreadPath(CID, "webchat_x", 10)).toContain("&limit=10");
    // `since` is optional and absent rather than empty when nobody passed one.
    expect(webchatThreadPath(CID, "webchat_x")).not.toContain("since=");
    expect(webchatThreadPath(CID, "webchat_x", 10, "2026-09-18T10:00:00.000Z")).toContain(
      "&since=2026-09-18T10%3A00%3A00.000Z",
    );
    // And the id is escaped rather than pasted into the path.
    expect(webchatThreadPath(CID, "webchat_a/b")).toContain("webchat_a%2Fb");
  });

  it("addresses email by THREAD and not by conversation", () => {
    // An email conversation is keyed per SENDER, so everything one person wrote is one row with many
    // subjects under it. The per-thread truth is what a reply goes into.
    expect(threadDoor(email, CID)).toEqual({ kind: "email", path: `/v1/email/threads/th_9/messages?computerId=${CID}` });
    expect(replyDoor(email, CID)).toEqual({ kind: "email", path: "/v1/email/threads/th_9/reply" });
  });

  it("says so plainly when an email row carries no thread to open or answer", () => {
    const orphan = readCommsRow(wireRow({ id: "em2", platform: "email" }))!;
    expect(threadDoor(orphan, CID).kind).toBe("none");
    expect(replyDoor(orphan, CID).kind).toBe("none");
  });

  it("reads a call and refuses to pretend it can be answered", () => {
    expect(threadDoor(phone, CID)).toEqual({ kind: "phone", path: "/v1/calls/conversations/ph" });
    // A composer that looked like a thread would be a box somebody writes an answer in, to nothing.
    expect(replyDoor(phone, CID)).toEqual({ kind: "none", why: "Calls cannot be answered here." });
  });

  it("marks every channel read through the one unified store that holds the count", () => {
    expect(readReceiptPath(email, CID)).toBe(`/v1/conversations/em/read?computerId=${CID}`);
    expect(readReceiptPath(phone, CID)).toBe(`/v1/conversations/ph/read?computerId=${CID}`);
  });

  it("sends the body each route was written to take", () => {
    expect(replyBody(replyDoor(social, CID), "hi")).toEqual({ message: "hi" });
    expect(replyBody(replyDoor(email, CID), "hi")).toEqual({ body: "hi" });
  });

  it("escapes an id rather than pasting it into a path", () => {
    const odd = readCommsRow(wireRow({ id: "a/b?c" }))!;
    const door = threadDoor(odd, CID);
    expect(door.kind).toBe("social");
    expect(door.kind === "social" ? door.path : "").toContain("a%2Fb%3Fc");
  });
});

// ── The thread ──────────────────────────────────────────────────────────────────────────────────

describe("reading an open thread", () => {
  it("reads whichever key the route nested its list under", () => {
    const one = { id: "m1", text: "hello", createdAt: "2026-09-18T10:00:00.000Z" };
    expect(readThreadMessages("social", { messages: [one] }).length).toBe(1);
    expect(readThreadMessages("social", { data: [one] }).length).toBe(1);
    expect(readThreadMessages("social", [one]).length).toBe(1);
    expect(readThreadMessages("social", {})).toEqual([]);
  });

  it("works out whose side a message is on, from any of the four spellings", () => {
    const at = "2026-09-18T10:00:00.000Z";
    const sides = readThreadMessages("social", {
      messages: [
        { id: "1", text: "a", direction: "out", createdAt: at },
        { id: "2", text: "b", isOutgoing: true, createdAt: at },
        { id: "3", text: "c", role: "assistant", createdAt: at },
        { id: "4", text: "d", createdAt: at },
      ],
    });
    expect(sides.map((m) => m.who)).toEqual(["us", "us", "us", "them"]);
  });

  it("puts a thread oldest first, whatever order the route sent", () => {
    const rows = readThreadMessages("email", {
      messages: [
        { id: "2", body: "second", createdAt: "2026-09-18T11:00:00.000Z" },
        { id: "1", body: "first", createdAt: "2026-09-18T09:00:00.000Z" },
      ],
    });
    expect(rows.map((m) => m.id)).toEqual(["1", "2"]);
  });

  /**
   * THE WEB CHAT TRANSCRIPT ARRIVES NEWEST FIRST, which is the order a page-by-page reader wants and
   * the opposite of the order a thread reads in.
   */
  it("turns a web chat transcript round, by the clock and by arrival", () => {
    const withClocks = readThreadMessages("webchat", {
      conversationId: "webchat_ia-1",
      messages: [
        { id: "2", text: "and this second", role: "assistant", createdAt: "2026-09-18T11:00:00.000Z" },
        { id: "1", text: "they said this first", role: "user", createdAt: "2026-09-18T09:00:00.000Z" },
      ],
      relativePosition: null,
    });
    expect(withClocks.map((m) => [m.id, m.who, m.text])).toEqual([
      ["1", "them", "they said this first"],
      ["2", "us", "and this second"],
    ]);

    // And with no clock on any row, where the sort has nothing to go on: the reversal is the whole
    // of what makes this right, which is why it happens before the parse and not only in the sort.
    const noClocks = readThreadMessages("webchat", {
      messages: [{ id: "2", text: "second" }, { id: "1", text: "first" }],
    });
    expect(noClocks.map((m) => m.text)).toEqual(["first", "second"]);
    // The other channels are left exactly as they were: only this one route answers backwards.
    expect(
      readThreadMessages("social", { messages: [{ id: "2", text: "second" }, { id: "1", text: "first" }] }).map(
        (m) => m.text,
      ),
    ).toEqual(["second", "first"]);
  });

  it("drops a message with no text at all rather than drawing an empty bubble", () => {
    expect(readThreadMessages("social", { messages: [{ id: "1" }, { id: "2", text: "  " }] })).toEqual([]);
  });

  it("renders a phone conversation as one row per call, with the transcript as the body", () => {
    const calls = readThreadMessages("phone", {
      conversation: { id: "ph" },
      calls: [
        { id: "c2", transcript: "second call", direction: "outbound", queued_at: "2026-09-18T11:00:00.000Z" },
        { id: "c1", transcript: "first call", direction: "inbound", queued_at: "2026-09-18T09:00:00.000Z" },
      ],
    });
    expect(calls.map((m) => [m.id, m.who, m.text])).toEqual([
      ["c1", "them", "first call"],
      ["c2", "us", "second call"],
    ]);
  });
});

// ── The draft ───────────────────────────────────────────────────────────────────────────────────

describe("what the agent is told in order to draft a reply", () => {
  it("names the channel, because it changes the shape of the answer", () => {
    const row = readCommsRow(wireRow({ platform: "email", threadId: "t", subject: "Delivery" }))!;
    const context = commsDraftContext(row, []);
    expect(context).toContain("The channel: email");
    expect(context).toContain("The subject: Delivery");
    // An Instagram DM is not a paragraph with a greeting, and a model told only "reply to this"
    // writes the same shape for both.
    expect(commsDraftContext(readCommsRow(wireRow())!, [])).toContain("a social media direct message");
  });

  it("carries the last messages and never the whole history", () => {
    const row = readCommsRow(wireRow())!;
    const many = Array.from({ length: 20 }, (_, i) => ({ id: `${i}`, who: "them" as const, text: `line ${i}`, at: i, from: null }));
    const context = commsDraftContext(row, many);
    expect(context).toContain("line 19");
    expect(context).not.toContain("line 7");
  });

  it("falls back to the row's own preview when the thread could not be read", () => {
    expect(commsDraftContext(readCommsRow(wireRow())!, [])).toContain("do you ship to Ireland?");
  });

  it("tells the model that it never sends anything", () => {
    expect(commsDraftContext(readCommsRow(wireRow())!, [])).toContain("You never send anything.");
    // NOT KEYED, like every other piece of model-facing text: the model is not a reader whose
    // language this app chooses.
    expect(COMMS_DRAFT_PROMPT).toBe("Draft a reply to this conversation.");
  });
});

// ── The gate ────────────────────────────────────────────────────────────────────────────────────

describe("the gate", () => {
  it("is no-workspace before anything has been connected", () => {
    expect(commsGate.value).toBe("no-workspace");
  });

  it("is no-workspace when a sign-in reaches no workspace at all", async () => {
    fake.sealed.set(OVERBLAST_SESSION_SECRET, SESSION);
    vi.stubGlobal("fetch", server(worker({ "GET /api/account/workspaces": { workspaces: [] } })));
    await refreshFacts();
    expect(commsGate.value).toBe("no-workspace");
  });

  it("is no-channels when the workspace has neither social nor phone", async () => {
    await connected({
      "GET /v1/addons/allowance": {
        features: [
          { feature: "social", active: false, status: "none", planExpiresAt: null },
          { feature: "phone", active: false, status: "none", planExpiresAt: null },
        ],
      },
    });
    expect(commsGate.value).toBe("no-channels");
  });

  it("is no-channels when the allowance could not be read at all", async () => {
    // Null is COLLAPSED into "no channels" rather than made a fourth state: the only honest thing to
    // do with an uncertain entitlement is fail to advertise it, and the panel offers the console,
    // which is where the truth is.
    await connected({ "GET /v1/addons/allowance": [403, { error: "not yours" }] });
    expect(commsGate.value).toBe("no-channels");
  });

  it("is ready when one channel is live, phone included", async () => {
    await connected();
    expect(commsGate.value).toBe("ready");
    await connected({
      "GET /v1/addons/allowance": {
        features: [
          { feature: "social", active: false, status: "none", planExpiresAt: null },
          { feature: "phone", active: true, status: "active", planExpiresAt: null },
        ],
      },
    });
    expect(commsGate.value).toBe("ready");
  });
});

// ── The list, over the wire ─────────────────────────────────────────────────────────────────────

describe("reading the list", () => {
  it("asks the unified list once, with the SESSION token and the workspace named", async () => {
    await connected();
    seen = [];
    await loadComms();
    const read = seen.find((c) => c.key === "GET /v1/conversations");
    // `/v1` has no verifier for the internal JWT. Sending it is a 401 on a credential this browser
    // really holds, and it has already shipped once.
    expect(read?.auth).toBe(`Bearer ${SESSION_JWT}`);
    expect(read?.url).toContain(`computerId=${CID}`);
    expect(read?.url).toContain("limit=200");
    expect(commsRows.value.map((r) => r.id)).toEqual(["conv_1"]);
    expect(commsUnreadCount.value).toBe(1);
  });

  it("reads ONE door for every channel, because the list already carries them all", async () => {
    await connected({
      "GET /v1/conversations": {
        conversations: [
          wireRow({ id: "s" }),
          wireRow({ id: "e", platform: "email", threadId: "th", subject: "Invoice" }),
          wireRow({ id: "p", platform: "phone" }),
          wireRow({ id: "w", platform: "website" }),
        ],
      },
    });
    seen = [];
    await loadComms();
    expect(seen.map((c) => c.key)).toEqual(["GET /v1/conversations"]);
    expect(commsRows.value.map((r) => r.channel)).toEqual(["social", "email", "phone", "webchat"]);
  });

  it("falls back to the unread feed when the whole list is not available, and says so", async () => {
    // The route refuses rather than degrading, which is right for a machine and wrong for a person
    // in front of a blank screen.
    await connected({
      "GET /v1/conversations": [503, { error: "Conversation list is not available yet" }],
      "GET /v1/conversations/unread": { conversations: [wireRow({ id: "u" })] },
    });
    await loadComms();
    expect(commsRows.value.map((r) => r.id)).toEqual(["u"]);
    expect(commsPartial.value).toBe(true);
    expect(commsError.value).toBeNull();
  });

  it("shows the worker's own sentence when it refuses, and keeps the rows it had", async () => {
    await connected();
    await loadComms();
    expect(commsRows.value.length).toBe(1);
    vi.stubGlobal("fetch", server(worker({ "GET /v1/conversations": [403, { error: "Active subscription required" }] })));
    await loadComms();
    expect(commsError.value).toBe("Active subscription required");
    // Emptying the list because one read failed turns a dropped connection into "everything you had
    // is gone".
    expect(commsRows.value.length).toBe(1);
  });

  it("catches up from the watermark and merges, rather than re-reading the world", async () => {
    await connected();
    await loadComms();
    seen = [];
    vi.stubGlobal(
      "fetch",
      server(
        worker({
          "GET /v1/conversations/changed": {
            conversations: [
              wireRow({ id: "conv_1", unreadCount: 9, lastMessageAt: "2026-09-18T12:00:00.000Z" }),
              wireRow({ id: "conv_2", lastMessageAt: "2026-09-18T11:00:00.000Z" }),
            ],
          },
        }),
      ),
    );
    await pollComms();
    const poll = seen.find((c) => c.key === "GET /v1/conversations/changed");
    expect(poll?.url).toContain(`since=${encodeURIComponent("2026-09-18T10:00:00.000Z")}`);
    expect(poll?.auth).toBe(`Bearer ${SESSION_JWT}`);
    expect(commsRows.value.map((r) => r.id)).toEqual(["conv_1", "conv_2"]);
    expect(commsRows.value[0]!.unread).toBe(9);
  });

  it("asks for the whole list instead when it has no watermark to ask from", async () => {
    await connected();
    seen = [];
    await pollComms();
    expect(seen.map((c) => c.key)).toEqual(["GET /v1/conversations"]);
  });

  it("says nothing on screen when a background tick fails", async () => {
    await connected();
    await loadComms();
    vi.stubGlobal("fetch", server(worker({ "GET /v1/conversations/changed": [502, { error: "Upstream error" }] })));
    await pollComms();
    // A poll is not something the person started, and a red line under a list they are reading is
    // noise. The next tick either works or the list stops moving.
    expect(commsError.value).toBeNull();
    expect(commsRows.value.length).toBe(1);
  });

  it("does not open the mode at all while the gate is shut", async () => {
    seen = [];
    await openCommsInbox();
    expect(seen.some((c) => c.key === "GET /v1/conversations")).toBe(false);
    expect(COMMS_POLL_MS).toBe(30_000);
  });

  it("filters what it drew from what it loaded, and never from a second read", async () => {
    await connected({
      "GET /v1/conversations": {
        conversations: [wireRow({ id: "s" }), wireRow({ id: "e", platform: "email", contactName: "Bo", threadId: "t" })],
      },
    });
    await loadComms();
    seen = [];
    setCommsChannel("email");
    expect(commsShownRows.value.map((r) => r.id)).toEqual(["e"]);
    setCommsQuery("bo");
    expect(commsShownRows.value.map((r) => r.id)).toEqual(["e"]);
    setCommsQuery("nobody");
    expect(commsShownRows.value).toEqual([]);
    setCommsQuery("");
    setCommsChannel(null);
    toggleCommsUnreadOnly();
    expect(commsShownRows.value.length).toBe(2);
    // Every control is client-side over the loaded rows: not one of them asked the worker anything.
    expect(seen).toEqual([]);
  });
});

// ── One conversation, over the wire ─────────────────────────────────────────────────────────────

describe("opening a conversation", () => {
  it("reads the messages through the row's own door and marks it read", async () => {
    await connected({
      "GET /v1/w/conversations/conv_1/messages": {
        messages: [{ id: "m1", text: "hello", createdAt: "2026-09-18T09:00:00.000Z" }],
      },
      "POST /v1/conversations/conv_1/read": { ok: true },
    });
    await loadComms();
    seen = [];
    await openCommsConversation("conv_1");
    // The thread's own door and the receipt, plus (since 2026-09-23) the two READS that say whether
    // the workspace's public agent answers this conversation: the channel's switch and the
    // conversation's (`state/comms-inbox.ts::autoReplyStatusFor`). Reads only; nothing is written.
    expect(seen.map((c) => c.key).sort()).toEqual([
      "GET /v1/auto-reply/computers/ws-a/conversations/conv_1/auto-reply-off",
      "GET /v1/auto-reply/computers/ws-a/public-agent",
      "GET /v1/w/conversations/conv_1/messages",
      "POST /v1/conversations/conv_1/read",
    ]);
    expect(seen.every((c) => c.auth === `Bearer ${SESSION_JWT}`)).toBe(true);
    expect(commsThread.value.map((m) => m.text)).toEqual(["hello"]);
    expect(commsRows.value[0]!.unread).toBe(0);
  });

  it("shows the refusal verbatim when the door turns us away", async () => {
    await connected({
      "GET /v1/w/conversations/conv_1/messages": [401, { error: "This endpoint requires a workspace-scoped API key." }],
      "POST /v1/conversations/conv_1/read": { ok: true },
    });
    await loadComms();
    await openCommsConversation("conv_1");
    expect(commsThreadError.value).toBe("This endpoint requires a workspace-scoped API key.");
    // The row's own last message is still one real message, and it is better than a blank column.
    expect(commsOpenRow.value?.preview).toBe("do you ship to Ireland?");
  });

  it("does not knock at all when the row has no door", async () => {
    await connected({ "GET /v1/conversations": { conversations: [wireRow({ id: "em", platform: "email" })] } });
    await loadComms();
    seen = [];
    await openCommsConversation("em");
    // No thread door and no receipt. The auto-reply READS still go, because whether the public
    // agent answers a conversation does not depend on whether its thread can be opened here.
    expect(seen.filter((c) => !c.key.includes("/auto-reply/"))).toEqual([]);
    expect(seen.every((c) => c.key.startsWith("GET "))).toBe(true);
    expect(commsThreadError.value).toBe("This email has no thread to open yet.");
  });

  it("drops the thread on the way back, and the composer's refusal with it", async () => {
    await connected({
      "GET /v1/w/conversations/conv_1/messages": { messages: [{ id: "m", text: "hi", createdAt: 1 }] },
      "POST /v1/conversations/conv_1/read": { ok: true },
    });
    await loadComms();
    await openCommsConversation("conv_1");
    closeCommsConversation();
    expect(commsOpenRow.value).toBeNull();
    expect(commsThread.value).toEqual([]);
    expect(commsSendError.value).toBeNull();
  });
});

// ── Replying ────────────────────────────────────────────────────────────────────────────────────

describe("replying", () => {
  async function openSocial(over: Record<string, unknown> = {}): Promise<void> {
    await connected({
      "GET /v1/w/conversations/conv_1/messages": { messages: [] },
      "POST /v1/conversations/conv_1/read": { ok: true },
      ...over,
    });
    await loadComms();
    await openCommsConversation("conv_1");
  }

  it("sends a social reply to the proxy's DM door, with the body it takes", async () => {
    await openSocial({ "POST /v1/w/dm/conv_1": { ok: true, id: "m9" } });
    seen = [];
    expect(await sendCommsReply("  we do  ")).toBe(true);
    const sent = seen.find((c) => c.key === "POST /v1/w/dm/conv_1");
    expect(sent?.body).toEqual({ message: "we do" });
    expect(sent?.auth).toBe(`Bearer ${SESSION_JWT}`);
    // Shown at once rather than re-read: the provider takes a moment to echo a sent message back,
    // and a thread that swallowed it reads as a send that failed.
    expect(commsThread.value.at(-1)).toMatchObject({ who: "us", text: "we do" });
  });

  it("sends an email reply into its THREAD", async () => {
    await connected({
      "GET /v1/conversations": { conversations: [wireRow({ id: "em", platform: "email", threadId: "th_9" })] },
      "GET /v1/email/threads/th_9/messages": { messages: [] },
      "POST /v1/conversations/em/read": { ok: true },
      "POST /v1/email/threads/th_9/reply": { ok: true },
    });
    await loadComms();
    await openCommsConversation("em");
    seen = [];
    expect(await sendCommsReply("on its way")).toBe(true);
    expect(seen.find((c) => c.key === "POST /v1/email/threads/th_9/reply")?.body).toEqual({ body: "on its way" });
  });

  it("shows a refusal verbatim and does not pretend the message went", async () => {
    await openSocial({ "POST /v1/w/dm/conv_1": [402, { error: "Active subscription required" }] });
    expect(await sendCommsReply("hello")).toBe(false);
    expect(commsSendError.value).toBe("Active subscription required");
    expect(commsThread.value).toEqual([]);
  });

  it("refuses a call without knocking, and says why", async () => {
    await connected({
      "GET /v1/conversations": { conversations: [wireRow({ id: "ph", platform: "phone" })] },
      "GET /v1/calls/conversations/ph": { conversation: { id: "ph" }, calls: [] },
      "POST /v1/conversations/ph/read": { ok: true },
    });
    await loadComms();
    await openCommsConversation("ph");
    expect(commsReplyDoor.value).toEqual({ kind: "none", why: "Calls cannot be answered here." });
    seen = [];
    expect(await sendCommsReply("hello?")).toBe(false);
    expect(seen).toEqual([]);
  });

  it("sends nothing at all for an empty composer", async () => {
    await openSocial({ "POST /v1/w/dm/conv_1": { ok: true } });
    seen = [];
    expect(await sendCommsReply("   ")).toBe(false);
    expect(seen).toEqual([]);
  });
});

// ── Asking the agent ────────────────────────────────────────────────────────────────────────────

describe("ask your agent", () => {
  async function openSocial(): Promise<void> {
    await connected({
      "GET /v1/w/conversations/conv_1/messages": {
        messages: [{ id: "m", text: "do you ship to Ireland?", createdAt: 1 }],
      },
      "POST /v1/conversations/conv_1/read": { ok: true },
    });
    await loadComms();
    await openCommsConversation("conv_1");
  }

  it("runs once, hands the draft to the caller and SENDS NOTHING", async () => {
    await openSocial();
    seen = [];
    let written = "";
    await draftCommsReply((text) => {
      written = text;
    });
    expect(runs.length).toBe(1);
    expect(written).toBe("a draft");
    // The approve-before-send door is the person's press on Send, and this round does not move it.
    expect(seen).toEqual([]);
    expect(commsDrafting.value).toBe(false);
  });

  it("puts the conversation in the RUN CONTEXT and never in the person's own sentence", async () => {
    await openSocial();
    await draftCommsReply(() => {});
    // A prompt carrying a stranger's handle would put it in the title of a thread nobody asked for.
    expect(runs[0]!.prompt).toBe(COMMS_DRAFT_PROMPT);
    expect(runs[0]!.prompt).not.toContain("Ada");
    expect(runs[0]!.context).toContain("Ada");
    expect(runs[0]!.context).toContain("do you ship to Ireland?");
  });

  it("writes nowhere once the person has walked to another conversation", async () => {
    await connected({
      "GET /v1/conversations": { conversations: [wireRow({ id: "a" }), wireRow({ id: "b" })] },
      "GET /v1/w/conversations/a/messages": { messages: [] },
      "GET /v1/w/conversations/b/messages": { messages: [] },
      "POST /v1/conversations/a/read": { ok: true },
      "POST /v1/conversations/b/read": { ok: true },
    });
    await loadComms();
    await openCommsConversation("a");
    let release = (): void => {};
    runGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let written = "";
    const drafted = draftCommsReply((text) => {
      written = text;
    });
    await openCommsConversation("b");
    release();
    await drafted;
    // Half a sentence written for one correspondent, sitting in the box over another one's thread,
    // is one keystroke from being sent to the wrong person.
    expect(written).toBe("");
  });

  it("says why when no brain could start", async () => {
    runAnswer = { text: "", providerId: null, blocked: "No brain is ready.", error: null };
    await openSocial();
    await draftCommsReply(() => {});
    expect(commsSendError.value).toBe("No brain is ready.");
  });
});

// ── The pane ────────────────────────────────────────────────────────────────────────────────────

async function render(): Promise<string> {
  return renderToString(createSSRApp(CommsInboxPane));
}

describe("the pane on screen", () => {
  it("draws the paywall, with what a plan includes and NO price, when nothing is connected", async () => {
    const html = await render();
    expect(html).toContain("One inbox for every channel");
    // The four ways to reach customers, in order, then the rest.
    const reach = [
      "One social account of your choice (Instagram, Facebook, TikTok and more), more as add-ons",
      "Email inbox",
      "Shared phone line with an AI voice agent, inbound and outbound",
      "Website chat: your public agent on your site and chat links",
      "Unified inbox, publishing and scheduling posts, AI auto-replies 24/7",
    ];
    let at = -1;
    for (const line of reach) {
      const next = html.indexOf(line);
      expect(next, line).toBeGreaterThan(at);
      at = next;
    }
    // The old lines read as one account being the only way in, or as every channel included.
    expect(html).not.toContain("One connected account included");
    expect(html).not.toContain("Social messages and posting, on the accounts you connect");
    expect(html).not.toMatch(/social connection/i);
    expect(html).toContain("A free trial on your first workspace");
    // The house rule: what a channel costs is the console's page to say, from what the worker serves
    // it, and a number typed here is a number that goes stale in a file nobody thinks to check.
    expect(html).toContain("What each one costs is on the plan page.");
    expect(html).not.toMatch(/[$€£]\s?\d/);
    // One button, and it starts the same sign-in the Overblast card starts.
    expect(html).toContain("Connect to your 00 workspace");
  });

  it("draws the second panel, and the console's features page, for a workspace with no channels", async () => {
    await connected({
      "GET /v1/addons/allowance": {
        features: [
          { feature: "social", active: false, status: "none", planExpiresAt: null },
          { feature: "phone", active: false, status: "none", planExpiresAt: null },
        ],
      },
    });
    const html = await render();
    expect(html).toContain("Your workspace has no channels yet");
    expect(html).toContain(`href="https://console.overblast.app/features?workspace=${CID}"`);
    expect(html).not.toContain("Connect to your 00 workspace");
  });

  it("puts no workspace on any link while none is connected", async () => {
    // The first panel has no workspace to name, so the parameter is simply absent — never empty.
    expect(await render()).not.toContain("workspace=");
  });

  it("names the workspace in the header, with its id where a pointer can reach it", async () => {
    await connected();
    await loadComms();
    const html = await render();
    expect(html).toContain("My agents");
    expect(html).toContain(`title="${CID}"`);
  });

  it("draws the list, with a badge, a preview, a count and the filters", async () => {
    await connected({
      "GET /v1/conversations": {
        conversations: [
          wireRow(),
          wireRow({ id: "em", platform: "email", contactName: "", username: "", fromEmail: "bo@x.io", threadId: "t", subject: "Invoice" }),
        ],
      },
    });
    await loadComms();
    const html = await render();
    expect(html).toContain("Ada");
    expect(html).toContain("Social · instagram");
    expect(html).toContain("do you ship to Ireland?");
    expect(html).toContain("bo@x.io");
    expect(html).toContain("Invoice");
    expect(html).toContain("Web chat");
    expect(html).toContain("Unread");
    expect(html).toContain("Search names, subjects and messages");
  });

  it("offers the console when a channel is on and nothing is connected to it", async () => {
    await connected({ "GET /v1/conversations": { conversations: [] } });
    await loadComms();
    const html = await render();
    // A line under a working screen, never a wall: the person is entitled to the inbox, and the
    // inbox is empty.
    expect(html).toContain("Nothing has arrived yet.");
    expect(html).toContain(`https://console.overblast.app/social?workspace=${CID}`);
    expect(html).not.toContain("Your workspace has no channels yet");
  });

  it("draws the composer with both buttons, and the promise that nothing is sent by itself", async () => {
    await connected({
      "GET /v1/w/conversations/conv_1/messages": { messages: [{ id: "m", text: "hello there", createdAt: 1 }] },
      "POST /v1/conversations/conv_1/read": { ok: true },
    });
    await loadComms();
    await openCommsConversation("conv_1");
    const html = await render();
    expect(html).toContain("hello there");
    expect(html).toContain("Ask your agent");
    expect(html).toContain("Your agent writes a draft into the box. Nothing is sent until you press Send.");
  });

  /**
   * A WEB CHAT THREAD, READ FROM THE WORKSPACE'S OWN TRANSCRIPT (2026-09-18). It used to go through
   * the social proxy, which has no provider behind a conversation that happened on the workspace's
   * own website, so the pane had a row it could open and nothing to show inside it.
   */
  it("draws a web chat thread from the workspace's transcript, oldest first, with its composer", async () => {
    await connected({
      "GET /v1/conversations": {
        conversations: [wireRow({ id: "webchat_ia-1", platform: "website", contactName: "A visitor" })],
      },
      // The worker's own shape: newest first, with the paging fields beside the list.
      "GET /v1/w/webchat/conversations/webchat_ia-1/messages": {
        conversationId: "webchat_ia-1",
        messages: [
          { id: "m2", text: "we ship on Tuesdays", role: "assistant", createdAt: "2026-09-18T11:00:00.000Z" },
          { id: "m1", text: "do you ship to Ireland?", role: "user", createdAt: "2026-09-18T09:00:00.000Z" },
        ],
        relativePosition: null,
        relativePositionExpiresAt: null,
        relativePositionLinkId: null,
      },
      "POST /v1/conversations/webchat_ia-1/read": { ok: true },
    });
    await loadComms();
    await openCommsConversation("webchat_ia-1");
    // The transcript door, with the workspace named in the query, and the session token on it.
    const read = seen.find((c) => c.key === "GET /v1/w/webchat/conversations/webchat_ia-1/messages");
    expect(read?.url).toContain(`computerId=${CID}`);
    expect(read?.auth).toBe(`Bearer ${SESSION_JWT}`);
    expect(commsThread.value.map((m) => m.text)).toEqual(["do you ship to Ireland?", "we ship on Tuesdays"]);

    const html = await render();
    expect(html).toContain("do you ship to Ireland?");
    expect(html).toContain("we ship on Tuesdays");
    // The composer is untouched: a web chat is still answered through the DM door.
    expect(html).toContain("Ask your agent");
    expect(html).toContain("Send");
  });

  it("draws the call's own sentence instead of a composer, and a way to the console", async () => {
    await connected({
      "GET /v1/conversations": { conversations: [wireRow({ id: "ph", platform: "phone", contactName: "", phoneNumber: "+351911" })] },
      "GET /v1/calls/conversations/ph": {
        conversation: { id: "ph" },
        calls: [{ id: "c1", transcript: "they asked about delivery", direction: "inbound", queued_at: 1 }],
      },
      "POST /v1/conversations/ph/read": { ok: true },
    });
    await loadComms();
    await openCommsConversation("ph");
    const html = await render();
    expect(html).toContain("they asked about delivery");
    expect(html).toContain("Calls cannot be answered here.");
    expect(html).toContain("Open the console");
    // The thread pane's way out lands on the workspace that took the call, not on the last one the
    // console happened to have open.
    expect(html).toContain(`href="https://console.overblast.app/social?workspace=${CID}"`);
    expect(html).not.toContain("Ask your agent");
  });
});

/**
 * ── THE VISITOR'S JOURNEY, INSIDE THE THREAD ───────────────────────────────
 *
 * *"user journey in each webchat conversation (inline with the conversation, for the
 * managers/owners of the workspace), also page feedback with or without selected elements"*.
 *
 * Three things can go wrong quietly here and each is a case: a plain webchat thread knocking on a
 * door that answers 404 for it, a journey that loads and is not interleaved, and one visitor's
 * feedback landing in another visitor's thread.
 */
describe("the journey in a webchat thread", () => {
  const EMBED = "webchat_ia-iaa_a-iad_b";

  async function embedThread(over: Record<string, unknown> = {}): Promise<void> {
    await connected({
      "GET /v1/conversations": {
        conversations: [wireRow({ id: EMBED, platform: "website", contactName: "A visitor" })],
      },
      [`GET /v1/w/webchat/conversations/${EMBED}/messages`]: {
        conversationId: EMBED,
        messages: [{ id: "m1", text: "is this in stock?", role: "user", createdAt: "2026-09-18T10:05:00.000Z" }],
      },
      [`POST /v1/conversations/${EMBED}/read`]: { ok: true },
      [`GET /v1/w/conversations/${EMBED}/journey`]: {
        conversationId: EMBED,
        appId: "iaa_a",
        deviceId: "iad_b",
        sessions: [
          {
            sid: "s_1",
            startedAt: "2026-09-18T10:00:00.000Z",
            events: [
              { t: 0, k: "page", path: "/pricing" },
              { t: 540_000, k: "page", path: "/thanks" },
            ],
          },
        ],
      },
      "GET /v1/w/site-feedback": {
        items: [
          {
            mid: "m_f1",
            appId: "iaa_a",
            kind: "message",
            text: "the price here is wrong",
            page: "/pricing",
            element: { selector: "#price", role: "text", label: "€19" },
            createdAt: "2026-09-18T10:02:00.000Z",
            deviceId: "iad_b",
          },
          {
            mid: "m_f2",
            appId: "iaa_a",
            kind: "message",
            text: "somebody else's note",
            page: "/",
            element: null,
            createdAt: "2026-09-18T10:03:00.000Z",
            deviceId: "iad_zzz",
          },
        ],
        cursor: null,
      },
      ...over,
    });
    await loadComms();
    await openCommsConversation(EMBED);
  }

  it("asks the journey door with the workspace named and the session token on it", async () => {
    await embedThread();
    const asked = seen.find((call) => call.key === `GET /v1/w/conversations/${EMBED}/journey`);
    expect(asked?.url).toContain(`computerId=${CID}`);
    expect(asked?.auth).toBe(`Bearer ${SESSION_JWT}`);
  });

  it("interleaves what the visitor did with what they said, by time", async () => {
    await embedThread();
    expect(commsHasJourney.value).toBe(true);
    const rows = commsThreadRows.value.map((row) =>
      row.kind === "message" ? row.message.text : (row.event.path ?? row.event.text ?? ""),
    );
    // The pricing page, the feedback about it, the question typed on it, then the page they left on.
    expect(rows).toEqual(["/pricing", "/pricing", "is this in stock?", "/thanks"]);
  });

  it("keeps another visitor's feedback out of this thread", async () => {
    await embedThread();
    const html = await render();
    expect(html).toContain("the price here is wrong");
    expect(html).toContain("€19");
    expect(html).not.toContain("somebody else's note");
  });

  it("hides the journey when the toggle is pressed, leaving the conversation alone", async () => {
    await embedThread();
    toggleCommsJourney();
    expect(commsThreadRows.value.map((row) => row.kind)).toEqual(["message"]);
    expect(await render()).toContain("Show the journey");
    toggleCommsJourney();
  });

  it("knocks on no journey door for a thread with no visitor behind it", async () => {
    await connected({
      "GET /v1/conversations": {
        conversations: [wireRow({ id: "webchat_site_x", platform: "website", contactName: "A visitor" })],
      },
      "GET /v1/w/webchat/conversations/webchat_site_x/messages": {
        conversationId: "webchat_site_x",
        messages: [{ id: "m1", text: "hello", role: "user", createdAt: "2026-09-18T10:05:00.000Z" }],
      },
      "POST /v1/conversations/webchat_site_x/read": { ok: true },
    });
    await loadComms();
    await openCommsConversation("webchat_site_x");
    expect(seen.some((call) => call.key.includes("/journey"))).toBe(false);
    expect(commsHasJourney.value).toBe(false);
    expect(await render()).not.toContain("Hide the journey");
  });
});
