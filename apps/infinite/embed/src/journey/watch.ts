/**
 * THE JOURNEY'S EARS — the listeners on the host page, and the one second tick behind `afterMs`.
 *
 * Everything DECIDED about a journey is in the three files beside this one, all of them pure:
 * `journey.ts` (the ring, the strip rules, what counts as a click), `triggers.ts` (the evaluator) and
 * `render.ts` (the words). This file is the part that cannot be tested in node, and it is deliberately
 * the thinnest of the four: it listens, it asks, and it hands the answer on.
 *
 * ── WHAT IT PUTS ON SOMEBODY ELSE'S PAGE ──────────────────────────────────────────────────────────
 *
 * Six passive listeners and one interval. Every one is `passive: true` where the event supports it, so
 * a scroll handler of ours can never be the reason a customer's page janks, and `capture: true` on the
 * click so a page that stops propagation on its own buttons does not make the journey blind. NOTHING is
 * ever called on the event — no `preventDefault`, no `stopPropagation`, no write to the DOM. The ring
 * a trigger draws is the panel's own `page.highlight`, which is in the embed's layer.
 *
 * ── THE TICK ──────────────────────────────────────────────────────────────────────────────────────
 *
 * `afterMs` is the one condition no event can announce: nothing happens when thirty seconds have
 * passed. So there is one interval, at one second, and it does exactly what every other event does —
 * ask the evaluator. It is cleared on `pagehide` and while the tab is hidden, because a rule that fires
 * into a tab nobody is looking at is a rule that fires at the wrong moment.
 *
 * ── EXIT INTENT IS DESKTOP-ONLY, BY CONSTRUCTION AND NOT BY A FLAG ────────────────────────────────
 *
 * It is `mouseout` with `relatedTarget === null` and `clientY <= 0`: the pointer left the document
 * through the top edge, which is where the address bar and the tabs are. A touch screen fires no
 * `mouseout` of that shape at all, so the condition is simply never true on a phone — no user-agent
 * string is read and none needs to be.
 */

import { clickTarget, strip, type Journey, type JourneyEvent, type ScrollDepth } from "./journey.js";
import { evaluateTriggers, firedKey, TRIGGER_GAP_MS, type Trigger, type TriggerState } from "./triggers.js";

/** A resize is a window being dragged; 500 ms is after the hand stopped. */
export const RESIZE_DEBOUNCE_MS = 500;
/** The one interval, for `afterMs` and nothing else. */
export const TICK_MS = 1_000;

const MILESTONES: ScrollDepth[] = [25, 50, 75, 100];

/**
 * THE LISTENER PAIR, typed so that a REAL `window` and a plain test double both satisfy it.
 *
 * `listener` takes `any` rather than a narrowed event on purpose: the DOM's own overloads are
 * `(this: Window, ev: WindowEventMap[K]) => any`, and anything narrower here makes `window` itself
 * unassignable — the parameter is contravariant and `never` would be the only type that fit. The events
 * are read through their own narrow shapes at each call site instead, which is where the fields are
 * actually named.
 */
export interface EventTargetLike {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  addEventListener(type: string, listener: any, options?: any): void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  removeEventListener(type: string, listener: any, options?: any): void;
}

/** The window API this file uses, narrowed so nothing here needs a real one to compile. */
export interface WatchWindow extends EventTargetLike {
  innerWidth: number;
  innerHeight: number;
  scrollY: number;
  setInterval(fn: () => void, ms: number): unknown;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  clearInterval(handle: any): void;
}

export interface WatchDocument extends EventTargetLike {
  documentElement: { scrollHeight: number };
  visibilityState?: string;
}

export interface WatchOptions {
  journey: Journey;
  window: WatchWindow;
  document: WatchDocument;
  /** The pathname of THIS load, already stripped (`journey.ts`'s `strip`). One load, one path. */
  path: string;
  /** The rules in force. Read through a function so the wizard's Done binds without a reload. */
  triggers: () => readonly Trigger[];
  /** Has the visitor written anything to the agent this session? The panel knows; this file asks. */
  chatted: () => boolean;
  /** Fire one. The loader does the three things a `then` can name. */
  onFire: (trigger: Trigger) => void;
  now?: () => number;
}

export interface JourneyWatch {
  /** Tell the evaluator something happened that did not come through a listener (a chat row). */
  poke(): void;
  /** What the evaluator would be handed right now — for the live check and for a test. */
  state(): TriggerState;
  /**
   * A SINGLE-PAGE APP MOVED TO ANOTHER ROUTE (2026-09-25, `page/navigation.ts`): one `page` entry for
   * it, and the per-page half of the rules' state starts again — time on page, scroll marks, what was
   * clicked, the exit intent — because a rule written for `/pricing` is about the pricing page, not
   * about the page a router drew there after it. What the VISIT did (an error seen, a chat) carries on.
   */
  route(path: string): void;
  stop(): void;
}

/**
 * Start listening. The `page` entry for THIS load is recorded here, first, so a journey always begins
 * with where it began — a visitor who lands and leaves has one record and it is the useful one.
 */
export function watchJourney(opts: WatchOptions): JourneyWatch {
  const now = opts.now ?? Date.now;
  const w = opts.window;
  const doc = opts.document;
  const journey = opts.journey;
  let loadedAt = now();
  let path = strip(opts.path);

  let deepest = 0;
  const marked = new Set<number>();
  let clicked: string[] = [];
  let errored = false;
  let exitIntent = false;
  let lastFiredMs: number | null = null;
  const fired: string[] = [];
  const off: (() => void)[] = [];
  let tick: unknown = null;
  let stopped = false;

  journey.record({ k: "page", path });

  const state = (): TriggerState => ({
    path,
    onPageMs: now() - loadedAt,
    scrollDepth: deepest,
    clicked: [...clicked],
    errored,
    exitIntent,
    returning: journey.returning(),
    chatted: opts.chatted(),
    nowMs: now(),
    lastFiredMs,
  });

  const consider = (): void => {
    if (stopped) return;
    const trigger = evaluateTriggers(state(), opts.triggers(), fired);
    if (!trigger) return;
    lastFiredMs = now();
    const key = firedKey(trigger, path);
    if (key) fired.push(key);
    opts.onFire(trigger);
  };

  /**
   * Every record goes through here, so a journey event and a trigger round are one thing: the buffer is
   * the state the evaluator reads, and a record that did not wake it would be a rule that fires a second
   * late for no reason anybody could find.
   */
  const record = (event: Omit<JourneyEvent, "t">): void => {
    if (event.k === "error" || event.k === "warn") errored = true;
    journey.record(event);
    consider();
  };

  const listen = <T>(
    target: EventTargetLike,
    type: string,
    handler: (event: T) => void,
    options?: unknown,
  ): void => {
    const wrapped = (event: T): void => {
      try {
        handler(event);
      } catch {
        /* never throw out of a listener on somebody else's page */
      }
    };
    target.addEventListener(type, wrapped, options);
    off.push(() => target.removeEventListener(type, wrapped, options));
  };

  // ── clicks ──────────────────────────────────────────────────────────────────────────────────────
  listen<{ target?: unknown }>(
    w,
    "click",
    (event) => {
      const target = event.target as (Element & { closest(s: string): Element | null }) | null;
      if (!target || typeof (target as { tagName?: unknown }).tagName !== "string") return;
      // A click inside the widget's own shadow host is the visitor using the widget, not the site. The
      // host IS a real element in the page, which is the same fact `feedback/pick.ts` relies on.
      if (target.closest?.("[data-infinite-agent]")) return;
      // A trigger's own selector is tested HERE, in the DOM, where `closest` can do it properly — the
      // evaluator gets the answer and stays pure (`TriggerState.clicked` says why).
      for (const trigger of opts.triggers()) {
        const sel = trigger.when.clickSel;
        if (!sel || clicked.includes(sel)) continue;
        try {
          if (target.closest(sel)) clicked.push(sel);
        } catch {
          /* an owner's typo in a selector is not an exception on their visitor's page */
        }
      }
      const hit = clickTarget(target as never);
      if (!hit) {
        // Nothing pressable, but a `clickSel` may still have matched an ancestor the owner named.
        consider();
        return;
      }
      record({ k: "click", role: hit.role, sel: hit.sel, ...(hit.text ? { text: hit.text } : {}) });
    },
    { capture: true, passive: true },
  );

  // ── scroll milestones, once each ────────────────────────────────────────────────────────────────
  listen(
    w,
    "scroll",
    () => {
      const height = doc.documentElement.scrollHeight - w.innerHeight;
      // A page that does not scroll is 100% read the moment it is open, and saying so every time it
      // twitches would be four records about nothing.
      if (height <= 0) return;
      const pct = ((w.scrollY + w.innerHeight) / (height + w.innerHeight)) * 100;
      for (const mark of MILESTONES) {
        if (pct + 0.5 < mark || marked.has(mark)) continue;
        marked.add(mark);
        deepest = Math.max(deepest, mark);
        record({ k: "scroll", depth: mark });
      }
    },
    { passive: true },
  );

  // ── the window's size, after the hand stopped ───────────────────────────────────────────────────
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  listen(
    w,
    "resize",
    () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => record({ k: "resize", w: w.innerWidth, h: w.innerHeight }), RESIZE_DEBOUNCE_MS);
    },
    { passive: true },
  );

  // ── the tab ─────────────────────────────────────────────────────────────────────────────────────
  listen(doc, "visibilitychange", () => {
    const hidden = doc.visibilityState === "hidden";
    record({ k: hidden ? "hidden" : "visible" });
    // The tick does not run behind a hidden tab: `afterMs` means "they have been here that long", and
    // a person who switched away is not here.
    if (hidden) stopTick();
    else startTick();
  });

  // ── exit intent: out through the top edge, which only a mouse can do ────────────────────────────
  listen<{ relatedTarget?: unknown; clientY?: number }>(doc, "mouseout", (event) => {
    if (exitIntent || event.relatedTarget !== null || (event.clientY ?? 1) > 0) return;
    exitIntent = true;
    consider();
  });

  const startTick = (): void => {
    if (tick !== null || stopped) return;
    tick = w.setInterval(() => consider(), TICK_MS);
  };
  const stopTick = (): void => {
    if (tick === null) return;
    w.clearInterval(tick);
    tick = null;
  };
  startTick();

  // The window's size at the start, so a phone is a phone in the record even if nobody rotates it.
  journey.record({ k: "resize", w: w.innerWidth, h: w.innerHeight });

  return {
    poke: consider,
    route(next) {
      const stripped = strip(next);
      if (stopped || stripped === path) return;
      path = stripped;
      loadedAt = now();
      deepest = 0;
      marked.clear();
      clicked = [];
      exitIntent = false;
      journey.record({ k: "page", path });
      consider();
    },
    state,
    stop() {
      stopped = true;
      stopTick();
      if (resizeTimer) clearTimeout(resizeTimer);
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

/** Re-exported so the loader does not import two files for one number. */
export { TRIGGER_GAP_MS };
