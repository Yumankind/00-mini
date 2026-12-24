/**
 * What the crawler is allowed to touch.
 *
 * WHY a guard list and not a heuristic: the crawl fetches with the visitor's own credentials, so a
 * GET is only harmless as long as the site treats GET as harmless — and plenty do not. A link
 * called "Delete" is a real delete on more sites than anyone would like. So the guard is a fixed,
 * readable list of shapes that MEAN a state change, checked before a URL is ever enqueued, and the
 * owner can only ever ADD to it (`doNotTouch`), never subtract.
 *
 *   - anything that ends a session or removes something:
 *       logout, signout, sign-out, delete, remove, cancel, unsubscribe
 *   - anything that buys:  add-to-cart, checkout/complete, checkout/confirm
 *   - any query that carries a verb or a capability:  action=…, token=…, reset
 *   - anything under an administrative or destructive area:
 *       admin, wp-admin, account/settings, account/delete
 *   - plus the owner's `excludes` and `doNotTouch` paths.
 *
 * Everything here is a pure predicate over a URL string so the whole list is unit-testable with no
 * network and no DOM — with one exception at the bottom, `prefixRuleLine`, which is the one sentence
 * in this file a PERSON reads and is therefore translated.
 */

import { t } from "../../../src/i18n/i18n.js";

/** Path-or-query shapes that mean "this URL changes something". Never fetched. */
export const STATE_CHANGE_PATTERNS: readonly RegExp[] = [
  /logout/i,
  /signout/i,
  /sign-out/i,
  /delete/i,
  /remove/i,
  /cancel/i,
  /unsubscribe/i,
  /add-to-cart/i,
  /checkout\/(complete|confirm)/i,
  /[?&]action=/i,
  /[?&]token=/i,
  /reset/i,
];

/** Areas that are administrative or account-destructive, matched on the path only. */
export const GUARDED_AREA_PATTERNS: readonly RegExp[] = [
  /(^|\/)admin(\/|$)/i,
  /(^|\/)wp-admin(\/|$)/i,
  /(^|\/)account\/settings(\/|$)/i,
  /(^|\/)account\/delete(\/|$)/i,
];

/** File extensions that are certainly not a page. Cheap pre-filter before any fetch. */
const NON_PAGE_EXT =
  /\.(png|jpe?g|gif|webp|avif|svg|ico|css|js|mjs|json|xml|pdf|zip|gz|tar|mp[34]|m4a|mov|webm|woff2?|ttf|eot|txt|csv|rss)$/i;

export interface ScopeOptions {
  origin: string;
  includes: string[];
  excludes: string[];
  doNotTouch: string[];
}

export function sameOrigin(url: string, origin: string): boolean {
  try {
    const u = new URL(url, origin);
    return u.origin === new URL(origin).origin;
  } catch {
    return false;
  }
}

/** A URL is guarded when any pattern matches its path+query, or an owner path prefixes its path. */
export function isGuarded(url: string, opts: Pick<ScopeOptions, "excludes" | "doNotTouch">): string | null {
  let path = url;
  let full = url;
  try {
    const u = new URL(url, "http://x.invalid");
    path = u.pathname;
    full = u.pathname + u.search;
  } catch {
    /* a relative scrap; match it as-is */
  }
  for (const re of STATE_CHANGE_PATTERNS) if (re.test(full)) return `matches the state-change guard ${re}`;
  for (const re of GUARDED_AREA_PATTERNS) if (re.test(path)) return `is under a guarded area ${re}`;
  for (const p of opts.doNotTouch) if (prefixes(p, path)) return `is under the owner's do-not-touch path ${p}`;
  for (const p of opts.excludes) if (prefixes(p, path)) return `is under the owner's exclude path ${p}`;
  return null;
}

/**
 * `/help` covers `/help`, `/help/`, `/help.html` and `/help/faq` — and NEVER `/helpers`.
 *
 * WHY THE EXTENSION HALF EXISTS. This used to be a directory rule and nothing else, so on the
 * commonest shape of website there is — one where every page is a file, `/help.html`, `/pricing.html`
 * — an owner who wrote `includes: ["/help", "/pricing"]` matched NOTHING. Not one page, not even the
 * page the visitor was standing on, and the panel said "I could not find that on this site" with no
 * hint that the crawl had been refused its own site (found by the QA pass, 2026-09-11).
 *
 * So a prefix matches at a SEGMENT BOUNDARY (`/help`, `/help/anything`) **or** where the same name
 * carries a file extension (`/help.html`, `/help.php`). `/helpers` matches neither: `ers` is not a
 * boundary and not an extension. One rule, three carriers of the same intention, and the two chip
 * fields in the wizard say it in words.
 */
export function prefixes(prefix: string, path: string): boolean {
  if (!prefix) return false;
  const p = prefix.endsWith("/") ? prefix.slice(0, -1) : prefix;
  if (path === p || path.startsWith(`${p}/`)) return true;
  // `/help` ⇒ `/help.html`: the same name, plus one extension, and nothing after it.
  return EXTENSION_TAIL.test(path.slice(p.length)) && path.startsWith(p);
}

/** What may follow a prefix and still be the same page: exactly one file extension. */
const EXTENSION_TAIL = /^\.[A-Za-z0-9]{1,8}$/;

/**
 * The words the wizard's three path fields use, so the rule is stated where it is answered.
 *
 * A FUNCTION and not a const: the owner reads it, so it is translated (src/i18n/i18n.ts), and a const
 * would be fixed in English when this module loads — before the wizard's bundle has a table.
 */
export function prefixRuleLine(): string {
  return t(
    "A path matches the page itself, the same page with an extension and everything under it: /help covers /help, /help.html and /help/faq — never /helpers.",
  );
}

/** Everything the crawler asks before a URL joins the frontier. Returns null when it may be fetched. */
export function rejectReason(url: string, opts: ScopeOptions): string | null {
  if (!sameOrigin(url, opts.origin)) return "is off-origin";
  const u = new URL(url, opts.origin);
  if (u.username || u.password) return "carries credentials in the URL";
  if (NON_PAGE_EXT.test(u.pathname)) return "is not a page";
  if (opts.includes.length && !opts.includes.some((p) => prefixes(p, u.pathname))) {
    return "is outside the owner's include list";
  }
  return isGuarded(u.pathname + u.search, opts);
}

/** Strip the fragment and any trailing slash noise, so one page is one entry. */
export function canonicalise(url: string, base: string): string | null {
  try {
    const u = new URL(url, base);
    u.hash = "";
    if (u.pathname.length > 1 && u.pathname.endsWith("/")) u.pathname = u.pathname.slice(0, -1);
    return u.toString();
  } catch {
    return null;
  }
}
