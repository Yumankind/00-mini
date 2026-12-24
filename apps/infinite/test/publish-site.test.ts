/**
 * `/p/<ref>/<slug>/…` ON THE MINI SITE WORKER: the read side of `publish`.
 *
 * WHY THIS TEST LIVES HERE, as `isolation-headers.test.ts` and `fetch-proxy.test.ts` do:
 * `apps/infinite-site` has no `package.json` and no `node_modules`, it ships with the Homebrew
 * wrangler, so its one piece of real logic is imported across that boundary and run here against a
 * fake R2.
 *
 * WHAT IS AT STAKE, in the order it would hurt:
 *   · THE SANDBOX. A published page is a stranger's HTML on the origin that holds the whole 00 Mini:
 *     its files, its keys, its conversations. Served without `Content-Security-Policy: sandbox`
 *     (and WITHOUT `allow-same-origin` in it) that page is same-origin with all of it.
 *   · THE 404. A miss must be plain text and never the app shell: a stylesheet that 404s into an
 *     HTML document is a site that looks broken with nothing to say why.
 *   · THE TRAVERSAL. The same validator the publish side ran, so a path that could never have been
 *     published is refused before R2 is asked at all.
 *   · THE CACHE. A hashed name may be held for a year; `index.html` may not, or a corrected site
 *     stays wrong for as long as the edge says so.
 */
import { describe, expect, it } from "vitest";
import worker from "../../infinite-site/src/index.js";
import {
  PUBLISH_IMMUTABLE,
  PUBLISH_SANDBOX,
  PUBLISH_SHORT,
  publishRequest,
  servePublishedFrom,
} from "../../infinite-site/src/publish-site.js";
import { headersFor, kindFor } from "../../infinite-site/src/headers.js";

const REF = "ia_abcdef_abcdefghijkl";

const FILES: Record<string, { body: string; type: string }> = {
  "/": { body: "<!doctype html><title>00 Mini</title>", type: "text/html; charset=utf-8" },
};

const ASSETS = {
  fetch: async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    const file = FILES[path];
    return file ? new Response(file.body, { status: 200, headers: { "content-type": file.type } }) : new Response("not found", { status: 404 });
  },
};

/** The published objects, as R2 hands them back: a type of its own, an etag, a size and a body. */
const PUBLISHED: Record<string, { text: string; type: string }> = {
  [`publish/${REF}/site/index.html`]: { text: "<!doctype html><h1>hello</h1>", type: "text/html; charset=utf-8" },
  [`publish/${REF}/site/style.css`]: { text: "body{color:red}", type: "text/css; charset=utf-8" },
  [`publish/${REF}/site/assets/app-0123abcd.js`]: { text: "console.log(1)", type: "text/javascript; charset=utf-8" },
  [`publish/${REF}/site/about/index.html`]: { text: "<!doctype html><h1>about</h1>", type: "text/html; charset=utf-8" },
};

const reads: string[] = [];

const bucket = {
  head: async (key: string) => (PUBLISHED[key] ? { size: PUBLISHED[key].text.length } : null),
  get: async (key: string) => {
    reads.push(key);
    const found = PUBLISHED[key];
    if (!found) return null;
    return {
      size: found.text.length,
      httpEtag: `"${key.length}-etag"`,
      httpMetadata: { contentType: found.type },
      body: new Response(found.text).body,
      writeHttpMetadata: (headers: Headers) => headers.set("content-type", found.type),
    };
  },
};

type Env = Parameters<typeof worker.fetch>[1];
const env = { ASSETS, MODELS: bucket, INFINITE_BUCKET: bucket } as unknown as Env;
/** The same Worker with the feature not turned on: no bucket, and therefore nothing to serve. */
const envWithout = { ASSETS, MODELS: bucket } as unknown as Env;

const get = (path: string, init: RequestInit = {}, on: Env = env): Promise<Response> =>
  worker.fetch(new Request(`https://mini.example${path}`, init), on);

// ── The routing decision, on its own ────────────────────────────────────────────────────────────

describe("what a `/p/` path is asking for", () => {
  it("is nothing at all when it is not under `/p/`", () => {
    expect(publishRequest("/litert/catalog.json")).toBeNull();
    expect(publishRequest("/")).toBeNull();
  });

  it("redirects the site's own front door onto its slash, because relative links depend on it", () => {
    expect(publishRequest(`/p/${REF}/site`)).toEqual({ kind: "redirect", location: `/p/${REF}/site/` });
  });

  it("refuses a ref or a slug that could never have published anything", () => {
    expect(publishRequest("/p/not-a-ref/site/index.html")).toEqual({ kind: "refuse" });
    expect(publishRequest(`/p/${REF}/Not_A_Slug/index.html`)).toEqual({ kind: "refuse" });
  });

  it("decodes the tail, and refuses an escape that is not one", () => {
    expect(publishRequest(`/p/${REF}/site/a%20b.html`)).toEqual({ kind: "serve", ref: REF, slug: "site", path: "a b.html" });
    expect(publishRequest(`/p/${REF}/site/%E0%A4%A.html`)).toEqual({ kind: "refuse" });
  });
});

// ── The read ────────────────────────────────────────────────────────────────────────────────────

describe("serving a published folder", () => {
  it("answers the index for the folder's own URL, sandboxed and short-lived", async () => {
    const res = await get(`/p/${REF}/site/`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("hello");
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    // THE LINE THIS WHOLE ROUTE DEPENDS ON: no `allow-same-origin`, so the page is an opaque origin
    // and cannot reach this origin's IndexedDB, where the agent lives.
    expect(res.headers.get("content-security-policy")).toBe(PUBLISH_SANDBOX);
    expect(res.headers.get("content-security-policy")).not.toContain("allow-same-origin");
    expect(res.headers.get("cache-control")).toBe(PUBLISH_SHORT);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    // NOT isolated: a published page is somebody else's page, not a document this origin isolates.
    expect(res.headers.get("cross-origin-opener-policy")).toBeNull();
    expect(res.headers.get("cross-origin-embedder-policy")).toBeNull();
  });

  it("holds a hashed name for a year and everything else for a minute", async () => {
    const hashed = await get(`/p/${REF}/site/assets/app-0123abcd.js`);
    expect(hashed.headers.get("cache-control")).toBe(PUBLISH_IMMUTABLE);
    expect(hashed.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    // Every response carries the sandbox (2026-10-19): an SVG or XML file opened directly runs script, and
    // on a stylesheet loaded as a subresource the header is harmless.
    const css = await get(`/p/${REF}/site/style.css`);
    expect(css.headers.get("cache-control")).toBe(PUBLISH_SHORT);
    expect(css.headers.get("content-security-policy")).toBe(PUBLISH_SANDBOX);
    const svg = await get(`/p/${REF}/site/logo.svg`);
    if (svg.status === 200) expect(svg.headers.get("content-security-policy")).toBe(PUBLISH_SANDBOX);
  });

  it("redirects the front door once, rather than serving the index one level off", async () => {
    const res = await get(`/p/${REF}/site`);
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe(`/p/${REF}/site/`);
  });

  it("retries an extension-less miss as that folder's index", async () => {
    const res = await get(`/p/${REF}/site/about`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("about");
  });

  it("answers a miss in plain text, and NEVER with the app shell", async () => {
    const res = await get(`/p/${REF}/site/missing.css`);
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await res.text()).not.toContain("<!doctype");
  });

  it("refuses a traversal without asking the bucket at all", async () => {
    reads.length = 0;
    const res = await get(`/p/${REF}/site/%2e%2e/%2e%2e/secret.html`);
    expect(res.status).toBe(404);
    expect(reads).toEqual([]);
    // And a hidden file, which is the rule people forget: nothing dotted was ever published.
    expect((await get(`/p/${REF}/site/.env`)).status).toBe(404);
    expect(reads).toEqual([]);
  });

  it("answers a matching If-None-Match with 304, and a HEAD with the headers and no body", async () => {
    const first = await get(`/p/${REF}/site/style.css`);
    const etag = first.headers.get("etag")!;
    const again = await get(`/p/${REF}/site/style.css`, { headers: { "if-none-match": etag } });
    expect(again.status).toBe(304);
    expect(again.body).toBeNull();
    const head = await get(`/p/${REF}/site/style.css`, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-length")).toBe(String("body{color:red}".length));
    expect(await head.text()).toBe("");
  });

  it("404s rather than throwing on a deployment whose account has no such bucket", async () => {
    const res = await get(`/p/${REF}/site/`, {}, envWithout);
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  });

  it("is its own kind in the cross-origin decision, with no isolation on it", () => {
    expect(kindFor(`/p/${REF}/site/index.html`)).toBe("published");
    expect(headersFor("/p/x/y/index.html", "published")).toEqual({
      "cross-origin-resource-policy": "cross-origin",
      "access-control-allow-origin": "*",
    });
  });

  it("is callable against a bare bucket, which is what makes it a copy of the worker's own read", async () => {
    const res = await servePublishedFrom(bucket, { ref: REF, slug: "site", path: "" });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("hello");
  });
});
