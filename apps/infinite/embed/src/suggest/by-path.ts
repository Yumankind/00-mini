/**
 * THE OWNER'S PER-PAGE QUESTIONS: `intro.startersByPath`, read for the page
 * now showing. First of three: the owner's override for this path, else questions generated for this page
 * (`overblast/suggest.ts`, lazy), else the general `intro.starters`.
 *
 * A pattern is a path (`/menu`), or a path ending `/*` (`/workshops/*`), which covers the pages under it
 * and the path itself. The most specific wins: an exact path over any prefix, and a longer prefix over a
 * shorter one. Trailing slashes do not count. In `e.js`, and small for that reason.
 */

export interface StartersForPath {
  path: string;
  starters: string[];
}

const trim = (p: string): string => (p.length > 1 ? p.replace(/\/+$/, "") : p) || "/";

/** How well `pattern` matches `path`: -1 not at all, else higher is more specific. */
export function matchStarterPath(pattern: string, path: string): number {
  const target = trim(path.split("?")[0]!.split("#")[0]!);
  if (pattern.endsWith("/*")) {
    const base = trim(pattern.slice(0, -2) || "/");
    if (base === "/" || target === base || target.startsWith(`${base}/`)) return base.length;
    return -1;
  }
  return trim(pattern) === target ? 100_000 : -1;
}

/** The questions the owner wrote for this page, or null when no entry covers it. */
export function startersForPath(entries: readonly StartersForPath[] | undefined, path: string): string[] | null {
  let best: StartersForPath | null = null;
  let score = -1;
  for (const entry of entries ?? []) {
    const s = matchStarterPath(entry.path, path);
    if (s > score) {
      best = entry;
      score = s;
    }
  }
  return best ? best.starters : null;
}
