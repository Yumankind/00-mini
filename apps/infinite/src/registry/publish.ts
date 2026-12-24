/**
 * PUBLISH: a folder from this browser's workspace, at a URL that outlives the tab.
 *
 * `serve ./dir` puts a folder on a virtual port, and that port is a handler inside ONE TAB: the
 * service worker makes the bytes, nothing is listening anywhere, and the URL dies when the tab does
 * (`power/virtual-ports.ts` says so at length, and the command prints it). `publish ./dir` is the
 * other half of the same sentence: the same walk, the same folder, PUT through the signed door under
 * this agent's own ref, and served from `<embedOrigin>/p/<ref>/<slug>/` to anybody with the link.
 *
 * ── WHAT THIS FILE OWNS, AND WHAT IT DELIBERATELY DOES NOT ─────────────────────────────────────
 *
 * It owns the MANIFEST (which files travel, what they are called, what type each one is, and the two
 * caps), the SLUG rules, the URL, and the ORDER OF EVENTS: ask, then send, never the other way
 * round. It owns no state: the ref, the app id, the signing key and the person's answer all arrive
 * as functions (`PublisherDeps`), which is what lets the whole flow be tested with a fake fetch and
 * a fake person, and what keeps `state/publish.ts` down to the twenty lines that bind them.
 *
 * ── THE ASK IS BEFORE THE BYTES, AND IT NAMES THE URL ──────────────────────────────────────────
 *
 * ONCE PER SLUG. The latch is per slug and lives only in this tab's memory, never written to
 * `permissions.json`, never carried in a bundle, gone on reload. A person who has said yes to
 * publishing `site` is in the edit-and-republish loop and must not be asked again for every save;
 * a person who has never seen `shop` is asked about `shop`. (This is a deliberate softening of
 * "high-risk is always explicit": the scope of the yes is the SLUG, which is the public thing, and
 * `forgetPublishApprovals()` is what a Restore and a test call to take it back.)
 *
 * ── THE CAPS AND THE RULES ARE THE DOOR'S, RESTATED HERE SO A REFUSAL COSTS NO BYTES ───────────
 *
 * 25 MB of files and 500 of them per publish; a path of `[A-Za-z0-9._-]` segments, never starting
 * with a dot, at most ten deep and 255 characters; an extension on a closed allow-list. Every one of
 * those is enforced by the worker and every one of them
 * is checked HERE FIRST, for one reason: the alternative is uploading twenty megabytes to be told
 * that the fourth file is called `notes.psd`. They are refused BY NAME and never trimmed, a
 * publisher that silently dropped a file would put up a site missing its stylesheet and tell nobody,
 * which is the decision `public-bundle.ts` made for the same reason.
 *
 * The twin guards in the tests hold this file and `apps/infinite-site/src/publish-site.ts` to the
 * same slug grammar and the same segment rules, because a folder this side allows and either of
 * those refuses is a publish that 404s forever.
 */
import type { AgentFs } from "@00/agent-fs";
import { toBase64 } from "../power/preview.js";
import type { PublishAnswer, PublishList, Refusal, RegistryClient } from "./client.js";

/** The workspace is the root of everything a person can publish, exactly as it is the shell's `/`. */
export const WORKSPACE_ROOT = "workspace";

/** The door's ceiling: one signed request carries the whole folder, so this is one request's size. */
export const PUBLISH_MAX_BYTES = 25 * 1024 * 1024;
export const PUBLISH_MAX_FILES = 500;

/**
 * The slug grammar, the worker's `PUBLISH_SLUG_RE`, TWINNED with
 * `apps/infinite-site/src/publish-site.ts`. Lower case, digits and dashes, up to 63 characters.
 */
export const PUBLISH_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;

/** The worker's `PUBLISH_MAX_PATH` and `PUBLISH_MAX_DEPTH`, and the shape of one segment. */
export const PUBLISH_MAX_PATH = 255;
export const PUBLISH_MAX_DEPTH = 10;
const SEGMENT_RE = /^[A-Za-z0-9._-]+$/;

/**
 * THE EXTENSIONS THAT MAY BE PUBLISHED: the worker's `PUBLISH_TYPES`, copied.
 *
 * It is an ALLOW-LIST there and therefore an allow-list here: a deny-list is a list of the executable
 * things somebody thought of, and the interesting one is always the one they did not. Everything on
 * it is inert on a server, markup, styles, scripts the BROWSER runs, pictures, fonts, data, and
 * there is deliberately no `.php`, no `.sh` and no extensionless file.
 *
 * The values are the worker's too, although this app never sends them (see `PublishFilePayload`):
 * they are what a caller would be told the file is served as, and the check that produces that
 * sentence has to know the name.
 */
export const PUBLISH_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  map: "application/json; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  xml: "application/xml; charset=utf-8",
  webmanifest: "application/manifest+json",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  ico: "image/x-icon",
  mp3: "audio/mpeg",
  mp4: "video/mp4",
  webm: "video/webm",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  wasm: "application/wasm",
  pdf: "application/pdf",
};

/** The extension of a path's last segment, lower case, or null when it has none. */
export function extensionOf(path: string): string | null {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : null;
}

/** What the door will serve those bytes as, or null when the extension is not on the list. */
export function typeForPath(path: string): string | null {
  const ext = extensionOf(path);
  return ext ? (PUBLISH_TYPES[ext] ?? null) : null;
}

/** Why this path cannot be published, in the person's words. `null` when it can. */
export function pathProblem(path: string): string | null {
  if (!path || path.length > PUBLISH_MAX_PATH) return `${path || "(no name)"}: a path is at most ${PUBLISH_MAX_PATH} characters.`;
  const segments = path.split("/");
  if (segments.length > PUBLISH_MAX_DEPTH) return `${path}: a published path is at most ${PUBLISH_MAX_DEPTH} folders deep.`;
  for (const segment of segments) {
    if (!segment || !SEGMENT_RE.test(segment)) {
      return `${path}: a published path is letters, digits, dot, dash and underscore, separated by /.`;
    }
    // A LEADING DOT IS THE ONE PEOPLE FORGET, and `..` is a segment the shape above happily allows
    // (a dot is a legal character in a name). The traversal and the hidden file are the same rule.
    if (segment.startsWith(".")) return `${path}: nothing whose name starts with a dot is published.`;
  }
  if (!typeForPath(path)) {
    return `${path}: that kind of file cannot be published. Static files only, markup, styles, scripts, pictures, fonts and data.`;
  }
  return null;
}

/** Where published sites live when the host does not say (`GET /config` → `embedOrigin`). */
export const DEFAULT_EMBED_ORIGIN = "https://mini.0-0.chat";

/**
 * WHAT A PERSON WITH NO SITE LINK IS TOLD. Publishing hangs off the ref, and the ref becomes a site
 * link when the script tag is on a website and the app is claimed, so the refusal points at the
 * step that does that rather than at an error code.
 */
export const NO_SITE_LINK_LINE =
  "this agent has no site link yet. Paste its script tag on your website and claim it, the " +
  '"Paste one line" step on the landing (/#install), and a published folder lives under that link.';

// ── The manifest ────────────────────────────────────────────────────────────────────────────────

export interface ManifestFile {
  /** Relative to the folder being published: `index.html`, `assets/app.css`. */
  path: string;
  contentType: string;
  base64: string;
  bytes: number;
}

export type ManifestResult =
  | { ok: true; files: ManifestFile[]; bytes: number }
  | { ok: false; code: "not_a_folder" | "dot_folder" | "empty" | "too_many" | "too_large" | "bad_file"; message: string };

/** A segment nothing publishes: the workspace's own bookkeeping, at any depth. */
function isDotted(path: string): boolean {
  return path.split("/").some((segment) => segment.startsWith("."));
}

/** `1.2 MB`, for a sentence a person reads before saying yes. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Read a workspace folder into the manifest the door takes.
 *
 * THE SAME WALK `serve` USES: `fs.walk`, every file under the folder, sorted, because the whole
 * promise of this command is that what a person saw on `/~/3000/` is what goes up. The one
 * difference is the dot rule: `serve` will hand `/~/3000/.env` to a page in this tab, which is the
 * person's own browser; a publish puts it on the public web under their own link, and nothing named
 * `.something` was written to be read by a stranger.
 */
export async function buildSiteManifest(
  fs: AgentFs,
  dir: string,
  opts: { maxBytes?: number; maxFiles?: number } = {},
): Promise<ManifestResult> {
  const maxBytes = opts.maxBytes ?? PUBLISH_MAX_BYTES;
  const maxFiles = opts.maxFiles ?? PUBLISH_MAX_FILES;
  const root = dir.replace(/\/+$/, "");
  if (isDotted(root)) {
    return { ok: false, code: "dot_folder", message: `${displayPath(root)} is a hidden folder, and hidden folders are not published.` };
  }
  const stat = await fs.stat(root);
  if (!stat || stat.kind !== "dir") {
    return { ok: false, code: "not_a_folder", message: `${displayPath(root)}: not a folder here.` };
  }

  const files: ManifestFile[] = [];
  let bytes = 0;
  for await (const entry of fs.walk(root)) {
    // `walk` yields paths relative to the FS ROOT, so the folder's own prefix comes off here and
    // what is left is the path a visitor will ask the site Worker for.
    if (!entry.path.startsWith(`${root}/`)) continue;
    const rel = entry.path.slice(root.length + 1);
    if (!rel || isDotted(rel)) continue;
    let content: Uint8Array;
    try {
      content = await fs.readFile(entry.path);
    } catch {
      // One unreadable file must not cost the whole publish; it is simply not in the manifest, and
      // the person is told how many files ARE going before anything is sent.
      continue;
    }
    const problem = pathProblem(rel);
    // REFUSED BY NAME rather than left out: a site published without the one file whose name this
    // door will not take is a site that is missing a page, and nothing said so.
    if (problem) return { ok: false, code: "bad_file", message: problem };
    bytes += content.byteLength;
    files.push({ path: rel, contentType: typeForPath(rel) ?? "application/octet-stream", base64: toBase64(content), bytes: content.byteLength });
    if (files.length > maxFiles) {
      return {
        ok: false,
        code: "too_many",
        message: `${displayPath(root)} holds more than ${maxFiles} files, which is the ceiling for one publish.`,
      };
    }
    if (bytes > maxBytes) {
      return {
        ok: false,
        code: "too_large",
        message: `${displayPath(root)} is over ${formatBytes(maxBytes)}, which is the ceiling for one publish. Leave something out.`,
      };
    }
  }

  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if (!files.length) return { ok: false, code: "empty", message: `there is nothing in ${displayPath(root)} to publish.` };
  return { ok: true, files, bytes };
}

/** `workspace/projects/site` → `/projects/site`, which is what the shell and the person call it. */
export function displayPath(dir: string): string {
  if (dir === WORKSPACE_ROOT) return "/";
  return dir.startsWith(`${WORKSPACE_ROOT}/`) ? `/${dir.slice(WORKSPACE_ROOT.length + 1)}` : dir;
}

/**
 * The slug a folder publishes as when nobody says otherwise: its own name, lower-cased, with
 * everything the grammar does not allow folded to a dash. The workspace root, and any name that
 * folds to nothing, publish as `site`.
 */
export function slugFor(dir: string): string {
  const trimmed = dir.replace(/\/+$/, "");
  // The workspace root is not called `workspace` out there: it is somebody's site.
  if (trimmed === WORKSPACE_ROOT) return "site";
  const name = trimmed.split("/").pop() ?? "";
  const folded = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63)
    .replace(/-+$/g, "");
  return PUBLISH_SLUG_RE.test(folded) ? folded : "site";
}

/** Why this slug cannot be used, in the person's words. `null` when it can. */
export function slugProblem(slug: string): string | null {
  if (!slug) return "a site needs a name: `publish ./dir --as my-site`.";
  if (!PUBLISH_SLUG_RE.test(slug)) {
    return `"${slug}" is not a site name this can use, lower case letters, digits and dashes, up to 63 characters.`;
  }
  return null;
}

/** `<embedOrigin>/p/<ref>/<slug>/`, with the trailing slash the site Worker redirects to anyway. */
export function publishedUrl(embedOrigin: string, ref: string, slug: string): string {
  return `${embedOrigin.replace(/\/+$/, "")}/p/${ref}/${slug}/`;
}

// ── The publisher ───────────────────────────────────────────────────────────────────────────────

/** What the shell prints and what the tool answers with. `url` only when something is published. */
export interface PublishResult {
  ok: boolean;
  message: string;
  url?: string;
  files?: number;
  bytes?: number;
}

/** The question, as the person is asked it. Returning false sends nothing. */
export interface PublishConfirm {
  (request: { question: string; dir: string; slug: string; files: number; bytes: number; url: string }): Promise<boolean>;
}

export interface PublisherDeps {
  /**
   * This agent's ref and its signed client, or `null` when it has no claimed site link yet.
   *
   * ASYNC, AND ONE CALL FOR BOTH: the ref and the app memo are read from IndexedDB, and asking for
   * them separately is how a publisher ends up with a ref and no client. `null` is not an error, it
   * is the ordinary state of an agent nobody has put on a website, and `NO_SITE_LINK_LINE` is what
   * the person is told.
   */
  open(): Promise<{ ref: string; client: RegistryClient } | null>;
  confirm: PublishConfirm;
}

export interface Publisher {
  /** The filesystem comes per call: the shell has its own, and a tool is handed one by the runtime. */
  publish(input: { fs: AgentFs; dir: string; slug?: string }): Promise<PublishResult>;
  list(): Promise<PublishResult>;
  remove(slug: string): Promise<PublishResult>;
}

/** The per-slug latch of the header note. Module state, per tab, never persisted. */
const approvedSlugs = new Set<string>();

/** A Restore and a test both need the latch back at empty; nothing in the app calls it otherwise. */
export function forgetPublishApprovals(): void {
  approvedSlugs.clear();
}

export function createPublisher(deps: PublisherDeps): Publisher {
  /** The host's own origin for published sites, asked once and remembered for this publisher. */
  let origin: string | null = null;
  async function embedOrigin(client: RegistryClient): Promise<string> {
    if (origin) return origin;
    const answer = await client.embedOrigin();
    origin = (answer.ok && answer.value) || DEFAULT_EMBED_ORIGIN;
    return origin;
  }

  /** The two things every call needs, or the sentence that says there is no site link yet. */
  async function door(): Promise<{ ok: true; ref: string; client: RegistryClient } | { ok: false; message: string }> {
    const open = await deps.open();
    return open ? { ok: true as const, ...open } : { ok: false as const, message: NO_SITE_LINK_LINE };
  }

  /** A refusal from the wire, as one line. The host's own sentence, never a code on its own. */
  function refused(result: Refusal): PublishResult {
    return { ok: false, message: `${result.message} (${result.code})` };
  }

  return {
    async publish(input) {
      const open = await door();
      if (!open.ok) return { ok: false, message: open.message };

      const slug = input.slug ?? slugFor(input.dir);
      const problem = slugProblem(slug);
      if (problem) return { ok: false, message: problem };

      const manifest = await buildSiteManifest(input.fs, input.dir);
      if (!manifest.ok) return { ok: false, message: manifest.message };

      const url = publishedUrl(await embedOrigin(open.client), open.ref, slug);
      const dir = displayPath(input.dir);
      if (!approvedSlugs.has(slug)) {
        const yes = await deps.confirm({
          question: `Publish ${manifest.files.length} file${manifest.files.length === 1 ? "" : "s"} from ${dir} at ${url}?`,
          dir,
          slug,
          files: manifest.files.length,
          bytes: manifest.bytes,
          url,
        });
        if (!yes) return { ok: false, message: "nothing was published." };
        approvedSlugs.add(slug);
      }

      // `contentType` is deliberately NOT sent: the door derives the served type from the extension
      // and CHECKS a declared one against its own spelling, so a value here can only agree or refuse
      // the publish. `pathProblem` already made sure every extension is one it takes.
      const sent = await open.client.putPublish(
        slug,
        manifest.files.map((f) => ({ path: f.path, base64: f.base64 })),
      );
      if (!sent.ok) {
        // A quota refusal is the host's sentence and nothing else: only the host knows what this
        // person has already used, and a number invented here would be a number that goes stale.
        return refused(sent);
      }
      const answer: PublishAnswer = sent.value;
      const live = answer.url || url;
      return {
        ok: true,
        url: live,
        files: answer.files || manifest.files.length,
        bytes: answer.bytes || manifest.bytes,
        message:
          `published ${answer.files || manifest.files.length} file${(answer.files || manifest.files.length) === 1 ? "" : "s"} ` +
          `(${formatBytes(answer.bytes || manifest.bytes)}) as ${slug}\n  ${live}\n` +
          `that URL is public and stays until you \`publish --remove ${slug}\`.`,
      };
    },

    async list() {
      const open = await door();
      if (!open.ok) return { ok: false, message: open.message };
      const answer = await open.client.listPublish();
      if (!answer.ok) return refused(answer);
      const listed: PublishList = answer.value;
      if (!listed.sites.length) return { ok: true, message: "nothing is published yet. `publish ./dir` puts a folder up." };
      const base = await embedOrigin(open.client);
      const lines = listed.sites.map(
        (row) =>
          `${row.slug.padEnd(20)} ${String(row.files).padStart(4)} files  ${formatBytes(row.bytes).padStart(9)}  ` +
          `${row.url || publishedUrl(base, open.ref, row.slug)}`,
      );
      // The standing quota, when the host says one: what a person needs before they publish the next
      // site is how much room is left, not how much this one took.
      if (listed.quotaBytes) lines.push(`${formatBytes(listed.bytes)} of ${formatBytes(listed.quotaBytes)} published.`);
      return { ok: true, message: lines.join("\n") };
    },

    async remove(slug) {
      const problem = slugProblem(slug);
      if (problem) return { ok: false, message: problem };
      const open = await door();
      if (!open.ok) return { ok: false, message: open.message };
      const url = publishedUrl(await embedOrigin(open.client), open.ref, slug);
      // Taking a site down is asked about too, and is NEVER latched: the yes that publishes a slug
      // is not a yes to withdrawing it, and a person who has sent that link to somebody should hear
      // about it going away.
      const yes = await deps.confirm({
        question: `Take down the site at ${url}?`,
        dir: "",
        slug,
        files: 0,
        bytes: 0,
        url,
      });
      if (!yes) return { ok: false, message: `${slug} is still published.` };
      const answer = await open.client.deletePublish(slug);
      // A 404 is "there is nothing of yours there", which is the state the person asked for: the
      // worker answers it for a slug that was never published and for one already gone.
      if (!answer.ok && answer.status !== 404) return refused(answer);
      approvedSlugs.delete(slug);
      return { ok: true, message: `${slug} is no longer published.` };
    },
  };
}
