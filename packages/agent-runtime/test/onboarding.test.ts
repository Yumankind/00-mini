// The first-run interview, end to end (gap B13).

import { describe, expect, it } from "vitest";
import {
  ALREADY_ONBOARDED,
  ContextManager,
  askFormFor,
  buildOnboardingRule,
  ONBOARDING_TOOL_NAMES,
  createAgentRuntime,
  finishOnboardingTool,
  fullTools,
  onboardingState,
  type AgentEvent,
  type AgentRuntimeOptionsExt,
  type ToolContext,
} from "../src/index.js";
import { FakeProvider, call } from "./fake-provider.js";
import { MemoryFs } from "./memory-fs.js";

const now = () => new Date("2026-09-10T10:00:00Z");

function freshAgent(): MemoryFs {
  return new MemoryFs({
    "workspace/AGENTS.md": "be brief",
    "workspace/BOOTSTRAP.md": "Ask them their name and what they want you for.",
    "profile.json": JSON.stringify({ id: "a1", displayName: "Zero", onboarded: false }, null, 2),
  });
}

function ctxFor(fs: MemoryFs): { ctx: ToolContext; events: AgentEvent[] } {
  const events: AgentEvent[] = [];
  return { events, ctx: { fs, sandbox: "workspace", signal: new AbortController().signal, emit: (e) => events.push(e) } };
}

describe("onboardingState", () => {
  it("is pending only when BOTH the file and the flag say so", async () => {
    const fs = freshAgent();
    expect((await onboardingState(fs, "workspace")).pending).toBe(true);

    // A BOOTSTRAP.md left behind after setup does not re-open the interview.
    await fs.writeFile("profile.json", JSON.stringify({ onboarded: true }));
    expect((await onboardingState(fs, "workspace")).pending).toBe(false);

    // And no BOOTSTRAP.md means nothing to conduct an interview from, whatever the flag says.
    await fs.writeFile("profile.json", JSON.stringify({ onboarded: false }));
    await fs.remove("workspace/BOOTSTRAP.md");
    expect((await onboardingState(fs, "workspace")).pending).toBe(false);
  });

  it("treats a missing or broken profile as not-yet-set-up, since the file is the only evidence", async () => {
    const fs = new MemoryFs({ "workspace/BOOTSTRAP.md": "steps" });
    expect((await onboardingState(fs, "workspace")).pending).toBe(true);
    await fs.writeFile("profile.json", "{ not json");
    expect((await onboardingState(fs, "workspace")).pending).toBe(true);
  });
});

describe("the prompt", () => {
  it("leads with the interview while setup is pending, and drops it afterwards", async () => {
    const fs = freshAgent();
    const system = await new ContextManager(fs, { trust: "full", sandbox: "workspace", now }).system();
    expect(system.startsWith("# First-run setup")).toBe(true);
    expect(system).toContain("Interview the person IN THIS CONVERSATION");
    expect(system).toContain("USER.md");
    expect(system).toContain("finish_onboarding");

    await fs.writeFile("profile.json", JSON.stringify({ onboarded: true }));
    const after = await new ContextManager(fs, { trust: "full", sandbox: "workspace", now }).system();
    expect(after).not.toContain("First-run setup");
    expect(after.startsWith("# 00 platform — essentials")).toBe(true);
  });

  it("never puts it in front of the LIGHT agent — a stranger is not the operator", async () => {
    const fs = freshAgent();
    const system = await new ContextManager(fs, { trust: "light", sandbox: "threads-fs/web/1", now }).system();
    expect(system).not.toContain("First-run setup");
  });
});

describe("finish_onboarding", () => {
  it("flips the profile, deletes the file, and reports both changes", async () => {
    const fs = freshAgent();
    const { ctx, events } = ctxFor(fs);
    const result = await finishOnboardingTool().run({}, ctx);

    expect(result.output).toContain("Setup is finished");
    expect(JSON.parse(fs.readSync("profile.json")!)).toMatchObject({ id: "a1", displayName: "Zero", onboarded: true });
    expect(fs.readSync("workspace/BOOTSTRAP.md")).toBeUndefined();
    expect(events).toEqual([
      { type: "file_changed", path: "profile.json", op: "write" },
      { type: "file_changed", path: "workspace/BOOTSTRAP.md", op: "delete" },
    ]);
  });

  it("refuses to end setup while an identity file still holds the scaffold placeholder, and shows the write", async () => {
    // Gemma 4 E2B, 2026-09-17: interviewed the person, said it had written the files, called this
    // tool, and had written nothing. The refusal names the files and the one call that fixes it.
    const fs = freshAgent();
    await fs.writeFile("workspace/USER.md", "# User\n\n_(Who you work for. Fill this in during onboarding: name, goals.)_\n");
    await fs.writeFile("workspace/SOUL.md", "# Soul\n\n## Persona\n_(Set your tone and personality during onboarding.)_\n");
    await fs.writeFile("workspace/IDENTITY.md", "# Identity\n\n- **Name:** Zero\n");
    const { ctx, events } = ctxFor(fs);
    const result = await finishOnboardingTool().run({}, ctx);

    expect(result.isError).toBe(true);
    expect(result.output).toContain("USER.md, SOUL.md still hold the setup placeholder");
    expect(result.output).toContain('{"tool_call":{"name":"write","arguments":{"path":"USER.md"');
    expect(result.output).toContain("call finish_onboarding again");
    // Nothing moved: the file is still there, the flag is still down, and no change was reported.
    expect(fs.readSync("workspace/BOOTSTRAP.md")).toBeDefined();
    expect(JSON.parse(fs.readSync("profile.json")!)).toMatchObject({ onboarded: false });
    expect(events).toEqual([]);

    // Once the two are written, the same call ends setup.
    await fs.writeFile("workspace/USER.md", "# User\n\n- Name: Sam\n");
    await fs.writeFile("workspace/SOUL.md", "# Soul\n\nDirect and friendly.\n");
    const done = await finishOnboardingTool().run({}, ctx);
    expect(done.isError).toBeUndefined();
    expect(done.output).toContain("Setup is finished");
  });

  it("does not demand a file the host never scaffolded", async () => {
    // The bare fixture above has no USER.md at all, and setup still ends: a missing file is not a
    // template left unwritten, it is a host that writes fewer files.
    const { ctx } = ctxFor(freshAgent());
    const result = await finishOnboardingTool().run({}, ctx);
    expect(result.output).toContain("Setup is finished");
  });

  it("reports success once: a second call is an error that says so and tells the model to move on", async () => {
    const fs = freshAgent();
    const { ctx } = ctxFor(fs);
    const first = await finishOnboardingTool().run({}, ctx);
    expect(first.output).toContain("Setup is finished");
    expect(first.isError).not.toBe(true);

    const second = await finishOnboardingTool().run({}, ctx);
    expect(second.output).toBe(ALREADY_ONBOARDED);
    expect(second.output).toContain("already completed");
    expect(second.isError).toBe(true);
    expect(second.output).not.toContain("Setup is finished");
  });

  it("retires itself, so the run that finished setup is not offered it again", () => {
    expect(finishOnboardingTool().retiresOnSuccess).toBe(true);
  });

  it("still records the flag on a host with no profile.json at all", async () => {
    const fs = new MemoryFs({ "workspace/BOOTSTRAP.md": "steps" });
    const { ctx } = ctxFor(fs);
    await finishOnboardingTool().run({}, ctx);
    expect(JSON.parse(fs.readSync("profile.json")!)).toEqual({ onboarded: true });
  });

  it("asks first — it is a `confirm`, like every other write", () => {
    expect(finishOnboardingTool().tier).toBe("confirm");
  });
});

describe("the whole path, with a scripted brain", () => {
  it("interviews, writes the files, finishes, and the next run is a normal one", async () => {
    const fs = freshAgent();
    const provider = new FakeProvider("local", [
      { text: "Before anything else — what should I call you, and what do you want me for?" },
    ]);
    const asked: string[] = [];
    const runtime = createAgentRuntime({
      fs,
      providers: [provider],
      tools: fullTools({ now }),
      trust: "full",
      now,
      async askPermission(req) {
        asked.push(req.name);
        return { allowed: true };
      },
    } as AgentRuntimeOptionsExt);

    // Turn one: the model is handed the interview rule and asks rather than answering "hi".
    await runtime.run({ prompt: "hi" });
    expect(provider.requests[0].messages[0].content).toContain("First-run setup");
    expect(provider.requests[0].tools?.map((t) => t.name)).toContain("finish_onboarding");

    // Turn two: the answers arrive, the files get written, setup ends.
    provider.say([
      {
        text: "Noted.",
        toolCalls: [
          call("write", { path: "USER.md", content: "# Sam\nCalls me Sam. Ships things." }),
          call("write", { path: "IDENTITY.md", content: "# Zero\n🤖" }),
          call("write", { path: "SOUL.md", content: "Short sentences. No flattery." }),
          call("finish_onboarding", {}),
        ],
      },
      { text: "All set — what shall we do first?" },
    ]);
    const second = await runtime.run({ prompt: "I'm Sam, I want help shipping things." });

    expect(second.stopped).toBe("final");
    expect(fs.readSync("workspace/USER.md")).toContain("Sam");
    expect(fs.readSync("workspace/BOOTSTRAP.md")).toBeUndefined();
    expect(JSON.parse(fs.readSync("profile.json")!).onboarded).toBe(true);
    expect(asked).toContain("finish_onboarding");

    // Turn three: a normal run, with no interview in front of it.
    provider.say([{ text: "Let's start." }]);
    await runtime.run({ prompt: "ok" });
    expect(provider.requests.at(-1)!.messages[0].content).not.toContain("First-run setup");
  });
});

/**
 * THE INTERVIEW GETS THE INTERVIEW'S TOOLS (2026-09-17).
 *
 * Measured on mini.0-0.chat with Gemma 4 E2B: the first onboarding turn was handed about thirty tool
 * signatures, every git tool among them, in front of a 2B brain whose whole job that turn is to ask
 * someone their name. The table is the SETUP table while setup is pending, and the whole one the
 * moment it is done.
 */
describe("the tools a run gets while setup is pending", () => {
  const git = {
    gitStatus: async () => "",
    gitLog: async () => "",
    gitDiff: async () => "",
    gitAdd: async () => "",
    gitCommit: async () => "",
  };
  const network = { allow: ["https://example.com"] };

  it("is the file tools and the one call that ends setup, and nothing else", async () => {
    const fs = freshAgent();
    const provider = new FakeProvider("local", [{ text: "What should I call you?" }]);
    const runtime = createAgentRuntime({
      fs,
      providers: [provider],
      tools: fullTools({ now, git, network, index: false }),
      trust: "full",
      now,
      askPermission: async () => ({ allowed: true }),
    } as AgentRuntimeOptionsExt);

    await runtime.run({ prompt: "Hello" });
    const offered = (provider.requests[0].tools ?? []).map((t) => t.name);
    expect(offered.slice().sort()).toEqual(["edit", "finish_onboarding", "ls", "read", "write"]);
    expect(ONBOARDING_TOOL_NAMES).toContain("finish_onboarding");
    for (const withheld of ["git_status", "git_commit", "http_get", "remember", "delete", "grep"]) {
      expect(offered).not.toContain(withheld);
    }
    // The prompt agrees with the table: "Tools this session" names exactly what was offered.
    const system = provider.requests[0].messages[0].content;
    const line = system.split("\n").find((l) => l.startsWith("- Tools this session: "))!;
    expect(line.replace("- Tools this session: ", "").split(", ").sort()).toEqual(offered.slice().sort());
  });

  it("is the whole table again, minus the one-shot tool, once setup is done", async () => {
    const fs = new MemoryFs({
      "workspace/AGENTS.md": "be brief",
      "profile.json": JSON.stringify({ id: "a1", onboarded: true }, null, 2),
    });
    const provider = new FakeProvider("local", [{ text: "Sure." }]);
    const runtime = createAgentRuntime({
      fs,
      providers: [provider],
      tools: fullTools({ now, git, network, index: false }),
      trust: "full",
      now,
      askPermission: async () => ({ allowed: true }),
    } as AgentRuntimeOptionsExt);

    await runtime.run({ prompt: "what can you do?" });
    const offered = (provider.requests[0].tools ?? []).map((t) => t.name);
    for (const name of ["read", "write", "edit", "ls", "grep", "delete", "remember", "http_get", "git_status"]) {
      expect(offered).toContain(name);
    }
    expect(offered).not.toContain("finish_onboarding");
  });
});

/**
 * SETUP ENDS ONCE, AND THE RUN THAT ENDED IT KNOWS (2026-09-17).
 *
 * The report: three `finish_onboarding` calls in a row on the local brain, each one "11ms", each one
 * followed by the agent introducing the interview again, until the loop guard stopped the turn. The
 * tool was still in the schemas of every later step of that same run, and the prompt in front of it
 * still said to call it exactly once, so the model was doing as it was told, twice.
 */
describe("finish_onboarding leaves the table", () => {
  it("is offered on the step that calls it and on no step after, and the interview goes with it", async () => {
    const fs = freshAgent();
    const provider = new FakeProvider("local", [
      {
        text: "Noted.",
        toolCalls: [call("write", { path: "USER.md", content: "# Sam" }), call("finish_onboarding", {})],
      },
      { text: "All set. What shall we do first?" },
    ]);
    const runtime = createAgentRuntime({
      fs,
      providers: [provider],
      tools: fullTools({ now }),
      trust: "full",
      now,
      askPermission: async () => ({ allowed: true }),
    } as AgentRuntimeOptionsExt);

    const result = await runtime.run({ prompt: "I'm Sam." });
    expect(result.stopped).toBe("final");
    expect(provider.requests).toHaveLength(2);

    // The step that made the call had both the tool and the instructions that ask for it.
    expect(provider.requests[0].tools?.map((t) => t.name)).toContain("finish_onboarding");
    expect(provider.requests[0].messages[0].content).toContain("First-run setup");

    // The very next step of the SAME run has neither: not in the schemas, not in the rules, and not
    // in the "Tools this session" line the prompt ends with.
    expect(provider.requests[1].tools?.map((t) => t.name)).not.toContain("finish_onboarding");
    expect(provider.requests[1].tools?.map((t) => t.name)).toContain("write");
    expect(provider.requests[1].messages[0].content).not.toContain("First-run setup");
    expect(provider.requests[1].messages[0].content).not.toContain("finish_onboarding");
  });

  it("is never offered by a run that starts with setup already done, on any step", async () => {
    // The ordinary agent, months later: no BOOTSTRAP.md, and a host (apps/infinite is one) that
    // registers the whole of `fullTools()` without knowing to pass `onboarding: false`.
    const fs = new MemoryFs({
      "workspace/AGENTS.md": "be brief",
      "workspace/USER.md": "# Sam",
      "profile.json": JSON.stringify({ id: "a1", onboarded: true }, null, 2),
    });
    const provider = new FakeProvider("local", [
      { text: "Reading.", toolCalls: [call("read", { path: "USER.md" })] },
      { text: "You are Sam." },
    ]);
    const runtime = createAgentRuntime({
      fs,
      providers: [provider],
      tools: fullTools({ now }),
      trust: "full",
      now,
      askPermission: async () => ({ allowed: true }),
    } as AgentRuntimeOptionsExt);

    await runtime.run({ prompt: "who am I?" });
    expect(provider.requests).toHaveLength(2);
    for (const request of provider.requests) {
      expect(request.tools?.map((t) => t.name)).not.toContain("finish_onboarding");
      expect(request.tools?.map((t) => t.name)).toContain("read");
      expect(request.messages[0].content).not.toContain("finish_onboarding");
      expect(request.messages[0].content).not.toContain("First-run setup");
    }
  });

  it("answers a repeat call with the already-completed sentence, and never a second success", async () => {
    const fs = freshAgent();
    const provider = new FakeProvider("local", [
      { text: "Done interviewing.", toolCalls: [call("finish_onboarding", {})] },
      // A weak brain ignoring the schemas it was just handed: the report's second and third turns.
      { text: "Let me finish setup.", toolCalls: [call("finish_onboarding", {})] },
      { text: "You're Sam, and we're set." },
    ]);
    const asked: string[] = [];
    const events: AgentEvent[] = [];
    const runtime = createAgentRuntime({
      fs,
      providers: [provider],
      tools: fullTools({ now }),
      trust: "full",
      now,
      async askPermission(req) {
        asked.push(req.name);
        return { allowed: true };
      },
    } as AgentRuntimeOptionsExt);
    runtime.on((e) => events.push(e));

    const result = await runtime.run({ prompt: "I'm Sam." });
    expect(result.stopped).toBe("final");

    const results = provider.requests
      .at(-1)!
      .messages.filter((m) => m.role === "tool" && m.name === "finish_onboarding");
    expect(results).toHaveLength(2);
    expect(results[0]!.content).toContain("Setup is finished");
    expect(results[1]!.content).toContain("already completed");
    expect(results[1]!.content).toContain("Do not call it again");
    expect(results[1]!.content).not.toContain("Setup is finished");

    // Nothing ran the second time: no confirmation, one completion, and the profile was written once.
    expect(asked.filter((n) => n === "finish_onboarding")).toHaveLength(1);
    expect(events.filter((e) => e.type === "tool_completed" && e.name === "finish_onboarding")).toHaveLength(1);
    expect(events.filter((e) => e.type === "file_changed" && e.path === "profile.json")).toHaveLength(1);
    expect(JSON.parse(fs.readSync("profile.json")!).onboarded).toBe(true);
  });
});


describe("the interview as a form, for a cloud brain", () => {
  it("asks with ONE 00-ask block and names the answers block, in both lengths", () => {
    const full = buildOnboardingRule({ form: true });
    expect(full).toContain("```00-ask");
    expect(full).toContain("```00-answers");
    expect(full).toContain('"kind":"single"|"multi"|"text"');
    expect(full).toContain("finish_onboarding");
    expect(full).not.toContain("IN THIS CONVERSATION");
    const brief = buildOnboardingRule({ form: true, brief: true });
    expect(brief).toContain("```00-ask");
    expect(brief.split("\n")).toHaveLength(3);
    expect(brief).toContain("finish_onboarding");
  });

  it("keeps the conversation when no brain says otherwise — every caller that does not know", () => {
    for (const rule of [buildOnboardingRule(), buildOnboardingRule({ brief: true }), buildOnboardingRule({ form: false })]) {
      expect(rule).not.toContain("00-ask");
    }
    expect(buildOnboardingRule()).toContain("IN THIS CONVERSATION");
  });

  it("the context manager renders the form only when the budget says the brain can take it", async () => {
    const fs = freshAgent();
    const cm = new ContextManager(fs, { trust: "full", sandbox: "workspace", now });
    expect(await cm.system({ tokens: 100_000, askForm: true })).toContain("```00-ask");
    expect(await cm.system({ tokens: 100_000 })).toContain("IN THIS CONVERSATION");
    expect(await cm.system()).toContain("IN THIS CONVERSATION");
    // And a trimmed prompt keeps the form in its three-line reading.
    const tight = await cm.system({ tokens: 200, askForm: true });
    expect(tight).toContain("```00-ask");
    expect(tight).not.toContain("1. Read BOOTSTRAP.md");
  });

  it("a run on a cloud brain leads with the form; the same run on a local brain with the conversation", async () => {
    const cloud = new FakeProvider("overblast", [{ text: "hi" }], { cloud: true });
    const local = new FakeProvider("local", [{ text: "hi" }]);
    for (const [provider, form] of [[cloud, true], [local, false]] as const) {
      const runtime = createAgentRuntime({
        fs: freshAgent(),
        providers: [provider],
        tools: [],
        trust: "full",
        now,
        askPermission: async () => ({ allowed: true }),
      } as AgentRuntimeOptionsExt);
      await runtime.run({ prompt: "Hello" });
      const system = provider.requests[0]!.messages[0]!.content;
      expect(system.startsWith("# First-run setup"), provider.id).toBe(true);
      expect(system.includes("```00-ask"), provider.id).toBe(form);
      expect(system.includes("IN THIS CONVERSATION"), provider.id).toBe(!form);
    }
  });
});

describe("askFormFor — which brains may be asked for a form", () => {
  const row = (id: string, local: boolean) => ({ id, label: id, class: "strong" as const, local, supportsTools: true });
  const provider = (rows: ReturnType<typeof row>[] | Error, modelId?: string) =>
    ({
      id: "p",
      modelId,
      models: async () => {
        if (rows instanceof Error) throw rows;
        return rows;
      },
    }) as unknown as Parameters<typeof askFormFor>[0];

  it("answers by the row that will answer, named or loaded", async () => {
    const mixed = [row("cloud", false), row("granite", true)];
    expect(await askFormFor(provider(mixed), "cloud")).toBe(true);
    expect(await askFormFor(provider(mixed), "granite")).toBe(false);
    expect(await askFormFor(provider(mixed, "granite"))).toBe(false);
    expect(await askFormFor(provider(mixed, "cloud"))).toBe(true);
  });

  it("when the row cannot be told, only an all-cloud catalogue is a yes", async () => {
    expect(await askFormFor(provider([row("a", false), row("b", false)]))).toBe(true);
    expect(await askFormFor(provider([row("a", false), row("b", true)]))).toBe(false);
    expect(await askFormFor(provider([]))).toBe(false);
    expect(await askFormFor(provider(new Error("no catalogue")))).toBe(false);
  });
});
