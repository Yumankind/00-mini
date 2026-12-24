/*
 * WHY BY HAND. The whole promise of this app is that after the first load nothing of ours is needed:
 * the agent, its files and its local brain are already in the browser. That promise is this file. It
 * is deliberately small enough to read in one sitting, because a service worker that goes wrong
 * bricks the origin, and it precaches ONLY the shell — never model weights (Cache Storage holds those
 * under the models package's own key, and they are hundreds of megabytes), never a cross-origin
 * request, never a non-GET.
 *
 * PRECACHE and BUILD_ID are substituted at build time by the plugin in vite.config.ts, which knows
 * the hashed asset names. In the source they are the placeholders below, so this file stays readable.
 *
 * IT ALSO SERVES THE VIRTUAL PORTS. A browser tab cannot bind a port, so `server.listen(3000)` in a
 * script registers a handler in the page (`src/power/virtual-ports.ts`) and THIS worker turns
 * `/~/3000/…` on this origin into a message to that page, with the handler's bytes as the response;
 * `/~/files/<workspace path>/…` is the same road to a folder. That is the only reason this worker
 * touches a non-GET request, and those responses are NEVER cached — a cached answer from a script
 * that has since been killed is the most confusing thing a dev server can do.
 *
 * SO ARE THE THREE INLINED MODULES — `__PUSH_LIB__` (what a push becomes and where a click goes,
 * `src/lib/push-notification.ts`), `__VIRTUAL_ROUTE_LIB__` (what a `/~/` path means,
 * `src/lib/virtual-route.ts`) and `__SHELL_FALLBACK_LIB__` (what a fetch that failed answers,
 * `src/lib/shell-fallback.ts`). Each is a pure module a node test can reach, and the same plugin
 * transpiles it and drops it in at its marker below. THIS FILE IS NEVER RUN AS
 * IT STANDS — `main.ts` registers `/sw.js` only in a production build, and the copy served there is
 * the substituted one in `dist/`. The build fails loudly if the marker or either function goes
 * missing, because a service worker that takes a push and shows nothing gets its subscription REVOKED
 * by the browser.
 */

const BUILD_ID = "__BUILD_ID__";
const PRECACHE = "__PRECACHE__";
const CACHE = `infinite-shell-${BUILD_ID}`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // One failing entry must not fail the whole install, or a single 404 leaves the origin with no
      // worker at all and the offline promise silently gone. Add what answers; log what does not.
      await Promise.all(
        PRECACHE.map(async (url) => {
          try {
            await cache.add(new Request(url, { cache: "reload" }));
          } catch (err) {
            console.warn("[sw] precache miss", url, err);
          }
        }),
      );
      // WHY THIS IS NOT AN UNCONDITIONAL `skipWaiting()` ANY MORE (2026-09-17).
      //
      // The wait ends one of two ways, and neither of them is a surprise: the page shows the update
      // banner and somebody presses Reload, which posts `skip-waiting` to the message handler at the
      // foot of this file; or every tab of this origin closes, and the browser hands the origin over
      // on its own, which is the standard behaviour and needs no code.
      if (!self.registration.active) await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names.filter((n) => n.startsWith("infinite-shell-") && n !== CACHE).map((n) => caches.delete(n)),
      );
      await self.clients.claim();
    })(),
  );
});

// ── What a failed fetch answers (`src/lib/shell-fallback.ts`, inlined) ─────────────────────────────
//
// `isShellNavigation`, `shellFallbackFor` and `navigableResponse` come from there, so the rules can
// be tested in node. THE ONE RULE THIS FILE MUST NOT BREAK: every promise handed to `respondWith`
// resolves to a `Response`. A rejected one is a network error the person sees as a blank page and
// the console reports as `The FetchEvent for … resulted in a network error response`.

//__SHELL_FALLBACK_LIB__

/** Cache Storage, asked in a way that cannot throw — a browser with site data blocked rejects these,
 *  and a fallback path that itself throws is the bug, not the fix. */
async function cachedAnswer(key) {
  try {
    return (await caches.match(key)) ?? null;
  } catch (err) {
    console.warn("[sw] cache unreadable", err);
    return null;
  }
}

/** An HTML answer. For a request that was not a navigation it is the shell standing in for a file. */
function isDocument(response) {
  return /^text\/html\b/i.test(response.headers.get("content-type") || "");
}

function remember(key, response) {
  void (async () => {
    try {
      const cache = await caches.open(CACHE);
      await cache.put(key, response);
    } catch (err) {
      console.warn("[sw] cache write refused", err);
    }
  })();
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // weights, fonts, a connected brain: never ours to cache

  // A virtual port or a served folder — any method, never cached, always answered by the page.
  const route = routeFor(url.pathname);
  if (route) {
    // `serveVirtual` talks to another tab over a MessageChannel, and a tab that goes away mid-call
    // takes the promise with it: the 504 it already knows how to write is the honest end of that.
    event.respondWith(serveVirtual(route, request, url.search).catch((err) => plainResponse(504, String(err))));
    return;
  }

  if (request.method !== "GET") return;

  // THE HUMAN CHECK'S FRAME (website chat phase 3) is never the shell: straight to the network, and
  // never remembered under the shell's key.
  if (url.pathname === "/human/") return;

  if (isShellNavigation(request)) {
    // The app is a single shell; every route inside it is client-side. Network first so a deploy is
    // picked up while online, the cached shell the moment it is not — and `/app`, `/e/…` and every
    // other client-side route are all answered by the ONE entry under `SHELL_KEY`.
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(request);
          remember(SHELL_KEY, fresh.clone());
          return navigableResponse(request, fresh);
        } catch {
          // Refused, offline, aborted, blocked by an extension — all the same answer, and the
          // request's own key is tried after the shell because a precached `/index.html` is the
          // shell under a different name in some deployments.
          return shellFallbackFor(request, (await cachedAnswer(SHELL_KEY)) ?? (await cachedAnswer(request)));
        }
      })(),
    );
    return;
  }

  // A LANGUAGE FILE, THE ONE THING HERE THAT IS NEITHER HASHED NOR THE SHELL (src/i18n/i18n.ts).
  //
  // Stale-while-revalidate, and never precached: the app must be translated offline, so the copy in
  // the cache answers at once; and the file is edited under its own name on every deploy, so a
  // background refresh replaces it for the next load. Precaching all of them would put four
  // languages in every browser to satisfy the one its reader wants.
  if (url.pathname.startsWith("/i18n/") && url.pathname.endsWith(".json")) {
    event.respondWith(
      (async () => {
        const cached = await cachedAnswer(request);
        const fresh = fetch(request)
          .then((response) => {
            if (response.ok && response.type === "basic") remember(request, response.clone());
            return response;
          })
          // An empty table is a screen in English, which is the language the keys already are — the
          // one fallback here that is better than a status code.
          .catch(() => cached ?? new Response("{}", { headers: { "content-type": "application/json" } }));
        return cached ?? fresh;
      })(),
    );
    return;
  }

  // Hashed assets: the name IS the version, so a hit is always correct and never stale.
  //
  // EXCEPT A DOCUMENT ANSWERED FOR A FILE. The site Worker falls back to the shell for a path it has
  // no file for, and this branch also sees unhashed files (`/demo/portraits/<name>.jpg`, `/e.js`),
  // so a picture asked for before its deploy landed came back as `index.html` with a 200 and was
  // kept under the picture's key until the next build (2026-09-17: a portrait that "loaded" and drew
  // nothing). A fetch that is not a navigation and gets HTML back got the fallback, not the file;
  // hand it on, and keep nothing.
  event.respondWith(
    (async () => {
      const cached = await cachedAnswer(request);
      if (cached) return cached;
      try {
        const fresh = await fetch(request);
        if (fresh.ok && fresh.type === "basic" && !isDocument(fresh)) remember(request, fresh.clone());
        return fresh;
      } catch {
        // Nothing cached and nothing on the wire. A 504 somebody can read beats a rejected promise:
        // the browser turns that into a network error with no body and a console line naming a line
        // of this file, which is exactly the report that started this (2026-09-12).
        return shellFallbackFor(request, null);
      }
    })(),
  );
});

// ── The virtual ports (`/~/<port>/…`, `/~/files/<path>/…`) ─────────────────────────────────────
//
// The routing decision is `src/lib/virtual-route.ts`, inlined below; everything here is plumbing:
// find the app's tab, hand it the request over a private MessageChannel, and put its answer on the
// wire. The 10 s timeout is the honest end of the story — a served page whose tab has been closed
// has nothing behind it, and 504 with that sentence is better than a spinner.

//__VIRTUAL_ROUTE_LIB__

/** A page that could hold the registry: never a `/~/` page (that is the served frame itself). */
async function appClient() {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const candidates = windows.filter((client) => {
    try {
      return !new URL(client.url).pathname.startsWith("/~/");
    } catch {
      return false;
    }
  });
  return candidates.find((client) => client.focused) ?? candidates[0] ?? null;
}

const VIRTUAL_TIMEOUT_MS = 10_000;
const NO_TAB =
  "the app tab is not open — this URL is served by a script running in that tab, so it answers only " +
  "while the tab is open. Open the app and try again.";

function plainResponse(status, text) {
  return new Response(text, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

async function serveVirtual(route, request, search) {
  const client = await appClient();
  if (!client) return plainResponse(504, NO_TAB);
  let body = null;
  if (request.method !== "GET" && request.method !== "HEAD") {
    try {
      const buffer = await request.arrayBuffer();
      if (buffer.byteLength) body = new Uint8Array(buffer);
    } catch (err) {
      console.warn("[sw] virtual request body unreadable", err);
    }
  }
  const headers = {};
  request.headers.forEach((value, name) => (headers[name] = value));

  const answer = await new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(null), VIRTUAL_TIMEOUT_MS);
    channel.port1.onmessage = (event) => {
      clearTimeout(timer);
      resolve(event.data);
    };
    client.postMessage(
      {
        type: "00-virtual-request",
        route,
        request: { method: request.method, url: requestUrlFor(route, search), headers, body },
      },
      [channel.port2],
    );
  });

  if (!answer) return plainResponse(504, NO_TAB);
  if (!answer.ok) return plainResponse(500, String(answer.error ?? "the page could not answer"));
  const out = new Headers(answer.response.headers ?? {});
  // Never, under any circumstances: this is live output from a script that may already be gone.
  out.set("cache-control", "no-store");
  return new Response(answer.response.body ?? null, { status: answer.response.status ?? 200, headers: out });
}

// ── Notifications ──────────────────────────────────────────────────────────────────
//
// The payload the sender writes is `{ kind, appId, count, title, body, url }`, sealed under this
// browser's own subscription keys. Both handlers here
// are plumbing only; every judgement they make comes from the inlined module.

//__PUSH_LIB__

self.addEventListener("push", (event) => {
  // `event.data` is null for an empty push, and `text()` can throw on a payload that failed to
  // decrypt. Either way something MUST be shown: `userVisibleOnly: true` was a promise, and a browser
  // that catches us breaking it drops the subscription.
  let raw = "";
  try {
    raw = event.data ? event.data.text() : "";
  } catch (err) {
    console.warn("[sw] push payload unreadable", err);
  }
  const plan = notificationFor(raw);
  event.waitUntil(self.registration.showNotification(plan.title, plan.options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = clickTarget(event.notification.data, self.location.origin);
  event.waitUntil(
    (async () => {
      // `includeUncontrolled` matters on the first load after an update: a page controlled by the
      // PREVIOUS worker is still the person's open tab, and opening a second one on top of it is the
      // behaviour everyone complains about.
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const index = clientToFocus(windows.map((c) => c.url), target);
      if (index < 0) {
        await self.clients.openWindow(target);
        return;
      }
      const client = windows[index];
      await client.focus();
      // Same origin, different page: the shell routes client-side, so navigating an already-open tab
      // is what "focus an open client" means for a single-page app.
      if (client.url !== target && typeof client.navigate === "function") {
        await client.navigate(target).catch(() => undefined);
      }
    })(),
  );
});

// The page asks for this after an update banner; nothing else may skip the wait.
self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting") void self.skipWaiting();
});
