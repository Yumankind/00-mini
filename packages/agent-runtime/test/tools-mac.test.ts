/**
 * `mac_run`, over a fake bridge: the order of the question and the run, and the shape of the answer.
 *
 * What is pinned here is what could rot quietly:
 *
 *   1. NOTHING RUNS BEFORE THE YES. `askApproval` is called first, with the facts that make the
 *      question answerable (the computer, the folder, the exact command), and `run` is reached only
 *      when it answered true. A no is an answer the agent reports, not something to route around.
 *   2. The RESULT reads like a terminal and carries the exit code, both streams and the seconds.
 *   3. A non-zero exit is the command's answer and IS an error: a failing build must not come back
 *      looking like a success with bad news in it.
 *   4. Both caps are said out loud: the Mac's (`truncated`) and this tool's own.
 *   5. THE PROMPT AGREES WITH THE TABLE: registered means the rules say the Mac is reachable, absent
 *      means they say which switch is off. That pairing is the A5 rule (`tools.ts`) applied here.
 */
import { describe, expect, it } from "vitest";
import {
  MAC_RUN_DECLINED,
  MAC_RUN_MAX_STREAM,
  MAC_RUN_NO_MAC,
  MAC_RUN_TOOL,
  buildFullRules,
  macRunTimeoutMs,
  macRunTool,
  type MacRunBridge,
  type MacRunRequest,
  type MacRunResult,
  type ToolContext,
} from "../src/index.js";
import { MemoryFs } from "./memory-fs.js";

const CTX: ToolContext = {
  fs: new MemoryFs(),
  sandbox: "workspace",
  signal: new AbortController().signal,
  emit: () => {},
};

interface Rig {
  call(args: Record<string, unknown>): Promise<{ output: string; isError?: boolean }>;
  asked: MacRunRequest[];
  ran: { command: string; cwd?: string; timeoutMs?: number }[];
  events: { type: string; exitCode?: number }[];
}

function rig(
  opts: {
    answer?: boolean;
    mac?: string | null;
    result?: Partial<MacRunResult>;
    fail?: string;
  } = {},
): Rig {
  const asked: MacRunRequest[] = [];
  const ran: { command: string; cwd?: string; timeoutMs?: number }[] = [];
  const events: { type: string; exitCode?: number }[] = [];
  const bridge: MacRunBridge = {
    mac: () => (opts.mac === undefined ? "sam-imac" : opts.mac),
    async askApproval(request) {
      asked.push(request);
      return opts.answer ?? true;
    },
    async run(input) {
      ran.push(input);
      if (opts.fail) throw new Error(opts.fail);
      return { exitCode: 0, stdout: "ok\n", stderr: "", durationMs: 1234, cwd: ".", ...opts.result };
    },
  };
  const tool = macRunTool(bridge);
  return {
    asked,
    ran,
    events,
    call: (args) =>
      tool.run(args, { ...CTX, emit: (event) => events.push(event as { type: string; exitCode?: number }) }) as Promise<{
        output: string;
        isError?: boolean;
      }>,
  };
}

describe("mac_run", () => {
  it("is declared with the name and the arguments the Mac door takes", () => {
    const tool = macRunTool(rigBridge());
    expect(tool.schema.name).toBe(MAC_RUN_TOOL);
    expect(tool.schema.parameters.required).toEqual(["command"]);
    expect(Object.keys(tool.schema.parameters.properties ?? {}).sort()).toEqual(["command", "cwd", "timeout"]);
    // The tool holds its own approval, so the loop must not raise a second dialog from the raw
    // arguments: that is what `safe` means here, and the header of tools-mac.ts says why.
    expect(tool.tier).toBe("safe");
    expect(tool.schema.description).toContain("CONFIRMS EVERY CALL");
  });

  it("asks the person BEFORE anything runs, with the computer, the folder and the exact command", async () => {
    const r = rig();
    const res = await r.call({ command: "npm test", cwd: "projects/site" });
    expect(r.asked).toEqual([
      { mac: "sam-imac", cwd: "projects/site", command: "npm test", timeoutMs: 120_000 },
    ]);
    expect(r.ran).toEqual([{ command: "npm test", cwd: "projects/site", timeoutMs: 120_000 }]);
    expect(res.isError).toBeFalsy();
    expect(res.output).toContain("$ npm test");
    expect(res.output).toContain("on sam-imac");
    expect(res.output).toContain("1.2s");
    expect(res.output).toContain("stdout:\nok");
    expect(res.output).toContain("stderr: (empty)");
    expect(res.output).toContain("exit 0");
    // The transcript's own record of a command, and only after the yes.
    expect(r.events.map((e) => e.type)).toEqual(["command_started", "command_completed"]);
  });

  it("runs nothing at all when they say no, and says so in one word", async () => {
    const r = rig({ answer: false });
    const res = await r.call({ command: "rm -rf build" });
    expect(r.asked).toHaveLength(1);
    expect(r.ran).toEqual([]);
    expect(res.isError).toBe(true);
    expect(res.output).toContain(MAC_RUN_DECLINED);
    expect(res.output).toContain("sam-imac");
    expect(r.events).toEqual([]); // nothing started, so nothing is reported as having started
  });

  it("does not ask at all when there is no Mac, or no command", async () => {
    const gone = rig({ mac: null });
    const res = await gone.call({ command: "ls" });
    expect(res.output).toBe(MAC_RUN_NO_MAC);
    expect(res.isError).toBe(true);
    expect(gone.asked).toEqual([]);

    const empty = rig();
    const nothing = await empty.call({ command: "   " });
    expect(nothing.isError).toBe(true);
    expect(empty.asked).toEqual([]);
  });

  it("reports a non-zero exit as the command's answer, and an error", async () => {
    const r = rig({ result: { exitCode: 1, stdout: "", stderr: "2 tests failed\n", durationMs: 8_000 } });
    const res = await r.call({ command: "npm test" });
    expect(res.isError).toBe(true);
    expect(res.output).toContain("2 tests failed");
    expect(res.output).toContain("exit 1");
    expect(r.events.at(-1)).toEqual({ type: "command_completed", command: "npm test", exitCode: 1 });
  });

  it("says when the Mac stopped it, and how long it had", async () => {
    const r = rig({ result: { exitCode: 124, timedOut: true, stdout: "half a build\n", durationMs: 120_000 } });
    const res = await r.call({ command: "npm run build" });
    expect(res.isError).toBe(true);
    expect(res.output).toContain("the Mac stopped it at 120s");
    expect(res.output).toContain("half done");
  });

  it("cuts a long stream and says which side cut it", async () => {
    const mine = rig({ result: { stdout: "x".repeat(MAC_RUN_MAX_STREAM + 500) } });
    const cut = await mine.call({ command: "cat big.log" });
    expect(cut.output).toContain("stdout (cut");
    expect(cut.output.length).toBeLessThan(MAC_RUN_MAX_STREAM + 500);

    const theirs = rig({ result: { stdout: "a bit\n", truncated: { stdout: true } } });
    const said = await theirs.call({ command: "cat big.log" });
    expect(said.output).toContain("stdout (cut");
  });

  it("passes a refusal from the Mac back in the Mac's own words", async () => {
    const r = rig({ fail: 'this connection does not hold the "terminal" grant' });
    const res = await r.call({ command: "ls" });
    expect(res.isError).toBe(true);
    expect(res.output).toContain('does not hold the "terminal" grant');
    expect(r.events.at(-1)).toMatchObject({ type: "command_completed", exitCode: -1 });
  });

  it("speaks seconds to the model and milliseconds to the wire, clamped both ways", async () => {
    expect(macRunTimeoutMs(undefined)).toBe(120_000);
    expect(macRunTimeoutMs(30)).toBe(30_000);
    expect(macRunTimeoutMs(0)).toBe(1_000);
    expect(macRunTimeoutMs(-9)).toBe(1_000);
    expect(macRunTimeoutMs(99_999)).toBe(600_000);
    expect(macRunTimeoutMs("30")).toBe(120_000);
    const r = rig();
    await r.call({ command: "sleep 5", timeout: 300 });
    expect(r.ran[0]!.timeoutMs).toBe(300_000);
    expect(r.asked[0]!.timeoutMs).toBe(300_000);
  });

  it("makes the rules say the Mac is reachable when the tool is there, and which switch is off when it is not", () => {
    const withTool = buildFullRules({ shell: "browser", toolNames: ["bash", MAC_RUN_TOOL] });
    expect(withTool).toContain("`mac_run` runs ONE command");
    expect(withTool).toContain("CONFIRM");
    expect(withTool).not.toContain("There is no `mac_run` here");

    const without = buildFullRules({ shell: "browser", toolNames: ["bash"] });
    expect(without).toContain("There is no `mac_run` here");
    expect(without).toContain("00d companion terminal");
    expect(without).not.toContain("`mac_run` runs ONE command");

    // The trimmed prompt keeps the rule and drops the explanation: the smallest hosts pay nothing.
    const trimmed = buildFullRules({ shell: "browser", toolNames: ["bash"], shellExamples: false });
    expect(trimmed).not.toContain("There is no `mac_run` here");
  });
});

/** A bridge that answers nothing in particular: for the declaration test, which runs nothing. */
function rigBridge(): MacRunBridge {
  return {
    mac: () => "sam-imac",
    askApproval: async () => false,
    run: async () => ({ exitCode: 0, stdout: "", stderr: "", durationMs: 0 }),
  };
}
