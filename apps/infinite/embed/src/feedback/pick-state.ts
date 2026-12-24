/**
 * IDLE → PICKING → BUBBLE → SENT or CANCELLED — the pointer's whole life, as a function.
 *
 * WHY IT IS A FUNCTION AND NOT FOUR BOOLEANS IN `pick.ts`. The DOM half of this feature has a
 * viewport-wide overlay, a ring that follows the mouse, a panel that minimises and comes back, an
 * anchored bubble and an Escape key — five things that all have to agree about which moment it is, and
 * a test for "Escape during the bubble cancels, but Escape after Send does not re-open anything" would
 * otherwise need a browser. `leadPrompt` (`registry/leads.ts`) made the same trade for the same reason.
 *
 * THE TWO RULES WORTH READING THE TABLE FOR:
 *
 *   · ONE ELEMENT PER PRESS. `bubble --send--> sent` is terminal: picking does not resume, because the
 *     visitor asked to point at A THING and they have. The pointer is still there to press again, and
 *     `point` from either end state starts a fresh round — which is what makes "press it again" work
 *     without the panel having to remember whether it is in a round.
 *   · `page` IS A ROUND OF ITS OWN. "About this page" opens the bubble with no target at all, from
 *     idle or from either end state, and never goes through `picking` — there is nothing to point at.
 *     It is refused only while a round is already up, so a stray click cannot replace the element
 *     somebody is halfway through writing about.
 */

import type { ElementDescriptor } from "./element.js";

export type PickPhase = "idle" | "picking" | "bubble" | "sent" | "cancelled";

export interface PickState {
  phase: PickPhase;
  /** What the bubble is about: a descriptor, or `null` for the page itself. */
  target: ElementDescriptor | null;
}

export type PickEvent =
  /** The pointer button in the composer. */
  | { type: "point" }
  /** A click landed on something pickable. */
  | { type: "pick"; element: ElementDescriptor }
  /** "About this page" — the bubble, with no element. */
  | { type: "page" }
  /** The bubble's Send. */
  | { type: "send" }
  /** Escape, the bubble's ✕, or a click on the widget's own furniture. */
  | { type: "cancel" };

export const IDLE: PickState = { phase: "idle", target: null };

/** True while the overlay is up and the ring is following the mouse. */
export function isPicking(state: PickState): boolean {
  return state.phase === "picking";
}

/** True while a bubble is on screen waiting for words. */
export function isAsking(state: PickState): boolean {
  return state.phase === "bubble";
}

/** True when this round is over, either way — the panel comes back on both. */
export function isDone(state: PickState): boolean {
  return state.phase === "sent" || state.phase === "cancelled";
}

/**
 * The next state, or the one it was given.
 *
 * An event that makes no sense where it arrives is IGNORED rather than an error: every one of them can
 * be fired by something outside this machine's control — a keystroke, a click that raced the overlay
 * coming down, a module answering late — and none of those is worth an exception on a stranger's page.
 */
export function pickNext(state: PickState, event: PickEvent): PickState {
  switch (event.type) {
    case "point":
      // From idle, or from the end of a round. Never from the middle of one: the pointer is hidden
      // behind the minimised panel while picking, and the bubble's own ✕ is how that round ends.
      return state.phase === "picking" || state.phase === "bubble" ? state : { phase: "picking", target: null };
    case "pick":
      return state.phase === "picking" ? { phase: "bubble", target: event.element } : state;
    case "page":
      return state.phase === "picking" || state.phase === "bubble" ? state : { phase: "bubble", target: null };
    case "send":
      return state.phase === "bubble" ? { phase: "sent", target: state.target } : state;
    case "cancel":
      // Only a round in flight can be cancelled. Escape on an idle panel is the panel's own Escape,
      // which closes it, and this machine must not eat that.
      return state.phase === "picking" || state.phase === "bubble" ? { phase: "cancelled", target: null } : state;
  }
}
