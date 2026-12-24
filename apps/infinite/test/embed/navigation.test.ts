/**
 * FOLLOWING A SINGLE-PAGE APP (2026-09-25): the behaviour harness for `embed/src/page/navigation.ts`,
 * and the pins on what the loader and the journey watcher do with a route.
 *
 * A fake browser, not a DOM: a location, a history whose `pushState` / `replaceState` move it the way a
 * real one does, listeners, and a MutationObserver the test fires by hand. The timers are vitest's.
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  NAV_DEBOUNCE_MS,
  NAV_MAX_WAIT_MS,
  NAV_QUIET_MS,
  isHashRoute,
  routeKey,
  routePath,
  watchNavigation,
  type NavWindow,
  type RouteChange,
} from "../../embed/src/page/navigation.js";
import { createJourney } from "../../embed/src/journey/journey.js";
import { watchJourney } from "../../embed/src/journey/watch.js";

const here = dirname(fileURLToPath(import.meta.url));
const loaderSource = readFileSync(resolve(here, "../../embed/src/loader.ts"), "utf8");

/** A location + history pair that behaves like a browser's for the parts routers use. */
function fakeBrowser(start = "https://shop.example/", opts: { navigationApi?: boolean; observer?: boolean } = {}) {
  let url = new URL(start);
  const listeners = new Map<string, Set<() => void>>();
  const navListeners = new Set<() => void>();
  const observers: { cb: () => void; live: boolean }[] = [];
  const location = {
    get pathname() {
      return url.pathname;
    },
    get hash() {
      return url.hash;
    },
    get href() {
      return url.href;
    },
  };
  const moved = () => navListeners.forEach((fn) => fn());
  const pushCalls: unknown[][] = [];
  const history = {
    pushState(state: unknown, title: string, next?: string) {
      pushCalls.push([state, title, next]);
      if (next) url = new URL(next, url);
      moved();
      return "page-answer";
    },
    replaceState(_state: unknown, _title: string, next?: string) {
      if (next) url = new URL(next, url);
      moved();
      return undefined;
    },
  };
  class Observer {
    entry: { cb: () => void; live: boolean };
    constructor(cb: () => void) {
      this.entry = { cb, live: false };
      observers.push(this.entry);
    }
    observe() {
      this.entry.live = true;
    }
    disconnect() {
      this.entry.live = false;
    }
  }
  const win: NavWindow & { fire(type: string): void } = {
    location,
    history,
    ...(opts.navigationApi
      ? {
          navigation: {
            addEventListener: (_t: string, fn: () => void) => navListeners.add(fn),
            removeEventListener: (_t: string, fn: () => void) => navListeners.delete(fn),
          },
        }
      : {}),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    ...(opts.observer === false ? {} : { MutationObserver: Observer as unknown as NavWindow["MutationObserver"] }),
    document: { body: {} },
    fire(type: string) {
      listeners.get(type)?.forEach((fn) => fn());
    },
  };
  return {
    win,
    history,
    pushCalls,
    /** Simulate the browser moving without a history call (back/forward, a hash anchor). */
    go(next: string) {
      url = new URL(next, url);
    },
    /** The page's DOM changed (the router drawing). */
    mutate() {
      for (const o of observers) if (o.live) o.cb();
    },
    liveObservers: () => observers.filter((o) => o.live).length,
  };
}

const settleAll = () => vi.advanceTimersByTime(NAV_DEBOUNCE_MS + NAV_QUIET_MS + 1);

describe("route keys", () => {
  it("is the path alone: a query or an in-page anchor is not a new route", () => {
    expect(routeKey({ pathname: "/menu", hash: "" })).toBe("/menu");
    expect(routeKey({ pathname: "/menu", hash: "#pricing" })).toBe("/menu");
    expect(isHashRoute("#pricing")).toBe(false);
  });

  it("reads the fragment only for a hash router, and only its path half", () => {
    expect(isHashRoute("#/menu")).toBe(true);
    expect(isHashRoute("#!/menu")).toBe(true);
    expect(routeKey({ pathname: "/", hash: "#/menu?x=1" })).toBe("/#/menu");
    expect(routePath({ pathname: "/", hash: "#/menu?x=1" })).toBe("/menu");
    expect(routePath({ pathname: "/app/", hash: "#!/orders/7" })).toBe("/app/orders/7");
    expect(routeKey({ pathname: "/", hash: "#/menu" }, false)).toBe("/");
  });
});

describe("watchNavigation", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("announces a pushState route change once, after the new page has gone quiet", () => {
    const b = fakeBrowser();
    const seen: RouteChange[] = [];
    watchNavigation({ window: b.win, onRoute: (c) => seen.push(c) });

    b.history.pushState({}, "", "/workshops/pottery");
    vi.advanceTimersByTime(NAV_DEBOUNCE_MS + 1);
    expect(seen).toEqual([]); // waiting for the DOM
    b.mutate(); // the router draws
    vi.advanceTimersByTime(NAV_QUIET_MS - 50);
    b.mutate(); // and draws a bit more
    vi.advanceTimersByTime(NAV_QUIET_MS - 50);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(100);
    expect(seen).toEqual([{ key: "/workshops/pottery", path: "/workshops/pottery", from: "/", via: "history" }]);
    expect(b.liveObservers()).toBe(0);
  });

  it("calls the page's own pushState first, with its arguments, and returns its answer", () => {
    const b = fakeBrowser();
    const original = b.history.pushState;
    watchNavigation({ window: b.win, onRoute: () => {} });
    expect(b.history.pushState).not.toBe(original);
    const answer = b.history.pushState({ a: 1 }, "t", "/x");
    expect(answer).toBe("page-answer");
    expect(b.pushCalls).toEqual([[{ a: 1 }, "t", "/x"]]);
  });

  it("never counts a replaceState that only changes the query or the hash", () => {
    const b = fakeBrowser("https://shop.example/menu");
    const seen: RouteChange[] = [];
    watchNavigation({ window: b.win, onRoute: (c) => seen.push(c) });
    b.history.replaceState({}, "", "/menu?filter=vegan");
    b.history.replaceState({}, "", "/menu?filter=vegan#desserts");
    settleAll();
    vi.advanceTimersByTime(NAV_MAX_WAIT_MS);
    expect(seen).toEqual([]);
  });

  it("counts a replaceState that is a real route", () => {
    const b = fakeBrowser("https://shop.example/menu");
    const seen: RouteChange[] = [];
    watchNavigation({ window: b.win, onRoute: (c) => seen.push(c) });
    b.history.replaceState({}, "", "/about");
    settleAll();
    expect(seen.map((c) => c.path)).toEqual(["/about"]);
  });

  it("follows a hash router on hashchange, and ignores an in-page anchor", () => {
    const b = fakeBrowser("https://shop.example/#/home");
    const seen: RouteChange[] = [];
    watchNavigation({ window: b.win, onRoute: (c) => seen.push(c) });
    b.go("#/menu");
    b.win.fire("hashchange");
    settleAll();
    expect(seen).toEqual([{ key: "/#/menu", path: "/menu", from: "/#/home", via: "hashchange" }]);
    b.go("#section-2"); // not a route on this page's own terms either: no hash-router shape
    b.win.fire("hashchange");
    settleAll();
    expect(seen.length).toBe(2); // leaving the hash route for a plain path IS a change of route key
    expect(seen[1]!.key).toBe("/");
  });

  it("hears back and forward (popstate)", () => {
    const b = fakeBrowser("https://shop.example/a");
    const seen: string[] = [];
    watchNavigation({ window: b.win, onRoute: (c) => seen.push(`${c.via}:${c.path}`) });
    b.go("/b");
    b.win.fire("popstate");
    settleAll();
    expect(seen).toEqual(["popstate:/b"]);
  });

  it("folds a burst of pushes into one announcement of the last route", () => {
    const b = fakeBrowser();
    const seen: string[] = [];
    watchNavigation({ window: b.win, onRoute: (c) => seen.push(c.path) });
    b.history.pushState({}, "", "/a");
    b.history.pushState({}, "", "/b");
    b.history.pushState({}, "", "/c");
    settleAll();
    expect(seen).toEqual(["/c"]);
  });

  it("announces at the ceiling when the page never goes quiet", () => {
    const b = fakeBrowser();
    const seen: string[] = [];
    watchNavigation({ window: b.win, onRoute: (c) => seen.push(c.path) });
    b.history.pushState({}, "", "/busy");
    vi.advanceTimersByTime(NAV_DEBOUNCE_MS + 1);
    for (let t = 0; t < NAV_MAX_WAIT_MS; t += 100) {
      b.mutate();
      vi.advanceTimersByTime(100);
    }
    expect(seen).toEqual(["/busy"]);
  });

  it("announces straight after the debounce where there is no MutationObserver", () => {
    const b = fakeBrowser("https://shop.example/", { observer: false });
    const seen: string[] = [];
    watchNavigation({ window: b.win, onRoute: (c) => seen.push(c.path) });
    b.history.pushState({}, "", "/plain");
    vi.advanceTimersByTime(NAV_DEBOUNCE_MS + 1);
    expect(seen).toEqual(["/plain"]);
  });

  it("uses the Navigation API where there is one, and then wraps nothing", () => {
    const b = fakeBrowser("https://shop.example/", { navigationApi: true });
    const original = b.history.pushState;
    const seen: string[] = [];
    watchNavigation({ window: b.win, onRoute: (c) => seen.push(`${c.via}:${c.path}`) });
    expect(b.history.pushState).toBe(original);
    b.history.pushState({}, "", "/nav");
    settleAll();
    expect(seen).toEqual(["navigation:/nav"]);
  });

  it("a listener that throws breaks neither the router nor the next route", () => {
    const b = fakeBrowser();
    let calls = 0;
    watchNavigation({
      window: b.win,
      onRoute: () => {
        calls++;
        throw new Error("listener bug");
      },
    });
    expect(() => b.history.pushState({}, "", "/one")).not.toThrow();
    settleAll();
    b.history.pushState({}, "", "/two");
    settleAll();
    expect(calls).toBe(2);
  });

  it("stop() puts history back, unless somebody wrapped it after us", () => {
    const b = fakeBrowser();
    const original = b.history.pushState;
    const w1 = watchNavigation({ window: b.win, onRoute: () => {} });
    w1.stop();
    expect(b.history.pushState).toBe(original);

    const w2 = watchNavigation({ window: b.win, onRoute: () => {} });
    const theirs = function (this: unknown, ...args: unknown[]) {
      return (original as (...a: unknown[]) => unknown).apply(this, args);
    };
    b.history.pushState = theirs as typeof b.history.pushState;
    w2.stop();
    expect(b.history.pushState).toBe(theirs);
  });
});

describe("the journey follows a route", () => {
  it("records one page view per route and restarts the per-page rule state", () => {
    let now = 1_000;
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    const journey = createJourney({ ref: "ia_test", session: storage, local: storage, now: () => now });
    const target = { addEventListener() {}, removeEventListener() {} };
    const watch = watchJourney({
      journey,
      window: { ...target, innerWidth: 800, innerHeight: 600, scrollY: 0, setInterval: () => 1, clearInterval() {} },
      document: { ...target, documentElement: { scrollHeight: 2000 } },
      path: "/",
      triggers: () => [],
      chatted: () => false,
      onFire: () => {},
      now: () => now,
    });
    now += 5_000;
    expect(watch.state().onPageMs).toBe(5_000);
    watch.route("/menu?x=1");
    expect(watch.state().path).toBe("/menu");
    expect(watch.state().onPageMs).toBe(0);
    watch.route("/menu"); // the same route again is not a second page view
    const pages = journey.page().filter((e) => e.k === "page").map((e) => e.path);
    expect(pages).toEqual(["/", "/menu"]);
    watch.stop();
  });
});

describe("the loader's wiring (source pins)", () => {
  it("starts the navigation watcher and refreshes what is tied to a page", () => {
    expect(loaderSource).toContain('import { watchNavigation } from "./page/navigation.js"');
    expect(loaderSource).toMatch(/watchNavigation\(\{ window, onRoute: \(change\) => onRoute\(change\.path\) \}\)/);
    const body = loaderSource.slice(loaderSource.indexOf("const onRoute = (path: string): void => {"));
    const onRoute = body.slice(0, body.indexOf("};"));
    expect(onRoute).toContain("watch?.route(path)");
    expect(onRoute).toContain("pointedAt = null");
    expect(onRoute).toContain("handle.setHiddenHere(hiddenOnPath(config.appearance.hideOn, path))");
    expect(onRoute).toContain("isLogoutNavigation(path, config.session.logoutPaths)");
    expect(onRoute).toContain("routeListeners.forEach");
  });

  it("tells the agent which page is showing, read per turn", () => {
    // The title is the page author's text, so it goes through the brain's DATA wrapper (2026-09-28).
    expect(loaderSource).toContain("currentPageLine(w),");
    expect(loaderSource).toMatch(/The visitor is on \$\{location\.pathname\}/);
    expect(loaderSource).toContain('w("page_title", title)');
  });
});
