/**
 * THE TERMINAL'S LINE KEEPS THE CURSOR (24 December 2026: after every command a person had to click the
 * line again, and Ctrl+C never reached a running one). The line was `disabled` while a command ran, and
 * a browser takes the cursor off a disabled field and sends it no key.
 *
 * Here: the line is never disabled, one command runs at a time, and what is typed meanwhile is kept.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSSRApp, shallowRef } from "vue";
import { renderToString } from "vue/server-renderer";

interface Run {
  command: string;
  signal: AbortSignal;
  end(result?: { stdout?: string; exitCode?: number }): void;
}
const runs: Run[] = [];

vi.mock("../src/state/agent.js", () => ({
  agent: shallowRef({
    fs: {},
    settings: () => ({}),
    profile: { id: "ia_test", displayName: "Zero" },
    runtime: { on: () => () => undefined },
  }),
}));
vi.mock("../src/state/files.js", () => ({ refreshFiles: async () => undefined }));
vi.mock("../src/power/shell.js", async (original) => ({
  ...(await original<object>()),
  BuiltinShell: class {
    label = "browser shell";
    cwd = "/";
    exec(command: string, opts: { signal: AbortSignal }) {
      return new Promise((resolve) => {
        runs.push({ command, signal: opts.signal, end: (r) => resolve({ stdout: "", stderr: "", exitCode: 0, ...r }) });
      });
    }
  },
}));

const { abortCommand, enterLine, resetTerminal, terminalBusy, terminalRows } = await import("../src/state/terminal.js");
const TerminalPane = (await import("../src/components/TerminalPane.vue")).default;

const field = async () => /<input[^>]*>/.exec(await renderToString(createSSRApp(TerminalPane as never)))![0];

describe("the terminal's line", () => {
  beforeEach(() => {
    runs.length = 0;
    resetTerminal();
  });

  it("stays usable while a command runs, so the cursor stays and Ctrl+C is heard", async () => {
    expect(await field()).not.toContain("disabled");
    const { done } = enterLine("npm install ms");
    expect(terminalBusy.value).toBe(true);
    expect(await field()).not.toContain("disabled");
    abortCommand();
    expect(runs[0]!.signal.aborted).toBe(true);
    runs[0]!.end({ exitCode: 130 });
    await done;
    expect(terminalBusy.value).toBe(false);
  });

  it("empties as a command starts, and keeps what is typed during one for the next Enter", async () => {
    const first = enterLine("sleep 1");
    expect(first.line).toBe("");
    const early = enterLine("echo hi");
    expect(early.line).toBe("echo hi");
    await early.done;
    expect(runs.map((r) => r.command)).toEqual(["sleep 1"]);
    runs[0]!.end();
    await first.done;
    const second = enterLine(early.line);
    expect(second.line).toBe("");
    runs[1]!.end({ stdout: "hi\n" });
    await second.done;
    expect(terminalRows.value.map((r) => ("text" in r ? r.text : r.kind)).slice(-2)).toEqual(["echo hi", "hi"]);
  });
});
