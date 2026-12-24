/**
 * WHAT EACH PAGE OF THIS ORIGIN IS CALLED, as the Worker writes it into the shell (2026-09-25).
 *
 * THE WORKER'S COPY of `apps/infinite/src/mini/route-meta.ts`, which argues the table itself. This
 * folder has no package.json and no node_modules, so it cannot import from the app it serves; the
 * app's `test/site-route-meta.test.ts` imports both copies and holds every table and every answer
 * equal, exactly as `test/demo-module.test.ts` holds this Worker's `PLACEHOLDER_BASE` equal to the
 * demo's. The top half of this file is that copy, line for line. The bottom half is the Worker's own.
 *
 * WHY THE SHELL CARRIES THEM AND NOT ONLY THE APP. The app rewrites the head on every move, but
 * three readers never run the app:
 *
 *   · an unfurler (Slack, WhatsApp, iMessage, X, LinkedIn) reads the HTML it was served and stops;
 *   · a search crawler mostly does the same, and titles the result with what it read;
 *   · the embed's page reader (`embed/src/crawl/crawler.ts::fetchPage`) PARSES the HTML it fetched
 *     and never boots the SPA inside it, so the title it indexes a page under is the shell's.
 *
 * Before this, all three saw "00 Mini — an AI agent you don't install" on every page of the site.
 */

// ── The copy (held equal to apps/infinite/src/mini/route-meta.ts by test/site-route-meta.test.ts) ──

export const SITE_ORIGIN = "https://mini.0-0.chat";

export interface RouteMeta {
  title: string;
  description: string;
  share: string;
  canonical: string;
}

export const HOME_TITLE = "00 Mini — an AI agent you don't install";
export const HOME_DESCRIPTION =
  "00 Mini is a whole AI agent — files, terminal, Git, its own memory — running in your browser tab. No install, no account, offline after the first load.";
export const HOME_SHARE =
  "A coding agent in your tab, and a companion for your website's visitors in one line. Free, no install, no account.";

export const DEFAULT_TITLE = "00 Mini";

const VELA = {
  title: "Studio Vela, a demo website with 00 Mini",
  description: "Try 00 Mini for Websites on a demo photography studio: ask it anything, and see what the owner sees.",
};
const MIRA = {
  title: "Café Mira, a demo website with 00 Mini",
  description: "Try 00 Mini for Websites on a demo café: a menu, a basket, and a companion that guides you to the right dish.",
};
export const ROUTE_TITLES: Readonly<Record<string, { title: string; description: string }>> = {
  "/": { title: HOME_TITLE, description: HOME_DESCRIPTION },
  "/features": {
    title: "Everything 00 Mini does",
    description: "Every feature of 00 Mini, grouped by what the browser gives it, with a roadmap of what is not built yet.",
  },
  "/demo": VELA,
  "/demo/portfolio": VELA,
  "/demo/sessions": VELA,
  "/demo/about": VELA,
  "/demo/faq": VELA,
  "/demo/contact": VELA,
  "/demo/cafe": MIRA,
  "/demo/cafe/menu": MIRA,
  "/demo/cafe/visit": MIRA,
  "/avatars": { title: "Faces — 00 Mini", description: HOME_DESCRIPTION },
};

export const APP_ROUTES: readonly string[] = ["/app", "/inbox", "/stats", "/connect/overblast", "/connect/sponsored"];
export const ROUTE_PREFIXES: readonly string[] = ["/app/"];

export function normalisePath(url: string): string {
  let pathname: string;
  try {
    pathname = new URL(url, SITE_ORIGIN).pathname;
  } catch {
    return "/";
  }
  return pathname.replace(/\/+$/, "") || "/";
}

export function isKnownRoute(url: string): boolean {
  const path = normalisePath(url);
  if (Object.prototype.hasOwnProperty.call(ROUTE_TITLES, path) || APP_ROUTES.includes(path)) return true;
  return ROUTE_PREFIXES.some((prefix) => path.startsWith(prefix));
}

export function routeMeta(url: string): RouteMeta {
  const path = normalisePath(url);
  const named = Object.prototype.hasOwnProperty.call(ROUTE_TITLES, path) ? ROUTE_TITLES[path] : undefined;
  const title = named?.title ?? DEFAULT_TITLE;
  const description = named?.description ?? HOME_DESCRIPTION;
  return {
    title,
    description,
    share: path === "/" ? HOME_SHARE : description,
    canonical: SITE_ORIGIN + path,
  };
}

export const META_TAGS: ReadonlyArray<{ attr: "name" | "property"; key: string; field: keyof RouteMeta }> = [
  { attr: "name", key: "description", field: "description" },
  { attr: "property", key: "og:title", field: "title" },
  { attr: "property", key: "og:url", field: "canonical" },
  { attr: "property", key: "og:description", field: "share" },
  { attr: "name", key: "twitter:title", field: "title" },
  { attr: "name", key: "twitter:description", field: "share" },
];

// ── The Worker's own half: writing it into the built index.html ─────────────────────────────────

/**
 * Text safe inside an element and inside a double-quoted attribute.
 *
 * The table's own words need only `&`, but the canonical URL carries the REQUESTED path, and every
 * unknown navigation still gets the shell: `/x'&y` is a path a URL parser leaves as it is. A quote
 * or an angle bracket arrives percent-encoded from `new URL`, and is escaped here anyway, because
 * "the parser happens to encode it" is not a property this file should lean on.
 *
 * The single quote is NOT escaped, deliberately: every value is written inside double quotes or as
 * element text, where it is harmless, and leaving it alone keeps `/`'s shell byte-for-byte the file
 * that was built — which is what lets that one response keep its ETag (see `injectRouteMeta`).
 */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * The built shell with one route's words in it — by plain string replacement, because the input is
 * one known file (`apps/infinite/index.html` after Vite) and an HTML parser in the Worker would be a
 * dependency for six attributes.
 *
 * A tag that is there has its content replaced; a tag that is missing is inserted before `</head>`;
 * a document with no `</head>` gets only what could be replaced. Replacements are FUNCTIONS, never
 * strings, so a `$&` in a path is text and not a back-reference.
 */
export function injectRouteMeta(html: string, meta: RouteMeta): string {
  const missing: string[] = [];
  let out = html;

  const title = `<title>${escapeHtml(meta.title)}</title>`;
  if (/<title>[\s\S]*?<\/title>/.test(out)) out = out.replace(/<title>[\s\S]*?<\/title>/, () => title);
  else missing.push(title);

  const canonical = `<link rel="canonical" href="${escapeHtml(meta.canonical)}" />`;
  const canonicalTag = /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/;
  if (canonicalTag.test(out)) out = out.replace(canonicalTag, () => canonical);
  else missing.push(canonical);

  for (const tag of META_TAGS) {
    const key = tag.key.replace(/[.:]/g, "\\$&");
    const pattern = new RegExp(`<meta\\s+${tag.attr}="${key}"\\s+content="[^"]*"\\s*/?>`);
    const written = `<meta ${tag.attr}="${tag.key}" content="${escapeHtml(meta[tag.field])}" />`;
    if (pattern.test(out)) out = out.replace(pattern, () => written);
    else missing.push(written);
  }

  if (missing.length > 0 && out.includes("</head>")) {
    out = out.replace("</head>", () => `${missing.map((line) => `    ${line}\n`).join("")}  </head>`);
  }
  return out;
}
