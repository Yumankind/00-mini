/**
 * `mac_run` IN THE APP: the switch, the dialog and the wire.
 *
 * `packages/agent-runtime/test/tools-mac.test.ts` holds the tool's own rules over a fake bridge (ask
 * first, run second, a no is an answer). What can only be pinned HERE is everything the bridge is:
 *
 *  1. **It exists only while a computer is connected AND holds the `terminal` grant.** Both switches,
 *     read as one fact off the companion's own poll, and absent means absent, not a disabled tool
 *     (`packages/agent-runtime/src/tools.ts`, the A5 finding).
 *  2. **It does not take the inbox tools away**, and they do not take it away: `setExtraTools`
 *     replaces the whole extra table, so the two watchers go through one place (runtime/extra-tools.ts).
 *  3. **The person is really asked**, through the approvals queue the loop's own permissions use,
 *     with the computer, the folder and the exact command, and RUN ONCE, no "always" button.
 *  4. **Nothing reaches the engine before the yes**, and what does is a signed POST to the run door.
 *  5. **The shell's `mac` builtin is the same road**: same dialog, same call, streams back as a
 *     shell's three fields.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { nextTick, ref } from "vue";
import { MemoryDeviceKeyStore } from "@00/agent-models";
import type { Tool, ToolContext } from "@00/agent-runtime";
import { MemoryFs } from "@00/agent-fs";

const { configureCompanion, companionCanRun, companionRun, connect, probeCompanionNow, resetCompanion } = await import(
  "../src/state/companion.js"
);
const { allowOnce, current, refuse, resetApprovals } = await import("../src/state/approvals.js");
const { buildMacRunTool, createMacRunBridge, installMacRunTool, macShellRunner } = await import("../src/runtime/mac-run.js");
const { setExtraToolSource, resetExtraToolSources } = await import("../src/runtime/extra-tools.js");
const { BuiltinShell } = await import("../src/power/shell.js");

const HEALTH = { name: "Sam's iMac", engineFp: "a1b2c3d4e5f60718", version: "0.9.9" };

const CTX: ToolContext = {
  fs: new MemoryFs() as unknown as ToolContext["fs"],
  sandbox: "workspace",
  signal: new AbortController().signal,
  emit: () => {},
};

interface Seen {
  url: string;
  method: string;
  body: Record<string, unknown> | null;
  headers: Record<string, string>;
}

interface Fake {
  scopes: string[];
  agents: { id: string; name: string }[];
  run: { status: number; body: unknown };
  seen: Seen[];
}

function wire(fake: Fake): void {
  configureCompanion({
    store: new MemoryDeviceKeyStore(),
    visible: () => true,
    matchMedia: () => ({ matches: false }),
    innerWidth: 1440,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      fake.seen.push({
        url,
        method,
        body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null,
        headers: (init?.headers ?? {}) as Record<string, string>,
      });
      if (url.includes("/health")) return new Response(JSON.stringify(HEALTH), { status: 200 });
      if (url.includes("/run")) return new Response(JSON.stringify(fake.run.body), { status: fake.run.status });
      if (url.includes("/me") || url.includes("/pair")) {
        return new Response(
          JSON.stringify({
            fingerprint: "dev-fp",
            engineName: "Sam's iMac",
            scopes: fake.scopes,
            agents: fake.agents,
          }),
          { status: 200 },
        );
      }
      return new Response("", { status: 404 });
    }) as typeof globalThis.fetch,
  });
}

function fresh(overrides: Partial<Fake> = {}): Fake {
  return {
    scopes: ["git", "fetch", "terminal"],
    agents: [{ id: "agent-7", name: "Runner" }],
    run: {
      status: 200,
      body: {
        agentId: "agent-7",
        agent: "Runner",
        cwd: ".",
        command: "npm test",
        exitCode: 0,
        timedOut: false,
        durationMs: 2_500,
        stdout: "all good\n",
        stderr: "",
        truncated: { stdout: false, stderr: false },
      },
    },
    seen: [],
    ...overrides,
  };
}

/** Paired, with whatever the fake says the grant is worth. */
async function paired(fake: Fake): Promise<void> {
  wire(fake);
  await probeCompanionNow();
  await connect("amber lantern quiet fox river stone");
}

/**
 * Answer the dialog the way a person would, once it is on screen.
 *
 * It WAITS for the question rather than assuming one tick: a command typed at the shell goes through
 * the parser, the pipeline and the builtin before anybody is asked, and how many microtasks that is
 * is an implementation detail this test has no business pinning.
 */
async function answer(decide: "yes" | "no"): Promise<void> {
  for (let tick = 0; tick < 50 && !current.value; tick++) await nextTick();
  const asked = current.value;
  if (!asked) throw new Error("nothing was asked");
  if (decide === "yes") allowOnce(asked.id);
  else refuse(asked.id);
}

beforeEach(() => {
  resetCompanion();
  resetApprovals();
});

describe("the switch", () => {
  it("is off until a computer is connected AND the grant says terminal", async () => {
    expect(companionCanRun.value).toBe(false);
    await paired(fresh({ scopes: ["git", "fetch"] }));
    expect(companionCanRun.value).toBe(false);
    await paired(fresh());
    expect(companionCanRun.value).toBe(true);
  });

  it("hands the tool over while it is on, and takes it away when it goes", async () => {
    const handed: Tool[][] = [];
    const host = { setExtraTools: (tools: Tool[]) => handed.push(tools) };
    resetExtraToolSources(host);
    const stop = installMacRunTool(host);
    expect(handed.at(-1)).toEqual([]); // nothing connected yet: no tool, not a disabled one
    await paired(fresh());
    await nextTick();
    expect(handed.at(-1)?.map((t) => t.schema.name)).toEqual(["mac_run"]);
    // The grant goes away on the Mac; the next poll is what this browser learns it from.
    const gone = fresh({ scopes: ["git", "fetch"] });
    wire(gone);
    await probeCompanionNow();
    await nextTick();
    expect(handed.at(-1)).toEqual([]);
    stop();
  });

  it("does not take the inbox tools away, and they do not take it away", async () => {
    const handed: Tool[][] = [];
    const host = { setExtraTools: (tools: Tool[]) => handed.push(tools) };
    resetExtraToolSources(host);
    const inbox = [{ schema: { name: "inbox_list" } } as unknown as Tool];
    setExtraToolSource(host, "comms", inbox);
    const stop = installMacRunTool(host);
    await paired(fresh());
    await nextTick();
    expect(handed.at(-1)?.map((t) => t.schema.name)).toEqual(["inbox_list", "mac_run"]);
    // …and the comms watcher firing again keeps the Mac's tool.
    setExtraToolSource(host, "comms", []);
    expect(handed.at(-1)?.map((t) => t.schema.name)).toEqual(["mac_run"]);
    stop();
  });
});

describe("the dialog", () => {
  it("shows the computer, the folder and the exact command, and offers no 'always'", async () => {
    const fake = fresh();
    await paired(fake);
    const tool = buildMacRunTool();
    const running = tool.run({ command: "npm test", cwd: "projects/site" }, CTX);
    await nextTick();
    expect(current.value?.name).toBe("mac_run");
    expect(current.value?.once).toBe(true); // no "Always allow" for running commands on a computer
    expect(current.value?.args).toEqual({
      computer: "Sam's iMac",
      workspace: "Runner",
      folder: "projects/site",
      command: "npm test",
    });
    // NOTHING has gone to the engine yet: the door is not even dialled until the person answers.
    expect(fake.seen.filter((s) => s.url.includes("/run"))).toEqual([]);
    allowOnce(current.value!.id);
    const result = (await running) as { output: string; isError?: boolean };
    expect(result.isError).toBeFalsy();
    expect(result.output).toContain("$ npm test");
    expect(result.output).toContain("on Sam's iMac");
    expect(result.output).toContain("all good");
    expect(result.output).toContain("exit 0");
  });

  it("sends the signed POST the run door takes, once, with the agent the Mac named", async () => {
    const fake = fresh();
    await paired(fake);
    const tool = buildMacRunTool();
    const running = tool.run({ command: "ls", cwd: "projects/site", timeout: 30 }, CTX);
    await answer("yes");
    await running;
    const posts = fake.seen.filter((s) => s.url.includes("/run"));
    expect(posts).toHaveLength(1);
    expect(posts[0]!.method).toBe("POST");
    expect(posts[0]!.body).toEqual({ command: "ls", cwd: "projects/site", timeoutMs: 30_000, agentId: "agent-7" });
    for (const header of ["x-00-dev", "x-00-ts", "x-00-sig"]) {
      expect(posts[0]!.headers[header], header).toBeTruthy();
    }
  });

  it("runs nothing at all on a no", async () => {
    const fake = fresh();
    await paired(fake);
    const tool = buildMacRunTool();
    const running = tool.run({ command: "rm -rf build" }, CTX);
    await answer("no");
    const result = (await running) as { output: string; isError?: boolean };
    expect(result.isError).toBe(true);
    expect(result.output).toContain("declined");
    expect(fake.seen.filter((s) => s.url.includes("/run"))).toEqual([]);
  });

  it("passes the engine's own refusal back in its own words", async () => {
    const fake = fresh({
      run: { status: 403, body: { code: "grant_refused", error: 'this connection does not hold the "terminal" grant' } },
    });
    await paired(fake);
    const tool = buildMacRunTool();
    const running = tool.run({ command: "ls" }, CTX);
    await answer("yes");
    const result = (await running) as { output: string; isError?: boolean };
    expect(result.isError).toBe(true);
    expect(result.output).toContain('does not hold the "terminal" grant');
  });

  it("refuses at the store, before signing anything, when the grant is not held", async () => {
    await paired(fresh({ scopes: ["git", "fetch"] }));
    await expect(companionRun({ command: "ls" })).rejects.toThrow(/terminal/);
  });
});

describe("`mac` in the shell", () => {
  it("asks the same question and brings both streams back as a shell's fields", async () => {
    const fake = fresh({
      run: {
        status: 200,
        body: { exitCode: 2, stdout: "one\n", stderr: "two\n", durationMs: 10, cwd: ".", truncated: {} },
      },
    });
    await paired(fake);
    const shell = new BuiltinShell(new MemoryFs(), { macRun: macShellRunner() });
    const running = shell.exec("mac npm test -- --watch=false");
    await answer("yes");
    const result = await running;
    expect(result.exitCode).toBe(2);
    expect(result.stdout).toBe("one\n");
    expect(result.stderr).toBe("two\n");
    // Re-quoted, word for word, so the Mac sees the line the person typed.
    expect(fake.seen.find((s) => s.url.includes("/run"))?.body).toMatchObject({
      command: "mac npm test -- --watch=false".slice(4),
    });
  });

  it("takes one quoted operand as the whole line, so pipes and globs survive the trip", async () => {
    const fake = fresh();
    await paired(fake);
    const shell = new BuiltinShell(new MemoryFs(), { macRun: macShellRunner() });
    const running = shell.exec(`mac "ls *.ts | wc -l"`);
    await answer("yes");
    await running;
    expect(fake.seen.find((s) => s.url.includes("/run"))?.body).toMatchObject({ command: "ls *.ts | wc -l" });
  });

  it("takes --cwd and --timeout, and leaves the command's own flags alone", async () => {
    const fake = fresh();
    await paired(fake);
    const shell = new BuiltinShell(new MemoryFs(), { macRun: macShellRunner() });
    const running = shell.exec("mac --cwd projects/site --timeout 45 ls -la");
    await answer("yes");
    await running;
    expect(fake.seen.find((s) => s.url.includes("/run"))?.body).toEqual({
      command: "ls -la",
      cwd: "projects/site",
      timeoutMs: 45_000,
      agentId: "agent-7",
    });
  });

  it("says nothing ran when the person says no, and when there is no computer at all", async () => {
    const fake = fresh();
    await paired(fake);
    const shell = new BuiltinShell(new MemoryFs(), { macRun: macShellRunner() });
    const running = shell.exec("mac rm -rf /");
    await answer("no");
    const declined = await running;
    expect(declined.exitCode).toBe(1);
    expect(declined.stderr).toContain("declined");
    expect(fake.seen.filter((s) => s.url.includes("/run"))).toEqual([]);

    resetCompanion();
    const alone = new BuiltinShell(new MemoryFs(), { macRun: macShellRunner() });
    const nothing = await alone.exec("mac ls");
    expect(nothing.exitCode).toBe(127);
    expect(nothing.stderr).toContain("terminal grant");

    // A shell built with no runner at all (an older build of src/power) says the same thing.
    const bare = new BuiltinShell(new MemoryFs());
    const none = await bare.exec("mac ls");
    expect(none.exitCode).toBe(127);
    expect(none.stderr).toContain("nothing ran");
  });

  it("is listed where a person and an agent both look for it", async () => {
    const shell = new BuiltinShell(new MemoryFs(), { macRun: macShellRunner() });
    expect(shell.commands).toContain("mac");
    expect((await shell.exec("which mac")).stdout).toBe("mac: shell builtin\n");
    expect((await shell.exec("help")).stdout).toContain("mac <command…>");
  });
});

/** The bridge the app really builds, over the real store: the one line the boot depends on. */
describe("the app's bridge", () => {
  it("names the computer only while a command may go to it", async () => {
    const bridge = createMacRunBridge();
    expect(bridge.mac()).toBe(null);
    await paired(fresh());
    expect(bridge.mac()).toBe("Sam's iMac");
  });

  it("is what the boot hands the shell, so the terminal and the tool share one road", () => {
    const runner = macShellRunner();
    expect(typeof runner.run).toBe("function");
    expect(runner.mac()).toBe(ref(null).value); // nothing connected in this test's state
  });
});
