/**
 * Only on OUR OWN sites: the chat on a customer's website is the customer's, and advertising ourselves in
 * it would be advertising in somebody else's shop. The list is the hosts we run (`promoFor`), with their
 * subdomains; the console is left out, because the people there already have the product.
 *
 * Drawn once, in the empty panel, just before the owner's starter questions (or at the end of the intro
 * when there are none), and only while nothing has been said and no earlier conversation is on screen; history
 * that arrives after it takes it away in the same frame (`chat/mount.ts`). The visitor's ✕ hides it for thirty days
 * in this browser; storage that cannot be read or written just means it may show again.
 */

import { t } from "../../../src/i18n/i18n.js";

/** Where the banner sends a visitor, by which of our sites they are on. */
const MINI_HOME = "https://mini.0-0.chat/";
const OVERBLAST_HOME = "https://overblast.app/channels#webchat";

/** The 00 family's four spellings, the Overblast site and the company's. */
const MINI_HOSTS = ["0-0.chat", "o-0.chat", "0-o.chat", "o-o.chat"];
const OVERBLAST_HOSTS = ["overblast.app", "yumankind.com"];
/** Our own hosts that are the product itself, where the banner would be selling people what they hold. */
const NEVER = ["console.overblast.app"];

export const PROMO_DISMISS_KEY = "mini:promo-dismissed";
export const PROMO_QUIET_MS = 30 * 24 * 60 * 60 * 1000;

const under = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);

/** The banner's destination for this host, or null when the host is not one of ours. */
export function promoFor(hostname: string): { href: string } | null {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!host || NEVER.some((n) => under(host, n))) return null;
  if (MINI_HOSTS.some((d) => under(host, d))) return { href: MINI_HOME };
  if (OVERBLAST_HOSTS.some((d) => under(host, d))) return { href: OVERBLAST_HOME };
  return null;
}

/** Dismissed within the quiet window? Unreadable storage is "no": the banner may show again. */
export function promoDismissed(storage: Pick<Storage, "getItem"> | null, now: number): boolean {
  try {
    const at = Number(storage?.getItem(PROMO_DISMISS_KEY));
    return Number.isFinite(at) && at > 0 && now - at < PROMO_QUIET_MS;
  } catch {
    return false;
  }
}

const CROSS =
  '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5 L8.5 8.5 M8.5 1.5 L1.5 8.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/></svg>';
/** A small speech mark in the accent: the thing being offered is a chat. */
const MARK =
  '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4.5h12a1.5 1.5 0 0 1 1.5 1.5v6.5a1.5 1.5 0 0 1-1.5 1.5H9.2L5.6 16.6c-.4.3-.9 0-.9-.5V14H4a1.5 1.5 0 0 1-1.5-1.5V6A1.5 1.5 0 0 1 4 4.5Z" fill="currentColor"/><path d="M6.5 8.4h7M6.5 10.8h4.5" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/></svg>';

export interface PromoDeps {
  doc: Document;
  win: Window;
  /** The transcript. */
  body: HTMLElement;
}

/** Draw the banner if this is one of our sites, nothing has been said, and it was not dismissed. */
export function mountPromo(deps: PromoDeps): HTMLElement | null {
  const { doc, win, body } = deps;
  const dest = promoFor(win.location.hostname);
  if (!dest) return null;
  let storage: Storage | null = null;
  try {
    storage = win.localStorage;
  } catch {
    storage = null;
  }
  if (promoDismissed(storage, Date.now())) return null;
  // HISTORY FIRST (2026-10-15): a returning visitor's conversation is not an empty panel, so no banner over it.
  if (body.querySelector(".mini-row.me") || body.querySelector("[data-history]")) return null;

  const box = doc.createElement("div");
  box.className = "mini-promo";
  box.setAttribute("role", "note");
  const mark = doc.createElement("span");
  mark.className = "mini-promo-mark";
  mark.innerHTML = MARK;
  const text = doc.createElement("div");
  text.className = "mini-promo-text";
  const title = doc.createElement("b");
  title.textContent = t("Add a chat like this to your website");
  const line = doc.createElement("span");
  line.textContent = t("One line to copy and paste. Free to start.");
  const go = doc.createElement("a");
  go.className = "mini-promo-go";
  go.href = dest.href;
  go.target = "_blank";
  go.rel = "noopener";
  go.textContent = t("Get your line");
  text.append(title, line, go);
  const shut = doc.createElement("button");
  shut.type = "button";
  shut.className = "mini-promo-x";
  shut.setAttribute("aria-label", t("Dismiss"));
  shut.innerHTML = CROSS;
  shut.addEventListener("click", () => {
    box.remove();
    try {
      storage?.setItem(PROMO_DISMISS_KEY, String(Date.now()));
    } catch {
      /* it may show again next time; that is all */
    }
  });
  box.append(mark, text, shut);

  const starters = body.querySelector(".mini-starters");
  if (starters) starters.before(box);
  else body.append(box);
  return box;
}
