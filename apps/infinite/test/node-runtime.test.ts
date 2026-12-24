/**
 * The Worker half on its own: the pieces `serveNodeProcess` wires, tested where they are decided.
 *
 * The end-to-end road (a script, a require, a port) is test/js-runner.test.ts and
 * test/sync-fs.test.ts, which run this same module through the real process wire. What is here is
 * the four decisions that have a branch in them and would otherwise only be exercised by accident:
 * which synchronous filesystem the loader gets, what a `#!` line does to the CommonJS wrapper, what
 * `node -e`'s file is, and which hosts the outbound door opens for.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MemoryFs } from "@00/agent-fs";
import { NodeFsBackend, snapshotLoaderFs } from "@00/agent-node";
import { evalOverlay, guardedNetwork, remoteAgentFs, shebangSafe } from "../src/power/node-runtime-worker.js";
import { answerFs } from "../src/power/js-runner.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** The two halves of the RPC, joined without a worker: the Worker's `op` straight into the page's. */
function joined(fs: MemoryFs, cwd = "/projects/site"): (op: string, args: Record<string, unknown>, data?: Uint8Array | null) => Promise<{ value?: unknown; data?: Uint8Array }> {
  return async (op, args, data) => {
    let reply: Record<string, unknown> = {};
    await answerFs(fs, cwd, { id: 1, op, args, data }, (message) => (reply = message as Record<string, unknown>));
    if (!reply.ok) {
      const err = new Error(String(reply.error)) as Error & { code?: string };
      err.code = reply.code as string | undefined;
      throw err;
    }
    return { value: reply.value, data: reply.data as Uint8Array | undefined };
  };
}

describe("the filesystem the Worker sees", () => {
  it("is an AgentFs whose every call is the page doing the work", async () => {
    const fs = new MemoryFs();
    await fs.mkdir("workspace/projects/site/lib");
    await fs.writeFile("workspace/projects/site/lib/a.js", "module.exports = 1;");
    const remote = remoteAgentFs(joined(fs));

    expect(await remote.stat("projects/site/lib/a.js")).toMatchObject({ kind: "file" });
    expect(await remote.stat("projects/site/nope.js")).toBeNull();
    expect(await remote.readText("projects/site/lib/a.js")).toBe("module.exports = 1;");
    expect((await remote.readdir("projects/site/lib")).map((e) => e.name)).toEqual(["a.js"]);

    await remote.writeFile("projects/site/made.txt", "by the worker");
    expect(await fs.readText("workspace/projects/site/made.txt")).toBe("by the worker");
    await remote.mkdir("projects/site/sub/deeper");
    expect(await fs.stat("workspace/projects/site/sub/deeper")).not.toBeNull();
    await remote.rename("projects/site/made.txt", "projects/site/moved.txt");
    expect(await fs.stat("workspace/projects/site/made.txt")).toBeNull();
    await remote.remove("projects/site/moved.txt");
    expect(await fs.stat("workspace/projects/site/moved.txt")).toBeNull();

    const walked: string[] = [];
    for await (const entry of remote.walk("/projects/site/lib")) walked.push(entry.path);
    expect(walked).toEqual(["projects/site/lib/a.js"]);
  });

  it("goes through a NodeFsBackend on both sides, so the sandbox is enforced where the files are", async () => {
    const fs = new MemoryFs();
    await fs.writeFile("vault.json", '{"secret":true}');
    await fs.mkdir("workspace/projects/site");
    const backend = new NodeFsBackend({ fs: remoteAgentFs(joined(fs)), root: "", cwd: () => "/projects/site" });
    // The climb collapses at the workspace root — twice, once at each end.
    await expect(backend.readFile("../../../vault.json")).rejects.toThrow(/ENOENT/);
    await backend.writeFile("./here.txt", "safe");
    expect(await fs.readText("workspace/projects/site/here.txt")).toBe("safe");
    expect(backend.absolute("./here.txt")).toBe("/projects/site/here.txt");
    expect(backend.hasSync).toBe(false);
  });
});

describe("the loader's synchronous view", () => {
  it("drops a shebang, because a function body has no hashbang grammar", () => {
    const base = snapshotLoaderFs({
      "/bin/tool": encoder.encode("#!/usr/bin/env node\nmodule.exports = 'ran';\n"),
      "/plain.js": encoder.encode("module.exports = 1;\n"),
      "/only-shebang": encoder.encode("#!/usr/bin/env node"),
    });
    const safe = shebangSafe(base);
    expect(decoder.decode(safe.readFileSync("/bin/tool"))).toBe("\nmodule.exports = 'ran';\n");
    expect(decoder.decode(safe.readFileSync("/plain.js"))).toBe("module.exports = 1;\n");
    expect(decoder.decode(safe.readFileSync("/only-shebang"))).toBe("");
    expect(safe.statSync("/plain.js")?.isFile()).toBe(true);
    expect(safe.statSync("/nope")).toBeNull();
  });

  it("gives `node -e` a file to be, and leaves every other path to the real one", () => {
    const base = snapshotLoaderFs({ "/app.js": encoder.encode("module.exports = 'file';") });
    const overlaid = evalOverlay(base, "/[eval]", "console.log(1)");
    expect(decoder.decode(overlaid.readFileSync("/[eval]"))).toBe("console.log(1)");
    expect(overlaid.statSync("/[eval]")).toMatchObject({ isFile: expect.any(Function) });
    expect(overlaid.statSync("/[eval]")?.isFile()).toBe(true);
    expect(overlaid.statSync("/[eval]")?.isDirectory()).toBe(false);
    expect(decoder.decode(overlaid.readFileSync("/app.js"))).toBe("module.exports = 'file';");
    expect(overlaid.statSync("/nope")).toBeNull();
  });
});

describe("the outbound door", () => {
  it("opens for a host on the list and names the one that is not", async () => {
    const asked: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      asked.push(String(input));
      return new Response("ok");
    }) as typeof globalThis.fetch;
    try {
      const open = guardedNetwork({ allow: ["example.com"] });
      expect(await (await open.fetch("https://api.example.com/x")).text()).toBe("ok");
      expect(asked).toEqual(["https://api.example.com/x"]);

      await expect(open.fetch("https://elsewhere.test/x")).rejects.toThrow(/elsewhere.test is not on this agent's network allow list/);
      // Nothing was sent: the refusal is before the fetch, not after it.
      expect(asked).toHaveLength(1);
    } finally {
      globalThis.fetch = original;
    }
  });

  /**
   * The split the two tools enforce would mean nothing if the way round it were `bash` and four
   * lines of JavaScript — and it became worth saying out loud the day one press of "always allow"
   * started growing the reading list (2026-09-18).
   */
  it("asks the SENDING list for anything that is not a read, whatever the reading list says", async () => {
    const asked: { url: string; method?: string }[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      asked.push({ url: String(input), method: init?.method });
      return new Response("ok");
    }) as typeof globalThis.fetch;
    try {
      const reader = guardedNetwork({ allow: ["example.com"] });
      // A GET and a HEAD are reads and go through on the reading list.
      expect(await (await reader.fetch("https://example.com/x")).text()).toBe("ok");
      await reader.fetch("https://example.com/x", { method: "head" });
      expect(asked.map((a) => a.method)).toEqual(["GET", "HEAD"]);

      // A POST to the very same host does not, because reading it was never permission to write.
      await expect(reader.fetch("https://example.com/x", { method: "POST" })).rejects.toThrow(
        /is not on this agent's network send list/,
      );
      await expect(reader.fetch("https://example.com/x", { method: "DELETE" })).rejects.toThrow(/send list/);
      expect(asked).toHaveLength(2);

      // And the sending list opens it — for the send, without opening anything for a read.
      const sender = guardedNetwork({ allow: [], allowPost: ["example.com"] });
      await sender.fetch("https://example.com/x", { method: "POST" });
      expect(asked.at(-1)).toEqual({ url: "https://example.com/x", method: "POST" });
      await expect(sender.fetch("https://example.com/x")).rejects.toThrow(/is not on this agent's network allow list/);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("denies everything when there is no list, and refuses the schemes that read this machine", async () => {
    const closed = guardedNetwork(null);
    await expect(closed.fetch("https://example.com")).rejects.toThrow(/not on this agent's network allow list/);
    await expect(closed.fetch("file:///etc/passwd")).rejects.toThrow(/only http and https leave this tab/);
    await expect(closed.fetch("/relative")).rejects.toThrow(/absolute http\(s\) URL/);
  });
});

/**
 * G1 OF THE QA PASS, pinned in the source because there is nowhere else to pin it.
 *
 * `node -e "console.log(1+1)"` answered `ReferenceError: process is not defined` and exited 1 under
 * `vite dev`, and printed `2` on the production build — the same code, two bundlers. The throw is on
 * the Worker's side, before a character of user code: `readable-stream`'s `util` polyfill reads
 * `process.env.NODE_DEBUG` in its own module body, the page's `src/shims.ts` is installed by main.ts
 * and a Worker is a different realm, and rollup happened to hoist the production bundle past it.
 *
 * ES modules evaluate their imports before their own body, depth-first in SOURCE ORDER, so the fix
 * only works from the FIRST import line of the Worker entry — a line inside a function, or one import
 * lower down, is a line that runs after the polyfill has already thrown. Nothing at runtime can
 * observe the ordering, so the source is what is checked, the way the service worker's markers are.
 */
describe("the Worker entry installs the shim before anything else evaluates", () => {
  const source = readFileSync(new URL("../src/power/node-runtime-worker.ts", import.meta.url), "utf8");

  it("imports src/shims.ts as its very first import", () => {
    const first = source.match(/^import\b.*$/m)?.[0];
    expect(first).toBe('import "../shims.js";');
  });

  it("and the shim it imports touches no `window` and no `document`", () => {
    // A Worker has neither; a shim that reached for one would throw where it was meant to help.
    const shim = readFileSync(new URL("../src/shims.ts", import.meta.url), "utf8");
    const code = shim.slice(shim.lastIndexOf("*/") + 2);
    expect(code).not.toMatch(/\bwindow\b/);
    expect(code).not.toMatch(/\bdocument\b/);
    expect(code).toContain("globalThis");
  });
});
