/**
 * READING AN ELEMENT — the half of `feedback/element.ts` that the CORE is allowed to have.
 *
 * `feedback/element.ts` is `m/feedback.js` and must stay there: the selector chain, the 1024-character
 * clip and the six role WORDS are for a feature that is off by default (`capabilities.feedback`), and
 * `test/embed/bundle-budget.test.ts` refuses the loader a path to any of it.
 *
 * The journey buffer (2026-09-12) needs two of those functions and neither of the expensive ones. A
 * `click` entry is "what kind of thing, and what did it say" — `roleOf` and `labelOf` — and it is
 * recorded at level 0, in `e.js`, on every site that turned journeys on. Copying forty lines into a
 * second file would be two answers to "is a `<summary>` a button?"; so the two pure readers moved HERE
 * and BOTH sides import them. `element.ts` re-exports them, so every existing caller and every existing
 * test still reads them where they always did.
 *
 * WHAT STAYED BEHIND, and why this file is the cheap half: no `cssPathFor` (a uniqueness test per
 * ancestor, six levels deep), no `clipDescriptor` (three `JSON.stringify` passes), no `roleWord` (six
 * translated keys). Those belong to a descriptor that travels on the wire; this file answers a question
 * about an element that is in front of the visitor right now.
 *
 * EVERY FUNCTION IS PURE and reads an element through `ElementLike`, which a plain object satisfies —
 * which is the only reason any of it is testable in a suite that runs in node.
 */

/**
 * THE LITTLE OF AN ELEMENT THESE READERS TOUCH.
 *
 */
export interface ElementLike {
  tagName: string;
  getAttribute(name: string): string | null;
  readonly parentElement: ElementLike | null;
  /** The element children of this node, in document order — what the nth-of-type chain counts. */
  readonly children: ArrayLike<ElementLike>;
  readonly textContent: string | null;
}

/**
 * The six roles a visitor is offered, and there are deliberately only six.
 *
 * This is not the accessibility tree's vocabulary (`page_current` has that one, with every ARIA role a
 * page declares). It is the answer to "what did you click on", and a person recognises a button, a
 * link, a heading, a picture, a field, or some words — nothing finer helps them and nothing finer
 * translates well into thirty-two languages.
 */
export type ElementRole = "button" | "link" | "heading" | "image" | "input" | "text";

export const ELEMENT_ROLES: readonly ElementRole[] = ["button", "link", "heading", "image", "input", "text"];

/** The visible words a descriptor keeps. The ask's number, written once. */
export const TEXT_MAX = 120;

/** The ARIA roles that mean one of the six, for a page that declared one. */
const ROLE_ALIASES: Record<string, ElementRole> = {
  button: "button",
  link: "link",
  heading: "heading",
  img: "image",
  image: "image",
  textbox: "input",
  searchbox: "input",
  combobox: "input",
  checkbox: "input",
  radio: "input",
  switch: "input",
  slider: "input",
  spinbutton: "input",
  menuitem: "button",
  tab: "button",
  option: "button",
};

export const tagOf = (el: ElementLike): string => el.tagName.toLowerCase();

/**
 * WHICH OF THE SIX. An explicit `role` wins where it names one of them — a page that says
 * `role="button"` on a `<div>` has told the truth about what it is, and pointing at it as "text" would
 * be this file disbelieving the page. Otherwise the tag decides, and anything with no better answer is
 * `text`, which is what a paragraph, a table cell and a `<div>` all honestly are.
 */
export function roleOf(el: ElementLike): ElementRole {
  const explicit = el.getAttribute("role")?.trim().toLowerCase();
  if (explicit && ROLE_ALIASES[explicit]) return ROLE_ALIASES[explicit];
  const tag = tagOf(el);
  if (tag === "button" || tag === "summary") return "button";
  if (tag === "a") return el.getAttribute("href") === null ? "text" : "link";
  if (/^h[1-6]$/.test(tag)) return "heading";
  if (tag === "img" || tag === "svg" || tag === "picture" || tag === "video") return "image";
  if (tag === "input") {
    const type = (el.getAttribute("type") ?? "text").toLowerCase();
    return type === "submit" || type === "button" || type === "reset" ? "button" : "input";
  }
  if (tag === "select" || tag === "textarea" || tag === "label") return "input";
  return "text";
}

/**
 * THE WORDS, in the order a person would name the thing by.
 *
 * `aria-label` first, because a page that wrote one wrote it for exactly this question; then the
 * visible text; then the three attributes that carry the words of something with no text of its own —
 * an image's `alt`, a field's `placeholder`, an icon button's `title`. A submit input's `value` is its
 * label and is read last.
 *
 * Runs of whitespace collapse, and the result is cut at `TEXT_MAX` — a descriptor is a record, not a
 * copy of the page, and a `<section>` somebody pointed at holds the whole page's text.
 */
export function labelOf(el: ElementLike): string {
  const attr = (name: string): string => (el.getAttribute(name) ?? "").replace(/\s+/g, " ").trim();
  const aria = attr("aria-label");
  if (aria) return aria.slice(0, TEXT_MAX);
  const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
  if (text) return text.slice(0, TEXT_MAX);
  for (const name of ["alt", "placeholder", "title", "value"]) {
    const found = attr(name);
    if (found) return found.slice(0, TEXT_MAX);
  }
  return "";
}
