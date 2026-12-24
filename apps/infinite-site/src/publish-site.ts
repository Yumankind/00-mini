/**
 * `/p/<ref>/<slug>/…`, THE FOLDER A PERSON PUBLISHED, served from R2.
 *
 * `serve ./dir` in the power shell puts a folder on a virtual port, and that port lives in ONE
 * BROWSER TAB: the service worker makes the bytes, nothing is listening anywhere, and the URL dies
 * with the tab (apps/infinite/src/power/virtual-ports.ts argues all of it). `publish ./dir` is the
 * durable twin, the same folder, PUT once through the signed door on the registry worker, which
 * writes it into `infinite-public`, and this module is the read side of that URL.
 *
 * ── WHY THE PATH SEGMENT IS THE REF ────────────────────────────────────────────────────────────
 *
 * The ref is the agent's PUBLIC name, it is already in the page source of every site running the
 * embed (`registry/ref.ts`), and the app id is internal. A published URL is a thing a person pastes
 * into a chat; it may not carry the id their signed calls are addressed to. The publishing routes on
 * the worker are keyed on the app id and write under that app's OWN ref, so the two never disagree.
 *
 * ── WHAT IS REFUSED HERE, RATHER THAN BY R2's MISS ─────────────────────────────────────────────
 *
 * The same validator the publish side ran. A path with a `..`, a leading dot or a segment outside
 * `[A-Za-z0-9._-]` could never have BEEN published, so it is a 404 with no fetch behind it, one
 * rule on both doors instead of two readings of it, and no traversal that reaches the bucket at all.
 *
 * A MISS IS `text/plain`, NEVER THE APP SHELL. The SPA fallback answers an unknown path with
 * `index.html`; a published page whose stylesheet 404s into an HTML document is a site that looks
 * broken with nothing to say why, and a fetch of a missing JSON would parse a page.
 */

import { applyCrossOrigin } from "./headers.js";

const REF_RE = /^ia_[a-z2-7]{6,9}_[a-z2-7]{12}$/;

/** The worker's `PUBLISH_SLUG_RE` (`config.ts`): lower case, digits and dashes, up to 63 characters. */
export const PUBLISH_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;

/** The public prefix here, and the key prefix the publishing worker writes under. Spelled once. */
export const PUBLISH_PREFIX = "/p/";
export const PUBLISH_KEY_PREFIX = "publish/";

/** The worker's caps on a path: `PUBLISH_MAX_PATH` and `PUBLISH_MAX_DEPTH` in its `config.ts`. */
export const PUBLISH_MAX_PATH = 255;
export const PUBLISH_MAX_DEPTH = 10;

const SEGMENT_RE = /^[A-Za-z0-9._-]+$/;

/**
 * A NAME THAT CARRIES ITS OWN CONTENT HASH: `app.4f3a9b21.js`, `main-8c2e11d0.css`, may be held
 * for a year, because a change to the bytes changes the name. Everything else gets a minute and a
 * revalidate: `index.html` is the file a publish REPLACES, and an immutable index is a site that
 * cannot be corrected.
 */
export const HASHED_NAME_RE = /[.-][0-9a-fA-F]{8,}\.[A-Za-z0-9]+$/;
export const PUBLISH_IMMUTABLE = "public, max-age=31536000, immutable";
export const PUBLISH_SHORT = "public, max-age=60, must-revalidate";

/**
 * THE SANDBOX EVERY PUBLISHED DOCUMENT CARRIES, and the reason this route could not exist without
 * it. The 00 Mini's whole agent, its files, its keys, its conversations, lives in this origin's
 * storage. A stranger's HTML served from the same origin would be same-origin with all of it.
 * `sandbox` WITHOUT `allow-same-origin` puts the document in an opaque origin: its own scripts run
 * and its own assets load, and `localStorage`, IndexedDB and cookies of this origin are unreachable
 * from it. The published page pays with no storage of its own, which is the right price for a static
 * page, and the day published sites get an origin of their own is the day this line can go.
 */
export const PUBLISH_SANDBOX = "sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads";

/** The R2 key of one file in one published site. The worker's `publishKey`, character for character. */
export function publishKey(ref: string, slug: string, path: string): string {
  return `${PUBLISH_KEY_PREFIX}${ref}/${slug}/${path}`;
}

export type SegmentRefusal = "bad_path" | "dot_path" | "path_too_long" | "path_too_deep";

/**
 * The worker's `checkPublishSegments`: the SHAPE of a path, and nothing about its type. `..` and `.`
 * are refused as whole segments and a leading dot is refused everywhere, so neither a traversal nor a
 * hidden file can be spelled. Nothing is normalised, this accepts the path as written or names what
 * is wrong with it.
 */
export function checkPublishSegments(value: unknown): { ok: true; path: string } | { ok: false; code: SegmentRefusal } {
  if (typeof value !== "string" || !value) return { ok: false, code: "bad_path" };
  if (value.length > PUBLISH_MAX_PATH) return { ok: false, code: "path_too_long" };
  if (value.startsWith("/") || value.includes("\\") || value.includes("//")) return { ok: false, code: "bad_path" };
  const segments = value.split("/");
  if (segments.length > PUBLISH_MAX_DEPTH) return { ok: false, code: "path_too_deep" };
  for (const segment of segments) {
    if (!segment || !SEGMENT_RE.test(segment)) return { ok: false, code: "bad_path" };
    if (segment.startsWith(".")) return { ok: false, code: "dot_path" };
  }
  return { ok: true, path: value };
}

/** `''` and `a/b/` mean `index.html`; everything else is the path as written (the worker's rule). */
export function indexedPath(path: string): string {
  const trimmed = path.replace(/^\/+/, "");
  return trimmed === "" || trimmed.endsWith("/") ? `${trimmed}index.html` : trimmed;
}

/** The extension of a path's last segment, lower case, or null when it has none. */
export function extensionOf(path: string): string | null {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : null;
}

// ── The request, before the bucket ──────────────────────────────────────────────────────────────

export type PublishRequest =
  | { kind: "serve"; ref: string; slug: string; path: string }
  /** `/p/<ref>/<slug>` with no trailing slash: every relative link in the page depends on it. */
  | { kind: "redirect"; location: string }
  /** Under `/p/` and not a path this serves. A 404 here, and never a fetch. */
  | { kind: "refuse" };

/**
 * What a pathname under `/p/` is asking for, or `null` when it is not under `/p/` at all (so the
 * caller falls through to everything else this Worker serves). Pure: the whole routing decision is a
 * unit test rather than a curl against a deploy, exactly as `headers.ts` is.
 */
export function publishRequest(pathname: string): PublishRequest | null {
  if (!pathname.startsWith(PUBLISH_PREFIX)) return null;
  const parts = pathname.slice(PUBLISH_PREFIX.length).split("/");
  const ref = parts[0] ?? "";
  const slug = parts[1] ?? "";
  if (!REF_RE.test(ref) || !PUBLISH_SLUG_RE.test(slug)) return { kind: "refuse" };
  // The site's own front door, without its slash: ONE redirect, never the index. Served as it was
  // typed, every relative link in the page resolves one level up and the whole site is broken.
  if (parts.length === 2) return { kind: "redirect", location: `${pathname}/` };
  let path: string;
  try {
    path = decodeURIComponent(parts.slice(2).join("/"));
  } catch {
    return { kind: "refuse" }; // a percent-escape that is not one
  }
  return { kind: "serve", ref, slug, path };
}

// ── The read ────────────────────────────────────────────────────────────────────────────────────

/** Only what this module calls; `index.ts` types the binding the same structural way (no workers-types). */
export interface PublishBucket {
  get(key: string): Promise<PublishObject | null>;
}

export interface PublishObject {
  size: number;
  httpEtag?: string;
  etag?: string;
  httpMetadata?: { contentType?: string };
  body: ReadableStream | null;
}

/** 404, plain text, never cached and NEVER an app shell, the worker's `publishedNotFound`. */
export function publishedNotFound(): Response {
  return new Response("not found\n", {
    status: 404,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

export interface ServePublishedInput {
  ref: string;
  slug: string;
  /** The tail after `/p/<ref>/<slug>/`, which may be empty, may end in `/`, and is never trusted. */
  path: string;
  method?: string;
  ifNoneMatch?: string | null;
}

/**
 * ONE PUBLISHED FILE, read from R2 and answered as a file server would, the worker's
 * `servePublishedFrom`, against the same keys, with the same headers.
 *
 * The TYPE is R2's own stored one: the publish door derived it from the extension against a closed
 * allow-list and wrote it into the object's metadata, so nothing here has to guess and no caller
 * ever named the type of bytes on this origin.
 */
export async function servePublishedFrom(bucket: PublishBucket | undefined, input: ServePublishedInput): Promise<Response> {
  if (!bucket || !PUBLISH_SLUG_RE.test(input.slug)) return publishedNotFound();
  const checked = checkPublishSegments(indexedPath(input.path));
  // A path that could never have been PUBLISHED can never be SERVED, and this is the same function
  // the publish side ran. The TYPE half is not re-run: `about` is a folder, not a bad name.
  if (!checked.ok) return publishedNotFound();

  let object = await bucket.get(publishKey(input.ref, input.slug, checked.path));
  // A folder asked for without its trailing slash. ANSWERED rather than redirected, because the
  // person typed a URL that names a real page; the site's own front door is the one exception, and
  // `publishRequest` redirects that.
  if (!object && !extensionOf(checked.path)) {
    const nested = checkPublishSegments(`${checked.path}/index.html`);
    if (nested.ok) object = await bucket.get(publishKey(input.ref, input.slug, nested.path));
  }
  if (!object) return publishedNotFound();

  const etag = object.httpEtag ?? `"${object.etag ?? ""}"`;
  const contentType = object.httpMetadata?.contentType ?? "application/octet-stream";
  const headers = new Headers({
    "content-type": contentType,
    etag,
    "cache-control": HASHED_NAME_RE.test(checked.path) ? PUBLISH_IMMUTABLE : PUBLISH_SHORT,
    // A stranger's bytes on our origin: never sniffed into something else, never same-origin with
    // the host page, and never able to reach this origin's storage.
    "x-content-type-options": "nosniff",
  });
  // CORP `cross-origin` and `access-control-allow-origin: *`, from the one place this Worker keeps
  // cross-origin decisions, `published` is a kind of its own there, and carries no COOP and no COEP.
  applyCrossOrigin(headers, checked.path, "published");
  // Every response carries the sandbox, whatever its type: an SVG or XML file opened directly runs script too.
  headers.set("content-security-policy", PUBLISH_SANDBOX);

  if (input.ifNoneMatch && input.ifNoneMatch.trim().replace(/^W\//, "") === etag) {
    return new Response(null, { status: 304, headers });
  }
  headers.set("content-length", String(object.size));
  if ((input.method ?? "GET").toUpperCase() === "HEAD") return new Response(null, { status: 200, headers });
  return new Response(object.body, { status: 200, headers });
}

/** The whole route: the pathname decides, the bucket answers. `null` when it is not under `/p/`. */
export async function servePublishedPath(
  bucket: PublishBucket | undefined,
  request: { method: string; pathname: string; ifNoneMatch?: string | null },
): Promise<Response | null> {
  const asked = publishRequest(request.pathname);
  if (!asked) return null;
  if (asked.kind === "redirect") {
    return new Response(null, { status: 301, headers: { location: asked.location, "cache-control": PUBLISH_SHORT } });
  }
  if (asked.kind === "refuse") return publishedNotFound();
  return servePublishedFrom(bucket, {
    ref: asked.ref,
    slug: asked.slug,
    path: asked.path,
    method: request.method,
    ifNoneMatch: request.ifNoneMatch ?? null,
  });
}
