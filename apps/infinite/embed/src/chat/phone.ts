/**
 * The sheet itself is CSS in `e.js` (`src/mini/mini-css.ts`, the phone block): fixed, `inset: 0`, 100dvh,
 * the safe-area insets, so the first open does not jump. Three things CSS cannot do are here:
 *
 *   1. THE PAGE BEHIND DOES NOT SCROLL. `overflow: hidden` on the body is not enough on iOS Safari, which
 *      scrolls the document under a fixed layer anyway; the lock that holds there is the body made
 *      `position: fixed` at `top: -scrollY`, and on close the old inline styles back and the page put
 *      exactly where it was — with `scroll-behavior` forced to `auto` for that one call, or a host page
 *      that set `smooth` on its root would visibly glide back from the top.
 *   2. THE KEYBOARD. iOS and Android shrink the VISUAL viewport, not the layout one, so a 100dvh sheet
 *      keeps its composer under the keyboard. `visualViewport` says what is left and where it starts; the
 *      sheet is sized to that on every resize and scroll of it, and the input stays in sight. Only while a
 *      keyboard can be up: Safari's figures can stay at the keyboard's after it has gone (`sheetBox`).
 *   3. ANDROID'S BACK BUTTON closes the sheet rather than leaving the page: one history entry is pushed on
 *      open (the same URL, the page's own state spread into it, so a router that keeps its data in
 *      `history.state` finds it there), and a `popstate` that takes it away closes the panel. Closing with
 *      ✕ takes the entry back off. A page LOADED on that entry (a reload, or back from the next page) does
 *      not push a second one and never goes back from it — the entry before it is another document's, and
 *      going back to it would reload the page — it hands the entry back to the page as a plain one on close.
 *
 * Pure where it can be: `lockStyles` and `sheetBox` are the arithmetic, and `createScrollLock` takes the
 * window it locks, so the lock is a test with a fake one (`test/embed/chat-phone.test.ts`).
 */

/** The width at which the panel is the whole screen — the stylesheet's phone breakpoint, to the pixel. */
export const PHONE_QUERY = "(max-width: 480px)";

export const TOUCH_QUERY = "(pointer: coarse)";

/**
 * Can the finger's drag scroll something between `from` and `stop` (inclusive)? `delta` is how far the
 * content would move down (the finger moving up is positive). A drag nothing inside can take is refused
 * by the caller, which is what stops iOS carrying it to the page, or rubber-banding the whole sheet, at
 * the top and the bottom of the transcript.
 */
export function scrollsFrom(
  from: Element | null,
  stop: Element,
  delta: number,
  overflowY: (el: Element) => string = (el) => getComputedStyle(el).overflowY,
): boolean {
  for (let n: Element | null = from; n; n = n === stop ? null : n.parentElement) {
    const oy = overflowY(n);
    if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight + 1) {
      if (delta > 0 ? n.scrollTop + n.clientHeight < n.scrollHeight - 1 : n.scrollTop > 0) return true;
    }
  }
  return false;
}

type Styles = Record<string, string>;

export interface LockWindow {
  scrollX: number;
  scrollY: number;
  scrollTo(x: number, y: number): void;
  document: { documentElement: { style: CSSStyleDeclaration | Styles }; body: { style: CSSStyleDeclaration | Styles } };
}

const BODY_KEYS = ["position", "top", "left", "right", "width", "overflow"] as const;
const ROOT_KEYS = ["overflow", "scrollBehavior"] as const;

/** What the body wears while locked, at a page scrolled to (x, y). */
export function lockStyles(x: number, y: number): Record<(typeof BODY_KEYS)[number], string> {
  return { position: "fixed", top: `${-y}px`, left: `${-x}px`, right: "0", width: "100%", overflow: "hidden" };
}

export interface ScrollLock {
  lock(): void;
  unlock(): void;
  locked(): boolean;
}

export function createScrollLock(win: LockWindow): ScrollLock {
  let saved: { x: number; y: number; body: Styles; root: Styles } | null = null;
  const read = (style: Styles, keys: readonly string[]): Styles => Object.fromEntries(keys.map((k) => [k, style[k] ?? ""]));
  return {
    lock() {
      if (saved) return;
      const body = win.document.body.style as Styles;
      const root = win.document.documentElement.style as Styles;
      saved = { x: win.scrollX, y: win.scrollY, body: read(body, BODY_KEYS), root: read(root, ROOT_KEYS) };
      Object.assign(body, lockStyles(saved.x, saved.y));
      root.overflow = "hidden";
    },
    unlock() {
      if (!saved) return;
      const was = saved;
      saved = null;
      const body = win.document.body.style as Styles;
      const root = win.document.documentElement.style as Styles;
      Object.assign(body, was.body);
      root.overflow = was.root.overflow ?? "";
      // Back to where the visitor was, at once: a root `scroll-behavior: smooth` would glide there.
      root.scrollBehavior = "auto";
      win.scrollTo(was.x, was.y);
      root.scrollBehavior = was.root.scrollBehavior ?? "";
    },
    locked: () => saved !== null,
  };
}

export interface ViewportLike {
  height: number;
  offsetTop: number;
}

/** A keyboard takes more than this; a hardware keyboard's bar over the page takes less. */
const KEYBOARD_PX = 120;

/**
 * The sheet's box for what the keyboard leaves: its top where the visual viewport starts, its height what is visible.
 *
 * ONLY WHILE A KEYBOARD CAN BE UP (2026-12-25). Safari can go on reporting the keyboard's offset after the keyboard has
 * gone, and says nothing more until the page moves: the sheet then started halfway down the screen with its message box
 * below the glass, and the page's own header stood above it. So the offset counts only when a field in the chat has the
 * focus AND the visible part is a keyboard shorter than the page (`full`), and a small height with no field in use is
 * left to the stylesheet's 100dvh ("" clears the inline value).
 */
export function sheetBox(vv: ViewportLike, full: number, typing: boolean): { top: string; height: string } {
  const small = full - vv.height > KEYBOARD_PX;
  if (small && !typing) return { top: "", height: "" };
  return { top: small ? `${Math.max(0, Math.round(vv.offsetTop))}px` : "", height: `${Math.max(120, Math.round(vv.height))}px` };
}

/** Our history entry's mark. Spread into the page's own state, never instead of it. */
export const ENTRY_KEY = "__00mini";

export function isOurEntry(state: unknown): boolean {
  return !!state && typeof state === "object" && (state as Record<string, unknown>)[ENTRY_KEY] === 1;
}

export interface PhoneSheet {
  opened(): void;
  closed(): void;
  /**
   * Resolves once the history step `closed` took has landed. The browser RESTORES the scroll position
   * of the entry it goes back to, after `popstate`, so anything that scrolls the page just after a close
   * (the guide) waits for this or is undone by it.
   */
  settled(): Promise<void>;
}

/** The three behaviours, wired to a real window and the panel element. */
export function phoneSheet(win: Window, panel: HTMLElement, close: () => void, isOpen: () => boolean): PhoneSheet {
  const lock = createScrollLock(win as unknown as LockWindow);
  const phone = (): boolean => !!win.matchMedia?.(PHONE_QUERY).matches;
  const touch = (): boolean => phone() || !!win.matchMedia?.(TOUCH_QUERY).matches;
  const vv = win.visualViewport;
  /** We pushed the entry the page is on now, in this document. */
  let pushed = false;
  /** The page loaded on an entry an earlier document pushed. */
  let adopted = false;
  let active = false;
  let settling: Promise<void> | null = null;
  const pageState = (): Record<string, unknown> =>
    win.history.state && typeof win.history.state === "object" ? { ...(win.history.state as Record<string, unknown>) } : {};

  const fit = (): void => {
    if (!active || !vv) return;
    // The page's height without the keyboard: iOS shrinks `innerHeight` with it, the root's own height it leaves.
    const full = Math.max(win.document.documentElement.clientHeight, win.innerHeight);
    const field = (panel.getRootNode() as ShadowRoot | Document).activeElement;
    Object.assign(panel.style, sheetBox(vv, full, !!field && panel.contains(field) && /^(INPUT|TEXTAREA|SELECT)$/.test(field.tagName)));
  };
  const unfit = (): void => {
    panel.style.top = "";
    panel.style.height = "";
  };
  vv?.addEventListener("resize", fit);
  vv?.addEventListener("scroll", fit);
  // A field taken up or left: Safari may send no event of its own afterwards. Leaving waits for the keyboard to slide
  // away, so a tap on Send does not move the button out from under the finger.
  panel.addEventListener("focusin", fit);
  panel.addEventListener("focusout", () => setTimeout(fit, 300));
  // The drag guard (see `scrollsFrom`). Mostly-sideways drags are left alone: a row of cards or chips
  // that scrolls across must keep scrolling across.
  let lastX = 0;
  let lastY = 0;
  panel.addEventListener("touchstart", (e) => {
    const t = (e as TouchEvent).touches[0];
    if (t) [lastX, lastY] = [t.clientX, t.clientY];
  }, { passive: true });
  panel.addEventListener("touchmove", (e) => {
    const t = (e as TouchEvent).touches[0];
    if (!t || !lock.locked()) return;
    const dx = lastX - t.clientX;
    const dy = lastY - t.clientY;
    [lastX, lastY] = [t.clientX, t.clientY];
    if (Math.abs(dx) > Math.abs(dy)) return;
    if (e.cancelable && !scrollsFrom(e.target as Element | null, panel, dy)) e.preventDefault();
  }, { passive: false });
  // A phone turned to landscape can cross the breakpoint with the panel open: the lock follows the layout.
  win.addEventListener("resize", () => {
    if (isOpen() && phone() === active) return;
    if (!isOpen() && !active) return;
    if (active) {
      active = false;
      // Out of the sheet but still a touch screen (a phone turned to landscape): the page stays held.
      if (!touch()) lock.unlock();
      unfit();
    } else {
      active = true;
      lock.lock();
      fit();
    }
  });
  win.addEventListener("popstate", (e) => {
    if (!pushed || isOurEntry((e as PopStateEvent).state)) return;
    pushed = false;
    close();
  });
  /* An adopted entry's back button leaves for the previous page, which is what back means there. */

  return {
    opened() {
      if (!touch()) return;
      // A tablet or a landscape phone: the page held, no sheet, no history entry.
      if (!phone()) return void lock.lock();
      active = true;
      // THE ENTRY FIRST, THEN THE LOCK: pushing records the scroll position of the entry being left, and
      // going back restores it — recorded under a locked body, it would be 0 and the ✕ would put the
      // visitor at the top of the page.
      try {
        // A page LOADED on our entry (a reload, or back from the next page) has no entry of its own to
        // push: the one before it belongs to the previous DOCUMENT, and `history.back()` to it would
        // reload the page. It is handed back to the page as a plain entry instead (`closed`).
        if (isOurEntry(win.history.state)) adopted = true;
        else {
          win.history.pushState({ ...pageState(), [ENTRY_KEY]: 1 }, "");
          pushed = true;
        }
      } catch {
        // A sandboxed frame or a page that froze `history`: the ✕ still closes, which is the rule.
      }
      lock.lock();
      fit();
    },
    closed() {
      if (active) {
        active = false;
        unfit();
      }
      lock.unlock();
      try {
        if (pushed) {
          pushed = false;
          if (isOurEntry(win.history.state)) {
            settling = new Promise<void>((resolve) => {
              const done = (): void => {
                win.removeEventListener("popstate", done);
                // One more frame: the restore runs after the event.
                setTimeout(resolve, 30);
              };
              win.addEventListener("popstate", done);
              setTimeout(done, 400);
            });
            win.history.back();
          }
        } else if (adopted) {
          adopted = false;
          if (isOurEntry(win.history.state)) {
            const { [ENTRY_KEY]: _ours, ...rest } = pageState();
            win.history.replaceState(rest, "");
          }
        }
      } catch {
        /* as above */
      }
    },
    settled: () => settling ?? Promise.resolve(),
  };
}
