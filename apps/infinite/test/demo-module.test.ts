/**
 * `/m/<name>.demo.js` — THE EDGE ROAD THAT GIVES `/demo` AN OWNER VIEW IN PRODUCTION (phase D).
 *
 * WHAT WAS WRONG. `/demo` runs the shipped widget against an in-page fake of the registry, and it
 * points the widget at it by rewriting one compiled-in string. `e.js` it can rewrite itself — it
 * fetches the bundle and runs a patched copy. `m/registry.js` it cannot: the loader reaches it with
 * `import(url)`, which is not a `fetch`, and the module imports sibling chunks by relative path, so a
 * blob URL resolves them against the blob. Only the SERVER can patch it — and until phase D only the
 * dev middleware did. So the demo worked on a dev server and had an empty owner view on the deploy,
 * in exactly the feature the page exists to show.
 *
 * WHY THIS TEST LIVES HERE. `apps/infinite-site` has no `package.json` and no `node_modules` — the
 * same reason `isolation-headers.test.ts` reaches across the boundary. Three levels are checked,
 * because they fail differently:
 *
 *   1. the pure rule (`rewriteForDemo`, `demoModuleSource`) — a substitution that is wrong here is
 *      wrong everywhere;
 *   2. the WORKER putting it on a real response, with the headers a cross-origin `import()` needs —
 *      a rewrite that is right in a function and comes back with `Cross-Origin-Resource-Policy:
 *      same-origin` is a module no third-party page can load;
 *   3. the two sides agreeing — the demo page's own constants (`src/demo/embed-host.ts`,
 *      `src/demo/fake-registry.ts`) are a SECOND SPELLING of the Worker's, because the Worker cannot
 *      import from a package it is not built with. Held equal here, which is the check the shared
 *      import would have been.
 */
import { describe, expect, it } from "vitest";
import {
  DEMO_API_PREFIX,
  PLACEHOLDER_BASE as WORKER_PLACEHOLDER,
  demoModuleSource,
  rewriteForDemo,
} from "../../infinite-site/src/demo-module.js";
import { kindFor } from "../../infinite-site/src/headers.js";
import worker from "../../infinite-site/src/index.js";
import {
  DEMO_REGISTRY_MODULE_PATH,
  PLACEHOLDER_BASE,
  REGISTRY_MODULE_PATH,
  patchEmbedBase,
  patchRegistryModule,
} from "../src/demo/embed-host.js";
import { demoApiBase } from "../src/demo/fake-registry.js";

// ── 1 · the pure rule ────────────────────────────────────────────────────────────────────────────

describe("which module a demo name asks for", () => {
  it("maps `/m/<name>.demo.js` back to the file that was actually built", () => {
    expect(demoModuleSource("/m/registry.demo.js")).toBe("/m/registry.js");
    expect(demoModuleSource("/m/telemetry.demo.js")).toBe("/m/telemetry.js");
  });

  it("is not a door to anything else under /m/", () => {
    // The real modules keep their own route; this one answers only the second name.
    expect(demoModuleSource("/m/registry.js")).toBeNull();
    expect(demoModuleSource("/m/registry.demo.mjs")).toBeNull();
    expect(demoModuleSource("/m/sub/registry.demo.js")).toBeNull();
    // A dot-segment cannot even be spelled in the shape, which is the point of the shape.
    expect(demoModuleSource("/m/../secrets.demo.js")).toBeNull();
    expect(demoModuleSource("/e/ia_abc.js")).toBeNull();
    expect(demoModuleSource("/")).toBeNull();
  });
});

describe("rewriteForDemo", () => {
  it("points the compiled-in registry host at the asking origin's demo prefix", () => {
    const source = `const B="${WORKER_PLACEHOLDER}";export{B}`;
    const out = rewriteForDemo(source, "https://0-0.chat");
    expect(out.changed).toBe(true);
    expect(out.source).toContain("https://0-0.chat/infinite-demo");
    expect(out.source).not.toContain(WORKER_PLACEHOLDER);
  });

  it("rewrites every occurrence, not the first one", () => {
    const source = `a("${WORKER_PLACEHOLDER}");b("${WORKER_PLACEHOLDER}")`;
    expect(rewriteForDemo(source, "https://x.example").source).not.toContain(WORKER_PLACEHOLDER);
  });

  it("says so rather than pretending when the placeholder is not in the bundle", () => {
    // A build with a real base compiled in has nothing to rewrite, and `/demo` has to be able to tell
    // that from "it was rewritten" — otherwise the owner view is empty with no reason on the screen.
    const out = rewriteForDemo("export const B='https://registry.example/infinite'", "https://0-0.chat");
    expect(out.changed).toBe(false);
    expect(out.source).toBe("export const B='https://registry.example/infinite'");
  });

  it("never lands on `/infinite`, which a real registry on this origin would own", () => {
    expect(DEMO_API_PREFIX).toBe("/infinite-demo");
    const out = rewriteForDemo(`"${WORKER_PLACEHOLDER}"`, "https://0-0.chat/");
    // The trailing slash of the origin is not doubled into the path.
    expect(out.source).toBe('"https://0-0.chat/infinite-demo"');
  });

  it("escapes an origin that would otherwise end the string literal it is spliced into", () => {
    const out = rewriteForDemo(`"${WORKER_PLACEHOLDER}"`, 'https://a"b\\c');
    expect(out.source).toBe('"https://a\\"b\\\\c/infinite-demo"');
  });
});

// ── 2 · the Worker actually serving it ───────────────────────────────────────────────────────────

const MODULE = `const API_BASE="${WORKER_PLACEHOLDER}";export{API_BASE};`;

const ASSETS = {
  fetch: async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    if (path === "/m/registry.js") {
      return new Response(MODULE, { status: 200, headers: { "content-type": "text/javascript" } });
    }
    if (path === "/") {
      return new Response("<!doctype html><title>shell</title>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    return new Response("not found", { status: 404 });
  },
};

const env = { ASSETS, MODELS: {} } as unknown as Parameters<typeof worker.fetch>[1];

async function get(path: string, method = "GET"): Promise<Response> {
  return await worker.fetch(new Request(`https://0-0.chat${path}`, { method }), env);
}

describe("the Worker's demo-module route", () => {
  it("serves the built module with the demo's own registry base in it", async () => {
    const res = await get("/m/registry.demo.js");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/javascript");
    const body = await res.text();
    expect(body).toContain("https://0-0.chat/infinite-demo");
    expect(body).not.toContain(WORKER_PLACEHOLDER);
  });

  it("carries the headers a cross-origin dynamic import needs", async () => {
    const res = await get("/m/registry.demo.js");
    // `import()` is a CORS fetch: the resource policy alone leaves the module dead on a page that is
    // not this origin, which is every page the widget ever stands on.
    expect(res.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    // Never immutable: the build behind this name is content-addressed by the deploy, not by the name.
    expect(res.headers.get("cache-control")).toBe("public, no-cache");
    // The path is `/m/*`, so the shared policy map already calls it what it is.
    expect(kindFor("/m/registry.demo.js")).toBe("embed");
  });

  it("404s a demo name with no module behind it rather than answering with the shell", async () => {
    // The loader `import()`s this URL. An HTML page arriving as a module is a syntax error with no
    // cause in it, which is the worst possible way for a missing file to be reported.
    const res = await get("/m/nosuch.demo.js");
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain("<!doctype");
  });

  it("leaves the real `/m/*` module exactly as it was built", async () => {
    // Every registered site on the web loads this one, identically. An answer that depended on who
    // was asking is one CDN hit away from handing a stranger's site a registry pointed at this origin.
    const res = await get("/m/registry.js");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(MODULE);
  });

  it("answers a HEAD with the headers and no body", async () => {
    const res = await get("/m/registry.demo.js", "HEAD");
    expect(res.status).toBe(200);
    expect(res.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    expect(await res.text()).toBe("");
  });
});

// ── 3 · the two spellings ────────────────────────────────────────────────────────────────────────

describe("the demo page and the Worker agree", () => {
  it("rewrites the same placeholder string", () => {
    expect(PLACEHOLDER_BASE).toBe(WORKER_PLACEHOLDER);
  });

  it("asks for the module the Worker answers on", () => {
    expect(demoModuleSource(DEMO_REGISTRY_MODULE_PATH)).toBe(REGISTRY_MODULE_PATH);
  });

  it("listens where the Worker points the widget", () => {
    // The fake intercepts `demoApiBase(origin)`; the Worker writes `origin + DEMO_API_PREFIX` into
    // the module. A mismatch here is a widget calling a path nothing in the tab answers — and the
    // symptom is an owner view that is empty for a reason nobody can see.
    const origin = "https://0-0.chat";
    expect(demoApiBase(origin)).toBe(rewriteForDemo(WORKER_PLACEHOLDER, origin).source);
    expect(demoApiBase(origin)).toBe(`${origin}${DEMO_API_PREFIX}`);
  });

  it("patches a bundle the same way the Worker patches a module", () => {
    const bundle = `x("${PLACEHOLDER_BASE}");import("${REGISTRY_MODULE_PATH}")`;
    const based = patchEmbedBase(bundle, demoApiBase("https://0-0.chat"))!;
    expect(based).toContain("https://0-0.chat/infinite-demo");
    const out = patchRegistryModule(based);
    expect(out.changed).toBe(true);
    expect(out.source).toContain(DEMO_REGISTRY_MODULE_PATH);
    expect(out.source).not.toContain(`"${REGISTRY_MODULE_PATH}"`);
  });

  it("says so when the loader does not name the module it expected", () => {
    const out = patchRegistryModule("no lazy import in here");
    expect(out.changed).toBe(false);
    expect(out.source).toBe("no lazy import in here");
  });
});
