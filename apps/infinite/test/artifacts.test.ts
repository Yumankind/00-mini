/**
 * COLLABORATIVE ARTIFACTS FROM 00 MINI, wired to the real stores
 * and a fake worker.
 *
 * Pinned: the five tools exist only while a workspace is connected AND its worker answers the config
 * read (a 404 is dark); every call carries the SESSION JWT on `/v1/artifacts…`; a small file is created
 * inline, a folder in three content-addressed steps that PUT only the missing blobs; an update sends
 * the last head this browser saw and a moved base is refused, never overwritten; comments come back
 * grouped by thread; a pull writes into the workspace and refuses a path that would leave it; opening
 * uses the handoff code in a URL FRAGMENT only; the sheet's anchors carry the never-indexed rel.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { nextTick, shallowRef } from "vue";
import { MemoryFs } from "@00/agent-fs";
import { artifactShareTool, readShareArgs, type ArtifactsBridge, type Tool } from "@00/agent-runtime";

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
const art = await import("../src/state/artifacts.js");
const { installArtifactTools, createArtifactsBridge } = await import("../src/runtime/artifacts-bridge.js");

const CID = "ws-a";
const SESSION_JWT = "eyJ.s.sig";
const AID = "art_abcdefghijklmnopqrst";

interface Seen {
  key: string;
  auth: string | null;
  type: string | null;
  json: Record<string, unknown> | null;
  bytes: Uint8Array | null;
  query: string;
}
let seen: Seen[] = [];
type Route = unknown | ((s: Seen) => [number, unknown]);

function server(routes: Record<string, Route>): typeof globalThis.fetch {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    const method = (init?.method ?? "GET").toUpperCase();
    const key = `${method} ${decodeURIComponent(u.pathname)}`;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const body = init?.body;
    const s: Seen = {
      key,
      auth: headers.authorization ?? null,
      type: headers["content-type"] ?? null,
      json: typeof body === "string" ? (JSON.parse(body) as Record<string, unknown>) : null,
      bytes: body instanceof Uint8Array ? body : null,
      query: u.search,
    };
    seen.push(s);
    const route = routes[key];
    if (route === undefined) return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
    if (typeof route === "function") {
      const [status, out] = (route as (s: Seen) => [number, unknown])(s);
      return new Response(JSON.stringify(out), { status });
    }
    if (route instanceof Uint8Array) return new Response(route.slice().buffer as ArrayBuffer, { status: 200 });
    const pair = Array.isArray(route) && typeof route[0] === "number" ? (route as [number, unknown]) : null;
    return new Response(JSON.stringify(pair ? pair[1] : route), { status: pair ? pair[0] : 200 });
  }) as unknown as typeof globalThis.fetch;
}

const doc = (over: Record<string, unknown> = {}) => ({
  id: AID,
  computerId: CID,
  kind: "file",
  title: "notes.md",
  url: "https://collab.example.test/a/abcdefghij",
  entry: "notes.md",
  headVersion: 1,
  openComments: 2,
  lastActivityAt: null,
  updatedAt: "2026-09-24T10:00:00Z",
  ...over,
});

function worker(over: Record<string, Route> = {}): Record<string, Route> {
  return {
    "POST /auth/access-token": { token: "eyJ.internal.sig", expiresIn: 3600 },
    "POST /v1/session-token": { token: SESSION_JWT, expiresAt: Math.floor(Date.now() / 1000) + 3600 },
    "GET /api/account/workspaces": { workspaces: [{ id: CID, name: "My agents", role: "owner", status: "active" }] },
    [`GET /api/computers/${CID}/ai-credits`]: { computerId: CID, aiCreditsBalanceCents: { workspace: 0, account: 0, total: 0 }, aiCreditPacks: [], currency: "usd" },
    [`GET /api/computers/${CID}/compute-usage`]: { plan: "overblast" },
    "GET /v1/addons/allowance": { features: [] },
    [`GET /v1/artifacts/computers/${CID}/config`]: {
      enabled: true,
      paused: false,
      collabOrigin: "https://collab.example.test",
      linkLevels: ["none", "read", "comment"],
      linkExpiryOptions: [{ id: "7d", days: 7, default: true }],
    },
    [`GET /v1/artifacts/computers/${CID}`]: { artifacts: [doc()], nextCursor: null },
    ...over,
  };
}

async function connected(over: Record<string, Route> = {}): Promise<void> {
  fake.sealed.set(OVERBLAST_SESSION_SECRET, "obs_abcdefgh.0123456789");
  vi.stubGlobal("fetch", server(worker(over)));
  await refreshFacts();
  await art.refreshArtifactsGate();
}

async function settle(rounds = 20): Promise<void> {
  for (let i = 0; i < rounds; i += 1) await Promise.resolve();
  await nextTick();
}

const v1 = () => seen.filter((s) => s.key.includes("/v1/artifacts"));

beforeEach(async () => {
  store.clear();
  kv.clear();
  seen = [];
  resetActivateBrain();
  resetConnections();
  resetOverblastAccount();
  art.resetArtifacts();
  fake.sealed.clear();
  fake.fs = new MemoryFs();
  await fake.fs.writeFile("workspace/files/Notes v2.md", "# hello\n");
  await fake.fs.writeFile("workspace/projects/site/index.html", "<h1>v1</h1>");
  await fake.fs.writeFile("workspace/projects/site/app.css", "body{}");
  await fake.fs.writeFile("workspace/projects/site/.env", "SECRET=1");
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetActivateBrain();
  resetOverblastAccount();
  art.resetArtifacts();
});

describe("the gate", () => {
  it("is off with no workspace, ready when the worker answers the config, off again on a 404", async () => {
    expect(art.artifactsGate.value).toBe("off");
    await connected();
    expect(art.artifactsGate.value).toBe("ready");
    expect(v1()[0]).toMatchObject({ key: `GET /v1/artifacts/computers/${CID}/config`, auth: `Bearer ${SESSION_JWT}` });
    vi.stubGlobal("fetch", server(worker({ [`GET /v1/artifacts/computers/${CID}/config`]: [404, { error: "Not found" }] })));
    await art.refreshArtifactsGate();
    expect(art.artifactsGate.value).toBe("off");
  });

  it("puts the five tools on the table only while ready", async () => {
    const setExtraTools = vi.fn();
    const stop = installArtifactTools({ setExtraTools });
    await settle();
    expect((setExtraTools.mock.calls.at(-1)?.[0] as Tool[]).length).toBe(0);
    await connected();
    await settle();
    const names = (setExtraTools.mock.calls.at(-1)?.[0] as Tool[]).map((t) => t.schema.name);
    expect(names).toEqual(["artifact_share", "artifact_update", "artifact_comments", "artifact_reply", "artifact_pull"]);
    stop();
  });
});

describe("sharing and updating", () => {
  it("creates a small file inline, with a safe name, on the session JWT", async () => {
    await connected({
      [`POST /v1/artifacts/computers/${CID}`]: [201, { artifact: doc({ entry: "Notes-v2.md" }), version: { n: 1 } }],
    });
    const r = await art.shareFromWorkspace({ path: "files/Notes v2.md" });
    expect(r).toEqual({ artifactId: AID, url: "https://collab.example.test/a/abcdefghij", version: 1, invited: [], skipped: [] });
    const create = seen.find((s) => s.key === `POST /v1/artifacts/computers/${CID}`)!;
    expect(create.auth).toBe(`Bearer ${SESSION_JWT}`);
    expect(create.json).toEqual({ title: "Notes v2.md", kind: "file", entry: "Notes-v2.md", files: [{ path: "Notes-v2.md", base64: btoa("# hello\n") }] });
    expect(await art.sharedFromPath("files/Notes v2.md")).toBe(AID);
  });

  it("a full workspace (402 storage_full) refuses with the worker's sentence verbatim", async () => {
    const sentence = "This workspace's storage is full. Free some space or add storage in the console to share again.";
    await connected({
      [`POST /v1/artifacts/computers/${CID}`]: [
        402,
        { error: sentence, message: sentence, code: "storage_full", usedBytes: 2147483648, allowanceBytes: 2147483648 },
      ],
    });
    const err = await art.shareFromWorkspace({ path: "files/Notes v2.md" }).catch((e: Error) => e);
    expect((err as Error).message).toBe(sentence);
  });

  it("uploads a folder in three steps, skipping dot-files and PUTting only the missing blob", async () => {
    let missingSha = "";
    await connected({
      [`POST /v1/artifacts/computers/${CID}`]: [201, { artifact: doc({ kind: "site", headVersion: 0 }), version: null }],
      [`POST /v1/artifacts/${AID}/uploads`]: (s: Seen) => {
        const files = (s.json!.files as { path: string; sha256: string }[]);
        missingSha = files.find((f) => f.path === "app.css")!.sha256;
        return [200, { missing: [missingSha] }];
      },
      [`POST /v1/artifacts/${AID}/versions`]: [201, { version: { n: 1 }, artifact: doc({ kind: "site", headVersion: 1 }) }],
    });
    // The blob route is keyed by its sha, known only after the uploads call: answer any PUT.
    const f = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    const inner = f.getMockImplementation()!;
    f.mockImplementation(async (url: string, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "PUT") {
        seen.push({ key: `PUT ${new URL(url).pathname}`, auth: (init!.headers as Record<string, string>).authorization, type: (init!.headers as Record<string, string>)["content-type"], json: null, bytes: init!.body as Uint8Array, query: "" });
        return new Response(JSON.stringify({ ok: true }), { status: 201 });
      }
      return inner(url, init);
    });
    const r = await art.shareFromWorkspace({ path: "projects/site", title: "Site" });
    expect(r.version).toBe(1);
    const uploads = seen.find((s) => s.key === `POST /v1/artifacts/${AID}/uploads`)!;
    expect((uploads.json!.files as { path: string }[]).map((x) => x.path)).toEqual(["app.css", "index.html"]);
    const puts = seen.filter((s) => s.key.startsWith("PUT "));
    expect(puts.map((p) => p.key)).toEqual([`PUT /v1/artifacts/${AID}/blobs/${missingSha}`]);
    expect(puts[0].type).toBe("application/octet-stream");
    expect(new TextDecoder().decode(puts[0].bytes!)).toBe("body{}");
    expect(seen.find((s) => s.key === `POST /v1/artifacts/${AID}/versions`)!.json).toMatchObject({ entry: "index.html" });
  });

  it("updates with the last head it saw, and refuses a moved base without overwriting", async () => {
    kv.set(`00.artifacts.${AGENT_ID}`, { [AID]: { path: "files/Notes v2.md", lastSeenHead: 2 } });
    const bases: number[] = [];
    await connected({
      [`GET /v1/artifacts/${AID}`]: { artifact: doc({ headVersion: 4, entry: "Notes-v2.md" }) },
      [`POST /v1/artifacts/${AID}/uploads`]: { missing: [] },
      [`POST /v1/artifacts/${AID}/versions`]: (s: Seen) => {
        bases.push(s.json!.baseVersion as number);
        return s.json!.baseVersion === 4 ? [201, { version: { n: 5 }, artifact: doc({ headVersion: 5 }) }] : [409, { error: "moved", code: "base_version_moved", headVersion: 4 }];
      },
    });
    await expect(art.updateFromWorkspace({ id: AID })).rejects.toThrow(/Nothing was overwritten/);
    const r = await art.updateFromWorkspace({ id: AID, overwrite: true });
    expect(r.version).toBe(5);
    expect(bases).toEqual([2, 4]);
  });
});

describe("comments, replies and pulls", () => {
  it("groups by thread and replies flat, marking the thread done", async () => {
    await connected({
      [`GET /v1/artifacts/${AID}/comments`]: {
        comments: [
          { id: "c1", threadId: "c1", parentId: null, author: { name: "Gil" }, body: "Bigger logo", anchor: { kind: "page" }, state: "open", createdAt: "1" },
          { id: "r1", threadId: "c1", parentId: "c1", author: { name: "Ana" }, body: "Agreed", anchor: null, state: null, createdAt: "2" },
        ],
        openCount: 1,
        nextCursor: null,
      },
      [`POST /v1/artifacts/${AID}/comments`]: [201, { comment: { id: "r2", threadId: "c1" } }],
      [`POST /v1/artifacts/${AID}/comments/c1/done`]: { comment: {} },
    });
    const bridge = createArtifactsBridge();
    const c = await bridge.comments({ id: AID, state: "open" });
    expect(c.openCount).toBe(1);
    expect(c.threads[0]).toMatchObject({ id: "c1", author: "Gil", replies: [{ id: "r1", author: "Ana", body: "Agreed" }] });
    const r = await bridge.reply({ id: AID, commentId: "r1", text: "Done in v3", resolve: true });
    expect(r).toEqual({ comment: { id: "r2", threadId: "c1" }, resolved: true });
    expect(seen.find((s) => s.key === `POST /v1/artifacts/${AID}/comments`)!.json).toEqual({ body: "Done in v3", parentId: "r1" });
  });

  it("pulls into the workspace, and refuses a manifest path that would leave it", async () => {
    await connected({
      [`GET /v1/artifacts/${AID}/versions/head`]: { version: { n: 3 }, entry: "index.html", files: [{ path: "index.html", size: 3 }] },
      [`GET /v1/artifacts/${AID}/versions/3/files/index.html`]: new TextEncoder().encode("<p>"),
      [`GET /v1/artifacts/${AID}/versions/2`]: { version: { n: 2 }, entry: "x", files: [{ path: "../x", size: 1 }] },
    });
    const r = await art.pullIntoWorkspace({ id: AID, into: "projects/pulled" });
    expect(r).toEqual({ version: 3, files: 1, path: "projects/pulled" });
    expect(await fake.fs.readText("workspace/projects/pulled/index.html")).toBe("<p>");
    await expect(art.pullIntoWorkspace({ id: AID, version: 2, into: "projects/p2" })).rejects.toThrow(/will not write/);
    await expect(art.pullIntoWorkspace({ id: AID, into: "../outside" })).rejects.toThrow(/inside the workspace/);
  });
});

describe("opening", () => {
  it("reserves a tab, then points it at the handoff FRAGMENT URL on the server's origin", async () => {
    await connected({ [`POST /v1/artifacts/computers/${CID}/handoff`]: [201, { code: "C0DE", postUrl: "https://collab.example.test/x/handoff", expiresIn: 60 }] });
    const tab = { location: { href: "" }, closed: false, opener: {} as unknown, close: vi.fn() };
    vi.stubGlobal("window", { open: vi.fn(() => tab) });
    await art.openArtifactTab(AID);
    expect(tab.location.href).toBe("https://collab.example.test/x/handoff#code=C0DE");
    expect(tab.opener).toBeNull();
    expect(seen.find((s) => s.key.endsWith("/handoff"))!.json).toEqual({ artifactId: AID });
    expect(art.handoffFragmentUrl("https://collab.example.test/x/handoff", "a b")).toBe("https://collab.example.test/x/handoff#code=a%20b");
  });
});

describe("the tool's own rules", () => {
  const bridge = { share: vi.fn(async () => ({ artifactId: AID, url: "u", version: 1, invited: [], skipped: [] })) } as unknown as ArtifactsBridge;
  it("asks the person before reaching anyone outside the workspace", async () => {
    const tool = artifactShareTool(bridge);
    expect(await tool.tierFor!({ path: "a" }, {} as never)).toBe("safe");
    expect(await tool.tierFor!({ path: "a", emails: ["x@y.com"] }, {} as never)).toBe("confirm");
    expect(await tool.tierFor!({ path: "a", link: { level: "read" } }, {} as never)).toBe("confirm");
  });
  it("reads its arguments strictly", () => {
    expect(readShareArgs({ path: "/workspace/files/a.md/", emails: ["A@B.com", "a@b.com"], link: { level: "comment" } })).toEqual({
      path: "files/a.md",
      emails: ["a@b.com"],
      link: { level: "comment", expires: "7d" },
    });
    expect(() => readShareArgs({ path: "x", link: { level: "edit" } })).toThrow(/read.*comment/);
    expect(() => readShareArgs({ path: "x", emails: ["not-an-email"] })).toThrow(/not email/);
    expect(() => readShareArgs({ path: "x", link: { level: "read", expires: "2y" } })).toThrow(/expiry/);
  });
});

describe("the sheet", () => {
  const sheet = readFileSync(new URL("../src/components/ArtifactsSheet.vue", import.meta.url), "utf8");
  const pane = readFileSync(new URL("../src/components/FilesPane.vue", import.meta.url), "utf8");
  it("carries the never-indexed rel on every anchor, and offers view and comment only", () => {
    expect(sheet).toContain('const REL = "nofollow noreferrer noopener"');
    for (const a of sheet.match(/<a\b[^>]*>/g) ?? []) expect(a).toContain(':rel="REL"');
    expect(sheet).not.toMatch(/value="edit"|value="write"/);
  });
  it("offers a level or preset only when the server's lists name it", () => {
    expect(sheet).toContain(`<option v-if="levels.includes('read')" value="read">`);
    expect(sheet).toContain(`<option v-if="levels.includes('comment')" value="comment">`);
    expect(sheet).toContain(`<option v-if="presets.includes('view')" value="view">`);
    expect(sheet).toContain(`<option v-if="presets.includes('comment')" value="comment">`);
    expect(sheet).not.toMatch(/<option value="/);
  });
  it("is offered from the Files pane only while the gate is ready", () => {
    expect(pane).toContain(`v-if="artifactsGate === 'ready'"`);
    expect(pane).toContain("<ArtifactsSheet");
  });
});


// ── P2: live editing ──────────────────────────────────────────

const editingConfig = {
  enabled: true,
  paused: false,
  collabOrigin: "https://collab.example.test",
  linkLevels: ["none", "read", "comment", "write"],
  linkExpiryOptions: [{ id: "7d", days: 7, default: true }],
  grantPresets: [{ id: "view", perms: ["read"] }, { id: "comment", perms: ["read", "comment"] }, { id: "edit", perms: ["read", "comment", "write"] }],
  creatableKinds: ["file", "site", "document"],
  editing: { enabled: true, editableKinds: ["file", "site", "document"] },
};
const editing = (over: Record<string, Route> = {}) => connected({ [`GET /v1/artifacts/computers/${CID}/config`]: editingConfig, ...over });

describe("P2 in 00 Mini", () => {
  it("rebuilds the tools with editing when the config says so: as: document and live pulls appear", async () => {
    const setExtraTools = vi.fn();
    const stop = installArtifactTools({ setExtraTools });
    await connected();
    await settle();
    const share = () => (setExtraTools.mock.calls.at(-1)?.[0] as Tool[]).find((t) => t.schema.name === "artifact_share")!;
    expect((share().schema.parameters as { properties: Record<string, unknown> }).properties).not.toHaveProperty("as");
    await editing();
    await settle();
    expect(art.artifactsEditingOn.value).toBe(true);
    expect((share().schema.parameters as { properties: Record<string, unknown> }).properties).toHaveProperty("as");
    stop();
  });

  it("shares a Markdown file as a document in one call, from.markdown, and refuses it while editing is off", async () => {
    await fake.fs.writeFile("workspace/notes/brief.md", "# Brief\n");
    await editing({ [`POST /v1/artifacts/computers/${CID}`]: [201, { artifact: doc({ kind: "document", entry: "doc.html" }), version: { n: 1 } }] });
    const r = await art.shareFromWorkspace({ path: "notes/brief.md", as: "document" });
    expect(r).toMatchObject({ artifactId: AID, version: 1, kind: "document" });
    expect(seen.find((x) => x.key === `POST /v1/artifacts/computers/${CID}`)!.json).toEqual({ title: "brief", kind: "document", from: { markdown: "# Brief\n" } });
    await expect(art.shareFromWorkspace({ path: "projects/site", as: "document" })).rejects.toThrow(/Markdown/);
    await connected();
    await expect(art.shareFromWorkspace({ path: "notes/brief.md", as: "document" })).rejects.toThrow(/live editing is not on/);
  });

  it("an update reports a merge, or no changes, and a merge_conflict names the file and asks", async () => {
    kv.set(`00.artifacts.${AGENT_ID}`, { [AID]: { path: "files/Notes v2.md", lastSeenHead: 7 } });
    let answer: [number, unknown] = [201, { version: { n: 10 }, artifact: doc({ headVersion: 10 }), merged: { base: 7, over: [8, 9], kept: [] } }];
    await editing({
      [`GET /v1/artifacts/${AID}`]: { artifact: doc({ headVersion: 9, entry: "Notes-v2.md" }) },
      [`POST /v1/artifacts/${AID}/uploads`]: { missing: [] },
      [`POST /v1/artifacts/${AID}/versions`]: () => answer,
    });
    let r = await art.updateFromWorkspace({ id: AID });
    expect(r).toMatchObject({ version: 10, merged: { base: 7, over: [8, 9], kept: [] } });
    expect(r.said).toMatch(/^Merged with live edits/);
    expect(seen.find((x) => x.key === `POST /v1/artifacts/${AID}/versions`)!.json).toMatchObject({ baseVersion: 7 });

    answer = [200, { version: { n: 10 }, artifact: doc({ headVersion: 10 }), merged: null, unchanged: true }];
    r = await art.updateFromWorkspace({ id: AID });
    expect(r).toMatchObject({ version: 10, unchanged: true });
    expect(r.said).toMatch(/^No changes/);

    answer = [409, { error: "conflict", code: "merge_conflict", paths: ["logo.png"], headVersion: 10 }];
    await expect(art.updateFromWorkspace({ id: AID })).rejects.toThrow(/people changed logo\.png.*cannot be merged/);
  });

  it("a document updates from its Markdown as doc.md, with no entry", async () => {
    kv.set(`00.artifacts.${AGENT_ID}`, { [AID]: { path: "files/Notes v2.md", lastSeenHead: 2 } });
    await editing({
      [`GET /v1/artifacts/${AID}`]: { artifact: doc({ kind: "document", headVersion: 2, entry: "doc.html" }) },
      [`POST /v1/artifacts/${AID}/uploads`]: { missing: [] },
      [`POST /v1/artifacts/${AID}/versions`]: [201, { version: { n: 3 }, artifact: doc({ kind: "document", headVersion: 3 }), merged: null }],
    });
    await art.updateFromWorkspace({ id: AID });
    const body = seen.find((x) => x.key === `POST /v1/artifacts/${AID}/versions`)!.json!;
    expect((body.files as { path: string }[]).map((f) => f.path)).toEqual(["doc.md"]);
    expect(body).not.toHaveProperty("entry");
  });

  it("a live pull settles first with write, and says livePending without it", async () => {
    let perms = ["read", "comment", "write"];
    await editing({
      [`GET /v1/artifacts/${AID}`]: () => [200, { artifact: doc({ headVersion: 3, perms, livePending: true }) }],
      [`POST /v1/artifacts/${AID}/settle`]: { version: { n: 4 }, deduped: false },
      [`GET /v1/artifacts/${AID}/versions/head`]: { version: { n: 4 }, entry: "index.html", files: [{ path: "index.html", size: 3 }] },
      [`GET /v1/artifacts/${AID}/versions/4/files/index.html`]: new TextEncoder().encode("<p>"),
    });
    let r = await art.pullIntoWorkspace({ id: AID, into: "projects/live" });
    expect(r).toEqual({ version: 4, files: 1, path: "projects/live", settledNow: true });
    const keys = seen.map((x) => x.key);
    expect(keys.indexOf(`POST /v1/artifacts/${AID}/settle`)).toBeLessThan(keys.indexOf(`GET /v1/artifacts/${AID}/versions/head`));

    perms = ["read"];
    seen = [];
    r = await art.pullIntoWorkspace({ id: AID, into: "projects/ro" });
    expect(r).toEqual({ version: 4, files: 1, path: "projects/ro", livePending: true });
    expect(seen.some((x) => x.key.endsWith("/settle"))).toBe(false);

    seen = [];
    await art.pullIntoWorkspace({ id: AID, into: "projects/head", version: "head" });
    expect(seen.some((x) => x.key.endsWith("/settle") || x.key === `GET /v1/artifacts/${AID}`)).toBe(false);
  });

  it("opens the collab page in a new tab for editing: the same handoff, no editor inside the Mini", () => {
    const src = readFileSync(new URL("../src/state/artifacts.ts", import.meta.url), "utf8");
    expect(src).toContain('window.open("", "_blank")');
    const pkg = readFileSync(new URL("../package.json", import.meta.url), "utf8");
    expect(pkg).not.toMatch(/codemirror|@tiptap|artifact-editors|"yjs"/);
  });
});

// ── Design canvases ─────────────────────────────────────────────────────────────

const canvasConfig = {
  ...editingConfig,
  creatableKinds: ["file", "site", "document", "canvas"],
  editing: { enabled: true, editableKinds: ["file", "site", "document", "canvas"] },
};
const canvasOn = (over: Record<string, Route> = {}) => connected({ [`GET /v1/artifacts/computers/${CID}/config`]: canvasConfig, ...over });
const LAYOUT = {
  schema: 1,
  frames: [
    { id: "home", name: "Home", x: 0, y: 0, w: 1440, h: 1024, device: "desktop" },
    { id: "home-phone", name: "Home (phone)", x: 1540, y: 0, w: 390, h: 844, device: "phone" },
  ],
};
async function writeCanvas(dir: string, layout: unknown = LAYOUT, pages = ["home", "home-phone"]): Promise<void> {
  if (layout !== null) await fake.fs.writeFile(`workspace/${dir}/canvas.json`, typeof layout === "string" ? layout : JSON.stringify(layout));
  for (const id of pages) await fake.fs.writeFile(`workspace/${dir}/frames/${id}/index.html`, `<p>${id}</p>`);
  await fake.fs.writeFile(`workspace/${dir}/assets/logo.svg`, "<svg/>");
}
/** Answer every blob PUT (its path carries a sha only known after the uploads call). */
function answerPuts(): void {
  const f = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
  const inner = f.getMockImplementation()!;
  f.mockImplementation(async (url: string, init?: RequestInit) => {
    if ((init?.method ?? "GET") === "PUT") {
      seen.push({ key: `PUT ${new URL(url).pathname}`, auth: null, type: null, json: null, bytes: null, query: "" });
      return new Response(JSON.stringify({ ok: true }), { status: 201 });
    }
    return inner(url, init);
  });
}

describe("design canvases in 00 Mini", () => {
  it("offers as: canvas on the tool only while the config lists canvas as creatable", async () => {
    const setExtraTools = vi.fn();
    const stop = installArtifactTools({ setExtraTools });
    const shareAs = () =>
      ((setExtraTools.mock.calls.at(-1)?.[0] as Tool[]).find((t) => t.schema.name === "artifact_share")!.schema.parameters as {
        properties: Record<string, { enum?: string[] }>;
      }).properties.as?.enum;
    await editing();
    await settle();
    expect(art.artifactsCanvasOn.value).toBe(false);
    expect(shareAs()).toEqual(["file", "document"]);
    await canvasOn();
    await settle();
    expect(art.artifactsCanvasOn.value).toBe(true);
    expect(shareAs()).toEqual(["file", "document", "canvas"]);
    stop();
  });

  it("shares a canvas folder: created kind canvas, uploaded like a site, entry canvas.json", async () => {
    await writeCanvas("designs/landing");
    await canvasOn({
      [`POST /v1/artifacts/computers/${CID}`]: [201, { artifact: doc({ kind: "canvas", entry: "canvas.json", headVersion: 0 }), version: null }],
      [`POST /v1/artifacts/${AID}/uploads`]: (s: Seen) => [200, { missing: (s.json!.files as { sha256: string }[]).map((f) => f.sha256) }],
      [`POST /v1/artifacts/${AID}/versions`]: [201, { version: { n: 1 }, artifact: doc({ kind: "canvas", headVersion: 1 }) }],
    });
    answerPuts();
    const r = await art.shareFromWorkspace({ path: "designs/landing", as: "canvas" });
    expect(r).toMatchObject({ artifactId: AID, version: 1, kind: "canvas" });
    expect(seen.find((s) => s.key === `POST /v1/artifacts/computers/${CID}`)!.json).toEqual({ title: "landing", kind: "canvas" });
    const commit = seen.find((s) => s.key === `POST /v1/artifacts/${AID}/versions`)!.json!;
    expect(commit.entry).toBe("canvas.json");
    expect((commit.files as { path: string }[]).map((f) => f.path).sort()).toEqual([
      "assets/logo.svg",
      "canvas.json",
      "frames/home-phone/index.html",
      "frames/home/index.html",
    ]);
    expect(seen.filter((s) => s.key.startsWith("PUT "))).toHaveLength(4);
  });

  it("refuses a file, a folder without canvas.json, a bad layout and a missing page before any call; and while not offered", async () => {
    await canvasOn();
    await writeCanvas("designs/nolayout", null);
    await writeCanvas("designs/wide", { ...LAYOUT, frames: [{ ...LAYOUT.frames[0], w: 9000 }] });
    await writeCanvas("designs/nopage", LAYOUT, ["home"]);
    seen = [];
    await expect(art.shareFromWorkspace({ path: "files/Notes v2.md", as: "canvas" })).rejects.toThrow(/from a folder, not a file.*canvas\.json.*frames\/<id>\/index\.html/);
    await expect(art.shareFromWorkspace({ path: "designs/nolayout", as: "canvas" })).rejects.toThrow(/no canvas\.json/);
    await expect(art.shareFromWorkspace({ path: "projects/site", as: "canvas" })).rejects.toThrow(/no canvas\.json/);
    await expect(art.shareFromWorkspace({ path: "designs/wide", as: "canvas" })).rejects.toThrow(/frames\[0\]\.w/);
    await expect(art.shareFromWorkspace({ path: "designs/nopage", as: "canvas" })).rejects.toThrow(/frames\/home-phone\/index\.html \(frames\[1\]\.entry\)/);
    expect(v1().filter((s) => s.key.startsWith("POST") || s.key.startsWith("PUT"))).toEqual([]);
    await editing();
    await expect(art.shareFromWorkspace({ path: "designs/landing", as: "canvas" })).rejects.toThrow(/Design canvases are not available/);
  });

  it("updates a canvas from its folder with entry canvas.json, and checks the layout first", async () => {
    await writeCanvas("designs/app");
    kv.set(`00.artifacts.${AGENT_ID}`, { [AID]: { path: "designs/app", lastSeenHead: 2 } });
    await canvasOn({
      [`GET /v1/artifacts/${AID}`]: { artifact: doc({ kind: "canvas", headVersion: 2, entry: "canvas.json" }) },
      [`POST /v1/artifacts/${AID}/uploads`]: { missing: [] },
      [`POST /v1/artifacts/${AID}/versions`]: [201, { version: { n: 3 }, artifact: doc({ kind: "canvas", headVersion: 3 }), merged: null }],
    });
    const r = await art.updateFromWorkspace({ id: AID });
    expect(r.version).toBe(3);
    expect(seen.find((x) => x.key === `POST /v1/artifacts/${AID}/versions`)!.json).toMatchObject({ entry: "canvas.json", baseVersion: 2 });
    await fake.fs.writeFile("workspace/designs/app/canvas.json", "{ nope");
    seen = [];
    await expect(art.updateFromWorkspace({ id: AID })).rejects.toThrow(/not valid JSON/);
    expect(seen.some((x) => x.key.endsWith("/uploads"))).toBe(false);
  });

  it("knows a folder with canvas.json, and lists a canvas with its own glyph", async () => {
    await writeCanvas("designs/x");
    expect(await art.hasCanvasLayout("designs/x")).toBe(true);
    expect(await art.hasCanvasLayout("projects/site")).toBe(false);
    expect(await art.hasCanvasLayout("designs/x/canvas.json")).toBe(false);
    expect(art.artifactKindGlyph("canvas")).toBe("artboard");
    expect(art.artifactKindGlyph("site")).toBe("folder");
    expect(art.artifactKindGlyph("document")).toBe("file-text");
    expect(art.artifactKindGlyph("file")).toBe("file");
    const { readArtifact } = await import("../src/lib/artifacts-api.js");
    expect(readArtifact(doc({ kind: "canvas" }))?.kind).toBe("canvas");
    expect(readArtifact(doc({ kind: "sheet" }))?.kind).toBe("file");
  });

  it("the sheet shows the glyph and 'Design canvas', opens it like any row, and offers the canvas share only when listed and present", () => {
    const sheet = readFileSync(new URL("../src/components/ArtifactsSheet.vue", import.meta.url), "utf8");
    expect(sheet).toContain('<TablerIcon :name="artifactKindGlyph(r.kind)"');
    expect(sheet).toContain(`<span v-if="r.kind === 'canvas'" class="shrink-0 text-[11px] text-[var(--color-ink-dim)]">{{ t("Design canvas") }}</span>`);
    expect(sheet).toContain("const canCanvas = computed(() => artifactsCanvasOn.value && canvasHere.value);");
    expect(sheet).toContain('<label v-if="!made && canCanvas"');
    expect(sheet).toContain('...(asCanvas.value && canCanvas.value ? { as: "canvas" as const } : {})');
    // Opening is the same handoff for every kind: no kind check guards `open`.
    expect(sheet).toMatch(/@click\.prevent="open\(r\.id\)">\{\{ r\.title \|\| r\.id \}\}<\/a>/);
  });

  it("the artboard glyph is Tabler's", () => {
    const mini = readFileSync(new URL("../src/components/TablerIcon.vue", import.meta.url), "utf8");
    const glyph = (src: string) => src.match(/\n {2}artboard:\n {4}'([^']+)'/)?.[1];
    expect(glyph(mini)).toBeTruthy();
    expect(glyph(mini)).toContain('<path d="M8 9a1 1 0 0 1 1 -1h6a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-6a1 1 0 0 1 -1 -1l0 -6" />');
  });
});

// ── Publish as website from the share sheet ───────────────────────

describe("Publish as website (00 Mini publishes directly, on the session JWT)", () => {
  const SID = "site_abcdefghijklmnopqrst";
  const SITES = `/v1/sites/computers/${CID}/sites`;
  const siteWire = (over: Record<string, unknown> = {}) => ({
    siteId: SID, computerId: CID, name: "acme-shop", url: "https://acme-shop.deployd.network/", status: "live",
    liveVersion: null, previousVersion: null, source: null, hosts: [], ...over,
  });
  const list = (over: Record<string, unknown> = {}) => ({
    sites: [siteWire()], you: { canPublish: true, isOwner: true }, domain: "deployd.network", publishableKinds: ["file", "site"], ...over,
  });
  const sites = () => seen.filter((s) => s.key.includes("/v1/sites") || s.key.endsWith("/publish"));

  it("reads the workspace's sites on the JWT, and offers the entry for a kind a site serves, to a publisher", async () => {
    await connected({ [`GET ${SITES}`]: list() });
    expect(art.mayPublishKind("file")).toBe(false); // nothing read yet
    await art.refreshArtifactSites();
    expect(sites()[0]).toMatchObject({ key: `GET ${SITES}`, auth: `Bearer ${SESSION_JWT}` });
    expect(art.mayPublishKind("file")).toBe(true);
    expect(art.mayPublishKind("site")).toBe(true);
    for (const kind of ["document", "canvas"]) expect(art.mayPublishKind(kind), kind).toBe(false);
    expect(art.artifactSitesNow.value?.sites[0]).toMatchObject({ siteId: SID, url: "https://acme-shop.deployd.network/", sourceArtifactId: null });
  });

  it("no entry when websites are off (404), the person may not publish (403 or canPublish false), or the read's list says so", async () => {
    await connected({ [`GET ${SITES}`]: [404, { error: "Not found" }] });
    await art.refreshArtifactSites();
    expect(art.mayPublishKind("file")).toBe(false);
    vi.stubGlobal("fetch", server(worker({ [`GET ${SITES}`]: [403, { error: "No.", code: "perm_missing" }] })));
    await art.refreshArtifactSites();
    expect(art.mayPublishKind("file")).toBe(false);
    vi.stubGlobal("fetch", server(worker({ [`GET ${SITES}`]: list({ you: { canPublish: false, isOwner: false } }) })));
    await art.refreshArtifactSites();
    expect(art.mayPublishKind("file")).toBe(false);
    vi.stubGlobal("fetch", server(worker({ [`GET ${SITES}`]: list({ publishableKinds: ["site"] }) })));
    await art.refreshArtifactSites();
    expect(art.mayPublishKind("file")).toBe(false);
    expect(art.mayPublishKind("site")).toBe(true);
    // A worker from before the field: the contract's file and site.
    vi.stubGlobal("fetch", server(worker({ [`GET ${SITES}`]: list({ publishableKinds: undefined }) })));
    await art.refreshArtifactSites();
    expect(art.mayPublishKind("file")).toBe(true);
    expect(art.mayPublishKind("document")).toBe(false);
  });

  it("publishes a version to a site, and reads the list again", async () => {
    await connected({
      [`GET ${SITES}`]: list(),
      [`POST /v1/artifacts/${AID}/publish`]: { site: siteWire({ liveVersion: 1, source: { computerId: CID, artifactId: AID, title: "notes.md" } }) },
    });
    await art.refreshArtifactSites();
    const site = await art.publishArtifactToSite(AID, SID, { versionN: 1 });
    expect(site).toMatchObject({ siteId: SID, liveVersion: 1, sourceArtifactId: AID });
    const post = sites().find((s) => s.key === `POST /v1/artifacts/${AID}/publish`)!;
    expect(post.auth).toBe(`Bearer ${SESSION_JWT}`);
    expect(post.json).toEqual({ siteId: SID, versionN: 1 });
    expect(sites().filter((s) => s.key === `GET ${SITES}`)).toHaveLength(2);
    await art.publishArtifactToSite(AID, SID, { replace: true });
    expect(sites().filter((s) => s.key === `POST /v1/artifacts/${AID}/publish`)[1]!.json).toEqual({ siteId: SID, replace: true });
  });

  it("a refusal is the server's sentence with its code: site_serves_other to ask, hosting_required with owner", async () => {
    const other = "This address shows another artifact.";
    await connected({ [`POST /v1/artifacts/${AID}/publish`]: [409, { error: other, code: "site_serves_other", artifact: { id: "art_x", title: "Old" } }] });
    const e1 = await art.publishArtifactToSite(AID, SID).catch((e) => e);
    expect(e1).toBeInstanceOf(art.PublishRefusal);
    expect([e1.message, e1.code, e1.owner]).toEqual([other, "site_serves_other", false]);
    vi.stubGlobal("fetch", server(worker({ [`POST /v1/artifacts/${AID}/publish`]: [409, { error: "Set it up.", code: "hosting_required", owner: true }] })));
    const e2 = await art.publishArtifactToSite(AID, SID).catch((e) => e);
    expect([e2.code, e2.owner]).toEqual(["hosting_required", true]);
    expect(art.siteHostingUrl(SID)).toBe(`https://console.overblast.app/sites?setup=${SID}&workspace=${CID}`);
  });

  it("the owner checks a name (the server's sentence when not free) and claims it", async () => {
    await connected({
      [`GET ${SITES}`]: list(),
      "GET /v1/sites/names/acme-new": { name: "acme-new", host: "acme-new.deployd.network", available: true },
      "GET /v1/sites/names/taken": [409, { error: "That name is taken. Try another.", code: "name_taken", available: false }],
      [`POST ${SITES}`]: [201, { site: siteWire({ siteId: "site_bbbbbbbbbbbbbbbbbbbb", name: "acme-new", status: "pending" }) }],
    });
    expect(await art.checkSiteAddress("acme-new")).toEqual({ name: "acme-new", host: "acme-new.deployd.network", available: true });
    await expect(art.checkSiteAddress("taken")).rejects.toThrow("That name is taken. Try another.");
    const site = await art.claimSiteAddress("acme-new");
    expect(site).toMatchObject({ siteId: "site_bbbbbbbbbbbbbbbbbbbb", status: "pending" });
    expect(sites().find((s) => s.key === `POST ${SITES}`)!.json).toEqual({ name: "acme-new" });
  });

  it("nothing is asked while the gate is off", async () => {
    await art.refreshArtifactSites();
    expect(sites()).toHaveLength(0);
    expect(art.artifactSitesNow.value).toBeNull();
  });

  describe("the sheets (source pins)", () => {
    const share = readFileSync(new URL("../src/components/ArtifactsSheet.vue", import.meta.url), "utf8");
    const pub = readFileSync(new URL("../src/components/WebsitePublishSheet.vue", import.meta.url), "utf8");
    const code = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/^\s*\/\/.*$/gm, "");

    it("the share sheet offers it on the artifact just shared and on each row, only where mayPublishKind says", () => {
      expect(share).toContain('v-if="madeRow && mayPublishKind(madeRow.kind)"');
      expect(share).toContain('v-if="mayPublishKind(r.kind)"');
      expect(share).toContain("void refreshArtifactSites();");
      // It opens the publish sheet in the share sheet's place: never two stacked.
      expect(share).toContain('v-show="!publishFor"');
      expect(share).toContain('<WebsitePublishSheet v-if="publishFor" :artifact="publishFor" @close="publishFor = null" />');
    });

    it("the publish sheet publishes directly, asks before replacing, offers the console to the owner, and copies the address", () => {
      expect(pub).toContain("publishArtifactToSite(props.artifact.id, site.siteId, { versionN, replace })");
      expect(pub).toContain('e.code === "site_serves_other" && !replace');
      expect(pub).toContain('window.confirm(t("{address} shows another artifact. Replace it?", { address: siteAddress(site) }))');
      expect(pub).toContain('e.code === "hosting_required" && e.owner');
      expect(pub).toContain("copy(live.url)");
      expect(pub).toContain("import { nameChecker, siteAddress, type SiteNameCheck } from \"@00/shared\";");
      for (const a of pub.match(/<a\b[^>]*>/g) ?? []) expect(a).toMatch(/rel="noopener noreferrer"|:rel="REL"/);
    });

    it("carries no price, no name rule and no refusal sentence of the server's", () => {
      const text = code(pub);
      expect(text).not.toMatch(/€|\bEUR\b|amount|currency|checkout|interval/i);
      for (const s of ["That name is taken", "can’t be published as a website yet", "Set up hosting for this address", "Use 5 to 63"]) expect(text, s).not.toContain(s);
      expect(text).toContain("{{ nameResult.error }}");
      expect(text).toContain("error.value = (e as Error).message;");
    });
  });
});
