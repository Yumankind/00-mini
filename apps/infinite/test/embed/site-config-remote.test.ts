/**
 *  1. **It wins over the bundle.** A workspace-authored document must be what the widget applies,
 *     and the signed bundle's own `site.json` stays the carrier under it.
 *  2. **It is conditional, and a 304 costs nothing.** The copy in IndexedDB answers it, and the
 *     `ETag` is sent back on the next load.
 *  3. **It never fails loudly.** A 404, a 500, a body that is not JSON and a network that dropped
 *     all resolve to the copy this browser holds, or to null, which is the next carrier's cue.
 */
import { describe, expect, it } from "vitest";
import { MemoryStore } from "../../embed/src/index/store.js";
import { loadRemoteSiteConfig } from "../../embed/src/registry/remote-config.js";
import { siteConfigKey, readCachedSiteConfig } from "../../embed/src/registry/local.js";
import { resolveSiteConfig } from "../../embed/src/site-config.js";
import { fakeFetch } from "./helpers.js";

const BASE = "https://api.example/infinite";
const APP = "iaa_shop";
const ORIGIN = "https://shop.example";
const REF = "ia_ktb4qz_abcdefghijkl";
const URL_ = `${BASE}/apps/${APP}/site-config`;

const document_ = { version: 1, depth: 1, intro: { name: "Studio Vela", line: "Ask about sittings." } };

function input(fetchImpl: typeof fetch, store = new MemoryStore()): Parameters<typeof loadRemoteSiteConfig>[0] {
  return { base: BASE, appId: APP, store, origin: ORIGIN, ref: REF, fetchImpl, now: () => 1_700_000_000_000 };
}

describe("the document the registry serves", () => {
  it("reads `{ config, source }` and keeps the copy with its ETag", async () => {
    const store = new MemoryStore();
    const http = fakeFetch({
      [URL_]: {
        body: JSON.stringify({ config: document_, source: "workspace" }),
        headers: { "content-type": "application/json", etag: 'W/"1"' },
      },
    });
    const read = await loadRemoteSiteConfig(input(http.fn, store));
    expect(read).toMatchObject({ source: "workspace", cached: false });
    expect(read?.config).toMatchObject({ intro: { name: "Studio Vela" } });

    const held = await readCachedSiteConfig(store, ORIGIN, REF);
    expect(held?.etag).toBe('W/"1"');
    expect(await store.get(siteConfigKey(ORIGIN, REF))).not.toBeNull();
  });

  it("asks conditionally next time, and a 304 hands back what is held", async () => {
    const store = new MemoryStore();
    const pages = {
      [URL_]: {
        body: JSON.stringify({ config: document_, source: "workspace" }),
        headers: { "content-type": "application/json", etag: 'W/"1"' },
      },
    };
    const first = fakeFetch(pages);
    await loadRemoteSiteConfig(input(first.fn, store));

    const second = fakeFetch(pages);
    const again = await loadRemoteSiteConfig(input(second.fn, store));
    expect(second.requests[0]?.init?.headers).toMatchObject({ "if-none-match": 'W/"1"' });
    expect(again).toMatchObject({ cached: true });
    expect(again?.config).toMatchObject({ intro: { name: "Studio Vela" } });
  });

  it("keeps the envelope's resolved header beside the config, and a 304 still has it", async () => {
    const store = new MemoryStore();
    const header = { identity: "logo", logoUrl: "https://cdn.example/logo.png", name: "Studio Vela" };
    const pages = {
      [URL_]: {
        body: JSON.stringify({ config: document_, source: "workspace", header }),
        headers: { "content-type": "application/json", etag: 'W/"2"' },
      },
    };
    const first = await loadRemoteSiteConfig(input(fakeFetch(pages).fn, store));
    expect(first?.header).toEqual(header);
    expect(first?.config).not.toHaveProperty("header"); // beside it, never inside it
    const again = await loadRemoteSiteConfig(input(fakeFetch(pages).fn, store));
    expect(again).toMatchObject({ cached: true, header });
  });

  it("reads a host that serves the document itself, with no envelope round it", async () => {
    const http = fakeFetch({ [URL_]: { body: JSON.stringify(document_), headers: { "content-type": "application/json" } } });
    const read = await loadRemoteSiteConfig(input(http.fn));
    expect(read?.config).toMatchObject({ intro: { name: "Studio Vela" } });
    expect(read?.source).toBe("");
  });

  it("answers with what is held, or with nothing, rather than failing out loud", async () => {
    // A worker with no such route yet.
    expect(await loadRemoteSiteConfig(input(fakeFetch({}).fn))).toBeNull();
    // A body that is not JSON.
    expect(await loadRemoteSiteConfig(input(fakeFetch({ [URL_]: { body: "<html>nope</html>" } }).fn))).toBeNull();
    // A network that dropped, over a browser that already holds a copy.
    const store = new MemoryStore();
    await store.set(siteConfigKey(ORIGIN, REF), { etag: null, config: document_, source: "bundle", at: 1 });
    const dead = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    expect(await loadRemoteSiteConfig(input(dead, store))).toMatchObject({ cached: true, source: "bundle" });
  });

  it("asks nobody at all on a build that is pointed nowhere", async () => {
    const http = fakeFetch({ [URL_]: { body: JSON.stringify({ config: document_ }) } });
    const read = await loadRemoteSiteConfig({ ...input(http.fn), base: "https://registry.invalid" });
    expect(read).toBeNull();
    expect(http.calls).toEqual([]);
  });
});

describe("the precedence it takes", () => {
  it("wins over the signed bundle, the site file and the snippet", () => {
    const resolved = resolveSiteConfig({
      remote: { version: 1, intro: { name: "From the workspace", line: "x" } },
      bundle: { version: 1, intro: { name: "From the bundle", line: "x" } },
      siteFile: { version: 1, intro: { name: "From the file", line: "x" } },
      snippet: { version: 1, intro: { name: "From the tag", line: "x" } },
    });
    expect(resolved.carrier).toBe("workspace");
    expect(resolved.config.intro.name).toBe("From the workspace");
  });

  it("leaves every other carrier exactly where it was when there is no such document", () => {
    const resolved = resolveSiteConfig({
      remote: null,
      bundle: { version: 1, intro: { name: "From the bundle", line: "x" } },
      siteFile: { version: 1, intro: { name: "From the file", line: "x" } },
    });
    expect(resolved.carrier).toBe("bundle");
  });
});

describe("a line that hangs", () => {
  it("is given a time limit, so the chat is drawn from the copy this browser holds", async () => {
    let signal: AbortSignal | null | undefined;
    const answer = await loadRemoteSiteConfig(input((async (_url: string, init?: RequestInit) => {
      signal = init?.signal;
      throw new DOMException("timed out", "TimeoutError");
    }) as unknown as typeof fetch));
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(answer).toBeNull();
  });
});
