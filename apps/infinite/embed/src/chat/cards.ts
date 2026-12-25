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

/** `open` shows an item's page (no id: the whole list). Absent, or null for a row it does not know: only words. */
export function renderCard(doc: CardDoc, card: Card, open?: (id?: string) => (() => void) | null): HTMLElement {
  const make = (tag: string, className: string, text?: string): HTMLElement => {
    const node = doc.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const box = make("div", `mini-tcard mini-tcard-${card.kind}${card.done ? " mini-tcard-done" : ""}`);
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", cardText(card));
  if (card.heading) box.append(make("div", "mini-tcard-head", card.heading));
  if (card.title) box.append(make("div", "mini-tcard-title", card.title));
  if (card.rows.length) {
    const rows = make("ul", "mini-tcard-rows");
    const pictures = card.rows.some((r) => r.photo);
    for (const row of card.rows) {
      if (card.kind === "items") {
        rows.append(itemRow(make, row, pictures, (row.id && open?.(row.id)) || null));
        continue;
      }
      const li = make("li", "mini-tcard-row");
      li.append(make("span", "mini-tcard-label", row.label));
      if (row.value) li.append(make("span", "mini-tcard-value", row.value));
      rows.append(li);
    }
    box.append(rows);
  }
  if (card.more) {
    const whole = card.kind === "items" ? open?.() : null;
    const more = make(whole ? "button" : "div", "mini-tcard-more", t("+{n} more", { n: card.more }));
    if (whole) {
      more.setAttribute("type", "button");
      more.addEventListener("click", whole);
    }
    box.append(more);
  }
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

/**
 * ONE ITEM OF THE PRICE LIST: its picture, name, price and a line about it, the whole row one button when it can be
 * opened. A picture that does not load leaves the row without it, never a broken frame.
 */
function itemRow(make: (tag: string, className: string, text?: string) => HTMLElement, row: Card["rows"][number], pictures: boolean, open: (() => void) | null): HTMLElement {
  const li = make("li", "mini-titem");
  const hit = make(open ? "button" : "div", "mini-titem-hit");
  if (open) {
    hit.setAttribute("type", "button");
    hit.setAttribute("aria-haspopup", "dialog");
    hit.addEventListener("click", open);
  }
  if (pictures) {
    const frame = make("span", "mini-titem-pic");
    if (row.photo) {
      const img = make("img", "") as HTMLImageElement;
      img.setAttribute("alt", "");
      img.setAttribute("decoding", "async");
      img.addEventListener("load", () => img.setAttribute("data-on", ""));
      img.addEventListener("error", () => img.remove());
      img.setAttribute("src", row.photo);
      frame.append(img);
    }
    hit.append(frame);
  }
  const words = make("span", "mini-titem-words");
  words.append(make("span", "mini-tcard-label", row.label));
  if (row.text) words.append(make("span", "mini-titem-text", row.text));
  words.setAttribute("dir", "auto");
  hit.append(words);
  if (row.value) hit.append(make("span", "mini-tcard-value", row.value));
  if (open) {
    const arrow = make("span", "mini-titem-go");
    arrow.setAttribute("aria-hidden", "true");
    hit.append(arrow);
  }
  li.append(hit);
  return li;
}
