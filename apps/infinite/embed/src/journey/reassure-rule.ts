/**
 * WHICH FAULT THE CHAT MAY TELL A VISITOR ABOUT.
 *
 * *"when using 00 embedded chat with monitoring, add an option to reassure the user if an error is found
 * (specially network errors like 500 or 500 range)"*. The bubble that does it is `m/reassure.js`; this is the
 * rule that decides whether it is fetched at all, and it is in `e.js` because the loader asks it of every
 * batch the telemetry door has just accepted.
 *
 * A REQUEST TO THIS SITE THAT ANSWERED 5xx. Three narrowings, each on purpose:
 *
 *   · NEVER A `console.error` LINE. That is a developer talking about the page on purpose, and most sites log
 *     a few on every load; it carries no `uncaught`, so it never qualifies.
 *   · NEVER A THIRD PARTY'S SCRIPT. A tag manager, a chat widget or an ad script that threw is not the site
 *     going wrong for this visitor, and not the site's team who would fix it. The file's host decides.
 *   · NEVER "Script error." WITH NOTHING ELSE. That is how a browser hands over a CROSS-ORIGIN script's error
 *     — no message, no file, no line — so it can never be shown to be the site's own, and is not.
 *   · NEVER OURS. Our own files are recorded as `src: "00mini"`, which is not a URL on anybody's site.
 *
 * A burst is one: `journey.ts` folds a repeat of the same hash into the first record's count, so a loop that
 * throws 400 times reaches here once, and the bubble's own once-per-page and three-per-tab rules still hold.
 *
 * AND ONLY WHERE SENDING IS ALLOWED: the switch (`tools.reassure`, default on) and `sharing` — the loader's
 * `telemetryAllowed`, which is monitoring on, a registry, no Do-Not-Track or Global Privacy Control, and
 * the site's banner not having said no. The loader calls this only with events the telemetry door has
 * ACCEPTED, which is what makes "it has been reported to the site's team" a true sentence.
 */

import type { JourneyEvent } from "./journey.js";

/** A request to the page's own site (or its own API) that answered with a server error. */
export function pageFault(event: Pick<JourneyEvent, "k" | "status" | "url">, origin: string): boolean {
  const status = event.status ?? 0;
  if (event.k !== "request" || status < 500 || status > 599) return false;
  return onSite(event.url, origin);
}

/** How a browser reports a cross-origin script's error: the words and nothing else. Never the site's own. */
const OPAQUE = /^(uncaught\s+)?script error\.?$/i;

/** An error the page did not catch, thrown by a script on the page's own site. */
export function scriptFault(event: Pick<JourneyEvent, "k" | "uncaught" | "src" | "msg">, origin: string): boolean {
  if (event.k !== "error" || event.uncaught !== true) return false;
  if (OPAQUE.test((event.msg ?? "").trim())) return false;
  return onSite(event.src, origin);
}

/** Is `url` on the page's site: its host, that host without `www.`, or anything under that? */
function onSite(url: string | undefined, origin: string): boolean {
  if (!url) return false;
  try {
    const host = new URL(url).hostname;
    const site = new URL(origin).hostname.replace(/^www\./, "");
    return !!site && (host === site || host.endsWith(`.${site}`));
  } catch {
    return false;
  }
}

/** The first event of a delivered batch the chat may reassure a visitor about, or null. */
export function faultToReassure(
  events: readonly JourneyEvent[],
  o: { on: boolean; sharing: boolean; origin: string },
): JourneyEvent | null {
  if (!o.on || !o.sharing) return null;
  return events.find((e) => pageFault(e, o.origin) || scriptFault(e, o.origin)) ?? null;
}
