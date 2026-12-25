/**
 * `m/chat.js`, MOUNTED: the four extras wired to the panel that fetched them (`panel/chat-seam.ts`).
 *
 *   · the tool's HUMAN LINE in the waiting bubble (`labels.ts`), and "Thinking…" again between tools;
 *   · a CARD above the answer for a tool result it knows the shape of (`cards-model.ts`, `cards.ts`);
 *   · the PAGE GUIDE in place of the bridge's plain ring (`guide.ts`);
 *   · `page_open` IN PLACE on a single-page app, so the turn outlives the navigation (`in-place.ts`);
 *   · the PHONE SHEET's scroll lock, keyboard fit and back button (`phone.ts`);
 *   · on our own sites, the "add a chat like this" banner (`promo.ts`);
 *   · and the transcript kept at its end while a card or a picture grows it after the fact.
 */

import type { AgentEvent } from "@00/agent-runtime";
import { applyTranslations, currentLanguage, t } from "../../../src/i18n/i18n.js";
import type { ChatHandle, ChatHost } from "../panel/chat-seam.js";
import { cardFor, type Card } from "./cards-model.js";
import { renderCard } from "./cards.js";
import { bindConnection } from "./connection-view.js";
import { copyButtons, siteLinks } from "./copy.js";
import { CHAT_CSS } from "./css.js";
import { LOOKED_AWAY_MS, bringIn, feel, isDone } from "./feel.js";
import { createGuide } from "./guide.js";
import { navigateInPlace, type InPlaceWindow } from "./in-place.js";
import { toolLine } from "./labels.js";
import { PHONE_QUERY, phoneSheet } from "./phone.js";
import { mountPromo } from "./promo.js";
import { renderMarkdownPlain } from "../../../src/lib/markdown-lite.js";

export function mountChat(host: ChatHost): ChatHandle {
  const win = window;
  const doc = win.document;
  const root = host.wrap.getRootNode() as ShadowRoot | Document;
  const style = doc.createElement("style");
  style.textContent = CHAT_CSS;
  (root instanceof ShadowRoot ? root : doc.head).append(style);

  /** The panel's language, read at the moment a line is drawn (it may land after this module did). */
  const speak = (): void => {
    const code = host.language();
    if (code !== currentLanguage()) applyTranslations(host.translations(), code);
  };
  speak();
  // The answers' renderer: every row the panel drew as text until now, and every one after (`ChatHost.markdown`).
  host.markdown?.(renderMarkdownPlain);

  // Its code blocks come with a Copy button, which only the app had ever wired (`copy.ts`).
  copyButtons(host.body, win, () => {
    speak();
    return t("Copy");
  });

  const phone = (): boolean => !!win.matchMedia?.(PHONE_QUERY).matches;
  const sheet = phoneSheet(win, host.panel, () => host.setOpen(false), host.isOpen);

  // ── the guide, in place of the plain ring ──────────────────────────────────────────────────
  const page = host.page;
  const plainClear = page.clearHighlights.bind(page);
  const guide = createGuide({
    wrap: host.wrap,
    panel: host.panel,
    win,
    find: (target) => page.find?.(target) ?? null,
    face: host.face,
    isOpen: host.isOpen,
    setOpen: host.setOpen,
    phone,
    settled: () => sheet.settled(),
  });
  page.highlight = (target: string, note?: string): boolean => {
    speak();
    const el = guide.resolve(target);
    if (!el) return false;
    plainClear();
    guide.show(el, note);
    return true;
  };
  page.scrollTo = (target: string): boolean => {
    const el = guide.resolve(target);
    if (!el) return false;
    el.scrollIntoView({ behavior: guide.reduced() ? "auto" : "smooth", block: "center" });
    return true;
  };
  page.clearHighlights = (): void => {
    guide.hide();
    plainClear();
  };
  // ── `page_open` on a single-page app: no load, and the turn goes on (`in-place.ts`) ────────────
  page.inPlace = (href: string) => navigateInPlace(win as unknown as InPlaceWindow, href);

  siteLinks(host.body, win, (href) => page.open(href), phone);

  // ── the transcript grows after the fact (a card, a picture, a font): stay at the end ─────────
  if (typeof ResizeObserver === "function") {
    const grow = new ResizeObserver(() => host.down());
    for (const row of host.body.children) grow.observe(row);
    new MutationObserver((changes) => {
      for (const change of changes) for (const node of change.addedNodes) if (node instanceof Element) grow.observe(node);
    }).observe(host.body, { childList: true });
  }

  // ── what is said now comes in, what is put back is simply there (`feel.ts`) ────────────────
  new MutationObserver((changes) => bringIn(changes.flatMap((c) => [...c.addedNodes]), host.isOpen())).observe(host.body, { childList: true });

  // ── on our own sites only: "Add a chat like this to your website", before the starters ──────
  mountPromo({ doc, win, body: host.body });
  // …and only on a panel with no conversation in it: history drawn after the banner (the door answered late)
  // takes it away in the same task as the rows go in, so the visitor never sees it pushed down (2026-10-15).
  new MutationObserver((changes) => {
    if (changes.some((c) => [...c.addedNodes].some((n) => n instanceof Element && n.hasAttribute("data-history")))) {
      host.body.querySelector(".mini-promo")?.remove();
    }
  }).observe(host.body, { childList: true });

  // ── the connection: "Connecting securely…", or the failure and Retry, above the composer ──────
  const conn = host.connection();
  const composer = host.panel.querySelector(".mini-composer");
  if (conn && composer) bindConnection(doc, composer, conn);

  /** A turn's tool calls, by id: `tool_completed` carries the output, `tool_started` had the arguments. */
  const calls = new Map<string, { name: string; args: Record<string, unknown> }>();
  /** The bubble being answered into, and since when: a long wait's answer is felt (`feel.ts`). */
  let waiting: HTMLElement | null = null;
  let since = 0;
  /**
   * THE PRICE LIST WAITS FOR THE ANSWER (2026-12-25). Which items the card shows is what the answer names, so it is
   * drawn under the answer once that is whole. A turn that filed something shows what was filed instead.
   */
  let priceList: ((answer: string) => Card | null) | null = null;
  /** An item's page and the whole list are the visitor module's (another bundle): asked for over the shadow root. */
  const opener = (id?: string): (() => void) | null => {
    const tell = (look: boolean): boolean => !host.body.dispatchEvent(new CustomEvent("mini-item", { bubbles: true, cancelable: true, detail: { id, look } }));
    return tell(true) ? () => void tell(false) : null;
  };
  const showItems = (live: HTMLElement, answer: string): void => {
    const card = priceList?.(answer);
    priceList = null;
    if (!card || !live.isConnected) return;
    live.after(renderCard(doc, card, opener));
    host.down();
  };
  const asked = (): string => [...host.body.querySelectorAll(".mini-row.me")].at(-1)?.textContent ?? "";

  return {
    // After "Clear memory" the transcript is the empty panel again, so the banner is offered again on the
    // same terms as the first time (our sites, nothing said, not dismissed): `mountPromo` checks all three.
    intro: () => {
      speak();
      host.body.querySelector(".mini-promo")?.remove();
      mountPromo({ doc, win, body: host.body });
    },
    opened: () => sheet.opened(),
    closed: () => {
      sheet.closed();
    },
    event(event: AgentEvent, live: HTMLElement | null): void {
      if (!live) return;
      speak();
      if (live !== waiting) {
        waiting = live;
        priceList = null;
        since = Date.now();
      }
      switch (event.type) {
        case "tool_started":
          calls.set(event.callId, { name: event.name, args: event.args ?? {} });
          live.dataset.wait = toolLine(event.name, event.args ?? {});
          break;
        case "tool_completed": {
          live.dataset.wait = t("Thinking…");
          const call = calls.get(event.callId);
          calls.delete(event.callId);
          const locale = currentLanguage() ?? undefined;
          if (event.name === "list_menu_items") {
            const output = event.output;
            priceList = (answer) => cardFor("list_menu_items", {}, output, locale, { question: asked(), answer });
            break;
          }
          const card = cardFor(event.name, call?.args ?? {}, event.output, locale);
          if (card && isDone(event.name)) priceList = null;
          if (card && live.isConnected) {
            live.before(renderCard(doc, card));
            host.down();
            if (isDone(event.name)) feel("done", win);
          }
          break;
        }
        case "tool_failed":
          calls.delete(event.callId);
          live.dataset.wait = t("Thinking…");
          break;
        case "agent_delta":
          delete live.dataset.wait;
          break;
        case "agent_message":
          if (Date.now() - since > LOOKED_AWAY_MS) feel("answer", win);
          showItems(live, event.text);
          break;
        case "error":
          feel("problem", win);
          showItems(live, "");
          break;
        default:
          break;
      }
    },
  };
}
