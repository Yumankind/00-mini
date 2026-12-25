/**
 * ONE NAVIGATION RULE FOR EVERY SCREEN OF THE WEBSITE CHAT. The rule, decided here and
 * drawn by `ui.ts::openSheet`:
 *
 *   · × ALWAYS CLOSES THE WHOLE CHAT, top right, on every screen. It never means back, and it asks nothing:
 *     what was half typed is kept (2026-12-25), so the same form opened again has it.
 *   · Every sub-screen (the About sheet, Find my requests, a request's details, the menu, a form …) has
 *     "‹ Back" top left and its own name as the title. Back goes up EXACTLY ONE LEVEL (details → Find my
 *     requests → About → the chat) and keeps what was typed, so returning to the screen finds it there.
 *   · Sub-screens slide in from the right; Back slides them out to the right (mirrored right to left).
 *   · Escape is Back on a sub-screen, and closes the chat only from the chat itself.
 *   · A screen that is DONE (a form sent, an order placed) returns to the chat, not to its parent, and
 *     forgets its draft: there is nothing left to come back to.
 *
 * Every way out runs the screen's own cleanup (a check that settles as cancelled, a menu that tears down).
 */

export type NavAction = "back" | "done" | "dismiss";

export interface NavStep {
  /** Where the visitor lands. */
  to: "parent" | "chat" | "closed";
  /** What happens to what was typed on the screen being left. */
  draft: "keep" | "drop";
}

export function navStep(action: NavAction, hasParent: boolean): NavStep {
  if (action === "back") return { to: hasParent ? "parent" : "chat", draft: "keep" };
  if (action === "done") return { to: "chat", draft: "drop" };
  return { to: "closed", draft: "keep" };
}

/** Escape: Back while a screen is open, and the whole chat only from the chat. */
export function escapeAction(screenOpen: boolean): "back" | "close-chat" {
  return screenOpen ? "back" : "close-chat";
}

/**
 * A field's place in a draft: its label, its kind and its name, and which of its like it is. Stable across
 * a redraw of the same screen (a form re-read from the worker draws the same fields in the same order), so
 * a field that arrives late (the email row, after its module loads) still finds its value.
 */
export function draftKey(label: string, tag: string, type: string, name: string, nth: number): string {
  return `${label.trim()}|${tag.toLowerCase()}|${type}|${name}|${nth}`;
}
