/**
 * The live host page, as the embed is allowed to see and touch it.
 *
 * Filling a field is not here either. `page_fill` (`tools/page-fill.ts`, 2026-09-27) is the one tool that
 * writes to the host page, only where the owner turned `tools.fill` on, and it resolves its fields with
 * `find` below and sets them itself, so this interface grew no method that a later tool could reuse to
 * press something. It ends on `highlight`: the person still presses the button.
 *
 * The DOM implementation is ../page/dom-bridge.ts; the tools take the interface, so the whole tool
 * table is exercised in node against a double (see test/embed/tools.test.ts).
 */

import type { AuthState } from "../types.js";

/** One node of the accessibility tree handed to `page_current`, with a ref the tools can resolve. */
export interface AxNode {
  /** `e12` — stable for as long as the page is not reloaded. */
  ref: string;
  role: string;
  name: string;
  /** Heading level, for h1–h6. */
  level?: number;
  /** Same-origin href for links, so the agent can offer to open it. */
  href?: string;
}

export interface CurrentPage {
  url: string;
  title: string;
  tree: AxNode[];
  scroll: { y: number; height: number; percent: number };
  authState: AuthState;
}

export interface PageBridge {
  current(): CurrentPage;
  /**
   * Same-origin navigation only. On a single-page app it happens IN PLACE (`inPlace` below) and the
   * turn goes on; otherwise the page loads, and the panel survives it via sessionStorage and resumes
   * the turn there (`panel/resume.ts`). Async because telling the two apart means watching the page.
   */
  open(url: string): Promise<{ ok: boolean; message: string }>;
  /**
   * THE IN-APP ATTEMPT, lent by `m/chat.js` (`chat/in-place.ts`) on the panel's first open: push the URL,
   * tell the site's router, and answer whether the page visibly changed. `true` moved in place; `false`
   * pushed an entry and nothing drew, so `open` reloads with `location.replace` (Back stays single);
   * `null` pushed nothing. Absent before the module lands, and then `open` is a plain `location.assign`.
   */
  inPlace?(href: string): Promise<boolean | null>;
  /** Scrolls a `ref` or CSS selector into view. Nothing is drawn. */
  scrollTo(target: string): boolean;
  /** Scrolls into view AND outlines, with an optional callout. Cleared on the next message or click. */
  highlight(target: string, note?: string): boolean;
  /**
   * THE RING ALONE, on an element the caller is already holding, and WITHOUT scrolling to it.
   *
   * The pointer of `capabilities.feedback` (2026-09-12) moves the ring dozens of times a second as the
   * mouse crosses a page, so `highlight`'s scroll-into-view would fight the person's own hand; and it
   * has an `Element`, not a selector, because `document.elementFromPoint` answers with one and asking
   * this file to build a selector so that it could look the same element up again would be two
   * chances to disagree about which element is under the pointer.
   *
   * It is still only a ring in the embed's own layer — nothing about the host page's DOM is written
   *. `null` clears it, and `flash` ends the ring on one blink, which is what a sent bubble
   * leaves behind.
   */
  ring(el: Element | null, opts?: { flash?: boolean }): void;
  /**
   * A `ref` or CSS selector as the element, or null — the one resolver, lent to the chat module's page
   * guide (`chat/guide.ts`) so a ref from `page_current` means the same element there as here. Optional:
   * the node doubles in the tests have no document.
   */
  find?(target: string): Element | null;
  /** What an element is, what it does per its label/aria, and where it sits. */
  describe(target: string): string | null;
  clearHighlights(): void;
}
