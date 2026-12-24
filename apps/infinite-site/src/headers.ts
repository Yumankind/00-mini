/**
 * Cross-origin isolation, decided in one place.
 *
 * WHY THE ORIGIN IS ISOLATED AT ALL. `SharedArrayBuffer` — and therefore `Atomics.wait`, and
 * therefore a SYNCHRONOUS filesystem for a script running in a Worker — exists only in a page the
 * browser calls `crossOriginIsolated`. That is not a flag; it is two response headers on the
 * document (`Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy`), and the
 * browser grants the capability only when both are there. Without them `node script.js` in this app
 * can never do `readFileSync` against the real workspace — it answers from a snapshot taken when the
 * script started, which is what `SyncUnsupportedError` says today (apps/infinite/src/power/js-runner.ts).
 *
 * WHY `credentialless` AND NOT `require-corp`. `require-corp` demands that EVERY cross-origin
 * subresource opt in with a `Cross-Origin-Resource-Policy` header of its own. This app loads bytes
 * from hosts it does not own (the model mirror, the relay, the SFU); `credentialless` gets the same
 * isolation by stripping credentials from no-cors cross-origin loads instead of demanding a header
 * from the far side, so a CORS-enabled fetch — which is every cross-origin load this app makes —
 * keeps working unchanged. See README.md, "What still loads under credentialless".
 *
 * WHY THE POLICY IS PER ROUTE AND NOT PER WORKER. Two of this Worker's routes exist to be used BY
 * SOMEBODY ELSE'S PAGE: `/e/<ref>.js` is the embed loader a third-party site puts in a `<script>`,
 * and `/m/*` is the local-model chunk that loader imports. Isolating those would be isolating the
 * wrong origin — a `Cross-Origin-Resource-Policy: same-origin` on the loader is a loader no site can
 * load. They carry `cross-origin` instead, which is the header that says "yes, embed me". Same for
 * the R2 mirror: those bytes are published to be fetched from anywhere.
 *
 * `/~/…` (a virtual port or a served folder, apps/infinite/public/sw.js) carries no policy at all.
 * Those responses normally never reach the network — the service worker makes them from a script
 * running in the app's tab — and when one does reach here it is the SPA shell answering a route that
 * belongs to a page, not a document this Worker is deciding a policy for.
 */

/** What a response IS, which is the only thing the policy depends on. */
export type ResponseKind =
  /** An HTML document: the app shell, at `/` or at any SPA route. */
  | "document"
  /** `/sw.js`. A service worker inherits isolation from ITS OWN response, not from the page's. */
  | "service-worker"
  /** This origin's own bytes: hashed assets, icons, the manifest, robots.txt. */
  | "asset"
  /**
   * `/ort/*` — a script this origin's own page SPAWNS A WORKER FROM (2026-09-11).
   *
   * ONNX Runtime Web's threaded build creates dedicated workers from its `.mjs` glue, and a worker
   * created by a cross-origin-isolated document is refused unless ITS OWN script response carries a
   * compatible `Cross-Origin-Embedder-Policy`. `asset` does not, which is why this is a kind of its
   * own rather than one: the failure is `ERR_BLOCKED_BY_RESPONSE` on the worker spawn only — the
   * main-thread fetch of the same file answers 200 — so the session build never finishes and nothing
   * says why. Found live on 2026-09-11 before this row had ever been deployed.
   *
   * AND THE APP'S OWN SCRIPTS UNDER `/assets/` (2026-09-24). `node` in the terminal is a module
   * Worker vite builds from `src/power/node-runtime-worker.ts` into `/assets/node-runtime-worker-
   * <hash>.js`, and that path was an `asset`: no embedder policy, so every spawn from the isolated
   * page failed with the same `ERR_BLOCKED_BY_RESPONSE`, the Worker's `error` event carried no words,
   * and `node -e "console.log(1)"` answered `exit 1` and nothing else — live on mini.0-0.chat, where
   * the agent reported "Node is running but stdout isn't coming through". A hashed name cannot be
   * listed ahead of the build, and any script of ours may be a Worker entry, so every `.js`/`.mjs`
   * under `/assets/` is this kind. The header is inert on a script that is not a Worker's own.
   */
  | "runtime-worker"
  /** Made to be loaded by a third-party page: the embed loader and its model chunk. */
  | "embed"
  /**
   * `/i18n/*.json` — the language files (apps/infinite/src/i18n/i18n.ts).
   *
   * A KIND OF ITS OWN AND NOT `embed`, although it is loaded the same way: these are `fetch`ed, not
   * `<script>`ed, so they need BOTH `Cross-Origin-Resource-Policy: cross-origin` (this map) and a
   * `Access-Control-Allow-Origin` (src/index.ts) — a CORP header alone does not make a cross-origin
   * `fetch` readable. The embed standing on somebody else's website asks OUR origin for them, which
   * is exactly the request `same-origin` would refuse.
   */
  | "i18n"
  /**
   * `/fonts/*.woff2` — Inter, self-hosted.
   *
   * A KIND OF ITS OWN FOR THE i18n FILES' REASON: the embed registers the face in a stranger's document,
   * and a font is ALWAYS fetched in CORS mode, so it needs `Access-Control-Allow-Origin` on top of the
   * `cross-origin` resource policy, or every customer's page silently falls back to the system font.
   * Public, static, identical for everyone. Only `.woff2`: the licence beside them is an ordinary asset.
   */
  | "font"
  /** The R2 mirror (`/mediapipe/genai/wasm/*`, `/litert/*`, `/onnx/*`, `/webllm/*`) — published to be fetched anywhere. */
  | "mirror"
  /**
   * `/p/<ref>/<slug>/…`, SOMEBODY ELSE'S PAGE, served from this origin (src/publish-site.ts).
   *
   * A KIND OF ITS OWN, and the reason is the whole security half of the publish door: these bytes
   * are a stranger's, this origin holds the 00 Mini's entire agent in its storage, and a published
   * document must therefore NOT be isolated by this origin (no `Cross-Origin-Opener-Policy`, no
   * `Cross-Origin-Embedder-Policy`, it is not a document we are isolating) and must be embeddable
   * anywhere. What actually keeps it away from this origin's storage is the `sandbox` CSP that
   * `servePublishedFrom` puts on every `text/html` answer, which is a per-response decision about a
   * content type rather than a per-path one and so lives there, beside the read.
   */
  | "published"
  /** `/~/…`, answered by a script in the app's tab. No policy of ours. */
  | "served"
  | "share"
  /**
   * `/face-preview`, THE FACE PREVIEW: the one document of ours made
   * to be FRAMED by another origin, the Overblast console's website chat settings, which draws the face
   * being picked with the embed's own renderer instead of a copy of it. Not isolated (a framed page has
   * no use for `SharedArrayBuffer`, and COEP on it would ask the same of the frame), embeddable only by
   * the origins in `PREVIEW_FRAME_ANCESTORS`, and allowed nothing but this origin's scripts and inline
   * styles: it draws, it stores nothing and it sends nothing but `postMessage`.
   */
  | "preview";

/**
 * The page's path, spelled once. The file is `public/face-preview.html`, and the asset layer's
 * `auto-trailing-slash` HTML handling serves it at `/face-preview` (the `.html` spelling is a 307 to it),
 * so both spellings are this kind and the console frames the short one.
 */
export const FACE_PREVIEW_PATH = "/face-preview";

/**
 * WHO MAY FRAME THE PREVIEW: the console, any Overblast host (the console's preview deployments sit
 * under the same name), and a developer's own machine. The page does nothing a framing page could
 * trick a person into, but a list is still the honest answer to "who uses this".
 */
export const PREVIEW_FRAME_ANCESTORS = [
  "https://console.overblast.app",
  "https://*.overblast.app",
  "http://localhost:*",
  "http://127.0.0.1:*",
];

/** The preview's whole policy. `connect-src 'self'` covers the one module it may import on demand. */
export const PREVIEW_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; " +
  `base-uri 'none'; form-action 'none'; frame-ancestors ${PREVIEW_FRAME_ANCESTORS.join(" ")}`;

/** `Cross-Origin-Embedder-Policy`. One value, named once, so the README and the tests quote it. */
export const COEP = "credentialless";
/** `Cross-Origin-Opener-Policy`. `same-origin` is the half that severs the opener relationship. */
export const COOP = "same-origin";

/**
 * The four prefixes served from R2, and the two served to other people's pages.
 *
 * `/onnx/` joined on 2026-09-11 with the third local runtime's weights, `/webllm/` on 2026-09-12 with
 * the phone tier — web-llm's weights and the compiled WebGPU libraries beside them, which used to come
 * from Hugging Face and raw.githubusercontent and now come from the one host an embed's customer has
 * to allow. `/ort/` did NOT join: ONNX Runtime Web's own wasm is under Cloudflare's asset cap, so it is
 * a static file in `public/` and this origin's own bytes. It is not `asset` either — see `runtime-worker`.
 */
const MIRROR_PREFIXES = ["/mediapipe/genai/wasm/", "/litert/", "/onnx/", "/webllm/"];
/** ONNX Runtime Web's own wasm and its worker glue — this origin's files, not the R2 mirror's. */
const ORT_PREFIX = "/ort/";
/** vite's output folder: the app's hashed scripts, the node runtime's module Worker among them. */
const BUILT_ASSETS_PREFIX = "/assets/";
const EMBED_MODEL_PREFIX = "/m/";
/** The language files, fetched by the app AND by an embed on a stranger's page. */
export const I18N_PREFIX = "/i18n/";
/** Inter, fetched by the embed on a stranger's page (`embed/src/panel/font.ts`). */
export const FONTS_PREFIX = "/fonts/";
const SERVED_PREFIX = "/~/";
/** A folder somebody published, served from R2 by this Worker, and never the app's own bytes. */
const PUBLISHED_PREFIX = "/p/";
const EMBED_PATH = /^\/e\/[A-Za-z0-9_-]{4,80}\.js$/;
/** The share card index.html names in `og:image` / `twitter:image`. */
export const SHARE_CARD_PATH = "/og.png";

/**
 * What this path is, when the answer is a real file or a Worker-made response rather than the SPA
 * fallback. `document` is decided by the CALLER for anything that ends up serving index.html,
 * because a miss is only a document once this Worker has decided to answer it with the shell.
 */
export function kindFor(pathname: string): ResponseKind {
  if (pathname.startsWith(SERVED_PREFIX)) return "served";
  if (pathname.startsWith(PUBLISHED_PREFIX)) return "published";
  if (EMBED_PATH.test(pathname) || pathname.startsWith(EMBED_MODEL_PREFIX)) return "embed";
  if (pathname.startsWith(I18N_PREFIX) && pathname.endsWith(".json")) return "i18n";
  if (pathname.startsWith(FONTS_PREFIX) && pathname.endsWith(".woff2")) return "font";
  if (MIRROR_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return "mirror";
  if (pathname.startsWith(ORT_PREFIX)) return "runtime-worker";
  if (pathname.startsWith(BUILT_ASSETS_PREFIX) && /\.m?js$/.test(pathname)) return "runtime-worker";
  if (pathname === "/sw.js") return "service-worker";
  if (pathname === SHARE_CARD_PATH) return "share";
  if (pathname === FACE_PREVIEW_PATH || pathname === `${FACE_PREVIEW_PATH}.html`) return "preview";
  if (pathname === "/" || pathname === "/index.html" || pathname.endsWith(".html")) return "document";
  return "asset";
}

/**
 * The cross-origin headers this response must carry, and nothing else. Pure: a path and a kind in,
 * a small map out, so the decision is a unit test rather than a curl against a deploy.
 */
export function headersFor(pathname: string, kind: ResponseKind): Record<string, string> {
  switch (kind) {
    case "document":
    case "service-worker":
      // The document that must be isolated, and the worker that serves it offline from cache. Both
      // also refuse to be embedded elsewhere: nothing on the web has a reason to frame the shell.
      return {
        "cross-origin-opener-policy": COOP,
        "cross-origin-embedder-policy": COEP,
        "cross-origin-resource-policy": "same-origin",
      };
    case "asset":
      // Isolation says nothing about these; `same-origin` says the app's own bundle is the app's.
      return { "cross-origin-resource-policy": "same-origin" };
    case "runtime-worker":
      // `same-origin` as for any asset, PLUS the embedder policy — which is the whole reason this
      // kind exists. No `Cross-Origin-Opener-Policy`: that header means nothing on a subresource, and
      // sending one here would be cargo-culting the document's set onto a script.
      return {
        "cross-origin-embedder-policy": COEP,
        "cross-origin-resource-policy": "same-origin",
      };
    case "published":
      // Embeddable anywhere, readable by any origin's `fetch`, and deliberately NOT isolated: see
      // the note on the kind. The `sandbox` CSP is added per response in publish-site.ts.
      return { "cross-origin-resource-policy": "cross-origin", "access-control-allow-origin": "*" };
    case "embed":
    case "mirror":
      // The whole point of both is that another origin loads them — and `/m/*` is loaded with a
      // dynamic `import()`, which is a CORS fetch, so the resource policy alone left every lazy
      // module dead on a customer's site (QA, 2026-09-11: "Load local AI" and the owner's gear).
      return { "cross-origin-resource-policy": "cross-origin", "access-control-allow-origin": "*" };
    case "i18n":
      // Another origin loads these too, and they need CORS for the same reason `/m/*` does — but the
      // header is set on the response in `src/index.ts` rather than here, because a language file is
      // an ASSET this Worker passes through and the CORS decision belongs beside that pass-through.
      return { "cross-origin-resource-policy": "cross-origin" };
    case "font":
      // Loaded by the embed's `@font-face` on another origin's page: a CORS fetch, so both headers.
      return { "cross-origin-resource-policy": "cross-origin", "access-control-allow-origin": "*" };
    case "share":
      // Drawn by other origins' pages, and read by nobody's script: the resource policy alone.
      return { "cross-origin-resource-policy": "cross-origin" };
    case "preview":
      // Framed by the console (see the kind): no isolation, a resource policy that lets another origin
      // hold it, and the CSP that says which origins those are.
      return { "cross-origin-resource-policy": "cross-origin", "content-security-policy": PREVIEW_CSP };
    case "served":
      return {};
    default: {
      // A kind that does not exist cannot be given a policy by guessing. Exhaustive by construction.
      const never: never = kind;
      throw new Error(`no cross-origin policy for ${String(never)} (${pathname})`);
    }
  }
}

/** Put the decision on a `Headers` — the one place the map above becomes a response. */
export function applyCrossOrigin(headers: Headers, pathname: string, kind: ResponseKind): Headers {
  for (const [name, value] of Object.entries(headersFor(pathname, kind))) headers.set(name, value);
  return headers;
}
