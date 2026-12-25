/**
 * `GET <base>/apps/<appId>/site-config` — public, unsigned, CORS-open, ETag'd. The worker answers
 * the WORKSPACE-authored document first and the signed bundle's own `site.json` second, and names
 * which in `source`. This file is one conditional fetch and one IndexedDB write.
 *
 * ── WHY IT IS ABOVE THE SIGNED BUNDLE ──────────────────────────────────────────────────────────
 *
 * A workspace cannot sign a bundle. That signature is the owner's ed25519 LINK key and it lives in
 * exactly one browser, so an owner who saves their website agent's settings from a connected
 * workspace, from another machine, or from the app on their phone has nowhere to put them that the
 * widget would read. This route is that place. A site with no workspace behind it is unaffected: the
 * worker then serves the bundle's own `site.json`, which is the document that used to win anyway.
 *
 * ── AND WHY IT IS STILL NOT A BACKEND CALL AT LEVEL 0 ──────────────────────────────────────────
 *
 */

import type { Store } from "../index/store.js";
import { readCachedSiteConfig, siteConfigKey, type CachedSiteConfig } from "./local.js";

export interface RemoteConfigInput {
  base: string;
  /** The app id this browser knows for this site. Without one there is nothing to ask about. */
  appId: string;
  store: Store;
  origin: string;
  ref: string;
  fetchImpl: typeof fetch;
  now?: () => number;
}

export interface RemoteSiteConfig {
  config: unknown | null;
  source: string;
  /** The envelope's top-level `header`, as the worker resolved it. */
  header?: unknown;
  /**
   * The workspace's brand as the worker resolved it (the same object `/overblast/visitor/info` answers as
   * `business.branding`), when the worker sends one beside the document: what the launcher is painted in
   * from the first frame (`panel/brand-wear.ts`). Absent from a worker that does not send it yet.
   */
  branding?: unknown;
  /** True when this is the copy already held: a 304, or a fetch that could not be made at all. */
  cached: boolean;
  /**
   * DRAWN FROM THE COPY, REVALIDATED BEHIND IT (2026-10-15): when a copy younger than `SWR_MS` was answered at
   * once, this is the conditional fetch running after it, which keeps the copy for the next load. Absent when
   * the answer IS the network's.
   */
  fresh?: Promise<RemoteSiteConfig | null>;
}

/**
 * HOW OLD A HELD COPY MAY BE AND STILL DRAW THE LAUNCHER BEFORE THE NETWORK HAS ANSWERED (stale-while-revalidate,
 * 2026-10-15). A returning visitor's launcher no longer waits a round trip (and a CORS preflight) for a document
 * that is almost always unchanged; what the owner saved since reaches them on their next page, and a chat switched
 * off is taken down at once (`loader.ts`). A copy older than a day is asked for first, as before.
 */
export const SWR_MS = 24 * 60 * 60 * 1000;

/** The settings request gives up after this and answers with the copy this browser holds, or none. */
const SETTINGS_TIMEOUT_MS = 10_000;

/**
 * Read the document, conditionally, and keep the copy.
 *
 * NOTHING HERE THROWS AND NOTHING REFUSES OUT LOUD. The settings of a website are not a thing to put
 * an error on a stranger's page about: every failure answers with the copy this browser already
 * holds, and a browser with no copy gets `null`, which is the next carrier's cue.
 *
 * A 404 is not a failure either. It is the answer of a worker that has no such route yet, and of one
 * that has the route and nothing published, and in both cases the bundle below this carrier is what
 * the site runs on.
 */
export async function loadRemoteSiteConfig(input: RemoteConfigInput): Promise<RemoteSiteConfig | null> {
  const held = await readCachedSiteConfig(input.store, input.origin, input.ref);
  if (input.base.includes(".invalid")) return fromHeld(held);
  const now = (input.now ?? Date.now)();
  const fresh = fetchRemote(input, held, now);
  return held && now - held.at < SWR_MS ? { ...fromHeld(held)!, fresh } : fresh;
}

async function fetchRemote(input: RemoteConfigInput, held: CachedSiteConfig | null, now: number): Promise<RemoteSiteConfig | null> {
  const url = `${input.base.replace(/\/+$/, "")}/apps/${encodeURIComponent(input.appId)}/site-config`;
  let response: Response;
  try {
    response = await input.fetchImpl(url, {
      method: "GET",
      mode: "cors",
      credentials: "omit",
      // A line that hangs is a line that failed: without an end the chat was never drawn at all (2026-12-25).
      ...(AbortSignal.timeout ? { signal: AbortSignal.timeout(SETTINGS_TIMEOUT_MS) } : {}),
      // `If-None-Match` is not CORS-safelisted, so this is a preflight; the route is documented as
      // answering one. A worker that does not is a worker that answers 200 with the whole document,
      // which costs a few hundred bytes and is not worth a second code path.
      ...(held?.etag ? { headers: { "if-none-match": held.etag } } : {}),
    });
  } catch {
    return fromHeld(held);
  }

  if (response.status === 304) {
    // Still the same document, as of now: the next load may draw from it without asking first.
    if (held) await input.store.set(siteConfigKey(input.origin, input.ref), { ...held, at: now }).catch(() => undefined);
    return fromHeld(held);
  }
  if (!response.ok) return fromHeld(held);

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return fromHeld(held);
  }
  const envelope = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  // `{ config, source }` at the worker; a bare document is read too, because a host that serves the
  // file itself is serving the same thing under one less layer.
  const document = envelope.config !== undefined ? envelope.config : body;
  const config = document && typeof document === "object" && !Array.isArray(document) ? document : null;
  const source = typeof envelope.source === "string" ? envelope.source : "";
  // Beside `config`, never inside it: the worker's resolved answer for the header, kept with the copy so
  // a 304 still draws the logo the 200 did.
  const header = envelope.config !== undefined ? envelope.header : undefined;
  const branding = envelope.config !== undefined ? envelope.branding : undefined;

  const record: CachedSiteConfig = {
    etag: response.headers.get("etag"),
    config,
    source,
    header,
    branding,
    at: now,
  };
  try {
    await input.store.set(siteConfigKey(input.origin, input.ref), record);
  } catch {
    /* a store that would not take it is a slower next load, not a broken this one */
  }
  return { config, source, header, branding, cached: false };
}

function fromHeld(held: CachedSiteConfig | null): RemoteSiteConfig | null {
  return held ? { config: held.config, source: held.source, header: held.header, branding: held.branding, cached: true } : null;
}
