/**
 * One row just above the composer, where the 429 countdown already lives: pinned, so it cannot scroll out
 * of sight the way a transcript line would, and gone the moment there is nothing to say. `connecting`
 * wears the thinking line's shimmer; `failed` is the loader's one sentence and Retry, which calls
 * `retry()` and nothing else — the loader runs the opening again and the row follows the state it sets.
 * The send the visitor makes meanwhile is held by the panel itself (`panel/panel.ts`, `ask`).
 *
 * `connectionView` is the decision and pure; `bindConnection` takes a document so it is a test with a fake.
 */

import { t } from "../../../src/i18n/i18n.js";
import { connectingLine, type Connection, type ConnectionState } from "../registry/connection.js";

export interface ConnectionView {
  text: string;
  /** Show Retry. */
  retry: boolean;
  /** In progress: the thinking shimmer. */
  busy: boolean;
}

/** What the row says for a state, or null when there is nothing to say (idle, ready). */
export function connectionView(state: ConnectionState, sentence: string | null): ConnectionView | null {
  if (state === "connecting") return { text: connectingLine(), retry: false, busy: true };
  if (state === "failed") return { text: sentence || t("That did not go through. Try again."), retry: true, busy: false };
  return null;
}

/** The slice of the DOM the row needs. */
export interface RowDoc {
  createElement(tag: string): HTMLElement;
}

/**
 * Draw the connection's state in a row inserted BEFORE `anchor` (the composer), from now on. Answers the
 * unsubscribe; the row stays in the DOM, hidden, so a state that comes back reuses it.
 */
export function bindConnection(doc: RowDoc, anchor: Element, c: Connection): () => void {
  const row = doc.createElement("div");
  row.className = "mini-conn";
  row.setAttribute("role", "status");
  const words = doc.createElement("span");
  const retry = doc.createElement("button") as HTMLButtonElement;
  retry.type = "button";
  retry.addEventListener("click", () => c.retry());
  row.append(words, retry);
  row.hidden = true;
  anchor.before(row);
  return c.subscribe((state) => {
    const view = connectionView(state, c.sentence());
    row.hidden = !view;
    if (!view) return;
    words.textContent = view.text;
    retry.textContent = t("Retry");
    retry.hidden = !view.retry;
    row.toggleAttribute("data-busy", view.busy);
  });
}
