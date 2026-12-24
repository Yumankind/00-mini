/**
 * THE TWO REGISTRY FACTS THAT ARE NOT A NETWORK CALL — and are therefore the only ones the loader
 * keeps.
 *
 * `registry/client.ts` is 31 KB of source and lives in `m/registry.js` now, fetched the first time
 * somebody actually reaches the registry. But two of its answers were never calls at all:
 *
 */

import type { Store } from "../index/store.js";
import type { RegistryState } from "./state.js";

/** `registry:bundle:<origin>:<ref>` — where this browser keeps the copy it last fetched. */
export const bundleKey = (origin: string, ref: string): string => `registry:bundle:${origin}:${ref}`;

export interface CachedBundle {
  etag: string | null;
  siteFile: unknown | null;
  files: Record<string, string>;
  at: number;
}

/**
 * Re-typed field by field on the way out, exactly as `state.ts` re-types its record: what comes back
 * is whatever was in the store, including an older shape or something another script wrote.
 */
export async function readCachedBundle(store: Store, origin: string, ref: string): Promise<CachedBundle | null> {
  const held = await store.get<CachedBundle>(bundleKey(origin, ref));
  if (!held || typeof held !== "object") return null;
  const files = held.files && typeof held.files === "object" ? held.files : {};
  return {
    etag: typeof held.etag === "string" ? held.etag : null,
    siteFile: held.siteFile ?? null,
    files,
    at: typeof held.at === "number" ? held.at : 0,
  };
}

/**
 * `<product origin>/?claim=<appId>&nonce=…&origin=…`, or null when this browser cannot claim.
 *
 * The REGISTRATION origin when the worker has named it, this page's origin only as a last resort:
 * the claim signature is over `appId‖origin‖nonce`, and an allowed-but-different host (`www.` of the
 * registered one) signing its own address would sign a string nobody holds.
 */
export function claimUrlFor(state: RegistryState, pageOrigin: string, productOrigin: string): string | null {
  if (!state.appId || !state.claimNonce) return null;
  const url = new URL("/", productOrigin);
  url.searchParams.set("claim", state.appId);
  url.searchParams.set("nonce", state.claimNonce);
  url.searchParams.set("origin", state.claimOrigin ?? pageOrigin);
  return url.toString();
}


/** `registry:config:<origin>:<ref>` — the copy of `/apps/:id/site-config` this browser last read. */
export const siteConfigKey = (origin: string, ref: string): string => `registry:config:${origin}:${ref}`;

export interface CachedSiteConfig {
  etag: string | null;
  /** The document itself, exactly as served. `resolveSiteConfig` re-types every field of it. */
  config: unknown | null;
  /** The worker's word for where it got the document: a workspace saved it, or the bundle held it. */
  source: string;
  /** The envelope's resolved `header`, when the worker sent one. */
  header?: unknown;
  /** The envelope's resolved `branding`, when the worker sent one (`remote-config.ts`). */
  branding?: unknown;
  at: number;
}

/**
 * The settings document already in IndexedDB, or null. NO NETWORK.
 *
 * It is what the launcher is built from on a slow first paint and what the page falls back to when
 * the conditional GET cannot be made at all, so that a dropped connection shows the settings this
 * browser last saw rather than the product's defaults on somebody else's website.
 *
 * Re-typed field by field on the way out, exactly as `readCachedBundle` is: what comes back is
 * whatever was in the store, including an older shape or something another script wrote.
 */
export async function readCachedSiteConfig(store: Store, origin: string, ref: string): Promise<CachedSiteConfig | null> {
  const held = await store.get<CachedSiteConfig>(siteConfigKey(origin, ref));
  if (!held || typeof held !== "object") return null;
  const config = held.config && typeof held.config === "object" && !Array.isArray(held.config) ? held.config : null;
  return {
    etag: typeof held.etag === "string" ? held.etag : null,
    config,
    source: typeof held.source === "string" ? held.source : "",
    header: held.header,
    branding: held.branding,
    at: typeof held.at === "number" ? held.at : 0,
  };
}
