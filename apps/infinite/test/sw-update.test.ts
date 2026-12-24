/**
 * THE BANNER'S HALF OF THE UPDATE (2026-09-17).
 *
 * A waiting service worker is close to unreproducible by hand: it needs two builds, a deploy between
 * them and a tab that stayed open across it, and the interesting cases (a build already waiting when
 * the page loads, a `controllerchange` that fires twice) are the ones nobody hits while testing.
 * `src/lib/sw-update.ts` exists so the whole sequence is a pure function over two objects, and this
 * file is the two objects.
 */
import { describe, expect, it } from "vitest";
import { SKIP_WAITING, watchForUpdate, type UpdateWorker } from "../src/lib/sw-update.js";

/** A `ServiceWorker`, as much of one as the module reads. */
class FakeWorker implements UpdateWorker {
  posted: unknown[] = [];
  private listeners: (() => void)[] = [];
  constructor(public state: string = "installing") {}
  postMessage(message: unknown): void {
    this.posted.push(message);
  }
  addEventListener(_type: "statechange", listener: () => void): void {
    this.listeners.push(listener);
  }
  /** What the browser does when the install finishes. */
  become(state: string): void {
    this.state = state;
    for (const listener of [...this.listeners]) listener();
  }
}

/** A `ServiceWorkerRegistration`, plus the trigger a browser would pull. */
class FakeRegistration {
  waiting: UpdateWorker | null = null;
  installing: UpdateWorker | null = null;
  private listeners: (() => void)[] = [];
  addEventListener(_type: "updatefound", listener: () => void): void {
    this.listeners.push(listener);
  }
  /** A new worker starts installing: the event, then the states it goes through. */
  updateFound(worker: FakeWorker): void {
    this.installing = worker;
    for (const listener of [...this.listeners]) listener();
  }
}

/** `navigator.serviceWorker`: the controller, and the one event that says it changed. */
class FakeContainer {
  private listeners: (() => void)[] = [];
  constructor(public controller: unknown = null) {}
  addEventListener(_type: "controllerchange", listener: () => void): void {
    this.listeners.push(listener);
  }
  changeController(): void {
    this.controller = { taken: true };
    for (const listener of [...this.listeners]) listener();
  }
}

interface Rig {
  registration: FakeRegistration;
  container: FakeContainer;
  watch: ReturnType<typeof watchForUpdate>;
  waitings: UpdateWorker[];
  /** A function and not a number: a copied count would read 0 forever. */
  reloads: () => number;
}

function rig(controlled: boolean): Rig {
  const registration = new FakeRegistration();
  const container = new FakeContainer(controlled ? { old: true } : null);
  const waitings: UpdateWorker[] = [];
  let reloads = 0;
  const watch = watchForUpdate(registration, {
    container,
    onWaiting: (worker) => void waitings.push(worker),
    reload: () => void (reloads += 1),
  });
  return { registration, container, watch, waitings, reloads: () => reloads };
}

describe("a build that is already waiting when the page registers", () => {
  it("is reported at once, because no event will ever fire for it", () => {
    const registration = new FakeRegistration();
    const already = new FakeWorker("installed");
    registration.waiting = already;
    const container = new FakeContainer({ old: true });
    const waitings: UpdateWorker[] = [];
    const watch = watchForUpdate(registration, {
      container,
      onWaiting: (worker) => void waitings.push(worker),
      reload: () => undefined,
    });
    expect(waitings).toEqual([already]);
    expect(watch.waiting()).toBe(already);
  });

  it("is not reported when nothing of ours controls the page yet", () => {
    // The first worker an origin ever installs passes through `waiting` on some browsers. There is
    // no old bundle on screen, so there is nothing to tell anybody about.
    const registration = new FakeRegistration();
    registration.waiting = new FakeWorker("installed");
    const waitings: UpdateWorker[] = [];
    watchForUpdate(registration, {
      container: new FakeContainer(null),
      onWaiting: (worker) => void waitings.push(worker),
      reload: () => undefined,
    });
    expect(waitings).toEqual([]);
  });
});

describe("a build that arrives while the page is open", () => {
  it("is reported when the new worker reaches `installed`", () => {
    const r = rig(true);
    const arriving = new FakeWorker("installing");
    r.registration.updateFound(arriving);
    expect(r.waitings).toEqual([]); // still installing: nothing is waiting yet
    arriving.become("installed");
    expect(r.waitings).toEqual([arriving]);
    expect(r.watch.waiting()).toBe(arriving);
  });

  it("is reported once, however many times the state changes again", () => {
    const r = rig(true);
    const arriving = new FakeWorker("installing");
    r.registration.updateFound(arriving);
    arriving.become("installed");
    arriving.become("installed");
    expect(r.waitings).toHaveLength(1);
  });

  it("is reported even when the install finished before the listener was added", () => {
    // `updatefound` and the state it fires for are not the same tick in every browser.
    const r = rig(true);
    r.registration.updateFound(new FakeWorker("installed"));
    expect(r.waitings).toHaveLength(1);
  });

  it("says nothing on a FIRST install, which is the same event with no controller", () => {
    const r = rig(false);
    const first = new FakeWorker("installing");
    r.registration.updateFound(first);
    first.become("installed");
    first.become("activated");
    expect(r.waitings).toEqual([]);
    // And the `controllerchange` that `clients.claim()` causes must not reload the first visit.
    r.container.changeController();
    expect(r.reloads()).toBe(0);
  });

  it("ignores an `updatefound` with nothing installing behind it", () => {
    const r = rig(true);
    r.registration.updateFound(null as unknown as FakeWorker);
    expect(r.waitings).toEqual([]);
  });
});

describe("Reload", () => {
  it("posts `skip-waiting` to the waiting worker and reloads when it takes over", () => {
    const r = rig(true);
    const arriving = new FakeWorker("installing");
    r.registration.updateFound(arriving);
    arriving.become("installed");

    r.watch.reloadNow();
    expect(arriving.posted).toEqual([SKIP_WAITING]);
    expect(r.reloads()).toBe(0); // not until the worker has actually taken the origin

    r.container.changeController();
    expect(r.reloads()).toBe(1);
  });

  it("reloads once, even when `controllerchange` fires again", () => {
    // Safari has fired it more than once for one handover, and a page that reloads twice loses
    // whatever was in the composer.
    const r = rig(true);
    const arriving = new FakeWorker("installing");
    r.registration.updateFound(arriving);
    arriving.become("installed");
    r.watch.reloadNow();
    r.container.changeController();
    r.container.changeController();
    expect(r.reloads()).toBe(1);
  });

  it("still reloads when nothing is waiting, and still only once", () => {
    const r = rig(true);
    r.watch.reloadNow();
    r.watch.reloadNow();
    expect(r.reloads()).toBe(1);
  });

  it("spells the message the worker listens for", () => {
    expect(SKIP_WAITING).toBe("skip-waiting");
  });
});
