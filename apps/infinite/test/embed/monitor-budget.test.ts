/**
 * MONITORING-ONLY LOADS NO CHAT CODE, and what it downloads is budgeted.
 *
 * Static first, like `bundle-budget.test.ts`: the import graph from `embed/src/monitor-entry.ts` (`w.js`)
 * is walked as a bundler would walk it, and nothing of the chat half may be reachable: no panel, no crawl,
 * no site index, no tools, no brain, no visitor side, no workspace module, no settings validator, no i18n.
 * Then the byte budgets in `scripts/check-embed-bundle.mjs`, which a build runs, on made-up text and on the
 * real `dist/embed` when there is one.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { edgesOf } from "./import-edges.js";
// @ts-expect-error — a plain .mjs script with no types
import { BUDGETS, DEFAULT_DIST, MONITOR_FORBIDDEN_MARKERS, budgetProblems, builtFiles, closureOf, sizesOf } from "../../../../scripts/check-embed-bundle.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, "../..");

function sourceFor(base: string): string {
  const candidates = [base.replace(/\.js$/, ".ts"), `${base}.ts`, `${base}/index.ts`];
  return candidates.find((c) => existsSync(c)) ?? candidates[0]!;
}

function walk(entry: string): { files: string[]; bare: string[] } {
  const seen = new Set<string>();
  const bare = new Set<string>();
  const queue = [resolve(appRoot, entry)];
  while (queue.length) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const edge of edgesOf(readFileSync(file, "utf8"))) {
      if (edge.typeOnly) continue;
      if (!edge.specifier.startsWith(".")) bare.add(edge.specifier);
      else queue.push(sourceFor(resolve(dirname(file), edge.specifier)));
    }
  }
  return { files: [...seen].map((f) => relative(appRoot, f)), bare: [...bare] };
}

/** The chat half, by path prefix. Reaching any of these from `w.js` is the regression. */
const CHAT_ONLY = [
  "embed/src/loader.ts",
  "embed/src/panel/",
  "embed/src/crawl/",
  "embed/src/index/site-index.ts",
  "embed/src/index/bm25.ts",
  "embed/src/tools/",
  "embed/src/brain",
  "embed/src/model-entry.ts",
  "embed/src/local-ai.ts",
  "embed/src/visitor/",
  "embed/src/overblast/",
  "embed/src/feedback/pick",
  "embed/src/feedback/element.ts",
  "embed/src/feedback/prompt.ts",
  "embed/src/knowledge.ts",
  "embed/src/clear.ts",
  "embed/src/page/dom-bridge.ts",
  "embed/src/page/session-host.ts",
  "embed/src/registry/client.ts",
  "embed/src/site-config.ts",
  "embed/src/journey/render.ts",
  "embed/src/avatar/",
  "src/mini/",
  "src/i18n/",
  "src/lib/",
];

describe("w.js, as a bundler would build it", () => {
  const graph = walk("embed/src/monitor-entry.ts");

  it("reaches the monitoring parts, so the walk is a walk", () => {
    for (const needed of [
      "embed/src/monitor/mode.ts",
      "embed/src/monitor/run.ts",
      "embed/src/journey/journey.ts",
      "embed/src/journey/errors.ts",
      "embed/src/journey/failures.ts",
      "embed/src/journey/sender.ts",
      "embed/src/journey/consent-rule.ts",
      "embed/src/journey/watch.ts",
      "embed/src/page/navigation.ts",
      "embed/src/registry/gate.ts",
      "embed/src/registry/remote-config.ts",
    ]) {
      expect(graph.files, needed).toContain(needed);
    }
  });

  it("reaches none of the chat", () => {
    for (const file of graph.files) {
      const hit = CHAT_ONLY.find((prefix) => file.startsWith(prefix));
      expect(hit ? `${file} (chat: ${hit})` : "none", file).toBe("none");
    }
  });

  it("imports no package at all", () => {
    expect(graph.bare).toEqual([]);
  });

  it("the lazy monitoring module is the same runner and nothing more", () => {
    const lazy = walk("embed/src/entries/monitor.ts");
    for (const file of lazy.files) expect(CHAT_ONLY.find((p) => file.startsWith(p)) ?? "none", file).toBe("none");
  });
});

describe("the byte budgets (scripts/check-embed-bundle.mjs)", () => {
  it("are 62 kB for e.js, the ceiling (60 until 2026-09-27, then 61, 61.5 for form filling and 62 for carrying a task across pages, all that day), and small for the monitoring loader and everything a monitoring visit can fetch", () => {
    expect(BUDGETS["e.js"]).toBe(62_000);
    expect(BUDGETS["w.js"]).toBeLessThanOrEqual(12_000);
    expect(BUDGETS.monitoring).toBeLessThanOrEqual(28_000);
  });

  it("follows a lazy module's chunks for the monitoring payload", () => {
    const mods = { "telemetry.js": 'import{a}from"./journey-X.js";', "journey-X.js": 'import"./read-Y.js";', "read-Y.js": "x", "brain.js": "y" };
    expect(closureOf(mods, "telemetry.js").sort()).toEqual(["journey-X.js", "read-Y.js", "telemetry.js"]);
  });

  it("fails an e.js over budget, and a w.js that carries chat code", () => {
    const big = "x".repeat(10);
    expect(budgetProblems({ "e.js": big }, { "e.js": 5, "w.js": 1e9, monitoring: 1e9 })[0]).toContain("e.js");
    const leaky = budgetProblems({ "e.js": "a", "w.js": `load("${MONITOR_FORBIDDEN_MARKERS[0]}")` });
    expect(leaky.some((p: string) => p.includes("chat code"))).toBe(true);
  });

  it("the real build, when there is one, is inside every budget and w.js carries no chat", () => {
    if (!existsSync(`${DEFAULT_DIST}/w.js`)) return; // no build in this checkout: the build script runs the check
    const files = builtFiles(DEFAULT_DIST);
    expect(budgetProblems(files)).toEqual([]);
    const sizes = sizesOf(files);
    expect(sizes["w.js"]).toBeLessThan(sizes["e.js"] / 4);
    expect(sizes.monitorFiles).toContain("m/telemetry.js");
    expect(sizes.monitorFiles).not.toContain("m/brain.js");
    expect(sizes.monitorFiles).not.toContain("m/visitor.js");
  });
});
