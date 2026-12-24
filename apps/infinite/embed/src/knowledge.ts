/**
 * `read_public` — the owner's own words, served by the owner's own site.
 *
 * WHY it is capped and same-origin: this is the embed's copy of the Mac agent's `workspace/public/`
 * boundary. The owner names a few text files in `site.json`; the embed may read those and
 * nothing else. A path that leaves the origin is not fetched, a non-text answer is dropped, and the
 * whole set is capped at 256 KB so a knowledge base cannot become a download.
 *
 * With this in place, an owner has a persona and an FAQ on their embed with no account, no
 * registration and no server of ours.
 *
 * ── AND THE SECOND SOURCE: THE PUBLIC BUNDLE ────────────────────────────────────────────
 *
 */

import { normalisePath } from "./site-config.js";

export const KNOWLEDGE_BUDGET_BYTES = 256 * 1024;

export interface KnowledgeReader {
  /** The paths the owner declared, already validated. */
  list(): string[];
  read(path: string): Promise<string | null>;
  /**
   * Drop everything this reader has fetched, and give the budget back.
   *
   * "Clear memory" is a promise about what is on the device (`embed/src/clear.ts`), and a reader
   * holding the owner's FAQ in a Map is as much on the device as the index is.
   */
  forget(): void;
}

export interface KnowledgeOptions {
  origin: string;
  paths: string[];
  fetchImpl: typeof fetch;
  /**
   * `PERSONA.md` and everything under `public/` from the claimed app's public bundle, path → text.
   * Read on every call rather than captured, so a bundle that arrives after the panel was built is
   * live without rebuilding the tool table.
   */
  bundle?: () => Record<string, string>;
}

export function createKnowledgeReader(opts: KnowledgeOptions): KnowledgeReader {
  const allowed = opts.paths.map((p) => normalisePath(p)).filter((p): p is string => !!p);
  const cache = new Map<string, string>();
  let spent = 0;

  /** A bundle path is `PERSONA.md`, not `/PERSONA.md`: it names a file in an archive, not a URL. */
  const inBundle = (path: string): string | null => {
    const files = opts.bundle?.() ?? {};
    const key = path.replace(/^\/+/, "");
    return typeof files[key] === "string" ? files[key] : null;
  };

  return {
    list: () => [...Object.keys(opts.bundle?.() ?? {}), ...allowed],
    forget(): void {
      cache.clear();
      spent = 0;
    },
    async read(path: string): Promise<string | null> {
      const fromBundle = inBundle(path);
      if (fromBundle !== null) return fromBundle.slice(0, KNOWLEDGE_BUDGET_BYTES);
      const wanted = normalisePath(path);
      // Only what the owner declared. An arbitrary path would turn `read_public` into a same-origin
      // reader of the whole site — which is the crawler's job, under the crawler's guards.
      if (!wanted || !allowed.includes(wanted)) return null;
      const hit = cache.get(wanted);
      if (hit !== undefined) return hit;
      if (spent >= KNOWLEDGE_BUDGET_BYTES) return null;

      try {
        const res = await opts.fetchImpl(new URL(wanted, opts.origin).toString(), {
          method: "GET",
          credentials: "same-origin",
        });
        if (!res.ok) return null;
        const type = res.headers.get("content-type") ?? "";
        if (type && !/^text\/|json|markdown/i.test(type)) return null;
        const body = (await res.text()).slice(0, KNOWLEDGE_BUDGET_BYTES - spent);
        spent += body.length;
        cache.set(wanted, body);
        return body;
      } catch {
        return null;
      }
    },
  };
}
