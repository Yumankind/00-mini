/**
 * THE PUBLIC AGENT'S KNOWLEDGE TOOLS, wired to the real stores and a fake worker
 *.
 *
 * `packages/agent-runtime/test/tools-public-knowledge.test.ts` holds the tools' own rules. Pinned
 * here: the tools exist only for a person whose session token covers the write scopes (an owner);
 * the read is the RAW business document; nothing is PUT before the person has seen the diff and said
 * yes; the PUT is the document itself as text, with the session JWT, on the doors the Mac uses.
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
const { buildPublicKnowledgeTools, installPublicKnowledgeTools, writableParts } = await import("../src/runtime/public-knowledge-bridge.js");

const CID = "ws-a";
const SESSION = "obs_abcdefgh.0123456789";
const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const sessionJwtWith = (scopes: string[]) => `${b64({ alg: "HS256" })}.${b64({ sub: "u1", computers: { [CID]: { scopes, ownerId: "u1" } } })}.sig`;

interface Seen {
  key: string;
  url: string;
  body: string | null;
  auth: string | null;
  type: string | null;
}
let seen: Seen[] = [];

function server(routes: Record<string, unknown>): typeof globalThis.fetch {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const method = (init?.method ?? "GET").toUpperCase();
    const key = `${method} ${new URL(url).pathname}`;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    seen.push({ key, url, body: init?.body ? String(init.body) : null, auth: headers.authorization ?? null, type: headers["content-type"] ?? null });
    const route = routes[key];
    if (route === undefined) return { ok: false, status: 404, text: async () => JSON.stringify({ error: `no route for ${key}` }) };
    const pair = Array.isArray(route) && typeof route[0] === "number" ? (route as [number, unknown]) : null;
    const status = pair ? pair[0] : 200;
    const body = pair ? pair[1] : route;
    return { ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) };
  }) as unknown as typeof globalThis.fetch;
}

const BUSINESS = "# Studio Vela\n\n## Hours\nMon-Fri 10-7\n";

function worker(sessionJwt: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    "POST /auth/access-token": { token: "eyJ.internal.sig", expiresIn: 3600 },
    "POST /v1/session-token": { token: sessionJwt, expiresAt: Math.floor(Date.now() / 1000) + 3600 },
    "GET /api/account/workspaces": { workspaces: [{ id: CID, name: "My agents", role: "owner", status: "active" }] },
    [`GET /api/computers/${CID}/ai-credits`]: { computerId: CID, aiCreditsBalanceCents: { workspace: 0, account: 0, total: 0 }, aiCreditPacks: [], currency: "usd" },
    [`GET /api/computers/${CID}/compute-usage`]: { plan: "overblast" },
    "GET /v1/addons/allowance": { features: [] },
    [`GET /v1/auto-reply/computers/${CID}/business-info`]: { content: BUSINESS },
    [`GET /v1/auto-reply/computers/${CID}/system-prompt`]: { content: "Be warm." },
    [`PUT /v1/auto-reply/computers/${CID}/business-info`]: { ok: true, size: 10, version: 4 },
    ...over,
  };
}

async function connected(scopes: string[], over: Record<string, unknown> = {}): Promise<void> {
  fake.sealed.set(OVERBLAST_SESSION_SECRET, SESSION);
  vi.stubGlobal("fetch", server(worker(sessionJwtWith(scopes), over)));
  await refreshFacts();
}

const CTX = { sandbox: "workspace", signal: new AbortController().signal, emit: () => {} } as unknown as ToolContext;

async function settle(rounds = 12): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
  await nextTick();
}

const named = (tools: Tool[], name: string) => tools.find((t) => t.schema.name === name)!;

beforeEach(() => {
  store.clear();
  seen = [];
  resetActivateBrain();
  resetConnections();
  resetOverblastAccount();
  resetApprovals();
  fake.sealed.clear();
  fake.vault.unlocked = true;
});

afterEach(() => {
  resetActivateBrain();
  resetConnections();
  resetOverblastAccount();
  resetApprovals();
  vi.unstubAllGlobals();
});

describe("who gets the tools", () => {
  it("gives an OWNER both tools once the workspace is connected", async () => {
    const setExtraTools = vi.fn();
    const stop = installPublicKnowledgeTools({ setExtraTools });
    expect(setExtraTools).toHaveBeenLastCalledWith([]);
    await connected(["*"]);
    await settle();
    const last = setExtraTools.mock.calls.at(-1)?.[0] as Tool[];
    expect(last.map((t) => t.schema.name)).toEqual(["public_knowledge_read", "public_knowledge_edit"]);
    expect(writableParts(CID)).toEqual(["persona", "business"]);
    stop();
  });

  it("gives a MEMBER nothing: no member permission maps to either write scope", async () => {
    const setExtraTools = vi.fn();
    const stop = installPublicKnowledgeTools({ setExtraTools });
    await connected(["read", "dm", "email:send", "webchat:manage"]);
    await settle();
    expect(setExtraTools.mock.calls.at(-1)?.[0]).toEqual([]);
    stop();
  });

  it("takes them away when the person signs out", async () => {
    const setExtraTools = vi.fn();
    const stop = installPublicKnowledgeTools({ setExtraTools });
    await connected(["*"]);
    await settle();
    resetOverblastAccount();
    resetActivateBrain();
    await settle();
    expect(setExtraTools.mock.calls.at(-1)?.[0]).toEqual([]);
    stop();
  });
});

describe("an edit, shown and then applied", () => {
  it("reads the RAW business document, shows the diff, and PUTs the text only after the yes", async () => {
    await connected(["*"]);
    await settle();
    const edit = named(buildPublicKnowledgeTools(), "public_knowledge_edit");
    const answer = edit.run({ part: "business", find: "Mon-Fri 10-7", replace: "Mon-Fri 9-6" }, CTX);
    await settle();
    expect(seen.find((c) => c.key === `GET /v1/auto-reply/computers/${CID}/business-info`)?.url).toContain("?raw=1");
    expect(seen.some((c) => c.key.startsWith("PUT "))).toBe(false);
    expect(current.value).toMatchObject({ name: "public_knowledge_edit", once: true });
    expect(String(current.value!.args.diff)).toContain("- Mon-Fri 10-7");
    expect(String(current.value!.args.diff)).toContain("+ Mon-Fri 9-6");
    allowOnce(current.value!.id);
    expect(JSON.parse((await answer).output)).toMatchObject({ applied: true, part: "business", version: 4 });
    const put = seen.find((c) => c.key === `PUT /v1/auto-reply/computers/${CID}/business-info`);
    expect(put?.body).toBe(BUSINESS.replace("Mon-Fri 10-7", "Mon-Fri 9-6"));
    expect(put?.type).toBe("text/markdown; charset=utf-8");
    expect(put?.auth).toBe(`Bearer ${sessionJwtWith(["*"])}`);
  });

  it("writes nothing when the owner says no", async () => {
    await connected(["*"]);
    await settle();
    const answer = named(buildPublicKnowledgeTools(), "public_knowledge_edit").run({ part: "business", append: "## FAQ\nParking: yes" }, CTX);
    await settle();
    refuse(current.value!.id);
    expect(JSON.parse((await answer).output)).toEqual({ applied: false, reason: "declined" });
    expect(seen.some((c) => c.key.startsWith("PUT "))).toBe(false);
  });

  it("gives the worker's refusal back in its own words", async () => {
    await connected(["*"], { [`PUT /v1/auto-reply/computers/${CID}/business-info`]: [403, { error: "Insufficient permissions. Required scope: business-data:update" }] });
    await settle();
    const answer = named(buildPublicKnowledgeTools(), "public_knowledge_edit").run({ part: "business", append: "x" }, CTX);
    await settle();
    allowOnce(current.value!.id);
    expect(await answer).toEqual({ output: "Insufficient permissions. Required scope: business-data:update", isError: true });
  });
});
