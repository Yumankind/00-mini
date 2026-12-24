/**
 * The shapes the embed's three halves agree on — crawler, index, tools.
 *
 */

/** The session the page was seen in. Every entry carries it, because the purge is keyed on it. */
export type AuthState = "anon" | "authed" | "unknown";

/** How a URL entered the frontier. `hint` means a targeted round. */
export type CrawlSource = "sitemap" | "link" | "hint";

/** A form as the crawler is allowed to see it: labels and the action path, never a value. */
export interface FormSummary {
  /** The form's accessible name, or its action path when it has none. */
  name: string;
  /** Same-origin action path, or "" when the form posts to itself. */
  action: string;
  method: string;
  fields: string[];
}

/** A thing a visitor can operate: a button, a link that acts like one, a menu, a search box. */
export interface Landmark {
  role: string;
  /** Accessible name (aria-label, labelled-by text, or trimmed text content). */
  name: string;
  /** Stable-ish CSS selector the page tools can resolve again. */
  selector: string;
}

export interface LinkOut {
  url: string;
  text: string;
}

export interface PageEntry {
  url: string;
  title: string;
  /** meta description, or the first 200 characters of the extracted text. */
  description: string;
  headings: string[];
  /** Readability-style text: scripts, nav and footer stripped. Capped at `maxTextBytes`. */
  text: string;
  /** Same-origin URLs this page links to. */
  linksIn: string[];
  /** Off-origin links, recorded so the agent can mention them. Never fetched. */
  linksOut: LinkOut[];
  forms: FormSummary[];
  landmarks: Landmark[];
  authState: AuthState;
  /** True when the page answered with a login form; not retried in this session. */
  requiresAuth?: boolean;
  lastmod?: string;
  etag?: string;
  crawledAt: number;
  depth: number;
  source: CrawlSource;
}

/** One line of the site map the agent gets at the top of its context. */
export interface SiteMapLine {
  path: string;
  title: string;
  description: string;
  authState: AuthState;
  depth: number;
}

/** A BM25 unit: a slice of one page's text, kept with the heading it sat under. */
export interface Chunk {
  url: string;
  heading: string;
  text: string;
}

/** A search hit, with enough to quote it and to open the page it came from. */
export interface SearchHit {
  url: string;
  title: string;
  heading: string;
  passage: string;
  score: number;
}
