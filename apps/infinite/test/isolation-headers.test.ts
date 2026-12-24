/**
 * Cross-origin isolation, decided in one place and checked without a deploy.
 *
 * WHY THIS TEST LIVES HERE. `apps/infinite-site` has no `package.json` and no `node_modules` — it is
 * deployed with the Homebrew wrangler and the only thing it serves that is built comes from this
 * package. So the Worker's one piece of real logic is imported across that boundary and run here,
 * with a stub `ASSETS` and a stub bucket. Two levels are checked, because they fail differently: the
 * pure decision (`headersFor`), and the Worker actually putting it on a response — a policy that is
 * right in a function and never reaches a header is a page that is not isolated.
 *
 * THE STAKE. Without these headers `crossOriginIsolated` is false, `SharedArrayBuffer` does not
 * exist, and every synchronous `fs` call in the power shell goes back to being a `SyncUnsupportedError`
 * (src/power/js-runner.ts). With `same-origin` on the wrong route, every site that embeds
 * `/e/<ref>.js` breaks at once. There is no middle outcome to either mistake.
 */
import { describe, expect, it } from "vitest";
import { COEP, COOP, headersFor, kindFor } from "../../infinite-site/src/headers.js";
import worker from "../../infinite-site/src/index.js";

// ── The stubs the Worker needs, and nothing more ─────────────────────────────────────────────────

const FILES: Record<string, { body: string; type: string }> = {
  "/": { body: "<!doctype html><title>Infinite Agent</title>", type: "text/html; charset=utf-8" },
  "/sw.js": { body: "self.addEventListener('fetch', () => {});", type: "text/javascript" },
  "/e.js": { body: "(function(){})();", type: "text/javascript" },
  "/m/brain.js": { body: "export const load = () => {};", type: "text/javascript" },
  "/i18n/pt.json": { body: '{"New thread":"Nova conversa"}', type: "application/json" },
  "/fonts/inter-latin-wght-normal.woff2": { body: "wOF2", type: "font/woff2" },
  "/assets/index-abc123.js": { body: "console.log(1)", type: "text/javascript" },
  "/assets/node-runtime-worker-bbnBt2xI.js": { body: "self.onmessage = () => {};", type: "text/javascript" },
  "/manifest.webmanifest": { body: "{}", type: "application/manifest+json" },
};

const ASSETS = {
  fetch: async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    const file = FILES[path];
    if (!file) return new Response("not found", { status: 404 });
    return new Response(file.body, { status: 200, headers: { "content-type": file.type } });
  },
};

/** One object in the mirror bucket, enough for the two calls the Worker makes. */
function bucketWith(size = 64): {
  head: (key: string) => Promise<unknown>;
  get: (key: string) => Promise<unknown>;
} {
  const meta = {
    size,
    httpEtag: '"deadbeef"',
    writeHttpMetadata: (headers: Headers) => headers.set("content-type", "application/wasm"),
  };
  return {
    head: async () => meta,
    get: async () => ({ ...meta, body: new Response("x".repeat(size)).body }),
  };
}

const env = { ASSETS, MODELS: bucketWith() } as unknown as Parameters<typeof worker.fetch>[1];

async function get(path: string): Promise<Response> {
  return await worker.fetch(new Request(`https://infinite-site.example${path}`), env);
}

const policy = (response: Response): Record<string, string | null> => ({
  coop: response.headers.get("cross-origin-opener-policy"),
  coep: response.headers.get("cross-origin-embedder-policy"),
  corp: response.headers.get("cross-origin-resource-policy"),
});

// ── The decision ─────────────────────────────────────────────────────────────────────────────────

describe("the cross-origin decision", () => {
  it("isolates a document, and says which flavour of embedder policy", () => {
    expect(headersFor("/", "document")).toEqual({
      "cross-origin-opener-policy": "same-origin",
      "cross-origin-embedder-policy": "credentialless",
      "cross-origin-resource-policy": "same-origin",
    });
    // `credentialless` and not `require-corp`: the app fetches bytes from hosts it does not own, and
    // requiring a header from each of them would be requiring a change to dl.0-0.chat's twin, the
    // relay and the SFU. See apps/infinite-site/README.md.
    expect(COEP).toBe("credentialless");
    expect(COOP).toBe("same-origin");
  });

  it("isolates the service worker too, because its cached shell is what answers offline", () => {
    expect(headersFor("/sw.js", "service-worker")["cross-origin-embedder-policy"]).toBe(COEP);
  });

  it("never puts same-origin on anything another page is meant to load, and answers CORS for it", () => {
    // `access-control-allow-origin` too: the lazy `/m/*` modules are loaded with a dynamic import(),
    // a CORS fetch, and without the header every one of them was dead on a customer's site (QA,
    // 2026-09-11) while the resource policy alone looked right.
    for (const kind of ["embed", "mirror"] as const) {
      expect(headersFor("/e/ia_test_abcdefgh.js", kind)).toEqual({
        "cross-origin-resource-policy": "cross-origin",
        "access-control-allow-origin": "*",
      });
    }
  });

  it("lets a third party's page read a language file, which needs CORS and not only CORP", () => {
    // `cross-origin` on the RESOURCE POLICY alone does not make a cross-origin `fetch` readable —
    // that is `Access-Control-Allow-Origin`, and it is set in src/index.ts. Both halves are checked,
    // here and in the Worker's own answer below, because either one missing is an embed that
    // silently stays English on every site that is not ours.
    expect(headersFor("/i18n/pt.json", "i18n")).toEqual({ "cross-origin-resource-policy": "cross-origin" });
  });

  it("gives ONNX Runtime's worker glue the embedder policy, or the worker spawn is refused", () => {
    // Found live on 2026-09-11: ORT's threaded build spawns dedicated workers from its `.mjs`, and a
    // worker created by a cross-origin-isolated document is refused unless its OWN script response
    // carries a compatible COEP. The main-thread fetch of the same file answers 200, so the symptom is
    // a session build that never finishes and no error anyone can see.
    expect(headersFor("/ort/ort-wasm-simd-threaded.asyncify.mjs", "runtime-worker")).toEqual({
      "cross-origin-embedder-policy": COEP,
      "cross-origin-resource-policy": "same-origin",
    });
    // NOT the document's set: `Cross-Origin-Opener-Policy` means nothing on a subresource.
    expect(headersFor("/ort/x.wasm", "runtime-worker")["cross-origin-opener-policy"]).toBeUndefined();
    // And it is not `cross-origin` either: these bytes are the app's own, unlike the mirror's.
    expect(headersFor("/ort/x.wasm", "runtime-worker")["cross-origin-resource-policy"]).toBe("same-origin");
  });

  it("leaves a served page alone entirely", () => {
    expect(headersFor("/~/3000/index.html", "served")).toEqual({});
  });

  it("knows what each path is", () => {
    expect(kindFor("/")).toBe("document");
    expect(kindFor("/index.html")).toBe("document");
    expect(kindFor("/sw.js")).toBe("service-worker");
    // Every script vite builds may be a Worker's own (the node runtime is one), so each carries the
    // embedder policy a Worker spawned by this isolated page needs (2026-09-24). A stylesheet or an
    // image under the same folder is still a plain asset.
    expect(kindFor("/assets/index-abc123.js")).toBe("runtime-worker");
    expect(kindFor("/assets/node-runtime-worker-bbnBt2xI.js")).toBe("runtime-worker");
    expect(kindFor("/assets/chunk-abc.mjs")).toBe("runtime-worker");
    expect(kindFor("/assets/index-abc123.css")).toBe("asset");
    expect(kindFor("/assets/logo-abc.png")).toBe("asset");
    expect(kindFor("/manifest.webmanifest")).toBe("asset");
    expect(kindFor("/e/ia_test_abcdefgh.js")).toBe("embed");
    expect(kindFor("/m/brain.js")).toBe("embed");
    expect(kindFor("/i18n/pt.json")).toBe("i18n");
    expect(kindFor("/i18n/keys.json")).toBe("i18n");
    // Not a language file: only `.json` under that prefix is one, and everything else is an asset.
    expect(kindFor("/i18n/notes.txt")).toBe("asset");
    expect(kindFor("/mediapipe/genai/wasm/genai_wasm_internal.wasm")).toBe("mirror");
    expect(kindFor("/litert/catalog.json")).toBe("mirror");
    expect(kindFor("/onnx/onnx-community/gemma-4-E2B-it-ONNX/config.json")).toBe("mirror");
    // The phone tier (2026-09-12): web-llm's weights and the compiled libraries beside them.
    expect(kindFor("/webllm/catalog.json")).toBe("mirror");
    expect(kindFor("/webllm/Qwen3-0.6B-q4f16_1-MLC/resolve/main/params_shard_0.bin")).toBe("mirror");
    expect(kindFor("/webllm/libs/Qwen3-0.6B-q4f16_1_ctx1024_cs128-webgpu.wasm")).toBe("mirror");
    // `/ort/` is ONNX Runtime Web's own wasm: under the 25 MiB cap, so a static file from public/ and
    // this origin's own bytes. Calling it `mirror` would put `cross-origin` on the app's own runtime —
    // and calling it `asset` would drop the embedder policy its WORKERS need (see below).
    expect(kindFor("/ort/ort-wasm-simd-threaded.asyncify.wasm")).toBe("runtime-worker");
    expect(kindFor("/ort/ort-wasm-simd-threaded.asyncify.mjs")).toBe("runtime-worker");
    expect(kindFor("/~/3000/")).toBe("served");
    // `/e/x.js` is not a ref shape, so it is not the loader — it falls through to the shell.
    expect(kindFor("/e/x.js")).toBe("asset");
  });
});

// ── The Worker, actually answering ───────────────────────────────────────────────────────────────

describe("the site Worker's responses", () => {
  it("isolates the shell, at the root and at every SPA route", async () => {
    for (const path of ["/", "/settings", "/chat/abc"]) {
      const response = await get(path);
      expect(response.status, path).toBe(200);
      expect(policy(response), path).toEqual({ coop: COOP, coep: COEP, corp: "same-origin" });
    }
  });

  it("isolates the service worker, so the shell it serves from cache is isolated too", async () => {
    const response = await get("/sw.js");
    expect(policy(response)).toEqual({ coop: COOP, coep: COEP, corp: "same-origin" });
  });

  it("leaves the embed loader loadable from any site on the web", async () => {
    const response = await get("/e/ia_test_abcdefgh.js");
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("(function()");
    expect(policy(response)).toEqual({ coop: null, coep: null, corp: "cross-origin" });
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("serves the short snippet's `/e/iaa_<appId>.js` as the same public loader, revalidated on every load so a deploy reaches every site at once, with nothing secret in it", async () => {
    const byApp = await get("/e/iaa_gok2rbvimyl5mznetl77.js");
    const byRef = await get("/e/ia_test_abcdefgh.js");
    expect(byApp.status).toBe(200);
    expect(await byApp.text()).toBe(await byRef.text());
    expect(byApp.headers.get("cache-control")).toBe("public, no-cache");
    expect(byApp.headers.get("access-control-allow-origin")).toBe("*");
    expect(policy(byApp)).toEqual({ coop: null, coep: null, corp: "cross-origin" });
  });

  it("leaves the loader's model chunk loadable too, since the loader is what imports it", async () => {
    const response = await get("/m/brain.js");
    expect(policy(response)).toEqual({ coop: null, coep: null, corp: "cross-origin" });
  });

  it("serves a language file to any page on the web, CORS header and all", async () => {
    const response = await get("/i18n/pt.json");
    expect(response.status).toBe(200);
    expect(policy(response)).toEqual({ coop: null, coep: null, corp: "cross-origin" });
    // The header the embed's `fetch` from somebody else's origin needs (src/i18n/i18n.ts).
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(JSON.parse(await response.text())).toEqual({ "New thread": "Nova conversa" });
  });

  it("serves Inter to any page on the web: a font is a CORS fetch, so both headers", async () => {
    // The embed registers "Mini Inter" in a stranger's document (embed/src/panel/font.ts); without
    // `Access-Control-Allow-Origin` every customer's panel silently falls back to the system font.
    expect(kindFor("/fonts/inter-latin-wght-normal.woff2")).toBe("font");
    expect(kindFor("/fonts/inter-LICENSE.txt")).toBe("asset");
    expect(headersFor("/fonts/inter-latin-wght-normal.woff2", "font")).toEqual({
      "cross-origin-resource-policy": "cross-origin",
      "access-control-allow-origin": "*",
    });
    const response = await get("/fonts/inter-latin-wght-normal.woff2");
    expect(response.status).toBe(200);
    expect(policy(response)).toEqual({ coop: null, coep: null, corp: "cross-origin" });
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("cache-control")).toBe("public, max-age=86400");
  });

  it("marks the R2 mirror cross-origin, which is what an isolated page needs to fetch it", async () => {
    const response = await get("/mediapipe/genai/wasm/genai_wasm_internal.wasm");
    expect(response.status).toBe(200);
    expect(policy(response)).toEqual({ coop: null, coep: null, corp: "cross-origin" });
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
  });

  /**
   * The third local runtime's weights (2026-09-11). Unlike `/litert/`, which is flat and has a closed
   * list of extensions, this prefix carries a repo's own relative layout — so the door is a SHAPE, and
   * what a test has to hold is where that shape stops.
   */
  describe("the /onnx/ door", () => {
    const onnx = (path: string) => worker.fetch(new Request(`https://infinite-site.example${path}`), env);

    it("serves a repo's file, and the one subfolder those repos use", async () => {
      for (const path of [
        "/onnx/onnx-community/gemma-4-E2B-it-ONNX/config.json",
        "/onnx/onnx-community/gemma-4-E2B-it-ONNX/tokenizer.json",
        "/onnx/onnx-community/gemma-4-E2B-it-ONNX/chat_template.jinja",
        "/onnx/onnx-community/gemma-4-E2B-it-ONNX/onnx/decoder_model_merged_q4f16.onnx",
        "/onnx/onnx-community/gemma-4-E2B-it-ONNX/onnx/decoder_model_merged_q4f16.onnx_data",
      ]) {
        const response = await onnx(path);
        expect(response.status, path).toBe(200);
        // Published to be fetched from anywhere, and by an isolated page: both need `cross-origin`.
        expect(policy(response), path).toEqual({ coop: null, coep: null, corp: "cross-origin" });
        expect(response.headers.get("access-control-allow-origin"), path).toBe("*");
        expect(response.headers.get("accept-ranges"), path).toBe("bytes");
        // Content-addressed by the revision in the published key, so it never changes under its name.
        expect(response.headers.get("cache-control"), path).toContain("immutable");
      }
    });

    it("answers a ranged read, which is how three gigabytes arrive", async () => {
      const response = await worker.fetch(
        new Request("https://infinite-site.example/onnx/o/m/onnx/x.onnx_data", { headers: { range: "bytes=0-15" } }),
        env,
      );
      expect(response.status).toBe(206);
      expect(response.headers.get("content-range")).toBe("bytes 0-15/64");
    });

    it("refuses anything outside the shape, and never falls through to the shell", async () => {
      for (const path of [
        "/onnx/only-one-segment", // no repo
        "/onnx/org/repo/too/deep/for/us.onnx", // deeper than the one subfolder
        // A traversal the URL parser does NOT normalise away, which is the one that could reach the
        // key: `%2e%2e` survives `new URL`, so it is the shape's `[A-Za-z0-9._-]` that refuses it.
        // (A plain `/onnx/org/../../etc/passwd` never arrives here at all — `new URL` collapses it to
        // `/etc/passwd`, which is not under this prefix and is answered by the shell like any miss.)
        "/onnx/org/%2e%2e/x.json",
        "/onnx/org/repo/..", // collapses to `/onnx/org/`, which is not a file name
        "/onnx/", // the bare prefix
      ]) {
        const response = await onnx(path);
        expect(response.status, path).toBe(404);
        expect(await response.text(), path).toBe("not found");
      }
    });

    it("answers a preflight, because a cross-origin Range needs one", async () => {
      const response = await worker.fetch(
        new Request("https://infinite-site.example/onnx/o/m/config.json", { method: "OPTIONS" }),
        env,
      );
      expect(response.status).toBe(204);
      expect(response.headers.get("access-control-allow-headers")).toContain("range");
    });
  });

  /**
   * THE PHONE TIER'S DOOR (2026-09-12). Two shapes and two sidecars, and the odd-looking
   * `resolve/main/` segment in the middle of the first one is web-llm's own: `cleanModelUrl` appends
   * it to any model base that is not already a Hub resolve URL, so the published key carries it and
   * `WEBLLM_CATALOG` rows name the model directory plainly.
   */
  describe("the /webllm/ door", () => {
    const webllm = (path: string) => worker.fetch(new Request(`https://infinite-site.example${path}`), env);

    it("serves a model's files and a compiled library", async () => {
      for (const path of [
        "/webllm/Qwen3-0.6B-q4f16_1-MLC/resolve/main/mlc-chat-config.json",
        "/webllm/Qwen3-0.6B-q4f16_1-MLC/resolve/main/params_shard_0.bin",
        "/webllm/Llama-3.2-1B-Instruct-q4f16_1-MLC/resolve/main/tokenizer.json",
        "/webllm/libs/Qwen3-0.6B-q4f16_1_ctx1024_cs128-webgpu.wasm",
      ]) {
        const response = await webllm(path);
        expect(response.status, path).toBe(200);
        expect(policy(response), path).toEqual({ coop: null, coep: null, corp: "cross-origin" });
        expect(response.headers.get("access-control-allow-origin"), path).toBe("*");
        expect(response.headers.get("accept-ranges"), path).toBe("bytes");
        expect(response.headers.get("cache-control"), path).toContain("immutable");
      }
    });

    it("holds the two sidecars for a short time, because a publish adds to them", async () => {
      for (const path of ["/webllm/catalog.json", "/webllm/LICENSES.md"]) {
        const response = await webllm(path);
        expect(response.status, path).toBe(200);
        expect(response.headers.get("cache-control"), path).not.toContain("immutable");
      }
    });

    it("refuses anything outside the two shapes", async () => {
      for (const path of [
        "/webllm/Qwen3-0.6B-q4f16_1-MLC/params_shard_0.bin", // no resolve/main segment
        "/webllm/Qwen3-0.6B-q4f16_1-MLC/resolve/other/params_shard_0.bin", // a branch nobody publishes
        "/webllm/a/resolve/main/deeper/file.bin", // deeper than one file
        "/webllm/libs/not-a-library.js", // libs are wasm and nothing else
        // The traversal `new URL` does NOT collapse: `%2e%2e` survives the parser and lands here as
        // a literal `..`, which is refused by name — a dot is legal in both shapes, so the shape
        // alone cannot say no to it.
        "/webllm/a/%2e%2e/resolve/main/x.bin",
        "/webllm/a..b/resolve/main/x.bin",
        "/webllm/", // the bare prefix
      ]) {
        const response = await webllm(path);
        expect(response.status, path).toBe(404);
        expect(await response.text(), path).toBe("not found");
      }
    });
  });

  it("keeps the app's own bundle to the app, with the embedder policy a Worker entry needs", async () => {
    // The node runtime's module Worker is one of these scripts: without COEP on ITS response the
    // isolated page's `new Worker(...)` is refused (ERR_BLOCKED_BY_RESPONSE) and `node` prints nothing.
    const response = await get("/assets/index-abc123.js");
    expect(policy(response)).toEqual({ coop: null, coep: COEP, corp: "same-origin" });
    expect(response.headers.get("cache-control")).toContain("immutable");
  });

  it("serves the node runtime's Worker script with the embedder policy, or `node` never starts", async () => {
    const response = await get("/assets/node-runtime-worker-bbnBt2xI.js");
    expect(response.status).toBe(200);
    expect(response.headers.get("cross-origin-embedder-policy")).toBe(COEP);
    expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    // A subresource has no opener to sever.
    expect(response.headers.get("cross-origin-opener-policy")).toBeNull();
  });

  it("does not decide a policy for a page a script in the tab is serving", async () => {
    // `/~/…` reaching the network at all means the service worker is not controlling this load, and
    // what comes back is the shell — but the path is still not ours to put a policy on.
    const response = await get("/~/3000/");
    expect(policy(response)).toEqual({ coop: null, coep: null, corp: null });
  });

  it("still answers a HEAD and a 404 the way it did", async () => {
    const head = await worker.fetch(new Request("https://infinite-site.example/", { method: "HEAD" }), env);
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    const missing = await worker.fetch(
      new Request("https://infinite-site.example/litert/not-a-weight.exe"),
      env,
    );
    expect(missing.status).toBe(404);
  });
});
