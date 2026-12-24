/**
 * `bundle` — esbuild over the agent's own filesystem, run for real.
 *
 * REAL, and that is the point: `esbuild-wasm`'s node entry is what `@00/agent-node` loads here (it
 * runs the wasm in a child process and needs none of the browser's `wasmURL`), so what these tests
 * put through the shell is the same esbuild a tab uses, with the same workspace plugin doing every
 * resolve and every read. A fake esbuild would prove that the flags are parsed and nothing else —
 * and the whole question about a bundler in a browser is whether the filesystem plugin holds.
 *
 * The three the shell must get right: a project of more than one TypeScript file becomes ONE output
 * file; a syntax error is esbuild's own message and a non-zero exit, not an exception; and a path
 * that leaves the workspace is refused before anything is read.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { MemoryFs } from "@00/agent-fs";
import { BuiltinShell } from "../src/power/shell.js";
import { bundleProject, stopBundler } from "../src/power/bundler.js";

let fs: MemoryFs;
let shell: BuiltinShell;

beforeEach(async () => {
  fs = new MemoryFs();
  await fs.mkdir("workspace/projects/site/src");
  await fs.writeFile(
    "workspace/projects/site/src/greet.ts",
    "export function greet(who: string): string {\n  return `hello ${who}`;\n}\n",
  );
  await fs.writeFile(
    "workspace/projects/site/src/app.ts",
    'import { greet } from "./greet.js";\nconsole.log(greet("world"));\n',
  );
  // A package under the project's own node_modules, which is where `npm install` puts one.
  await fs.mkdir("workspace/projects/site/node_modules/shout");
  await fs.writeFile(
    "workspace/projects/site/node_modules/shout/package.json",
    JSON.stringify({ name: "shout", version: "1.0.0", main: "index.js" }),
  );
  await fs.writeFile("workspace/projects/site/node_modules/shout/index.js", "module.exports = (s) => s.toUpperCase();\n");
  // Outside the sandbox: the agent's own record, which no build may reach.
  await fs.writeFile("vault.json", '{"secret":true}');
  shell = new BuiltinShell(fs);
});

afterAll(async () => {
  await stopBundler();
});

async function run(command: string): Promise<{ out: string; err: string; code: number }> {
  const result = await shell.exec(command, { cwd: "workspace" });
  return { out: result.stdout, err: result.stderr, code: result.exitCode };
}

describe("bundle", () => {
  it(
    "builds a two-file TypeScript entry into one output file",
    async () => {
      const r = await run("cd projects/site && bundle src/app.ts -o dist/app.js");
      expect(r.err).toBe("");
      expect(r.code).toBe(0);
      expect(r.out).toContain("/projects/site/dist/app.js");
      const built = await fs.readText("workspace/projects/site/dist/app.js");
      // Both files are in it, the types are gone, and there is no import of `./greet.js` left.
      expect(built).toContain("hello ");
      expect(built).toContain("world");
      expect(built).not.toContain("who: string");
      expect(built).not.toMatch(/from\s+"\.\/greet/);
    },
    120_000,
  );

  it(
    "resolves a package out of the project's own node_modules",
    async () => {
      await fs.writeFile(
        "workspace/projects/site/src/app.ts",
        'import shout from "shout";\nconsole.log(shout("hi"));\n',
      );
      const r = await run("cd projects/site && bundle src/app.ts -o dist/app.js --format iife --minify");
      expect(r.code).toBe(0);
      const built = await fs.readText("workspace/projects/site/dist/app.js");
      expect(built).toContain("toUpperCase");
      // `--minify` did something, and `--format iife` wrapped it.
      expect(built.includes("\n\n")).toBe(false);
      expect(built).toMatch(/^\(\(\)/m);
    },
    120_000,
  );

  it(
    "prints esbuild's own error and exits non-zero on a syntax error",
    async () => {
      await fs.writeFile("workspace/projects/site/src/broken.ts", "export const x = (;\n");
      await fs.writeFile("workspace/projects/site/src/app.ts", 'import "./broken.js";\n');
      const r = await run("cd projects/site && bundle src/app.ts -o dist/app.js");
      expect(r.code).toBe(1);
      expect(r.out).toBe("");
      expect(r.err).toContain("ERROR:");
      expect(r.err).toContain("broken.ts");
      expect(r.err).toContain("was not built");
      // Nothing was written: a failed build leaves no half-file behind.
      expect(await fs.stat("workspace/projects/site/dist/app.js")).toBeNull();
    },
    120_000,
  );

  it("refuses an entry above the workspace before it starts esbuild", async () => {
    const r = await run("bundle ../vault.json -o out.js");
    expect(r.code).toBe(1);
    expect(r.err).toContain("outside your workspace");
    expect(await fs.stat("workspace/out.js")).toBeNull();
  });

  it("refuses an output above the workspace too", async () => {
    const r = await run("cd projects/site && bundle src/app.ts -o ../../../stolen.js");
    expect(r.code).toBe(1);
    expect(r.err).toContain("outside your workspace");
    expect(await fs.stat("stolen.js")).toBeNull();
  });

  it(
    "refuses an import that climbs out, however deep in the build it is",
    async () => {
      await fs.writeFile(
        "workspace/projects/site/src/app.ts",
        'import secret from "../../../../vault.json";\nconsole.log(secret);\n',
      );
      const r = await run("cd projects/site && bundle src/app.ts -o dist/app.js");
      expect(r.code).toBe(1);
      expect(r.err).toContain("outside your workspace");
      expect(r.err).toContain("vault.json");
    },
    120_000,
  );

  it("says what it takes when the line is not a command", async () => {
    expect((await run("bundle")).err).toContain("usage: bundle <entry>");
    expect((await run("bundle src/app.ts")).err).toContain("usage: bundle <entry>");
    expect((await run("bundle a.ts -o out.js --format wasm")).err).toContain("--format takes esm, iife or cjs");
    expect((await run("bundle a.ts -o out.js --define NOPE")).err).toContain("--define wants K=V");
    expect((await run("bundle a.ts -o out.js --sourcemap")).err).toContain("is not a flag this has");
  });

  it("names a missing entry without waking a 12 MB wasm for it", async () => {
    const r = await run("bundle nope.ts -o out.js");
    expect(r.code).toBe(1);
    expect(r.err).toContain("cannot find nope.ts");
  });

  it(
    "substitutes a --define, which is the one build-time knob it offers",
    async () => {
      await fs.writeFile("workspace/projects/site/src/app.ts", "console.log(__MODE__);\n");
      const r = await run('cd projects/site && bundle src/app.ts -o dist/app.js --define __MODE__="production"');
      expect(r.code).toBe(0);
      expect(await fs.readText("workspace/projects/site/dist/app.js")).toContain("production");
    },
    120_000,
  );

  it("is reachable as a module too, for anything that is not the shell", async () => {
    // The seam the shell passes through: a caller may hand over its own esbuild, and the module
    // must still refuse a path that leaves before it ever calls it.
    let asked = 0;
    await expect(
      bundleProject(fs, {
        entry: "../vault.json",
        outfile: "/out.js",
        load: async () => {
          asked += 1;
          throw new Error("should not be reached");
        },
      }),
    ).rejects.toThrow(/outside this agent's sandbox/);
    expect(asked).toBe(0);
  });
});
