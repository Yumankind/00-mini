/**
 * THE POINTER, THE RING AND THE BUBBLE — website feedback, as a visitor uses it.
 *
 * *"a pointer icon in the message composer to click on things on the page; we may even minimise the
 * chat so the user sees everything; by clicking on an element, it opens a bubble input nearby to send
 * to the chat / give feedback"*. All three halves of that sentence are here: the panel is already
 * minimised by the time this runs (the composer's button does it), an overlay puts the existing
 * highlight ring under the mouse, and a click opens an anchored bubble.
 *
 * THIS FILE IS `m/feedback.js` AND MUST NEVER BE IN `e.js`. It is the biggest single thing this
 * feature adds and the one that only ever runs after somebody has pressed a button: an overlay, a
 * bubble, its placement loop and its keys. What stays in the loader is the button, the link beside it
 * and `panel/feedback-seam.ts` — measured in the handoff. `test/embed/bundle-budget.test.ts` pins it.
 *
 * ── WHAT IT DOES TO THE HOST PAGE, EXACTLY ────────────────────────────────────────────────────────
 *
 * It READS the element under the pointer and it draws a ring in the layer the embed already owns
 *. It writes nothing to the
 * host page's DOM, adds no stylesheet, and sets no attribute on anything it points at. The overlay and
 * the bubble are both inside the CLOSED shadow root — `.mini` pins `transform: none` and `filter:
 * none` (mini-css.ts), which is what lets a `position: fixed` child of it be positioned against the
 * VIEWPORT rather than against the 400 px column the panel lives in.
 *
 * ── THE HIT TEST, AND THE STANDARD TRICK ──────────────────────────────────────────────────────────
 *
 * The overlay must take the pointer (it is what draws the crosshair and what catches the click) and
 * must not be what `elementFromPoint` answers with. So the overlay's `pointer-events` is turned off
 * for the one synchronous line that asks, and back on immediately: no layout is read in between, so
 * nothing flickers. The embed's own nodes are skipped as well — the shadow HOST is a real element in
 * the page and `elementFromPoint` will name it — because a visitor clicking the widget is not pointing
 * at the website, they are reaching for the widget, and that ends the round instead.
 */

import { applyTranslations, t } from "../../../src/i18n/i18n.js";
import type { PageBridge } from "../page/bridge.js";
import { clipDescriptor, describeElement, elementLabel, pageLabel, type ElementDescriptor } from "./element.js";
import { IDLE, isAsking, isPicking, pickNext, type PickEvent, type PickState } from "./pick-state.js";
import { FEEDBACK_CSS } from "../../../src/mini/mini-css.js";

/**
 * THE ROUND'S OWN SHEET (2026-10-15): the overlay, the bubble and the pill's hint are out of the core stylesheet
 * (`mini-css.ts`, `FEEDBACK_CSS`), so the first round puts them into the shadow root it draws in, once.
 */
export function ensurePickCss(host: HTMLElement): void {
  const root = host.getRootNode() as ShadowRoot | Document;
  if (root.querySelector?.("style[data-mini-pick]")) return;
  const style = document.createElement("style");
  style.setAttribute("data-mini-pick", "");
  style.textContent = FEEDBACK_CSS;
  (root instanceof ShadowRoot ? root : document.head).append(style);
}

/** How wide the bubble is, and how far off the viewport's edges it is allowed to sit. */
const BUBBLE_WIDTH = 268;
const EDGE = 8;
/** The gap between the element's box and the bubble's arrow. */
const GAP = 12;

export interface PickDeps {
  /** The ring and nothing else: this module is handed the two methods it uses, not the whole bridge. */
  page: Pick<PageBridge, "ring">;
  /**
   * Where the overlay and the bubble go — `.mini` inside the closed shadow root, so both wear the
   * panel's tokens, the panel's dark mode and the panel's `dir`.
   */
  host: HTMLElement;
  /** The panel is down to its pill while a round is in flight; this is the pill's hint. `null` clears. */
  hint: (text: string | null) => void;
  /**
   * The bubble's Send. `element` is `null` for "About this page", and `label` is what the panel quotes
   * in the visitor's own row — built HERE because `elementLabel` is in this bundle and the loader must
   * not be able to reach it.
   */
  onSend: (input: { words: string; element: ElementDescriptor | null; label: string }) => void;
  /** The round is over, either way: the panel comes back on both. */
  onEnd: (phase: "sent" | "cancelled") => void;
  /** The table the panel is already speaking — this bundle has an empty one of its own. */
  language: string | null;
  translations: Record<string, string>;
  /**
   * POINT AND NOTHING ELSE (problem reports, 2026-10-15; `report/card.ts`): the click that picks ends the
   * round at once with this, and no bubble opens. The report card asks the words itself.
   */
  onPicked?: (element: ElementDescriptor) => void;
}

export interface PickHandle {
  /** Take everything down. Idempotent: the panel calls it on close, on clear and on a second press. */
  stop(): void;
  /** For a test, and for the panel's own guard: is a round still in flight? */
  phase(): PickState["phase"];
}

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), props);

/**
 * PRESS THE POINTER: the overlay goes up, the ring follows the mouse, a click opens the bubble.
 *
 * `openPageBubble` below is the same round with the `picking` phase skipped. Both return one handle,
 * and both end in exactly one call to `onEnd` — the panel re-opens there and nowhere else, so a round
 * that ends by Escape, by ✕, by Send or by the panel being closed underneath it all read the same.
 */
export function startPick(deps: PickDeps): PickHandle {
  return run(deps, { type: "point" });
}

/**
 * "ABOUT THIS PAGE": the bubble with no element, anchored to the composer.
 *
 * The panel stays OPEN for this one and the bubble is a row at the bottom of its body rather than a
 * floating card — there is nothing on the page to point an arrow at, and a bubble hovering over a
 * website to say "this website" would be pointing at everything. It is the same `.mini-bubble`, so it
 * is the same control in the same clothes.
 */
export function openPageBubble(deps: PickDeps): PickHandle {
  return run(deps, { type: "page" });
}

/**
 * POINT AT ONE THING AND HAND IT BACK (problem reports, 2026-10-15): the overlay and the ring, no
 * bubble. Resolves with what was clicked, or null when the round was cancelled (Escape, a click on the
 * widget). The report card (`report/card.ts`) minimises and restores the panel around it.
 */
export function pickElement(
  deps: Omit<PickDeps, "onSend" | "onEnd" | "onPicked">,
): Promise<{ element: ElementDescriptor; label: string } | null> {
  return new Promise((resolve) => {
    // With its label ("Button · Buy now"), built here because `elementLabel` is in this bundle already.
    let picked: { element: ElementDescriptor; label: string } | null = null;
    run(
      {
        ...deps,
        onSend: () => {},
        onPicked: (element) => {
          picked = { element, label: elementLabel(element) };
        },
        onEnd: () => resolve(picked),
      },
      { type: "point" },
    );
  });
}

function run(deps: PickDeps, first: PickEvent): PickHandle {
  applyTranslations(deps.translations, deps.language);
  ensurePickCss(deps.host);

  let state: PickState = pickNext(IDLE, first);
  let overlay: HTMLElement | null = null;
  let bubble: HTMLElement | null = null;
  /** The element the bubble is about, kept so `place()` can re-measure it on scroll. */
  let anchor: Element | null = null;
  let placing = false;

  const dispatch = (event: PickEvent): void => {
    const next = pickNext(state, event);
    if (next === state) return;
    state = next;
    paint();
  };

  // ── the overlay ───────────────────────────────────────────────────────────────────────────────
  const hitAt = (x: number, y: number): Element | null => {
    if (!overlay) return null;
    // THE STANDARD TRICK, and the one line the overlay is not clickable for.
    overlay.style.pointerEvents = "none";
    const found = document.elementFromPoint(x, y);
    overlay.style.pointerEvents = "";
    if (!found) return null;
    // The embed's own furniture: the shadow host, and the ring layer. Reaching for the widget ends the
    // round rather than pointing at whatever is behind it.
    if (found.closest("[data-infinite-agent]")) return null;
    // The document's two outermost boxes are "the page", not a thing on it — "About this page" is the
    // control for that, and a ring round the whole viewport says nothing.
    const tag = found.tagName.toLowerCase();
    return tag === "html" || tag === "body" ? null : found;
  };

  const describe = (target: Element): ElementDescriptor => {
    const box = target.getBoundingClientRect();
    return clipDescriptor(
      describeElement(target, {
        isUnique: (selector) => {
          try {
            return document.querySelectorAll(selector).length === 1;
          } catch {
            // A selector this build built that this engine will not parse is not unique as far as the
            // chain is concerned, so it keeps lengthening. It never throws on somebody's page.
            return false;
          }
        },
        rect: { left: box.left, top: box.top, width: box.width, height: box.height },
        viewport: { w: window.innerWidth, h: window.innerHeight },
        scrollY: window.scrollY,
      }),
    );
  };

  const onMove = (event: PointerEvent | MouseEvent): void => {
    if (!isPicking(state)) return;
    // Touch has no hover: a finger's `pointermove` is a scroll, and ringing whatever it passes over
    // would draw a ring nobody asked for on every swipe. The tap itself is a click, and that picks.
    if ("pointerType" in event && event.pointerType && event.pointerType !== "mouse") return;
    deps.page.ring(hitAt(event.clientX, event.clientY));
  };

  const onClick = (event: MouseEvent): void => {
    if (!isPicking(state)) return;
    // Whatever happens next, the HOST PAGE does not get this click.
    event.preventDefault();
    event.stopPropagation();
    const target = hitAt(event.clientX, event.clientY);
    if (!target) {
      // The pill, the ring layer, the page's own margins: a click with nothing under it is the way out.
      dispatch({ type: "cancel" });
      return;
    }
    anchor = target;
    deps.page.ring(target);
    const picked = describe(target);
    if (deps.onPicked) {
      // The round ends on the pick: straight to `sent`, so the ring flashes on it and `onEnd` fires once.
      state = { phase: "sent", target: picked };
      deps.onPicked(picked);
      paint();
      return;
    }
    dispatch({ type: "pick", element: picked });
  };

  /**
   * Mouse only, and only to keep the page's own `mousedown` handlers and its focus ring out of a click
   * the visitor did not mean for it. `touchstart` is deliberately NOT prevented: cancelling a touch
   * gesture is how a phone stops scrolling, and this overlay covers the whole page.
   */
  const onMouseDown = (event: MouseEvent): void => {
    if (!isPicking(state)) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    if (!isPicking(state) && !isAsking(state)) return;
    event.preventDefault();
    event.stopPropagation();
    dispatch({ type: "cancel" });
  };

  const mountOverlay = (): void => {
    if (overlay) return;
    overlay = el("div", { className: "mini-pick" });
    overlay.setAttribute("aria-hidden", "true");
    overlay.addEventListener("pointermove", onMove);
    overlay.addEventListener("mousedown", onMouseDown);
    overlay.addEventListener("click", onClick);
    deps.host.append(overlay);
  };

  const unmountOverlay = (): void => {
    overlay?.remove();
    overlay = null;
  };

  // ── the bubble ────────────────────────────────────────────────────────────────────────────────
  /**
   * Put the bubble where the element is, inside the viewport, and point the arrow at it.
   *
   * The same rhythm as the highlight ring's `place()` (`page/dom-bridge.ts`): the box is re-measured on
   * every scroll and resize rather than trusted from the tick the bubble opened, because a page a
   * visitor scrolls while typing would otherwise leave the arrow pointing at nothing. Below the element
   * when there is room and above it when there is not, and the arrow turns over with it.
   */
  const place = (): void => {
    if (!bubble || !anchor) return;
    const box = anchor.getBoundingClientRect();
    const width = Math.min(BUBBLE_WIDTH, window.innerWidth - EDGE * 2);
    const height = bubble.offsetHeight || 120;
    const below = box.bottom + GAP + height + EDGE <= window.innerHeight;
    const top = below ? box.bottom + GAP : Math.max(EDGE, box.top - GAP - height);
    const left = Math.min(
      Math.max(EDGE, box.left + box.width / 2 - width / 2),
      Math.max(EDGE, window.innerWidth - width - EDGE),
    );
    Object.assign(bubble.style, { width: `${width}px`, left: `${left}px`, top: `${top}px` });
    bubble.dataset.side = below ? "below" : "above";
    const arrow = bubble.querySelector<HTMLElement>(".mini-bubble-arrow");
    if (arrow) {
      // Clamped inside the bubble's own rounded corners, so an element at the very edge of the screen
      // gets an arrow at the end of the card rather than one hanging off it.
      arrow.style.left = `${Math.min(Math.max(12, box.left + box.width / 2 - left), width - 12)}px`;
    }
  };

  const startPlacing = (): void => {
    if (placing) return;
    placing = true;
    window.addEventListener("scroll", place, { passive: true, capture: true });
    window.addEventListener("resize", place, { passive: true });
  };
  const stopPlacing = (): void => {
    if (!placing) return;
    placing = false;
    window.removeEventListener("scroll", place, { capture: true });
    window.removeEventListener("resize", place);
  };

  const openBubble = (): void => {
    if (bubble) return;
    const about = state.target;
    const label = about ? elementLabel(about) : pageLabel();
    bubble = el("div", { className: "mini-bubble" });
    bubble.setAttribute("role", "dialog");
    bubble.setAttribute("aria-label", label);
    if (anchor) bubble.append(el("span", { className: "mini-bubble-arrow" }));
    const head = el("div", { className: "mini-bubble-head" });
    head.append(el("span", { className: "mini-bubble-label", textContent: label }));
    const shut = el("button", { className: "mini-bubble-x", type: "button", textContent: "✕", title: t("Close") });
    shut.setAttribute("aria-label", t("Close"));
    head.append(shut);
    const field = el("input", { className: "mini-bubble-field", type: "text", placeholder: t("What about this?") });
    field.setAttribute("aria-label", t("What about this?"));
    const send = el("button", { className: "yes", type: "button", textContent: t("Send") });
    const actions = el("div", { className: "mini-bubble-actions" });
    actions.append(send);
    bubble.append(head, field, actions);

    const submit = (): void => {
      const words = field.value.trim();
      // An empty bubble is nothing to send and nothing to answer. The field keeps the focus rather than
      // the visitor being told off for a box they have not filled in yet.
      if (!words) {
        field.focus();
        return;
      }
      send.disabled = true;
      field.disabled = true;
      deps.onSend({ words, element: about, label });
      dispatch({ type: "send" });
    };
    send.addEventListener("click", submit);
    shut.addEventListener("click", () => dispatch({ type: "cancel" }));
    field.addEventListener("keydown", (event) => {
      const key = event as KeyboardEvent;
      if (key.key === "Enter" && !key.isComposing) {
        key.preventDefault();
        submit();
        return;
      }
      // Escape inside the field, where the shadow root's own handler would never see it.
      if (key.key === "Escape") onKey(key);
    });

    if (anchor) {
      deps.host.append(bubble);
      place();
      startPlacing();
    } else {
      // Anchored to the composer: the panel's own body, at the bottom, which is where the composer is.
      bubble.dataset.anchor = "composer";
      const body = deps.host.querySelector(".mini-body");
      (body ?? deps.host).append(bubble);
      if (body) body.scrollTop = body.scrollHeight;
    }
    field.focus();
  };

  const closeBubble = (): void => {
    stopPlacing();
    bubble?.remove();
    bubble = null;
  };

  // ── the one painter ───────────────────────────────────────────────────────────────────────────
  let ended = false;
  const paint = (): void => {
    if (state.phase === "picking") {
      mountOverlay();
      // A phone has no click and no Esc key: there the pill itself is the way out (a tap on it ends the round).
      deps.hint(window.matchMedia?.("(pointer: coarse)").matches ? t("Tap anything on the page · Tap here to stop") : t("Click anything on the page · Esc to stop"));
      return;
    }
    if (state.phase === "bubble") {
      unmountOverlay();
      deps.hint(null);
      openBubble();
      return;
    }
    // Sent or cancelled: everything comes down, the ring blinks once on what was sent, and the panel
    // re-opens. `ended` is what makes `onEnd` fire once however the round was ended.
    unmountOverlay();
    closeBubble();
    deps.hint(null);
    deps.page.ring(state.phase === "sent" && anchor ? anchor : null, { flash: true });
    anchor = null;
    if (!ended) {
      ended = true;
      deps.onEnd(state.phase === "sent" ? "sent" : "cancelled");
    }
  };

  // Escape is caught on the DOCUMENT rather than on the overlay, because the field inside the bubble
  // has the focus for most of a round and the overlay is gone by then.
  document.addEventListener("keydown", onKey, true);
  paint();

  return {
    stop(): void {
      document.removeEventListener("keydown", onKey, true);
      unmountOverlay();
      closeBubble();
      deps.hint(null);
      deps.page.ring(null);
      anchor = null;
      if (!ended) {
        ended = true;
        deps.onEnd("cancelled");
      }
    },
    phase: () => state.phase,
  };
}
