/**
 * THE SEAM: a drained item, the three channels, and the counters that move anyway (2026-09-12).
 *
 * `notifications.test.ts` holds the decision as a pure function. This holds the thing a unit test
 * cannot: that `startWebsiteWatch`'s arrival listener asks it, obeys the answer, and — the half that
 * makes the checkboxes safe to offer at all — that a kind a person switched off still lands in the
 * inbox, on disk, and in the number on the sidebar. "Do not interrupt me about leads" is not "hide my
 * leads", and a screen that confused the two would lose somebody a customer.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { shallowRef } from "vue";
import { MemoryFs } from "@00/agent-fs";
import type { AgentEvent } from "@00/agent-runtime";
import type { InboxItem, InboxPage, RegistryResult } from "../src/registry/client.js";

const wire = { pages: [] as InboxPage[] };

const fake = {
  profile: { id: "iag_test", displayName: "Test" },
  fs: new MemoryFs(),
  settingsValue: { selected: "auto" } as Record<string, unknown>,
  runtime: {
    on: (_listener: (event: AgentEvent) => void) => () => undefined,
    async run() {
      return { sessionId: "s1", text: "", steps: 0, usage: { inputTokens: 0, outputTokens: 0 }, stopped: "final" as const };
    },
    abort() {},
    async listSessions() {
      return [];
    },
    async loadSession() {
      return [];
    },
  },
  setRunContext() {},
  stopLocalLoads() {},
  settings: () => fake.settingsValue,
  async saveSettings() {},
  async providers() {
    return [];
  },
  async refreshBrains() {
    return [];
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

/**
 * `profile` AS WELL AS `agent` SINCE THE TONES (2026-09-12).
 *
 * The watch that plays `done` when a task closes lives in `state/website-thread.ts` (there is an
 * import cycle the other way round, and that module says so), which pulls `state/tasks.ts` into this
 * file's graph — and its `taskRows` computed reads `profile` to work out who a task is for. A mock
 * missing it is an unhandled rejection out of a computed, not a failing assertion.
 */
vi.mock("../src/state/agent.js", () => ({
  agent: shallowRef(fake),
  profile: shallowRef(fake.profile),
}));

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

/** The store's own KV, in memory, so a switch set here is read back the way the app reads it. */
const kv = new Map<string, unknown>();
vi.mock("../src/lib/kv.js", async (original) => {
  const real = (await original()) as Record<string, unknown>;
  return {
    ...real,
    kvGet: async (key: string) => kv.get(key) ?? null,
    kvSet: async (key: string, value: unknown) => void kv.set(key, value),
    kvDelete: async (key: string) => void kv.delete(key),
  };
});

const { drainInbox, inboxUnreadCount, primeInbox, registryConversations, resetRegistryState } = await import(
  "../src/state/registry.js"
);
const { AGEING_TICK_MS, inboxToast, openWebsiteConversation, resetWebsiteThread, startWebsiteWatch } =
  await import("../src/state/website-thread.js");
const {
  companionSound,
  noteInteraction,
  noteTyping,
  previewTone,
  primeNotifications,
  resetNotifications,
  setNotifyKind,
  setNotifySound,
  setNotifyTone,
} = await import("../src/state/notifications.js");
const { resetConversation } = await import("../src/state/conversation.js");
const { resetConnections } = await import("../src/state/connections.js");
const { resetModelChoice } = await import("../src/state/model-choice.js");

function item(over: Partial<InboxItem> = {}): InboxItem {
  return {
    mid: "iam_1",
    deviceId: "iad_a",
    kind: "message",
    text: "do you ship to Ireland?",
    contact: null,
    origin: "https://shop.example",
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

let stopWatch: (() => void) | null = null;

// -- The tone spy -------------------------------------------------------------------------------

/**
 * WHAT THE OSCILLATORS WERE ASKED FOR - the only assertion a node test can make about a sound.
 *
 * The state module builds its player with the default constructor, which reads
 * `globalThis.AudioContext`, so a stub here IS the app's audio. `heard` is the list of frequencies,
 * which is enough to name the motif: no two of the eight start the same way and none is the same
 * length.
 */
let heard: number[] = [];

function stubAudio(): void {
  heard = [];
  vi.stubGlobal(
    "AudioContext",
    class {
      currentTime = 0;
      destination = {};
      state = "running";
      createOscillator() {
        return {
          type: "",
          frequency: { value: 0 },
          connect(this: { frequency: { value: number } }) {
            heard.push(this.frequency.value);
          },
          start() {},
          stop() {},
        };
      }
      createGain() {
        return {
          connect() {},
          gain: {
            value: 0,
            setValueAtTime() {},
            linearRampToValueAtTime() {},
            exponentialRampToValueAtTime() {},
          },
        };
      }
      resume() {}
      close() {}
    },
  );
}

/** `document.hidden`, which node does not have: the tab the person is not looking at. */
function hideTab(): void {
  vi.stubGlobal("document", { hidden: true });
}

beforeEach(async () => {
  stopWatch?.();
  stopWatch = null;
  vi.unstubAllGlobals();
  stubAudio();
  resetRegistryState();
  resetWebsiteThread();
  resetNotifications();
  resetConversation();
  resetConnections();
  resetModelChoice();
  kv.clear();
  fake.fs = new MemoryFs();
  wire.pages = [];
  await primeInbox();
  await primeNotifications();
});

describe("an arrival, through the switches", () => {
  it("shows the toast for a kind that is on, in a tab somebody is looking at", async () => {
    stopWatch = startWebsiteWatch();
    await arrive(item({ kind: "lead" }));
    expect(inboxToast.value).toEqual({ deviceId: "iad_a", host: "shop.example", kind: "lead" });
  });

  it("says nothing for a kind that is off — and counts it exactly the same", async () => {
    await setNotifyKind("lead", false);
    stopWatch = startWebsiteWatch();
    await arrive(item({ kind: "lead" }));
    expect(inboxToast.value).toBeNull();
    // The whole point of the checkbox: the lead is here, on disk, and in the badge.
    expect(registryConversations.value).toHaveLength(1);
    expect(registryConversations.value[0].kind).toBe("lead");
    expect(await fake.fs.readdir("escalations")).toHaveLength(1);
    expect(inboxUnreadCount.value).toBe(1);
  });

  it("still says nothing about the conversation on screen, whatever the switches say", async () => {
    await setNotifySound(true);
    stopWatch = startWebsiteWatch();
    await arrive(item());
    await openWebsiteConversation("iad_a");
    await arrive(item({ mid: "iam_2", text: "still there?", createdAt: "2026-09-12T10:06:00.000Z" }));
    expect(inboxToast.value).toBeNull();
  });

  it("lets one item of a page speak for it, and it is the newest one elsewhere", async () => {
    stopWatch = startWebsiteWatch();
    await arrive(
      item(),
      item({ mid: "iam_2", deviceId: "iad_b", kind: "task", origin: "https://blog.example", createdAt: "2026-09-12T10:05:00.000Z" }),
    );
    expect(inboxToast.value).toEqual({ deviceId: "iad_b", host: "blog.example", kind: "task" });
  });

  it("remembers the switches across a reload of the store", async () => {
    await setNotifyKind("message", false);
    resetNotifications();
    await primeNotifications();
    stopWatch = startWebsiteWatch();
    await arrive(item());
    expect(inboxToast.value).toBeNull();
    expect(inboxUnreadCount.value).toBe(1);
  });
});

/**
 * THE EIGHT TONES, THROUGH THE SEAM (2026-09-12).
 *
 * `tones.test.ts` holds the palette and the rule as pure functions. This holds the thing a unit test
 * cannot: that a drained item picks the right motif out of the table, that the rule is applied to it
 * on the way, that the settings screen's Play button is the one path around the rule, and that the
 * door the avatar work calls goes through exactly the same gate as everything else.
 */
describe("the eight tones, on a real arrival", () => {
  const E5 = 659.25;
  const A5 = 880;
  const G5 = 783.99;
  const E6 = 1318.51;

  it("plays the soft one for a lead, on another thread, with nobody touching the machine", async () => {
    await setNotifySound(true);
    stopWatch = startWebsiteWatch();
    await arrive(item({ kind: "lead", text: "ada@example.com" }));
    // One note, G5: a lead is somebody who left their details and went away.
    expect(heard).toEqual([G5]);
  });

  it("plays the ordinary tick for a task and for an ordinary message", async () => {
    await setNotifySound(true);
    stopWatch = startWebsiteWatch();
    await arrive(item({ kind: "task", text: "book me a slot" }));
    expect(heard).toEqual([E5, A5]);
  });

  it("plays the urgent one for a visitor who asked for a person, in a tab somebody is looking at", async () => {
    await setNotifySound(true);
    stopWatch = startWebsiteWatch();
    // No `document` in this environment, so the tab counts as visible: `needsPerson` is one of the
    // two that may speak into a tab somebody is looking at, as long as they are on another thread.
    await arrive(item({ text: "can I speak to a human please" }));
    expect(heard).toEqual([E5, A5, E6]);
  });

  it("says nothing about the conversation on screen, however urgent the words are", async () => {
    await setNotifySound(true);
    stopWatch = startWebsiteWatch();
    await arrive(item());
    await openWebsiteConversation("iad_a");
    heard = [];
    await arrive(
      item({ mid: "iam_2", text: "I need to speak to a person", createdAt: "2026-09-12T10:06:00.000Z" }),
    );
    expect(heard).toEqual([]);
    expect(inboxToast.value).toBeNull();
  });

  it("says nothing while somebody is typing, and the item still lands and is still counted", async () => {
    await setNotifySound(true);
    noteTyping("half a sentence to this visi");
    stopWatch = startWebsiteWatch();
    await arrive(item({ text: "urgent, call me" }));
    expect(heard).toEqual([]);
    // The whole point: a keystroke buys silence, not a lost message.
    expect(registryConversations.value).toHaveLength(1);
    expect(inboxUnreadCount.value).toBe(1);
  });

  it("makes the quiet kinds wait for stillness in a visible tab, and lets a hidden one hear them", async () => {
    await setNotifySound(true);
    noteInteraction();
    stopWatch = startWebsiteWatch();
    await arrive(item({ kind: "lead" }));
    // Visible, and the person moved the mouse a moment ago: a lead is not worth interrupting that.
    expect(heard).toEqual([]);

    hideTab();
    await arrive(item({ mid: "iam_2", kind: "lead", deviceId: "iad_b", createdAt: "2026-09-12T10:06:00.000Z" }));
    expect(heard).toEqual([G5]);
  });

  it("is silent about a tone whose checkbox is off, and loud about the next one that is on", async () => {
    await setNotifySound(true);
    await setNotifyTone("leadSent", false);
    stopWatch = startWebsiteWatch();
    await arrive(item({ kind: "lead" }));
    expect(heard).toEqual([]);
    expect(registryConversations.value).toHaveLength(1);
    expect(inboxUnreadCount.value).toBe(1);

    await arrive(item({ mid: "iam_2", deviceId: "iad_b", text: "I want a refund", createdAt: "2026-09-12T10:06:00.000Z" }));
    expect(heard).toEqual([E5, A5, E6]);
  });

  it("says nothing at all with the master switch off, whatever the checkboxes say", async () => {
    stopWatch = startWebsiteWatch();
    await arrive(item({ text: "urgent" }));
    expect(heard).toEqual([]);
  });

  it("puts the avatar's own reactions through exactly the same gate", async () => {
    await setNotifySound(true);
    // A4 then E5: the companion waking up, the quietest thing in the table.
    companionSound("wake");
    expect(heard).toEqual([440, E5]);

    heard = [];
    noteTyping("mid-sentence");
    companionSound("nudge");
    expect(heard).toEqual([]);
  });

  it("lets the settings screen's Play button through every rule, because the person just asked", async () => {
    await setNotifySound(true);
    noteTyping("mid-sentence");
    noteInteraction();
    // Typing, a visible tab, and no gap served: the rule refuses all three, and the preview does not.
    expect(previewTone("error")).toBe(true);
    expect(heard).toEqual([A5, E5, 523.25]);
    // Twice in a row, too. A preview that refused would read as a broken button.
    heard = [];
    expect(previewTone("error")).toBe(true);
    expect(heard).toEqual([A5, E5, 523.25]);
  });
});

/**
 * THREE MINUTES WITH NOBODY'S ANSWER ON IT — the second, louder piece of news about one item.
 *
 * The arrival already made its sound and it was the ordinary tick. What has changed since is that
 * somebody is still waiting, which is the one thing in this app worth a second sound about the same
 * message — and the reason `needsPerson` is a motif rather than a louder `arrival`.
 */
describe("an item nobody has answered for three minutes", () => {
  const E5 = 659.25;
  const A5 = 880;
  const E6 = 1318.51;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("says so once, and then stops saying it", async () => {
    await setNotifySound(true);
    stopWatch = startWebsiteWatch();
    await arrive(item({ createdAt: new Date(Date.now() - 200_000).toISOString() }));
    heard = [];

    await vi.advanceTimersByTimeAsync(AGEING_TICK_MS);
    expect(heard).toEqual([E5, A5, E6]);

    // Still unanswered, still three minutes old, ten more ticks. The threshold is crossed once.
    heard = [];
    await vi.advanceTimersByTimeAsync(AGEING_TICK_MS * 10);
    expect(heard).toEqual([]);
    vi.useRealTimers();
  });

  it("says nothing about an item that is not old enough yet", async () => {
    await setNotifySound(true);
    stopWatch = startWebsiteWatch();
    await arrive(item({ createdAt: new Date(Date.now() - 10_000).toISOString() }));
    heard = [];
    await vi.advanceTimersByTimeAsync(AGEING_TICK_MS);
    expect(heard).toEqual([]);
    vi.useRealTimers();
  });

  it("says nothing about the conversation the person has open", async () => {
    await setNotifySound(true);
    stopWatch = startWebsiteWatch();
    await arrive(item({ createdAt: new Date(Date.now() - 200_000).toISOString() }));
    await openWebsiteConversation("iad_a");
    heard = [];
    await vi.advanceTimersByTimeAsync(AGEING_TICK_MS);
    expect(heard).toEqual([]);
    vi.useRealTimers();
  });
});
