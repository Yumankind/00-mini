/**
 * THE SERVICE WORKER NEVER HANDS BACK A REJECTED PROMISE (2026-09-12).
 *
 * The report was one console line from the deployed app:
 *
 *     The FetchEvent for "https://infinite-site.powerhouse.workers.dev/app" resulted in a network
 *     error response: the promise was rejected.                                       sw.js:139
 *
 * which is what a browser says when the promise given to `respondWith` rejects — a blank page where
 * the app should be, on the one request (`/app`) that matters most. The rules are pure
 * (`src/lib/shell-fallback.ts`) and tested first; then the REAL `public/sw.js` is put through the
 * build's own substitution and run in a fake worker global whose `fetch` and `caches` fail in each
 * of the ways a real browser's do — because a helper that returns the right `Response` in isolation
 * proves nothing about a handler that never calls it.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  NO_ASSET_TEXT,
  NO_SHELL_TEXT,
  SHELL_KEY,
  isShellNavigation,
  navigableResponse,
  shellFallbackFor,
} from "../src/lib/shell-fallback.js";

const swSource = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");

/** A page load. Node's `Request` refuses `mode: "navigate"` outright, so these take the OTHER road
 *  `isShellNavigation` knows — a GET that accepts html — which is the one a browser sends for a
 *  document anyway; the `mode` half is covered by the pure tests above. */
const PAGE: RequestInit = { headers: { accept: "text/html,application/xhtml+xml" } };
const NAVIGATION = new Request("https://app.example/app", PAGE);
const ASSET = new Request("https://app.example/assets/app-a1b2.js");

describe("what counts as a page load", () => {
  it("takes the browser's word for it", () => {
    expect(isShellNavigation({ mode: "navigate", method: "GET" })).toBe(true);
  });

  it("takes an html Accept as one too, for the browsers that do not set the mode", () => {
    expect(isShellNavigation({ method: "GET", headers: new Headers({ accept: "text/html,*/*" }) })).toBe(true);
    expect(isShellNavigation({ method: "GET", headers: new Headers({ accept: "application/json" }) })).toBe(false);
  });

  it("is never a POST, whatever it says it accepts", () => {
    expect(isShellNavigation({ method: "POST", headers: new Headers({ accept: "text/html" }) })).toBe(false);
  });

  it("survives a request with no headers at all", () => {
    // The fallback is called from a catch block; a shape it did not expect must not throw THERE.
    expect(isShellNavigation({ method: "GET" })).toBe(false);
  });
});

describe("the fallback", () => {
  it("serves the cached shell for a navigation, which is the whole offline promise", () => {
    const shell = new Response("<!doctype html>app");
    expect(shellFallbackFor(NAVIGATION, shell)).toBe(shell);
  });

  it("says so, readably, when there is no cached shell yet", async () => {
    const answer = shellFallbackFor(NAVIGATION, null) as Response;
    expect(answer.status).toBe(503);
    expect(await answer.text()).toBe(NO_SHELL_TEXT);
    expect(answer.headers.get("cache-control")).toBe("no-store");
  });

  it("gives an uncached asset a 504 and not a rejection", async () => {
    const answer = shellFallbackFor(ASSET, undefined) as Response;
    expect(answer.status).toBe(504);
    expect(await answer.text()).toBe(NO_ASSET_TEXT);
  });

  it("prefers whatever the cache had, for an asset as much as for the shell", () => {
    const hit = new Response("x");
    expect(shellFallbackFor(ASSET, hit)).toBe(hit);
  });
});

describe("a response a navigation can actually use", () => {
  it("rebuilds one the browser followed a redirect to", async () => {
    // Handing THIS back untouched is the other way a navigation becomes a network error, and a
    // Worker-served app redirects whenever its router decides to.
    const redirected = { redirected: true, body: "hello", status: 200, statusText: "OK", headers: { "x-a": "1" } };
    const answer = navigableResponse(NAVIGATION, redirected) as Response;
    expect(answer).toBeInstanceOf(Response);
    expect(await answer.text()).toBe("hello");
    expect(answer.headers.get("x-a")).toBe("1");
  });

  it("leaves an ordinary response exactly as it is", () => {
    const plain = new Response("ok");
    expect(navigableResponse(NAVIGATION, plain)).toBe(plain);
    const redirectedAsset = { redirected: true, body: "js", status: 200 };
    // Only a navigation is refused a redirected response; an asset may keep its own.
    expect(navigableResponse(ASSET, redirectedAsset)).toBe(redirectedAsset);
  });

  it("refuses to rebuild a status that cannot carry a body", () => {
    const empty = { redirected: true, body: null, status: 204 };
    expect(navigableResponse(NAVIGATION, empty)).toBe(empty);
  });
});

// ── The real worker, over a network and a cache that fail the way browsers' do ────────────────────

interface WorkerOptions {
  /** What the network does. Throwing is a refused connection; a `Response` is the happy road. */
  network: (request: Request) => Promise<Response>;
  /** What Cache Storage holds, by key. `null` makes every cache call throw (site data blocked). */
  cache: Record<string, string> | null;
}

interface RunningWorker {
  (url: string, init?: RequestInit): Promise<Response | null>;
  /** What the worker asked Cache Storage to remember, in order. */
  puts: string[];
}

async function runWorker(opts: WorkerOptions): Promise<RunningWorker> {
  const { inlinePushLib, inlineShellFallbackLib, inlineVirtualRouteLib } = await import("../vite.config.js");
  const here = (name: string) => fileURLToPath(new URL(`../src/lib/${name}`, import.meta.url));
  const withPush = await inlinePushLib(swSource, here("push-notification.ts"));
  const withRoutes = await inlineVirtualRouteLib(withPush, here("virtual-route.ts"));
  const code = await inlineShellFallbackLib(withRoutes, here("shell-fallback.ts"));

  const handlers: Record<string, (event: unknown) => void> = {};
  const puts: string[] = [];
  const bank = opts.cache;
  const store = {
    match: async (key: Request | string) => {
      if (!bank) throw new TypeError("the user agent blocked access to storage");
      const name = typeof key === "string" ? key : new URL(key.url).pathname;
      const body = bank[name];
      return body === undefined ? undefined : new Response(body);
    },
    open: async () => {
      if (!bank) throw new TypeError("the user agent blocked access to storage");
      return { put: async (key: Request | string) => void puts.push(typeof key === "string" ? key : key.url) };
    },
  };
  const fakeSelf = {
    addEventListener: (type: string, handler: (event: unknown) => void) => (handlers[type] = handler),
    location: { origin: "https://app.example" },
    registration: { showNotification: () => undefined },
    clients: { matchAll: async () => [], openWindow: async () => undefined, claim: async () => undefined },
    skipWaiting: async () => undefined,
  };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  new Function("self", "caches", "clients", "console", "fetch", code)(
    fakeSelf,
    store,
    fakeSelf.clients,
    { warn: () => undefined },
    opts.network,
  );

  const running = (async (url: string, init?: RequestInit) => {
    let answer: Promise<Response> | null = null;
    handlers.fetch?.({
      request: new Request(url, init),
      respondWith: (promise: Promise<Response>) => (answer = promise),
    });
    if (!answer) return null;
    return await (answer as Promise<Response>);
  }) as RunningWorker;
  running.puts = puts;
  return running;
}

const refused = async (): Promise<Response> => {
  throw new TypeError("Failed to fetch");
};

describe("the worker as it ships", () => {
  it("answers /app from the cached shell when the network refuses", async () => {
    const fetchIt = await runWorker({ network: refused, cache: { [SHELL_KEY]: "<!doctype html>the app" } });
    const answer = await fetchIt("https://app.example/app", PAGE);
    expect(answer?.status).toBe(200);
    expect(await answer!.text()).toContain("the app");
  });

  it("never rejects — the exact bug — even when the cache throws too", async () => {
    // Network refused AND Cache Storage unreadable, which is the pair that turned into
    // `the promise was rejected` rather than into a page.
    const fetchIt = await runWorker({ network: refused, cache: null });
    const answer = await fetchIt("https://app.example/app", PAGE);
    expect(answer?.status).toBe(503);
    expect(await answer!.text()).toBe(NO_SHELL_TEXT);
  });

  it("gives an asset a readable 504 rather than a network error", async () => {
    const fetchIt = await runWorker({ network: refused, cache: {} });
    const answer = await fetchIt("https://app.example/assets/app-a1b2.js");
    expect(answer?.status).toBe(504);
    expect(await answer!.text()).toBe(NO_ASSET_TEXT);
  });

  it("keeps the language file's own fallback — an empty table, not a status code", async () => {
    const fetchIt = await runWorker({ network: refused, cache: {} });
    const answer = await fetchIt("https://app.example/i18n/pt.json");
    expect(answer?.status).toBe(200);
    expect(await answer!.text()).toBe("{}");
  });

  it("serves the cached language file first and refreshes behind it", async () => {
    const fetchIt = await runWorker({
      network: async () => new Response('{"New thread":"Nova conversa"}'),
      cache: { "/i18n/pt.json": '{"New thread":"old"}' },
    });
    const answer = await fetchIt("https://app.example/i18n/pt.json");
    expect(await answer!.text()).toBe('{"New thread":"old"}');
  });

  it("still serves the network when there is one, and remembers it under the shell's one key", async () => {
    const fetchIt = await runWorker({ network: async () => new Response("fresh shell"), cache: {} });
    const answer = await fetchIt("https://app.example/app", PAGE);
    expect(await answer!.text()).toBe("fresh shell");
    // `/app` is remembered as `/`, not as `/app`: one entry answers every client-side route, which
    // is what makes a deep link work offline after a visit to any other page.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetchIt.puts).toEqual([SHELL_KEY]);
  });

  it("answers even when writing to the cache is refused mid-request", async () => {
    // `cache.put` rejecting used to be a floating rejection beside a good answer. The answer must
    // still be the answer, and the failed write must be nobody's problem.
    const fetchIt = await runWorker({ network: async () => new Response("fresh shell"), cache: null });
    const answer = await fetchIt("https://app.example/app", PAGE);
    expect(await answer!.text()).toBe("fresh shell");
  });

  it("leaves another origin alone", async () => {
    const fetchIt = await runWorker({ network: refused, cache: {} });
    expect(await fetchIt("https://dl.0-0.chat/litert/model.bin")).toBeNull();
  });
});

describe("the asset branch keeps files, not the shell answered for a missing one", () => {
  it("refuses to remember an HTML answer to a request that was not a navigation", () => {
    // A portrait asked for before its deploy landed came back as index.html with a 200 and stayed
    // under the picture's key until the next build (2026-09-17). The guard is a content-type test
    // on the fresh answer, in the one branch that sees unhashed files.
    expect(swSource).toMatch(/if \(fresh\.ok && fresh\.type === "basic" && !isDocument\(fresh\)\) remember\(request, fresh\.clone\(\)\);/);
    expect(swSource).toMatch(/function isDocument\(response\) \{\s*return \/\^text\\\/html\\b\/i\.test/);
  });

  /**
   * THE SAME GUARD, FOR THE ONE REQUEST WHERE IT BRICKS A FEATURE (2026-09-18). A module Worker's
   * script is fetched like any other hashed asset, so before the site Worker started answering a
   * miss under `/assets/` with a 404 the tab got the SPA shell — and caching THAT under the chunk's
   * key would have kept `node` broken across reloads, not just for the life of the page.
   *
   * The rule is decided by the answer's content-type and not by `request.destination`: node's
   * `Request` cannot set a destination at all, and neither can several browsers be trusted to, while
   * "this is HTML and I asked for a file" is true everywhere.
   */
  it("passes an HTML answer to a worker script through, and keeps none of it", async () => {
    const shell = sameOrigin("<!doctype html>the app", "text/html; charset=utf-8");
    const fetchIt = await runWorker({ network: async () => shell, cache: {} });
    const answer = await fetchIt("https://app.example/assets/node-runtime-worker-0ld1234.js");
    expect(answer?.status).toBe(200);
    expect(await answer!.text()).toContain("the app");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetchIt.puts).toEqual([]);
  });

  it("does keep the chunk when the chunk is what came back", async () => {
    const chunk = sameOrigin("self.onmessage = () => {};", "text/javascript");
    const fetchIt = await runWorker({ network: async () => chunk, cache: {} });
    const answer = await fetchIt("https://app.example/assets/node-runtime-worker-new1234.js");
    expect(await answer!.text()).toContain("onmessage");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetchIt.puts).toEqual(["https://app.example/assets/node-runtime-worker-new1234.js"]);
  });
});

/** A response from THIS origin: `type` is what the worker reads and node's own is always "default". */
function sameOrigin(body: string, type: string): Response {
  const response = new Response(body, { headers: { "content-type": type } });
  Object.defineProperty(response, "type", { value: "basic" });
  return response;
}

// ── The wait (2026-09-17) ────────────────────────────────────────────────────────────────────────
//
// `install` used to end in `self.skipWaiting()`, so a deploy took the origin while the open tab kept
// running the bundle it had loaded with. The worker now waits whenever one of ours is already active
// and the page ends the wait (`src/lib/sw-update.ts`, `src/components/UpdateBanner.vue`). Both halves
// of that rule are run here against the REAL file, because the difference between the two is one `if`
// and a source test alone would pass on an `if` that asked the wrong question.

interface InstallRun {
  /** How many times the worker asked to skip the wait. */
  skipped: number;
  /** What it precached, which must still happen on both roads. */
  added: string[];
}

async function runInstall(active: unknown): Promise<InstallRun> {
  const here = (name: string) => fileURLToPath(new URL(`../src/lib/${name}`, import.meta.url));
  // The precache list is substituted the way the build substitutes it: the placeholder is a string,
  // and `install` maps over it. Absolute, because node's `Request` refuses a relative URL and the
  // worker's own try/catch would swallow that into "precache miss" and prove nothing.
  const listed = swSource.replace(
    '"__PRECACHE__"',
    JSON.stringify(["https://app.example/", "https://app.example/icon.svg"]),
  );
  const withPush = await inlinePushLibFor(listed, here("push-notification.ts"));
  const withRoutes = await inlineVirtualRouteLibFor(withPush, here("virtual-route.ts"));
  const code = await inlineShellFallbackLibFor(withRoutes, here("shell-fallback.ts"));

  const handlers: Record<string, (event: unknown) => void> = {};
  const added: string[] = [];
  let skipped = 0;
  const store = {
    open: async () => ({
      add: async (request: Request) => void added.push(new URL(request.url).pathname),
      put: async () => undefined,
    }),
    keys: async () => [],
    delete: async () => true,
    match: async () => undefined,
  };
  const fakeSelf = {
    addEventListener: (type: string, handler: (event: unknown) => void) => (handlers[type] = handler),
    location: { origin: "https://app.example" },
    registration: { active, showNotification: () => undefined },
    clients: { matchAll: async () => [], openWindow: async () => undefined, claim: async () => undefined },
    skipWaiting: async () => void (skipped += 1),
  };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  new Function("self", "caches", "clients", "console", "fetch", code)(
    fakeSelf,
    store,
    fakeSelf.clients,
    { warn: () => undefined },
    refused,
  );

  const waited: Promise<unknown>[] = [];
  handlers.install?.({ waitUntil: (promise: Promise<unknown>) => void waited.push(promise) });
  await Promise.all(waited);
  return { skipped, added };
}

/** The same three substitutions `runWorker` makes, imported once for both harnesses. */
async function inlinePushLibFor(source: string, file: string): Promise<string> {
  const { inlinePushLib } = await import("../vite.config.js");
  return await inlinePushLib(source, file);
}
async function inlineVirtualRouteLibFor(source: string, file: string): Promise<string> {
  const { inlineVirtualRouteLib } = await import("../vite.config.js");
  return await inlineVirtualRouteLib(source, file);
}
async function inlineShellFallbackLibFor(source: string, file: string): Promise<string> {
  const { inlineShellFallbackLib } = await import("../vite.config.js");
  return await inlineShellFallbackLib(source, file);
}

describe("a new build waits for the page instead of taking the tab", () => {
  it("activates at once on a FIRST install, when nothing of ours is in charge", async () => {
    const run = await runInstall(null);
    expect(run.skipped).toBe(1);
    expect(run.added).toEqual(["/", "/icon.svg"]);
  });

  it("waits when a previous worker is already active, which is every update", async () => {
    const run = await runInstall({ scriptURL: "https://app.example/sw.js" });
    expect(run.skipped).toBe(0);
    // The shell is still precached while it waits: the wait is about WHEN it takes over, not about
    // whether it is ready to.
    expect(run.added).toEqual(["/", "/icon.svg"]);
  });

  it("has no unconditional skipWaiting() left in install", () => {
    const install = swSource.slice(swSource.indexOf('addEventListener("install"'), swSource.indexOf('addEventListener("activate"'));
    expect(install).toContain("if (!self.registration.active) await self.skipWaiting();");
    expect(install.match(/self\.skipWaiting\(\)/g) ?? []).toHaveLength(1);
  });

  it("still claims the open pages and still cleans the old caches on activate", () => {
    const from = swSource.indexOf('addEventListener("activate"');
    const activate = swSource.slice(from, swSource.indexOf("//__SHELL_FALLBACK_LIB__", from));
    expect(activate).toContain("await self.clients.claim();");
    expect(activate).toContain('names.filter((n) => n.startsWith("infinite-shell-") && n !== CACHE)');
  });

  it("still listens for the one message that ends the wait", () => {
    // `src/lib/sw-update.ts` posts exactly this string; SKIP_WAITING is pinned to it in its own test.
    expect(swSource).toContain('if (event.data === "skip-waiting") void self.skipWaiting();');
  });
});
