/**
 * QUESTIONS GENERATED FOR THE PAGE NOW SHOWING — part of `m/overblast.js`,
 * so a site with no workspace downloads none of it.
 *
 * The embed sends a small DIGEST of the page (title, h1–h3, the meta description, the first ~1,500
 * characters of the main text, the page's `lang`) to the workspace's suggestions door, which answers
 * three short questions made once per page and content and cached for a week. This tab keeps its own copy
 * per path in `sessionStorage`, keyed with a hash of the digest, so a visitor moving between two pages
 * asks for each once, and a page whose content changed asks again.
 *
 * What is sent is text any visitor can already read on the page. Never a form's value, never the query
 * string (the path is the pathname), never anything from inside our own widget.
 */

import { callDoor, type WorkspaceDoor } from "./wire.js";

export const DIGEST_TEXT_MAX = 1_500;
export const DIGEST_HEADINGS_MAX = 20;
const HEADING_MAX = 160;
const TITLE_MAX = 200;
const DESCRIPTION_MAX = 300;
/** Containers whose text is chrome or code, not the page's content. */
const SKIPPED = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "NAV", "HEADER", "FOOTER", "ASIDE", "FORM", "IFRAME", "OBJECT", "CANVAS", "TEXTAREA", "INPUT", "SELECT", "OPTION", "BUTTON"]);

export interface PageDigest {
  title: string;
  headings: string[];
  description: string;
  text: string;
}

const fold = (s: string | null | undefined, max: number): string => (s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Everything the suggestions door needs to know about a page, and nothing a visitor typed. */
export function pageDigest(doc: Document): { lang: string | null; digest: PageDigest } {
  const headings: string[] = [];
  for (const h of doc.querySelectorAll("h1, h2, h3")) {
    if (h.closest("[data-infinite-agent]")) continue;
    const text = fold(h.textContent, HEADING_MAX);
    if (text && !headings.includes(text)) headings.push(text);
    if (headings.length >= DIGEST_HEADINGS_MAX) break;
  }
  const root = doc.querySelector("main, [role=main], article") ?? doc.body;
  let text = "";
  if (root) {
    const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
    for (let node = walker.nextNode(); node && text.length < DIGEST_TEXT_MAX; node = walker.nextNode()) {
      let skip = false;
      for (let el = node.parentElement; el && el !== root.parentElement; el = el.parentElement) {
        if (SKIPPED.has(el.tagName.toUpperCase()) || el.hasAttribute("data-infinite-agent") || el.getAttribute("aria-hidden") === "true") {
          skip = true;
          break;
        }
      }
      if (skip) continue;
      const piece = fold(node.nodeValue, DIGEST_TEXT_MAX);
      if (piece) text += (text ? " " : "") + piece;
    }
  }
  const lang = fold(doc.documentElement.getAttribute("lang"), 16) || null;
  return {
    lang,
    digest: {
      title: fold(doc.title, TITLE_MAX),
      headings,
      description: fold(doc.querySelector('meta[name="description"]')?.getAttribute("content"), DESCRIPTION_MAX),
      text: text.slice(0, DIGEST_TEXT_MAX),
    },
  };
}

/** djb2 over the digest, as 8 hex: this tab's "is it the same page as last time" key. The worker keys its own. */
export function digestKey(lang: string | null, d: PageDigest): string {
  const seed = [lang ?? "", d.title, d.headings.join("\n"), d.description, d.text].join("\u0001");
  let h = 5381;
  for (let i = 0; i < seed.length; i++) h = (((h << 5) + h) ^ seed.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, "0");
}

export interface SuggestStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface Held {
  hash: string;
  questions: string[];
}

/** The answer's questions, re-checked: strings, trimmed, at most 80 characters, at most three. */
export function cleanQuestions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const q of raw) {
    if (typeof q !== "string") continue;
    const text = q.replace(/\s+/g, " ").trim();
    if (!text || text.length > 80 || out.includes(text)) continue;
    out.push(text);
    if (out.length === 3) break;
  }
  return out;
}

export interface Suggester {
  /** The questions for the page now showing at `path`, or `[]` (then the caller shows the general ones). */
  forPage(path: string, doc: Document): Promise<string[]>;
}

/**
 * One per open workspace. `off` latches for the tab when the door says the owner turned suggestions or
 * the chat off: a visitor reading twenty pages must not be twenty refusals.
 */
export function createSuggester(door: WorkspaceDoor, storage: SuggestStorage | null): Suggester {
  let off = false;
  const key = (path: string): string => `00sq:${door.appId}:${path}`;
  return {
    async forPage(path, doc) {
      if (off) return [];
      const { lang, digest } = pageDigest(doc);
      if (!digest.title && !digest.headings.length && !digest.description && !digest.text) return [];
      const hash = digestKey(lang, digest);
      try {
        const held = JSON.parse(storage?.getItem(key(path)) ?? "null") as Held | null;
        if (held && held.hash === hash && Array.isArray(held.questions)) return cleanQuestions(held.questions);
      } catch {
        /* a copy we cannot read is a copy we do not have */
      }
      const answer = await callDoor(door, "POST", "/suggestions", { path, ...(lang ? { lang } : {}), digest });
      if (answer.status === 403) {
        off = true;
        return [];
      }
      if (answer.status !== 200) return [];
      const questions = cleanQuestions(answer.body.questions);
      try {
        storage?.setItem(key(path), JSON.stringify({ hash, questions } satisfies Held));
      } catch {
        /* storage full or refused: the next visit to this page asks again, and the worker answers from its cache */
      }
      return questions;
    },
  };
}
