/**
 * The one place the app knows a new build is waiting.
 *
 * Same shape as `state/offline.ts`: the decisions are a pure module (`lib/sw-update.ts`), this file
 * is the ref the banner reads and the entry point `main.ts` calls once, and nothing here touches
 * `navigator` at module scope so it imports cleanly in a node test.
 */
import { ref } from "vue";
import { watchForUpdate, type UpdateContainer, type UpdateRegistration, type UpdateWatch } from "../lib/sw-update.js";

/** True from the moment a new build is waiting until this page is replaced by it. */
export const updateReady = ref(false);

/** Hidden by the banner's own "Not now". A new build is STILL waiting; see UpdateBanner.vue. */
export const updateDismissed = ref(false);

let watch: UpdateWatch | null = null;

/**
 * Start watching. Called from `main.ts` when `register()` resolves, which is the earliest moment
 * there is a registration to watch.
 */
export function startUpdateWatch(
  registration: UpdateRegistration,
  container: UpdateContainer,
  reload: () => void = () => window.location.reload(),
): UpdateWatch {
  watch = watchForUpdate(registration, {
    container,
    reload,
    onWaiting: () => {
      updateReady.value = true;
    },
  });
  return watch;
}

/**
 * A second road to the same banner: something in the page found PROOF that this tab is running a
 * build the server no longer has.
 *
 * The first road is the service worker telling us a new build is installed and waiting. That one
 * needs a service worker, and it misses the tab whose worker never updated — which is exactly the
 * tab that then asks for a hashed chunk that is gone (`src/power/js-runner.ts`, `STALE_BUILD_LINE`).
 * A dismissal is cleared with it: "Not now" was an answer about a banner, not about a runtime that
 * has just failed in front of the person.
 */
export function announceUpdateReady(): void {
  updateReady.value = true;
  updateDismissed.value = false;
}

/** The banner's Reload. Without a watch there is nothing waiting to skip, so it is a plain reload. */
export function reloadForUpdate(): void {
  if (watch) {
    watch.reloadNow();
    return;
  }
  window.location.reload();
}

export function dismissUpdate(): void {
  updateDismissed.value = true;
}

/** For tests, which need the module back the way they found it. */
export function resetUpdateState(): void {
  watch = null;
  updateReady.value = false;
  updateDismissed.value = false;
}
