/**
 * `exportSessionBundle` and `mergeSessionResult` on their own (the round trip through the engine's
 * real replica is `apps/00d/test/browser-session-bundle.test.ts`). Pinned here: what a tab refuses to
 * send, the brain re-point, the baseline's shape, the refusals of a merge, and the sidecar and
 * timeline rules, with a result built by hand the way the engine lays one out.
 */
import { describe, expect, it } from "vitest";
import {
  MemoryFs,
  cloudSibling,
  encryptBundle,
  exportSessionBundle,
  gunzip,
  gzip,
  decryptBundle,
  mergeSessionResult,
  readTar,
  tarPack,
  utf8,
  type TarEntry,
} from "../src/index.js";

const SECRET = "lease_token_for_tests";
const ID = "ia-1-owl";

async function agent(extra: Record<string, string> = {}): Promise<MemoryFs> {
  const fs = new MemoryFs();
  await fs.writeFile("profile.json", JSON.stringify({ id: ID, engine: "pi", model: { provider: "webllm", model: "llama" } }));
  await fs.writeFile("workspace/SOUL.md", "soul\n");
  await fs.writeFile("workspace/memory/a.md", "a\n");
  for (const [path, text] of Object.entries(extra)) await fs.writeFile(path, text);
  return fs;
}

async function entriesOf(bytes: Uint8Array): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const e of readTar(await gunzip(await decryptBundle(bytes, SECRET)))) {
    if (e.kind === "file") out.set(e.path, new TextDecoder().decode(e.data));
  }
  return out;
}

/** A result the way the engine lays one out (burst-bundle.ts, forResult). */
async function result(files: Record<string, string>, manifest: Record<string, unknown> = {}): Promise<Uint8Array> {
  const entries: TarEntry[] = [
    {
      path: "./burst.json",
      kind: "file",
      data: utf8.encode(JSON.stringify({ version: 2, agentId: ID, mode: "session", createdAt: "x", carriesHome: true, ...manifest })),
      mtime: 0,
    },
    ...Object.entries(files).map(([path, text]) => ({ path: `./${path}`, kind: "file" as const, data: utf8.encode(text), mtime: 0 })),
  ];
  return encryptBundle(await gzip(tarPack(entries)), SECRET);
}

describe("exportSessionBundle", () => {
  it("writes the engine's session layout, with the brain re-pointed when asked", async () => {
    const fs = await agent({ "workspace/projects/p/x.txt": "x", "workspace/files/secret.txt": "stays" });
    const { bytes, manifest } = await exportSessionBundle(fs, {
      secret: SECRET,
      paths: ["projects/p"],
      brain: { provider: "cloud-credits", model: "anthropic/claude-haiku-4.5" },
      createdAt: new Date("2026-09-23T00:00:00Z"),
    });
    const got = await entriesOf(bytes);
    expect([...got.keys()].sort()).toEqual(["burst.json", "fs/projects/p/x.txt", "profile.json", "workspace/SOUL.md", "workspace/memory/a.md"]);
    expect(JSON.parse(got.get("profile.json")!).model).toEqual({ provider: "cloud-credits", model: "anthropic/claude-haiku-4.5" });
    expect(manifest).toMatchObject({ version: 2, mode: "session", host: "browser", gitRepos: [], createdAt: "2026-09-23T00:00:00.000Z" });
    expect(Object.keys(manifest.baseline!.files).sort()).toEqual(["SOUL.md", "memory/a.md", "projects/p/x.txt"]);
    expect(manifest.baseline!.files["SOUL.md"]).toMatch(/^[0-9a-f]{64}$/);
  });

  it("leaves the tab's own profile untouched", async () => {
    const fs = await agent();
    await exportSessionBundle(fs, { secret: SECRET, brain: { provider: "cloud-credits", model: "m" } });
    expect(JSON.parse(await fs.readText("profile.json")).model.provider).toBe("webllm");
  });

  it("refuses a git repository by name, and a path that climbs out", async () => {
    const fs = await agent({ "workspace/projects/repo/.git/HEAD": "ref: refs/heads/main\n", "workspace/projects/repo/a": "a" });
    await expect(exportSessionBundle(fs, { secret: SECRET, paths: ["projects/repo"] })).rejects.toMatchObject({ code: "session_git_unsupported" });
    await expect(exportSessionBundle(fs, { secret: SECRET, paths: ["../x"] })).rejects.toMatchObject({ code: "unsafe_bundle_path" });
    await expect(exportSessionBundle(fs, { secret: SECRET, paths: ["projects/none"] })).rejects.toMatchObject({ code: "session_path_missing" });
  });
});

describe("mergeSessionResult", () => {
  it("refuses a result for another agent, or one that is not a session", async () => {
    const fs = await agent();
    await expect(mergeSessionResult(fs, await result({}, { agentId: "someone-else" }), { secret: SECRET })).rejects.toMatchObject({
      code: "bundle_agent_mismatch",
    });
    await expect(mergeSessionResult(fs, await result({}, { mode: "full" }), { secret: SECRET })).rejects.toMatchObject({
      code: "bundle_mode_unsupported",
    });
    await expect(mergeSessionResult(fs, await result({}), { secret: "wrong" })).rejects.toMatchObject({ code: "bundle_decrypt_failed" });
  });

  it("unites sidecars by key with the local value winning, and reports the disagreement", async () => {
    const fs = await agent({ "session-titles.json": JSON.stringify({ s1: "Home title" }) });
    const report = await mergeSessionResult(
      fs,
      await result({ "home/sidecars/session-titles.json": JSON.stringify({ s1: "Cloud title", s2: "New" }) }),
      { secret: SECRET },
    );
    expect(JSON.parse(await fs.readText("session-titles.json"))).toEqual({ s1: "Home title", s2: "New" });
    expect(report.conflicts).toEqual([expect.objectContaining({ path: "session-titles.json", kind: "sidecar" })]);
  });

  it("unites the timeline by id, stamping only cloud-born events", async () => {
    const fs = await agent({ "timeline/2026-09-23.jsonl": '{"id":"e1","ts":1}\n' });
    await mergeSessionResult(
      fs,
      await result(
        { "home/timeline/2026-09-23.jsonl": '{"id":"e1","ts":1}\n{"id":"e0","ts":0}\n{"id":"c1","ts":2}\n' },
        { baseline: { files: {}, sessions: [], timelineIds: ["e1", "e0"] } },
      ),
      { secret: SECRET },
    );
    const lines = (await fs.readText("timeline/2026-09-23.jsonl")).trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.map((l: { id: string }) => l.id)).toEqual(["e0", "e1", "c1"]);
    expect(lines.find((l: { id: string }) => l.id === "c1").cloud).toBe(true);
    expect(lines.find((l: { id: string }) => l.id === "e0").cloud).toBeUndefined();
  });

  it("with no baseline, never overwrites a file that differs", async () => {
    const fs = await agent({ "workspace/files/n.md": "home\n" });
    const report = await mergeSessionResult(fs, await result({ "workspace/files/n.md": "cloud\n" }), { secret: SECRET, now: new Date(2026, 0, 2, 3, 4) });
    expect(await fs.readText("workspace/files/n.md")).toBe("home\n");
    expect(await fs.readText("workspace/files/n.cloud-202601020304.md")).toBe("cloud\n");
    expect(report.conflicts[0]!.detail).toContain("no baseline");
  });

  it("says a git repository came back rather than dropping it, and counts secrets it leaves in the cloud", async () => {
    const fs = await agent();
    const report = await mergeSessionResult(
      fs,
      await result({ "agent-secrets.json": JSON.stringify({ A: "1", B: "2" }) }, { gitRepos: [{ path: "projects/r", headRef: "main" }] }),
      { secret: SECRET },
    );
    expect(report.conflicts).toEqual([expect.objectContaining({ path: "projects/r", kind: "git" })]);
    expect(report.secretsLeftInCloud).toBe(2);
  });
});

describe("cloudSibling", () => {
  it("is the engine's spelling", () => {
    expect(cloudSibling("notes/foo.md", "202609231200")).toBe("notes/foo.cloud-202609231200.md");
    expect(cloudSibling("Makefile", "1")).toBe("Makefile.cloud-1");
    expect(cloudSibling(".env", "1")).toBe(".env.cloud-1");
  });
});

describe("a session round trip inside the browser (every merge rule)", () => {
  it("exports with a baseline, and merges a result by the engine's rules", async () => {
    const fs = await agent({
      "workspace/MEMORY.md": "- [a](memory/a.md)\n",
      "workspace/memory/b.md": "b\n",
      "workspace/skills/greet/SKILL.md": "say hi\n",
      "workspace/skills/greet/node_modules/x.js": "junk\n",
      "workspace/projects/p/keep.md": "home-only edit coming\n",
      "workspace/projects/p/cloud-edits.md": "v1\n",
      "sessions/2026-09-23T10-00-00-000Z_home.jsonl": '{"type":"session"}\n',
      "timeline/2026-09-23.jsonl": '{"id":"e1","ts":"2026-09-23T10:00:00Z"}\nnot json\n',
      "session-folders.json": JSON.stringify({ s1: "home" }),
    });
    const { manifest } = await exportSessionBundle(fs, { secret: SECRET, paths: ["projects/p"] });
    // Ignored files do not travel and do not enter the baseline.
    expect(Object.keys(manifest.baseline!.files)).not.toContain("skills/greet/node_modules/x.js");
    expect(manifest.baseline!.sessions).toEqual(["2026-09-23T10-00-00-000Z_home.jsonl"]);
    expect(manifest.baseline!.timelineIds).toEqual(["e1"]);

    // Meanwhile at home: keep.md is edited here only.
    await fs.writeFile("workspace/projects/p/keep.md", "edited at home\n");

    const report = await mergeSessionResult(
      fs,
      await result(
        {
          "workspace/MEMORY.md": "- [a](memory/a.md)\n- [c](memory/c.md)\n\n",
          "workspace/SOUL.md": "rewritten by the cloud\n",
          "workspace/memory/b.md": "b, improved in the cloud\n",
          "workspace/memory/c.md": "c\n",
          "fs/projects/p/keep.md": "home-only edit coming\n",
          "fs/projects/p/cloud-edits.md": "v2\n",
          "home/sessions/2026-09-23T11-00-00-000Z_cloud.jsonl": '{"type":"session","cloud":1}\n',
          "home/sessions/2026-09-23T10-00-00-000Z_home.jsonl": '{"overwritten":true}\n',
          "home/sessions/notes.txt": "not a session",
          "home/timeline/2026-09-23.jsonl": '{"id":"e1","ts":"2026-09-23T10:00:00Z"}\n{"id":"c9","ts":"2026-09-23T11:00:00Z"}\n',
          "home/timeline/2026-09-24.jsonl": '{"id":"c10","ts":"2026-09-24T01:00:00Z"}\ntorn\n',
          "home/sidecars/session-folders.json": JSON.stringify({ s1: "home", s2: "cloud" }),
          "./._junk": "appledouble",
        },
        { baseline: manifest.baseline },
      ),
      { secret: SECRET, now: new Date(2026, 8, 23, 12, 0) },
    );

    // 1. Sessions: the cloud's arrives and is marked; the home one is never overwritten.
    expect(await fs.readText("sessions/2026-09-23T11-00-00-000Z_cloud.jsonl")).toContain("cloud");
    expect(await fs.readText("sessions/2026-09-23T10-00-00-000Z_home.jsonl")).toBe('{"type":"session"}\n');
    expect(JSON.parse(await fs.readText("cloud-sessions.json"))).toEqual({ "2026-09-23T11-00-00-000Z_cloud": true });
    // 2. Timeline: united by id, re-sorted, torn lines kept at the end, a new day landed whole.
    const day = (await fs.readText("timeline/2026-09-23.jsonl")).trim().split("\n");
    expect(day[0]).toContain('"e1"');
    expect(day[1]).toContain('"c9"');
    expect(day[2]).toBe("not json");
    expect(await fs.readText("timeline/2026-09-24.jsonl")).toContain('"cloud":true');
    // 3. Sidecars: key-union, nothing disagreed.
    expect(JSON.parse(await fs.readText("session-folders.json"))).toEqual({ s1: "home", s2: "cloud" });
    // 4. MEMORY.md: appended, blank lines ignored.
    expect(await fs.readText("workspace/MEMORY.md")).toBe("- [a](memory/a.md)\n- [c](memory/c.md)\n");
    // 5. Identity at the root stays local, in silence.
    expect(await fs.readText("workspace/SOUL.md")).toBe("soul\n");
    // 6. The baseline rule: untouched at home → the cloud wins; new → lands; both edited → beside.
    expect(await fs.readText("workspace/memory/b.md")).toBe("b, improved in the cloud\n");
    expect(await fs.readText("workspace/memory/c.md")).toBe("c\n");
    expect(await fs.readText("workspace/projects/p/cloud-edits.md")).toBe("v2\n");
    expect(await fs.readText("workspace/projects/p/keep.md")).toBe("edited at home\n");
    // The ENGINE's rule, kept as it is: the local side moved, so the cloud's copy (unchanged, as it
    // happens) is parked beside it rather than judged. Noisy, never lossy (burst-merge.ts).
    expect(report.conflicts.map((c) => c.path)).toEqual(["projects/p/keep.md"]);
    expect(await fs.readText("workspace/projects/p/keep.cloud-202609231200.md")).toBe("home-only edit coming\n");
    expect(report.applied).toEqual(
      expect.arrayContaining([
        "1 cloud session",
        "3 new timeline events", // c9, and the new day whole: c10 and its torn line, kept
        "session-folders.json: 1 new entry",
        "MEMORY.md: 1 line appended",
        "memory/b.md updated from the cloud",
        "memory/c.md added",
      ]),
    );
  });

  it("parks the cloud's copy beside a file both sides edited, and adds a missing MEMORY.md", async () => {
    const fs = await agent({ "workspace/files/n.md": "v1\n" });
    const { manifest } = await exportSessionBundle(fs, { secret: SECRET });
    await fs.writeFile("workspace/files/n.md", "home v2\n");
    const report = await mergeSessionResult(
      fs,
      await result(
        { "workspace/files/n.md": "cloud v2\n", "workspace/MEMORY.md": "- first\n" },
        { baseline: { ...manifest.baseline!, files: { ...manifest.baseline!.files, "files/n.md": "0".repeat(64) } } },
      ),
      { secret: SECRET, now: new Date(2026, 8, 23, 12, 0) },
    );
    expect(await fs.readText("workspace/files/n.md")).toBe("home v2\n");
    expect(await fs.readText("workspace/files/n.cloud-202609231200.md")).toBe("cloud v2\n");
    expect(report.conflicts[0]!.detail).toContain("both sides edited it");
    expect(await fs.readText("workspace/MEMORY.md")).toBe("- first\n");
    expect(report.applied).toContain("MEMORY.md added");
  });

  it("refuses a result with no manifest, an unreadable one, or a path that climbs out", async () => {
    const fs = await agent();
    const noManifest = await encryptBundle(await gzip(tarPack([{ path: "x", kind: "file", data: utf8.encode("x"), mtime: 0 }])), SECRET);
    await expect(mergeSessionResult(fs, noManifest, { secret: SECRET })).rejects.toMatchObject({ code: "bundle_manifest_missing" });
    const badJson = await encryptBundle(await gzip(tarPack([{ path: "burst.json", kind: "file", data: utf8.encode("{"), mtime: 0 }])), SECRET);
    await expect(mergeSessionResult(fs, badJson, { secret: SECRET })).rejects.toMatchObject({ code: "bundle_manifest_unreadable" });
    await expect(
      mergeSessionResult(fs, await result({}, { baseline: { files: { "../etc": "x" }, sessions: [], timelineIds: [] } }), { secret: SECRET }),
    ).rejects.toMatchObject({ code: "unsafe_bundle_path" });
  });

  it("refuses to export an agent with no profile id", async () => {
    const fs = new MemoryFs();
    await expect(exportSessionBundle(fs, { secret: SECRET })).rejects.toMatchObject({ code: "agent_id_unknown" });
    await fs.writeFile("profile.json", JSON.stringify({ name: "no id" }));
    await expect(exportSessionBundle(fs, { secret: SECRET })).rejects.toMatchObject({ code: "agent_id_unknown" });
  });
});
