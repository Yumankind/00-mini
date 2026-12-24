/**
 * PUBLISH: the manifest, the signed PUT, the question the person is asked, and the two flags.
 *
 * Four things are worth more than the coverage here, and they are the four that would be found by a
 * customer rather than by a compiler:
 *
 *   1. WHAT TRAVELS. A hidden file, a folder named with a dot, a file whose extension the door will
 *      not take, every one of them is settled in this browser, before twenty megabytes go up to be
 *      refused. The caps are refused BY NAME and never trimmed.
 *   2. THE ORDER OF EVENTS. The person is asked BEFORE anything is sent, the question carries the
 *      file count and the real URL, and a "no" sends nothing at all.
 *   3. THE WIRE. A real `createRegistryClient` against a fetch that records: the method, the path,
 *      the four signed headers, and the body, including the fact that `contentType` is NOT in it
 *      (the worker checks a declared one against its own table and refuses a mismatch).
 *   4. THE TWINS. The slug grammar and the path rules exist in three places, this app, the site
 *      Worker and the registry worker, and a folder one side takes and another refuses is a publish
 *      that 404s for ever.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryFs } from "@00/agent-fs";
import { BuiltinShell, NO_PUBLISH_LINE, type PublishDoor } from "../src/power/shell.js";
import { createRegistryClient, type RegistryClient } from "../src/registry/client.js";
import {
  DEFAULT_EMBED_ORIGIN,
  NO_SITE_LINK_LINE,
  PUBLISH_SLUG_RE,
  buildSiteManifest,
  createPublisher,
  forgetPublishApprovals,
  pathProblem,
  publishedUrl,
  slugFor,
  slugProblem,
  type PublishConfirm,
} from "../src/registry/publish.js";
import { PUBLISH_SLUG_RE as SITE_SLUG_RE, checkPublishSegments } from "../../infinite-site/src/publish-site.js";
import { publishSiteTool } from "../src/runtime/publish-tool.js";

const REF = "ia_abcdef_abcdefghijkl";
const BASE = "https://api.example/infinite";

let fs: MemoryFs;

async function seed(): Promise<void> {
  fs = new MemoryFs();
  await fs.mkdir("workspace");
  await fs.mkdir("workspace/site");
  await fs.writeFile("workspace/site/index.html", "<h1>hello</h1>\n");
  await fs.writeFile("workspace/site/style.css", "body{color:red}\n");
  await fs.mkdir("workspace/site/assets");
  await fs.writeFile("workspace/site/assets/app-0123abcd.js", "console.log(1)\n");
  // Never published, at any depth: the workspace's own bookkeeping.
  await fs.writeFile("workspace/site/.env", "SECRET=1\n");
  await fs.mkdir("workspace/site/.git");
  await fs.writeFile("workspace/site/.git/config", "[core]\n");
  forgetPublishApprovals();
}

beforeEach(seed);

// ── 1. The manifest ─────────────────────────────────────────────────────────────────────────────

describe("what travels", () => {
  it("walks the folder, sorts it, and leaves every dotted path behind", async () => {
    const built = await buildSiteManifest(fs, "workspace/site");
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.files.map((f) => f.path)).toEqual(["assets/app-0123abcd.js", "index.html", "style.css"]);
    expect(built.bytes).toBe(15 + 16 + 15);
    // The bytes are the file's own, base64 of exactly what is on disk.
    const index = built.files.find((f) => f.path === "index.html")!;
    expect(Buffer.from(index.base64, "base64").toString()).toBe("<h1>hello</h1>\n");
    // The type is derived from the extension, the worker's own table, and the reason a `.js` file
    // is served as a script rather than as a download.
    expect(index.contentType).toBe("text/html; charset=utf-8");
  });

  it("refuses a hidden folder as the thing being published, rather than publishing it empty", async () => {
    const built = await buildSiteManifest(fs, "workspace/site/.git");
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.code).toBe("dot_folder");
    expect(built.message).toContain("hidden");
  });

  it("names a folder that is not there, and one with nothing in it", async () => {
    await fs.mkdir("workspace/empty");
    const missing = await buildSiteManifest(fs, "workspace/nope");
    expect(missing.ok === false && missing.code).toBe("not_a_folder");
    const empty = await buildSiteManifest(fs, "workspace/empty");
    expect(empty.ok === false && empty.code).toBe("empty");
  });

  it("refuses a file the door cannot serve BY NAME, instead of leaving it out in silence", async () => {
    await fs.writeFile("workspace/site/notes.psd", "binary-ish");
    const built = await buildSiteManifest(fs, "workspace/site");
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.code).toBe("bad_file");
    expect(built.message).toContain("notes.psd");
  });

  it("refuses over the two caps, with the number in the sentence", async () => {
    const many = await buildSiteManifest(fs, "workspace/site", { maxFiles: 2 });
    expect(many.ok === false && many.code).toBe("too_many");
    expect(many.ok === false && many.message).toContain("2 files");
    const big = await buildSiteManifest(fs, "workspace/site", { maxBytes: 8 });
    expect(big.ok === false && big.code).toBe("too_large");
  });

  it("names every path rule the worker enforces, so nothing travels to be refused", () => {
    expect(pathProblem("index.html")).toBeNull();
    expect(pathProblem("a/b/c/index.html")).toBeNull();
    expect(pathProblem("a b.html")).toContain("letters, digits");
    // `..` and a hidden file are the same rule, and the shape alone would allow both (a dot is a
    // legal character in a name), which is exactly the trap the worker names in its own header.
    expect(pathProblem("../escape.html")).toContain("starts with a dot");
    expect(pathProblem(".env")).toContain("starts with a dot");
    expect(pathProblem("a/b/c/d/e/f/g/h/i/j/k.html")).toContain("folders deep");
    expect(pathProblem(`${"x".repeat(260)}.html`)).toContain("255");
    expect(pathProblem("run.sh")).toContain("cannot be published");
  });
});

describe("the site's name", () => {
  it("is the folder's own, folded to the grammar", () => {
    expect(slugFor("workspace/projects/My Site")).toBe("my-site");
    expect(slugFor("workspace")).toBe("site");
    expect(slugFor("workspace/projects/___")).toBe("site");
  });

  it("says what is wrong with one a person typed", () => {
    expect(slugProblem("my-site")).toBeNull();
    expect(slugProblem("")).toContain("--as");
    expect(slugProblem("Not Ok")).toContain("lower case");
    expect(slugProblem("x".repeat(64))).toContain("63");
  });

  it("is the SAME grammar the site Worker serves, the twin that keeps a URL from 404ing", () => {
    expect(PUBLISH_SLUG_RE.source).toBe(SITE_SLUG_RE.source);
    // And the path rules are the same rules on both doors: what this refuses, that one refuses.
    for (const bad of ["../x.html", ".env", "a b.html", "a//b.html"]) {
      expect(pathProblem(bad)).not.toBeNull();
      expect(checkPublishSegments(bad).ok).toBe(false);
    }
  });

  it("is a URL with its trailing slash", () => {
    expect(publishedUrl("https://mini.0-0.chat/", REF, "site")).toBe(`https://mini.0-0.chat/p/${REF}/site/`);
  });
});

// ── 2 and 3. The question, then the wire ────────────────────────────────────────────────────────

interface Recorded {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
}

/** A client against a fetch that records, and a person who answers however the test says. */
function harness(opts: { answers?: (call: Recorded) => Response; say?: boolean | (() => boolean) } = {}): {
  calls: Recorded[];
  asked: { question: string; url: string; files: number; slug: string }[];
  publisher: ReturnType<typeof createPublisher>;
  client: RegistryClient;
} {
  const calls: Recorded[] = [];
  const fetchImpl = (async (input: unknown, init: RequestInit = {}) => {
    const call: Recorded = {
      url: String(input),
      method: init.method ?? "GET",
      headers: (init.headers ?? {}) as Record<string, string>,
      body: init.body as string | undefined,
    };
    calls.push(call);
    if (call.url.endsWith("/config")) return new Response(JSON.stringify({ embedOrigin: "https://mini.example" }), { status: 200 });
    return (
      opts.answers?.(call) ??
      new Response(JSON.stringify({ url: `https://mini.example/p/${REF}/site/`, slug: "site", files: 3, bytes: 46 }), { status: 200 })
    );
  }) as unknown as typeof fetch;
  const client = createRegistryClient({
    appId: "iaa_abc",
    ref: REF,
    sign: async (message) => `sig(${message.split("\n").join("|")})`,
    fetchImpl,
    base: BASE,
    now: () => 1_757_000_000_000,
    nonce: "nonce-fixed-1",
  });
  const asked: { question: string; url: string; files: number; slug: string }[] = [];
  const confirm: PublishConfirm = async (request) => {
    asked.push({ question: request.question, url: request.url, files: request.files, slug: request.slug });
    return typeof opts.say === "function" ? opts.say() : (opts.say ?? true);
  };
  return { calls, asked, client, publisher: createPublisher({ open: async () => ({ ref: REF, client }), confirm }) };
}

describe("the person is asked, and only then is anything sent", () => {
  it("asks with the file count and the real URL, and PUTs the manifest signed", async () => {
    const { publisher, asked, calls } = harness();
    const result = await publisher.publish({ fs, dir: "workspace/site" });

    expect(asked).toEqual([
      {
        question: `Publish 3 files from /site at https://mini.example/p/${REF}/site/?`,
        url: `https://mini.example/p/${REF}/site/`,
        files: 3,
        slug: "site",
      },
    ]);
    expect(result.ok).toBe(true);
    expect(result.url).toBe(`https://mini.example/p/${REF}/site/`);
    expect(result.message).toContain("published 3 files");
    expect(result.message).toContain("publish --remove site");

    // The config probe, then the PUT: in that order, because the question names the URL.
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.url).toBe(`${BASE}/apps/iaa_abc/publish/site`);
    expect(put.headers["X-Infinite-App"]).toBe("iaa_abc");
    // The signature covers the PATH AS SENT, base included, the worker rebuilds it the same way.
    expect(put.headers["X-Infinite-Signature"]).toContain("PUT|/infinite/apps/iaa_abc/publish/site|");
    const body = JSON.parse(put.body as string) as { files: { path: string; base64: string; contentType?: string }[] };
    expect(body.files.map((f) => f.path)).toEqual(["assets/app-0123abcd.js", "index.html", "style.css"]);
    // NOT SENT: the worker derives the type from the extension and refuses a declared one that does
    // not match its own spelling, so this app names none.
    expect(body.files.every((f) => f.contentType === undefined)).toBe(true);
  });

  it("sends nothing at all when the answer is no", async () => {
    const { publisher, calls } = harness({ say: false });
    const result = await publisher.publish({ fs, dir: "workspace/site" });
    expect(result.ok).toBe(false);
    expect(result.message).toBe("nothing was published.");
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("asks ONCE PER SITE NAME, and again for a name this tab has not seen", async () => {
    const { publisher, asked } = harness();
    await publisher.publish({ fs, dir: "workspace/site" });
    await publisher.publish({ fs, dir: "workspace/site" });
    expect(asked).toHaveLength(1);
    await publisher.publish({ fs, dir: "workspace/site", slug: "shop" });
    expect(asked.map((a) => a.slug)).toEqual(["site", "shop"]);
    // And the latch is this tab's memory only: forgetting it asks again.
    forgetPublishApprovals();
    await publisher.publish({ fs, dir: "workspace/site" });
    expect(asked).toHaveLength(3);
  });

  it("hands back the host's own refusal, a quota is its sentence, not an invented number", async () => {
    const { publisher } = harness({
      answers: (call) =>
        call.method === "PUT"
          ? new Response(
              JSON.stringify({ error: "This agent may keep 104857600 bytes published at once.", code: "quota_exceeded" }),
              { status: 413 },
            )
          : new Response("{}", { status: 200 }),
    });
    const result = await publisher.publish({ fs, dir: "workspace/site" });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("104857600 bytes");
    expect(result.message).toContain("quota_exceeded");
  });

  it("refuses before the walk when this agent has no site link", async () => {
    const publisher = createPublisher({ open: async () => null, confirm: async () => true });
    const result = await publisher.publish({ fs, dir: "workspace/site" });
    expect(result.ok).toBe(false);
    expect(result.message).toBe(NO_SITE_LINK_LINE);
    expect(result.message).toContain("#install");
    expect((await publisher.list()).message).toBe(NO_SITE_LINK_LINE);
  });

  it("falls back to the product origin when the host names none", async () => {
    const { publisher, asked } = harness({
      answers: (call) => (call.url.endsWith("/config") ? new Response("{}", { status: 200 }) : new Response("{}", { status: 200 })),
    });
    // `/config` is answered by the harness before `answers` runs, so this exercises the constant via
    // a client whose config probe is refused instead.
    const offline = createPublisher({
      open: async () => ({
        ref: REF,
        client: {
          ...publisher,
          embedOrigin: async () => ({ ok: false as const, code: "unreachable", message: "no", status: 0 }),
          putPublish: async () => ({ ok: true as const, value: { url: "", slug: "site", files: 3, bytes: 46 } }),
        } as unknown as RegistryClient,
      }),
      confirm: async (request) => {
        asked.push({ question: request.question, url: request.url, files: request.files, slug: request.slug });
        return true;
      },
    });
    const result = await offline.publish({ fs, dir: "workspace/site" });
    expect(result.url).toBe(`${DEFAULT_EMBED_ORIGIN}/p/${REF}/site/`);
  });
});

describe("the list and the removal", () => {
  it("draws a row per site, with the standing quota underneath", async () => {
    const { publisher } = harness({
      answers: (call) =>
        call.method === "GET"
          ? new Response(
              JSON.stringify({
                sites: [{ slug: "site", url: `https://mini.example/p/${REF}/site/`, files: 3, bytes: 2048, updatedAt: "2026-09-18T00:00:00.000Z" }],
                bytes: 2048,
                quotaBytes: 104857600,
              }),
              { status: 200 },
            )
          : new Response("{}", { status: 200 }),
    });
    const result = await publisher.list();
    expect(result.ok).toBe(true);
    expect(result.message).toContain("site");
    expect(result.message).toContain("3 files");
    expect(result.message).toContain(`https://mini.example/p/${REF}/site/`);
    expect(result.message).toContain("2.0 KB of 100.0 MB published.");
  });

  it("asks before taking a site down, and never remembers that answer", async () => {
    const { publisher, asked, calls } = harness({ answers: () => new Response(null, { status: 204 }) });
    const refused = await publisher.remove("site");
    expect(asked[0].question).toContain("Take down the site at");
    expect(refused.ok).toBe(true);
    expect(calls.some((c) => c.method === "DELETE")).toBe(true);
    await publisher.remove("site");
    expect(asked).toHaveLength(2);
  });

  it("treats a 404 from the delete as the state that was asked for", async () => {
    const { publisher } = harness({
      answers: (call) =>
        call.method === "DELETE" ? new Response(JSON.stringify({ error: "Not found" }), { status: 404 }) : new Response("{}", { status: 200 }),
    });
    expect((await publisher.remove("gone")).ok).toBe(true);
  });
});

// ── 4. The two surfaces: the builtin and the tool ───────────────────────────────────────────────

/** A door that records what it was handed, so the shell's own half can be asserted on its own. */
function fakeDoor(): { door: PublishDoor; seen: { call: string; dir?: string; slug?: string }[] } {
  const seen: { call: string; dir?: string; slug?: string }[] = [];
  return {
    seen,
    door: {
      publish: async (input) => {
        seen.push({ call: "publish", dir: input.dir, ...(input.slug ? { slug: input.slug } : {}) });
        return { ok: true, message: "published 3 files (46 B) as site", url: `https://mini.example/p/${REF}/site/` };
      },
      list: async () => {
        seen.push({ call: "list" });
        return { ok: true, message: "site   3 files" };
      },
      remove: async (slug) => {
        seen.push({ call: "remove", slug });
        return { ok: true, message: `${slug} is no longer published.` };
      },
    },
  };
}

describe("`publish` in the shell", () => {
  it("resolves the folder in the sandbox and prints what came back", async () => {
    const { door, seen } = fakeDoor();
    const shell = new BuiltinShell(fs, { publish: door });
    const result = await shell.exec("publish ./site --as shop", { cwd: "workspace" });
    expect(seen).toEqual([{ call: "publish", dir: "workspace/site", slug: "shop" }]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("published 3 files");
  });

  it("has the two flags, and refuses one without its argument", async () => {
    const { door, seen } = fakeDoor();
    const shell = new BuiltinShell(fs, { publish: door });
    expect((await shell.exec("publish --list", { cwd: "workspace" })).stdout).toContain("site");
    expect((await shell.exec("publish --remove shop", { cwd: "workspace" })).exitCode).toBe(0);
    expect(seen).toEqual([{ call: "list" }, { call: "remove", slug: "shop" }]);
    const bad = await shell.exec("publish --remove", { cwd: "workspace" });
    expect(bad.exitCode).toBe(2);
    expect(bad.stderr).toContain("--remove wants");
    const unknown = await shell.exec("publish --force", { cwd: "workspace" });
    expect(unknown.stderr).toContain("is not a flag this has");
  });

  it("stops at the workspace and at a path that is not a folder", async () => {
    const { door } = fakeDoor();
    const shell = new BuiltinShell(fs, { publish: door });
    expect((await shell.exec("publish ./site/index.html", { cwd: "workspace" })).stderr).toContain("not a folder here");
    expect((await shell.exec("publish ../..", { cwd: "workspace" })).exitCode).not.toBe(0);
  });

  it("says so by name in a build with no door, rather than answering 127", async () => {
    const shell = new BuiltinShell(fs);
    const result = await shell.exec("publish ./site", { cwd: "workspace" });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(NO_PUBLISH_LINE);
  });

  it("is in `help`, and `serve` now says what its own URL is not", async () => {
    const shell = new BuiltinShell(fs, { publish: fakeDoor().door });
    expect((await shell.exec("help", { cwd: "workspace" })).stdout).toContain("publish ./dir [--as name]");
    const served = await shell.exec("serve ./site", { cwd: "workspace" });
    expect(served.stdout).toContain("only while this tab is open");
    expect(served.stdout).toContain("lasting URL");
  });
});

describe("`publish_site`, the tool", () => {
  const ctx = (): Parameters<ReturnType<typeof publishSiteTool>["run"]>[1] =>
    ({ fs, sandbox: "workspace", signal: new AbortController().signal, emit: () => {} }) as never;

  it("publishes the folder the agent named, relative to its own workspace", async () => {
    const { door, seen } = fakeDoor();
    const tool = publishSiteTool(door);
    const result = await tool.run({ dir: "site", name: "shop" }, ctx());
    expect(seen).toEqual([{ call: "publish", dir: "workspace/site", slug: "shop" }]);
    expect(result.output).toContain(`https://mini.example/p/${REF}/site/`);
    expect(result.isError).toBeUndefined();
  });

  it("cannot be talked out of the sandbox, and says what it needs", async () => {
    const { door, seen } = fakeDoor();
    const tool = publishSiteTool(door);
    expect((await tool.run({ dir: "../../etc" }, ctx())).isError).toBe(true);
    expect((await tool.run({}, ctx())).isError).toBe(true);
    expect(seen).toEqual([]);
  });

  it("carries the refusal back as an error, not as a URL", async () => {
    const tool = publishSiteTool({
      publish: async () => ({ ok: false, message: NO_SITE_LINK_LINE }),
      list: async () => ({ ok: true, message: "" }),
      remove: async () => ({ ok: true, message: "" }),
    });
    const result = await tool.run({ dir: "site" }, ctx());
    expect(result.isError).toBe(true);
    expect(result.output).toBe(NO_SITE_LINK_LINE);
  });

  it("does not offer a way to take a site down, that is the operator's own hands", () => {
    expect(JSON.stringify(publishSiteTool(fakeDoor().door).schema)).not.toContain("remove");
  });
});
