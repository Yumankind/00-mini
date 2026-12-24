/**
 * The browser half of the PageBridge: reading the host page and pointing at things in it.
 *
 */

import type { AuthState } from "../types.js";
import type { AxNode, CurrentPage, PageBridge } from "./bridge.js";

/** Roles worth putting in the tree: what a person can read as structure or operate as a control. */
const AX_SELECTOR =
  "h1,h2,h3,h4,h5,h6,a[href],button,[role=button],input:not([type=hidden]),select,textarea,summary," +
  "[role=link],[role=menuitem],[role=tab],[role=search],nav,main,form,label";

/**
 *   · A field's VALUE: a field is named by its label, aria-label, placeholder or title and never by what is
 *     typed in it, so a password box is "the password field" and nothing more.
 *   · A container's WHOLE TEXT: `main`, `nav` and `form` are named by their aria-label alone, never by the
 *     first sentences inside them (which is where a customer's message or an address would be).
 *   · Anything inside `[data-infinite-private]`: the host marks a region, and it is not in the snapshot,
 *     not described and not named. The Overblast console marks its customer-data pages this way.
 *   · Anything shaped like a key or a token, wherever it appears: masked to `•••`.
 */
const PRIVATE = "[data-infinite-private]";
const SECRET = /\b(?:sk|pk|rk|whsec|ob_live|ob_test|ghp|gho|xox[abp]|AIza)[A-Za-z0-9_-]{10,}|\b[A-Za-z0-9+/_-]{32,}/g;
const masked = (s: string): string => s.replace(SECRET, "•••");

export interface DomBridgeOptions {
  origin: string;
  authState: () => AuthState;
  /**
   * Called before a REAL navigation (never an in-place one) so the panel can park its transcript and,
   * mid-turn, leave the resume note the next page carries the turn on from.
   */
  beforeOpen?: (url: string) => void;
}

export function createDomBridge(opts: DomBridgeOptions): PageBridge {
  const refs = new Map<string, Element>();
  let counter = 0;
  let layer: HTMLElement | null = null;

  const ensureLayer = (): HTMLElement => {
    if (layer?.isConnected) return layer;
    layer = document.createElement("div");
    layer.setAttribute("data-infinite-agent", "highlight");
    Object.assign(layer.style, {
      position: "fixed",
      inset: "0",
      pointerEvents: "none",
      zIndex: "2147483645",
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.appendChild(layer);
    return layer;
  };

  const resolve = (target: string): Element | null => {
    if (refs.has(target)) return refs.get(target) ?? null;
    try {
      return document.querySelector(target);
    } catch {
      return null;
    }
  };

  const name = (el: Element): string => {
    const aria = el.getAttribute("aria-label")?.trim();
    // Fields and the big containers are never named by their contents (see PRIVATE above). A field IS named
    // by its <label>, which is how most forms say what a field is for, and what page_fill needs a ref by.
    const field = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
    const own = field || /^(MAIN|NAV|FORM)$/.test(el.tagName) ? "" : (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    const label = field ? ((el as HTMLInputElement).labels?.[0]?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 120) : "";
    return masked(aria || own || label || el.getAttribute("placeholder")?.trim() || el.getAttribute("title")?.trim() || "");
  };

  /** Put a ring's rectangle where the element's is. The layer is fixed, so a viewport box IS the spot. */
  const placeRing = (node: HTMLElement, el: Element): void => {
    const box = el.getBoundingClientRect();
    Object.assign(node.style, {
      left: `${box.left - 4}px`,
      top: `${box.top - 4}px`,
      width: `${box.width + 8}px`,
      height: `${box.height + 8}px`,
    });
  };

  /**
   * THE RING — one node, re-measured, never rebuilt, and the only one there is (2026-09-27).
   *
   * The pointer of `capabilities.feedback` moves it dozens of times a second as a mouse crosses a page,
   * and the plain `highlight` below puts it on one element: one element that is moved, one pair of
   * listeners registered on the first call of a session so the ring keeps up with a page the visitor
   * scrolls, and a `flash` that ends a feedback round on one blink. Before the chat module's guide took
   * the agent's highlights over, `highlight` built a ring per call with a callout and a forty-frame
   * settle loop; that was the guide's job done twice.
   */
  let hoverRing: HTMLElement | null = null;
  let hoverEl: Element | null = null;
  let hoverFollowing = false;
  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  const followHover = (): void => {
    if (hoverRing?.isConnected && hoverEl) placeRing(hoverRing, hoverEl);
  };

  const ring = (el: Element | null, opts?: { flash?: boolean }): void => {
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = undefined;
    if (!el) {
      hoverEl = null;
      hoverRing?.remove();
      return;
    }
    const host = ensureLayer();
    if (!hoverRing?.isConnected) {
      hoverRing = document.createElement("div");
      Object.assign(hoverRing.style, {
        position: "absolute",
        border: "2px solid #ffbb22",
        borderRadius: "8px",
        boxShadow: "0 0 0 9999px rgba(0,0,0,.18)",
        transition: "opacity .2s",
      } satisfies Partial<CSSStyleDeclaration>);
      host.appendChild(hoverRing);
    }
    hoverEl = el;
    placeRing(hoverRing, el);
    if (!hoverFollowing) {
      hoverFollowing = true;
      // Registered once and left: `ring(null)` takes the node away, and a pair of listeners that
      // measure nothing costs less than adding and removing them on every mouse move.
      window.addEventListener("scroll", followHover, { passive: true, capture: true });
      window.addEventListener("resize", followHover, { passive: true });
    }
    if (opts?.flash) {
      const node = hoverRing;
      // One blink, on the element the visitor just sent feedback about — the ring's own 200 ms
      // opacity transition is what makes it a blink rather than a disappearance.
      flashTimer = setTimeout(() => {
        node.style.opacity = "0";
        flashTimer = setTimeout(() => {
          if (hoverRing === node) {
            hoverEl = null;
            node.remove();
            node.style.opacity = "";
          }
        }, 240);
      }, 260);
    }
  };

  const role = (el: Element): string => {
    const explicit = el.getAttribute("role");
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    if (/^h[1-6]$/.test(tag)) return "heading";
    if (tag === "a") return "link";
    if (tag === "input") {
      const type = el.getAttribute("type") ?? "text";
      return type === "submit" ? "button" : type === "checkbox" || type === "radio" ? type : "textbox";
    }
    return tag;
  };

  const bridge: PageBridge = {
    find: resolve,
    current(): CurrentPage {
      refs.clear();
      counter = 0;
      const tree: AxNode[] = [];
      for (const el of document.querySelectorAll(AX_SELECTOR)) {
        // The embed's own shadow host is not part of the page it is describing, and a private region
        // is not part of what it may read.
        if (el.closest(`[data-infinite-agent],${PRIVATE}`)) continue;
        const label = name(el);
        const r = role(el);
        if (!label && r !== "form" && r !== "nav" && r !== "main") continue;
        const ref = `e${++counter}`;
        refs.set(ref, el);
        const node: AxNode = { ref, role: r, name: label };
        if (r === "heading") node.level = Number(el.tagName.slice(1)) || undefined;
        const href = el.getAttribute("href");
        if (href) {
          try {
            const abs = new URL(href, location.href);
            if (abs.origin === opts.origin) node.href = abs.pathname + abs.search;
          } catch {
            /* not a URL we can offer */
          }
        }
        tree.push(node);
        if (tree.length >= 200) break;
      }
      const height = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      return {
        url: location.href,
        title: document.title,
        tree,
        scroll: {
          y: Math.round(window.scrollY),
          height: document.documentElement.scrollHeight,
          percent: Math.round((window.scrollY / height) * 100),
        },
        authState: opts.authState(),
      };
    },

    async open(url: string): Promise<{ ok: boolean; message: string }> {
      let abs: URL;
      try {
        abs = new URL(url, location.href);
      } catch {
        return { ok: false, message: `${url} is not a URL` };
      }
      // Same origin only. This is the one place the embed changes what the visitor is looking at,
      // and it may only ever move them within the site the snippet is on. Checked BEFORE the in-app
      // attempt, so a pushState is never even tried for another origin.
      if (abs.origin !== opts.origin) return { ok: false, message: `${abs.origin} is not this site` };
      const href = abs.toString();
      // The spotlight belongs to the page it was drawn on: gone before the page changes under it.
      bridge.clearHighlights();
      // A single-page app moves without a load, and the turn goes on (`inPlace`, from `m/chat.js`).
      const moved = await bridge.inPlace?.(href);
      if (moved) {
        // The old page's refs name elements that are gone; `page_current` hands out new ones.
        refs.clear();
        return { ok: true, message: `opened ${abs.pathname} in place; call page_current to read it` };
      }
      opts.beforeOpen?.(href);
      // `false` means the attempt already pushed this URL: replacing that entry keeps Back at one step.
      location[moved === false ? "replace" : "assign"](href);
      return { ok: true, message: `opening ${abs.pathname}` };
    },

    scrollTo(target: string): boolean {
      const el = resolve(target);
      if (!el) return false;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      return true;
    },

    /**
     * THE PLAIN OUTLINE: scrolled to, and the pointer's one ring on it, following the page as it moves.
     *
     * Since 2026-09-27 this is the version BEFORE `m/chat.js` lands — the chat module replaces this method
     * with its page guide (a face and a cursor that fly to the element, the spotlight, the note in a
     * bubble; `chat/guide.ts`) on the panel's first open, which is before any turn can ask for one. What
     * stays here is what a journey rule's `then.highlight` needs on a panel nobody opened: the ring,
     * re-measured on scroll and resize by the pointer's own listeners (`ring` below), and no callout —
     * the note is the guide's bubble now, and a second, older bubble is ~300 bytes of `e.js` for the
     * few hundred milliseconds before the module is there.
     */
    highlight(target: string): boolean {
      const el = resolve(target);
      if (!el) return false;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      ring(el);
      return true;
    },

    describe(target: string): string | null {
      const el = resolve(target);
      if (!el || el.closest(PRIVATE)) return null;
      const r = role(el);
      const label = name(el) || "(no accessible name)";
      const where: string[] = [];
      for (let p = el.parentElement, hops = 0; p && hops < 6; p = p.parentElement, hops++) {
        const tag = p.tagName.toLowerCase();
        if (["nav", "header", "footer", "main", "aside", "form", "section"].includes(tag)) {
          where.push(p.getAttribute("aria-label") ? `${tag} "${p.getAttribute("aria-label")}"` : tag);
        }
      }
      const href = el.getAttribute("href");
      const disabled = el.hasAttribute("disabled") ? ", currently disabled" : "";
      const box = el.getBoundingClientRect();
      const visible = box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < window.innerHeight;
      return [
        `${r} "${label}"${disabled}`,
        href ? `goes to ${href}` : null,
        where.length ? `inside ${where.join(" › ")}` : null,
        visible ? "on screen now" : "off screen; it needs scrolling to",
      ]
        .filter(Boolean)
        .join("; ");
    },

    ring,

    clearHighlights(): void {
      hoverEl = null;
      layer?.replaceChildren();
    },
  };
  return bridge;
}
