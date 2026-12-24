/**
 * WHAT THIS ORIGIN PUBLISHES ABOUT ITSELF — `public/.well-known/infinite-agent.json`.
 *
 * A website has ONE site file, and this origin's belongs to the 00 Mini rather than to the demo shop.
 * Everything pinned here is silent when it breaks:
 *
 *  1. **The source names no agent; the build names the configured one** (2026-09-25). The landing
 *     carries the website chat of one Overblast workspace, chosen at build time
 *     (`MINI_SITE_AGENT_ID`, `src/landing/site-agent.ts`), so the source file is the landing's
 *     SETTINGS only, and `scripts/stamp-site-agent.mjs` writes the app id (and the ref, when given)
 *     into the built copy. It carries no link key: a workspace app has none.
 *  2. **It is the same agent the build mounts**, because the stamp reads the same variables.
 *  3. **The crawl stays on the marketing pages.** `includes: ["/"]` matches every path on the origin
 *     (`prefixes()`: a prefix covers everything under it), so the exclusions are what keep the
 *     companion out of `/demo`, `/app` and the rest — and they are checked through the crawler's own
 *     guard rather than by reading the array back.
 *  4. **The demo keeps its own.** The "Ask us" pill is Studio Vela's, and it must not appear on `/`.
 *     Both documents go through the real `resolveSiteConfig` here, which is the function that decides.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { decodeDataSite, resolveSiteConfig, validateSiteConfig } from "../embed/src/site-config.js";
import { rejectReason } from "../embed/src/crawl/guards.js";
import { parseSitemap } from "../embed/src/crawl/robots.js";
import { demoSiteConfig } from "../src/demo/site-config.js";
import { siteAgentDataSite } from "../src/landing/site-agent.js";
import { stampSiteFile } from "../../../scripts/stamp-site-agent.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SITE_FILE = resolve(HERE, "../public/.well-known/infinite-agent.json");
const KNOWLEDGE = resolve(HERE, "../public/.well-known/infinite-agent/knowledge.md");
const KNOWLEDGE_PAGE = resolve(HERE, "../public/.well-known/infinite-agent/knowledge.html");
const SITEMAP = resolve(HERE, "../public/sitemap.xml");
/** The one host a static sitemap can name. The deployment this file is written for. */
const ORIGIN = "https://mini.0-0.chat";
const BUILD_SCRIPT = resolve(HERE, "../../infinite-site/scripts/build-site.sh");

const onDisk = JSON.parse(readFileSync(SITE_FILE, "utf8")) as Record<string, unknown>;

/** A workspace app as the console would hand it over (the ids are shaped like the worker's). */
const AGENT = { appId: "iaa_abcdefghijklmnopqrst", ref: "ia_bvkxt5m_654v74m3eqcn" };
/** The built copy, as the stamp writes it for that agent. */
const built = stampSiteFile(onDisk, { MINI_SITE_AGENT_ID: AGENT.appId, MINI_SITE_AGENT_REF: AGENT.ref })!;

describe("this origin's site file", () => {
  it("validates the way the loader validates it — nothing clamped, nothing dropped", () => {
    const { config, notes } = validateSiteConfig(onDisk);
    expect(notes).toEqual([]);
    // Round-trips: what the loader ends up with is what is written in the file.
    expect(JSON.parse(JSON.stringify(config))).toEqual(onDisk);
  });

  it("names no agent and carries no key in the source: the build stamps the configured one", () => {
    expect(onDisk.ref).toBeUndefined();
    expect(onDisk.appId).toBeUndefined();
    expect(onDisk.linkPub).toBeUndefined();
    expect(built.appId).toBe(AGENT.appId);
    expect(built.ref).toBe(AGENT.ref);
    expect(built.linkPub).toBeUndefined();
    // The stamped copy still validates cleanly: the loader drops nothing from it.
    expect(validateSiteConfig(built).notes).toEqual([]);
  });

  it("is left exactly as it is when no site agent is configured", () => {
    expect(stampSiteFile(onDisk, {})).toBeNull();
    expect(stampSiteFile(onDisk, { MINI_SITE_AGENT_ID: "not-an-id" })).toBeNull();
    // A malformed ref is dropped; the app id alone is still written.
    const idOnly = stampSiteFile(onDisk, { MINI_SITE_AGENT_ID: AGENT.appId, MINI_SITE_AGENT_REF: "nope" })!;
    expect(idOnly.appId).toBe(AGENT.appId);
    expect(idOnly.ref).toBeUndefined();
  });

  it("is stamped by the site build, after the copy", () => {
    const script = readFileSync(BUILD_SCRIPT, "utf8");
    expect(script).toContain('node "$app/../../scripts/stamp-site-agent.mjs" "$public"');
    expect(script.indexOf("stamp-site-agent.mjs")).toBeGreaterThan(script.indexOf('cp "$app/dist/embed/e.js"'));
    // And there is no baked-in agent any more: unset embeds nothing.
    expect(script).not.toMatch(/OWNER_EMBED_DEFAULT|VITE_INFINITE_OWNER_EMBED/);
    expect(script).toContain('export VITE_MINI_SITE_AGENT_ID="${MINI_SITE_AGENT_ID:-}"');
  });

  it("introduces the product rather than a fictional shop", () => {
    expect(onDisk.intro).toMatchObject({ name: "00 Mini" });
    const appearance = onDisk.appearance as Record<string, unknown>;
    expect(appearance.launcherLabel).toBe("Ask 00");
    expect(appearance.avatar).toEqual({ kind: "pixel", face: "00" });
    // NO `accent`, on purpose: the default is the product's own mint, which is two hexes — one for
    // each theme — and a site file can only carry one. Writing a colour here would freeze the
    // launcher to a single theme's shade.
    expect(appearance.accent).toBeUndefined();
  });

  it("keeps the companion on the marketing pages and out of every other screen", () => {
    const { config } = validateSiteConfig(onDisk);
    expect(config.includes).toContain("/");
    expect(config.includes).toContain("/features");
    const scope = {
      origin: "https://mini.0-0.chat",
      includes: config.includes,
      excludes: config.excludes,
      doNotTouch: config.doNotTouch,
    };
    // The crawler's own guard, not the array: `/` covers the whole origin, so the exclusions are the
    // rule that matters and a test reading the field back would prove nothing.
    expect(rejectReason("https://mini.0-0.chat/", scope)).toBeNull();
    expect(rejectReason("https://mini.0-0.chat/features", scope)).toBeNull();
    for (const path of ["/demo", "/demo/faq", "/app", "/avatars", "/inbox", "/connect/overblast"]) {
      expect(rejectReason(`https://mini.0-0.chat${path}`, scope), path).toContain("exclude");
    }
    // And the launcher is not mounted on those screens either, whatever a stray tag might do.
    expect((onDisk.appearance as { hideOn: string[] }).hideOn).toEqual([
      "/app",
      "/avatars",
      "/connect",
      "/demo",
      "/inbox",
    ]);
  });

  it("points at a knowledge file that exists and says what the product is", () => {
    // The landing is a single-page app: every URL answers with the same shell, so a level-0 crawl of
    // it finds no product at all. The knowledge file is what the first answer comes from — the same
    // hole `/demo` had to fill with one of its own (`src/demo/knowledge.ts`).
    expect(onDisk.knowledge).toEqual(["/.well-known/infinite-agent/knowledge.md"]);
    const text = readFileSync(KNOWLEDGE, "utf8");
    expect(text.length).toBeGreaterThan(400);
    for (const fact of ["browser tab", "One script tag", "Apache-2.0", "/features", "/demo"]) {
      expect(text, fact).toContain(fact);
    }
  });
});

describe("which document a widget on this origin resolves", () => {
  it("is this origin's own on the landing — never the shop's pill", () => {
    const resolved = resolveSiteConfig({
      siteFile: built,
      snippet: decodeDataSite(siteAgentDataSite(AGENT)),
      ref: AGENT.ref,
    });
    expect(resolved.config.appId).toBe(AGENT.appId);
    expect(resolved.carrier).toBe("site-file");
    expect(resolved.config.intro.name).toBe("00 Mini");
    expect(resolved.config.appearance.launcherLabel).toBe("Ask 00");
    expect(resolved.config.appearance.launcherLabel).not.toBe(demoSiteConfig().appearance.launcherLabel);
  });

  it("is the shop's on /demo, because the shop serves it in the page", () => {
    // `site-file.ts` answers the well-known path with `demoSiteConfig()` while the demo is on screen,
    // so this is what the loader has to work with there — whichever widget is standing in the corner.
    const resolved = resolveSiteConfig({ siteFile: demoSiteConfig(), ref: AGENT.ref });
    expect(resolved.carrier).toBe("site-file");
    expect(resolved.config.intro.name).toBe("Studio Vela");
    expect(resolved.config.appearance.launcherLabel).toBe("Ask us");
    expect(resolved.config.knowledge).toEqual(["/demo/knowledge.md"]);
  });

  it("is ignored by any OTHER agent on this origin, because it names its own", () => {
    // A ref-less file applies to every widget on the origin; this one names an agent, so a demo
    // running under a browser-minted ref falls through to its own carriers instead of inheriting the
    // product's settings. That is the belt to the demo's braces.
    const resolved = resolveSiteConfig({ siteFile: built, ref: "ia_aaaaaa_bbbbbbbbbbbb" });
    expect(resolved.carrier).toBe("defaults");
    expect(resolved.notes.join(" ")).toContain("the file was ignored");
  });
});

/**
 * THE KNOWLEDGE FILE ONLY ANSWERS IF SOMETHING READS IT, and at level 0 that is not `read_public`.
 *
 * `read_public` is a TOOL (`embed/src/knowledge.ts`): a brain calls it. A visitor with no brain gets
 * the search over the CRAWL index, and this origin is a single-page app — every URL answers with the
 * same shell, so a crawl that followed links would index nothing and the panel would say "I could not
 * find that on this site" to every question about the product. Measured, on the dev server, before
 * these two files existed.
 *
 * `/demo` hit the same wall in phase D and solved it the same way: the words as a PAGE, and a sitemap
 * that points at it, because the crawler seeds its frontier from `/sitemap.xml` as well as from the
 * page the visitor is standing on (`embed/src/crawl/crawler.ts`).
 *
 * THE URL IN THE SITEMAP HAS NO `.html`, AND THAT IS NOT A TYPO. The site Worker runs first and falls
 * through to `env.ASSETS.fetch` (`apps/infinite-site/src/index.ts`); the asset layer's default
 * `html_handling` answers the explicit `.html` filename with a 307 to the extensionless path, which
 * is not `asset.ok`, so the Worker would serve the SPA shell for it. The extensionless URL is the one
 * that answers with the page.
 */
describe("the knowledge page the crawl can actually read", () => {
  const sitemap = readFileSync(SITEMAP, "utf8");

  it("carries the markdown word for word, so the two cannot drift", () => {
    const html = readFileSync(KNOWLEDGE_PAGE, "utf8");
    const markdown = readFileSync(KNOWLEDGE, "utf8");
    // Verbatim inside one <pre>: a formatted twin would be a second copy of every sentence, and the
    // copy that drifted would be the one a stranger's companion read.
    expect(html).toContain(markdown.trimEnd());
    expect(html).toContain("<title>00 Mini — what it is</title>");
  });

  it("is seeded by the sitemap, at the URL that answers with the page", () => {
    const { urls } = parseSitemap(sitemap);
    const locs = urls.map((u) => u.loc);
    expect(locs).toEqual([
      `${ORIGIN}/`,
      `${ORIGIN}/features`,
      `${ORIGIN}/demo`,
      `${ORIGIN}/demo/cafe`,
      `${ORIGIN}/.well-known/infinite-agent/knowledge`,
    ]);
    expect(locs.some((loc) => loc.endsWith(".html"))).toBe(false);
  });

  /**
   * THE TWO DEMO WEBSITES ARE IN THE SITEMAP FOR EVERYBODY ELSE'S CRAWLER, NOT FOR OURS (2026-09-25).
   *
   * `/demo` and `/demo/cafe` were added so search engines find the two pages a person can actually
   * try the product on — and since the site Worker now writes each route's own title into the shell
   * (`apps/infinite-site/src/route-meta.ts`), what they index is "Studio Vela, a demo website with
   * 00 Mini", not the landing's title six times over. The owner's companion must still never index
   * them: a fictional studio's prices and opening hours read back as facts about 00 Mini is exactly
   * what the site file's `/demo` exclusion (point 3 above) exists to prevent. So every OTHER URL in
   * the sitemap must be fetchable by the crawl, and the demo ones must be refused by it — both
   * through the crawler's own guard.
   */
  it("names only URLs this site file lets the crawler fetch — except the demos, which it refuses", () => {
    const { config } = validateSiteConfig(onDisk);
    const scope = {
      origin: ORIGIN,
      includes: config.includes,
      excludes: config.excludes,
      doNotTouch: config.doNotTouch,
    };
    for (const { loc } of parseSitemap(sitemap).urls) {
      const demo = new URL(loc).pathname.startsWith("/demo");
      if (demo) expect(rejectReason(loc, scope), loc).not.toBeNull();
      else expect(rejectReason(loc, scope), loc).toBeNull();
    }
  });

  it("is advertised by the robots.txt the site Worker answers with", () => {
    const worker = readFileSync(resolve(HERE, "../../infinite-site/src/index.ts"), "utf8");
    expect(worker).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
  });
});
