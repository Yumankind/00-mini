/**
 * "THIS PUBLIC PAGE CHANGED" — the embed's freshness hint to the linked workspace (2026-09-28).
 *
 * What must hold:
 *   · only a page read SIGNED OUT is hinted, and only one of this page's own origin;
 *   · no text is ever sent: the body is `{ url, etag?, hash, authState: "anon" }` and nothing else;
 *   · each URL once per visit, a few per visit, and none after a refusal;
 *   · the session carries a hinter only where the host serves the visitor door, on a linked app;
 *   · the loader queues only pages whose text or ETag moved, and sends them once the workspace is open.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createHinter, hintBody, HINT_PATH, MAX_HINTS_PER_VISIT, type HintPage } from "../../embed/src/overblast/hints.js";
import { openWorkspace } from "../../embed/src/overblast/session.js";
import type { WorkspaceDoor } from "../../embed/src/overblast/wire.js";
import type { OverblastCard } from "../../embed/src/registry/client.js";

const BASE = "https://registry.test/infinite";
const APP = "iaa_shop_1234";
const ORIGIN = "https://shop.example";
const SECRET = "Rye, 5.50 EUR. Only for members: 10% off with code SECRET10.";

function wired(status = 202) {
  const calls: { url: string; body: string; credentials?: RequestCredentials }[] = [];
  const door: WorkspaceDoor = {
    base: BASE,
    appId: APP,
    sign: async () => ({ "X-Infinite-App": APP, "X-Infinite-Signature": "sig" }),
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), body: String(init?.body ?? ""), credentials: init?.credentials });
      return new Response(JSON.stringify({ accepted: true }), { status, headers: { "content-type": "application/json" } });
    }) as typeof fetch,
  };
  return { door, calls };
}

const page = (over: Partial<HintPage> = {}): HintPage => ({ url: `${ORIGIN}/menu`, etag: '"menu-2"', text: SECRET, authState: "anon", ...over });

describe("what a hint carries", () => {
  it("a URL, the ETag, a hash of the text and the session state; never the text", async () => {
    const body = await hintBody(page(), ORIGIN);
    expect(Object.keys(body!).sort()).toEqual(["authState", "etag", "hash", "url"]);
    expect(body).toMatchObject({ url: `${ORIGIN}/menu`, etag: '"menu-2"', authState: "anon" });
    expect(body!.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(body)).not.toContain("Rye");
    expect(JSON.stringify(body)).not.toContain("SECRET10");
  });

  it("nothing for a page read signed in, or in an unknown state", async () => {
    expect(await hintBody(page({ authState: "authed" }), ORIGIN)).toBeNull();
    expect(await hintBody(page({ authState: "unknown" }), ORIGIN)).toBeNull();
  });

  it("nothing for another origin than this page's", async () => {
    expect(await hintBody(page({ url: "https://elsewhere.example/menu" }), ORIGIN)).toBeNull();
    expect(await hintBody(page({ url: "not a url" }), ORIGIN)).toBeNull();
  });
});

describe("the hinter", () => {
  it("posts to the visitor door, signed, without cookies, and never the text", async () => {
    const { door, calls } = wired();
    const hint = createHinter(door, ORIGIN);
    expect(await hint([page(), page({ url: `${ORIGIN}/account`, authState: "authed" })])).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${BASE}/apps/${APP}/overblast${HINT_PATH}`);
    expect(calls[0].credentials).toBe("omit");
    expect(calls[0].body).not.toContain("Rye");
    expect(JSON.parse(calls[0].body).authState).toBe("anon");
  });

  it("each URL once per visit, and at most a few", async () => {
    const { door, calls } = wired();
    const hint = createHinter(door, ORIGIN);
    await hint([page(), page()]);
    await hint([page()]);
    expect(calls).toHaveLength(1);
    await hint(Array.from({ length: 30 }, (_, i) => page({ url: `${ORIGIN}/p${i}` })));
    expect(calls).toHaveLength(MAX_HINTS_PER_VISIT);
  });

  it("stops at the first refusal", async () => {
    const { door, calls } = wired(429);
    const hint = createHinter(door, ORIGIN);
    await hint([page({ url: `${ORIGIN}/a` }), page({ url: `${ORIGIN}/b` })]);
    await hint([page({ url: `${ORIGIN}/c` })]);
    expect(calls).toHaveLength(1);
  });
});

describe("the session", () => {
  const card = (over: Partial<OverblastCard> = {}): OverblastCard => ({
    linked: true, workspaceName: "Shop", brain: false, knowledge: false, tasks: false, visitor: true, humanCheck: null, ...over,
  });

  it("carries a hinter only on a linked app whose host serves the visitor door", async () => {
    const { door } = wired();
    const caps = { workspace: true, tasks: false };
    expect((await openWorkspace({ door, card: card(), capabilities: caps, origin: ORIGIN })).hint).toBeTypeOf("function");
    expect((await openWorkspace({ door, card: card({ visitor: false }), capabilities: caps, origin: ORIGIN })).hint).toBeNull();
    expect((await openWorkspace({ door, card: card({ linked: false }), capabilities: caps, origin: ORIGIN })).hint).toBeNull();
    expect((await openWorkspace({ door, card: card(), capabilities: { workspace: false, tasks: false }, origin: ORIGIN })).hint).toBeNull();
  });
});

describe("the loader", () => {
  const loader = readFileSync(new URL("../../embed/src/loader.ts", import.meta.url), "utf-8");

  it("queues only a refreshed page read signed out whose text or ETag moved", () => {
    expect(loader).toContain('if (was && p.authState === "anon" && (p.etag !== was.etag || p.text !== was.text)) changedPages.push(p);');
  });

  it("sends the queue only through an open workspace's hinter, after the refresh and after the opening", () => {
    expect(loader).toContain("if (workspace?.hint && changedPages.length) void workspace.hint(changedPages.splice(0));");
    expect(loader.match(/sendHints\(\);/g)).toHaveLength(2);
    expect(loader.indexOf("sendHints();", loader.indexOf("workspace = session;"))).toBeLessThan(loader.indexOf("workspaceTools = session.tools;") + 80);
  });
});
