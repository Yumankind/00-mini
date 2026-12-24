/**
 * The cloud-session tools over a fake bridge: nothing starts
 * without a yes, the task and the folders are what the person is asked about, a refusal from the
 * worker comes back in its own words, and the status tool only reads.
 */
import { describe, expect, it } from "vitest";
import { CLOUD_SESSION_TOOL_NAMES, cloudSessionTools, type CloudRunRequest, type CloudSessionsBridge, type ToolContext } from "../src/index.js";
import { MemoryFs } from "./memory-fs.js";

const CTX: ToolContext = { fs: new MemoryFs(), sandbox: "workspace", signal: new AbortController().signal, emit: () => {} };

function rig(opts: { yes?: boolean; fail?: string } = {}) {
  const asked: CloudRunRequest[] = [];
  const started: CloudRunRequest[] = [];
  const bridge: CloudSessionsBridge = {
    askStart: async (r) => (asked.push(r), opts.yes ?? true),
    start: async (r) => {
      if (opts.fail) throw new Error(opts.fail);
      started.push(r);
      return { leaseId: "L1" };
    },
    list: async () => [{ leaseId: "L1", prompt: "p", paths: [], since: "2026-09-23T00:00:00Z", status: "running" }],
  };
  const tools = cloudSessionTools(bridge);
  const run = (name: string, args: Record<string, unknown>) => tools.find((t) => t.schema.name === name)!.run(args, CTX);
  return { tools, run, asked, started };
}

describe("cloud_session_start", () => {
  it("asks with the task and the folders, and starts only on a yes", async () => {
    const r = rig();
    const out = JSON.parse((await r.run("cloud_session_start", { prompt: " build the site ", paths: ["/projects/site/", "", 3] })).output);
    expect(r.asked).toEqual([{ prompt: "build the site", paths: ["projects/site"] }]);
    expect(r.started).toHaveLength(1);
    expect(out).toMatchObject({ started: true, leaseId: "L1" });
  });

  it("starts nothing on a no", async () => {
    const r = rig({ yes: false });
    expect(JSON.parse((await r.run("cloud_session_start", { prompt: "x" })).output)).toEqual({ started: false, reason: "declined" });
    expect(r.started).toEqual([]);
  });

  it("refuses an empty task before asking", async () => {
    const r = rig();
    expect(JSON.parse((await r.run("cloud_session_start", {})).output).started).toBe(false);
    expect(r.asked).toEqual([]);
  });

  it("gives the worker's refusal back word for word", async () => {
    const r = rig({ fail: "No cloud plan — cloud agents need a subscription (or your free trial hour)." });
    expect(await r.run("cloud_session_start", { prompt: "x" })).toEqual({
      output: "No cloud plan — cloud agents need a subscription (or your free trial hour).",
      isError: true,
    });
  });
});

describe("cloud_session_status", () => {
  it("reads the runs", async () => {
    expect(JSON.parse((await rig().run("cloud_session_status", {})).output)).toEqual([
      { leaseId: "L1", prompt: "p", paths: [], since: "2026-09-23T00:00:00Z", status: "running" },
    ]);
  });

  it("names the pair, both safe-tier (the start asks by itself)", () => {
    const { tools } = rig();
    expect(tools.map((t) => t.schema.name)).toEqual([...CLOUD_SESSION_TOOL_NAMES]);
    for (const t of tools) expect(t.tier).toBe("safe");
  });
});
