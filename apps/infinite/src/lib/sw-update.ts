/**
 * Until today `public/sw.js` called `skipWaiting()` inside its own `install`, so a new worker took
 * the origin the moment it finished installing while the open tab kept running the OLD bundle: same
 * page, new worker, two versions of the same app talking to one Cache Storage until somebody happened
 * to reload. The worker now WAITS whenever a previous one is already active, which moves one decision
 * out of the browser and into the person's hands: they are told a new version is ready, and the wait
 * ends when they say so.
 *
 * THIS MODULE IS THE PAGE'S HALF OF THAT, AND IT IS PURE. It takes a registration-shaped thing and a
 * container-shaped thing (the two halves of `navigator.serviceWorker`), reports a build that is
 * waiting, and knows how to end the wait. Nothing here touches a global, so the whole sequence runs
 * in node against fakes: `test/sw-update.test.ts` is the real reason a banner nobody can reproduce
 * by hand is testable at all.
 *
 * THE THREE FACTS IT IS BUILT ON:
 *
 *  1. A build can ALREADY be waiting when the page registers. `register()` resolves with the
 *     registration the origin already had, so a person who opened a tab after a deploy is handed a
 *     `registration.waiting` on the first call and no event ever fires.
 *  2. Otherwise the arrival is `updatefound` plus a `statechange` to `installed` on
 *     `registration.installing`. The browser fires that for the FIRST install too, which is why
 *     every road here checks `container.controller`: no controller means nothing of ours is running
 *     this page yet, so there is no old bundle to replace and nothing to tell anybody about.
 *  3. `controllerchange` is how the page learns the new worker took over. It fires for the first
 *     install as well (our `clients.claim()`), so reloading on it unconditionally would reload every
 *     first visit. It reloads only after `reloadNow()` asked for it, and only once: Safari can fire
 *     it more than once, and a page that reloads twice loses whatever the person was typing.
 */

/** The half of `ServiceWorker` this module uses. */
export interface UpdateWorker {
  state: string;
  postMessage(message: unknown): void;
  addEventListener(type: "statechange", listener: () => void): void;
}

/** The half of `ServiceWorkerRegistration` this module uses. */
export interface UpdateRegistration {
  waiting?: UpdateWorker | null;
  installing?: UpdateWorker | null;
  addEventListener(type: "updatefound", listener: () => void): void;
}

/** The half of `navigator.serviceWorker` this module uses. */
export interface UpdateContainer {
  controller: unknown;
  addEventListener(type: "controllerchange", listener: () => void): void;
}

export interface UpdateWatchOptions {
  container: UpdateContainer;
  /** Told once, the first time a build is waiting. The banner is what listens. */
  onWaiting: (worker: UpdateWorker) => void;
  /** What a reload is. `() => location.reload()` in the app, a spy in a test. */
  reload: () => void;
}

export interface UpdateWatch {
  /** The build that is waiting right now, or null. */
  waiting(): UpdateWorker | null;
  /** Ask the waiting build to take over, and reload when it has. */
  reloadNow(): void;
}

/** The one message `public/sw.js` acts on. Spelled once, here, and asserted in both test files. */
export const SKIP_WAITING = "skip-waiting";

/**
 * Watch one registration for a build that is waiting.
 *
 * Returns even when nothing is waiting and nothing ever will be: the watch is the listeners, and a
 * page that never sees a deploy simply never hears from it.
 */
export function watchForUpdate(registration: UpdateRegistration, options: UpdateWatchOptions): UpdateWatch {
  const { container, onWaiting, reload } = options;
  let waiting: UpdateWorker | null = null;
  let asked = false;
  let reloaded = false;

  /** Told ONCE per waiting build: `statechange` can fire again for the same worker. */
  function found(worker: UpdateWorker | null | undefined): void {
    if (!worker || waiting === worker) return;
    // No controller means this is the first worker this origin has ever had. It is not an update,
    // there is no stale bundle on screen, and a banner here would ask somebody to reload a page that
    // is already the newest thing there is.
    if (!container.controller) return;
    waiting = worker;
    onWaiting(worker);
  }

  container.addEventListener("controllerchange", () => {
    // Only ours, and only the first one: see fact 3 in the header.
    if (!asked || reloaded) return;
    reloaded = true;
    reload();
  });

  registration.addEventListener("updatefound", () => {
    const arriving = registration.installing;
    if (!arriving) return;
    // The state may already be past `installing` by the time this runs, so it is read before the
    // listener is added as well as inside it.
    const check = () => {
      if (arriving.state === "installed") found(arriving);
    };
    arriving.addEventListener("statechange", check);
    check();
  });

  // Fact 1: a build that was already waiting when this page loaded fires no event at all.
  found(registration.waiting);

  return {
    waiting: () => waiting,
    reloadNow(): void {
      asked = true;
      const worker = waiting;
      if (!worker) {
        // Nothing is waiting: the honest answer to "Reload" is still a reload, and the guard keeps
        // it to one.
        if (reloaded) return;
        reloaded = true;
        reload();
        return;
      }
      // `skipWaiting()` in the worker, then `controllerchange` here, then the reload above. Posting
      // twice is harmless and the second reload is not, which is why the guard lives on the reload.
      worker.postMessage(SKIP_WAITING);
    },
  };
}
