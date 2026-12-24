/**
 * The import reader shared by `bundle-budget.test.ts` and `runtime-import-graph.test.ts`: every
 * static import and re-export of one file, and whether it is type-only. Moved out of the budget test
 * on 2026-09-23 so a second walker could use it without re-running that file's suites.
 */
export interface Edge {
  specifier: string;
  typeOnly: boolean;
}

/** Comments out, so a sentence about an import in a header is not read as one. */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

/**
 * Every static import and re-export of one file, and whether it is TYPE-ONLY — which is the whole
 * question, because a type is erased and costs nothing while a value is bytes.
 */
export function edgesOf(source: string): Edge[] {
  const clean = stripComments(source);
  const edges: Edge[] = [];
  // `[^;]` on purpose: a clause never contains a semicolon, and without it a side-effect import
  // (`import "./x.js";`) swallows the next statement's `from` and reads as one long clause.
  for (const m of clean.matchAll(/\b(?:import|export)\s+([^;]*?)\s+from\s+["']([^"']+)["']/g)) {
    const clause = m[1]!.trim();
    const specifier = m[2]!;
    // `import type { X }` / `export type { X }` — erased whole.
    if (/^type\b/.test(clause)) {
      edges.push({ specifier, typeOnly: true });
      continue;
    }
    const braces = /^\{([\s\S]*)\}$/.exec(clause);
    if (braces) {
      const members = braces[1]!.split(",").map((s) => s.trim()).filter(Boolean);
      // `{ type A, type B }` is as erased as `import type` is; one bare member makes it a value.
      const allTypes = members.length > 0 && members.every((s) => /^type\b/.test(s));
      edges.push({ specifier, typeOnly: allTypes });
      continue;
    }
    edges.push({ specifier, typeOnly: false });
  }
  // A bare `import "x";` is a side effect, and side effects are bytes.
  for (const m of clean.matchAll(/(?:^|\n)\s*import\s+["']([^"']+)["']\s*;/g)) {
    edges.push({ specifier: m[1]!, typeOnly: false });
  }
  return edges;
}
