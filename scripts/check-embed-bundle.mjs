#!/usr/bin/env node
/**
 * THE BUILT EMBED, CHECKED AFTER IT IS BUILT: 00 Mini for Websites carries no 00 Mini Code tool.
 *
 * The tests walk the SOURCE (`apps/infinite/test/embed/tool-allowlist.test.ts`,
 * `runtime-import-graph.test.ts`). This script reads what a visitor actually downloads:
 * `apps/infinite/dist/embed/e.js` and every `dist/embed/m/*.js`. It finds each tool SCHEMA in the
 * minified text (a `name: "…"` directly followed by `description`, the shape every tool in this repo
 * is declared with) and fails when:
 *
 *   · a schema's name is not on `EMBED_TOOL_ALLOWLIST`, or
 *   · a schema's name is on `EMBED_FORBIDDEN_TOOLS`, or
 *   · the text carries a marker of an owned-agent-only mechanism (`FORBIDDEN_MARKERS`): today the
 *     AI model region's `X-Region` header, because the embed answers on the site owner's brain and
 *     a visitor's page never pins or sends a region (2026-09-23).
 *
 * Both lists are read out of `apps/infinite/embed/src/tools/allowlist.ts`, so there is ONE list and
 * this script cannot drift from it. `page_fill` went on it on 2026-09-27 (`EMBED_SITE_TOOLS`): the one
 * schema that writes to a host page's fields, found in `m/brain.js` only, and never one that presses a
 * button, so a `page_click` or `page_submit` in a built file still fails here as "not on the allow-list". `apps/infinite`'s `build:embed` and `build` run it after the two
 * vite builds, so a bundle that fails it is a build that fails.
 *
 * Node, no dependencies, no build step:
 *     node scripts/check-embed-bundle.mjs                 # checks apps/infinite/dist/embed
 *     node scripts/check-embed-bundle.mjs path/to/embed   # checks another built folder
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, "..");
export const ALLOWLIST_FILE = join(REPO_ROOT, "apps/infinite/embed/src/tools/allowlist.ts");
export const DEFAULT_DIST = join(REPO_ROOT, "apps/infinite/dist/embed");

/** Strings that mark an owned-agent-only mechanism and must never be in the built embed. */
export const FORBIDDEN_MARKERS = ["X-Region"];

// In vite's own unit (kB = 1000 bytes, zlib's default level), so the numbers here are the numbers a build prints.
// PROPOSED 2026-09-27, 60 → 61 kB for e.js: the core was at 59,999 bytes, and the robot gate, the device
// registered in the background after load, the connection state a panel draws, and the brain/visitor-details
// settings add ~0.8 kB that cannot live in a lazy module (they decide whether and when the lazy modules load).
// The solver itself is in `m/registry.js` (its monitoring payload stays under 28 kB).
// RAISED 2026-09-27, 61.0 → 61.5 kB for e.js: form filling (`tools.fill`, `page_fill`) put the tool itself in
// `m/brain.js`, but its switch (the `fill` key and its default, the special-tool gate, and the page handed to
// the brain) has to be in the core that decides what the brain is given, ~80 bytes on a core at 60.94 kB; and
// the composer's auto-grow landing the same day adds ~100–200 more. 61.5 leaves room for both and no more.
// RAISED 2026-09-27, 61.5 → 62.0 kB for e.js, the ceiling set that day: carrying a task across a page change
// (page_open tries an in-app move first, and a reload leaves a one-use resume note) keeps its text and its
// in-place attempt lazy (`m/brain.js`, `m/chat.js`), but the bridge's async open, the panel's `leaving` and
// the note's read on load are core; they brought e.js to 61,497 bytes. Half a kB of room, and the ceiling.
export const BUDGETS = { "e.js": 62_000, "w.js": 12_000, monitoring: 28_000 };

/** What `w.js` must never carry: markers of the chat half (the panel, the crawl, the brain, the i18n). */
export const MONITOR_FORBIDDEN_MARKERS = ["mini-starters", "mini-panel", "Load local AI", "/m/brain.js", "/m/visitor.js", "/m/overblast.js", "/i18n/"];

export const VISITOR_FORBIDDEN_MARKERS = ["Managed in your workspace settings"];

/** gzip, the level vite reports. */
export const gz = (text) => gzipSync(Buffer.from(text, "utf8")).length;

/** `import … from "./x.js"` edges of one built ES module, as file names beside it. */
function chunkImports(text) {
  return [...text.matchAll(/(?:import|export)[^"';]*?from\s*"\.\/([^"]+\.js)"|import\s*"\.\/([^"]+\.js)"/g)].map((m) => m[1] ?? m[2]);
}

/** A lazy module and every chunk it statically imports, by name, from `m/`. */
export function closureOf(mods, entry) {
  const seen = new Set();
  const queue = [entry];
  while (queue.length) {
    const name = queue.shift();
    if (seen.has(name) || mods[name] === undefined) continue;
    seen.add(name);
    for (const next of chunkImports(mods[name])) queue.push(next);
  }
  return [...seen];
}

/** The gzipped sizes that have budgets, and the files the monitoring payload is made of. */
export function sizesOf(files) {
  const mods = Object.fromEntries(Object.entries(files).filter(([k]) => k.startsWith("m/")).map(([k, v]) => [k.slice(2), v]));
  const monitorFiles = [...new Set([...closureOf(mods, "telemetry.js"), ...closureOf(mods, "registry.js")])];
  const monitoring = (files["w.js"] ? gz(files["w.js"]) : 0) + monitorFiles.reduce((n, f) => n + gz(mods[f]), 0);
  return {
    "e.js": files["e.js"] ? gz(files["e.js"]) : 0,
    "w.js": files["w.js"] ? gz(files["w.js"]) : 0,
    monitoring,
    monitorFiles: ["w.js", ...monitorFiles.map((f) => `m/${f}`)],
  };
}

/** Over-budget and chat-in-the-monitor problems, as sentences. */
export function budgetProblems(files, budgets = BUDGETS) {
  const problems = [];
  const sizes = sizesOf(files);
  for (const key of ["e.js", "w.js", "monitoring"]) {
    if (key !== "e.js" && !files["w.js"]) continue;
    if (sizes[key] > budgets[key]) problems.push(`${key}: ${(sizes[key] / 1000).toFixed(2)} kB gzipped is over its ${(budgets[key] / 1000).toFixed(0)} kB budget`);
  }
  if (files["w.js"]) {
    for (const marker of MONITOR_FORBIDDEN_MARKERS) {
      if (files["w.js"].includes(marker)) problems.push(`w.js: carries "${marker}", which is chat code the monitoring loader must not download`);
    }
  }
  return problems;
}

/** The string members of one `export const NAME = [ … ] as const;` block. */
function listIn(source, name) {
  const m = new RegExp(`export const ${name}\\s*=\\s*\\[([\\s\\S]*?)\\]\\s*as const`).exec(source);
  if (!m) throw new Error(`${relative(REPO_ROOT, ALLOWLIST_FILE)} has no ${name} list`);
  return [...m[1].matchAll(/"([a-z][a-z0-9_]*)"/g)].map((x) => x[1]);
}

/** Both lists, read from the source of truth. */
export function readLists(source = readFileSync(ALLOWLIST_FILE, "utf8")) {
  const allowed = [
    ...listIn(source, "EMBED_SITE_TOOLS"),
    ...listIn(source, "EMBED_RUNTIME_TOOLS"),
    ...listIn(source, "EMBED_WORKSPACE_TOOLS"),
  ];
  const forbidden = listIn(source, "EMBED_FORBIDDEN_TOOLS");
  if (allowed.length === 0 || forbidden.length === 0) throw new Error("an embed tool list read as empty");
  return { allowed, forbidden };
}

/** Every tool schema name in one built file: `name: "x"` followed by `description`, minified or not. */
export function schemaNamesIn(text) {
  return [...text.matchAll(/\bname\s*:\s*"([a-z][a-z0-9_]*)"\s*,\s*description\s*:/g)].map((m) => m[1]);
}

/**
 * The problems in one set of built files, as sentences. Empty means the bundle is the light agent.
 * `files` maps a display name to the file's text.
 */
export function problemsIn(files, lists) {
  const allowed = new Set(lists.allowed);
  const forbidden = new Set(lists.forbidden);
  const problems = [];
  for (const [file, text] of Object.entries(files)) {
    for (const marker of VISITOR_FORBIDDEN_MARKERS) {
      if (text.includes(marker)) problems.push(`${file}: carries "${marker}", which is the owner's and never a visitor's`);
    }
    for (const marker of FORBIDDEN_MARKERS) {
      if (text.includes(marker)) problems.push(`${file}: carries "${marker}", which only 00 Mini Code sends (the AI model region)`);
    }
    for (const name of schemaNamesIn(text)) {
      if (forbidden.has(name)) problems.push(`${file}: carries "${name}", a 00 Mini Code tool (EMBED_FORBIDDEN_TOOLS)`);
      else if (!allowed.has(name)) problems.push(`${file}: carries "${name}", which is not on EMBED_TOOL_ALLOWLIST`);
    }
  }
  return problems;
}

/** The built files under `dir`: `e.js` and `m/*.js`. */
export function builtFiles(dir) {
  const out = {};
  const core = join(dir, "e.js");
  if (existsSync(core)) out["e.js"] = readFileSync(core, "utf8");
  const monitor = join(dir, "w.js");
  if (existsSync(monitor)) out["w.js"] = readFileSync(monitor, "utf8");
  const mods = join(dir, "m");
  if (existsSync(mods)) {
    for (const f of readdirSync(mods)) if (f.endsWith(".js")) out[`m/${f}`] = readFileSync(join(mods, f), "utf8");
  }
  return out;
}

function main() {
  const dir = resolve(process.argv[2] ?? DEFAULT_DIST);
  const files = builtFiles(dir);
  if (!files["e.js"]) {
    console.error(`check-embed-bundle: no e.js under ${dir} — build the embed first`);
    process.exit(2);
  }
  const problems = [...problemsIn(files, readLists()), ...budgetProblems(files)];
  if (problems.length) {
    console.error("check-embed-bundle: 00 Mini for Websites would ship tools it must not have:");
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
  const count = Object.values(files).reduce((n, text) => n + schemaNamesIn(text).length, 0);
  console.log(`check-embed-bundle: ${Object.keys(files).length} files, ${count} tool schemas, all on the embed's allow-list`);
  const sizes = sizesOf(files);
  const kb = (n) => `${(n / 1000).toFixed(2)} kB`;
  console.log(`check-embed-bundle: e.js ${kb(sizes["e.js"])} gz (budget ${kb(BUDGETS["e.js"])}); w.js ${kb(sizes["w.js"])} gz (budget ${kb(BUDGETS["w.js"])}); monitoring-only payload ${kb(sizes.monitoring)} gz (budget ${kb(BUDGETS.monitoring)}): ${sizes.monitorFiles.join(", ")}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
