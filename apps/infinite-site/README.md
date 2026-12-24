# infinite-site — the static Worker for Infinite Agent

## It is outside the pnpm workspace, and has no node_modules

`pnpm-workspace.yaml` excludes `apps/infinite-site`, the same call as `apps/skills-site`,
`apps/models-site`, `apps/meeting-site` and `apps/yumankind-site`: this deploys to Cloudflare on its
own schedule and has nothing to do with building the Mac app. There is **no `package.json` and no
`node_modules` here at all** — like `apps/yumankind-site`, it is deployed with the **Homebrew
wrangler**, and the only thing it needs built is produced next door in `apps/infinite`, which *is* a
workspace member.

Never run `npm install` or `pnpm install` in this folder. There is nothing to install.

## Build

```sh
apps/infinite-site/scripts/build-site.sh
```

It runs the two vite builds in `apps/infinite` (the embed config and the PWA config) and fills
`public/`:

| In `public/` | From | Served as |
|---|---|---|
| `e.js` | `apps/infinite/dist/embed/e.js` | every `/e/<ref>.js` |
| `m/` | `apps/infinite/dist/embed/m/` | `/m/m.js`, the local model — fetched only when a visitor presses "Load local AI" |
| everything else | `apps/infinite/dist/` | the PWA, `/` and its routes |

`m/` is megabytes and `e.js` is 32 KB gzipped, which is the point of them being two files: the
loader every page fetches carries the runtime and the site tools, and the WebGPU model arrives only
when somebody asks for it.

`public/` is generated and cleared on every build; nothing is edited there by hand.

### Our own website chat, and the demo's cloud brain (2026-09-25)

The site carries the website chat of ONE Overblast workspace we own — the same one 0-0.chat carries
(`landing/`, `NUXT_PUBLIC_SITE_AGENT_ID`). It is a build fact, never a constant in the code:

```sh
MINI_SITE_AGENT_ID=iaa_…          # the snippet's public app id. UNSET: nothing is embedded.
MINI_SITE_AGENT_REF=ia_…          # optional; without it the page reads the ref from the public card once.
MINI_DEMO_AGENT_ID=iaa_…          # optional; the app /demo's cloud brain spends (per-site daily cap
MINI_DEMO_AGENT_REF=ia_…          #   at the brain door). Unset: /demo uses the site agent's.
```

`build-site.sh` exports them to vite as `VITE_MINI_SITE_AGENT_ID` / `_REF` and `VITE_MINI_DEMO_AGENT_ID`
/ `_REF` (read by `apps/infinite/src/landing/site-agent.ts`), and `scripts/stamp-site-agent.mjs` writes
the app id (and the ref) into the BUILT `/.well-known/infinite-agent.json`. None of them is a secret:
an app id and a ref are printed in every snippet. With neither set, `/` and `/features` carry no widget
and `/demo` answers from its shops' own pages with the local model on offer.

## Why there is a Worker at all

The ref in the snippet (`ia_…`) is minted **offline, in the owner's browser, with no server call**. The server therefore never knows a ref, and there can never be a file per ref. `src/index.ts`
is one rewrite rule: any `/e/<ref>.js` answers with the single built `e.js`. Everything else is a
real file (fetched from the asset binding) or an SPA route that gets `index.html`. Since
`run_worker_first` was turned on for the isolation headers, the Worker sees every request first and
the asset layer answers through `env.ASSETS` — see "Cross-origin isolation" below.

`not_found_handling: "none"` is load-bearing. With `single-page-application` or `404-page`, the asset
layer would answer `/e/<ref>.js` with `index.html` before this Worker ever ran, and every embed on
the web would load an HTML page as a script.

## The SPA routes, and what each one is called

A path the PWA answers with a screen of its own gets `index.html` from this Worker **whoever asks for
it** — a navigation, or a `fetch` in `cors` mode from the site agent's page reader
(`apps/infinite/embed/src/crawl/crawler.ts::fetchPage`), which walks `/features` and the demo shops'
pages and used to be answered 404 because it is not a navigation. An unknown path gets the shell only
when it is a navigation (unchanged); any other miss, and any miss under a build prefix (`/assets/`,
`/m/`, `/esbuild/`, `/ort/`), is `404 text/plain`.

Every shell carries the route's own `<title>`, `<meta name="description">`, `<link rel="canonical">`,
`og:title` / `og:url` / `og:description` and `twitter:title` / `twitter:description`, written into the
built `index.html` by string replacement (`src/route-meta.ts::injectRouteMeta`), because unfurlers,
most crawlers and the page reader parse the HTML and never run the app. The table is a copy of
`apps/infinite/src/mini/route-meta.ts` (the app applies the same words on every client-side move);
`apps/infinite/test/site-route-meta.test.ts` holds the two equal.

| Path | Known (shell to any reader) | `<title>` |
|---|---|---|
| `/` | yes (served as the file) | 00 Mini — an AI agent you don't install |
| `/features` | yes | Everything 00 Mini does |
| `/demo`, `/demo/portfolio`, `/demo/sessions`, `/demo/about`, `/demo/faq`, `/demo/contact` | yes | Studio Vela, a demo website with 00 Mini |
| `/demo/cafe`, `/demo/cafe/menu`, `/demo/cafe/visit` | yes | Café Mira, a demo website with 00 Mini |
| `/avatars` | yes | Faces — 00 Mini |
| `/app`, `/app/…`, `/inbox`, `/stats`, `/connect/overblast`, `/connect/sponsored` | yes | 00 Mini |
| anything else | navigations only | 00 Mini |

The canonical URL is `https://mini.0-0.chat` + the path, with no query and no trailing slash (except
`/`). `/` is written with its own words, which are the file's, so its bytes and its ETag are exactly
what was built; every other shell drops `etag` and `content-length` (they describe `index.html`, not
the rewritten page), and the fallback never forwards a browser's `if-none-match` to the asset layer,
whose 304 for `/` is not `ok` and would fall through to a 404. A page added to Studio Vela's `DEMO_ROUTES`
(`apps/infinite/src/demo/pages.ts`) needs a row in BOTH copies of the table — `site-route-meta.test.ts` fails until it has one.

## The one thing the asset layer cannot carry: MediaPipe's wasm

So `wrangler.jsonc` carries `r2_buckets: [{ binding: "MODELS", bucket_name: "00-downloads" }]` and
`src/index.ts` answers two prefixes from it, before the SPA fallback and never through the asset
layer (nothing under them exists in `public/`):

| Path | R2 key | Cache | Allow-list |
|---|---|---|---|
| `/mediapipe/genai/wasm/<name>` | `mediapipe/genai/<MEDIAPIPE_VERSION>/wasm/<name>` | `immutable`, a year | the six known files only; anything else 404 |
| `/litert/<file>` | `litert/<file>` | `immutable`, a year | `*.task`, `*.litertlm`, `NOTICE.txt`, `GEMMA_TERMS.md` |
| `/webllm/<model-id>/resolve/main/<file>` | the same key | `immutable`, a year | a shape: one directory, the `resolve/main` segment, one file |
| `/webllm/libs/<file>.wasm` | the same key | `immutable`, a year | `*.wasm` only |
| `/webllm/catalog.json`, `/webllm/LICENSES.md` | the same key | five minutes | the two names |

`/webllm/*` arrived on 2026-09-12 with the phone tier: web-llm's MLC weights and the compiled WebGPU
libraries beside them, so a phone — and an embed's customer's Content-Security-Policy — talks to one
host rather than to Hugging Face and raw.githubusercontent as well. The `resolve/main/` segment in
the middle of a weights key is **web-llm's**, not a taste: its `cleanModelUrl` appends that path to
any model base which is not already a Hub resolve URL, so the mirror carries the Hub's own shape and
a catalogue row can name the model directory plainly.
| `/litert/catalog.json` | `litert/catalog.json` | 5 minutes | — |

`MEDIAPIPE_VERSION` is one constant in `src/index.ts` and **must track `@mediapipe/tasks-genai` in
`packages/agent-models`**: the loader `.js` and the `.wasm` are one build, and a mismatched pair
fails at instantiation rather than at the fetch. The weights' names are deliberately *not* known
here — the catalogue grows a row from a publish on the Mac without a deploy of this site, so the
allow-list is a shape and R2's own miss is the answer for everything else.

Both prefixes serve the stored content-type, `ETag` from R2, `Range` (206, and 416 for an
unsatisfiable one — the provider streams multi-GB weights, so a resumable range matters),
`If-None-Match` (304) and `HEAD` (which never reads a body: the size comes from `head()`).
CORS is open, matching the bucket's own read-only policy, so a self-hosted PWA may point at this
host too.

### The env a hosted PWA build uses

In `apps/infinite/.env.local` (or the deploy's environment), for a build served by this Worker:

```sh
# SET BY build-site.sh when the caller leaves it unset: the production worker's registry. Unset,
# the app talks to an unroutable placeholder and the landing keeps apologising that registration
# is dark (src/landing/registry-live.ts probes this base once a load).
VITE_INFINITE_API_BASE=https://brain.deployd.network/infinite

# EMPTY / unset on purpose: the app then uses LITERT_DEFAULT_WASM_PATH = "/mediapipe/genai/wasm",
# which is this Worker's R2 door on the app's own origin. Setting it would take the bytes
# cross-origin and lose the service-worker cache.
VITE_LITERT_WASM_BASE=

# OPTIONAL. Unset means dl.0-0.chat, which stays the default home for the weights. Point it here
# only when the weights should be same-origin too — the same-origin twin of the same bucket, which
# the service worker can then keep across a reload.
# VITE_LITERT_MODEL_BASE=https://<site>/litert
```

Dev and previews from `apps/infinite` (`vite dev` / `vite preview`) serve the wasm folder themselves,
from `packages/agent-models/node_modules/@mediapipe/tasks-genai/wasm` — no bucket involved.

## Cross-origin isolation, and what it costs

This origin sends `Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: credentialless` on every document, which makes
`self.crossOriginIsolated === true` in the app and `SharedArrayBuffer` exist. That is the whole
reason it is here: a script run from the power shell (`node file.js`) gets a Worker, and a Worker can
only have a SYNCHRONOUS filesystem — `readFileSync`, `writeFileSync`, `require` of any workspace file
— if it can park on `Atomics.wait` against shared memory while another Worker does the OPFS work.
Without the headers there is no shared memory, and those calls go back to reading a snapshot of the
working folder and refusing every sync write by name (`SyncUnsupportedError`, see
`apps/infinite/src/power/js-runner.ts`, `sync-channel.ts` and `fs-service.ts`).

The decision is `src/headers.ts`, alone, and `test/isolation-headers.test.ts` in `apps/infinite`
runs it and this Worker against a stub bucket:

| Route | `Cross-Origin-Opener-Policy` | `Cross-Origin-Embedder-Policy` | `Cross-Origin-Resource-Policy` |
|---|---|---|---|
| `/`, `/index.html`, any SPA route (the shell) | `same-origin` | `credentialless` | `same-origin` |
| `/sw.js` | `same-origin` | `credentialless` | `same-origin` |
| `/assets/*`, icons, `/manifest.webmanifest`, `/robots.txt` | — | — | `same-origin` |
| `/og.png` (the share card `og:image` names) | — | — | `cross-origin` |
| `/e/<ref>.js` (the embed loader) | — | — | `cross-origin` |
| `/m/*` (the loader's local-model chunk) | — | — | `cross-origin` |
| `/mediapipe/genai/wasm/*`, `/litert/*` (the R2 mirror) | — | — | `cross-origin` |
| `/~/*` (a virtual port or served folder) | — | — | — |

Four of those rows are deliberate exceptions and none of them may become `same-origin`:

- **`/e/<ref>.js` and `/m/*` are somebody else's page's business.** The loader is a `<script>` on a
  third-party site; `same-origin` there would break every embed on the web at once. They keep
  `access-control-allow-origin: *` as well.
- **The mirror is published to be fetched from anywhere** (`dl.0-0.chat` is the same bucket).
- **`/og.png` is drawn on other people's pages.** An unfurl that renders `og:image` from this URL
  in a browser (a web chat, a docs tool, the console's link preview) is a cross-origin image load
  (2026-09-25; `apps/infinite/test/site-images.test.ts`).
- **`/~/*` is a page a script in the app's tab is serving**, not a document this Worker is deciding a
  policy for. It reaches the network only when the service worker is not controlling the load.

`apps/infinite/vite.config.ts` sends the same two headers from `server.headers` and
`preview.headers`, so `pnpm dev` and `vite preview` are the same app as the deploy. A difference
there would show up as `SyncUnsupportedError` on a laptop and nowhere else.

### What still loads under `credentialless`, and what would not

`credentialless` was chosen over `require-corp` because it asks nothing of hosts we do not own: a
no-cors cross-origin load is sent WITHOUT credentials instead of being refused for want of a
`Cross-Origin-Resource-Policy` header on the far side, and a CORS-enabled load is unaffected.

Still works, and was checked live:

- **The LiteRT wasm** — same-origin (`/mediapipe/genai/wasm/*`, this Worker's R2 door). Same-origin
  subresources are never subject to COEP.
- **The model weights from `dl.0-0.chat`** — a plain `fetch()` of a cross-origin URL is CORS mode,
  and that bucket answers `Access-Control-Allow-Origin: *`. Ranged reads and the streaming
  download with its progress bar both work unchanged.
- **The relay, the rooms/SFU and the sponsoredtokens device API** — all `fetch`/WebSocket, all CORS.
- **web-llm's weights** — on the mirror since 2026-09-12 (`dl.0-0.chat/webllm/*`), and CORS mode
  either way: `Cache.add()` and `fetch` both are. The rows that are NOT phone-tier still resolve to
  Hugging Face and GitHub raw from web-llm's own prebuilt config, and still work.

### The live check

Recorded 2026-09-11, `pnpm --filter @00/infinite build:app` served with `vite preview --port 5299`
(the same two headers as this Worker), in a Chromium browser:

```js
self.crossOriginIsolated                // true
typeof SharedArrayBuffer                // "function"
new Int32Array(new SharedArrayBuffer(64)).length   // 16
await fetch("/mediapipe/genai/wasm/genai_wasm_internal.wasm", { headers: { Range: "bytes=0-1023" } })
                                        // 206, type "basic", 1024 bytes
await fetch("https://dl.0-0.chat/litert/catalog.json")             // 200, type "cors"
await fetch("https://dl.0-0.chat/litert/gemma3-270m-it-q4_0-web.task",
            { headers: { Range: "bytes=0-524287" } })
                                        // 206, type "cors", content-range bytes 0-524287/249233408
```

And the capability it buys, in the power shell's terminal on that build:

```
/ $ node -e "const fs=require('fs'); fs.writeFileSync('/sync-proof.txt','written synchronously');
             console.log('read back:', fs.readFileSync('/sync-proof.txt','utf8'),
                         '| size', fs.statSync('/sync-proof.txt').size,
                         '| exists', fs.existsSync('/sync-proof.txt'))"
read back: written synchronously | size 21 | exists true
/ $ cat /sync-proof.txt                      # the shell reads through AgentFs — the same OPFS
written synchronously
/ $ node -e "const fs=require('fs'); fs.writeFileSync('/kit/fresh.js','module.exports=41+1');
             console.log('require gives', require('/kit/fresh.js'))"
require gives 42                             # a module that did not exist when the run started
/ $ node -e "const fs=require('fs'); const big='x'.repeat(2500000); fs.writeFileSync('/big.txt', big);
             const back=fs.readFileSync('/big.txt','utf8');
             console.log('bytes', fs.statSync('/big.txt').size, '| round trip', back===big)"
bytes 2500000 | round trip true              # 2.5 MB across a 1 MB frame: three frames each way
/ $ node -e "try { require('fs').readFileSync('/../vault.json','utf8') } catch (e) { console.log(e.message) }"
ENOENT: no such file or directory, open '/vault.json'   # `..` floors at the workspace
```

Every one of those was a `SyncUnsupportedError` before the headers.

The channel underneath is `apps/infinite/src/power/sync-channel.ts`, and its wire is
`@00/agent-node`'s (`packages/agent-node/src/fs/sync-channel.ts`) byte for byte — same 64-byte
header, same six states, same 1 MB frames, same `u32 jsonLength` + JSON + raw bytes. The two
implementations exist because one of them has to survive `Function.prototype.toString()` into a
classic Blob Worker; `apps/infinite/test/sync-channel.test.ts` drives that Worker's client against
`@00/agent-node`'s own server to prove they still agree.

Two things that did NOT change and are worth writing down so nobody re-debugs them:

- The app boots, scaffolds its agent and sends a chat message on this build. The local brain
  downloads its 2.0 GB of weights from the mirror to 100% and initialises the WebGPU graph — and
  then refuses the turn, because the agent's system prompt is ~5197 tokens and every LiteRT row
  declares a 4096-token window (`packages/agent-models/src/litert.ts`, `contextTokens`). That is a
  prompt-length gap, not a header one; it fails identically without isolation.
- Service worker registration fails in the browser-pane profile used for this check
  (`An unknown error occurred when fetching the script`). It fails the same way on a plain static
  server with NO isolation headers, so it is that profile, not this change.

## The read-only fetch proxy (`/~fetch`)

An agent in a tab cannot read the web. A browser hands a page cross-origin bytes only when the far
side sent `Access-Control-Allow-Origin`, and almost no website does — so `http_get`
(`packages/agent-runtime/src/tools-net.ts`) came back from an ordinary doc page or README with a
`TypeError` the model could only report as "could not reach". A Worker has no such rule: there is no
CORS server-to-server. `src/fetch-proxy.ts` is the whole decision, pure and import-free like
`headers.ts`, and `src/index.ts` carries it out before the SPA fallback.

```
GET /~fetch?url=https%3A%2F%2Fexample.com%2Fpage
→ 200, the upstream content-type, x-mini-final-url, cache-control: public, max-age=300
```

The tool uses it **only as a fallback**: the direct fetch is tried first, and the proxy is dialled
only when that throws (CORS) or answers opaque. When it is used, the tool says so in its own output —
`(fetched through the site's read-only proxy)` — so a person reading the transcript knows which road
the bytes took.

### The rules, which are what keeps it from being an open proxy

| Rule | Why |
|---|---|
| `GET`/`HEAD` only | no body ever reaches the far side, so nothing can be changed through it |
| `https:` only | plain `http:` would make this a way to reach cleartext hosts from a Cloudflare IP |
| public hosts only | no IP literal (v4 or v6, in any spelling the URL parser folds into one), no `localhost`, no `*.local` / `*.internal` / `*.arpa` / `*.localhost`, no single-label name, no userinfo in the URL — those addresses mean "this machine's own network", which here is Cloudflare's |
| same-origin callers only | `sec-fetch-site: same-origin`, or an `origin`/`referer` that begins at this site's origin (`https://site` and not `https://site.evil.example`). A browser sets all three and script cannot forge them; curl, a bot, and a pasted address bar all get **403 `same-origin callers only`** |
| no credentials, ever | the upstream call is built with a FRESH header set (`accept`, `user-agent: 00-Mini/1.0 (+https://0-0.chat)`) — no cookie, no authorization, nothing the caller sent |
| at most 3 redirects | `redirect: "manual"`, and every hop is re-checked by the same host rule as the first, so a chain that ends at `http://169.254.169.254/` stops here (403) |
| 10 s, 1 MiB | an `AbortController` bounds the time (504); the body stream is **cut and cancelled** at 1 MiB rather than drained, and the answer then carries `x-mini-truncated: 1` |
| text only | the same `isTextual` list as the tool's own (`text/*`, JSON, XML, XHTML, JavaScript, NDJSON, LD+JSON); anything else is **415 `not text`** and no body is passed through |
| errors are barely cached | 5 minutes on a successful answer, **60 seconds** on a refusal or an upstream error — a 404 upstream must not be pinned at the edge for the afternoon |

Two more headers on every answer, because the bytes are somebody else's page being served from this
origin: `content-disposition: inline` with `x-content-type-options: nosniff`, and
`content-security-policy: sandbox; default-src 'none'`, which drops any HTML that comes back into an
opaque origin so it can never reach this origin's storage — where the entire agent lives.

**It has no auth, keeps no log and holds no state.** The abuse bound is the same-origin check plus
the size and time caps; there is no allow-list of targets here, because the allow-list that matters
is the person's own (`NetworkPolicy.allow`, enforced in the tab, where a host that is not on it makes
the call a `confirm` the person sees in full before it is dialled).

## Preview

The R2 binding needs the real bucket, so the preview is remote:

```sh
cd apps/infinite-site && wrangler dev --port 8794 --remote
```

The loader, which needs no binding:

```sh
curl -sI http://127.0.0.1:8794/e/ia_test_abcdefgh.js | grep -i "content-type\|cache-control"
curl -s  http://127.0.0.1:8794/e/ia_test_abcdefgh.js | head -c 60    # the IIFE, not HTML
```

The isolation headers, which are the ones a deploy must be re-checked for (the app is not
`crossOriginIsolated` without the first two, and no site can load the loader if the third ever says
`same-origin`):

```sh
curl -sI http://127.0.0.1:8794/            | grep -i "cross-origin"   # opener+embedder+resource
curl -sI http://127.0.0.1:8794/sw.js       | grep -i "cross-origin"   # the same three
curl -sI http://127.0.0.1:8794/e/ia_test_abcdefgh.js | grep -i "cross-origin"  # resource: cross-origin
```

The mirror:

```sh
# 200, application/wasm, ~27 MB
curl -sI http://127.0.0.1:8794/mediapipe/genai/wasm/genai_wasm_internal.wasm
# 206 with content-range: bytes 0-1023/27220715
curl -sI -H 'Range: bytes=0-1023' http://127.0.0.1:8794/mediapipe/genai/wasm/genai_wasm_internal.wasm
# 404 — a name that is not one of the six
curl -so /dev/null -w '%{http_code}\n' http://127.0.0.1:8794/mediapipe/genai/wasm/nope.wasm
# the catalogue
curl -s http://127.0.0.1:8794/litert/catalog.json | head -c 200
```

The read-only fetch proxy, which needs no binding either (so plain `wrangler dev` is enough):

```sh
# 200 and HTML — the header is what a browser sends from this site's own page
curl -s -H 'sec-fetch-site: same-origin' \
  'http://127.0.0.1:8794/~fetch?url=https://example.com' | head -5
# 403 same-origin callers only — no header, which is what curl and a pasted address bar look like
curl -so /dev/null -w '%{http_code}\n' 'http://127.0.0.1:8794/~fetch?url=https://example.com'
# 400 — a host that is not on the public internet
curl -so /dev/null -w '%{http_code}\n' -H 'sec-fetch-site: same-origin' \
  'http://127.0.0.1:8794/~fetch?url=http://127.0.0.1:8787/'
```

## Deploy

```sh
apps/infinite-site/scripts/build-site.sh
cd apps/infinite-site && wrangler deploy
```

No custom domain is claimed yet — the workers.dev URL is what a snippet points at until the hostname
is decided. Adding a `routes` entry to `wrangler.jsonc` later changes nothing else.
