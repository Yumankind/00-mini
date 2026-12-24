/**
 * "MOVE THIS AGENT TO MY WORKSPACE" (website chat phase 2, 2026-09-25).
 *
 *   · the call: the path on the registry's origin with the workspace IN it (so the key's consent names
 *     one workspace), the four signed headers, the person's `Authorization`, the empty JSON body signed;
 *   · when the button is offered (signed in, a workspace chosen, no pending offer to answer first);
 *   · what the panel draws after: `moved`, and a later `409 workspace_owned` read as `moved` too;
 *   · every refusal printed with its code (a second chat, the plan, not the owner).
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRegistryClient, type RegistryResult, type OverblastAdopted } from "../src/registry/client.js";
import { moveOffered, type WorkspaceLink } from "../src/registry/overblast-link.js";

const BASE = "https://api.example/infinite";
const APP = "iaa_abc";
const CID = "ws_blue";

interface Recorded {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
}

function harness(answer: () => Response) {
  const calls: Recorded[] = [];
  const signed: string[] = [];
  const fetchImpl = (async (input: unknown, init: RequestInit = {}) => {
    calls.push({ url: String(input), method: init.method ?? "GET", headers: (init.headers ?? {}) as Record<string, string>, body: init.body as string | undefined });
    return answer();
  }) as unknown as typeof fetch;
  const client = createRegistryClient({
    appId: APP,
    sign: async (message) => {
      signed.push(message);
      return "sig";
    },
    fetchImpl,
    base: BASE,
    now: () => 1_757_000_000_000,
    nonce: "nonce-fixed-1",
  });
  return { client, calls, signed };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("the adopt call", () => {
  it("goes to the workspace's route on the registry's origin, signed by the key AND carrying the person", async () => {
    const snippet = `<script async src="https://mini.0-0.chat/e/${APP}.js"></script>`;
    const { client, calls, signed } = harness(() => json({ appId: APP, name: "Blue Bottle", snippet, origins: [] }));
    const result = await client.adoptToWorkspace(CID, "jwt-person");
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url).toBe(`https://api.example/api/computers/${CID}/infinite/apps/${APP}/adopt`);
    expect(calls[0].headers.Authorization).toBe("Bearer jwt-person");
    for (const h of ["X-Infinite-App", "X-Infinite-Timestamp", "X-Infinite-Nonce", "X-Infinite-Signature"]) expect(calls[0].headers[h]).toBeTruthy();
    expect(calls[0].body).toBe("{}");
    // The signature covers THIS path, workspace included: it cannot be replayed onto another workspace.
    expect(signed[0].split("\n")[1]).toBe(`/api/computers/${CID}/infinite/apps/${APP}/adopt`);
    expect(result).toEqual({ ok: true, value: { appId: APP, name: "Blue Bottle", snippet } });
  });

  it("says each refusal by the worker's own code", async () => {
    for (const [status, code] of [
      [403, "person_only"],
      [403, "owner_only"],
      [409, "website_agent_limit"],
      [409, "app_linked_elsewhere"],
      [402, "FEATURE_INACTIVE"],
      [401, "bad_signature"],
    ] as const) {
      const { client } = harness(() => json({ error: "no", code }, status));
      const result = await client.adoptToWorkspace(CID, "jwt");
      expect(!result.ok && result.code).toBe(code);
    }
  });
});

describe("when the button is offered", () => {
  const none: WorkspaceLink = { state: "none" };
  it("needs a signed-in browser with a workspace chosen", () => {
    expect(moveOffered(none, true, CID)).toBe(true);
    expect(moveOffered(none, false, CID)).toBe(false);
    expect(moveOffered(none, true, null)).toBe(false);
    expect(moveOffered(none, true, "")).toBe(false);
  });

  it("is offered with no link, an expired offer or a link, and not over a pending offer or once moved", () => {
    expect(moveOffered({ state: "unknown" }, true, CID)).toBe(true);
    expect(moveOffered({ state: "expired", workspaceName: null }, true, CID)).toBe(true);
    expect(moveOffered({ state: "linked", workspaceName: "Blue", since: null }, true, CID)).toBe(true);
    expect(moveOffered({ state: "offered", linkId: "iol_x", workspaceName: "Blue", expiresAt: "2099-01-01T00:00:00Z" }, true, CID)).toBe(false);
    expect(moveOffered({ state: "moved", workspaceName: "Blue" }, true, CID)).toBe(false);
    expect(moveOffered({ state: "refused", code: "x", message: "y" }, true, CID)).toBe(false);
  });
});

// ── The store, against a fake client ────────────────────────────────────────────────────────────

const adopts: Array<RegistryResult<OverblastAdopted>> = [];
const seen: Array<{ cid: string; jwt: string }> = [];
let reads: Array<RegistryResult<unknown>> = [];

vi.mock("../src/state/registry.js", () => ({
  registryClient: () => ({
    appId: APP,
    async adoptToWorkspace(cid: string, jwt: string) {
      seen.push({ cid, jwt });
      return adopts.shift() ?? { ok: true, value: { appId: APP, name: "Blue Bottle", snippet: null } };
    },
    async getOverblast() {
      return reads.shift() ?? { ok: true, value: { status: "none", workspaceName: null, linkId: null, expiresAt: null } };
    },
  }),
}));

const { moveToWorkspace, refreshWorkspaceLink, resetWorkspaceLinkState, workspaceLink } = await import("../src/state/workspace-link.js");

beforeEach(() => {
  adopts.length = 0;
  seen.length = 0;
  reads = [];
});
afterEach(() => resetWorkspaceLinkState());

describe("moving, as state", () => {
  it("moves with the chosen workspace and a fresh JWT, and says so with the workspace's name", async () => {
    expect(await moveToWorkspace({ computerId: CID, workspaceName: "Blue Bottle", jwt: async () => "jwt-1" })).toBe(true);
    expect(seen).toEqual([{ cid: CID, jwt: "jwt-1" }]);
    expect(workspaceLink.value).toEqual({ state: "moved", workspaceName: "Blue Bottle" });
  });

  it("makes no call with no workspace chosen", async () => {
    expect(await moveToWorkspace({ computerId: null, jwt: async () => "jwt" })).toBe(false);
    expect(seen).toEqual([]);
  });

  it("says not_signed_in when no JWT can be minted, and calls nothing", async () => {
    expect(await moveToWorkspace({ computerId: CID, jwt: async () => { throw new Error("This browser is not signed in to Overblast."); } })).toBe(false);
    expect(seen).toEqual([]);
    expect(workspaceLink.value).toMatchObject({ state: "refused", code: "not_signed_in" });
  });

  it("prints the worker's refusal with its code (a second chat, the plan)", async () => {
    adopts.push({ ok: false, code: "website_agent_limit", message: "This workspace already has its website chat.", status: 409 });
    await moveToWorkspace({ computerId: CID, jwt: async () => "jwt" });
    expect(workspaceLink.value).toEqual({ state: "refused", code: "website_agent_limit", message: "This workspace already has its website chat." });
  });

  it("reads a later 409 workspace_owned as moved: this key manages it no more", async () => {
    reads = [{ ok: false, code: "workspace_owned", message: "A workspace owns this agent.", status: 409 }];
    await refreshWorkspaceLink();
    expect(workspaceLink.value).toEqual({ state: "moved", workspaceName: null });
  });
});

describe("the owner panel", () => {
  const source = readFileSync(new URL("../src/components/OwnerPanel.vue", import.meta.url), "utf8");
  const template = source.slice(source.indexOf("<template>"));

  it("draws the button where moveOffered says, and the moved state", () => {
    expect(source).toContain("const canMove = computed(() => moveOffered(link.value, overblastSignedIn.value, activateWorkspaceId.value));");
    expect(template).toContain('<div v-if="canMove"');
    expect(template).toContain('t("Move this agent to my workspace")');
    expect(template).toContain('@click="moveNow()"');
    expect(template).toContain("link.state === 'moved'");
  });

  it("hands the store the chosen workspace and the account's JWT, never a typed id", () => {
    expect(source).toContain("moveToWorkspace({ computerId: activateWorkspaceId.value, workspaceName: activateWorkspaceName.value, jwt: () => overblastJwt() })");
    expect(template).not.toMatch(/<input[^>]*workspace/i);
  });
});
