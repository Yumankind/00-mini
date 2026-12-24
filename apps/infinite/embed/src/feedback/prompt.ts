/**
 * ONE LINE OF PROMPT, AND THE ONLY PART OF THE FEEDBACK FEATURE THAT IS IN `e.js`.
 *
 * `feedback/element.ts` builds the record and `feedback/pick.ts` runs the screens, and both of them are
 * `m/feedback.js` — a site whose owner never turned the pointer on must not download either. But the
 * loader's `systemContext()` is in the core and has to be able to SAY what was pointed at, because the
 * descriptor reaches it as data from the panel and the prompt is built there on every turn.
 *
 * So this is the one function that crosses the line, and it is fourteen bytes of it: a type-only import
 * (erased before a byte is emitted) and a template. `test/embed/bundle-budget.test.ts` allows this file
 * from the loader and refuses `element.ts` and `pick.ts`, which is the split written down as a test.
 *
 * ENGLISH AND UNKEYED, like every other line of `systemContext()`: it is what the model reads, not what
 * a person reads. `answerLanguageLine()` is what tells it to answer in the visitor's language.
 */

import type { ElementDescriptor } from "./element.js";

/**
 * What the model is told, so that "is this in stock?" typed straight after a pointer press is a question
 * it can answer.
 *
 * It names the SELECTOR because `page_highlight` takes one: the agent can put the ring back on the very
 * thing the visitor clicked without being told how, which is the answer to "where?" for free. And it
 * names the rectangle and the scroll position, because "the button at the bottom of the page" is a thing
 * a model can only say if somebody told it where the button was.
 *
 * `null` is the empty string, which `systemContext`'s own `.filter(Boolean)` drops.
 */
export function pointedAtLine(descriptor: ElementDescriptor | null): string {
  if (!descriptor) return "";
  const words = descriptor.text ? ` "${descriptor.text}"` : "";
  return [
    `The visitor has just pointed at a ${descriptor.role}${words} on the page`,
    `(selector: ${descriptor.selector}; <${descriptor.tag}>; at ${descriptor.rect.x},${descriptor.rect.y}`,
    `in a ${descriptor.viewport.w}×${descriptor.viewport.h} viewport, page scrolled ${descriptor.scrollY}px).`,
    "Their message is about that element. page_highlight with that selector points at it again.",
  ].join(" ");
}
