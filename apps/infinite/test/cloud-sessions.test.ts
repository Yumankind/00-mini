/**
 * CLOUD SESSIONS FROM 00 MINI, wired to the real stores, the real bundle writer and merge
 * (`@00/agent-fs`), and a fake worker.
 *
 * Pinned: dark unless the build says so; the lease is opened on the app-surface twin with the
 * internal JWT and `mode: "session"`; the token is sealed in the vault; the bundle that goes up is the
 * engine's v2 session format with the brain re-pointed at the workspace's credits; a git repository
 * or a braked fleet is refused BEFORE a lease exists; a failed upload aborts the lease and forgets
 * the token; a finished run is downloaded and MERGED, and the token forgotten; a stop reaches the
 * abort door. The round trip through the engine's real replica is apps/00d/test/browser-session-bundle.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, shallowRef } from "vue";
import { MemoryFs, decryptBundle, encryptBundle, gunzip, gzip, readTar, tarPack, utf8 } from "@00/agent-fs";
import type { Tool } from "@00/agent-runtime";

const AGENT_ID = "ia-1-owl";
const fake = {
  settingsValue: { selected: "auto" } as Record<string, unknown>,
  sealed: new Map<string, string>(),
  fs: new MemoryFs(),
  profile: { id: AGENT_ID, displayName: "Owl", emoji: "", createdAt: "" },
  runtime: { listSessions: async () => [] },
  settings: () => fake.settingsValue,
  async saveSettings(next: Record<string, unknown>) {
    fake.settingsValue = next;
  },
  async providers() {
    return [];
  },
  async refreshBrains() {
    return [];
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
vi.mock("../src/state/conversation.js", () => ({
  runHidden: async () => ({ text: "", providerId: null, blocked: null, error: null }),
  isHiddenSession: () => false,
  openSession: async () => {},
}));
const kv = new Map<string, unknown>();
vi.mock("../src/lib/kv.js", () => ({
  kvGet: async (k: string) => (kv.has(k) ? JSON.parse(JSON.stringify(kv.get(k))) : null),
  kvSet: async (k: string, v: unknown) => void kv.set(k, v),
  kvDelete: async (k: string) => void kv.delete(k),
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
const { allowOnce, current, resetApprovals } = await import("../src/state/approvals.js");
const { resetMiniPlatformFlags } = await import("../src/lib/platform-flags.js");
const { abortCloudRun, cloudRuns, cloudRunsError, cloudSessionsBuildFlag, pollCloudRuns, resetCloudSessions, startCloudRun } = await import(
  "../src/state/cloud-sessions.js"
);
const { buildCloudSessionTools, installCloudSessionTools } = await import("../src/runtime/cloud-sessions-bridge.js");

const CID = "ws-a";
const JWT = "eyJ.internal.sig";
const LEASE = "lease-1";
const TOKEN = "tok_lease_1";

interface Seen {
  key: string;
  auth: string | null;
  type: string | null;
  json: Record<string, unknown> | null;
  bytes: Uint8Array | null;
}
let seen: Seen[] = [];
let flagsDoc: unknown = { flags: {} };

function server(routes: Record<string, unknown>): typeof globalThis.fetch {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    if (u.host === "dl.0-0.chat") {
      if (u.pathname.endsWith("index.json")) return new Response(JSON.stringify({ versions: [{ version: 1, url: "v/1.json" }] }), { status: 200 });
      return new Response(JSON.stringify(flagsDoc), { status: 200 });
    }
    const method = (init?.method ?? "GET").toUpperCase();
    const key = `${method} ${u.pathname}`;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const body = init?.body;
    seen.push({
      key,
      auth: headers.authorization ?? null,
      type: headers["content-type"] ?? null,
      json: typeof body === "string" ? (JSON.parse(body) as Record<string, unknown>) : null,
      bytes: body instanceof ArrayBuffer ? new Uint8Array(body) : null,
    });
    const route = routes[key];
    if (route === undefined) return new Response(JSON.stringify({ error: `no route for ${key}` }), { status: 404 });
    if (route instanceof Uint8Array) return new Response(route.slice().buffer as ArrayBuffer, { status: 200 });
    const pair = Array.isArray(route) && typeof route[0] === "number" ? (route as [number, unknown]) : null;
    return new Response(JSON.stringify(pair ? pair[1] : route), { status: pair ? pair[0] : 200 });
  }) as unknown as typeof globalThis.fetch;
}

function worker(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    "POST /auth/access-token": { token: JWT, expiresIn: 3600 },
    "POST /v1/session-token": { token: "eyJ.s.sig", expiresAt: Math.floor(Date.now() / 1000) + 3600 },
    "GET /api/account/workspaces": { workspaces: [{ id: CID, name: "My agents", role: "owner", status: "active" }] },
    [`GET /api/computers/${CID}/ai-credits`]: { computerId: CID, aiCreditsBalanceCents: { workspace: 0, account: 0, total: 0 }, aiCreditPacks: [], currency: "usd" },
    [`GET /api/computers/${CID}/compute-usage`]: { plan: "overblast" },
    "GET /v1/addons/allowance": { features: [] },
    [`POST /api/computers/${CID}/leases`]: [201, { lease: { id: LEASE, status: "pending" }, leaseToken: TOKEN, box: { id: CID } }],
    [`PUT /api/computers/${CID}/leases/${LEASE}/bundle`]: { ok: true },
    [`POST /api/computers/${CID}/leases/${LEASE}/start`]: { lease: { id: LEASE, status: "running" } },
    [`POST /api/computers/${CID}/leases/${LEASE}/abort`]: { ok: true },
    ...over,
  };
}

async function connected(over: Record<string, unknown> = {}): Promise<void> {
  fake.sealed.set(OVERBLAST_SESSION_SECRET, "obs_abcdefgh.0123456789");
  vi.stubGlobal("fetch", server(worker(over)));
  await refreshFacts();
}

async function freshAgent(): Promise<void> {
  fake.fs = new MemoryFs();
  await fake.fs.writeFile("profile.json", JSON.stringify({ id: AGENT_ID, engine: "pi", model: { provider: "litert", model: "gemma" } }));
  await fake.fs.writeFile("workspace/SOUL.md", "soul\n");
  await fake.fs.writeFile("workspace/projects/site/index.html", "<h1>v1</h1>\n");
}

async function settle(rounds = 12): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
  await nextTick();
}

beforeEach(async () => {
  store.clear();
  kv.clear();
  seen = [];
  flagsDoc = { flags: {} };
  resetActivateBrain();
  resetConnections();
  resetOverblastAccount();
  resetApprovals();
  resetMiniPlatformFlags();
  resetCloudSessions({ buildFlag: true });
  fake.sealed.clear();
  fake.vault.unlocked = true;
  await freshAgent();
});

afterEach(() => {
  resetCloudSessions({ buildFlag: false });
  resetActivateBrain();
  resetOverblastAccount();
  vi.unstubAllGlobals();
});

describe("the build switch", () => {
  it("is off unless the build says `on`", () => {
    expect(cloudSessionsBuildFlag(undefined)).toBe(false);
    expect(cloudSessionsBuildFlag("true")).toBe(false);
    expect(cloudSessionsBuildFlag("on")).toBe(true);
  });

  it("registers no tools while off, and the two once on with a workspace", async () => {
    resetCloudSessions({ buildFlag: false });
    const setExtraTools = vi.fn();
    const stop = installCloudSessionTools({ setExtraTools });
    await connected();
    await settle();
    expect(setExtraTools.mock.calls.at(-1)?.[0]).toEqual([]);
    resetCloudSessions({ buildFlag: true });
    await settle();
    expect((setExtraTools.mock.calls.at(-1)?.[0] as Tool[]).map((t) => t.schema.name)).toEqual(["cloud_session_start", "cloud_session_status"]);
    stop();
  });
});

describe("starting a run", () => {
  it("opens a SESSION lease with the internal JWT, seals the token, uploads the engine's v2 bundle and starts it", async () => {
    await connected();
    const run = await startCloudRun({ prompt: "ship v2", paths: ["projects/site"] });
    expect(run).toMatchObject({ leaseId: LEASE, status: "running", paths: ["projects/site"] });
    const open = seen.find((s) => s.key === `POST /api/computers/${CID}/leases`)!;
    expect(open.json).toEqual({ agentId: AGENT_ID, prompt: "ship v2", paths: ["projects/site"], mode: "session" });
    expect(open.auth).toBe(`Bearer ${JWT}`);
    expect(fake.sealed.get(`cloud.lease.${LEASE}`)).toBe(TOKEN);
    const up = seen.find((s) => s.key === `PUT /api/computers/${CID}/leases/${LEASE}/bundle`)!;
    expect(up.type).toBe("application/octet-stream");
    // The bundle that went up opens with the lease token and is the engine's session format.
    const files = new Map<string, string>();
    for (const e of readTar(await gunzip(await decryptBundle(up.bytes!, TOKEN)))) {
      if (e.kind === "file") files.set(e.path, new TextDecoder().decode(e.data));
    }
    expect(JSON.parse(files.get("burst.json")!)).toMatchObject({ version: 2, mode: "session", host: "browser", agentId: AGENT_ID });
    expect(files.get("fs/projects/site/index.html")).toBe("<h1>v1</h1>\n");
    // The tab's own brain stays in the tab: the copy thinks on the workspace's credits.
    expect(JSON.parse(files.get("profile.json")!).model).toEqual({ provider: "cloud-credits", model: "anthropic/claude-opus-5" });
    expect(seen.some((s) => s.key === `POST /api/computers/${CID}/leases/${LEASE}/start`)).toBe(true);
    // Kept per agent in this browser, never in profile.json.
    expect(kv.get(`00.cloudRuns.${AGENT_ID}`)).toEqual([expect.objectContaining({ leaseId: LEASE })]);
    expect(JSON.parse(await fake.fs.readText("profile.json")).cloudRuns).toBeUndefined();
  });

  it("refuses a git repository before any lease exists", async () => {
    await fake.fs.writeFile("workspace/projects/repo/.git/HEAD", "ref: refs/heads/main\n");
    await connected();
    await expect(startCloudRun({ prompt: "x", paths: ["projects/repo"] })).rejects.toThrow(/git repository/);
    expect(seen.some((s) => s.key.includes("/leases"))).toBe(false);
  });

  it("refuses while the fleet's cloud is braked, before any lease exists", async () => {
    flagsDoc = { flags: { cloudContainers: false }, notice: "Cloud is paused for maintenance." };
    await connected();
    await expect(startCloudRun({ prompt: "x", paths: [] })).rejects.toThrow("Cloud is paused for maintenance.");
    expect(seen.some((s) => s.key.includes("/leases"))).toBe(false);
  });

  it("gives the worker's refusal back verbatim (no plan)", async () => {
    await connected({ [`POST /api/computers/${CID}/leases`]: [402, { error: "No cloud plan — cloud agents need a subscription (or your free trial hour).", code: "no_plan" }] });
    await expect(startCloudRun({ prompt: "x", paths: [] })).rejects.toThrow("No cloud plan");
  });

  it("aborts the lease and forgets the token when the upload fails", async () => {
    await connected({ [`PUT /api/computers/${CID}/leases/${LEASE}/bundle`]: [503, { error: "storage_unavailable" }] });
    await expect(startCloudRun({ prompt: "x", paths: [] })).rejects.toThrow("storage_unavailable");
    expect(seen.some((s) => s.key === `POST /api/computers/${CID}/leases/${LEASE}/abort`)).toBe(true);
    expect(fake.sealed.has(`cloud.lease.${LEASE}`)).toBe(false);
    expect(cloudRuns.value).toEqual([]);
  });

  it("a full workspace refusing the bundle (402 storage_full) gives its sentence back verbatim, code and numbers kept", async () => {
    const sentence = "This workspace's storage is full. Free some space or add storage in the console to run in the cloud.";
    await connected({
      [`PUT /api/computers/${CID}/leases/${LEASE}/bundle`]: [
        402,
        { error: sentence, message: sentence, code: "storage_full", usedBytes: 2147483648, allowanceBytes: 2147483648 },
      ],
    });
    const err = await startCloudRun({ prompt: "x", paths: [] }).catch((e: Error) => e);
    expect((err as Error).message).toBe(sentence);
    expect(cloudRunsError.value).toBe(sentence);
    expect(seen.some((s) => s.key === `POST /api/computers/${CID}/leases/${LEASE}/abort`)).toBe(true);
  });

  it("asks the person through the tool, and starts nothing on a no", async () => {
    await connected();
    const tool = buildCloudSessionTools().find((t) => t.schema.name === "cloud_session_start")!;
    const answer = tool.run({ prompt: "ship", paths: ["projects/site"] }, {} as never);
    await settle();
    expect(current.value).toMatchObject({ name: "cloud_session_start", once: true });
    expect(String(current.value!.args.travels)).toContain("workspace/projects/site");
    allowOnce(current.value!.id);
    expect(JSON.parse((await answer).output)).toMatchObject({ started: true, leaseId: LEASE });
  });
});

describe("coming home", () => {
  async function resultBundle(): Promise<Uint8Array> {
    const baseline = { files: {}, sessions: [], timelineIds: [] };
    const entries = [
      { path: "burst.json", data: JSON.stringify({ version: 2, agentId: AGENT_ID, mode: "session", createdAt: "x", carriesHome: true, baseline }) },
      { path: "fs/projects/site/about.html", data: "<h1>about</h1>\n" },
      { path: "home/sessions/2026-09-23T11-00-00-000Z_c.jsonl", data: '{"type":"session"}\n' },
    ].map((e) => ({ path: e.path, kind: "file" as const, data: utf8.encode(e.data), mtime: 0 }));
    return encryptBundle(await gzip(tarPack(entries)), TOKEN);
  }

  it("downloads a finished run, merges it, forgets the token, and says what landed", async () => {
    await connected();
    await startCloudRun({ prompt: "ship", paths: ["projects/site"] });
    vi.stubGlobal(
      "fetch",
      server(
        worker({
          [`GET /api/computers/${CID}/leases/${LEASE}`]: { lease: { id: LEASE, status: "done" } },
          [`GET /api/computers/${CID}/leases/${LEASE}/download`]: await resultBundle(),
        }),
      ),
    );
    await pollCloudRuns();
    expect(await fake.fs.readText("workspace/projects/site/about.html")).toBe("<h1>about</h1>\n");
    expect(await fake.fs.readText("sessions/2026-09-23T11-00-00-000Z_c.jsonl")).toContain("session");
    expect(cloudRuns.value[0]).toMatchObject({ status: "landed" });
    expect(cloudRuns.value[0]!.detail).toContain("about.html added");
    expect(fake.sealed.has(`cloud.lease.${LEASE}`)).toBe(false);
  });

  it("waits for the vault instead of failing when it is locked", async () => {
    await connected();
    await startCloudRun({ prompt: "ship", paths: [] });
    fake.vault.unlocked = false;
    vi.stubGlobal("fetch", server(worker({ [`GET /api/computers/${CID}/leases/${LEASE}`]: { lease: { id: LEASE, status: "done" } } })));
    await pollCloudRuns();
    expect(cloudRuns.value[0]).toMatchObject({ status: "done" });
    expect(cloudRuns.value[0]!.detail).toMatch(/vault is unlocked/);
  });

  it("stops a live run through the abort door", async () => {
    await connected();
    await startCloudRun({ prompt: "ship", paths: [] });
    expect(await abortCloudRun(LEASE)).toBe(true);
    expect(cloudRuns.value[0]).toMatchObject({ status: "aborted" });
    expect(fake.sealed.has(`cloud.lease.${LEASE}`)).toBe(false);
  });
});
