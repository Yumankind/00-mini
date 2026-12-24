/**
 * THE AGENT'S FOUR INBOX TOOLS, wired to the real store and a fake worker.
 *
 * `packages/agent-runtime/test/tools-comms.test.ts` holds the tools' own rules over a fake bridge:
 * the order of the two questions, the declined case, the phone case. What can only be pinned HERE is
 * everything the bridge is:
 *
 *  1. **They exist only while the inbox does.** A workspace with a live channel, or no tools at all -
 *     not disabled tools, not tools that explain themselves. A registered tool is a claim of ability
 *     (`packages/agent-runtime/src/tools.ts`, the A5 finding), and an agent holding `inbox_reply` on
 *     a browser signed into nothing would tell its owner it had written to somebody.
 *  2. **A reply waits on the person and lands on the right door.** No POST at all until the approval
 *     in front of them is answered, and then the channel's own reply route, with the body that route
 *     takes and the session JWT the whole of `/v1` verifies.
 *  3. **What the person is shown is answerable**: the channel, who it goes to, the exact text.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, shallowRef } from "vue";
import type { Tool, ToolContext } from "@00/agent-runtime";

// ── The rig, borrowed whole from `comms-inbox.test.ts` ──────────────────────────────────────────

interface Handle {
  id: string;
  peer: string;
  provider: unknown;
  readiness: { ready: boolean; reason?: string };
}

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

/** The store reaches the agent's brain for its own draft button; nothing here asks for one. */
vi.mock("../src/state/conversation.js", () => ({
  runHidden: async () => ({ text: "", providerId: null, blocked: null, error: null }),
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
const { allowOnce, current, refuse, resetApprovals } = await import("../src/state/approvals.js");
const { destination, resetDestination } = await import("../src/state/destination.js");
const { commsAutoReply, commsComposer, commsOpenRow, openCommsConversation, resetCommsInbox, setCommsAutoReplyOff } = await import(
  "../src/state/comms-inbox.js"
);
const { buildCommsTools, installCommsTools } = await import("../src/runtime/comms-bridge.js");

const CID = "ws-a";
const SESSION = "obs_abcdefgh.0123456789";
const JWT = "eyJ.header.signature";
const SESSION_JWT = "eyJ.session.signature";

interface Seen {
  key: string;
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

/** The allowance the gate reads. `social: false` here is a workspace with no channel at all. */
function allowance(social: boolean): Record<string, unknown> {
  return {
    features: [
      { feature: "social", active: social, status: social ? "active" : "none", planExpiresAt: null },
      { feature: "phone", active: false, status: "none", planExpiresAt: null },
    ],
  };
}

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
    "GET /v1/addons/allowance": allowance(true),
    "GET /v1/conversations": { conversations: [wireRow()] },
    ...over,
  };
}

async function connected(over: Record<string, unknown> = {}): Promise<void> {
  fake.sealed.set(OVERBLAST_SESSION_SECRET, SESSION);
  vi.stubGlobal("fetch", server(worker(over)));
  await refreshFacts();
}

const CTX = {
  sandbox: "workspace",
  signal: new AbortController().signal,
  emit: () => {},
} as unknown as ToolContext;

function toolNamed(tools: Tool[], name: string): Tool {
  const tool = tools.find((candidate) => candidate.schema.name === name);
  if (!tool) throw new Error(`no tool ${name}`);
  return tool;
}

/** Let the promises settle, without a timer: every wait here is a microtask chain over a fake fetch. */
async function settle(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
  await nextTick();
}

beforeEach(() => {
  store.clear();
  seen = [];
  resetCommsInbox();
  resetActivateBrain();
  resetConnections();
  resetOverblastAccount();
  resetApprovals();
  resetDestination();
  fake.sealed.clear();
  fake.vault.unlocked = true;
});

afterEach(() => {
  resetCommsInbox();
  resetActivateBrain();
  resetConnections();
  resetOverblastAccount();
  resetApprovals();
  resetDestination();
  vi.unstubAllGlobals();
});

// ── Whether the agent has them at all ───────────────────────────────────────────────────────────

describe("the tools exist only while the inbox does", () => {
  it("hands the runtime nothing at all while no workspace is connected", async () => {
    const setExtraTools = vi.fn();
    const stop = installCommsTools({ setExtraTools });
    expect(setExtraTools).toHaveBeenCalledWith([]);
    stop();
  });

  it("hands over the four the moment a workspace with a live channel is connected", async () => {
    const setExtraTools = vi.fn();
    const stop = installCommsTools({ setExtraTools });
    await connected();
    await nextTick();
    const last = setExtraTools.mock.calls.at(-1)?.[0] as Tool[];
    // The four inbox tools and, under the same gate since 2026-09-23, the engine's `outgoing_message`
    // and the read-only `auto_reply_status` (comms-outgoing.test.ts holds their behaviour).
    expect(last.map((tool) => tool.schema.name)).toEqual([
      "inbox_list",
      "inbox_read",
      "inbox_reply",
      "inbox_draft",
      "outgoing_message",
      "auto_reply_status",
    ]);
    stop();
  });

  it("hands over NOTHING for a workspace whose channels are all off", async () => {
    const setExtraTools = vi.fn();
    const stop = installCommsTools({ setExtraTools });
    await connected({ "GET /v1/addons/allowance": allowance(false) });
    await nextTick();
    // Not a disabled tool and not one that explains itself: a registered tool is a claim of ability,
    // and the system prompt is what says why there are none (prompt-text.ts, the Outgoing paragraph).
    expect(setExtraTools.mock.calls.at(-1)?.[0]).toEqual([]);
    stop();
  });

  it("takes them away again when the workspace goes", async () => {
    const setExtraTools = vi.fn();
    const stop = installCommsTools({ setExtraTools });
    await connected();
    await nextTick();
    resetActivateBrain();
    await nextTick();
    expect(setExtraTools.mock.calls.at(-1)?.[0]).toEqual([]);
    stop();
  });

  it("says nothing and breaks nothing on a runtime with no such door", () => {
    expect(() => installCommsTools(null)()).not.toThrow();
    expect(() => installCommsTools({})()).not.toThrow();
  });
});

// ── Reading ─────────────────────────────────────────────────────────────────────────────────────

describe("inbox_list and inbox_read", () => {
  it("answers the unified list as compact rows, with the time as something a model can read", async () => {
    await connected();
    const rows = JSON.parse((await toolNamed(buildCommsTools(), "inbox_list").run({}, CTX)).output) as Record<string, unknown>[];
    expect(rows).toEqual([
      {
        id: "conv_1",
        channel: "social",
        platform: "instagram",
        name: "Ada",
        handle: "@ada",
        subject: null,
        preview: "do you ship to Ireland?",
        unread: 2,
        at: "2026-09-18T10:00:00.000Z",
      },
    ]);
    expect(seen.find((call) => call.key === "GET /v1/conversations")?.auth).toBe(`Bearer ${SESSION_JWT}`);
  });

  it("applies the same filters the chips and the search box apply", async () => {
    await connected({
      "GET /v1/conversations": {
        conversations: [wireRow(), wireRow({ id: "em", platform: "email", contactName: "Bo", unreadCount: 0, lastMessage: "the invoice" })],
      },
    });
    const list = toolNamed(buildCommsTools(), "inbox_list");
    const emails = JSON.parse((await list.run({ channel: "email" }, CTX)).output) as { id: string }[];
    expect(emails.map((row) => row.id)).toEqual(["em"]);
    const unread = JSON.parse((await list.run({ unreadOnly: true }, CTX)).output) as { id: string }[];
    expect(unread.map((row) => row.id)).toEqual(["conv_1"]);
    const found = JSON.parse((await list.run({ query: "ireland" }, CTX)).output) as { id: string }[];
    expect(found.map((row) => row.id)).toEqual(["conv_1"]);
  });

  it("reads the thread through the row's own door, oldest first, and marks it read", async () => {
    await connected({
      "GET /v1/w/conversations/conv_1/messages": {
        messages: [
          { id: "m2", text: "still there?", createdAt: "2026-09-18T10:05:00.000Z" },
          { id: "m1", text: "do you ship to Ireland?", createdAt: "2026-09-18T10:00:00.000Z", direction: "in" },
        ],
      },
      "POST /v1/conversations/conv_1/read": { ok: true },
    });
    const thread = JSON.parse((await toolNamed(buildCommsTools(), "inbox_read").run({ id: "conv_1" }, CTX)).output);
    expect(thread).toEqual({
      id: "conv_1",
      channel: "social",
      messages: [
        { from: "them", at: "2026-09-18T10:00:00.000Z", text: "do you ship to Ireland?" },
        { from: "them", at: "2026-09-18T10:05:00.000Z", text: "still there?" },
      ],
    });
    await settle();
    expect(seen.some((call) => call.key === "POST /v1/conversations/conv_1/read")).toBe(true);
  });

  it("leaves the screen where it was: reading is not opening", async () => {
    await connected({
      "GET /v1/w/conversations/conv_1/messages": { messages: [] },
      "POST /v1/conversations/conv_1/read": { ok: true },
    });
    await toolNamed(buildCommsTools(), "inbox_read").run({ id: "conv_1" }, CTX);
    // The person may be reading something else entirely; a tool that walked them to whatever the
    // model was curious about would make the inbox unusable while an agent is working.
    expect(commsOpenRow.value).toBeNull();
    expect(destination.value).toBe("chat");
  });

  it("gives the worker's refusal back word for word", async () => {
    await connected({ "GET /v1/conversations": [402, { error: "Active subscription required" }] });
    const answer = await toolNamed(buildCommsTools(), "inbox_list").run({}, CTX);
    expect(answer.output).toBe("Active subscription required");
    expect(answer.isError).toBe(true);
  });
});

// ── The send ────────────────────────────────────────────────────────────────────────────────────

describe("inbox_reply waits for the person", () => {
  async function ready(over: Record<string, unknown> = {}): Promise<Tool> {
    await connected({ "POST /v1/w/dm/conv_1": { ok: true, id: "m9" }, ...over });
    const reply = toolNamed(buildCommsTools(), "inbox_reply");
    // The list is read once here, so the assertions below are about the SEND and not about a cache.
    await toolNamed(buildCommsTools(), "inbox_list").run({}, CTX);
    seen = [];
    return reply;
  }

  it("posts nothing until the yes, then posts to the channel's own reply door", async () => {
    const reply = await ready();
    const answer = reply.run({ id: "conv_1", text: "we do, next day" }, CTX);
    await settle();
    // NOTHING HAS LEFT THE BROWSER. The run is parked on a dialog.
    expect(seen.filter((call) => call.key.startsWith("POST /v1/w/dm"))).toEqual([]);
    // And what the person is shown is a question they can answer: the channel, who, and the words.
    expect(current.value).toMatchObject({
      name: "inbox_reply",
      once: true,
      args: { channel: "Social", to: "Ada (@ada)", message: "we do, next day" },
    });
    allowOnce(current.value!.id);
    expect(JSON.parse((await answer).output)).toEqual({
      sent: true,
      id: "conv_1",
      channel: "social",
      to: "Ada (@ada)",
    });
    const sent = seen.find((call) => call.key === "POST /v1/w/dm/conv_1");
    expect(sent?.body).toEqual({ message: "we do, next day" });
    expect(sent?.auth).toBe(`Bearer ${SESSION_JWT}`);
  });

  it("sends nothing at all when they cancel, and tells the agent one word", async () => {
    const reply = await ready();
    const answer = reply.run({ id: "conv_1", text: "we do" }, CTX);
    await settle();
    refuse(current.value!.id);
    expect(JSON.parse((await answer).output)).toEqual({ sent: false, reason: "declined" });
    expect(seen.filter((call) => call.key.startsWith("POST /v1/w/dm"))).toEqual([]);
  });

  it("sends an email reply into its thread", async () => {
    await connected({
      "GET /v1/conversations": { conversations: [wireRow({ id: "em", platform: "email", threadId: "th_9" })] },
      "POST /v1/email/threads/th_9/reply": { ok: true },
    });
    const reply = toolNamed(buildCommsTools(), "inbox_reply");
    const answer = reply.run({ id: "em", text: "on its way" }, CTX);
    await settle();
    expect(current.value?.args).toMatchObject({ channel: "Email" });
    allowOnce(current.value!.id);
    expect(JSON.parse((await answer).output)).toMatchObject({ sent: true });
    // The thread's door, never the conversation's: an email conversation is keyed per sender.
    expect(seen.find((call) => call.key === "POST /v1/email/threads/th_9/reply")?.body).toEqual({ body: "on its way" });
  });

  it("refuses a call without asking anybody and without knocking anywhere", async () => {
    await connected({ "GET /v1/conversations": { conversations: [wireRow({ id: "ph", platform: "phone" })] } });
    const answer = await toolNamed(buildCommsTools(), "inbox_reply").run({ id: "ph", text: "hello?" }, CTX);
    expect(JSON.parse(answer.output)).toEqual({ sent: false, reason: "calls cannot be answered here" });
    expect(current.value).toBeNull();
    expect(seen.some((call) => call.key.startsWith("POST /v1/w/dm"))).toBe(false);
  });

  it("gives a refused send back verbatim, after the person had already said yes", async () => {
    const reply = await ready({ "POST /v1/w/dm/conv_1": [403, { error: "Your plan does not include this channel" }] });
    const answer = reply.run({ id: "conv_1", text: "we do" }, CTX);
    await settle();
    allowOnce(current.value!.id);
    const result = await answer;
    expect(result.output).toBe("Your plan does not include this channel");
    expect(result.isError).toBe(true);
  });
});

// ── The draft ───────────────────────────────────────────────────────────────────────────────────

describe("inbox_draft", () => {
  it("opens the inbox on that conversation with the words in the composer, and sends nothing", async () => {
    await connected({
      "GET /v1/w/conversations/conv_1/messages": { messages: [] },
      "POST /v1/conversations/conv_1/read": { ok: true },
    });
    await toolNamed(buildCommsTools(), "inbox_list").run({}, CTX);
    seen = [];
    const answer = await toolNamed(buildCommsTools(), "inbox_draft").run(
      { id: "conv_1", text: "we do, next day" },
      CTX,
    );
    expect(destination.value).toBe("comms");
    expect(commsOpenRow.value?.id).toBe("conv_1");
    expect(commsComposer.value).toBe("we do, next day");
    expect(answer.output).toContain("Ada (@ada)");
    // No dialog and no send: this is the field the person types in, with words already in it.
    expect(current.value).toBeNull();
    expect(seen.some((call) => call.key.startsWith("POST /v1/w/dm"))).toBe(false);
  });
});

// ── outgoing_message and auto_reply_status ──────────

/** A session JWT whose payload the Mini can read: the worker's `computers` map with these scopes. */
function sessionJwtWith(scopes: string[]): string {
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  return `${b64({ alg: "HS256" })}.${b64({ sub: "u1", computers: { [CID]: { psId: "ps1", scopes, ownerId: "u1" } } })}.sig`;
}

describe("outgoing_message starts an email thread, and only after a yes", () => {
  it("asks with who, the subject and the words, then posts the worker's new-thread door with the session JWT", async () => {
    await connected({ "POST /v1/email/threads": { threadId: `${CID}:ada@example.com:000001`, conversationId: `${CID}:ada@example.com`, ticket: "000001" } });
    const tool = toolNamed(buildCommsTools(), "outgoing_message");
    const answer = tool.run({ action: "email", to: "Ada <ada@example.com>", title: "Your order", body: "It shipped today." }, CTX);
    await settle();
    expect(seen.some((call) => call.key === "POST /v1/email/threads")).toBe(false);
    expect(current.value).toMatchObject({
      name: "outgoing_message",
      once: true,
      args: { channel: "Email", to: "Ada <ada@example.com>", subject: "Your order", message: "It shipped today." },
    });
    allowOnce(current.value!.id);
    expect(JSON.parse((await answer).output)).toMatchObject({ sent: true, channel: "email", to: "ada@example.com", threadId: `${CID}:ada@example.com:000001` });
    const sent = seen.find((call) => call.key === "POST /v1/email/threads");
    expect(sent?.body).toEqual({ computerId: CID, toAddr: "ada@example.com", toName: "Ada", subject: "Your order", body: "It shipped today." });
    expect(sent?.auth).toBe(`Bearer ${SESSION_JWT}`);
  });

  it("says held, not sent, when the workspace parks a member's email for approval", async () => {
    await connected({ "POST /v1/email/threads": { threadId: "t", scheduled: true, awaitingApproval: true } });
    const answer = toolNamed(buildCommsTools(), "outgoing_message").run({ action: "email", to: "bo@example.org", body: "hi" }, CTX);
    await settle();
    allowOnce(current.value!.id);
    expect(JSON.parse((await answer).output)).toMatchObject({ sent: false, held: true });
  });

  it("posts nothing when they cancel", async () => {
    await connected({ "POST /v1/email/threads": { threadId: "t" } });
    const answer = toolNamed(buildCommsTools(), "outgoing_message").run({ action: "email", to: "bo@example.org", body: "hi" }, CTX);
    await settle();
    refuse(current.value!.id);
    expect(JSON.parse((await answer).output)).toEqual({ sent: false, reason: "declined" });
    expect(seen.some((call) => call.key === "POST /v1/email/threads")).toBe(false);
  });

  it("gives the worker's refusal back in its own words", async () => {
    await connected({ "POST /v1/email/threads": [402, { error: "Email needs an active Overblast plan" }] });
    const answer = toolNamed(buildCommsTools(), "outgoing_message").run({ action: "email", to: "bo@example.org", body: "hi" }, CTX);
    await settle();
    allowOnce(current.value!.id);
    const result = await answer;
    expect(result).toEqual({ output: "Email needs an active Overblast plan", isError: true });
  });
});

describe("auto_reply_status reads the public agent's two switches", () => {
  const PUBLIC_AGENT = {
    configured: true,
    channels: [
      { channel: "social", platform: "instagram", enabled: true, state: "on" },
      { channel: "email", platform: "email", enabled: false, state: "off" },
    ],
  };

  it("answers from the channel's switch and the conversation's", async () => {
    await connected({
      [`GET /v1/auto-reply/computers/${CID}/public-agent`]: PUBLIC_AGENT,
      [`GET /v1/auto-reply/computers/${CID}/conversations/conv_1/auto-reply-off`]: { conversationId: "conv_1", off: true },
    });
    const out = JSON.parse((await toolNamed(buildCommsTools(), "auto_reply_status").run({ id: "conv_1" }, CTX)).output);
    expect(out).toMatchObject({ id: "conv_1", channel: "social", channelOn: true, conversationOff: true, canToggle: false });
    expect(out.answering).toMatch(/^no - it was switched off/);
    // Reading changes nothing.
    expect(seen.some((call) => call.key.startsWith("PUT "))).toBe(false);
  });

  it("gives the worker's refusal when neither switch can be read", async () => {
    await connected({
      [`GET /v1/auto-reply/computers/${CID}/public-agent`]: [403, { error: "Insufficient permissions. Required scope: auto-reply:read" }],
      [`GET /v1/auto-reply/computers/${CID}/conversations/conv_1/auto-reply-off`]: [403, { error: "Insufficient permissions. Required scope: auto-reply:read" }],
    });
    const result = await toolNamed(buildCommsTools(), "auto_reply_status").run({ id: "conv_1" }, CTX);
    expect(result.isError).toBe(true);
    expect(result.output).toContain("auto-reply:read");
  });
});

describe("the inbox pane's auto-reply line", () => {
  const routes = (sessionJwt: string) => ({
    "POST /v1/session-token": { token: sessionJwt, expiresAt: Math.floor(Date.now() / 1000) + 3600 },
    [`GET /v1/auto-reply/computers/${CID}/public-agent`]: { channels: [{ channel: "social", platform: "instagram", enabled: true }] },
    [`GET /v1/auto-reply/computers/${CID}/conversations/conv_1/auto-reply-off`]: { off: false },
    [`PUT /v1/auto-reply/computers/${CID}/conversations/conv_1/auto-reply-off`]: { ok: true },
    "GET /v1/w/conversations/conv_1/messages": { messages: [] },
    "POST /v1/conversations/conv_1/read": { ok: true },
  });

  it("lets an OWNER (scope *) switch the public agent off on one conversation, through the the plan door", async () => {
    await connected(routes(sessionJwtWith(["*"])));
    await toolNamed(buildCommsTools(), "inbox_list").run({}, CTX);
    await openCommsConversation("conv_1");
    await settle(16);
    expect(commsAutoReply.value).toMatchObject({ channelOn: true, conversationOff: false, canToggle: true });
    expect(await setCommsAutoReplyOff(true)).toBe(true);
    const put = seen.find((call) => call.key === `PUT /v1/auto-reply/computers/${CID}/conversations/conv_1/auto-reply-off`);
    expect(put?.body).toEqual({ off: true });
    expect(commsAutoReply.value.conversationOff).toBe(true);
  });

  it("shows a member the state and no switch, and never writes for them", async () => {
    await connected(routes(sessionJwtWith(["read", "dm"])));
    await toolNamed(buildCommsTools(), "inbox_list").run({}, CTX);
    await openCommsConversation("conv_1");
    await settle(16);
    expect(commsAutoReply.value.canToggle).toBe(false);
    expect(await setCommsAutoReplyOff(true)).toBe(false);
    expect(seen.some((call) => call.key.startsWith("PUT "))).toBe(false);
  });
});
