/**
 * "DRAFT WITH THE AGENT" — the hidden run behind the reply composer (2026-09-12).
 *
 *  1. **What the agent is told.** The person's message is one fixed sentence; the visitor's transcript,
 *     their contact, the website and the owner's published knowledge travel as RUN CONTEXT, which is
 *     the rule the handoff's contract note states ("a surface's context is run context, never the
 *     person's words"). A draft whose prompt carried a stranger's email would put it in the thread
 *     title of a thread nobody asked for.
 *  2. **Nothing lands in the sidebar.** A draft is not a thread. The session file is removed and the id
 *     is prefixed, so a list read after a draft has exactly what it had before.
 *  3. **Nothing lands in the person's own thread either.** The runtime has one event bus, so the
 *     draft's deltas reach the thread's reducer unless it is told not to look — and a stray bubble
 *     addressed to a stranger, sitting behind Back, is the worst version of this feature.
 *  4. **Nothing is sent.** The draft is text handed to a callback. The approve-before-send door is the
 *     owner's press on Send and this round does not move it.
 *
 * THE RIG is `website-thread.test.ts`'s, narrowed: the owned agent stood in for, the registry's wire
 * faked, this origin claimed.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { shallowRef } from "vue";
import { MemoryFs } from "@00/agent-fs";
import type { AgentEvent, RunOptions } from "@00/agent-runtime";
import type { InboxItem, InboxPage, RegistryResult } from "../src/registry/client.js";

interface Handle {
  id: string;
  peer: "local" | "sponsored" | "overblast" | "byok";
  provider: unknown;
  readiness: { ready: boolean; reason?: string; detail?: string };
}

const wire = { pages: [] as InboxPage[] };

const fake = {
  profile: { id: "iag_test", displayName: "Test" },
  fs: new MemoryFs(),
  settingsValue: { selected: "auto" } as Record<string, unknown>,
  handles: [] as Handle[],
  runs: [] as RunOptions[],
  contexts: [] as (string | null)[],
  listeners: [] as ((event: AgentEvent) => void)[],
  /** What the runtime says while a run is in flight. The default streams a two-part draft. */
  duringRun: async (): Promise<void> => {
    for (const listener of [...fake.listeners]) listener({ type: "agent_delta", text: "Yes, we ship " });
    for (const listener of [...fake.listeners]) listener({ type: "agent_message", text: "Yes, we ship to Ireland.", final: true });
  },
  runtime: {
    on(listener: (event: AgentEvent) => void) {
      fake.listeners.push(listener);
      return () => {
        fake.listeners = fake.listeners.filter((l) => l !== listener);
      };
    },
    async run(opts: RunOptions) {
      fake.runs.push(opts);
      // A real run writes its session file before the first token; this writes one too, because
      // whether the draft's file is gone afterwards is half of what this suite is about.
      await fake.fs.mkdir("sessions");
      await fake.fs.writeFile(`sessions/2026-09-12T00-00-00-000Z_${opts.sessionId}.jsonl`, "{}\n");
      await fake.duringRun();
      return {
        sessionId: opts.sessionId ?? "s1",
        text: "",
        steps: 1,
        usage: { inputTokens: 0, outputTokens: 0 },
        stopped: "final" as const,
        providerId: "local-litert",
      };
    },
    abort() {},
    async listSessions() {
      const entries = await fake.fs.readdir("sessions").catch(() => []);
      return entries
        .filter((e) => e.kind === "file")
        .map((e) => ({ id: e.name.replace(/^.*?_/, "").replace(/\.jsonl$/, ""), title: "x", updatedAt: 1 }));
    },
    async loadSession() {
      return [];
    },
  },
  setRunContext(text: string | null) {
    fake.contexts.push(text);
  },
  stopLocalLoads() {},
  settings: () => fake.settingsValue,
  async saveSettings(next: Record<string, unknown>) {
    fake.settingsValue = next;
  },
  async providers() {
    return fake.handles;
  },
  async refreshBrains() {
    return fake.handles;
  },
  localBrain: () => ({ choice: null, picker: false, base: "", available: false }),
  async localCatalog() {
    return { rows: [], base: "", source: "live" as const };
  },
  async localRowReadiness() {
    return { ready: false as const, reason: "download" as const };
  },
  async chooseLocalModel() {},
};

vi.mock("../src/state/agent.js", () => ({ agent: shallowRef(fake) }));

vi.mock("../src/registry/ref.js", () => ({
  ownRef: async () => "ia_test",
  readAppMemo: async () => ({ appId: "iaa_1", status: "claimed", origin: "https://shop.example", claimedAt: null }),
  writeAppMemo: async () => undefined,
  embedSnippet: () => "",
}));

vi.mock("../src/registry/client.js", () => ({
  createRegistryClient: () => ({
    async drainInbox(): Promise<RegistryResult<InboxPage>> {
      return { ok: true, value: wire.pages.shift() ?? { items: [], cursor: null } };
    },
    async presence(): Promise<RegistryResult<undefined>> {
      return { ok: true, value: undefined };
    },
  }),
}));

vi.mock("../src/registry/link-key.js", () => ({
  LinkKeyUnavailable: class extends Error {},
  linkIdentity: async () => ({ publicKeyB64u: "pub" }),
  linkKeyPossible: () => true,
  signWithLinkKey: async () => "sig",
}));

const { drainInbox, primeInbox, registryConversations, resetRegistryState } = await import("../src/state/registry.js");
const {
  draftBrainName,
  draftRefusal,
  draftReply,
  isDrafting,
  openWebsiteConversation,
  resetWebsiteThread,
} = await import("../src/state/website-thread.js");
const { busy, resetConversation, rows, startNewSession } = await import("../src/state/conversation.js");
const { refreshSessions, resetSessions, sessions, visibleSessions } = await import("../src/state/sessions.js");
const { resetConnections } = await import("../src/state/connections.js");
const { resetModelChoice } = await import("../src/state/model-choice.js");
const { DRAFT_PROMPT } = await import("../src/lib/inbox.js");

function item(over: Partial<InboxItem> = {}): InboxItem {
  return {
    mid: "iam_1",
    deviceId: "iad_a",
    kind: "message",
    text: "do you ship to Ireland?",
    contact: { name: "Ada Lovelace", email: "ada@example.com" },
    origin: "https://shop.example",
    page: "/delivery",
    transcript: JSON.stringify([
      { who: "me", text: "do you ship to Ireland?" },
      { who: "them", text: "let me ask the owner." },
    ]),
    createdAt: "2026-09-12T10:00:00.000Z",
    drainedAt: null,
    repliedAt: null,
    reply: null,
    ...over,
  };
}

async function arrive(...items: InboxItem[]): Promise<void> {
  wire.pages.push({ items, cursor: items[items.length - 1]?.createdAt ?? null });
  await drainInbox();
}

beforeEach(async () => {
  resetRegistryState();
  resetWebsiteThread();
  resetConversation();
  resetConnections();
  resetModelChoice();
  resetSessions();
  fake.fs = new MemoryFs();
  fake.handles = [{ id: "local", peer: "local", provider: null, readiness: { ready: true } }];
  fake.runs = [];
  fake.contexts = [];
  fake.listeners = [];
  fake.settingsValue = { selected: "auto" };
  wire.pages = [];
  await primeInbox();
});

describe("what the agent is told in order to draft a reply", () => {
  it("sends ONE fixed sentence as the message, and everything else as run context", async () => {
    await arrive(item());
    await openWebsiteConversation("iad_a");
    const seen: string[] = [];
    await draftReply((text) => seen.push(text));

    expect(fake.runs).toHaveLength(1);
    // 1. The person's message is the app asking, and nothing else — no transcript, no email, no
    //    paragraph of ours pretending somebody typed it.
    expect(fake.runs[0].prompt).toBe(DRAFT_PROMPT);
    expect(fake.runs[0].prompt).not.toContain("ada@example.com");
    expect(fake.runs[0].prompt).not.toContain("Ireland");

    // 2. Everything travelled as CONTEXT.
    const context = fake.contexts.find((c) => c?.includes("drafting a reply on behalf of the owner")) ?? "";
    expect(context).toContain("The website: shop.example (page /delivery)");
    expect(context).toContain("Ada Lovelace · ada@example.com");
    expect(context).toContain("Visitor: do you ship to Ireland?");
    expect(context).toContain("Site agent: let me ask the owner.");
    expect(context).toContain("- (message) do you ship to Ireland?");
    // 3. And the one line that changes what comes back.
    expect(context).toContain("answer in the visitor's language; be brief; do not promise what you cannot know");
    expect(context).toContain("The owner reads your draft in an editable field and presses Send");
  });

  it("carries the owner's published knowledge when the agent has any, and drafts without it when not", async () => {
    await fake.fs.mkdir("workspace/public");
    await fake.fs.writeFile("workspace/public/FAQ.md", "We ship to Ireland in three days.");
    // A private file is NOT knowledge: `workspace/public/` is the whole bridge.
    await fake.fs.mkdir("workspace/memory");
    await fake.fs.writeFile("workspace/memory/PRIVATE.md", "the margin is 41%");
    await arrive(item());
    await openWebsiteConversation("iad_a");
    await draftReply(() => undefined);
    const context = fake.contexts.find((c) => c?.includes("drafting a reply")) ?? "";
    expect(context).toContain("The owner's published knowledge for this site:");
    expect(context).toContain("--- FAQ.md ---");
    expect(context).toContain("We ship to Ireland in three days.");
    expect(context).not.toContain("41%");
  });

  it("puts back the run context it found, so a task thread's context is not taken away by a draft", async () => {
    const { setRunContext, currentRunContext } = await import("../src/state/conversation.js");
    setRunContext("the task's own context");
    await arrive(item());
    await openWebsiteConversation("iad_a");
    await draftReply(() => undefined);
    expect(currentRunContext()).toBe("the task's own context");
  });
});

describe("the draft as it arrives", () => {
  it("streams into the callback — the delta adds, the whole message replaces", async () => {
    await arrive(item());
    await openWebsiteConversation("iad_a");
    const seen: string[] = [];
    await draftReply((text) => seen.push(text));
    expect(seen).toEqual(["Yes, we ship ", "Yes, we ship to Ireland."]);
  });

  it("says which brain wrote it, in the picker's own words and never a provider id", async () => {
    await arrive(item());
    await openWebsiteConversation("iad_a");
    await draftReply(() => undefined);
    // The runtime stamps `local-litert`; a person is told "Local AI", which is what they chose.
    expect(draftBrainName.value).toBe("Local AI");
    expect(draftRefusal.value).toBeNull();
  });

  it("is busy while it runs, so the face shimmers and the composer knows", async () => {
    await arrive(item());
    await openWebsiteConversation("iad_a");
    let busyMidRun: boolean | null = null;
    fake.duringRun = async () => {
      busyMidRun = busy.value;
      for (const listener of [...fake.listeners]) listener({ type: "agent_message", text: "Yes.", final: true });
    };
    const running = draftReply(() => undefined);
    await running;
    expect(busyMidRun).toBe(true);
    expect(busy.value).toBe(false);
    expect(isDrafting.value).toBe(false);
  });

  it("refuses in the app's own readiness words when no brain can start, and runs nothing", async () => {
    fake.handles = [{ id: "local", peer: "local", provider: null, readiness: { ready: false, reason: "unsupported", detail: "needs WebGPU" } }];
    await arrive(item());
    await openWebsiteConversation("iad_a");
    await draftReply(() => undefined);
    expect(fake.runs).toHaveLength(0);
    // `noBrainReason`'s sentence, not a second wording of it.
    expect(draftRefusal.value).toContain("No brain can answer yet");
    expect(draftRefusal.value).toContain("needs WebGPU");
  });

  it("writes nowhere once the person has walked to another conversation", async () => {
    await arrive(item(), item({ mid: "iam_2", deviceId: "iad_b", text: "hello", createdAt: "2026-09-12T10:01:00.000Z" }));
    await openWebsiteConversation("iad_a");
    const seen: string[] = [];
    fake.duringRun = async () => {
      // The person opens the other visitor's thread while the draft is still streaming.
      await openWebsiteConversation("iad_b");
      for (const listener of [...fake.listeners]) listener({ type: "agent_message", text: "Yes, we ship to Ireland.", final: true });
    };
    await draftReply((text) => seen.push(text));
    expect(seen).toEqual([]);
  });
});

describe("a draft is not a thread", () => {
  it("leaves nothing in the sessions list, and no file behind", async () => {
    await arrive(item());
    await openWebsiteConversation("iad_a");
    await refreshSessions();
    expect(sessions.value).toEqual([]);
    await draftReply(() => undefined);
    // The run wrote a session file (the fake does what the real runtime does) and it is gone again.
    expect(await fake.fs.readdir("sessions")).toEqual([]);
    await refreshSessions();
    expect(sessions.value).toEqual([]);
  });

  it("is dropped from the list by its id too, for the tab that closed mid-draft", () => {
    // The delete is best effort; the prefix is what keeps the sidebar honest when it never happened.
    expect(
      visibleSessions([
        { id: "0192abcd-1111-7000-8000-000000000001", title: "Ship the landing page", updatedAt: 2 },
        { id: "hidden.0192abcd-1111-7000-8000-000000000002", title: "Draft a reply to this visitor.", updatedAt: 1 },
      ]).map((row) => row.title),
    ).toEqual(["Ship the landing page"]);
  });

  it("puts not one row in the person's own thread", async () => {
    startNewSession();
    await arrive(item());
    await openWebsiteConversation("iad_a");
    await draftReply(() => undefined);
    // The runtime has ONE event bus, so this is the assertion that the thread was told not to look.
    expect(rows.value).toEqual([]);
  });

  it("sends nothing to the visitor: the draft is text, and Send is a human press", async () => {
    await arrive(item());
    await openWebsiteConversation("iad_a");
    await draftReply(() => undefined);
    const conversation = registryConversations.value[0];
    expect(conversation.items[0].reply).toBeNull();
    expect(conversation.items[0].repliedAt).toBeNull();
  });
});
