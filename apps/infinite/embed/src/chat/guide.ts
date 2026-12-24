/**
 * What `page_highlight` (and the no-brain "where is X" path) draws once `m/chat.js` is here: the page
 * scrolls the element into view, a spotlight ring settles on it, and the agent's own face flies there
 * from the panel with a cursor, the note in a bubble beside it. It replaces the bridge's plain ring
 * (`page/dom-bridge.ts`) by wrapping the bridge's methods in place, so every caller gets it and none of
 * them changed.
 *
 */

import { t } from "../../../src/i18n/i18n.js";
import type { FaceHandle } from "../panel/avatar-seam.js";
import { pageBox, pickByText, placeGuide, showableBox, targetWords, type TextCandidate } from "./guide-model.js";

export interface GuideDeps {
  wrap: HTMLElement;
  panel: HTMLElement;
  win: Window;
  /** A `ref` or selector through the bridge's own resolver. */
  find: (target: string) => Element | null;
  face: (host: HTMLElement) => FaceHandle;
  isOpen: () => boolean;
  setOpen: (next: boolean) => void;
  phone: () => boolean;
  /** The phone sheet's history step, landed (`phone.ts::settled`): the page is scrolled after it. */
  settled: () => Promise<void>;
}

export interface Guide {
  /** The element a target means and may be shown, or null. */
  resolve(target: string): Element | null;
  show(el: Element, note?: string): void;
  hide(): void;
  reduced(): boolean;
}

/** What text search reads, and how much each kind of element counts. */
const TEXT_SELECTOR =
  "a,button,summary,[role=button],[role=link],[role=tab],[role=menuitem],input[type=submit],input[type=button]," +
  "h1,h2,h3,h4,h5,h6,[role=heading],label,legend,th,dt,figcaption,li,p,img[alt],[aria-label]";
const CONTROL = /^(a|button|summary|input)$/;
const HEADING = /^(h[1-6]|label|legend|th|dt)$/;

function readable(el: Element): string {
  const own = el.getAttribute("aria-label") || el.getAttribute("alt") || (el as HTMLInputElement).value || "";
  return (own.trim() || (el.textContent ?? "")).replace(/\s+/g, " ").trim().slice(0, 240);
}

function weightOf(el: Element): number {
  const tag = el.tagName.toLowerCase();
  const role = el.getAttribute("role") ?? "";
  if (CONTROL.test(tag) || /^(button|link|tab|menuitem)$/.test(role)) return 2;
  if (HEADING.test(tag) || role === "heading") return 1.5;
  return 1;
}

const CURSOR_SVG =
  '<svg viewBox="0 0 22 22" width="26" height="26" aria-hidden="true"><path d="M3 2.6 L19.6 9.3 L11.9 11.9 L9.3 19.6 Z" fill="currentColor" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';

/** How long the flight takes (`.mini-guide-pal[data-flying]`); the tap lands when it ends. */
const FLIGHT_MS = 560;

export function createGuide(deps: GuideDeps): Guide {
  const { win } = deps;
  const doc = win.document;
  const reduced = (): boolean => !!win.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  const mk = (className: string, tag = "div"): HTMLElement => {
    const node = doc.createElement(tag);
    node.className = className;
    return node;
  };
  const ring = mk("mini-guide-ring");
  const pal = mk("mini-guide-pal");
  const cursor = mk("mini-guide-cursor");
  cursor.innerHTML = CURSOR_SVG;
  // The ripple the tap leaves at the tip on arrival.
  cursor.append(mk("mini-guide-tap", "span"));
  const card = mk("mini-guide-card");
  const faceHost = mk("mini-guide-face");
  const say = mk("mini-guide-say");
  say.setAttribute("role", "status");
  const words = mk("mini-guide-words", "span");
  const back = mk("mini-guide-back", "button") as HTMLButtonElement;
  back.type = "button";
  const shut = mk("mini-guide-x", "button") as HTMLButtonElement;
  shut.type = "button";
  shut.innerHTML =
    '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5 L8.5 8.5 M8.5 1.5 L1.5 8.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/></svg>';
  say.append(words, back);
  card.append(faceHost, say, shut);
  pal.append(cursor, card);
  ring.hidden = pal.hidden = true;
  deps.wrap.append(ring, pal);
  let face: FaceHandle | null = null;

  let target: Element | null = null;
  let stepped = false;
  let landing: ReturnType<typeof setTimeout> | undefined;
  let followUntil = 0;
  let frame = 0;

  const place = (): void => {
    if (!target) return;
    if (!target.isConnected) return hide();
    const box = target.getBoundingClientRect();
    Object.assign(ring.style, {
      left: `${box.left - 6}px`,
      top: `${box.top - 6}px`,
      width: `${box.width + 12}px`,
      height: `${box.height + 12}px`,
    });
    const at = placeGuide(box, { width: win.innerWidth, height: win.innerHeight });
    pal.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
    pal.toggleAttribute("data-flip-x", at.flipX);
    pal.toggleAttribute("data-flip-y", at.flipY);
  };
  const follow = (): void => place();
  const tick = (): void => {
    place();
    frame = Date.now() < followUntil && target ? win.requestAnimationFrame(tick) : 0;
  };
  /**
   * Measure now and every frame for a second: a smooth scroll takes a few hundred milliseconds and fires
   * no event at its end, so the guide is re-measured through it, then on scroll and resize only.
   */
  const kick = (): void => {
    followUntil = Date.now() + 1100;
    if (frame) win.cancelAnimationFrame(frame);
    tick();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape") hide();
  };

  function hide(): void {
    if (!target && ring.hidden) return;
    target = null;
    ring.hidden = pal.hidden = true;
    pal.removeAttribute("data-flying");
    pal.removeAttribute("data-arrived");
    if (landing !== undefined) clearTimeout(landing);
    landing = undefined;
    if (frame) win.cancelAnimationFrame(frame);
    frame = 0;
    win.removeEventListener("scroll", follow, true);
    win.removeEventListener("resize", follow);
    win.removeEventListener("keydown", onKey, true);
  }

  shut.addEventListener("click", hide);
  back.addEventListener("click", () => {
    hide();
    deps.setOpen(true);
  });

  const resolve = (raw: string): Element | null => {
    const wanted = raw.trim();
    if (!wanted) return null;
    let el = deps.find(wanted);
    if (!el) {
      const words = targetWords(wanted);
      if (words) {
        const els: Element[] = [];
        const cands: TextCandidate[] = [];
        for (const node of doc.querySelectorAll(TEXT_SELECTOR)) {
          if (els.length >= 3000) break;
          if (node.closest("[data-infinite-agent]")) continue;
          const text = readable(node);
          if (!text) continue;
          els.push(node);
          cands.push({ text, weight: weightOf(node) });
        }
        // The best match that can actually be shown: a hidden duplicate (a mobile menu's copy of a
        // desktop link) must not win over the one on screen.
        while (cands.length) {
          const i = pickByText(words, cands);
          if (i < 0) break;
          if (showable(els[i]!)) return els[i]!;
          els.splice(i, 1);
          cands.splice(i, 1);
        }
        return null;
      }
    }
    return el && showable(el) ? el : null;
  };

  function showable(el: Element): boolean {
    if (el.closest("[data-infinite-agent],[hidden],[inert]")) return false;
    const check = (el as Element & { checkVisibility?: (o: object) => boolean }).checkVisibility;
    if (check && !check.call(el, { opacityProperty: true, visibilityProperty: true })) return false;
    const root = doc.documentElement;
    const page = pageBox(
      { x: win.scrollX, y: win.scrollY },
      { width: Math.max(root.scrollWidth, win.innerWidth), height: Math.max(root.scrollHeight, win.innerHeight) },
      doc.body.getBoundingClientRect(),
    );
    return showableBox(el.getBoundingClientRect(), page);
  }

  const show = (el: Element, note?: string): void => {
    hide();
    // A phone's sheet is the whole screen: step aside so the page can be seen, and offer the way back.
    stepped = deps.phone() && deps.isOpen();
    if (stepped) {
      deps.setOpen(false);
      // After the sheet's history step has landed, or the browser's own scroll restore undoes the scroll.
      void deps.settled().then(() => {
        if (target !== el) return;
        el.scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "center", inline: "nearest" });
        kick();
      });
    }
    const still = reduced();
    if (!stepped) el.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "center", inline: "nearest" });

    face ??= deps.face(faceHost);
    face.setMood({ expression: "attentif", motion: "idle" });
    // A PIXEL FACE sits on a light rounded square a couple of pixels larger than its own dark plate, so
    // it stands out on a dark page as well as a light one; the other faces keep their round frame. Read
    // off what was drawn (the pixel face is an SVG of rects), so the panel needs to say nothing new.
    faceHost.toggleAttribute("data-pixel", !!faceHost.querySelector(":scope > svg > rect"));
    words.textContent = (note ?? "").slice(0, 160);
    words.hidden = !note;
    back.textContent = t("Back to chat");
    back.hidden = !stepped;
    shut.setAttribute("aria-label", t("Close"));
    say.hidden = !note && !stepped;

    // FROM THE PANEL'S FACE (or the launcher, when it is shut) to the element: the start is set with no
    // transition, one frame is let go by, and then the transition carries it.
    const from = (deps.isOpen() ? deps.panel : deps.wrap).getBoundingClientRect();
    pal.removeAttribute("data-flying");
    pal.style.transform = `translate(${Math.round(from.left + 24)}px, ${Math.round(from.top + 24)}px)`;
    ring.hidden = pal.hidden = false;
    target = el;
    win.addEventListener("scroll", follow, { passive: true, capture: true });
    win.addEventListener("resize", follow, { passive: true });
    win.addEventListener("keydown", onKey, true);
    const go = (): void => {
      if (target !== el) return;
      if (!still) pal.setAttribute("data-flying", "");
      kick();
      // The landing: the cursor taps, the ripple spreads, the bubble opens (all CSS, keyed on this).
      landing = setTimeout(() => {
        if (target === el) pal.setAttribute("data-arrived", "");
      }, still ? 0 : FLIGHT_MS);
    };
    if (still) go();
    else win.requestAnimationFrame(() => win.requestAnimationFrame(go));
  };

  return { resolve, show, hide, reduced };
}
