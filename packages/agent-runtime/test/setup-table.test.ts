// WHO IS OFFERED WHAT WHILE SETUP IS PENDING, AND WHAT IS LEFT ONCE IT IS DONE (2026-09-24).
//
// The report: Opus 5 on Overblast credits, asked for a logo and a brief in the very first message
// ("setup questions can wait until after"), answered that its tools "this session are only read,
// write, edit, ls and finish_onboarding — no bash" and produced nothing. The setup table was built
// for a 2B on-device brain and applied to every brain. These pin the split (setup-table.ts) and the
// other half of the same ask: `finish_onboarding` and the interview disappear once setup is done.

import { describe, expect, it } from "vitest";
import { ProviderError, type ModelInfo } from "@00/agent-models";
import {
  SETUP_TOOL_NAMES,
  SETUP_WORK_FIRST,
  buildFullRules,
  createAgentRuntime,
  fullTools,
  onDeviceBrain,
  setupTableOf,
  type AgentRuntimeOptionsExt,
} from "../src/index.js";
import { FakeProvider, call, type ScriptedTurn } from "./fake-provider.js";
import { MemoryFs } from "./memory-fs.js";

const now = () => new Date("2026-09-24T10:00:00Z");
const git = {
  gitStatus: async () => "",
  gitLog: async () => "",
  gitDiff: async () => "",
  gitAdd: async () => "",
  gitCommit: async () => "",
};
const network = { allow: ["https://example.com"] };

/** A brain whose rows are NOT on this device — Overblast, a BYOK key, the sponsored pool. */
class CloudProvider extends FakeProvider {
  constructor(id: string, script: ScriptedTurn[] = []) {
    super(id, script);
  }
  override async models(): Promise<ModelInfo[]> {
    return (await super.models()).map((row) => ({ ...row, local: false }));
  }
}

function freshAgent(): MemoryFs {
  return new MemoryFs({
    "workspace/AGENTS.md": "be brief",
    "workspace/BOOTSTRAP.md": "Ask them their name and what they want you for.",
    "profile.json": JSON.stringify({ id: "a1", displayName: "Zero", onboarded: false }, null, 2),
  });
}

function onboardedAgent(extra: Record<string, string> = {}): MemoryFs {
  return new MemoryFs({
    "workspace/AGENTS.md": "be brief",
    "workspace/USER.md": "# Sam",
    "profile.json": JSON.stringify({ id: "a1", onboarded: true }, null, 2),
    ...extra,
  });
}

function runtimeFor(fs: MemoryFs, providers: FakeProvider[]) {
  return createAgentRuntime({
    fs,
    providers,
    tools: fullTools({ now, git, network, index: false }),
    trust: "full",
    now,
    askPermission: async () => ({ allowed: true }),
  } as AgentRuntimeOptionsExt);
}

const offeredIn = (provider: FakeProvider, i = 0) => (provider.requests[i]?.tools ?? []).map((t) => t.name);
const systemIn = (provider: FakeProvider, i = 0) => provider.requests[i]?.messages[0]?.content ?? "";
const toolsLine = (system: string) =>
  system
    .split("\n")
    .find((l) => l.startsWith("- Tools this session: "))!
    .replace("- Tools this session: ", "")
    .split(", ")
    .sort();

describe("while setup is pending", () => {
  it("a CLOUD brain is offered its whole table, and told the person's request may come first", async () => {
    const fs = freshAgent();
    const cloud = new CloudProvider("overblast", [{ text: "On it — the logo first, then a few setup questions." }]);
    await runtimeFor(fs, [cloud]).run({ prompt: "Make me a logo and a brief. Setup questions can wait until after." });

    const offered = offeredIn(cloud);
    for (const name of ["read", "write", "edit", "ls", "grep", "delete", "remember", "http_get", "http_post", "git_status"]) {
      expect(offered, name).toContain(name);
    }
    // The interview is still owed, and the call that ends it is still on the table.
    expect(offered).toContain("finish_onboarding");
    const system = systemIn(cloud);
    expect(system).toContain("First-run setup");
    expect(system).toContain(SETUP_WORK_FIRST);
    // The prompt names what was offered — the whole table — and nothing narrower.
    expect(toolsLine(system)).toEqual(offered.slice().sort());
  });

  it("an ON-DEVICE brain keeps the setup table, and is never told to do other work first", async () => {
    const fs = freshAgent();
    const local = new FakeProvider("local", [{ text: "What should I call you?" }]);
    await runtimeFor(fs, [local]).run({ prompt: "Hello" });

    expect(offeredIn(local).slice().sort()).toEqual(["edit", "finish_onboarding", "ls", "read", "write"]);
    expect(systemIn(local)).not.toContain(SETUP_WORK_FIRST);
    expect(toolsLine(systemIn(local))).toEqual(offeredIn(local).slice().sort());
  });

  it("chooses per ATTEMPT: a fallthrough from an on-device brain to a cloud one widens the table and the prompt", async () => {
    const fs = freshAgent();
    // The local brain refuses before a token (a switchable error), so the router walks on to the cloud.
    const local = new FakeProvider("local");
    const seen: string[][] = [];
    const refusal = new ProviderError({ status: 401, code: "credential", message: "no", providerId: "local" });
    local.chat = async (req) => {
      seen.push((req.tools ?? []).map((t) => t.name));
      throw refusal;
    };
    local.stream = async function* (req) {
      seen.push((req.tools ?? []).map((t) => t.name));
      throw refusal;
    };
    const cloud = new CloudProvider("overblast", [{ text: "Hello! Before anything else, what should I call you?" }]);
    const result = await runtimeFor(fs, [local, cloud]).run({ prompt: "hi" });
    expect(result.stopped).toBe("final");
    expect(seen).toHaveLength(1);
    expect(seen[0]!.slice().sort()).toEqual(["edit", "finish_onboarding", "ls", "read", "write"]);
    expect(systemIn(cloud)).not.toBe("");
    expect(offeredIn(cloud)).toContain("git_status");
    expect(systemIn(cloud)).toContain(SETUP_WORK_FIRST);
  });

  it("a cloud brain can do the requested work AND finish setup in the same run", async () => {
    const fs = freshAgent();
    const cloud = new CloudProvider("overblast", [
      { text: "Noting that.", toolCalls: [call("remember", { note: "Sam wants a logo" })] },
      {
        text: "Now the setup.",
        toolCalls: [
          call("write", { path: "USER.md", content: "# Sam" }),
          call("write", { path: "SOUL.md", content: "# Calm" }),
          call("write", { path: "IDENTITY.md", content: "# Zero" }),
          call("finish_onboarding", {}),
        ],
      },
      { text: "All set." },
    ]);
    const result = await runtimeFor(fs, [cloud]).run({ prompt: "Remember I want a logo, then set up." });
    expect(result.stopped).toBe("final");
    expect(JSON.parse(await fs.readText("profile.json")).onboarded).toBe(true);
    // The step after the finish is offered neither the tool nor the interview.
    expect(offeredIn(cloud, 2)).not.toContain("finish_onboarding");
    expect(offeredIn(cloud, 2)).toContain("remember");
    expect(systemIn(cloud, 2)).not.toContain("First-run setup");
    expect(systemIn(cloud, 2)).not.toContain(SETUP_WORK_FIRST);
  });
});

describe("once setup is done, finish_onboarding and the interview are gone", () => {
  for (const [label, make] of [
    ["an on-device brain", () => new FakeProvider("local", [{ text: "Sure." }])],
    ["a cloud brain", () => new CloudProvider("overblast", [{ text: "Sure." }])],
  ] as const) {
    it(`from every later session, on ${label}`, async () => {
      const provider = make();
      await runtimeFor(onboardedAgent(), [provider]).run({ prompt: "what can you do?" });
      const offered = offeredIn(provider);
      expect(offered).not.toContain("finish_onboarding");
      for (const name of ["read", "write", "grep", "remember", "git_status"]) expect(offered).toContain(name);
      const system = systemIn(provider);
      expect(system).not.toContain("First-run setup");
      expect(system).not.toContain("finish_onboarding");
      expect(system).not.toContain(SETUP_WORK_FIRST);
    });
  }

  it("even when a BOOTSTRAP.md was left behind by a crash between the two writes", async () => {
    const cloud = new CloudProvider("overblast", [{ text: "Sure." }]);
    await runtimeFor(onboardedAgent({ "workspace/BOOTSTRAP.md": "stale" }), [cloud]).run({ prompt: "hi" });
    expect(offeredIn(cloud)).not.toContain("finish_onboarding");
    expect(systemIn(cloud)).not.toContain("First-run setup");
  });

  it("and the next session after the one that finished setup starts without them", async () => {
    const fs = freshAgent();
    const cloud = new CloudProvider("overblast", [
      {
        text: "Saving.",
        toolCalls: [
          call("write", { path: "USER.md", content: "# Sam" }),
          call("write", { path: "SOUL.md", content: "# Calm" }),
          call("write", { path: "IDENTITY.md", content: "# Zero" }),
          call("finish_onboarding", {}),
        ],
      },
      { text: "Done." },
    ]);
    const runtime = runtimeFor(fs, [cloud]);
    await runtime.run({ prompt: "I'm Sam." });
    cloud.say([{ text: "Hello again." }]);
    const before = cloud.requests.length;
    await runtime.run({ prompt: "hi" });
    expect(offeredIn(cloud, before)).not.toContain("finish_onboarding");
    expect(systemIn(cloud, before)).not.toContain("First-run setup");
  });
});

describe("onDeviceBrain", () => {
  const row = (id: string, local: boolean): ModelInfo => ({ id, label: id, class: "strong", local, supportsTools: true });
  const provider = (rows: ModelInfo[] | "throws", modelId?: string) =>
    ({
      id: "p",
      ...(modelId ? { modelId } : {}),
      models: async () => {
        if (rows === "throws") throw new Error("no catalogue");
        return rows;
      },
    }) as unknown as Parameters<typeof onDeviceBrain>[0];

  it("answers from the row the router named, else the row a single-model provider carries", async () => {
    const rows = [row("gemma", true), row("opus", false)];
    expect(await onDeviceBrain(provider(rows), "opus")).toBe(false);
    expect(await onDeviceBrain(provider(rows), "gemma")).toBe(true);
    expect(await onDeviceBrain(provider(rows, "opus"))).toBe(false);
  });

  it("is cloud only when every row is, and on-device for an empty, mixed or broken catalogue", async () => {
    expect(await onDeviceBrain(provider([row("a", false), row("b", false)]))).toBe(false);
    expect(await onDeviceBrain(provider([row("a", false), row("b", true)]))).toBe(true);
    expect(await onDeviceBrain(provider([]))).toBe(true);
    expect(await onDeviceBrain(provider("throws"))).toBe(true);
  });

  it("setupTableOf filters to the setup names only when narrow", () => {
    const all = ["read", "bash", "write", "finish_onboarding", "image_generate"];
    expect(setupTableOf(all, true)).toEqual(["read", "write", "finish_onboarding"]);
    expect(setupTableOf(all, false)).toEqual(all);
  });
});

describe("the work-first line", () => {
  it("rides the full interview only when the table is wider than the setup table", () => {
    const wide = buildFullRules({ onboarding: true, toolNames: ["read", "write", "bash", "finish_onboarding"] });
    const narrow = buildFullRules({ onboarding: true, toolNames: [...SETUP_TOOL_NAMES] });
    const brief = buildFullRules({ onboarding: true, onboardingBrief: true, toolNames: ["read", "bash"] });
    const done = buildFullRules({ onboarding: false, toolNames: ["read", "bash"] });
    expect(wide).toContain(SETUP_WORK_FIRST);
    expect(narrow).not.toContain(SETUP_WORK_FIRST);
    expect(brief).not.toContain(SETUP_WORK_FIRST);
    expect(done).not.toContain(SETUP_WORK_FIRST);
  });
});
