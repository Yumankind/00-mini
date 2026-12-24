/**
 * FOLLOWING A SINGLE-PAGE APP FROM ROUTE TO ROUTE.
 *
 * The embed read the page it was loaded on and then only listened to `popstate`
 * (`page/session-host.ts`). Most websites built since 2015 never fire another load: a React, Vue,
 * Next or Nuxt router calls `history.pushState` and redraws, and the widget went on describing the
 * first page for the rest of the visit, with the journey showing one page view and the suggestions
 * asked about a page the visitor had long left. This file notices the route change and says so ONCE,
 * after the new page has drawn.
 *
 * ── THREE WAYS TO HEAR IT, ONE ANSWER ───────────────────────────────────────────────────────────
 *
 *   · the Navigation API (`navigation.currententrychange`), where the browser has it: it fires for
 *     `pushState` and `replaceState` too, so nothing of the page's is wrapped;
 *   · otherwise `history.pushState` / `history.replaceState`, WRAPPED: the page's own call goes first
 *     and its answer is returned; our half is inside a `try` and can never break their router;
 *   · plus `popstate` and `hashchange` always (back, forward, a plain anchor on a hash router).
 *
 * Every one of them only SCHEDULES a look. The look compares a ROUTE KEY with the last one, so the
 * three reporting the same change is one change.
 *
 * ── WHAT A ROUTE IS ─────────────────────────────────────────────────────────────────────────────
 *
 * The PATH, and nothing else, unless the site is a hash router. A `replaceState` that only rewrites the
 * query (a filter, a tracking parameter, a search box that mirrors itself into the URL) or the fragment
 * (an in-page anchor) is not a new page and is never counted twice. A HASH ROUTER is recognised by the
 * shape of its fragment, `#/…` or `#!/…`: there the fragment IS the route, and only its path half counts
 * (`#/menu?x=1` is `/menu`).
 *
 * ── WAITING FOR THE NEW PAGE ────────────────────────────────────────────────────────────────────
 *
 * A router pushes the URL first and draws after, sometimes after a fetch. Reading the page at the
 * moment of the push would read the OLD page under the new address. So the look is DEBOUNCED (a burst
 * of pushes is one change) and then waits for the DOM to go QUIET: a `MutationObserver` on the body,
 * and the change is announced once nothing has moved for `quietMs`, or at `maxWaitMs` whatever is still
 * moving (a clock, a carousel, an ad that never stops).
 */

export const NAV_DEBOUNCE_MS = 150;
export const NAV_QUIET_MS = 300;
export const NAV_MAX_WAIT_MS = 2_000;

/** The parts of `Location` a route key is made from. */
export interface LocationLike {
  pathname: string;
  hash: string;
}

/**
 * THE HASH ROUTER'S SHAPE: `#/…` or `#!/…`. An in-page anchor (`#pricing`) is not a route and never
 * becomes one, which is exactly what makes "use the hash only for hash routers" decidable per URL.
 */
export function isHashRoute(hash: string): boolean {
  return /^#!?\//.test(hash);
}

/** The route a location names: the path, or the fragment's path on a hash router. Never a query. */
export function routeKey(loc: LocationLike, hashRouter: boolean | "auto" = "auto"): string {
  const path = (loc.pathname || "/").split("?")[0]!.split("#")[0]! || "/";
  const useHash = hashRouter === true ? loc.hash.length > 1 : hashRouter === "auto" && isHashRoute(loc.hash);
  if (!useHash) return path;
  const fragment = loc.hash.replace(/^#!?/, "").split("?")[0]!.split("#")[0]!;
  const route = fragment.startsWith("/") ? fragment : `/${fragment}`;
  return `${path}#${route}`;
}

/**
 * THE PATH A JOURNEY RECORDS for a location: the pathname, or on a hash router the pathname with the
 * fragment's route joined on (`/#/menu` is `/menu`, `/app/#/menu` is `/app/menu`), because the wire
 * keeps a path and cuts everything after `#`.
 */
export function routePath(loc: LocationLike, hashRouter: boolean | "auto" = "auto"): string {
  const key = routeKey(loc, hashRouter);
  const cut = key.indexOf("#");
  if (cut === -1) return key;
  return `${key.slice(0, cut).replace(/\/+$/, "")}${key.slice(cut + 1)}` || "/";
}

/** What a listener is told: the route that is now showing, the one before it, and what noticed. */
export interface RouteChange {
  key: string;
  /** `routePath` at the time of the announcement — what the journey records. */
  path: string;
  from: string;
  via: "navigation" | "history" | "popstate" | "hashchange";
}

interface ObserverLike {
  observe(target: unknown, options: Record<string, boolean>): void;
  disconnect(): void;
}

/** The slice of a browser this needs. A test hands over plain objects. */
export interface NavWindow {
  location: LocationLike;
  // `any` on purpose: the DOM's own signatures are narrower than a wrapper that passes anything through.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  history?: { pushState?: (...args: any[]) => any; replaceState?: (...args: any[]) => any } | null;
  navigation?: {
    addEventListener(type: string, fn: () => void): void;
    removeEventListener(type: string, fn: () => void): void;
  } | null;
  addEventListener(type: string, fn: () => void): void;
  removeEventListener(type: string, fn: () => void): void;
  MutationObserver?: new (callback: () => void) => ObserverLike;
  document?: { body?: unknown; documentElement?: unknown } | null;
}

export interface NavOptions {
  window: NavWindow;
  onRoute: (change: RouteChange) => void;
  /** `"auto"` (the default) reads the fragment only when it has a hash router's shape. */
  hashRouter?: boolean | "auto";
  debounceMs?: number;
  quietMs?: number;
  maxWaitMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface NavWatch {
  /** The route key last announced (the load's own, until the first change). */
  current(): string;
  /** Take every listener off, and put `history`'s two methods back where nobody wrapped them since. */
  stop(): void;
}

export function watchNavigation(opts: NavOptions): NavWatch {
  const w = opts.window;
  const hashRouter = opts.hashRouter ?? "auto";
  const debounceMs = opts.debounceMs ?? NAV_DEBOUNCE_MS;
  const quietMs = opts.quietMs ?? NAV_QUIET_MS;
  const maxWaitMs = opts.maxWaitMs ?? NAV_MAX_WAIT_MS;
  const setTimer = opts.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));

  let last = routeKey(w.location, hashRouter);
  let via: RouteChange["via"] = "history";
  let debounce: unknown = null;
  let quiet: unknown = null;
  let ceiling: unknown = null;
  let observer: ObserverLike | null = null;
  let stopped = false;
  const off: (() => void)[] = [];

  const settleDone = (): void => {
    if (quiet !== null) clearTimer(quiet);
    if (ceiling !== null) clearTimer(ceiling);
    quiet = ceiling = null;
    try {
      observer?.disconnect();
    } catch {
      /* an observer that will not disconnect is one that will be collected with the page */
    }
    observer = null;
    announce();
  };

  const announce = (): void => {
    if (stopped) return;
    const key = routeKey(w.location, hashRouter);
    if (key === last) return;
    const from = last;
    last = key;
    try {
      opts.onRoute({ key, path: routePath(w.location, hashRouter), from, via });
    } catch {
      /* a listener that throws must not take the router down with it */
    }
  };

  /** Wait for the new page to draw: quiet for `quietMs`, or `maxWaitMs` at the most. */
  const settle = (): void => {
    const Observer = w.MutationObserver;
    const root = w.document?.body ?? w.document?.documentElement;
    if (!Observer || !root) return announce();
    try {
      observer = new Observer(() => {
        if (quiet !== null) clearTimer(quiet);
        quiet = setTimer(settleDone, quietMs);
      });
      observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: false });
    } catch {
      observer = null;
      return announce();
    }
    quiet = setTimer(settleDone, quietMs);
    ceiling = setTimer(settleDone, maxWaitMs);
  };

  /** Something MAY have changed. Nothing happens unless the route key did, after the burst. */
  const look = (source: RouteChange["via"]): void => {
    if (stopped) return;
    // The key is compared FIRST, synchronously: a `replaceState` that only rewrote the query costs a
    // string comparison and no timer at all.
    if (routeKey(w.location, hashRouter) === last && debounce === null && observer === null) return;
    via = source;
    if (debounce !== null) clearTimer(debounce);
    debounce = setTimer(() => {
      debounce = null;
      if (routeKey(w.location, hashRouter) === last) return;
      // A second change while the first is still settling restarts the wait for the newest page.
      if (observer) {
        if (quiet !== null) clearTimer(quiet);
        quiet = setTimer(settleDone, quietMs);
        return;
      }
      settle();
    }, debounceMs);
  };

  const listen = (target: { addEventListener(t: string, f: () => void): void; removeEventListener(t: string, f: () => void): void }, type: string, source: RouteChange["via"]): void => {
    const fn = (): void => {
      try {
        look(source);
      } catch {
        /* never throw out of a listener on somebody else's page */
      }
    };
    try {
      target.addEventListener(type, fn);
      off.push(() => target.removeEventListener(type, fn));
    } catch {
      /* a target that refuses a listener is one fewer way to hear it */
    }
  };

  const nav = w.navigation;
  if (nav && typeof nav.addEventListener === "function") {
    listen(nav, "currententrychange", "navigation");
  } else if (w.history) {
    // THE FALLBACK: wrap the two methods. Their call first, their answer returned, ours in a `try`.
    const history = w.history;
    for (const name of ["pushState", "replaceState"] as const) {
      const original = history[name];
      if (typeof original !== "function") continue;
      const wrapped = function (this: unknown, ...args: unknown[]): unknown {
        const answer = original.apply(this ?? history, args);
        try {
          look("history");
        } catch {
          /* the page's navigation already happened; ours is only a note about it */
        }
        return answer;
      };
      try {
        history[name] = wrapped;
      } catch {
        continue;
      }
      off.push(() => {
        // Only if nobody wrapped it after us: putting the original back over somebody else's wrapper
        // would quietly uninstall their router's own instrumentation.
        if (history[name] === wrapped) history[name] = original;
      });
    }
  }
  listen(w, "popstate", "popstate");
  listen(w, "hashchange", "hashchange");

  return {
    current: () => last,
    stop() {
      stopped = true;
      for (const handle of [debounce, quiet, ceiling]) if (handle !== null) clearTimer(handle);
      debounce = quiet = ceiling = null;
      try {
        observer?.disconnect();
      } catch {
        /* going away anyway */
      }
      observer = null;
      for (const fn of off) {
        try {
          fn();
        } catch {
          /* the page is going away */
        }
      }
      off.length = 0;
    },
  };
}
