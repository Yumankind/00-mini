/**
 * MONITORING WITHOUT THE CHAT.
 *
 * A site whose chat is off (its own `chat: false`, or the workspace's website switch) and whose
 * monitoring is on gets THIS and nothing else: no launcher, no panel, no crawl, no brain, no spend.
 * What it records is what the chat loader records about a visit — the pages (single-page routes
 * included), clicks, scroll depth, tab switches, and the faults: console errors and warnings, failed
 * loads, failed requests, security-policy blocks — and it sends them through the same door under the
 * same rules: the site's consent banner (`window.__00mini.consent`), the browser's Do-Not-Track and
 * Global Privacy Control, the registry being there, and the worker's caps and plan.
 *
 * Both loaders call it: `monitor-entry.ts` (the small `w.js` the site Worker serves when chat is off)
 * and `loader.ts` itself, when the settings it read say chat is off (a stale `e.js` in a cache, or a
 * snippet the site Worker could not decide for). Nothing here imports the panel, the brain, the
 * crawler or the settings validator; `test/embed/monitor-budget.test.ts` walks the graph to hold that.
 */

import type { RegistryGate } from "../registry/gate.js";
import { privacySignal, telemetryAllowed } from "../journey/consent-rule.js";
import { installErrorHook } from "../journey/errors.js";
import { failureOptions, installFailureWatch } from "../journey/failures.js";
import { createJourney, type Journey } from "../journey/journey.js";
import { createSender, referrerHostOf } from "../journey/sender.js";
import { watchJourney } from "../journey/watch.js";
import { watchNavigation } from "../page/navigation.js";

export interface MonitorOptions {
  ref: string;
  origin: string;
  productHost: string;
  registry: RegistryGate;
  /** Only ever `true` here: a caller with monitoring off does not call this. Read again per send. */
  monitoring: () => boolean;
}

export interface MonitorHandle {
  journey: Journey;
  stop(): void;
}

const idle = (fn: () => void): void => {
  const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(fn, { timeout: 4000 });
  else setTimeout(fn, 800);
};

export function startMonitoring(opts: MonitorOptions): MonitorHandle {
  const { registry, productHost } = opts;
  let consent: boolean | null = null;
  const sharing = (): boolean =>
    telemetryAllowed({
      capability: opts.monitoring(),
      wired: registry.configured(),
      signal: privacySignal(typeof navigator === "undefined" ? null : navigator),
      consent,
    });

  const journey = createJourney({
    ref: opts.ref,
    session: typeof sessionStorage === "undefined" ? null : sessionStorage,
    local: typeof localStorage === "undefined" ? null : localStorage,
    onEvent: (event) => sender.add(event),
  });
  const sender = createSender({
    registry,
    journey: () => journey,
    productHost,
    sharing,
    idle,
    referrerHost: () => referrerHostOf(typeof document === "undefined" ? "" : document.referrer, location.host),
  });

  const own = (src: string): boolean => !!src && src.startsWith(productHost);
  const failures = failureOptions(productHost, registry.apiBase(), opts.origin);
  const record = (event: Parameters<Journey["record"]>[0]): unknown => journey.record(event);
  const unhookConsole = installErrorHook({ target: window, console, record, own, failures });
  const unhookFailures = installFailureWatch({ target: window, record, own, failures });
  const unhook = (): void => {
    unhookConsole();
    unhookFailures();
  };

  // The journey's listeners (clicks, scroll marks, resize, tab switches) with no rules: a rule's
  // `then` is a thing said in a panel, and there is no panel here.
  const watch = watchJourney({
    journey,
    window,
    document,
    path: location.pathname,
    triggers: () => [],
    chatted: () => false,
    onFire: () => {},
  });
  // A single-page app's routes are page views here too.
  const nav = watchNavigation({ window, onRoute: (change) => watch.route(change.path) });

  sender.start();

  // The site's own cookie banner's door, the same name the chat loader answers.
  const mini = ((globalThis as { __00mini?: Record<string, unknown> }).__00mini ??= {});
  mini.consent = (allowed: boolean): void => {
    consent = allowed === true;
    if (!consent) sender.cancel();
    else sender.start();
  };

  const onHide = (): void => sender.beacon();
  window.addEventListener("pagehide", onHide);

  return {
    journey,
    stop() {
      window.removeEventListener("pagehide", onHide);
      nav.stop();
      watch.stop();
      unhook();
      sender.cancel();
    },
  };
}
