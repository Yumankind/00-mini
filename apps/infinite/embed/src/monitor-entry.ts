/**
 * `w.js` — THE MONITORING LOADER.
 *
 * The site Worker (`apps/infinite-site/src/embed-mode.ts`) serves this instead of `e.js` for a
 * workspace app (`/e/iaa_<id>.js`) whose settings say CHAT OFF and MONITORING ON (or off, and then this
 * does nothing at all). It is the minimum: which tag is ours, the settings door, the mode rule, and the
 * monitoring runner. No launcher, no panel, no crawl, no brain, no i18n; the telemetry batcher and the
 * device key arrive later as the same lazy modules the chat loader uses (`m/telemetry.js`,
 * `m/registry.js`), and only when monitoring may send.
 *
 * IT DECIDES AGAIN, FROM THE SAME DOCUMENT. The site Worker's answer is at most a minute old; if the
 * owner turned the chat back on since, this loader hands the page to the chat loader (`?chat=1`, which
 * the site Worker always answers with `e.js`) and records nothing itself, so a visit is never counted twice.
 */

import { createIdbStore } from "./index/store.js";
import { createRegistryGate } from "./registry/gate.js";
import { loaderAppId } from "./site-config-id.js";
import { embedMode, monitoringOn, type EmbedMode } from "./monitor/mode.js";
import { startMonitoring } from "./monitor/run.js";
import { ownScript, refFromSrc } from "./script-ref.js";

export interface MonitorBoot {
  ref: string;
  mode: EmbedMode;
}

/** Hand the page to the chat loader: `?chat=1` is always `e.js` at the site Worker. */
function handOff(script: HTMLScriptElement): void {
  const next = document.createElement("script");
  next.async = true;
  const url = new URL(script.src);
  url.searchParams.set("chat", "1");
  next.src = url.toString();
  for (const attr of ["data-name", "data-email", "data-meta"]) {
    const v = script.getAttribute(attr);
    if (v !== null) next.setAttribute(attr, v);
  }
  (document.head ?? document.body ?? document.documentElement).appendChild(next);
}

export async function boot(): Promise<MonitorBoot | null> {
  if (typeof document === "undefined") return null;
  const script = ownScript();
  const ref = script ? refFromSrc(script.src) : null;
  if (!script || !ref) return null;
  const appId = loaderAppId(ref);
  // Only a workspace app has these switches. Anything else is a chat loader's snippet.
  if (!appId) {
    handOff(script);
    return { ref, mode: "chat" };
  }
  const origin = location.origin;
  const productHost = new URL(script.src).origin;
  const store = createIdbStore();
  const registry = createRegistryGate({ origin, ref, store, fetchImpl: fetch.bind(globalThis), productHost, linkPub: () => null });
  await registry.load();
  await registry.learnApp(appId);
  const remote = await registry.siteConfig(appId);
  const raw = remote?.config ?? null;
  // No settings to read at all: the chat loader's own defaults are the answer, and it decides.
  const mode: EmbedMode = raw ? embedMode(raw) : "chat";
  if (mode === "chat") {
    handOff(script);
    return { ref, mode };
  }
  if (mode === "monitor") {
    startMonitoring({ ref, origin, productHost, registry, monitoring: () => monitoringOn(raw) });
  }
  return { ref, mode };
}

void boot().then((booted) => {
  if (booted && booted.mode !== "chat") {
    // The console-visible global the chat loader also sets, with nothing to open.
    (globalThis as { InfiniteAgent?: unknown }).InfiniteAgent = { ref: booted.ref, mode: booted.mode };
  }
});
