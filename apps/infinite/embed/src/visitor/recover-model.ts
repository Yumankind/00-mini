/**
 * A VISITOR'S EMAIL, TO GET A REQUEST BACK — THE DECISIONS.
 *
 * The small half that `m/visitor.js` carries: reading the emailed link's `#00recover=<token>` off the host
 * page's address and taking it off again (the chat links' `/sign` way: read, then removed, before anything
 * is sent), the address rule the worker applies, and the sentences for the worker's answers. The drawing —
 * the optional field on a form and the basket, "Find my requests" — is the lazy `m/recover.js`
 * (`recover.ts`), fetched when a form, the basket or the card first needs it.
 *
 * `e.js` knows one thing about any of it: a page opened with `00recover=` in its fragment opens the panel,
 * so the visitor module mounts and spends the token. No other byte of this is in `e.js`.
 */

import { t } from "../../../src/i18n/i18n.js";
import type { DoorAnswer } from "../overblast/wire.js";

/** The lazy drawing (`entries/recover.ts`), fetched from the product host by the visitor module. */
export const RECOVER_MODULE = "/m/recover.js";

/** The fragment key the worker's link carries (`social/visitor-email.ts::EMBED_RECOVER_FRAGMENT`). */
export const RECOVER_FRAGMENT_KEY = "00recover";

/** `<48 hex>.<40 hex>`, exactly as the worker mints it. */
const TOKEN = /^[0-9a-f]{48}\.[0-9a-f]{40}$/;

/** The fragment's `key=value` parts (a hash router's own `#/path` part is kept as it is). */
function parts(hash: string): string[] {
  return hash.replace(/^#/, "").split("&");
}

/** The token in a page's fragment, or null. Only a worker-shaped token counts. */
export function recoverTokenOf(hash: string): string | null {
  for (const part of parts(hash)) {
    if (!part.startsWith(`${RECOVER_FRAGMENT_KEY}=`)) continue;
    const token = part.slice(RECOVER_FRAGMENT_KEY.length + 1);
    return TOKEN.test(token) ? token : null;
  }
  return null;
}

/** The fragment without our part: `""` when nothing else was there, else `#` and the rest, unchanged. */
export function withoutRecoverFragment(hash: string): string {
  const rest = parts(hash).filter((p) => p && !p.startsWith(`${RECOVER_FRAGMENT_KEY}=`));
  return rest.length ? `#${rest.join("&")}` : "";
}

/**
 * Read the token and take it off the address bar, in one step, as the module mounts. The page's own
 * history entry is REPLACED (never pushed), so Back does not bring the token back, and the page's state
 * object is kept for a site whose router keeps one there.
 */
export function takeRecoverToken(loc: { hash: string; pathname: string; search: string }, hist: { state: unknown; replaceState(data: unknown, unused: string, url?: string): void }): string | null {
  if (!loc.hash.includes(`${RECOVER_FRAGMENT_KEY}=`)) return null;
  const token = recoverTokenOf(loc.hash);
  try {
    hist.replaceState(hist.state, "", `${loc.pathname}${loc.search}${withoutRecoverFragment(loc.hash)}`);
  } catch {
    /* a page that forbids it keeps the fragment; the token is single use anyway */
  }
  return token;
}

/** An address that looks like one, lower-cased: the worker's own rule (`visitor-identity.ts`). */
export function cleanEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  return email.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export function maskEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const at = raw.lastIndexOf("@");
  if (at < 1 || at === raw.length - 1) return null;
  return `${raw.charAt(0)}•••${raw.slice(at)}`;
}

/**
 * What a form sends for the field: nothing when it is hidden (the address on file is used) or empty, the
 * address when it looks like one, and the worker's own sentence otherwise — before any call.
 */
export function emailToSend(typed: string, asking: boolean): { email?: string } | { error: string } {
  if (!asking) return {};
  const value = typed.trim();
  if (!value) return {};
  const email = cleanEmail(value);
  return email ? { email } : { error: t("That email address doesn't look right. Check it, or leave it empty.") };
}

/** The line a created request adds when the worker emailed a link, or null. */
export function emailedLine(body: Record<string, unknown>): string | null {
  const to = typeof body.emailedTo === "string" ? body.emailedTo : "";
  return to ? t("We've emailed {email} a link to open it any time.", { email: to }) : null;
}

/** "Find my requests": the ONE sentence for every address on a 2xx, a refusal's own otherwise. */
export function recoverLine(answer: DoorAnswer): { ok: boolean; text: string } {
  if (answer.status >= 200 && answer.status < 300) return { ok: true, text: t("If we have requests for this address, we've sent a link.") };
  if (answer.body.code === "bad_email") return { ok: false, text: t("Enter the email address you gave with your request.") };
  if (answer.body.code === "rate_limited") return { ok: false, text: t("Too many tries from this browser. Try again later.") };
  if (answer.status === 0) return { ok: false, text: t("That did not go through. Try again.") };
  return { ok: false, text: typeof answer.body.error === "string" && answer.body.error ? answer.body.error : t("That did not go through. Try again.") };
}

/** The emailed link, spent: what the thread says. */
export function redeemLine(answer: DoorAnswer): string {
  if (answer.status >= 200 && answer.status < 300) {
    return Number(answer.body.restored) > 0 ? t("Your requests are back in this browser.") : t("Your requests are already in this browser.");
  }
  if (answer.status === 410 || answer.body.code === "link_spent") return t("This link has expired or was already used. Ask for a new one with Find my requests.");
  return t("This link could not be opened. Check your connection and open it again.");
}
