/**
 * THE DEMO WEBSITE'S OWN MACHINERY — its routes, its settings document, the file that serves it, and
 * the one substitution that lets the shipped `e.js` reach the demo's registry.
 *
 * Four things are pinned here and each of them is silent when it breaks:
 *
 *  1. **`/demo` is a PREFIX now** (`isDemoUrl`), and the three other screens are not. A regression
 *     here shows up as `/demo/faq` rendering the landing page, which looks like a routing accident
 *     rather than like a rule that was changed.
 *  2. **The shop's document is the shop's, and it is served by the shop.** It used to ship as the
 *     static file at the origin's well-known path; that path is the 00 Mini's own now
 *     (`test/origin-site-file.test.ts`), so `demoSiteConfig()` is the document and `site-file.ts` is
 *     what puts it where the loader looks. Put the shop back into `public/.well-known/` and every
 *     widget on this origin — the landing's included — would introduce itself as a portrait studio.
 *  3. **The document VALIDATES.** `validateSiteConfig` is what the loader runs it through, and a field
 *     it clamps or drops is a setting the demo believes it has and does not.
 *  4. **The substitution finds its string.** `embed-host.ts` rewrites the compiled-in registry base;
 *     the day that placeholder changes spelling, `/demo`'s owner view goes quietly empty.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEMO_FAQ, DEMO_ROUTES, DEMO_SESSIONS, pageFor } from "../src/demo/pages.js";
import { DEMO_LINK_PUB, DEMO_SITE_NAME, demoSiteConfig } from "../src/demo/site-config.js";
import { demoSiteConfigWith, storeAppearance, storedAppearance } from "../src/demo/customise.js";
import { PLACEHOLDER_BASE, patchEmbedBase } from "../src/demo/embed-host.js";
import { SITE_FILE_PATH, etagFor, installSiteFileRoute, shopFile } from "../src/demo/site-file.js";
import {
  KNOWLEDGE_PAGE,
  KNOWLEDGE_PATH,
  knowledgeHtml,
  knowledgeMarkdown,
  knowledgeSitemap,
} from "../src/demo/knowledge.js";
import { isAvatarsUrl, isDemoUrl, isFeaturesUrl } from "../src/mini/nav.js";
import { validateSiteConfig } from "../embed/src/site-config.js";

const HERE = dirname(fileURLToPath(import.meta.url));
/** The ONE site file this origin has — and it is the product's, not the shop's. See the header. */
const ORIGIN_SITE_FILE = resolve(HERE, "../public/.well-known/infinite-agent.json");

describe("`/demo` is a prefix, and it is the only one", () => {
  it("matches the shop's own pages", () => {
    expect(isDemoUrl("/demo")).toBe(true);
    expect(isDemoUrl("/demo/")).toBe(true);
    expect(isDemoUrl("/demo/sessions")).toBe(true);
    expect(isDemoUrl("/demo/faq")).toBe(true);
    expect(isDemoUrl("/demo/contact?from=landing")).toBe(true);
  });

  it("matches at a segment boundary and nowhere else", () => {
    expect(isDemoUrl("/demonstration")).toBe(false);
    expect(isDemoUrl("/demos")).toBe(false);
    expect(isDemoUrl("/")).toBe(false);
    expect(isDemoUrl("/app")).toBe(false);
  });

  it("still lets the app's deep links win on any path", () => {
    expect(isDemoUrl("/demo/faq?claim=abc")).toBe(false);
    expect(isDemoUrl("/demo?receive")).toBe(false);
    expect(isDemoUrl("/demo#receive")).toBe(false);
  });

  it("leaves the other two screens exact — a URL under them is a typo, not a screen", () => {
    expect(isFeaturesUrl("/features")).toBe(true);
    expect(isFeaturesUrl("/features/brains")).toBe(false);
    expect(isAvatarsUrl("/avatars")).toBe(true);
    expect(isAvatarsUrl("/avatars/cat")).toBe(false);
  });
});

describe("the shop's routes", () => {
  it("are six, all under /demo, all distinct", () => {
    expect(DEMO_ROUTES).toHaveLength(6);
    expect(new Set(DEMO_ROUTES.map((r) => r.path)).size).toBe(6);
    for (const route of DEMO_ROUTES) expect(isDemoUrl(route.path)).toBe(true);
  });

  it("read a URL back to the page it means", () => {
    expect(pageFor("/demo").id).toBe("home");
    expect(pageFor("/demo/sessions").id).toBe("sessions");
    expect(pageFor("/demo/faq/").id).toBe("faq");
    expect(pageFor("/demo/contact?x=1#y").id).toBe("contact");
  });

  it("send anything else under /demo to the home page rather than to a not-found", () => {
    // A fictional shop that could show somebody a 404 would be demonstrating nothing while looking
    // broken doing it.
    expect(pageFor("/demo/nowhere").id).toBe("home");
    expect(pageFor("::: not a url").id).toBe("home");
  });

  it("has prices and questions for the companion to answer from", () => {
    expect(DEMO_SESSIONS.length).toBeGreaterThanOrEqual(4);
    expect(DEMO_FAQ.some((row) => /family/i.test(row.q))).toBe(true);
    // The reel's Corner scene answers this exact question off this exact page.
    expect(DEMO_FAQ.find((row) => /family/i.test(row.q))!.a).toContain("90 minutes");
  });
});

describe("Studio Vela's site file", () => {
  it("is served by Studio Vela's own route, because the origin's well-known path is not the shop's", async () => {
    // The document the Customise panel merges into IS the one the loader gets: one module, served
    // from memory by the fiction's own server, the way its knowledge file and sitemap already are.
    const host = {
      fetch: (() => Promise.resolve(new Response("the origin's own file"))) as unknown as typeof fetch,
    };
    installSiteFileRoute({ origin: "https://demo.test", read: () => demoSiteConfig(), host });
    const served = await host.fetch(`https://demo.test${SITE_FILE_PATH}`);
    expect(await served.json()).toEqual(demoSiteConfig());
  });

  it("is NOT what the origin publishes at that path", () => {
    // The trap this replaces a test for: the shop's file sat here, named no ref, and `resolveSiteConfig`
    // therefore handed Studio Vela's intro, launcher and placeholder key to every widget on this
    // origin — the landing's real one included.
    const onDisk = JSON.parse(readFileSync(ORIGIN_SITE_FILE, "utf8")) as { intro?: { name?: string } };
    expect(onDisk.intro?.name).not.toBe(DEMO_SITE_NAME);
  });

  it("validates the way the loader validates it — nothing clamped, nothing dropped", () => {
    const { config, notes } = validateSiteConfig(demoSiteConfig());
    expect(notes).toEqual([]);
    expect(config).toEqual(demoSiteConfig());
  });

  it("carries no ref, so it pairs with whatever ref this browser minted", () => {
    // `resolveSiteConfig` IGNORES a site file whose ref names another app; the ref on /demo is per
    // browser and unknowable to a file in git, so naming one would break the demo for everybody.
    expect(demoSiteConfig().ref).toBeUndefined();
    expect(DEMO_LINK_PUB).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("turns on everything the Websites story promises, and nothing it does not", () => {
    const caps = demoSiteConfig().capabilities;
    expect(caps).toEqual({
      search: true,
      navigate: true,
      highlight: true,
      messages: true,
      leads: true,
      feedback: true,
      telemetry: true,
      errorsToAgent: true,
      // A portrait studio's website has no use for an agent writing files.
      documents: false,
      memory: false,
      // Studio Vela has no Overblast workspace, so these two decide
      // nothing on the demo. They are on because that is what an unanswered document means.
      workspace: true,
      tasks: true,
      // Nothing a visitor sends is kept on the demo (website chat phase 3's pictures stay off).
      attachments: false,
    });
  });

  it("carries the plan's three triggers, on the pages they belong to", () => {
    const triggers = demoSiteConfig().triggers;
    expect(triggers.map((t) => t.id)).toEqual(["sessions-nudge", "faq-wink", "error-help"]);
    expect(triggers[0]!.when).toMatchObject({ path: "/demo/sessions", afterMs: 8000 });
    expect(triggers[1]!.then.mood?.motion).toBe("wink");
    expect(triggers[2]!.when.error).toBe(true);
  });
});

describe("the visit's own look", () => {
  /** A `Storage` that is a Map, so the test needs no DOM. */
  function fakeStore(): Storage {
    const map = new Map<string, string>();
    return {
      get length() {
        return map.size;
      },
      clear: () => map.clear(),
      getItem: (k: string) => map.get(k) ?? null,
      key: (i: number) => [...map.keys()][i] ?? null,
      removeItem: (k: string) => map.delete(k),
      setItem: (k: string, v: string) => void map.set(k, v),
    } as Storage;
  }

  it("remembers and forgets one appearance", () => {
    const store = fakeStore();
    expect(storedAppearance(store)).toBeNull();
    storeAppearance({ position: "bottom-left" }, store);
    expect(storedAppearance(store)).toEqual({ position: "bottom-left" });
    storeAppearance(null, store);
    expect(storedAppearance(store)).toBeNull();
  });

  it("survives a storage that will not remember, and one holding rubbish", () => {
    expect(storedAppearance(null)).toBeNull();
    const store = fakeStore();
    store.setItem("00mini.demo.appearance", "{ not json");
    expect(storedAppearance(store)).toBeNull();
  });

  it("merges a partial choice over the document without erasing the rest of the block", () => {
    const merged = demoSiteConfigWith({ position: "bottom-left", size: "l" });
    expect(merged.appearance.position).toBe("bottom-left");
    expect(merged.appearance.size).toBe("l");
    // The fields nobody touched are still Studio Vela's.
    expect(merged.appearance.launcherLabel).toBe("Ask us");
    expect(merged.appearance.avatar).toEqual(demoSiteConfig().appearance.avatar);
    expect(merged.capabilities).toEqual(demoSiteConfig().capabilities);
  });

  it("is the document itself when nothing was chosen", () => {
    expect(demoSiteConfigWith(null)).toEqual(demoSiteConfig());
  });
});

describe("serving the site file while it is being changed", () => {
  it("answers only that one path on this origin", async () => {
    const calls: string[] = [];
    const host = {
      fetch: ((input: RequestInfo) => {
        calls.push(String(input));
        return Promise.resolve(new Response("through"));
      }) as unknown as typeof fetch,
    };
    const route = installSiteFileRoute({ origin: "https://demo.test", read: () => ({ version: 1 }), host });

    const mine = await host.fetch("https://demo.test/.well-known/infinite-agent.json");
    expect(await mine.json()).toEqual({ version: 1 });
    expect(mine.headers.get("etag")).toBeTruthy();
    expect(calls).toEqual([]);

    await host.fetch("https://demo.test/demo/faq");
    await host.fetch("https://elsewhere.test/.well-known/infinite-agent.json");
    expect(calls).toHaveLength(2);

    route.uninstall();
    const after = await host.fetch("https://demo.test/.well-known/infinite-agent.json");
    expect(await after.text()).toBe("through");
  });

  it("falls through while nothing has been customised", async () => {
    const host = {
      fetch: (() => Promise.resolve(new Response("the static file"))) as unknown as typeof fetch,
    };
    installSiteFileRoute({ origin: "https://demo.test", read: () => null, host });
    const res = await host.fetch(`https://demo.test${SITE_FILE_PATH}`);
    expect(await res.text()).toBe("the static file");
  });

  it("gives a changed body a changed ETag, or the loader would replay the old one", () => {
    expect(etagFor("a")).toBe(etagFor("a"));
    expect(etagFor("a")).not.toBe(etagFor("b"));
  });
});

describe("pointing the shipped bundle at the demo's registry", () => {
  it("replaces every occurrence of the compiled-in placeholder", () => {
    const bundle = `const A="${PLACEHOLDER_BASE}";const B="${PLACEHOLDER_BASE}";`;
    const patched = patchEmbedBase(bundle, "https://demo.test/infinite");
    expect(patched).toBe('const A="https://demo.test/infinite";const B="https://demo.test/infinite";');
    expect(patched).not.toContain(".invalid");
  });

  it("says so when neither the placeholder nor this build's base is there, rather than pretending", () => {
    // The caller turns this into `wired: false` and the page says the owner view will stay empty —
    // which is the truth, and better than a widget that silently reports nothing.
    expect(
      patchEmbedBase("const A='https://someone-else.example/infinite';", "https://demo.test/infinite", [PLACEHOLDER_BASE, "https://real.example/infinite"]),
    ).toBeNull();
  });

  it("replaces the real base this build compiled in, which is what production ships", () => {
    const real = "https://brain.deployd.network/infinite";
    const bundle = `const A="${real}";fetch(A+"/apps/register");const B="${real}/rooms";`;
    const patched = patchEmbedBase(bundle, "https://mini.0-0.chat/infinite-demo", [PLACEHOLDER_BASE, real]);
    expect(patched).toBe('const A="https://mini.0-0.chat/infinite-demo";fetch(A+"/apps/register");const B="https://mini.0-0.chat/infinite-demo/rooms";');
  });

  it("hands the lazy registry client the loader's base, so the rewritten loader decides for both", () => {
    const gate = readFileSync(resolve(HERE, "../embed/src/registry/gate.ts"), "utf8");
    const call = gate.slice(gate.indexOf("client = mod.createRegistryClient({"), gate.indexOf("return client;", gate.indexOf("client = mod.createRegistryClient({")));
    expect(call).toMatch(/\n\s*base,\n/);
    expect(call).not.toContain("...(opts.base ? { base: opts.base } : {})");
  });

  it("is still the placeholder the embed's own module writes down", async () => {
    const apiBase = readFileSync(resolve(HERE, "../embed/src/registry/api-base.ts"), "utf8");
    expect(apiBase).toContain(PLACEHOLDER_BASE);
  });
});

/**
 * STUDIO VELA'S KNOWLEDGE FILE (phase D). What is pinned is the CHAIN, because every link in it
 * fails quietly: a price that drifts from the Sessions page, a content type the crawler drops
 * without a word, a path the site file does not name, a sitemap that does not point at the page.
 * The symptom of any of them is the same one phase C left behind — the first question finds nothing.
 */
describe("the knowledge file the first answer comes from", () => {
  it("quotes the same prices and answers as the pages, because it is built from them", () => {
    const md = knowledgeMarkdown();
    for (const s of DEMO_SESSIONS) {
      expect(md, s.name).toContain(s.name);
      expect(md, s.name).toContain(s.price);
    }
    for (const item of DEMO_FAQ) {
      expect(md, item.q).toContain(item.q);
      expect(md, item.q).toContain(item.a);
    }
  });

  it("answers the question the demo is tried with", () => {
    // The one a reader types first, and the reason this file exists.
    expect(knowledgeMarkdown().toLowerCase()).toContain("do you do family sessions?");
    expect(knowledgeHtml()).toContain("Family sittings run 90 minutes");
  });

  it("is named by the site file, which is what makes reading it permitted", async () => {
    expect(demoSiteConfig().knowledge).toEqual([KNOWLEDGE_PATH]);
    // And the grant has to survive the road the document now travels: it is served from the page, not
    // read off disk, so what the loader is HANDED at that path is what grants the read.
    const host = { fetch: (() => Promise.resolve(new Response("through"))) as unknown as typeof fetch };
    installSiteFileRoute({ origin: "https://demo.test", read: () => demoSiteConfig(), host });
    const served = (await (await host.fetch(`https://demo.test${SITE_FILE_PATH}`)).json()) as { knowledge: string[] };
    expect(served.knowledge).toEqual([KNOWLEDGE_PATH]);
  });

  it("is served as the two types its two readers accept", async () => {
    const host = { fetch: (() => Promise.resolve(new Response("through"))) as unknown as typeof fetch };
    installSiteFileRoute({ origin: "https://demo.test", read: () => null, host });

    // The knowledge reader drops an answer that is not text, json or markdown (`embed/src/knowledge.ts`).
    const md = await host.fetch(`https://demo.test${KNOWLEDGE_PATH}`);
    expect(md.headers.get("content-type")).toContain("text/markdown");
    expect(await md.text()).toContain("Sittings and prices");

    // The crawler drops an answer that is not HTML (`embed/src/crawl/crawler.ts::fetchPage`).
    const page = await host.fetch(`https://demo.test${KNOWLEDGE_PAGE}`);
    expect(page.headers.get("content-type")).toContain("text/html");
    expect(await page.text()).toContain("<h1>");
  });

  it("is served even when nothing has been customised — it is content, not an override", async () => {
    // The site file's own route only answers while somebody is customising. These three are the
    // shop's own documents, and a plain first visit is exactly when they are needed.
    const host = { fetch: (() => Promise.resolve(new Response("through"))) as unknown as typeof fetch };
    installSiteFileRoute({ origin: "https://demo.test", read: () => null, host });
    expect(await (await host.fetch(`https://demo.test${KNOWLEDGE_PATH}`)).text()).not.toBe("through");
  });

  it("points the crawler at it with a sitemap, because nothing links to it", () => {
    const xml = knowledgeSitemap("https://demo.test/");
    expect(xml).toContain("<urlset");
    expect(xml).toContain(`<loc>https://demo.test${KNOWLEDGE_PAGE}</loc>`);
    // The six shop pages too: a reader who arrives deep in the shop still gets the whole of it walked.
    for (const route of DEMO_ROUTES) expect(xml, route.path).toContain(`<loc>https://demo.test${route.path}</loc>`);
    // The trailing slash of the origin is not doubled into a path.
    expect(xml).not.toContain("demo.test//");
  });

  it("is the shop's own route table and not a catch-all over the origin", () => {
    expect(shopFile("/demo/faq", "https://demo.test")).toBeNull();
    expect(shopFile("/assets/index.js", "https://demo.test")).toBeNull();
    expect(shopFile("/", "https://demo.test")).toBeNull();
  });

  it("lands a reader who follows the answer on the FAQ, not on a page that is not a screen", () => {
    expect(pageFor("/demo/knowledge").id).toBe("faq");
    expect(pageFor("/demo/knowledge/").id).toBe("faq");
  });
});
