/**
 * THE WEBSITE AGENT'S SETTINGS, SAVED WHERE THE WIDGET ALREADY LOOKS FIRST.
 *
 * ── WHICH DOOR, AND WHY IT IS NOT A NEW ONE ────────────────────────────────────────────────────
 *
 * ── THE PUBLISH IS A MERGE, NEVER A REPLACEMENT ────────────────────────────────────────────────
 *
 * The same door carries the agent's published knowledge (`workspace/public/**`, `public-bundle.ts`),
 * so a PUT that carried only `site.json` would silently unpublish somebody's PERSONA.md. Everything
 * already up is therefore read back, kept, and re-sent with the settings document replaced. If the
 * read itself fails the save is REFUSED rather than attempted, because "I could not see what is
 * there" is not a licence to overwrite it.
 *
 * ── AND IT IS WRITTEN INTO THE WORKSPACE TOO ───────────────────────────────────────────────────
 *
 * Where an agent is booted (the app, not the landing), the same bytes are written to
 * `workspace/public/site.json` by the caller in `state/site-settings.ts`. That is the ruling read
 * literally, and it is also what keeps the two writers of this bundle in step: the next publish of
 * the knowledge folder rebuilds the bundle from that folder, and the settings are in it because they
 * are a file in it.
 */
import { BUNDLE_SITE_FILE, parsePublicBundle } from "../../embed/src/registry/bundle.js";
import { siteFileText } from "../../embed/src/panel/setup-model.js";
import type { SiteConfig } from "../../embed/src/site-config.js";
import { PUBLIC_BUNDLE_CONTENT_TYPE, PUBLIC_BUNDLE_MAX_BYTES } from "./public-bundle.js";

export { BUNDLE_SITE_FILE, PUBLIC_BUNDLE_CONTENT_TYPE };

/** Where the settings live inside the agent's own folder, and therefore inside the next bundle. */
export const WORKSPACE_SITE_CONFIG_PATH = "workspace/public/site.json";

/**
 * The two calls this module needs, as an interface rather than a client.
 *
 * A door and not `RegistryClient` itself, for the reason the fake registry exists at all: the save
 * is a sequence with three refusals in it, and a test that had to stand up a signing key and a fetch
 * to walk them would be testing the wire instead of the sequence.
 */
export interface BundleDoor {
  /** The bundle as it stands, or `null` when this app has published none. */
  read(): Promise<{ ok: true; bytes: Uint8Array | null } | { ok: false; message: string }>;
  write(bytes: Uint8Array, contentType: string): Promise<{ ok: true } | { ok: false; message: string }>;
}

export type SaveOutcome =
  | { ok: true; files: number; bytes: number }
  | { ok: false; code: "unreadable" | "too_large" | "refused"; message: string };

/** One file of a bundle, as the document carries it. */
export interface BundleFile {
  path: string;
  text: string;
}

/**
 * Everything published EXCEPT the settings document, which is the half a save replaces.
 *
 * Bytes that are not a bundle at all yield an empty list rather than a throw: a host serving
 * something unreadable at that key is a host with nothing worth keeping there, and the caller has
 * already decided whether it was allowed to see the answer at all.
 */
export function publishedFiles(bytes: Uint8Array | null): BundleFile[] {
  if (!bytes || bytes.byteLength === 0) return [];
  try {
    const bundle = parsePublicBundle(bytes);
    return Object.entries(bundle.files)
      .map(([path, text]) => ({ path, text }))
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  } catch {
    return [];
  }
}

/** The settings document inside a published bundle, unvalidated, or null when there is none. */
export function publishedSiteConfig(bytes: Uint8Array | null): unknown | null {
  if (!bytes || bytes.byteLength === 0) return null;
  try {
    return parsePublicBundle(bytes).siteFile;
  } catch {
    return null;
  }
}

/**
 * The bytes of the next bundle: what is published, plus the settings document.
 *
 * The format is `public-bundle.ts`'s own, field for field, because the reader on the other side is
 * the embed's `parsePublicBundle` and a second spelling of one format is how two browsers come to
 * disagree about somebody else's website.
 */
export function bundleBytesWith(
  files: BundleFile[],
  config: SiteConfig,
  opts: { ref: string; now?: Date },
): Uint8Array {
  const kept = files.filter((file) => file.path !== BUNDLE_SITE_FILE);
  const document = {
    version: 1 as const,
    ref: opts.ref,
    publishedAt: (opts.now ?? new Date()).toISOString(),
    files: [...kept, { path: BUNDLE_SITE_FILE, text: siteFileText(config) }].sort((a, b) =>
      a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
    ),
  };
  return new TextEncoder().encode(JSON.stringify(document));
}

/** What the widget is serving today, as a raw document for the form to read itself back out of. */
export async function readPublishedSiteConfig(door: BundleDoor): Promise<unknown | null> {
  const answer = await door.read();
  if (!answer.ok) return null;
  return publishedSiteConfig(answer.bytes);
}

/**
 * Save the settings, keeping everything else that is published.
 *
 * THE THREE REFUSALS ARE NAMED, never collapsed into "that did not work": a bundle that could not be
 * read means try again in a moment, a bundle over the ceiling means remove a knowledge file, and a
 * refused PUT carries the worker's own sentence (an unclaimed app, a stale clock, a key this browser
 * no longer holds) which is the only accurate thing on the screen.
 */
export async function saveSiteConfig(
  door: BundleDoor,
  config: SiteConfig,
  opts: { ref: string; now?: Date; maxBytes?: number },
): Promise<SaveOutcome> {
  const current = await door.read();
  if (!current.ok) return { ok: false, code: "unreadable", message: current.message };
  const files = publishedFiles(current.bytes);
  const bytes = bundleBytesWith(files, config, opts);
  const maxBytes = opts.maxBytes ?? PUBLIC_BUNDLE_MAX_BYTES;
  if (bytes.byteLength > maxBytes) {
    return {
      ok: false,
      code: "too_large",
      message: `These settings and what is published come to ${bytes.byteLength} bytes, and the ceiling is ${maxBytes}.`,
    };
  }
  const written = await door.write(bytes, PUBLIC_BUNDLE_CONTENT_TYPE);
  if (!written.ok) return { ok: false, code: "refused", message: written.message };
  return { ok: true, files: files.length + 1, bytes: bytes.byteLength };
}
