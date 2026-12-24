/**
 * WHAT OF `@00/agent-runtime` THE EMBED CAN REACH, walked the way a bundler walks it.
 *
 * `bundle-budget.test.ts` stops at the package boundary. This one crosses it: from every embed
 * entry it follows the value imports into `packages/agent-runtime/src`, and fails if any module that
 * builds an OWNED-agent tool (00 Mini Code) becomes reachable. That list is the shell, the network,
 * git, the vault and its names, memory, workspace search, the task store, the inbox and its sends,
 * the public agent's knowledge editor, cloud sessions and the Mac companion.
 *
 * `tools-fs.ts` IS reachable, and that is known: it defines the light table's `read`, `ls`, `grep`,
 * `find` and `read_public`, and also the file writers. The writers never reach a model in the embed:
 * `lightTools()` does not build them, `EMBED_TOOL_ALLOWLIST` drops them, and the post-build check
 * (`scripts/check-embed-bundle.mjs`) fails on their schemas in the built bundle.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { edgesOf } from "./import-edges.js";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, "../..");
const repoRoot = resolve(appRoot, "../..");
const RUNTIME_SRC = resolve(repoRoot, "packages/agent-runtime/src");

/** The package's subpath exports, as files. Only these two exist; anything else is a test bug. */
const RUNTIME_ENTRIES: Record<string, string> = {
  "@00/agent-runtime": resolve(RUNTIME_SRC, "index.ts"),
  "@00/agent-runtime/light": resolve(RUNTIME_SRC, "light.ts"),
};

/** Runtime modules that build owned-agent tools or hold owned-agent state. */
const FORBIDDEN_RUNTIME_MODULES = [
  "index.ts",
  "tools.ts",
  "tools-shell.ts",
  "tools-net.ts",
  "tools-git.ts",
  "tools-secrets.ts",
  "tools-memory.ts",
  "tools-search.ts",
  "tools-tasks.ts",
  "tasks-store.ts",
  "tools-comms.ts",
  "tools-mac.ts",
  "tools-public-knowledge.ts",
  "tools-cloud-sessions.ts",
  "tools-artifacts.ts",
  "vault.ts",
];

function sourceFor(base: string): string {
  const candidates = [base.replace(/\.js$/, ".ts"), `${base}.ts`, `${base}/index.ts`];
  return candidates.find((c) => existsSync(c)) ?? candidates[0]!;
}

/** Every file reachable by VALUE imports, with `@00/agent-runtime[/light]` followed into the package. */
function reach(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const edge of edgesOf(readFileSync(file, "utf8"))) {
      if (edge.typeOnly) continue;
      if (edge.specifier.startsWith(".")) {
        queue.push(sourceFor(resolve(dirname(file), edge.specifier)));
        continue;
      }
      if (edge.specifier.startsWith("@00/agent-runtime")) {
        const target = RUNTIME_ENTRIES[edge.specifier];
        if (!target) throw new Error(`${relative(repoRoot, file)} imports ${edge.specifier}, which the package does not export`);
        queue.push(target);
      }
    }
  }
  return seen;
}

const ENTRIES = [
  resolve(appRoot, "embed/src/loader.ts"),
  ...readdirSync(resolve(appRoot, "embed/src/entries"))
    .filter((f) => f.endsWith(".ts"))
    .map((f) => resolve(appRoot, "embed/src/entries", f)),
];

describe("the embed's reach into @00/agent-runtime", () => {
  const reached = new Set<string>();
  for (const entry of ENTRIES) for (const f of reach(entry)) reached.add(f);
  const runtimeFiles = [...reached].filter((f) => f.startsWith(RUNTIME_SRC)).map((f) => relative(RUNTIME_SRC, f));

  it("reaches the loop and the light table, so the walk is a walk", () => {
    expect(runtimeFiles).toContain("light.ts");
    expect(runtimeFiles).toContain("runtime.ts");
    expect(runtimeFiles).toContain("tools-light.ts");
  });

  it("reaches no module that builds an owned-agent tool", () => {
    for (const forbidden of FORBIDDEN_RUNTIME_MODULES) expect(runtimeFiles, forbidden).not.toContain(forbidden);
  });

  it("reaches nothing of the owned app's runtime, state or power panes", () => {
    const appFiles = [...reached].filter((f) => f.startsWith(resolve(appRoot, "src"))).map((f) => relative(appRoot, f));
    for (const f of appFiles) {
      expect(f.startsWith("src/runtime/"), f).toBe(false);
      expect(f.startsWith("src/state/"), f).toBe(false);
      expect(f.startsWith("src/power/"), f).toBe(false);
      expect(f.startsWith("src/companion/"), f).toBe(false);
    }
  });
});

describe("the light subpath itself", () => {
  it("names no full-tool module", () => {
    const files = [...reach(RUNTIME_ENTRIES["@00/agent-runtime/light"]!)].map((f) => relative(RUNTIME_SRC, f));
    for (const forbidden of FORBIDDEN_RUNTIME_MODULES) expect(files, forbidden).not.toContain(forbidden);
  });
});
