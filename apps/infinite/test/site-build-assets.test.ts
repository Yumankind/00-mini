/**
 * A BUILT FILE THIS DEPLOY DOES NOT HAVE IS A 404, NEVER THE SHELL (2026-09-18).
 *
 * THE REPORT. `curl https://mini.0-0.chat/assets/node-runtime-worker-OLDHASH.js` answered 200
 * text/html. Every deploy renames the hashed chunks, so a tab opened before a deploy asks for the
 * PREVIOUS runtime chunk the first time somebody runs `node` — and got the SPA shell. A module
 * Worker handed an HTML document fails with an EMPTY ErrorEvent, which reached the agent in the tab
 * as `node: the script's Worker failed` on every call until the page was reloaded. Six deploys went
 * out that day, and the agent concluded `node` does not work at all.
 *
 * WHY THE TEST LIVES HERE. `apps/infinite-site` has no package.json and no node_modules (see its
 * README), so its Worker is imported across the folder boundary and run against a stub `ASSETS`,
 * exactly as `isolation-headers.test.ts` and `fetch-proxy.test.ts` do.
 *
 * The other half of the fix is in `apps/infinite/src/power/js-runner.ts` (`workerErrorLine`), and the
 * third is the service worker keeping none of it (`sw-shell-fallback.test.ts`).
 */
import { describe, expect, it } from "vitest";
import worker, { isBuildAsset, isNavigation } from "../../infinite-site/src/index.js";

const FILES: Record<string, { body: string; type: string }> = {
  "/": { body: "<!doctype html><title>00 Mini</title>", type: "text/html; charset=utf-8" },
  "/assets/node-runtime-worker-new1234.js": { body: "self.onmessage = () => {};", type: "text/javascript" },
  "/manifest.webmanifest": { body: "{}", type: "application/manifest+json" },
};

const env = {
  ASSETS: {
    fetch: async (request: Request): Promise<Response> => {
      const file = FILES[new URL(request.url).pathname];
      if (!file) return new Response("not found", { status: 404 });
      return new Response(file.body, { status: 200, headers: { "content-type": file.type } });
    },
  },
  MODELS: {},
} as unknown as Parameters<typeof worker.fetch>[1];

async function get(path: string, headers: Record<string, string> = {}): Promise<Response> {
  return await worker.fetch(new Request(`https://mini.0-0.chat${path}`, { headers }), env);
}

/** What a browser sends for a page, and what it sends for a module Worker's script. */
const PAGE = { "sec-fetch-mode": "navigate", accept: "text/html,application/xhtml+xml" };
const SCRIPT = { "sec-fetch-mode": "same-origin", "sec-fetch-dest": "worker", accept: "*/*" };

describe("which paths hold built files", () => {
  it("is the four prefixes a deploy writes, and nothing else", () => {
    expect(isBuildAsset("/assets/node-runtime-worker-abc.js")).toBe(true);
    expect(isBuildAsset("/m/brain.js")).toBe(true);
    expect(isBuildAsset("/esbuild/0.25.9/esbuild.wasm")).toBe(true);
    expect(isBuildAsset("/ort/ort-wasm-simd.wasm")).toBe(true);
    expect(isBuildAsset("/app")).toBe(false);
    expect(isBuildAsset("/demo/portraits/a.jpg")).toBe(false);
  });
});

describe("which requests are asking for a page", () => {
  it("takes the browser's own word first", () => {
    expect(isNavigation(new Headers(PAGE), "/app")).toBe(true);
    expect(isNavigation(new Headers(SCRIPT), "/assets/w.js")).toBe(false);
  });

  it("falls back to Accept, and then to the shape of the path", () => {
    expect(isNavigation(new Headers({ accept: "text/html" }), "/anything.js")).toBe(true);
    // `curl` sends neither header: a client-side route has no extension, a file does.
    expect(isNavigation(new Headers({}), "/app/threads")).toBe(true);
    expect(isNavigation(new Headers({}), "/assets/index-abc.js")).toBe(false);
  });
});

describe("the site Worker", () => {
  it("404s the runtime chunk of a build that is gone, in plain text", async () => {
    const response = await get("/assets/node-runtime-worker-0ld1234.js", SCRIPT);
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("text/plain");
    expect(await response.text()).not.toContain("<!doctype");
  });

  it("404s it even for a client that claims to accept html — the path decides", async () => {
    const response = await get("/assets/node-runtime-worker-0ld1234.js", { accept: "text/html,*/*" });
    expect(response.status).toBe(404);
  });

  it("still serves the chunk this build does have", async () => {
    const response = await get("/assets/node-runtime-worker-new1234.js", SCRIPT);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("immutable");
  });

  it("still answers every client-side route with the shell", async () => {
    for (const path of ["/", "/app", "/demo", "/app/threads/abc"]) {
      const response = await get(path, PAGE);
      expect(response.status, path).toBe(200);
      expect(response.headers.get("content-type"), path).toContain("text/html");
    }
  });

  it("404s a missing subresource that is not a page either", async () => {
    const response = await get("/demo/portraits/gone.jpg", { "sec-fetch-mode": "no-cors" });
    expect(response.status).toBe(404);
  });

  it("answers a HEAD for a gone chunk with the same status and no body", async () => {
    const head = await worker.fetch(
      new Request("https://mini.0-0.chat/assets/node-runtime-worker-0ld1234.js", { method: "HEAD" }),
      env,
    );
    expect(head.status).toBe(404);
    expect(await head.text()).toBe("");
  });
});
