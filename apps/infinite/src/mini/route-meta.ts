/**
 * WHAT EACH PAGE OF THIS ORIGIN IS CALLED — its title, its description and its one canonical URL.
 *
 * Until 2026-09-25 every screen on mini.0-0.chat was "00 Mini — an AI agent you don't install": the
 * feature list, the demo studio, the app. Two readers paid for that. A person with four tabs of the
 * site open could not tell them apart, and the site agent's own page reader (the embed's crawl, which
 * indexes each page it reads under the page's `<title>`) filed `/features` and all six pages of
 * Studio Vela under the landing's title, so a visitor who asked "where is the booking page?" was
 * answered with a link whose name said nothing about booking.
 *
 * ── TWO COPIES, HELD EQUAL BY A TEST ─────────────────────────────────────────────────────────────
 *
 * This table is read twice, by two programs that cannot share a module:
 *
 *   · HERE, by `Root.vue`, which rewrites the document's head on mount and on every client-side move
 *     (the SPA's own navigations never reach a server, so nothing else would);
 *   · by the site Worker, `apps/infinite-site/src/route-meta.ts`, which writes the same tags into the
 *     shell it serves — for the unfurlers and crawlers that run no JavaScript, and for the embed's
 *     page reader, which parses the HTML it fetched and never boots the app inside it.
 *
 * The Worker is built from a folder with no package.json and no node_modules, so it cannot import
 * from here (the same boundary `src/demo/embed-host.ts` and `infinite-site/src/demo-module.ts`
 * straddle). `test/site-route-meta.test.ts` imports BOTH copies and holds every exported table and
 * every answer equal, which is the check a shared import would have been. Change one, change the
 * other, and the test says which line.
 *
 * ── WHAT IS DELIBERATELY NOT HERE ────────────────────────────────────────────────────────────────
 *
 * The app's deep links (`?claim=`, `?receive`, `#receive`) open the APP on whatever path they arrive
 * on (`nav.ts::isAppUrl`), and this table does not know that: it reads the PATH only, because the
 * Worker's copy must answer from the path alone and a canonical URL never carries a one-time grant.
 * `/features?claim=…` is therefore titled as the feature list for the moment it takes the app to
 * spend the claim and strip it. That is the honest cost of one rule in two programs.
 *
 * Pure functions of a string, apart from `applyRouteMeta`, which takes its document as a parameter so
 * the node suite can hand it a small fake.
 */

/** The product origin. Canonical URLs are absolute because an unfurler resolves nothing. */
export const SITE_ORIGIN = "https://mini.0-0.chat";

/** What one page is called, and the one URL that names it. */
export interface RouteMeta {
  title: string;
  /** `<meta name="description">` — what a search result prints under the title. */
  description: string;
  share: string;
  /** `SITE_ORIGIN` + the normalised path: no query, no hash, no trailing slash except on `/`. */
  canonical: string;
}

/** The landing's title and its two descriptions — the words `index.html` ships with. */
export const HOME_TITLE = "00 Mini — an AI agent you don't install";
export const HOME_DESCRIPTION =
  "00 Mini is a whole AI agent — files, terminal, Git, its own memory — running in your browser tab. No install, no account, offline after the first load.";
export const HOME_SHARE =
  "A coding agent in your tab, and a companion for your website's visitors in one line. Free, no install, no account.";

/** Every page not named below: the app, its panes and whatever else answers with the shell. */
export const DEFAULT_TITLE = "00 Mini";

/**
 * THE PAGES WITH WORDS OF THEIR OWN, by exact normalised path.
 *
 * The demo businesses list every one of their pages rather than a `/demo/` prefix, and that is the
 * point of the list: a prefix would title `/demo/typo` as Studio Vela and — in the Worker — answer
 * the page reader with a 200 for a page that does not exist.
 */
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

/**
 * EVERY PATH THE SPA ANSWERS — which is what the Worker needs to know to serve the shell to a reader
 * that is not a navigation (a `fetch` in `cors` mode from the embed's crawl).
 *
 * The titled pages above, plus the app's own addresses from `nav.ts`: `/app`, the two sign-in
 * returns, and the two panes with a URL of their own. `/app/…` is a prefix because the app has
 * answered deep paths under it since before any of this (`site-build-assets.test.ts` pins
 * `/app/threads/abc` as a page); nothing else is.
 */
export const APP_ROUTES: readonly string[] = ["/app", "/inbox", "/stats", "/connect/overblast", "/connect/sponsored"];
export const ROUTE_PREFIXES: readonly string[] = ["/app/"];

/**
 * The path a URL names, the way this table keys it: no query, no hash, no trailing slash except on
 * `/` itself. Relative and absolute URLs both work; something that is not a URL at all is `/`.
 */
export function normalisePath(url: string): string {
  let pathname: string;
  try {
    pathname = new URL(url, SITE_ORIGIN).pathname;
  } catch {
    return "/";
  }
  return pathname.replace(/\/+$/, "") || "/";
}

/** Is this path one the SPA answers with a screen of its own? */
export function isKnownRoute(url: string): boolean {
  const path = normalisePath(url);
  if (Object.prototype.hasOwnProperty.call(ROUTE_TITLES, path) || APP_ROUTES.includes(path)) return true;
  return ROUTE_PREFIXES.some((prefix) => path.startsWith(prefix));
}

/** The title, the two descriptions and the canonical URL for a URL on this origin. */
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

/**
 * THE HEAD TAGS A ROUTE WRITES, in one list both copies read: which attribute names the tag, its
 * key, and which field of `RouteMeta` fills its `content`. The title and the canonical link are not
 * `<meta>` tags and are written beside this list, not in it.
 */
export const META_TAGS: ReadonlyArray<{ attr: "name" | "property"; key: string; field: keyof RouteMeta }> = [
  { attr: "name", key: "description", field: "description" },
  { attr: "property", key: "og:title", field: "title" },
  { attr: "property", key: "og:url", field: "canonical" },
  { attr: "property", key: "og:description", field: "share" },
  { attr: "name", key: "twitter:title", field: "title" },
  { attr: "name", key: "twitter:description", field: "share" },
];

// ── The app's half: writing it into the live document ─────────────────────────────────────────────

/**
 * The few pieces of `Document` this needs — spelled out so a test can pass a fake. Generic in its
 * element type so the real `Document` fits as it is: its `head.appendChild` takes a `Node`, and a
 * fake's takes whatever the fake's elements are.
 */
export interface HeadDocument<E extends HeadElement = HeadElement> {
  title: string;
  head: { appendChild(node: E): unknown } | null;
  querySelector(selector: string): E | null;
  createElement(tag: string): E;
}
export interface HeadElement {
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
}

/** Find `<tag attr="key">`, or make it and append it to the head. `null` when there is no head. */
function tagFor<E extends HeadElement>(doc: HeadDocument<E>, tag: string, attr: string, key: string): E | null {
  const found = doc.querySelector(`${tag}[${attr}="${key}"]`);
  if (found) return found;
  if (!doc.head) return null;
  const made = doc.createElement(tag);
  made.setAttribute(attr, key);
  doc.head.appendChild(made);
  return made;
}

/**
 * Write a route's words into the document: the title, the canonical link, and every tag in
 * `META_TAGS`. Tags that are missing are created — `index.html` ships them all, but a document a
 * test (or a future template) hands in without one should still end up right, not half right.
 * A value already correct is not written again, so a `popstate` to the same page touches nothing.
 */
export function applyRouteMeta<E extends HeadElement>(doc: HeadDocument<E>, meta: RouteMeta): void {
  if (doc.title !== meta.title) doc.title = meta.title;
  const set = (el: HeadElement | null, attr: string, value: string) => {
    if (el && el.getAttribute(attr) !== value) el.setAttribute(attr, value);
  };
  set(tagFor(doc, "link", "rel", "canonical"), "href", meta.canonical);
  for (const tag of META_TAGS) set(tagFor(doc, "meta", tag.attr, tag.key), "content", meta[tag.field]);
}
