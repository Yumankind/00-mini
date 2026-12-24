/**
 * "THIS PUBLIC PAGE CHANGED" — a freshness hint to the linked workspace (2026-09-28).
 *
 * The embed keeps its own index of the site and refreshes it (`index/site-index.ts::staleUrls`,
 * `crawl/crawler.ts::refresh`, with ETags). The linked workspace's public agent keeps its OWN copy of the
 * same site, read by the worker on a schedule.
 * When this browser's refresh finds a page changed, it may tell the worker so the worker's copy catches
 * up sooner than its next scheduled read. What it may send, and nothing more:
 *
 *   `POST …/overblast/visitor/page-changed { url, etag?, hash, authState: "anon" }`
 *
 *   · NEVER THE TEXT. The page's content never leaves the device. The hash
 *     is a SHA-256 of the text computed here, and the worker does not trust it anyway: it reads the page
 *     itself, with no cookies, and changes its knowledge only when its own read shows a change.
 *   · ONLY A PAGE READ SIGNED OUT (`authState: "anon"`). A page read while the visitor was signed in is
 *     about that visitor, and not the site's public face; it is never hinted, and the worker refuses one.
 *   · ONLY ON AN ALLOWED ADDRESS, AND ONLY TO A LINKED WORKSPACE. This runs inside `m/overblast.js`, which
 *     is opened only after this device registered (the registry refuses a device on an address that is
 *     not allowed) and the card said the app is linked and the host serves the visitor door. A URL of any
 *     other origin than this page's is dropped here, and the worker checks the origin again.
 *   · A FEW PER VISIT. The worker acts on one hint per page per day and rate-limits the origin; this side
 *     sends each URL at most once per visit, at most {@link MAX_HINTS_PER_VISIT}, and stops at the first
 *     refusal (a 429, a revoked link), because the next one would be refused the same way.
 */

import { callDoor, type WorkspaceDoor } from "./wire.js";

/** What the loader hands over: a refreshed page as the index holds it. Only `url`, `etag` and a hash of `text` are sent. */
export interface HintPage {
  url: string;
  etag?: string;
  text: string;
  authState: string;
}

export const MAX_HINTS_PER_VISIT = 10;

/** The door's path under `…/apps/:id/overblast`. */
export const HINT_PATH = "/visitor/page-changed";

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The body for one page, or null when the page may not be hinted. Exported for the tests. */
export async function hintBody(page: HintPage, origin: string): Promise<Record<string, string> | null> {
  if (page.authState !== "anon") return null;
  let url: URL;
  try {
    url = new URL(page.url);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  url.hash = "";
  return { url: url.href, ...(page.etag ? { etag: page.etag.slice(0, 200) } : {}), hash: await sha256Hex(page.text), authState: "anon" };
}

/**
 * A hinter for this visit: call it with the pages a refresh found changed; it answers how many it sent.
 * Never throws, and never retries.
 */
export function createHinter(door: WorkspaceDoor, origin: string): (pages: HintPage[]) => Promise<number> {
  const sent = new Set<string>();
  let stopped = false;
  return async (pages) => {
    let n = 0;
    for (const page of pages) {
      if (stopped || sent.size >= MAX_HINTS_PER_VISIT) break;
      if (sent.has(page.url)) continue;
      const body = await hintBody(page, origin).catch(() => null);
      if (!body) continue;
      sent.add(page.url);
      const answer = await callDoor(door, "POST", HINT_PATH, body);
      n++;
      if (answer.status === 0 || answer.status === 403 || answer.status === 404 || answer.status === 429) stopped = true;
    }
    return n;
  };
}
