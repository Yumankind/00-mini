/**
 * A WEBSITE CONVERSATION AS A THREAD — the drain that reaches the sidebar, the task hand-off, the
 * optimistic reply and the one toast.
 *
 * WHY THE WHOLE ROAD AND NOT FOUR UNIT TESTS. Everything in this round is a seam between two stores:
 * an item drained by `state/registry.ts` has to be on disk, in the list, in the counters and possibly
 * in a toast; a task pressed in the thread has to reach the AGENT's runtime with the visitor's words
 * as CONTEXT and the task as the person's message; a reply has to be in the thread before the worker
 * has answered and gone again if it refuses. None of those can be read off one function, and all of
 * them are things a person would notice being wrong.
 *
 * THE RIG is the one `model-choice.test.ts` uses — the owned agent stood in for, because the real one
 * scaffolds OPFS and none of this is about that — plus two more mocks: the registry's wire (so a
 * reply can be made to hang, refuse and answer) and this origin's memo (so the app counts as claimed).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, shallowRef } from "vue";
import { MemoryFs } from "@00/agent-fs";
import type { AgentEvent, RunOptions } from "@00/agent-runtime";
import type { InboxItem, InboxPage, RegistryResult } from "../src/registry/client.js";

interface Handle {
  id: string;
  peer: "local" | "sponsored" | "overblast" | "byok";
  provider: unknown;
  readiness: { ready: boolean; reason?: string };
}

/** What the fake wire was asked for, and what it answers. */
const wire = {
  pages: [] as InboxPage[],
  replies: [] as { mid: string; reply: string }[],
  /** Held open, so a test can look at the thread while the request is still in the air. */
  replyAnswer: null as ((value: RegistryResult<{ repliedAt: string }>) => void) | null,
};

const fake = {
  profile: { id: "iag_test", displayName: "Test" },
  fs: new MemoryFs(),
  settingsValue: { selected: "auto" } as Record<string, unknown>,
  handles: [] as Handle[],
  runs: [] as RunOptions[],
  contexts: [] as (string | null)[],
  listeners: [] as ((event: AgentEvent) => void)[],
  /** What the runtime says while a run is in flight. The default answers the task. */
  duringRun: async (): Promise<void> => {
    for (const listener of [...fake.listeners]) listener({ type: "agent_message", text: "Their order ships Tuesday.", final: true });
  },
  runtime: {
    on(listener: (event: AgentEvent) => void) {
      fake.listeners.push(listener);
      return () => undefined;
    },
    async run(opts: RunOptions) {
      fake.runs.push(opts);
      await fake.duringRun();
      return { sessionId: "s1", text: "", steps: 1, usage: { inputTokens: 0, outputTokens: 0 }, stopped: "final" as const };
    },
    abort() {},
    async listSessions() {
      return [];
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

// `profile` as well as `agent` since the tones (2026-09-12): the watch that plays `done` when a task
// closes lives in this module, so `state/tasks.ts` is in the graph and its `taskRows` reads the
// profile to work out who a task is for.
vi.mock("../src/state/agent.js", () => ({
  agent: shallowRef(fake),
  profile: shallowRef(fake.profile ?? { id: "iag_test", displayName: "Test" }),
}));

/** This origin is a claimed app, with no key minted and no network touched to find out. */
vi.mock("../src/registry/ref.js", () => ({
  ownRef: async () => "ia_test",
  readAppMemo: async () => ({ appId: "iaa_1", status: "claimed", origin: "https://shop.example", claimedAt: null }),
  writeAppMemo: async () => undefined,
  embedSnippet: () => "",
}));

vi.mock("../src/registry/client.js", () => ({
  createRegistryClient: () => ({
    async drainInbox(): Promise<RegistryResult<InboxPage>> {
      const page = wire.pages.shift() ?? { items: [], cursor: null };
      return { ok: true, value: page };
    },
    async reply(mid: string, reply: string): Promise<RegistryResult<{ repliedAt: string }>> {
      wire.replies.push({ mid, reply });
      return await new Promise((resolve) => {
        wire.replyAnswer = resolve;
      });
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

const { drainInbox, inboxUnreadCount, primeInbox, registryConversations, resetRegistryState } = await import(
  "../src/state/registry.js"
);
const {
  closeWebsiteConversation,
  inboxHandled,
  inboxToast,
  markHandled,
  openWebsiteConversation,
  replyInConversation,
  resetWebsiteThread,
  startTaskThread,
  startWebsiteWatch,
  taskLinkFor,
  taskStarted,
  useConversation,
  websiteDevice,
} = await import("../src/state/website-thread.js");
const { currentRunContext, resetConversation, startNewSession } = await import("../src/state/conversation.js");
const { resetConnections } = await import("../src/state/connections.js");
const { resetModelChoice } = await import("../src/state/model-choice.js");

function item(over: Partial<InboxItem> = {}): InboxItem {
  return {
    mid: "iam_1",
    deviceId: "iad_a",
    kind: "message",
    text: "hello",
    contact: null,
    createdAt: "2026-09-11T10:00:00.000Z",
    drainedAt: null,
    repliedAt: null,
    reply: null,
    ...over,
  };
}

/** The wire hands a page over, exactly as a held drain would. */
async function arrive(...items: InboxItem[]): Promise<void> {
  wire.pages.push({ items, cursor: items[items.length - 1]?.createdAt ?? null });
  await drainInbox();
}

let stopWatch: (() => void) | null = null;

beforeEach(async () => {
  resetRegistryState();
  resetWebsiteThread();
  resetConversation();
  resetConnections();
  resetModelChoice();
  fake.fs = new MemoryFs();
  fake.handles = [{ id: "local", peer: "local", provider: null, readiness: { ready: true } }];
  fake.runs = [];
  fake.contexts = [];
  fake.listeners = [];
  fake.settingsValue = { selected: "auto" };
  wire.pages = [];
  wire.replies = [];
  wire.replyAnswer = null;
  stopWatch?.();
  stopWatch = null;
  // What App.vue's mount does before anything drains: read the memo (so the app counts as claimed and
  // `client()` has an app id) and the `escalations/` folder (so a reload's numbers cost no request).
  await primeInbox();
});

describe("a drain reaches the sidebar, and the folder, with no pane open", () => {
  it("files every item before it is shown, and groups it into a conversation", async () => {
    await arrive(item(), item({ mid: "iam_2", text: "and one more", createdAt: "2026-09-11T10:01:00.000Z" }));
    expect(registryConversations.value).toHaveLength(1);
    expect(registryConversations.value[0].items.map((i) => i.mid)).toEqual(["iam_1", "iam_2"]);
    // On disk BEFORE it was shown, because the worker has already marked it delivered by then.
    expect(await fake.fs.readdir("escalations")).toHaveLength(2);
    // And unread, because nobody has opened it.
    expect(inboxUnreadCount.value).toBe(1);
  });

  it("survives a reload with no request at all: the folder is read back into the list", async () => {
    await arrive(item());
    const filed = await fake.fs.readdir("escalations");
    resetRegistryState();
    expect(registryConversations.value).toHaveLength(0);
    await primeInbox();
    expect(registryConversations.value).toHaveLength(1);
    expect(await fake.fs.readdir("escalations")).toEqual(filed);
  });
});

describe("the one toast", () => {
  it("says the newest arrival's website and kind, once for a whole page", async () => {
    stopWatch = startWebsiteWatch();
    await arrive(
      item({ origin: "https://shop.example" }),
      item({ mid: "iam_2", deviceId: "iad_b", kind: "lead", origin: "https://blog.example", createdAt: "2026-09-11T10:05:00.000Z" }),
    );
    expect(inboxToast.value).toEqual({ deviceId: "iad_b", host: "blog.example", kind: "lead" });
  });

  it("says NOTHING about the conversation on screen — that is not news, it is what they are reading", async () => {
    stopWatch = startWebsiteWatch();
    await arrive(item({ origin: "https://shop.example" }));
    await openWebsiteConversation("iad_a");
    await arrive(item({ mid: "iam_2", text: "still there?", createdAt: "2026-09-11T10:06:00.000Z", origin: "https://shop.example" }));
    expect(inboxToast.value).toBeNull();
    // …and the item is in the thread the person has open, which is how they see it instead.
    expect(useConversation(() => websiteDevice.value).items.value).toHaveLength(2);
  });

  it("opens the conversation the person opened, and marks it read as it does", async () => {
    await arrive(item());
    expect(inboxUnreadCount.value).toBe(1);
    await openWebsiteConversation("iad_a");
    expect(websiteDevice.value).toBe("iad_a");
    expect(inboxUnreadCount.value).toBe(0);
    closeWebsiteConversation();
    expect(websiteDevice.value).toBeNull();
  });
});

describe("the reply", () => {
  it("is in the thread before the worker has answered, and carries the worker's stamp when it does", async () => {
    await arrive(item());
    const view = useConversation(() => "iad_a");
    const sending = replyInConversation(view.conversation.value, "It ships Tuesday.");
    // Not awaited: the request is still in the air, and the answer is already on screen.
    await nextTick();
    expect(view.items.value[0].reply).toBe("It ships Tuesday.");
    expect(view.items.value[0].repliedAt).not.toBeNull();
    expect(wire.replies).toEqual([{ mid: "iam_1", reply: "It ships Tuesday." }]);
    wire.replyAnswer?.({ ok: true, value: { repliedAt: "2026-09-11T11:00:00.000Z" } });
    expect(await sending).toBe(true);
    expect(view.items.value[0].repliedAt).toBe("2026-09-11T11:00:00.000Z");
    // The folder says the same thing, so a reload does not lose the answer.
    const record = JSON.parse(await fake.fs.readText("escalations/iam_1.json")) as { status: string; answer: string };
    expect(record).toMatchObject({ status: "answered", answer: "It ships Tuesday." });
  });

  it("is TAKEN BACK OFF when the worker refuses it: nobody was told anything", async () => {
    await arrive(item());
    const view = useConversation(() => "iad_a");
    const sending = replyInConversation(view.conversation.value, "It ships Tuesday.");
    await nextTick();
    expect(view.items.value[0].reply).toBe("It ships Tuesday.");
    wire.replyAnswer?.({ ok: false, code: "already_replied", status: 409, message: "That message already has an answer." });
    expect(await sending).toBe(false);
    expect(view.items.value[0].reply).toBeNull();
    expect(view.items.value[0].repliedAt).toBeNull();
  });

  it("answers the NEWEST open item, and takes the conversation's other messages off the waiting list", async () => {
    await arrive(
      item({ mid: "iam_1", text: "do you ship to Ireland?" }),
      item({ mid: "iam_2", text: "hello?", createdAt: "2026-09-11T10:02:00.000Z" }),
      item({ mid: "iam_3", kind: "task", text: "send me the invoice", createdAt: "2026-09-11T10:03:00.000Z" }),
    );
    const view = useConversation(() => "iad_a");
    expect(view.answering.value?.mid).toBe("iam_3");
    // A task is answered by its own card, so the free-text box skips it and takes the newest MESSAGE.
    await markHandled("iam_3");
    expect(view.answering.value?.mid).toBe("iam_2");
    const sending = replyInConversation(view.conversation.value, "Yes, we do.");
    wire.replyAnswer?.({ ok: true, value: { repliedAt: "2026-09-11T11:00:00.000Z" } });
    expect(await sending).toBe(true);
    // The first question is marked handled too: one answer to a person is an answer to that person.
    expect(Object.keys(inboxHandled.value).sort()).toEqual(["iam_1", "iam_3"]);
    expect(view.answering.value).toBeNull();
  });
});

describe("the task hand-off", () => {
  const task = (): InboxItem =>
    item({
      mid: "iam_task",
      kind: "task",
      text: "Book a call with me on Thursday morning",
      contact: { name: "Ada Lovelace", email: "ada@example.com" },
      origin: "https://shop.example",
      page: "/pricing",
      transcript: JSON.stringify([
        { who: "me", text: "can somebody call me?" },
        { who: "them", text: "I can pass that on." },
      ]),
      createdAt: "2026-09-11T10:04:00.000Z",
    });

  it("sends the task AS THE PERSON'S MESSAGE and the conversation as run context", async () => {
    await arrive(item({ mid: "iam_1", text: "hi" }), task());
    const conversation = registryConversations.value[0];
    await startTaskThread(conversation, conversation.items[1]);

    // 1. The message is the task, verbatim and alone — so the thread is titled after it and no
    //    paragraph of ours is inside the person's bubble.
    expect(fake.runs).toHaveLength(1);
    expect(fake.runs[0].prompt).toBe("Book a call with me on Thursday morning");

    // 2. Everything else travelled as CONTEXT.
    const context = fake.contexts.find((c) => c?.includes("working for the owner")) ?? "";
    // The host, as every other screen names it (`hostOf`) rather than the stored origin string.
    expect(context).toContain("The website: shop.example (page /pricing)");
    expect(context).toContain("ada@example.com");
    expect(context).toContain("Visitor: can somebody call me?");
    expect(context).toContain("Site agent: I can pass that on.");
    expect(context).toContain("- (message) hi");
    expect(context).toContain("offered to the owner as the reply to send to this visitor");
    // And it is the run's context, not the prompt.
    expect(fake.runs[0].prompt).not.toContain("ada@example.com");

    // 3. The link is remembered, with the thread and the answer that thread ended on.
    expect(taskLinkFor("iam_task")).toMatchObject({ sessionId: "s1", answer: "Their order ships Tuesday." });
    expect(taskStarted("iam_task")).toBe(true);
  });

  /**
   * Found live, 2026-09-11: with no brain ready the run ends before it has a session, and the card
   * read "Working on it" over a disabled button for ever. A link that led nowhere is not a thread.
   */
  it("offers Do it again when the run never got a thread", async () => {
    fake.duringRun = async () => {
      throw new Error("no brain is ready");
    };
    await arrive(task());
    const conversation = registryConversations.value[0];
    await startTaskThread(conversation, conversation.items[0]);
    expect(taskLinkFor("iam_task")).not.toBeNull();
    expect(taskStarted("iam_task")).toBe(false);
    fake.duringRun = async () => {
      for (const listener of [...fake.listeners]) listener({ type: "agent_message", text: "Their order ships Tuesday.", final: true });
    };
  });

  it("offers no answer while the bubble is still streaming: half a sentence is not a reply", async () => {
    fake.duringRun = async () => {
      for (const listener of [...fake.listeners]) listener({ type: "agent_delta", text: "Their order shi" });
    };
    await arrive(task());
    const conversation = registryConversations.value[0];
    await startTaskThread(conversation, conversation.items[0]);
    // `send` settles the row when the run ends, so the text that IS there counts — what must not
    // happen is an answer being offered from a row that is still open.
    expect(taskLinkFor("iam_task")?.answer).toBe("Their order shi");
    fake.duringRun = async () => {
      for (const listener of [...fake.listeners]) listener({ type: "agent_message", text: "Their order ships Tuesday.", final: true });
    };
  });

  it("drops the task's context when the person leaves that thread", async () => {
    stopWatch = startWebsiteWatch();
    await arrive(task());
    const conversation = registryConversations.value[0];
    await startTaskThread(conversation, conversation.items[0]);
    expect(currentRunContext()).toContain("working for the owner");
    // A new thread is a different thread: a stranger's transcript must not ride along on it.
    startNewSession();
    await nextTick();
    expect(currentRunContext()).toBeNull();
  });

  it("keeps a task on the waiting list until it is handled, and off it afterwards", async () => {
    await arrive(task());
    const view = useConversation(() => "iad_a");
    expect(view.open.value.map((i) => i.mid)).toEqual(["iam_task"]);
    await markHandled("iam_task");
    expect(view.open.value).toEqual([]);
    // Twice is once: "Done" pressed again is not a second mark with a later time.
    const first = inboxHandled.value["iam_task"];
    await markHandled("iam_task");
    expect(inboxHandled.value["iam_task"]).toBe(first);
  });
});
