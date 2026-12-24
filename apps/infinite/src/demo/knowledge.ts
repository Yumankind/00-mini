/**
 * STUDIO VELA'S OWN KNOWLEDGE FILE — what the companion answers the FIRST question from.
 *
 * ── THE PROBLEM PHASE C LEFT, IN ONE SENTENCE ──────────────────────────────────────────────────
 *
 * `/demo` is a six-page shop and the shop is CLIENT-ROUTED: one Vue screen behind six URLs
 * (`pages.ts` says why — a companion that follows somebody around a website needs navigations to
 * follow). The crawler does not read the DOM; it FETCHES each URL and extracts the document it gets
 * back (`embed/src/crawl/crawler.ts`). On this origin every one of those six URLs answers with the
 * app shell, because that is what an SPA host does. So the index the level-0 answer is drawn from
 * held six copies of an empty page, and *"do you do family sessions?"* — a question the FAQ page
 * answers in as many words — found nothing. The lead form caught it, which is the honest fallback,
 * but the first answer is the one a reader judges the product on.
 *
 * ── WHAT A REAL OWNER WOULD DO, WHICH IS WHAT THE DEMO DOES ────────────────────────────────────
 *
 * ── AND WHY IT IS SERVED TWICE ─────────────────────────────────────────────────────────────────
 *
 * Two readers want it and they want it in different shapes, and neither of them can be changed from
 * here — `e.js` is the shipped bundle and must stay byte-identical.
 *
 *   · `read_public`, the TOOL, fetches the path the site file names. Markdown, at `KNOWLEDGE_PATH`.
 *     That road needs a brain, and `/demo` boots none by default.
 *   · The LEVEL-0 answer has no tool and no model: it searches the index, and the index holds
 *     documents the crawler fetched. A knowledge file is not crawled — declaring one is a permission,
 *     not a seed. So the same text is also a small HTML document at `KNOWLEDGE_PAGE`, and a
 *     `/sitemap.xml` names it, which is the road any website has for a page nothing links to. The
 *     crawler reads the sitemap in `prepare()` before it walks anything.
 *
 * Both are answered from memory by the demo's own `fetch` route (`site-file.ts`), the way Studio
 * Vela's server would answer them. Nothing is written to disk and nothing leaves the tab.
 */

import { DEMO_FAQ, DEMO_ROUTES, DEMO_SESSIONS } from "./pages.js";
import { DEMO_SITE_NAME } from "./site-config.js";

/** The markdown the site file names, and `read_public` reads by name. */
export const KNOWLEDGE_PATH = "/demo/knowledge.md";

/**
 * The same document as a page. A SEPARATE URL and not a content negotiation on the one above: the
 * crawler refuses anything that is not `text/html` (`crawler.ts::fetchPage`) and `guards.ts` refuses
 * a `.md` before it even fetches it, so the markdown could never be a page whatever it answered with.
 */
export const KNOWLEDGE_PAGE = "/demo/knowledge";

/** Where the crawler looks for pages nothing links to, on every website. */
export const SITEMAP_PATH = "/sitemap.xml";

/** The studio's own standing facts — the few sentences that are not a price or a question. */
const ABOUT = [
  "A first-floor room with north light, ten minutes from the station. Step-free access by the side door.",
  "Sittings run Tuesday to Saturday. Evenings by arrangement.",
  "Every sitting includes the studio time, the editing, and a private gallery you can share.",
];

/**
 * THE DOCUMENT, AS MARKDOWN. Built on every call rather than held as a constant: it is a few hundred
 * bytes, it is asked for once per widget start, and a module-level string built from two imported
 * arrays is a string that cannot be re-read when those arrays are the thing under test.
 */
export function knowledgeMarkdown(): string {
  const lines: string[] = [`# ${DEMO_SITE_NAME} — sittings, prices and questions`, ""];
  for (const line of ABOUT) lines.push(line, "");

  lines.push("## Sittings and prices", "");
  for (const s of DEMO_SESSIONS) {
    lines.push(`### ${s.name} — ${s.price}`, "", `${s.length}. ${s.includes}`, "");
  }

  lines.push("## Questions people ask", "");
  for (const item of DEMO_FAQ) {
    lines.push(`### ${item.q}`, "", item.a, "");
  }
  return lines.join("\n");
}

/** `&`, `<` and `>` — the three that matter when a person's sentence becomes a document. */
function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * THE SAME DOCUMENT AS A PAGE, for the crawler and therefore for the level-0 answer.
 *
 * Headings and paragraphs and nothing else. The extractor strips `nav`, `header`, `footer`, `aside`
 * and `form` before it reads the text (`embed/src/crawl/extract.ts`), so a page dressed up to look
 * like the shop would arrive at the index as the same words with fewer of them.
 */
export function knowledgeHtml(): string {
  const parts: string[] = [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    `<title>${escapeHtml(DEMO_SITE_NAME)} — sittings, prices and questions</title>`,
    `<meta name="description" content="Sittings, prices and the questions people ask before they book.">`,
    "</head><body><main>",
    `<h1>${escapeHtml(DEMO_SITE_NAME)} — sittings, prices and questions</h1>`,
  ];
  for (const line of ABOUT) parts.push(`<p>${escapeHtml(line)}</p>`);

  parts.push("<h2>Sittings and prices</h2>");
  for (const s of DEMO_SESSIONS) {
    parts.push(`<h3>${escapeHtml(s.name)} — ${escapeHtml(s.price)}</h3>`);
    parts.push(`<p>${escapeHtml(`${s.length}. ${s.includes}`)}</p>`);
  }

  parts.push("<h2>Questions people ask</h2>");
  for (const item of DEMO_FAQ) {
    parts.push(`<h3>${escapeHtml(item.q)}</h3>`);
    parts.push(`<p>${escapeHtml(item.a)}</p>`);
  }
  parts.push("</main></body></html>");
  return parts.join("");
}

/**
 * STUDIO VELA'S SITEMAP. The six pages and the knowledge page.
 *
 * The six are in it because a sitemap that named one page of a six-page site would be a strange
 * document to hold up as the road a real website uses — and because the crawler seeds from it, so a
 * reader who arrives deep in the shop still gets the whole of it walked. What those six answer with
 * on this origin is the app shell, which is the SPA's own limitation and the reason this file exists;
 * the seventh is the one that carries the words.
 */
export function knowledgeSitemap(origin: string): string {
  const here = origin.replace(/\/+$/, "");
  const paths = [...DEMO_ROUTES.map((r) => r.path), KNOWLEDGE_PAGE];
  const urls = paths.map((path) => `<url><loc>${here}${path}</loc></url>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`;
}
