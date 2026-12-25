/**
 * A CARD, DRAWN (`chat/cards-model.ts` decides what is on it).
 *
 * Built with `textContent` only — every word on a card came from a worker's JSON or a model's arguments,
 * and nothing of either may become markup. The one link is an anchor the visitor presses, opened in a new
 * tab with `noopener noreferrer`, and only ever `https:`.
 *
 * `doc` is passed in rather than read from the global so the drawing is a test in node with a small fake.
 */

import { t } from "../../../src/i18n/i18n.js";
import { cardText, type Card } from "./cards-model.js";

/** The slice of `Document` a card needs. */
export interface CardDoc {
  createElement(tag: string): HTMLElement;
}

export function renderCard(doc: CardDoc, card: Card): HTMLElement {
  const make = (tag: string, className: string, text?: string): HTMLElement => {
    const node = doc.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const box = make("div", `mini-tcard mini-tcard-${card.kind}${card.done ? " mini-tcard-done" : ""}`);
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", cardText(card));
  box.append(make("div", "mini-tcard-head", card.heading));
  if (card.title) box.append(make("div", "mini-tcard-title", card.title));
  if (card.rows.length) {
    const rows = make("ul", "mini-tcard-rows");
    for (const row of card.rows) {
      const li = make("li", "mini-tcard-row");
      li.append(make("span", "mini-tcard-label", row.label));
      if (row.value) li.append(make("span", "mini-tcard-value", row.value));
      rows.append(li);
    }
    box.append(rows);
  }
  if (card.more) box.append(make("div", "mini-tcard-more", t("+{n} more", { n: card.more })));
  if (card.link && /^https:\/\//.test(card.link.href)) {
    if (card.link.text) box.append(make("p", "mini-tcard-note", card.link.text));
    const a = make("a", "mini-tcard-link", card.link.label);
    a.setAttribute("href", card.link.href);
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener noreferrer");
    box.append(a);
  }
  return box;
}
