/**
 * WHAT THE SERVICE WORKER ANSWERS WHEN THE NETWORK DOES NOT — the third pure module `public/sw.js`
 * inlines, beside `push-notification.ts` and `virtual-route.ts`.
 *
 * THE BUG:
 *
 *     The FetchEvent for "https://infinite-site.powerhouse.workers.dev/app" resulted in a network
 *     error response: the promise was rejected.                                       sw.js:139
 *
 * `event.respondWith(p)` is a promise the browser has no fallback for: if `p` REJECTS, the request
 * becomes a network error — a blank page for a navigation — and the only trace is that line. The old
 * handler was network-first with a `catch` that then did more work which could itself throw
 * (`caches.match` in a browser with site data blocked, a partitioned storage bucket, a quota error),
 * and the asset road below it had no `catch` at all: one flaky `fetch` and every hashed asset on the
 * origin became a network error rather than a 504 somebody could read.
 *
 * So the rule this module exists to make unbreakable: **a fetch handler returns a `Response` or it
 * returns a cached one; it never rejects, and it never resolves to `undefined`.** The plumbing that
 * cannot be tested in node (opening a cache, matching it) stays in the worker; the decisions are
 * here, they are pure, and `test/sw-shell-fallback.test.ts` runs them AND the real substituted
 * worker over a fake `caches`.
 *
 * THE SECOND, QUIETER WAY A NAVIGATION BECOMES A NETWORK ERROR. Handing back a response the browser
 * followed a redirect to, for a request whose `redirect` mode is `manual` (which is what a
 * navigation's is), is refused the same way — and a Worker-served app answers `/app` with whatever
 * its router decides, redirect included. `navigableResponse` rebuilds such a response out of its own
 * body, which is the documented way to make it usable, and leaves every other response untouched.
 *
 * IMPORT-FREE, like its two siblings: inlined source cannot resolve an `import`.
 */

/** The shell's cache key. One entry answers every client-side route the app has. */
export const SHELL_KEY = "/";

/** The 503 a first visit with no network gets. English, and deliberately: a service worker has no
 *  translation table (`src/i18n/i18n.ts` fetches one at runtime, which is the thing that just
 *  failed), and inventing a half-translated screen here would be worse than one honest sentence. */
export const NO_SHELL_TEXT = "Offline, and this browser has no cached shell yet.";

/** The 504 an asset gets: not the shell, so there is nothing to show instead of it. */
export const NO_ASSET_TEXT = "Offline — this file is not in this browser's cache.";

/** A page load, however the browser spells it. Everything else is an asset or somebody else's. */
export function isShellNavigation(request: {
  mode?: string;
  method?: string;
  headers?: { get(name: string): string | null };
}): boolean {
  if (request.mode === "navigate") return true;
  if (request.method !== "GET") return false;
  return Boolean(request.headers?.get("accept")?.includes("text/html"));
}

/**
 * The answer when the network said no. `cached` is whatever Cache Storage had — the shell for a
 * navigation, the request's own entry for anything else — or `null`/`undefined` when it had nothing.
 *
 * Never throws and never returns null: that IS the fix.
 */
export function shellFallbackFor<T>(
  request: { mode?: string; method?: string; headers?: { get(name: string): string | null } },
  cached: T | null | undefined,
): T | Response {
  if (cached) return cached;
  const navigation = isShellNavigation(request);
  return new Response(navigation ? NO_SHELL_TEXT : NO_ASSET_TEXT, {
    // 503 for the shell (the app is temporarily not there), 504 for a file the network never
    // answered for. Both are read by a human, both are `no-store`: neither is an answer worth
    // remembering for the next load.
    status: navigation ? 503 : 504,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

/**
 * A response the browser will accept for THIS request.
 *
 * A navigation whose response was reached through a redirect (`response.redirected`) cannot be
 * handed back as it is — `respondWith` turns it into the same network error the catch above is
 * about. Rebuilding it from its own body drops the redirect chain and keeps the bytes, the status
 * and the headers. Anything else is returned untouched, because copying a response for no reason
 * costs a stream and can only introduce bugs.
 */
export function navigableResponse<T extends { redirected?: boolean; body?: unknown; status?: number; statusText?: string; headers?: unknown }>(
  request: { mode?: string; method?: string; headers?: { get(name: string): string | null } },
  response: T,
): T | Response {
  if (!response?.redirected || !isShellNavigation(request)) return response;
  // A status the `Response` constructor refuses to pair with a body (204, 205, 304) or an opaque 0
  // cannot be rebuilt, and trying would throw inside the very handler that must not throw.
  const status = response.status ?? 200;
  if (status < 200 || status === 204 || status === 205 || status === 304) return response;
  return new Response(response.body as BodyInit | null, {
    status,
    statusText: response.statusText ?? "",
    headers: response.headers as HeadersInit,
  });
}
