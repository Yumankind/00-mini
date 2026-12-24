/**
 * THE PAGE READER GETS THE SHELL, AND EVERY SHELL CARRIES ITS ROUTE'S WORDS (2026-09-25).
 *
 * THE REPORT. Six red lines in the console of `/demo`: the site agent's page reader (the embed's
 * crawl, `embed/src/crawl/crawler.ts::fetchPage`) `fetch`es `/features` and Studio Vela's pages in
 * `cors` mode, and the Worker answered the SPA shell only to NAVIGATIONS, so every one of those reads
 * was a 404 and the companion knew nothing about the pages it was standing on. The ruling: a path the
 * SPA knows is a page whoever asks for it. What must NOT move with it is the 2026-09-18 rule
 * (`site-build-assets.test.ts`): a missing build file is a 404 in plain text, and so is an unknown
 * path that nobody navigated to.
 *
 * And the words: every shell the Worker returns has the route's `<title>`, description, canonical URL
 * and og:/twitter: title, url and description written into it (`infinite-site/src/route-meta.ts`),
 * because the reader, the unfurlers and most crawlers parse the HTML and never run the app.
 *
 * The ASSETS stub serves the REAL `index.html` as `/`, so what is replaced is what ships.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import worker from "../../infinite-site/src/index.js";
import { escapeHtml, injectRouteMeta, routeMeta } from "../../infinite-site/src/route-meta.js";

const SHELL = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const SHELL_ETAG = '"shell-v1"';

const FILES: Record<string, { body: string; type: string }> = {
  "/": { body: SHELL, type: "text/html; charset=utf-8" },
  "/assets/index-abc123.js": { body: "console.log(1)", type: "text/javascript" },
};

/** Every request the asset layer saw, so a test can read what the fallback asked it for. */
const seen: Request[] = [];

const env = {
  ASSETS: {
    fetch: async (request: Request): Promise<Response> => {
      seen.push(request);
      const file = FILES[new URL(request.url).pathname];
      if (!file) return new Response("not found", { status: 404 });
      // The real asset layer answers a matching validator with a 304, and so does this stub.
      if (request.headers.get("if-none-match") === SHELL_ETAG) return new Response(null, { status: 304 });
      return new Response(file.body, {
        status: 200,
        headers: { "content-type": file.type, etag: SHELL_ETAG, "content-length": String(new TextEncoder().encode(file.body).length) },
      });
    },
  },
  MODELS: {},
} as unknown as Parameters<typeof worker.fetch>[1];

/** What `fetchPage` sends: a same-origin `fetch`, not a navigation. */
const READER = { "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", accept: "*/*" };
const PAGE = { "sec-fetch-mode": "navigate", accept: "text/html,application/xhtml+xml" };

async function get(path: string, headers: Record<string, string> = {}, method = "GET"): Promise<Response> {
  return await worker.fetch(new Request(`https://mini.0-0.chat${path}`, { method, headers }), env);
}

const titleOf = (html: string) => /<title>([^<]*)<\/title>/.exec(html)?.[1];
const metaOf = (html: string, attr: string, key: string) =>
  new RegExp(`<meta ${attr}="${key.replace(/[:.]/g, "\\$&")}" content="([^"]*)" />`).exec(html)?.[1];
const canonicalOf = (html: string) => /<link rel="canonical" href="([^"]*)" \/>/.exec(html)?.[1];

describe("the page reader's reads of SPA routes", () => {
  it("gets the shell for /features, with the feature list's own title", async () => {
    const response = await get("/features", READER);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    expect(titleOf(html)).toBe("Everything 00 Mini does");
    expect(canonicalOf(html)).toBe("https://mini.0-0.chat/features");
  });

  it("gets the shell for a page of Studio Vela, titled as the studio", async () => {
    const response = await get("/demo/sessions", READER);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(titleOf(html)).toBe("Studio Vela, a demo website with 00 Mini");
    expect(metaOf(html, "property", "og:url")).toBe("https://mini.0-0.chat/demo/sessions");
  });

  it("gets it for every page the reader walks, and for the app's own addresses", async () => {
    const paths = ["/", "/features", "/demo", "/demo/portfolio", "/demo/about", "/demo/faq", "/demo/contact", "/demo/cafe", "/demo/cafe/menu", "/demo/cafe/visit", "/avatars", "/app", "/app/threads/abc", "/inbox", "/stats", "/connect/overblast", "/connect/sponsored"];
    for (const path of paths) {
      const response = await get(path, READER);
      expect(response.status, path).toBe(200);
      expect(titleOf(await response.text()), path).toBe(routeMeta(path).title);
    }
  });

  it("answers a HEAD the same way, with no body", async () => {
    const head = await get("/demo/sessions", READER, "HEAD");
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
  });

  it("still 404s an unknown path nobody navigated to, in plain text", async () => {
    for (const path of ["/nope", "/demo/nope", "/demons", "/features/extra"]) {
      const response = await get(path, READER);
      expect(response.status, path).toBe(404);
      expect(response.headers.get("content-type"), path).toContain("text/plain");
    }
  });

  it("still 404s a missing build file, whoever asks", async () => {
    for (const headers of [READER, PAGE, {}]) {
      const response = await get("/assets/missing.js", headers);
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain("<!doctype");
    }
  });

  it("still serves the build file this deploy has", async () => {
    const response = await get("/assets/index-abc123.js", READER);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("immutable");
  });
});

describe("navigations", () => {
  it("to an unknown path still get the shell, as they always did, with the product's name", async () => {
    const response = await get("/nope", PAGE);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    expect(titleOf(html)).toBe("00 Mini");
    expect(canonicalOf(html)).toBe("https://mini.0-0.chat/nope");
  });

  it("keep the headers the fallback always set: short-lived, and labelled a document", async () => {
    const response = await get("/features", PAGE);
    expect(response.headers.get("cache-control")).toBe("public, max-age=300");
    expect(response.headers.get("cross-origin-opener-policy")).toBe("same-origin");
  });

  it("get every share tag for their route", async () => {
    const html = await (await get("/demo/cafe/menu", PAGE)).text();
    const meta = routeMeta("/demo/cafe/menu");
    expect(titleOf(html)).toBe("Café Mira, a demo website with 00 Mini");
    expect(metaOf(html, "name", "description")).toBe(meta.description);
    expect(metaOf(html, "property", "og:title")).toBe(meta.title);
    expect(metaOf(html, "property", "og:url")).toBe(meta.canonical);
    expect(metaOf(html, "property", "og:description")).toBe(meta.share);
    expect(metaOf(html, "name", "twitter:title")).toBe(meta.title);
    expect(metaOf(html, "name", "twitter:description")).toBe(meta.share);
    // The card's picture is the same on every page, and is left exactly where it was.
    expect(metaOf(html, "property", "og:image")).toBe("https://mini.0-0.chat/og.png");
    expect(metaOf(html, "name", "twitter:image")).toBe("https://mini.0-0.chat/og.png");
    // One of each, not the original plus a second copy.
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html.match(/rel="canonical"/g)).toHaveLength(1);
    expect(html.match(/property="og:title"/g)).toHaveLength(1);
  });
});

describe("the validators on a rewritten shell", () => {
  it("drops the ETag and the length of a body that changed, since they describe index.html", async () => {
    const response = await get("/features", PAGE);
    expect(response.headers.get("etag")).toBeNull();
    expect(response.headers.get("content-length")).toBeNull();
  });

  it("does not forward the browser's validator for another path to the asset layer", async () => {
    seen.length = 0;
    const response = await get("/features", { ...PAGE, "if-none-match": SHELL_ETAG });
    // Forwarded, the asset layer would answer 304 for "/", which the fallback would turn into a 404.
    expect(response.status).toBe(200);
    expect(seen.at(-1)?.headers.get("if-none-match")).toBeNull();
  });

  it("leaves `/` byte-for-byte as built, and keeps its ETag", async () => {
    const response = await get("/", PAGE);
    expect(response.status).toBe(200);
    expect(response.headers.get("etag")).toBe(SHELL_ETAG);
    expect(await response.text()).toBe(SHELL);
  });
});

describe("injectRouteMeta", () => {
  it("escapes what it writes", () => {
    expect(escapeHtml(`a&b<c>"d'`)).toBe("a&amp;b&lt;c&gt;&quot;d'");
    const html = injectRouteMeta(SHELL, {
      title: `Tom & "Jerry" <script>`,
      description: `x" onload="alert(1)`,
      share: "<b>",
      canonical: "https://mini.0-0.chat/x'&y",
    });
    expect(titleOf(html)).toBe("Tom &amp; &quot;Jerry&quot; &lt;script&gt;");
    expect(metaOf(html, "name", "description")).toBe("x&quot; onload=&quot;alert(1)");
    expect(metaOf(html, "property", "og:description")).toBe("&lt;b&gt;");
    expect(canonicalOf(html)).toBe("https://mini.0-0.chat/x'&amp;y");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain('" onload="');
  });

  it("escapes a requested path that reaches the canonical URL through a navigation", async () => {
    const html = await (await get("/a&b'c", PAGE)).text();
    expect(canonicalOf(html)).toBe("https://mini.0-0.chat/a&amp;b'c");
  });

  it("treats a `$` in a value as text, not as a back-reference", () => {
    const html = injectRouteMeta(SHELL, { ...routeMeta("/"), title: "$& $1 $$" });
    expect(titleOf(html)).toBe("$&amp; $1 $$");
  });

  it("adds a tag the shell does not have before </head>, and leaves a headless document alone", () => {
    const bare = "<!doctype html><html><head><title>x</title></head><body></body></html>";
    const out = injectRouteMeta(bare, routeMeta("/features"));
    expect(titleOf(out)).toBe("Everything 00 Mini does");
    expect(canonicalOf(out)).toBe("https://mini.0-0.chat/features");
    expect(metaOf(out, "property", "og:title")).toBe("Everything 00 Mini does");
    expect(out.indexOf('rel="canonical"')).toBeLessThan(out.indexOf("</head>"));
    // The stubs other Worker tests use have a title and nothing else: the title still changes.
    expect(injectRouteMeta("<!doctype html><title>00 Mini</title>", routeMeta("/features"))).toBe(
      "<!doctype html><title>Everything 00 Mini does</title>",
    );
  });
});
