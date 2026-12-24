/**
 * The post-build check on the BUILT embed (`scripts/check-embed-bundle.mjs`), exercised on text
 * shaped like what vite emits, plus the real `dist/embed` when a build is present.
 */
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_DIST, VISITOR_FORBIDDEN_MARKERS, builtFiles, problemsIn, readLists, schemaNamesIn } from "../../../../scripts/check-embed-bundle.mjs";
import { EMBED_FORBIDDEN_TOOLS, EMBED_TOOL_ALLOWLIST } from "../../embed/src/tools/allowlist.js";

describe("the lists the script reads", () => {
  it("are the allow-list module's own, not a copy", () => {
    const lists = readLists();
    expect(lists.allowed).toEqual([...EMBED_TOOL_ALLOWLIST]);
    expect(lists.forbidden).toEqual([...EMBED_FORBIDDEN_TOOLS]);
  });
});

describe("finding tool schemas in built text", () => {
  it("reads minified and unminified schemas, and nothing that is not a schema", () => {
    const minified = 'x={name:"site_search",description:"Search",parameters:{}};y={name:"Ada",age:3}';
    const pretty = 'const t = {\n  name: "read",\n      description: "Read a file",\n};\nprompt("`http_post` SENDS")';
    expect(schemaNamesIn(minified)).toEqual(["site_search"]);
    expect(schemaNamesIn(pretty)).toEqual(["read"]);
  });

  it("fails a bundle carrying an owned-agent tool, or a tool nobody allow-listed", () => {
    const lists = readLists();
    expect(problemsIn({ "e.js": 'a={name:"site_pages",description:"d"}' }, lists)).toEqual([]);
    const bad = problemsIn(
      { "m/brain.js": 'a={name:"inbox_reply",description:"d"};b={name:"brand_new",description:"d"}' },
      lists,
    );
    expect(bad).toHaveLength(2);
    expect(bad[0]).toContain("inbox_reply");
    expect(bad[0]).toContain("00 Mini Code");
    expect(bad[1]).toContain("brand_new");
  });

  it("fails any built embed file carrying the owner's managed-by-workspace words (a visitor downloads them)", () => {
    const lists = readLists();
    for (const file of ["e.js", "w.js", "m/setup.js"]) {
      const problems = problemsIn({ [file]: `const x = "${VISITOR_FORBIDDEN_MARKERS[0]}";` }, lists);
      expect(problems.join(" ")).toContain("never a visitor's");
    }
    expect(problemsIn({ "e.js": 'const x = "Owner setup";' }, lists)).toEqual([]);
  });

  it("passes the real build, when there is one", () => {
    if (!existsSync(`${DEFAULT_DIST}/e.js`)) return; // no build in this checkout: the build script runs it
    const files = builtFiles(DEFAULT_DIST);
    expect(problemsIn(files, readLists())).toEqual([]);
  });
});
