// The Node globals two libraries read at load time (`Buffer`, `process`) — installed by the FIRST
// import, because a module's imports evaluate before its body does. See src/shims.ts for why.
import "./shims.js";

/**
 * The service worker is registered AFTER the app has mounted, not before. Registering first delays
 * the first paint behind a worker install for no benefit: the shell this load needs is already in
 * flight, and the worker's job is the NEXT load — the offline one. The agent is booted by whichever
 * of the two screens is showing (`Root.vue`), because the boot is something the person watches.
 */
import { createApp } from "vue";
import Root from "./Root.vue";
import { t } from "./i18n/i18n.js";
import { isConnectUrl } from "./mini/nav.js";
import { startLanguage } from "./state/language.js";
import { startUpdateWatch } from "./state/update.js";
import "./style.css";

// THE LANGUAGE IS ASKED FOR BEFORE THE MOUNT AND AWAITED BY NOBODY. The stored preference lives in
// IndexedDB and the file is one small fetch, so starting both here is the earliest either can start;
// the shell paints in English meanwhile and repaints when they land (src/i18n/vue.ts). A language
// that blocked the first paint would be a language that made the app slower for everyone who reads
// English.
const language = startLanguage();

/**
 * THE WINDOW OVERBLAST SENT BACK, WHEN ANOTHER TAB IS WAITING FOR IT.
 *
 * The console's sign-in window returns to `/connect/overblast`, which is the app — so it booted a
 * whole second 00 Mini and finished the sign-in there, while the tab the person had pressed the
 * button in kept asking for one. So before anything is mounted, a return is offered to the tab that
 * started it (`state/activate-brain.ts::handOffOverblastReturn`); when that tab takes it, this
 * window closes without ever booting an app. When nobody takes it (a phone that went there as a
 * full-page redirect, a tab closed since) the app boots here exactly as it always did.
 *
 * A browser may refuse to let a page close its own window, so the window then says it may be closed
 * rather than standing there empty.
 */
function closeHandedOff(): void {
  try {
    window.close();
  } catch {
    /* refused: the line below is the answer */
  }
  const root = document.getElementById("app");
  if (!root) return;
  const line = document.createElement("p");
  line.setAttribute("role", "status");
  line.style.cssText = "max-width:32rem;margin:20vh auto 0;padding:0 16px;text-align:center;font:15px/1.5 system-ui,sans-serif;";
  const say = () => (line.textContent = t("You can close this window: 00 Mini carries on in the one you started from."));
  say();
  root.replaceChildren(line);
  void language.then(say, () => undefined);
}

/**
 * WHETHER THIS WINDOW'S RETURN WAS TAKEN BY ANOTHER TAB — asked only where a return can be.
 *
 * `state/activate-brain.ts` is the whole of the Overblast sign-in: the relay client, the workspace
 * stream, the credits, the connections store. Imported statically here it was part of the entry
 * chunk, so the landing, the feature list and the demo shop each downloaded and ran it before their
 * first paint, to answer a question whose answer on every one of those pages is "no".
 *
 * So the question that is cheap is asked first. `isConnectUrl` is the same predicate
 * `handOffOverblastReturn` opens with (`mini/nav.ts`, a module with no imports at all), and only on
 * `/connect/overblast` is the rest fetched. Anywhere else nothing was handed off, which is exactly
 * what the full function would have said after loading all of it. `test/landing-entry-split.test.ts`
 * pins that the import stays dynamic and that the guard is the same function the hand-off uses.
 */
async function offeredToAnotherTab(): Promise<boolean> {
  if (!isConnectUrl(location.href)) return false;
  const { handOffOverblastReturn } = await import("./state/activate-brain.js");
  return await handOffOverblastReturn();
}

async function start(): Promise<void> {
  if (await offeredToAnotherTab().catch(() => false)) {
    closeHandedOff();
    return;
  }
  // `Root` and not `App`: this origin serves two screens — the landing page with the agent floating
  // over it at `/`, and the app itself at `/app` and every deep link it already answers.
  // `src/mini/nav.ts` owns which is which; `Root.vue` owns the swap and the boot when `App.vue` is
  // not the one mounted.
  createApp(Root).mount("#app");
}

void start();

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker
      .register("/sw.js")
      .then((registration) => {
        // WHY A WATCH AND NOT NOTHING (2026-09-17). The worker used to call `skipWaiting()` in its
        // own install, so a deploy took the origin while this tab kept running the bundle it loaded
        // with. It now waits whenever one of ours is already in charge, and the wait is ended by the
        // person: `state/update.ts` raises the banner, the banner posts `skip-waiting`, the page
        // reloads on `controllerchange`.
        startUpdateWatch(registration, navigator.serviceWorker);
      })
      .catch((err) => {
        // An origin without a worker still runs; it just has no offline shell, and saying so in the
        // console is more useful than an unhandled rejection.
        console.warn("[infinite] the service worker did not register — no offline shell", err);
      });
  });
}
