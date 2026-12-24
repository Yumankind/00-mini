/**
 * STUDIO VELA'S OWN SERVER, for the three files a companion asks a website for.
 *
 * THE SHOP'S SETTINGS ARE SERVED FROM HERE NOW, on every visit and not only while somebody is
 * customising. `/.well-known/infinite-agent.json` is the ONE site file a website has, and on this
 * origin that file is the 00 Mini's own (it names the site owner's ref and link key, and the landing
 * mounts that embed) — so the shop's document is `src/demo/site-config.ts` and this route is what
 * puts it where the loader looks. `src/demo/site-config.ts` explains how it pairs with a ref.
 *
 * The Customise slide-over rides the same road: the appearance in force comes from the CARRIER, so
 * moving the launcher means changing the DOCUMENT and starting the widget again — and on a static
 * host there is no way to change a file for one visitor. While a choice is held for this visit
 * (`customise.ts`, `sessionStorage`) the caller merges it into what it hands `read()`.
 *
 * ── IT ALWAYS ANSWERS 200, NEVER 304 ───────────────────────────────────────────────────────────
 *
 * The loader caches the site file by ETag in IndexedDB and sends `if-none-match` on every open
 * (`embed/src/loader.ts::loadSiteFile`). A 304 would hand the widget back the body it had BEFORE the
 * change, which is exactly the bug this whole road exists to avoid — the pill would not move and
 * nothing would say why. So the answer carries a fresh ETag derived from the body and is always a
 * full one; the file is a few hundred bytes and it is fetched once per widget start.
 *
 * ── AND THE KNOWLEDGE FILE, THE SITEMAP AND THE PAGE BEHIND IT (phase D) ───────────────────────
 *
 * Three more paths, for the same reason and by the same road: on this origin the six shop URLs are
 * client-routed and answer with the app shell, so the crawl that the first answer is drawn from had
 * nothing in it (`knowledge.ts` sets the whole problem out). Studio Vela therefore serves what a real
 * portrait studio's server would: a knowledge file its site file names, a page carrying the same
 * words, and a sitemap that points at it. All three are built from `pages.ts`'s own arrays, so they
 * cannot quote a price the Sessions page does not.
 *
 * These three are answered ALWAYS, not only while somebody is customising — they are the shop's own
 * content and not an override of it. Everything that is not one of the four paths goes straight
 * through, untouched.
 */

import { KNOWLEDGE_PAGE, KNOWLEDGE_PATH, SITEMAP_PATH, knowledgeHtml, knowledgeMarkdown, knowledgeSitemap } from "./knowledge.js";
import { CAFE_KNOWLEDGE_PAGE, CAFE_KNOWLEDGE_PATH, cafeKnowledgeHtml, cafeKnowledgeMarkdown, cafeSitemap } from "./cafe.js";
import type { DemoBusiness } from "./pages.js";

/** Where a site file lives, on every website. The loader's own `WELL_KNOWN`, spelled once more here. */
export const SITE_FILE_PATH = "/.well-known/infinite-agent.json";

export interface SiteFileRoute {
  uninstall(): void;
}

export interface SiteFileRouteOptions {
  origin: string;
  /** The document to serve, read fresh on every request — so an apply takes effect on the next start. */
  read: () => unknown | null;
  /**
   * Which of the demo's two businesses is on screen (2026-09-25). A website has ONE sitemap, and the
   * two shops share an origin, so `/sitemap.xml` answers the one being looked at. Both knowledge files
   * answer at their own paths whichever it is. Defaults to Studio Vela.
   */
  business?: () => DemoBusiness;
  host?: { fetch: typeof fetch };
}

/** A cheap, stable ETag: the same body answers the same tag, a changed one does not. */
export function etagFor(body: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < body.length; i += 1) {
    h ^= body.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `"demo-${h.toString(16)}-${body.length}"`;
}

/**
 * The three documents Studio Vela serves of its own, by path. `null` for everything else, which is
 * what keeps this a route table rather than a catch-all over the origin's `fetch`.
 */
export function shopFile(
  pathname: string,
  origin: string,
  business: DemoBusiness = "vela",
): { body: string; type: string } | null {
  if (pathname === KNOWLEDGE_PATH) return { body: knowledgeMarkdown(), type: "text/markdown; charset=utf-8" };
  if (pathname === KNOWLEDGE_PAGE) return { body: knowledgeHtml(), type: "text/html; charset=utf-8" };
  if (pathname === CAFE_KNOWLEDGE_PATH) return { body: cafeKnowledgeMarkdown(), type: "text/markdown; charset=utf-8" };
  if (pathname === CAFE_KNOWLEDGE_PAGE) return { body: cafeKnowledgeHtml(), type: "text/html; charset=utf-8" };
  if (pathname === SITEMAP_PATH) {
    return { body: business === "cafe" ? cafeSitemap(origin) : knowledgeSitemap(origin), type: "application/xml; charset=utf-8" };
  }
  return null;
}

export function installSiteFileRoute(opts: SiteFileRouteOptions): SiteFileRoute {
  const host = opts.host ?? (globalThis as unknown as { fetch: typeof fetch });
  // Kept as the function it is and called with the host as `this` — `fake-registry.ts` says why a
  // bound copy would make teardown unable to recognise what it put back.
  const original = host.fetch;
  const here = new URL(opts.origin).origin;

  const wrapped: typeof fetch = (input, init) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
    let url: URL | null = null;
    try {
      url = new URL(raw, opts.origin);
    } catch {
      url = null;
    }
    if (url && url.origin === here) {
      if (url.pathname === SITE_FILE_PATH) {
        const document_ = opts.read();
        if (document_ != null) {
          const body = JSON.stringify(document_);
          return Promise.resolve(
            new Response(body, {
              status: 200,
              headers: { "content-type": "application/json", etag: etagFor(body) },
            }),
          );
        }
      }
      // The shop's own content. `text/markdown` and `text/html` are named exactly: the knowledge
      // reader drops an answer whose type is neither text nor json nor markdown, and the crawler
      // refuses anything that is not HTML — both silently, which is the kind of failure that takes
      // an afternoon to find.
      const served = shopFile(url.pathname, here, opts.business?.() ?? "vela");
      if (served) {
        return Promise.resolve(
          new Response(served.body, {
            status: 200,
            headers: { "content-type": served.type, etag: etagFor(served.body) },
          }),
        );
      }
    }
    return original.call(host, input as RequestInfo, init);
  };

  host.fetch = wrapped;
  return {
    uninstall() {
      if (host.fetch === wrapped) host.fetch = original;
    },
  };
}
