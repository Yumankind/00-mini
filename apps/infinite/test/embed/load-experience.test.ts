/**
 * THE LOAD AND THE FIRST OPEN, AS A VISITOR SEES THEM.
 *
 *   · The brand is worn from the first frame: the worker's site-config `branding`, or this browser's copy, and
 *     `/info` only reconciles (`panel/brand-wear.ts`, `visitor/brand.ts::brandFor`).
 *   · The launcher draws from the held site-config and revalidates behind it (`registry/remote-config.ts`).
 *   · The site file is not asked for when a registry document outranks it (`loader.ts`).
 *   · The open is prepared in idle time on a site whose app is known, and the first open is ONE loading state
 *     (`loader.ts::warm`, `panel.ts::hold`); the history comes before the banner (`chat/promo.ts`).
 *   · Content-hashed module chunks are immutable; the fixed-name entries still revalidate (the site Worker).
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryStore } from "../../embed/src/index/store.js";
import { readCachedSiteConfig, siteConfigKey } from "../../embed/src/registry/local.js";
import { SWR_MS, loadRemoteSiteConfig } from "../../embed/src/registry/remote-config.js";
import { brandKey, brandSite, brandTheme, wearBrand } from "../../embed/src/panel/brand-wear.js";
import { brandFor } from "../../embed/src/visitor/brand.js";
import worker from "../../../infinite-site/src/index.js";
import { fakeFetch } from "./helpers.js";
import { FakeEl, fakeCorner } from "./fake-dom.js";

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string): string => readFileSync(resolve(here, "../../embed/src", rel), "utf8");

afterEach(() => {
  delete (globalThis as { document?: unknown }).document;
});

describe("the brand, worn from the first frame", () => {
  const branding = { primaryColor: "#382d1b", appearance: "light", fontFamily: "Lora" };

  it("keys a copy by the site's half and the brand's half, so a changed colour or accent is computed again", () => {
    const site = brandSite({ theme: "auto" });
    expect(brandKey(site, branding)).toBe(brandKey(site, { ...branding, fontFamily: "Comic Sans MS" }));
    expect(brandKey(site, branding)).not.toBe(brandKey(site, { ...branding, primaryColor: "#000000" }));
    expect(brandKey(brandSite({ theme: "auto", accent: "#ff0000" }), branding)).not.toBe(brandKey(site, branding));
    const worn = brandFor({ theme: "auto" }, branding);
    expect(worn).toMatchObject({ theme: "light", s: site, k: brandKey(site, branding) });
    expect(worn.css).toContain(".mini .mini-send");
  });

  it("decides the theme in the core alone: the site's pin, then the workspace's", () => {
    expect(brandTheme("auto", branding)).toBe("light");
    expect(brandTheme("dark", branding)).toBe("dark");
    expect(brandTheme("auto", { appearance: "auto" })).toBeNull();
    expect(brandTheme("auto", null)).toBeNull();
  });

  it("puts the theme and one sheet on .mini, rewrites nothing for the same answer, and takes them off again", () => {
    const { root, wrap } = fakeCorner();
    wrap.style.setProperty("--mini-accent", "#16a37a");
    const shadow = root as unknown as ShadowRoot;
    const worn = brandFor({ theme: "auto" }, branding);
    wearBrand(shadow, worn, "auto");
    expect(wrap.getAttribute("data-theme")).toBe("light");
    expect(wrap.styleProps["--mini-accent"]).toBeUndefined();
    const sheet = root.querySelector<FakeEl>("style[data-mini-brand]")!;
    expect(sheet.textContent).toBe(worn.css);
    wearBrand(shadow, worn, "auto");
    expect(root.children.filter((c) => c.tag === "style")).toHaveLength(1);
    expect(root.querySelector("style[data-mini-brand]")).toBe(sheet);
    // A workspace that went back to "follow the system" and dropped its colour.
    wearBrand(shadow, { theme: null, css: "" }, "auto");
    expect(wrap.hasAttribute("data-theme")).toBe(false);
    expect(root.querySelector("style[data-mini-brand]")).toBeNull();
    // The site's own pin is never taken off by a brand with none.
    wrap.setAttribute("data-theme", "dark");
    wearBrand(shadow, { theme: null, css: "" }, "dark");
    expect(wrap.getAttribute("data-theme")).toBe("dark");
  });

  it("is worn by the loader in the same task as the build, and kept per app", () => {
    const loader = read("loader.ts");
    expect(loader).toContain("const handle = build();\n  // In the same task as the build, so the first frame of the launcher is already the brand's.\n  wearBrand(shadow, early, config.appearance.theme);");
    expect(loader).toContain("const brandAt = `brand:${remoteAppId}`;");
    expect(loader).toContain("keepBrand,");
    // The visitor sheet goes in under a brand already worn, so the brand's fills stay the last word.
    expect(read("visitor/ui.ts")).toContain("if (brand) brand.before(style);");
  });
});

describe("the launcher draws from the held settings, and revalidates behind them", () => {
  const BASE = "https://api.example/infinite";
  const APP = "iaa_shop";
  const ORIGIN = "https://shop.example";
  const REF = "iaa_shop";
  const URL_ = `${BASE}/apps/${APP}/site-config`;
  const NOW = 1_700_000_000_000;
  const input = (fetchImpl: typeof fetch, store: MemoryStore, now = NOW) => ({ base: BASE, appId: APP, store, origin: ORIGIN, ref: REF, fetchImpl, now: () => now });
  const doc = { version: 1, intro: { name: "Studio Vela" } };

  it("answers a young copy at once, keeps asking behind it, and a 304 makes the copy young again", async () => {
    const store = new MemoryStore();
    await store.set(siteConfigKey(ORIGIN, REF), { etag: 'W/"1"', config: doc, source: "workspace", at: NOW - 1000 });
    const http = fakeFetch({ [URL_]: { body: JSON.stringify({ config: doc }), headers: { etag: 'W/"1"' } } });
    const read_ = await loadRemoteSiteConfig(input(http.fn, store, NOW + 5000));
    expect(read_).toMatchObject({ cached: true, config: doc });
    expect(read_?.fresh).toBeInstanceOf(Promise);
    expect(http.requests[0]?.init?.headers).toMatchObject({ "if-none-match": 'W/"1"' });
    await read_!.fresh;
    expect((await readCachedSiteConfig(store, ORIGIN, REF))?.at).toBe(NOW + 5000);
  });

  it("asks first for a copy older than a day, as before", async () => {
    const store = new MemoryStore();
    await store.set(siteConfigKey(ORIGIN, REF), { etag: null, config: doc, source: "workspace", at: NOW - SWR_MS - 1 });
    const http = fakeFetch({ [URL_]: { body: JSON.stringify({ config: { ...doc, intro: { name: "New" } }, source: "workspace" }), headers: { "content-type": "application/json" } } });
    const read_ = await loadRemoteSiteConfig(input(http.fn, store));
    expect(read_).toMatchObject({ cached: false, config: { intro: { name: "New" } } });
    expect(read_?.fresh).toBeUndefined();
  });

  it("keeps the worker's branding beside the document, so a held copy paints it too", async () => {
    const store = new MemoryStore();
    const branding = { primaryColor: "#382d1b", appearance: "light" };
    const pages = { [URL_]: { body: JSON.stringify({ config: doc, source: "workspace", branding }), headers: { "content-type": "application/json", etag: 'W/"2"' } } };
    expect((await loadRemoteSiteConfig(input(fakeFetch(pages).fn, store)))?.branding).toEqual(branding);
    expect(await loadRemoteSiteConfig(input(fakeFetch(pages).fn, store))).toMatchObject({ cached: true, branding });
  });

  it("does not ask for the site file when a registry document or a held bundle outranks it, and takes the chat down live", () => {
    const loader = read("loader.ts");
    expect(loader).toContain("const siteFile = remoteConfig?.config || cachedBundle?.siteFile ? null : await loadSiteFile(origin, store, fetchImpl);");
    expect(loader.indexOf("const remoteConfig = remoteAppId ? await registry.siteConfig(remoteAppId) : null;")).toBeLessThan(loader.indexOf("const siteFile ="));
    expect(loader).toContain("validateSiteConfig(f.config).config.chat === false && host.remove()");
  });
});

describe("the open, prepared before the click, and one loading state", () => {
  const loader = read("loader.ts");
  const panel = read("panel/panel.ts");

  it("prefetches in idle time only on a known app, never on data saver or 2G, and at the latest on a reach", () => {
    expect(loader).toContain('const thrifty = !!line?.saveData || /2g/.test(line?.effectiveType ?? "");');
    expect(loader).toMatch(/if \(registry\.configured\(\) && registry\.state\(\)\.appId && !hiddenOnPath\(config\.appearance\.hideOn, location\.pathname\)\) warm\(\);/);
    expect(loader).toContain("onWarm: () => warm(),");
    expect(panel).toContain('for (const e of ["pointerenter", "focus", "pointerdown"]) launcher.addEventListener(e, () => deps.onWarm?.(), { once: true });');
    // The font before the click.
    expect(loader).toContain('void document.fonts?.load(`1em "${MINI_FONT_FAMILY}"`).catch(() => undefined);');
  });

  it("reads nothing on a prefetch that is a read receipt or a model call", () => {
    // The page's generated questions wait for the open; the visitor module warms without the history door.
    expect(loader).toContain("if (panel?.isOpen()) openStarters();\n    else startersDue = true;");
    expect(loader).toContain("if (panel.isOpen()) visitor.opened();\n        else visitor.warm?.();");
    expect(loader).toContain("return (cardP ??= registry.getApp(appId).then((card) => {");
  });

  it("asks for the modules an opening needs all at once", () => {
    expect(loader).toContain("if (overblast.visitor) void loadVisitorModule(productHost);");
    expect(loader).toContain('if (overblast.brain && config.brain?.mode !== "local") void loadBrainModule(productHost);');
  });

  it("holds the first open behind the skeleton until the chat module, the card, the workspace and the visitor are in", () => {
    expect(panel).toContain("if (!loaded) hold(Promise.all([mounted, deps.ready?.()]));");
    expect(panel).toContain("firstOpen = Promise.race([gate.catch(() => undefined), new Promise((r) => setTimeout(r, READY_MS))])");
    expect(panel).toContain('panel.setAttribute("aria-busy", "true");');
    expect(loader).toContain(".then(() => visitor?.ready?.())");
    // The page's questions are not waited for: their places are kept in the transcript until they land.
    expect(loader).toContain("panel?.awaitStarters?.(pending);");
    expect(panel).toContain('const places = el("div", { className: "mini-starters mini-skel-chips" }, [el("span"), el("span"), el("span")]);');
  });

  it("never says \"Search this site\" and then changes: neutral while loading, Ask while connecting", () => {
    expect(panel).toContain('const asking = (): boolean => !!brain || /^(connecting|failed)$/.test(conn?.state() ?? "");');
    expect(panel).toContain('input.placeholder = !loaded ? t("Connecting securely…") : asking() ? t("Ask about this site") : t("Search this site");');
    expect(panel).toContain("c.subscribe(paintAsk);");
  });

  it("does not pulse the launcher for the background crawl", () => {
    expect(panel).not.toContain('launcher.toggleAttribute("data-busy"');
  });

  it("takes the banner away when history arrives after it, in the same task", () => {
    const chat = read("chat/mount.ts");
    expect(chat).toContain('n instanceof Element && n.hasAttribute("data-history")');
    expect(chat).toContain('host.body.querySelector(".mini-promo")?.remove();');
  });
});

describe("the module chunks a deploy names by content", () => {
  const env = {
    ASSETS: { fetch: async () => new Response("/*js*/", { status: 200, headers: { etag: '"x"', "content-type": "text/javascript" } }) },
    MODELS: {},
  } as unknown as Parameters<typeof worker.fetch>[1];
  const cc = async (path: string) => (await worker.fetch(new Request(`https://mini.0-0.chat${path}`), env)).headers.get("cache-control");

  it("are immutable, and the fixed-name entries still revalidate", async () => {
    expect(await cc("/m/pixel-B8nON84c.js")).toBe("public, max-age=31536000, immutable");
    expect(await cc("/m/recover-model-Duo_9QZM.js")).toBe("public, max-age=31536000, immutable");
    expect(await cc("/m/i18n-DcID_q_s.js")).toBe("public, max-age=31536000, immutable");
    expect(await cc("/m/chat.js")).toBe("public, no-cache");
    expect(await cc("/m/visitor.js")).toBe("public, no-cache");
    expect(await cc("/m/brand.js")).toBe("public, no-cache");
  });

  it("keeps every entry's name free of the hash shape, so none is ever cached for ever", () => {
    const config = readFileSync(resolve(here, "../../embed/vite.modules.config.ts"), "utf8");
    const entries = [...config.matchAll(/^\s{8}(\w+): "embed\/src\/entries\//gm)].map((m) => m[1]!);
    expect(entries.length).toBeGreaterThan(15);
    for (const name of entries) expect(`/m/${name}.js`).not.toMatch(/-[\w-]{8}\.js$/);
  });
});
