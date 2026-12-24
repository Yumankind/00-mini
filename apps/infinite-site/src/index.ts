/**
 * infinite-site — the static Worker that serves the embed loader and the owned agent's PWA.
 *
 * WHY there is a Worker at all, when everything it serves is a file: the snippet is
 * `<script async src="https://<host>/e/<ref>.js">`, and the ref is minted OFFLINE in the owner's
 * browser. The server does not know it, must not have to know it, and there can never be a
 * file per ref. So one route rewrites every `/e/<anything>.js` to the single built `e.js`. That is
 * the whole of the server side of level 0 — no database, no registry, no request that knows who is
 * asking.
 *
 * Everything else is either a real file (served by the asset layer before this code runs) or an
 * SPA route of the PWA, which gets index.html — with that route's title, description, canonical URL
 * and share tags written into it (`src/route-meta.ts`), because the readers that never run the app
 * (unfurlers, crawlers, the embed's own page reader) would otherwise see the landing's on every page.
 *
 * `/litert/*` is the same door for the weights, so a deploy may point `modelBaseUrl` at its own
 * origin (`https://<site>/litert`) and have the service worker keep those too. `dl.0-0.chat` stays
 * the default; this is its same-origin twin, not its replacement. `/onnx/*` (2026-09-11) and
 * `/webllm/*` (2026-09-12) are the same door again for the other two runtimes' weights.
 *
 * Every prefix is answered BEFORE the SPA fallback and never by the asset layer — no such file
 * exists in `public/`, and without this an embedded `<script>` for a 27 MB wasm would get
 * index.html. R2 is read-only here: a GET, a HEAD, a Range, an If-None-Match, and nothing else.
 *
 * AND IT NOW DECIDES THE CROSS-ORIGIN POLICY. The PWA is cross-origin isolated so that a script in
 * the power shell can have a synchronous filesystem (`SharedArrayBuffer` + `Atomics.wait`, which the
 * browser hands out only to an isolated page). Isolation is two headers on the DOCUMENT, and the
 * asset layer sends neither — which is why `assets.run_worker_first` is now on in wrangler.jsonc and
 * this Worker answers every request, `/` and `/sw.js` included. Which header goes on which route is
 * `src/headers.ts`, alone, so it can be tested without a deploy.
 *
 * AND `/p/<ref>/<slug>/…`, A FOLDER SOMEBODY PUBLISHED, from a SECOND bucket (`infinite-public`,
 * bound as `INFINITE_BUCKET`). `publish ./dir` in the power shell PUTs the folder through the signed
 * door on the registry worker, which writes `publish/<ref>/<slug>/<path>`; this Worker reads it back
 * at the embed origin. `src/publish-site.ts` is a copy of that worker's own `servePublishedFrom`,
 * same keys, same index rule, same headers, including the `sandbox` CSP that keeps a published page
 * out of this origin's storage.
 */

import { demoModuleSource, rewriteForDemo } from "./demo-module.js";
import { loaderFor } from "./embed-mode.js";
import { applyCrossOrigin, kindFor } from "./headers.js";
import { HUMAN_PATH, humanCheckHeaders, humanCheckPage } from "./human-check.js";
import { PUBLISH_PREFIX, servePublishedPath } from "./publish-site.js";
import { injectRouteMeta, isKnownRoute, routeMeta } from "./route-meta.js";
import {
  PROXY_ACCEPT,
  PROXY_MAX_BYTES,
  PROXY_MAX_REDIRECTS,
  PROXY_PATH,
  PROXY_TIMEOUT_MS,
  PROXY_USER_AGENT,
  decideProxy,
  isTextual,
  publicHttpsTarget,
} from "./fetch-proxy.js";

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  /**
   * The public bucket `00-downloads` (scripts/publish-litert-models.sh fills it). Typed
   * structurally rather than as `R2Bucket`: this folder has no node_modules and therefore no
   * `@cloudflare/workers-types`, the same reason `ASSETS` is spelled out above.
   */
  MODELS: R2Like;
  /**
   * `infinite-public`, the registry worker's own bucket, where a published folder lands under
   * `publish/<ref>/<slug>/<path>`.
   * The binding carries the worker's own name so the two sides are grep-able as one thing. READ-ONLY
   * here, exactly as `MODELS` is: `get`, and nothing else.
   *
   * OPTIONAL, and that is deliberate. A deployment that has not turned the feature on has no such
   * binding, and `/p/…` must then answer 404 rather than throw a 1101 with a stack in it, the same
   * tolerance every other optional surface here has.
   */
  INFINITE_BUCKET?: R2Like;
  /**
   * The registry's base: a workspace app whose chat is off gets `w.js` instead of
   * `e.js` (`src/embed-mode.ts`). A plain var, public by nature (every snippet's settings door is under it).
   * Unset, every snippet gets `e.js`, which honours the chat switch itself.
   */
  INFINITE_API_BASE?: string;
}

interface R2Range {
  offset: number;
  length: number;
}

interface R2Head {
  size: number;
  httpEtag: string;
  httpMetadata?: { contentType?: string };
  writeHttpMetadata(headers: Headers): void;
}

interface R2Body extends R2Head {
  body: ReadableStream;
}

interface R2Like {
  head(key: string): Promise<R2Head | null>;
  get(key: string, options?: { range?: R2Range }): Promise<R2Body | null>;
}

/**
 * The loader's file name: a ref or, since website chat
 * phase 2 (2026-09-25), a workspace app's id (`iaa_…`, the short snippet `<script async src="…/e/iaa_<id>.js">`).
 * Both get the same public `e.js`, which reads its own name. Anything else is not a loader URL.
 */
const EMBED_PATH = /^\/e\/[A-Za-z0-9_-]{4,80}\.js$/;

const immutable = "public, max-age=31536000, immutable";
const shortLived = "public, max-age=300";
const revalidate = "public, no-cache";

const HASHED_CHUNK = /^\/m\/[\w.-]+-[\w-]{8}\.js$/;

/**
 * A file the asset layer HAS: a 200, or a 304 to a browser that already holds this deploy's bytes.
 * Until 2026-09-27 every branch here asked `.ok`, so a revalidating browser (any `If-None-Match`, which
 * `no-cache` makes every load, and `max-age=300` made every load after five minutes) was told the loader
 * "is not built" (503) and a lazy module was "missing" (404): the embed broke for returning visitors.
 */
const servable = (res: Response): boolean => res.ok || res.status === 304;
const fontLived = "public, max-age=86400";

/**
 * MUST TRACK `@mediapipe/tasks-genai` IN packages/agent-models (its `LITERT_VERSION`, and the
 * version pinned in that package's package.json). The runtime's loader `.js` and its `.wasm` are one
 * build: serving a mismatched pair fails at instantiation, not at the fetch, which is a much worse
 * error to read. Bumping the dependency there means bumping this line and re-running
 * `scripts/publish-litert-models.sh`, which puts the new folder in the bucket beside the old one.
 */
const MEDIAPIPE_VERSION = "0.10.29";

const MEDIAPIPE_WASM_PREFIX = "/mediapipe/genai/wasm/";
/** The whole of that folder at 0.10.29. A closed list, because a name is not a place to be creative. */
const MEDIAPIPE_WASM_FILES = new Set([
  "genai_wasm_internal.js",
  "genai_wasm_internal.wasm",
  "genai_wasm_module_internal.js",
  "genai_wasm_module_internal.wasm",
  "genai_wasm_nosimd_internal.js",
  "genai_wasm_nosimd_internal.wasm",
]);

/**
 * THE THIRD LOCAL RUNTIME'S WEIGHTS (2026-09-11). `/onnx/<org>/<repo>/<path>` is the same read-only
 * R2 door as `/litert/*`, for a Transformers.js model — which is not one bundle but FIFTEEN files
 * under a repo path, two of them 1.5 GB (packages/agent-models/src/transformers.ts,
 * `GEMMA_4_E2B_ONNX_FILES`). So unlike `/litert/`, which is flat, this prefix carries the repo's own
 * relative layout, and the allow-list is a SHAPE rather than a list of names: the catalogue is
 * published from the Mac and a new repo must not need a deploy here.
 *
 * `org/repo/file` or `org/repo/subfolder/file`, and nothing deeper — the `onnx/` subfolder is the only
 * one any of these repos uses, and a shape that allowed arbitrary depth would be a shape that allowed
 * a key nobody meant to publish.
 *
 * NOT to be confused with `/ort/`, which is ONNX Runtime Web's own wasm: that is under 25 MiB, so it
 * ships as an ordinary static asset from `public/` and this Worker has no route for it.
 */
const ONNX_PREFIX = "/onnx/";
const ONNX_ASSET = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\/(?:[A-Za-z0-9._-]+\/)?[A-Za-z0-9._-]+$/;

/**
 * THE PHONE TIER'S WEIGHTS AND LIBRARIES (2026-09-12). `/webllm/*` is the same read-only R2 door,
 * for web-llm — which fetches a model directory the way the Hugging Face Hub serves one, because its
 * own `cleanModelUrl` appends `resolve/main/` to any base that is not already a Hub resolve URL. So
 * the published keys carry that segment (`webllm/<model-id>/resolve/main/<file>`) and the shape below
 * has to allow it; `scripts/publish-webllm-models.sh` is what writes them.
 *
 * An allow-list by SHAPE, like `/onnx/`, and for the same reason: `WEBLLM_CATALOG` in
 * `@00/agent-models` grows a row without a deploy here. Two shapes, and nothing else:
 *   · `<model-id>/resolve/main/<file>` — the weights, one directory deep and no deeper;
 *   · `libs/<file>.wasm`              — the compiled libraries, flat;
 * plus `catalog.json` and `LICENSES.md`, the two sidecars a publish writes.
 */
const WEBLLM_PREFIX = "/webllm/";
const WEBLLM_ASSET = /^[A-Za-z0-9._-]+\/resolve\/main\/[A-Za-z0-9._-]+$/;
const WEBLLM_LIB = /^libs\/[A-Za-z0-9._-]+\.wasm$/;
const WEBLLM_SIDECARS = new Set(["catalog.json", "LICENSES.md"]);

/**
 * THE PREFIXES THAT HOLD BUILT FILES, AND WHY A MISS UNDER ONE IS A 404 AND NEVER THE SHELL
 * (2026-09-18).
 *
 * Every deploy renames the hashed chunks under `/assets/`. A tab that was opened before the deploy
 * still holds the PREVIOUS build's index, so it asks for the previous `node-runtime-worker-<hash>.js`
 * the first time somebody runs `node` — and until today the SPA fallback answered that with
 * index.html and a 200. A `new Worker(url, { type: "module" })` handed an HTML document fails with an
 * ErrorEvent that carries NO message at all, which surfaced in the tab as `node: the script's Worker
 * failed` on every call for the rest of that page's life. Six deploys in one day is all it took for
 * the agent in the tab to conclude that `node` does not work.
 *
 * So: a miss under a build prefix is `404 text/plain`, which is what `import()`, `new Worker()`,
 * `fetch` and the service worker can all read as "gone" — and `apps/infinite/src/power/js-runner.ts`
 * turns it into the one sentence that is actually true, "reload the page".
 *
 * `/m/` and `/esbuild/` are here for the same reason and not by analogy: `/m/<name>.js` is a lazy
 * module the embed loads with `import()`, and `/esbuild/<version>/esbuild.wasm` is a wasm binary
 * whose version is in its path. HTML is the wrong answer to all three, always.
 */
const BUILD_ASSET_PREFIXES = ["/assets/", "/m/", "/esbuild/", "/ort/"];

const LITERT_PREFIX = "/litert/";
/**
 * The weights, whose names this Worker deliberately does NOT know: the catalogue is published from
 * the Mac and grows a row without a deploy here, so the shape is the allow-list and R2's own
 * miss is the answer for everything else. Flat keys only — no slash, no dot-segment, no traversal.
 */
const LITERT_ASSET = /^[A-Za-z0-9._-]+\.(?:task|litertlm)$/;
/** The three files that travel with them: the index, Google's notice, and the Gemma terms. */
const LITERT_SIDECARS = new Set(["catalog.json", "NOTICE.txt", "GEMMA_TERMS.md"]);

/** What the mirror stores, when it stored no content-type of its own. */
const TYPE_BY_EXT: Record<string, string> = {
  ".wasm": "application/wasm",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".task": "application/octet-stream",
  ".litertlm": "application/octet-stream",
  ".onnx": "application/octet-stream",
  // An ONNX external-data blob has no extension at all after `.onnx_data`, so it falls through to the
  // octet-stream default below; named here for the reader rather than for the lookup.
  ".onnx_data": "application/octet-stream",
  ".jinja": "text/plain; charset=utf-8",
};

/** The R2 key behind a mirrored path, and how long it may be held. `null` = not one of ours. */
function mirrorTarget(pathname: string): { key: string; cacheControl: string } | null {
  if (pathname.startsWith(MEDIAPIPE_WASM_PREFIX)) {
    const name = pathname.slice(MEDIAPIPE_WASM_PREFIX.length);
    if (!MEDIAPIPE_WASM_FILES.has(name)) return null;
    return { key: `mediapipe/genai/${MEDIAPIPE_VERSION}/wasm/${name}`, cacheControl: immutable };
  }
  if (pathname.startsWith(LITERT_PREFIX)) {
    const name = pathname.slice(LITERT_PREFIX.length);
    if (!LITERT_ASSET.test(name) && !LITERT_SIDECARS.has(name)) return null;
    // The catalogue gains a row when a publish adds one, so it is the single short-lived key here;
    // a weight is content-named and never changes under its own name.
    return { key: `litert/${name}`, cacheControl: name === "catalog.json" ? shortLived : immutable };
  }
  if (pathname.startsWith(ONNX_PREFIX)) {
    const name = pathname.slice(ONNX_PREFIX.length);
    // The shape permits `..` as a segment (a dot is a legal character in a file name), so it is
    // refused by name — a traversal is the one thing an allow-list-by-shape must still say no to.
    if (name.includes("..") || !ONNX_ASSET.test(name)) return null;
    // Every file under here is content-addressed by its repo revision in the published key, so none
    // of them ever changes under its own name. There is no `catalog.json` on this prefix: the ONNX row
    // is listed in `litert/catalog.json` beside the LiteRT ones, because the app joins ONE catalogue.
    return { key: `onnx/${name}`, cacheControl: immutable };
  }
  if (pathname.startsWith(WEBLLM_PREFIX)) {
    const name = pathname.slice(WEBLLM_PREFIX.length);
    // A dot is a legal character in both shapes, so `..` is refused by name rather than by shape —
    // the same traversal guard `/onnx/` needs, for the same reason.
    if (name.includes("..")) return null;
    if (WEBLLM_SIDECARS.has(name)) return { key: `webllm/${name}`, cacheControl: shortLived };
    if (!WEBLLM_ASSET.test(name) && !WEBLLM_LIB.test(name)) return null;
    // A shard and a library are both content of a pinned commit, republished under the same name only
    // if the upstream bytes were identical; neither ever changes under its own name.
    return { key: `webllm/${name}`, cacheControl: immutable };
  }
  return null;
}

/** A path under one of the built prefixes above. Exported so the test reads the same list. */
export function isBuildAsset(pathname: string): boolean {
  return BUILD_ASSET_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * Is this request asking for a PAGE?
 *
 * The SPA fallback exists for the app's client-side routes (`/app`, `/demo`, `/e/…` as a page), and
 * for nothing else: a subresource that misses wants a status code, not a document. `sec-fetch-mode`
 * is the browser's own word for it and every browser this app supports sends it; `accept` is the
 * older road (and the one `curl -H` can take); and a path with no file extension is the last one,
 * because a client-side route is a path and a file is a name with a suffix.
 */
export function isNavigation(headers: { get(name: string): string | null }, pathname: string): boolean {
  const mode = headers.get("sec-fetch-mode");
  if (mode) return mode === "navigate";
  if ((headers.get("accept") ?? "").includes("text/html")) return true;
  const last = pathname.slice(pathname.lastIndexOf("/") + 1);
  return !/\.[A-Za-z0-9]{1,10}$/.test(last);
}

/**
 * THE SHELL, WITH THIS ROUTE'S WORDS IN IT (2026-09-25, `src/route-meta.ts`).
 *
 * Every shell this Worker returns goes through here, so the title, the description, the canonical
 * URL and the share tags an unfurler or the embed's page reader sees are the route's own and not the
 * landing's. Only the body and the two headers that describe the BYTES change; the caller keeps
 * deciding cache-control and the isolation policy exactly as it did.
 *
 * `etag` and `content-length` go when the body changed, and only then. The length is plainly wrong
 * for a rewritten body. The tag is worse than wrong: it is the asset layer's tag for index.html, so
 * a browser revalidating `/features` with it would be told "unchanged" about a document it never
 * received. `/`, whose words are the file's own, comes out byte-for-byte what was built and keeps
 * both, so its revalidation still costs nothing.
 */
async function withRouteMeta(response: Response, pathname: string): Promise<{ body: string; headers: Headers }> {
  const headers = new Headers(response.headers);
  const built = await response.text();
  const body = injectRouteMeta(built, routeMeta(pathname));
  if (body !== built) {
    headers.delete("etag");
    headers.delete("content-length");
  }
  return { body, headers };
}

/**
 * The request's own headers minus the two that make the asset layer answer 304. The SPA fallback
 * asks for "/" on behalf of some OTHER path, so a validator the browser holds for `/features` is not
 * a statement about "/" — and a 304 there is not `ok`, so it would fall through to the plain-text
 * 404 at the bottom of `fetch`.
 */
function unconditional(headers: Headers): Headers {
  const out = new Headers(headers);
  out.delete("if-none-match");
  out.delete("if-modified-since");
  return out;
}

/** The one refusal shape for a file this deploy does not have. Never HTML, never cached for long. */
function missing(): Response {
  return new Response("not found\n", {
    status: 404,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      // A chunk that is gone is gone for good (its name carries the build), but a name that misses
      // today may exist after the next deploy, so this is short-lived rather than immutable.
      "cache-control": "public, max-age=60",
      "x-content-type-options": "nosniff",
    },
  });
}

/**
 * One byte range, or `"unsatisfiable"` (→ 416), or `null` for "serve the whole thing". A multi-range
 * request lands on `null` on purpose: answering the whole object is a legal reply to a Range this
 * server does not speak, and the alternative is a multipart body nobody here needs.
 */
function parseRange(header: string | null, size: number): R2Range | "unsatisfiable" | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (rawStart === "" && rawEnd === "") return null;
  if (rawStart === "") {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return "unsatisfiable";
    const length = Math.min(suffix, size);
    return { offset: size - length, length };
  }
  const start = Number(rawStart);
  if (!Number.isFinite(start) || start >= size) return "unsatisfiable";
  const end = rawEnd === "" ? size - 1 : Math.min(Number(rawEnd), size - 1);
  if (!Number.isFinite(end) || end < start) return "unsatisfiable";
  return { offset: start, length: end - start + 1 };
}

/** `If-None-Match`, list and `*` and weak tags included. R2 hands back a strong tag; a resumed
 *  download may hand it back weakened by a proxy, so both are compared unquoted and unweakened. */
function etagMatches(header: string | null, etag: string): boolean {
  if (!header) return false;
  const bare = (tag: string) => tag.trim().replace(/^W\//, "").replace(/^"|"$/g, "");
  const mine = bare(etag);
  return header.split(",").some((tag) => tag.trim() === "*" || bare(tag) === mine);
}

/**
 * Read one mirrored object out of R2 and answer it as a file server would. The Worker streams the
 * body straight through, so the 25 MiB static-asset cap that put these here does not apply again.
 */
async function serveMirrored(request: Request, bucket: R2Like, key: string, cacheControl: string): Promise<Response> {
  // HEAD first, always: it is what makes a correct 416 and a correct `content-range` possible (both
  // need the full size before the read), and for a HEAD request it is the whole answer — a 27 MB
  // body is never fetched to be thrown away.
  const head = await bucket.head(key);
  if (!head) return new Response("not found", { status: 404 });

  const base = (): Headers => {
    const headers = new Headers();
    head.writeHttpMetadata(headers); // content-type/encoding/language as the mirror stored them
    const ext = key.slice(key.lastIndexOf("."));
    if (!headers.get("content-type")) headers.set("content-type", TYPE_BY_EXT[ext] ?? "application/octet-stream");
    headers.set("cache-control", cacheControl); // ours, not the object's
    headers.set("etag", head.httpEtag);
    headers.set("accept-ranges", "bytes");
    // The bucket itself answers any origin, and so does its twin:
    // a self-hosted PWA may point VITE_LITERT_WASM_BASE or its modelBaseUrl at this host.
    headers.set("access-control-allow-origin", "*");
    headers.set("access-control-expose-headers", "content-length, content-range, accept-ranges, etag");
    headers.set("x-content-type-options", "nosniff");
    // These are published to be fetched from anywhere, and under this origin's own COEP they are
    // also fetched by an isolated page — `cross-origin` is the header that permits both.
    applyCrossOrigin(headers, key, "mirror");
    return headers;
  };

  if (etagMatches(request.headers.get("if-none-match"), head.httpEtag)) {
    return new Response(null, { status: 304, headers: base() });
  }

  const range = parseRange(request.headers.get("range"), head.size);
  if (range === "unsatisfiable") {
    const headers = base();
    headers.set("content-range", `bytes */${head.size}`);
    return new Response(null, { status: 416, headers });
  }

  // A HEAD answers with exactly the headers the GET would carry — a ranged one included, so a
  // resuming downloader that probes with HEAD reads the same 206 and `content-range` it will get.
  if (request.method === "HEAD") {
    const headers = base();
    if (range) {
      headers.set("content-range", `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`);
      headers.set("content-length", String(range.length));
      return new Response(null, { status: 206, headers });
    }
    headers.set("content-length", String(head.size));
    return new Response(null, { status: 200, headers });
  }

  const object = await bucket.get(key, range ? { range } : undefined);
  if (!object) return new Response("not found", { status: 404 }); // deleted between the two calls
  const headers = base();
  if (range) {
    headers.set("content-range", `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`);
    headers.set("content-length", String(range.length));
    return new Response(object.body, { status: 206, headers });
  }
  headers.set("content-length", String(head.size));
  return new Response(object.body, { status: 200, headers });
}

// ── `/~fetch`, the read-only reader of other websites (src/fetch-proxy.ts, README "The read-only
//    fetch proxy") ────────────────────────────────────────────────────────────────────────────────

/** Every answer this route gives carries the same shape of headers; only the body and the cap move. */
function proxyHeaders(cacheSeconds: number, contentType: string): Headers {
  const headers = new Headers({
    "content-type": contentType,
    "cache-control": `public, max-age=${cacheSeconds}`,
    // The bytes are somebody else's page. `inline` plus `nosniff` says "render as the type I named",
    // and the sandbox CSP drops whatever HTML comes back into an OPAQUE origin — so a page fetched
    // through here can never reach this origin's storage (the whole agent lives in that storage),
    // even if a person somehow lands on this URL as a top-level document.
    "content-disposition": "inline",
    "x-content-type-options": "nosniff",
    "content-security-policy": "sandbox; default-src 'none'",
    // Nothing else may read this route's answers from another page: this is the app's own door.
    "access-control-allow-origin": "null",
  });
  // `asset` in the vocabulary of headers.ts: this origin's own bytes, CORP `same-origin`.
  return applyCrossOrigin(headers, PROXY_PATH, "asset");
}

/** A refusal, and never cached for longer than a minute — the rules behind it can change on a deploy. */
function proxyRefusal(status: number, reason: string): Response {
  return new Response(`${reason}\n`, { status, headers: proxyHeaders(60, "text/plain; charset=utf-8") });
}

/**
 * Read at most `PROXY_MAX_BYTES` and then STOP READING — the stream is cancelled rather than drained,
 * so a 4 GB "text/plain" does not become 4 GB of egress on the way to being thrown away.
 */
async function readCapped(body: ReadableStream<Uint8Array> | null): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  if (!body) return { bytes: new Uint8Array(0), truncated: false };
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    const room = PROXY_MAX_BYTES - total;
    if (value.byteLength >= room) {
      chunks.push(value.subarray(0, room));
      total += room;
      truncated = true;
      await reader.cancel().catch(() => {});
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return { bytes, truncated };
}

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

async function serveProxy(request: Request, siteOrigin: string): Promise<Response> {
  const decision = decideProxy({ method: request.method, url: request.url, headers: request.headers }, siteOrigin);
  if (decision.kind === "refuse") return proxyRefusal(decision.status, decision.reason);

  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), PROXY_TIMEOUT_MS);
  try {
    let target = decision.target;
    let upstream: Response;
    for (let hop = 0; ; hop++) {
      upstream = await fetch(target.toString(), {
        method: "GET",
        // Manual, so every hop is re-checked by the same rule the first one was: a chain that ends
        // at an IP literal or on plain http is a chain that stops here.
        redirect: "manual",
        // A FRESH header set: nothing the caller sent is forwarded, so there is no cookie, no
        // authorization and no identity of the person in the request the far side sees.
        headers: { accept: PROXY_ACCEPT, "user-agent": PROXY_USER_AGENT },
        signal: abort.signal,
      });
      if (!REDIRECT_STATUS.has(upstream.status)) break;
      const location = upstream.headers.get("location");
      if (!location) break; // a redirect with nowhere to go is just its own answer
      if (hop >= PROXY_MAX_REDIRECTS) return proxyRefusal(508, `more than ${PROXY_MAX_REDIRECTS} redirects`);
      const next = publicHttpsTarget(location, target.toString());
      if (!next) return proxyRefusal(403, "that redirect leaves the public https web");
      target = next;
    }

    const contentType = upstream.headers.get("content-type") ?? "";
    if (contentType && !isTextual(contentType)) {
      return proxyRefusal(415, `not text (${contentType.split(";")[0].trim()})`);
    }
    const { bytes, truncated } = await readCapped(upstream.body);
    // Five minutes on an answer, one minute on anything that is not one — a 404 upstream must not
    // be pinned at the edge for the afternoon.
    const headers = proxyHeaders(upstream.ok ? 300 : 60, contentType || "text/plain; charset=utf-8");
    headers.set("x-mini-final-url", target.toString());
    if (truncated) headers.set("x-mini-truncated", "1");
    // `bytes.buffer` and not `bytes`: a Uint8Array is a legal body at runtime, but the DOM types this
    // folder is checked against (it has no @cloudflare/workers-types — see the README) only know
    // `BufferSource`, and the slice is exact because `readCapped` built the array to fit.
    const body = request.method === "HEAD" ? null : (bytes.buffer as ArrayBuffer);
    return new Response(body, { status: upstream.status, headers });
  } catch (err) {
    const message = (err as Error)?.name === "AbortError" ? `no answer in ${PROXY_TIMEOUT_MS / 1000}s` : "could not be reached";
    return proxyRefusal(504, `${decision.target.host} ${message}`);
  } finally {
    clearTimeout(timer);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const mirrored = mirrorTarget(url.pathname);
    const method = request.method === "HEAD" ? "GET" : request.method;

    // A cross-origin `Range` is only safelisted in its simplest form, so the one door that expects
    // ranged reads answers a preflight rather than leaving a self-hoster with an opaque failure.
    if (method === "OPTIONS" && mirrored) {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET, HEAD, OPTIONS",
          "access-control-allow-headers": "range, if-none-match",
          "access-control-max-age": "86400",
        },
      });
    }
    if (method !== "GET") return new Response("method not allowed", { status: 405 });

    // The mirror, BEFORE the asset layer and before the SPA fallback: nothing under these
    // prefixes is a file in public/, and index.html is not a wasm module.
    if (mirrored) return serveMirrored(request, env.MODELS, mirrored.key, mirrored.cacheControl);
    if (
      url.pathname.startsWith(MEDIAPIPE_WASM_PREFIX) ||
      url.pathname.startsWith(LITERT_PREFIX) ||
      url.pathname.startsWith(ONNX_PREFIX) ||
      url.pathname.startsWith(WEBLLM_PREFIX)
    ) {
      // Under a mirrored prefix but not a name we serve. The SPA must never answer here.
      return new Response("not found", { status: 404 });
    }

    // A published folder, BEFORE the asset layer and before the SPA fallback, exactly where
    // `/litert/*` and `/~fetch` sit: nothing under `/p/` is a file in `public/`, and a stylesheet
    // that 404s into index.html is a site that looks broken with nothing to say why. HEAD is served
    // here too (`servePublishedFrom` answers it), so `strip` must not also run over it.
    if (url.pathname.startsWith(PUBLISH_PREFIX)) {
      const published = await servePublishedPath(env.INFINITE_BUCKET, {
        method: request.method,
        pathname: url.pathname,
        ifNoneMatch: request.headers.get("if-none-match"),
      });
      if (published) return published;
    }

    // The read-only reader, BEFORE the SPA fallback — `/~fetch` is not a file and must never come
    // back as index.html, which the agent would then read as if it were the page it asked for.
    if (url.pathname === PROXY_PATH) return serveProxy(request, url.origin);

    // THE HUMAN CHECK'S FRAME (website chat phase 3): BEFORE the asset layer and the SPA, and with none
    // of the shell's isolation headers, which would block Turnstile's own frame (src/human-check.ts).
    if (url.pathname === HUMAN_PATH && (request.method === "GET" || request.method === "HEAD")) {
      const page = new Response(request.method === "HEAD" ? null : humanCheckPage(), { status: 200, headers: humanCheckHeaders() });
      return page;
    }

    const strip = (res: Response): Response =>
      request.method === "HEAD" ? new Response(null, { status: res.status, headers: res.headers }) : res;

    // The loader: one file, every ref.
    if (EMBED_PATH.test(url.pathname)) {
      // THE CHAT OR MONITORING ALONE: a workspace app whose chat is off downloads
      // `w.js`; every doubt is `e.js` (`src/embed-mode.ts`).
      const chosen = await loaderFor(url, env);
      let file = await env.ASSETS.fetch(new Request(new URL(chosen.file, url).toString(), { method: "GET", headers: request.headers }));
      if (!servable(file) && chosen.file !== "/e.js") {
        file = await env.ASSETS.fetch(new Request(new URL("/e.js", url).toString(), { method: "GET", headers: request.headers }));
      }
      if (!servable(file)) return new Response("// the embed is not built", { status: 503, headers: { "content-type": "application/javascript" } });
      const headers = new Headers(file.headers);
      headers.set("content-type", "application/javascript; charset=utf-8");
      // The build is content-addressed by the deploy, not by the ref, so a ref URL cannot be cached
      // for ever; it revalidates on every load, so a deploy reaches every site at once (`revalidate`).
      headers.set("cache-control", revalidate);
      // Public, static and identical for everyone — CORS costs nothing and lets a page fetch it.
      headers.set("access-control-allow-origin", "*");
      headers.set("x-content-type-options", "nosniff");
      // Which loader this is, for somebody reading a network panel. Never anything about the visitor.
      headers.set("x-00-embed", chosen.file === "/w.js" ? "monitor" : "chat");
      // NEVER `same-origin` here: the loader exists to be a `<script>` on somebody else's page.
      applyCrossOrigin(headers, url.pathname, "embed");
      // A browser that holds this deploy's loader asked "changed?" and the asset layer said no: a 304,
      // with the headers above, and no body.
      if (file.status === 304) return new Response(null, { status: 304, headers });
      return strip(new Response(file.body, { status: 200, headers }));
    }

    // `/m/<name>.demo.js` — the lazy module with its registry pointed at THIS origin's `/infinite-demo`,
    // which is what makes `/demo`'s owner view work in production (src/demo-module.ts argues all of it).
    // BEFORE the asset layer, because no such file exists in `public/` and the SPA must never answer here.
    const demoSource = demoModuleSource(url.pathname);
    if (demoSource) {
      const file = await env.ASSETS.fetch(new Request(new URL(demoSource, url).toString(), { method: "GET" }));
      // The demo asks for a module this build does not have. A 404 rather than the shell: the loader
      // `import()`s this URL, and an HTML page arriving as a module is a syntax error with no cause in it.
      if (!file.ok) return new Response("not found", { status: 404 });
      const { source } = rewriteForDemo(await file.text(), url.origin);
      const headers = new Headers({ "content-type": "text/javascript; charset=utf-8" });
      // NEVER `immutable`: this revalidates like the loader itself, for the same reason —
      // the build behind it is content-addressed by the deploy and not by this name.
      headers.set("cache-control", revalidate);
      headers.set("x-content-type-options", "nosniff");
      // The same policy as `/m/*` (`kindFor` answers `embed` for this path too): loaded with a
      // dynamic `import()`, which is a CORS fetch, so the resource policy alone is not enough.
      applyCrossOrigin(headers, url.pathname, "embed");
      return strip(new Response(source, { status: 200, headers }));
    }

    if (url.pathname === "/robots.txt") {
      const headers = new Headers({ "content-type": "text/plain" });
      applyCrossOrigin(headers, url.pathname, "asset");
      // The sitemap is named here as well as answered at its own path: `public/sitemap.xml` lists the
      // two marketing screens, the two demo websites (for other crawlers: the companion's own site
      // file excludes `/demo`) and the knowledge page the companion's own crawl reads (the landing is
      // a single-page app, so a crawl that followed links alone would find the shell and nothing in
      // it). The embed asks for `/sitemap.xml` whatever robots.txt says; this line is for everybody
      // else's crawler.
      return strip(new Response("User-agent: *\nAllow: /\nSitemap: https://mini.0-0.chat/sitemap.xml\n", { headers }));
    }

    // Real files (the PWA's assets, its manifest, its service worker) were already served by the
    // asset layer. What reaches here is either an SPA route or a genuine miss.
    const asset = await env.ASSETS.fetch(request);
    if (servable(asset)) {
      // `/` is the one shell the asset layer serves as a FILE rather than through the fallback below,
      // so it is the one place here that also writes a route's words in (`withRouteMeta`). Its words
      // are the built file's own, so this leaves the bytes — and the ETag — exactly as they were;
      // it runs anyway so that a table edit for `/` cannot be silently skipped by this branch.
      const shell = url.pathname === "/" && asset.status !== 304 && (asset.headers.get("content-type") ?? "").includes("text/html");
      const rewritten = shell ? await withRouteMeta(asset, url.pathname) : null;
      const headers = rewritten ? rewritten.headers : new Headers(asset.headers);
      // The fonts are a vendored version's bytes (`apps/infinite/public/fonts/`): a day, not a year, so a
      // re-vendor reaches every page by tomorrow without a hashed name.
      // Everything else (the embed's fixed-name `/m/` modules, the language files, the shell) revalidates
      // on every load, so the loader and the modules it imports are always the same deploy (`revalidate`).
      headers.set(
        "cache-control",
        url.pathname.startsWith("/assets/") || HASHED_CHUNK.test(url.pathname) ? immutable : kindFor(url.pathname) === "font" ? fontLived : revalidate,
      );
      // THE LANGUAGE FILES ARE READ BY A THIRD PARTY'S PAGE. An embed on somebody else's website
      // `fetch`es `/i18n/<code>.json` from THIS origin (apps/infinite/src/i18n/i18n.ts), and a
      // cross-origin `fetch` needs CORS on top of the `cross-origin` CORP that `kindFor` gives them.
      // Public, static, identical for everyone, and carrying nothing about who is asking.
      if (kindFor(url.pathname) === "i18n") headers.set("access-control-allow-origin", "*");
      // `/sw.js` and `/index.html` are files, and both are documents in the sense that matters:
      // the shell's isolation and the service worker's come from the response the browser stored.
      applyCrossOrigin(headers, url.pathname, kindFor(url.pathname));
      if (asset.status === 304) return new Response(null, { status: 304, headers });
      return strip(new Response(rewritten ? rewritten.body : asset.body, { status: asset.status, headers }));
    }

    // A BUILT FILE THIS DEPLOY DOES NOT HAVE, or any other subresource that missed: 404, never the
    // shell (see BUILD_ASSET_PREFIXES). The fallback below is for pages — and for one reader that
    // asks for a page without navigating to it.
    //
    // THE PAGE READER (2026-09-25). The site agent's crawl (`embed/src/crawl/crawler.ts::fetchPage`)
    // reads `/features` and Studio Vela's pages with a `fetch` in `cors` mode, which is not a
    // navigation, so every one of them was a 404 — six red lines in the console of `/demo`, and a
    // companion that knew nothing about the pages it was standing on. A path the SPA KNOWS
    // (`route-meta.ts::isKnownRoute`) is a page whoever asks, so it gets the shell. An unknown path
    // that is not a navigation is still a miss, and a build prefix is a 404 before either question is
    // asked — the order of the tests below is that rule.
    if (isBuildAsset(url.pathname) || (!isNavigation(request.headers, url.pathname) && !isKnownRoute(url.pathname))) {
      return strip(missing());
    }

    // The SPA fallback asks for "/" and NOT for "/index.html": the asset layer's html_handling
    // answers the explicit filename with a 307 back to "/", which is a redirect, not a page.
    const index = await env.ASSETS.fetch(
      new Request(new URL("/", url).toString(), { method: "GET", headers: unconditional(request.headers) }),
    );
    if (index.ok) {
      const { body, headers } = await withRouteMeta(index, url.pathname);
      headers.set("content-type", "text/html; charset=utf-8");
      headers.set("cache-control", shortLived);
      // A miss that this Worker chose to answer with the shell IS a document, whatever the path was
      // — with the one exception of `/~/…`, which belongs to a script in somebody's tab and is not
      // this Worker's to label (see src/headers.ts).
      applyCrossOrigin(headers, url.pathname, kindFor(url.pathname) === "served" ? "served" : "document");
      return strip(new Response(body, { status: 200, headers }));
    }
    return new Response("not found", { status: 404 });
  },
};
