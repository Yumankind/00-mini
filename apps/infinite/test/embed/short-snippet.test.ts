/**
 * THE SHORT SNIPPET (website chat phase 2, 2026-09-25):
 * `<script async src="https://mini.0-0.chat/e/iaa_<id>.js"></script>`.
 *
 * Every signed-in client's "Copy snippet" hands a workspace owner this tag. It carries no `data-site`, no ref and no
 * key. What must hold on this side:
 *
 *   · a file name that begins with `iaa_` is an APP ID, anything else is a ref exactly as before;
 *   · the loader reads carrier 1 (the registry's site-config) for that id at once, never decodes a
 *     `data-site`, and never registers: the device door is reached with the id it already knows;
 *   · no owner gear on it (its settings live in the workspace);
 *   · the workspace's own verification file (which names both the ref and the app id) still counts;
 *   · the old forms (a 00 Mini's `ia_…` snippet, the phase-0 workspace snippet) are untouched.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { refFromSrc } from "../../embed/src/loader";
import { encodeDataSite, decodeDataSite, loaderAppId, ownerSetupOffered, resolveSiteConfig } from "../../embed/src/site-config";
import { createRegistryState } from "../../embed/src/registry/state.js";
import { createRegistryClient } from "../../embed/src/registry/client.js";
import type { Store } from "../../embed/src/index/store.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const loader = readFileSync(resolve(HERE, "../../embed/src/loader.ts"), "utf8");

const APP_ID = "iaa_gok2rbvimyl5mznetl77";
const SNIPPET = `<script async src="https://mini.0-0.chat/e/${APP_ID}.js"></script>`;
const ORIGIN = "https://shop.example";

/** A `Store` that keeps references, as IndexedDB's structured clone does for a CryptoKey. */
function refStore(): Store {
  const map = new Map<string, unknown>();
  return {
    async get<T>(key: string) {
      return (map.get(key) ?? null) as T | null;
    },
    async set(key, value) {
      map.set(key, value);
    },
    async del(key) {
      map.delete(key);
    },
    async keys(prefix = "") {
      return [...map.keys()].filter((k) => k.startsWith(prefix)).sort();
    },
  };
}

describe("loaderAppId", () => {
  it("reads the app id from the short snippet's file name", () => {
    const src = /src="([^"]+)"/.exec(SNIPPET)![1]!;
    expect(refFromSrc(src)).toBe(APP_ID);
    expect(loaderAppId(refFromSrc(src))).toBe(APP_ID);
  });

  it("is null for a ref, for nonsense and for nothing, so every older snippet is read as it was", () => {
    expect(loaderAppId("ia_ktb4qz_abcdefghijkl")).toBeNull();
    expect(loaderAppId("iaa_UPPER")).toBeNull();
    expect(loaderAppId("iaa_")).toBeNull();
    expect(loaderAppId(null)).toBeNull();
    expect(loaderAppId(`iaa_${"a".repeat(49)}`)).toBeNull();
  });
});

describe("no owner gear on the short snippet", () => {
  it("is false with the app id from the file name, whatever else is (not) on the tag", () => {
    expect(ownerSetupOffered(null, APP_ID)).toBe(false);
    expect(ownerSetupOffered({ version: 1, linkPub: "k".repeat(43) }, APP_ID)).toBe(false);
  });

  it("leaves a 00 Mini's own snippet with its gear", () => {
    expect(ownerSetupOffered({ version: 1, linkPub: "k".repeat(43) }, null)).toBe(true);
    expect(ownerSetupOffered(null)).toBe(true);
  });
});

describe("the site file for a workspace app", () => {
  it("counts when it names this app, although its ref is not the file name", () => {
    const resolved = resolveSiteConfig({
      siteFile: { version: 1, ref: "ia_abcdefg_abcdefghijkl", appId: APP_ID, intro: { name: "Crumb" } },
      ref: APP_ID,
      appId: APP_ID,
    });
    expect(resolved.carrier).toBe("site-file");
  });

  it("is still ignored when it names another app", () => {
    const resolved = resolveSiteConfig({
      siteFile: { version: 1, ref: "ia_abcdefg_abcdefghijkl", appId: "iaa_someoneelse" },
      ref: APP_ID,
      appId: APP_ID,
    });
    expect(resolved.carrier).toBe("defaults");
  });

  it("the phase-0 workspace snippet still decodes to the same app", () => {
    const attr = encodeDataSite({ version: 1, ref: "ia_abcdefg_abcdefghijkl", appId: APP_ID });
    expect(decodeDataSite(attr)).toEqual({ version: 1, ref: "ia_abcdefg_abcdefghijkl", appId: APP_ID });
  });
});

describe("the loader, on the short snippet", () => {
  it("learns the app id before anything is read, and asks carrier 1 for it at once", () => {
    expect(loader).toContain("const srcAppId = loaderAppId(ref);");
    expect(loader).toContain("if (srcAppId && loaded.appId !== srcAppId) await registry.learnApp(srcAppId);");
    // Since phase 3 the app a 00 Mini's own data-site names is asked too (`remoteAppId`).
    expect(loader).toContain("const remoteAppId = known.appId ?? snippetAppId;");
    expect(loader).toContain("const remoteConfig = remoteAppId ? await registry.siteConfig(remoteAppId) : null;");
  });

  it("never decodes a data-site on it, and draws no gear", () => {
    expect(loader).toContain("const snippetSite = snippetAttr && !srcAppId ? decodeDataSite(snippetAttr) : null;");
    expect(loader).toContain("const ownerSetup = ownerSetupOffered(snippetSite, srcAppId, resolved.carrier) && !workspaceOwnedConfig(remoteConfig?.config ?? null);");
  });

  it("reaches the device door with the id it knows, and never calls /apps/register", async () => {
    const store = refStore();
    const state = createRegistryState({ store, origin: ORIGIN, ref: APP_ID });
    await state.read();
    await state.write({ appId: APP_ID }); // what `registry.learnApp(srcAppId)` writes
    const calls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(`${init?.method ?? "GET"} ${new URL(url).pathname}`);
      // The device challenge (2026-09-27): this host asks for none.
      if (url.endsWith("/challenge")) return new Response(JSON.stringify({ required: false }), { status: 200, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify({ deviceId: "iad_abc", caps: {} }), { status: 201, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const client = createRegistryClient({ origin: ORIGIN, ref: APP_ID, store, fetchImpl, linkPub: () => null, state, base: "https://api.test/infinite" });
    await client.registerDevice();
    expect(calls).toEqual([`GET /infinite/apps/${APP_ID}/challenge`, `POST /infinite/apps/${APP_ID}/devices`]);
    expect(calls.some((c) => c.includes("/apps/register"))).toBe(false);
  });

  it("on a requested address the device door refuses, and the embed stays at level 0 (no device, no workspace)", async () => {
    const store = refStore();
    const state = createRegistryState({ store, origin: ORIGIN, ref: APP_ID });
    await state.read();
    await state.write({ appId: APP_ID });
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ error: "This agent does not answer calls from that site.", code: "origin_not_allowed" }), {
        status: 403,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;
    const client = createRegistryClient({ origin: ORIGIN, ref: APP_ID, store, fetchImpl, linkPub: () => null, state, base: "https://api.test/infinite" });
    const result = await client.registerDevice();
    expect(result.ok).toBe(false);
    expect(state.current().deviceId).toBeNull();
    // The workspace doors are opened only with a device (`openWorkspace` returns without one).
    expect(loader).toContain("if (!appId || !registry.state().deviceId) return;");
  });
});
