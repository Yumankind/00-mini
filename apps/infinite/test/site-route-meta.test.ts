/**
 * EACH PAGE'S OWN TITLE, DESCRIPTION AND CANONICAL URL (2026-09-25) — `src/mini/route-meta.ts`.
 *
 * Three levels, because they fail differently:
 *
 *   1. the table — what each route is called, which is copy and is pinned word for word, because a
 *      title is what a search result, a shared link and the site agent's page index all print;
 *   2. the TWO COPIES agreeing — the Worker's `apps/infinite-site/src/route-meta.ts` cannot import
 *      this module (that folder has no package.json), so every exported table and every answer is
 *      held equal here, the way `demo-module.test.ts` holds `PLACEHOLDER_BASE` equal;
 *   3. the head actually being written — `applyRouteMeta` against a small fake document, and the
 *      shell `index.html` agreeing with the table's row for `/`, which is what lets the Worker leave
 *      `/` byte-for-byte as built.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as worker from "../../infinite-site/src/route-meta.js";
import * as app from "../src/mini/route-meta.js";
import {
  APP_PATH,
  CONNECT_PATH,
  DEMO_PATH,
  FEATURES_PATH,
  INBOX_PATH,
  SPONSORED_CONNECT_PATH,
  STATS_PATH,
  AVATARS_PATH,
  isAppUrl,
  isAvatarsUrl,
  isDemoUrl,
  isFeaturesUrl,
} from "../src/mini/nav.js";
import { DEMO_ROUTES } from "../src/demo/pages.js";

const { routeMeta, isKnownRoute, normalisePath, applyRouteMeta, HOME_DESCRIPTION, HOME_SHARE, HOME_TITLE } = app;

const VELA_TITLE = "Studio Vela, a demo website with 00 Mini";
const MIRA_TITLE = "Café Mira, a demo website with 00 Mini";

/** Every path either copy has an opinion about, and a few it must not. */
const PROBES = [
  "/",
  "/?claim=app_1",
  "/#install",
  "/features",
  "/features/",
  "/features?from=hero#git",
  "/demo",
  "/demo/",
  ...DEMO_ROUTES.map((r) => r.path),
  "/demo/cafe",
  "/demo/cafe/menu",
  "/demo/cafe/visit/",
  "/demo/nope",
  "/demons",
  "/avatars",
  "/app",
  "/app/threads/abc",
  "/application",
  "/inbox",
  "/stats",
  "/connect/overblast?code=x",
  "/connect/sponsored",
  "/connect",
  "/nope",
  "https://mini.0-0.chat/features",
  "http://[",
  "",
];

// ── 1 · the table ───────────────────────────────────────────────────────────────────────────────

describe("routeMeta", () => {
  it("names the landing with the words index.html ships", () => {
    expect(routeMeta("/")).toEqual({
      title: "00 Mini — an AI agent you don't install",
      description: HOME_DESCRIPTION,
      share: HOME_SHARE,
      canonical: "https://mini.0-0.chat/",
    });
  });

  it("names the feature list", () => {
    expect(routeMeta("/features")).toEqual({
      title: "Everything 00 Mini does",
      description: "Every feature of 00 Mini, grouped by what the browser gives it, with a roadmap of what is not built yet.",
      share: "Every feature of 00 Mini, grouped by what the browser gives it, with a roadmap of what is not built yet.",
      canonical: "https://mini.0-0.chat/features",
    });
  });

  it("names every page of Studio Vela as the studio, each with its own canonical URL", () => {
    const description = "Try 00 Mini for Websites on a demo photography studio: ask it anything, and see what the owner sees.";
    for (const path of ["/demo", "/demo/portfolio", "/demo/sessions", "/demo/about", "/demo/faq", "/demo/contact"]) {
      expect(routeMeta(path), path).toEqual({ title: VELA_TITLE, description, share: description, canonical: `https://mini.0-0.chat${path}` });
    }
  });

  it("covers every page the demo's own route table has — a new page of the studio needs a row here", () => {
    for (const route of DEMO_ROUTES) expect(routeMeta(route.path).title, route.path).toBe(VELA_TITLE);
  });

  it("names every page of Café Mira as the café", () => {
    const description = "Try 00 Mini for Websites on a demo café: a menu, a basket, and a companion that guides you to the right dish.";
    for (const path of ["/demo/cafe", "/demo/cafe/menu", "/demo/cafe/visit"]) {
      expect(routeMeta(path), path).toEqual({ title: MIRA_TITLE, description, share: description, canonical: `https://mini.0-0.chat${path}` });
    }
  });

  it("names the face gallery, and gives everything else the product's name and the landing's description", () => {
    expect(routeMeta("/avatars").title).toBe("Faces — 00 Mini");
    expect(routeMeta("/avatars").description).toBe(HOME_DESCRIPTION);
    for (const path of ["/app", "/app/threads/abc", "/inbox", "/connect/overblast", "/nope", "/demo/nope"]) {
      const meta = routeMeta(path);
      expect(meta.title, path).toBe("00 Mini");
      expect(meta.description, path).toBe(HOME_DESCRIPTION);
      // The landing's share line is the landing's: nowhere else claims to be the card.
      expect(meta.share, path).toBe(HOME_DESCRIPTION);
    }
  });

  it("makes the canonical URL absolute, with no query, no hash, and no trailing slash but the root's", () => {
    expect(routeMeta("/features/").canonical).toBe("https://mini.0-0.chat/features");
    expect(routeMeta("/features?from=hero#git").canonical).toBe("https://mini.0-0.chat/features");
    expect(routeMeta("/demo/cafe/visit/").canonical).toBe("https://mini.0-0.chat/demo/cafe/visit");
    expect(routeMeta("/?claim=app_1").canonical).toBe("https://mini.0-0.chat/");
    expect(routeMeta("/#install").canonical).toBe("https://mini.0-0.chat/");
    // An absolute URL on another host still names a path on THIS one: the table is about pages here.
    expect(routeMeta("https://example.com/features").canonical).toBe("https://mini.0-0.chat/features");
    expect(normalisePath("http://[")).toBe("/");
    expect(normalisePath("")).toBe("/");
  });

  it("does not answer from the object prototype", () => {
    expect(routeMeta("/constructor").title).toBe("00 Mini");
    expect(routeMeta("/__proto__").title).toBe("00 Mini");
  });
});

describe("isKnownRoute — the paths the SPA answers with a screen", () => {
  it("is every titled page and the app's own addresses", () => {
    for (const path of ["/", "/features", "/demo", "/demo/sessions", "/demo/cafe/menu", "/avatars", "/app", "/app/threads/abc", "/inbox", "/stats", CONNECT_PATH, SPONSORED_CONNECT_PATH]) {
      expect(isKnownRoute(path), path).toBe(true);
    }
  });

  it("is nothing else — a typo under the demo is not the demo", () => {
    for (const path of ["/nope", "/demo/nope", "/demons", "/application", "/connect", "/features/extra", "/assets/index.js", "/demo/portraits/a.jpg"]) {
      expect(isKnownRoute(path), path).toBe(false);
    }
  });

  it("agrees with nav.ts: every path it gives a screen of its own is known", () => {
    for (const path of [APP_PATH, CONNECT_PATH, SPONSORED_CONNECT_PATH, INBOX_PATH, STATS_PATH]) {
      expect(isAppUrl(path), path).toBe(true);
      expect(isKnownRoute(path), path).toBe(true);
    }
    expect(isAvatarsUrl(AVATARS_PATH) && isKnownRoute(AVATARS_PATH)).toBe(true);
    expect(isFeaturesUrl(FEATURES_PATH) && isKnownRoute(FEATURES_PATH)).toBe(true);
    for (const route of DEMO_ROUTES) expect(isDemoUrl(route.path) && isKnownRoute(route.path), route.path).toBe(true);
    expect(isDemoUrl(DEMO_PATH)).toBe(true);
  });
});

// ── 2 · the two copies ──────────────────────────────────────────────────────────────────────────

describe("the Worker's copy", () => {
  it("exports the same tables, value for value", () => {
    expect(worker.SITE_ORIGIN).toBe(app.SITE_ORIGIN);
    expect(worker.HOME_TITLE).toBe(app.HOME_TITLE);
    expect(worker.HOME_DESCRIPTION).toBe(app.HOME_DESCRIPTION);
    expect(worker.HOME_SHARE).toBe(app.HOME_SHARE);
    expect(worker.DEFAULT_TITLE).toBe(app.DEFAULT_TITLE);
    expect(worker.ROUTE_TITLES).toEqual(app.ROUTE_TITLES);
    expect(worker.APP_ROUTES).toEqual(app.APP_ROUTES);
    expect(worker.ROUTE_PREFIXES).toEqual(app.ROUTE_PREFIXES);
    expect(worker.META_TAGS).toEqual(app.META_TAGS);
  });

  it("gives the same answer for every probe", () => {
    for (const url of PROBES) {
      expect(worker.routeMeta(url), url).toEqual(app.routeMeta(url));
      expect(worker.isKnownRoute(url), url).toBe(app.isKnownRoute(url));
      expect(worker.normalisePath(url), url).toBe(app.normalisePath(url));
    }
  });
});

// ── 3 · the head ────────────────────────────────────────────────────────────────────────────────

/** Enough of a document for `applyRouteMeta`: a title, a head, and attribute-selector lookups. */
function fakeDocument(present: string[] = []): app.HeadDocument & { nodes: Map<string, Map<string, string>>; writes: number } {
  const nodes = new Map<string, Map<string, string>>();
  let writes = 0;
  const element = (attrs: Map<string, string>): app.HeadElement => ({
    setAttribute: (name, value) => {
      writes += 1;
      attrs.set(name, value);
    },
    getAttribute: (name) => attrs.get(name) ?? null,
  });
  for (const selector of present) nodes.set(selector, new Map());
  const doc = {
    nodes,
    get writes() {
      return writes;
    },
    title: "",
    head: {
      appendChild: () => undefined,
    },
    querySelector: (selector: string) => {
      const attrs = nodes.get(selector);
      return attrs ? element(attrs) : null;
    },
    createElement: (tag: string) => {
      const attrs = new Map<string, string>();
      // Register under the selector it will be looked up by, once its key attribute is set.
      return {
        setAttribute: (name: string, value: string) => {
          writes += 1;
          attrs.set(name, value);
          if (name === "rel" || name === "name" || name === "property") nodes.set(`${tag}[${name}="${value}"]`, attrs);
        },
        getAttribute: (name: string) => attrs.get(name) ?? null,
      };
    },
  };
  return doc;
}

describe("applyRouteMeta", () => {
  it("writes the title, the canonical link and every share tag", () => {
    const doc = fakeDocument(['meta[name="description"]', 'meta[property="og:title"]']);
    applyRouteMeta(doc, routeMeta("/demo/sessions"));
    expect(doc.title).toBe(VELA_TITLE);
    const read = (selector: string, attr: string) => doc.nodes.get(selector)?.get(attr);
    expect(read('link[rel="canonical"]', "href")).toBe("https://mini.0-0.chat/demo/sessions");
    expect(read('meta[name="description"]', "content")).toContain("demo photography studio");
    expect(read('meta[property="og:title"]', "content")).toBe(VELA_TITLE);
    expect(read('meta[property="og:url"]', "content")).toBe("https://mini.0-0.chat/demo/sessions");
    expect(read('meta[property="og:description"]', "content")).toContain("demo photography studio");
    expect(read('meta[name="twitter:title"]', "content")).toBe(VELA_TITLE);
    expect(read('meta[name="twitter:description"]', "content")).toContain("demo photography studio");
  });

  it("writes nothing a second time when nothing changed", () => {
    const doc = fakeDocument();
    applyRouteMeta(doc, routeMeta("/features"));
    const after = doc.writes;
    applyRouteMeta(doc, routeMeta("/features"));
    expect(doc.writes).toBe(after);
    // …and a move rewrites what differs.
    applyRouteMeta(doc, routeMeta("/"));
    expect(doc.title).toBe(HOME_TITLE);
    expect(doc.nodes.get('meta[property="og:description"]')?.get("content")).toBe(HOME_SHARE);
  });

  it("is applied by Root.vue on mount and on every url change", () => {
    const root = readFileSync(new URL("../src/Root.vue", import.meta.url), "utf8");
    expect(root).toContain('import { applyRouteMeta, routeMeta } from "./mini/route-meta.js";');
    expect(root).toContain("onMounted(() => applyRouteMeta<Element>(document, routeMeta(url.value)));");
    expect(root).toContain("watch(url, (next) => applyRouteMeta<Element>(document, routeMeta(next)));");
  });
});

describe("index.html", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const meta = (attr: string, key: string) =>
    new RegExp(`<meta ${attr}="${key.replace(/[:.]/g, "\\$&")}" content="([^"]*)" />`).exec(html)?.[1];

  it("carries the table's row for `/`, so the Worker's rewrite of `/` changes nothing", () => {
    const home = routeMeta("/");
    expect(/<title>([^<]*)<\/title>/.exec(html)?.[1]).toBe(home.title);
    expect(html).toContain(`<link rel="canonical" href="${home.canonical}" />`);
    for (const tag of app.META_TAGS) expect(meta(tag.attr, tag.key), tag.key).toBe(home[tag.field]);
    expect(worker.injectRouteMeta(html, worker.routeMeta("/"))).toBe(html);
  });

  it("paints the landing's neutral base before anything loads, and tells the browser chrome the same", () => {
    expect(html).toContain('<meta name="theme-color" content="#f7f6f3" media="(prefers-color-scheme: light)" />');
    expect(html).toContain('<meta name="theme-color" content="#0f0f10" media="(prefers-color-scheme: dark)" />');
    const style = html.slice(html.indexOf("<style>"), html.indexOf("</style>"));
    expect(style).not.toContain("#ffffff");
    expect(style.match(/background: #f7f6f3;/g)).toHaveLength(2);
    expect(style).toMatch(/html,\s*body\s*\{[^}]*background: #0f0f10;/);
  });
});
