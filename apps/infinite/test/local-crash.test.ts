/**
 * THE CRASH LATCH (2026-09-12) — the other half of the iPhone fix.
 *
 * The memory gate stops a row that cannot fit from being offered; this stops a load that took the
 * tab down from being tried a third time, which is what turned one crash into Safari's "A problem
 * repeatedly occurred". Its whole mechanism is "what was written BEFORE survives a process that is
 * killed", so the interesting cases are about a latch found at the next boot — and those are one
 * line to write here and a browser to kill to reproduce anywhere else.
 *
 * `lib/kv.js` is mocked rather than driven: the real one opens IndexedDB, which node does not have,
 * and what is being tested is the sequence of reads and writes, not the database.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const kv = new Map<string, unknown>();
const writes: { key: string; value: unknown }[] = [];
const deletes: string[] = [];

vi.mock("../src/lib/kv.js", () => ({
  LOCAL_LOAD_LATCH_KEY: "localLoadLatch",
  LOCAL_LOAD_CRASHES_KEY: "localLoadCrashes",
  async kvGet(key: string) {
    return kv.has(key) ? kv.get(key) : null;
  },
  async kvSet(key: string, value: unknown) {
    kv.set(key, value);
    writes.push({ key, value });
  },
  async kvDelete(key: string) {
    kv.delete(key);
    deletes.push(key);
  },
}));

const {
  CRASH_LIMIT,
  armLocalLoad,
  clearLocalLoad,
  crashVerdict,
  localLoadBlocked,
  localLoadCrashCount,
  localLoadCrashes,
  recordBootCrash,
  resetLocalCrashState,
  resetLocalLoadCrashes,
} = await import("../src/state/local-crash.js");
const { latchedLocal, CRASH_BLOCKED_DETAIL } = await import("../src/runtime/bootstrap.js");

beforeEach(() => {
  kv.clear();
  writes.length = 0;
  deletes.length = 0;
  resetLocalCrashState();
});

afterEach(() => {
  resetLocalCrashState();
});

describe("the verdict", () => {
  it("counts nothing when there is no latch", () => {
    expect(crashVerdict(null, {}, "qwen")).toEqual({ crashes: 0, counted: false, blocked: false });
  });

  it("counts the latch this row left behind, and one is not yet a pattern", () => {
    const latch = { id: "qwen", phase: "download" as const, at: 1 };
    expect(crashVerdict(latch, {}, "qwen")).toEqual({ crashes: 1, counted: true, blocked: false });
  });

  it("blocks at two, which is the whole of the rule", () => {
    const latch = { id: "qwen", phase: "load" as const, at: 1 };
    expect(crashVerdict(latch, { qwen: 1 }, "qwen")).toEqual({ crashes: 2, counted: true, blocked: true });
    expect(CRASH_LIMIT).toBe(2);
    // …and a row that is already blocked stays blocked with no latch at all.
    expect(crashVerdict(null, { qwen: 2 }, "qwen").blocked).toBe(true);
  });

  it("never counts one row's latch against another", () => {
    const latch = { id: "gemma", phase: "download" as const, at: 1 };
    expect(crashVerdict(latch, { qwen: 1 }, "qwen")).toEqual({ crashes: 1, counted: false, blocked: false });
  });

  it("reads a nonsense count as nothing rather than as an answer", () => {
    expect(crashVerdict(null, { qwen: -5 }, "qwen").crashes).toBe(0);
    expect(crashVerdict(null, { qwen: 2.7 } as never, "qwen").crashes).toBe(2);
  });
});

describe("the latch on disk", () => {
  it("is written before the load and carries the row and the phase", async () => {
    await armLocalLoad("qwen", "download");
    expect(kv.get("localLoadLatch")).toMatchObject({ id: "qwen", phase: "download" });
    expect(typeof (kv.get("localLoadLatch") as { at: number }).at).toBe("number");
  });

  it("is removed by a clean finish, and by nothing else", async () => {
    await armLocalLoad("qwen");
    await clearLocalLoad();
    expect(kv.has("localLoadLatch")).toBe(false);
    expect(deletes).toContain("localLoadLatch");
  });

  it("turns a latch found at boot into a count, and takes the latch away as it does", async () => {
    kv.set("localLoadLatch", { id: "qwen", phase: "download", at: 1 });
    const counts = await recordBootCrash();
    expect(counts).toEqual({ qwen: 1 });
    expect(kv.get("localLoadCrashes")).toEqual({ qwen: 1 });
    expect(kv.has("localLoadLatch")).toBe(false);
    // Counted once: a second boot with no latch does not count the same crash again.
    const again = await recordBootCrash();
    expect(again).toEqual({ qwen: 1 });
    expect(localLoadBlocked("qwen")).toBe(false);
  });

  it("blocks the row on the second crash and never loads it automatically again", async () => {
    kv.set("localLoadCrashes", { qwen: 1 });
    kv.set("localLoadLatch", { id: "qwen", phase: "load", at: 2 });
    await recordBootCrash();
    expect(localLoadCrashCount("qwen")).toBe(2);
    expect(localLoadBlocked("qwen")).toBe(true);
    expect(localLoadCrashes.value).toEqual({ qwen: 2 });
    // And arming refuses to be the thing that starts it again — the caller checks first.
    expect(localLoadBlocked("gemma")).toBe(false);
    expect(localLoadBlocked(null)).toBe(false);
  });

  it("boots clean when there is no latch, which is every ordinary visit", async () => {
    kv.set("localLoadCrashes", { qwen: 1 });
    const counts = await recordBootCrash();
    expect(counts).toEqual({ qwen: 1 });
    expect(deletes).toEqual([]);
  });

  it("puts the count back on 'Try once more', and drops any latch with it", async () => {
    kv.set("localLoadCrashes", { qwen: 2, gemma: 1 });
    await recordBootCrash();
    expect(localLoadBlocked("qwen")).toBe(true);
    await resetLocalLoadCrashes("qwen");
    expect(localLoadBlocked("qwen")).toBe(false);
    // The other row's history is not collateral damage.
    expect(localLoadCrashCount("gemma")).toBe(1);
    expect(kv.get("localLoadCrashes")).toEqual({ gemma: 1 });
  });
});

/**
 * THE WRAPPER THE BOOT PUTS ROUND THE LOCAL PROVIDER.
 *
 * `latchedLocal` is what makes the latch true of every door a download can start behind — `load()`,
 * which the picker presses, and `chat()`/`stream()`, which a message goes through. What is asserted
 * is the ORDER: the latch is on disk before the provider is touched, and gone after, because a latch
 * written afterwards is a latch that is not there when the process is killed.
 */
describe("the provider wrapper", () => {
  /** A provider that records what the KV held at the moment it was asked to do anything. */
  function spy(): {
    provider: import("@00/agent-models").ModelProvider & { load: (signal?: AbortSignal) => Promise<string> };
    latchAt: unknown[];
  } {
    const latchAt: unknown[] = [];
    const provider = {
      id: "local-onnx",
      async models() {
        return [];
      },
      async readiness() {
        return { ready: true as const };
      },
      async chat() {
        latchAt.push(kv.get("localLoadLatch"));
        return { message: { role: "assistant" as const, content: "hi" }, finishReason: "stop" as const };
      },
      async *stream() {
        latchAt.push(kv.get("localLoadLatch"));
        yield { type: "text" as const, delta: "hi" };
        latchAt.push(kv.get("localLoadLatch"));
      },
      async load() {
        latchAt.push(kv.get("localLoadLatch"));
        return "loaded";
      },
    };
    return { provider: provider as never, latchAt };
  }

  it("arms the latch before load() and clears it after", async () => {
    const { provider, latchAt } = spy();
    const wrapped = latchedLocal(provider, "qwen") as typeof provider;
    await expect(wrapped.load()).resolves.toBe("loaded");
    expect(latchAt[0]).toMatchObject({ id: "qwen", phase: "download" });
    expect(kv.has("localLoadLatch")).toBe(false);
  });

  it("arms it round chat(), which is the other door a download starts behind", async () => {
    const { provider, latchAt } = spy();
    const wrapped = latchedLocal(provider, "qwen");
    await wrapped.chat({ messages: [] });
    expect(latchAt[0]).toMatchObject({ id: "qwen" });
    expect(kv.has("localLoadLatch")).toBe(false);
  });

  it("clears it on the FIRST chunk of a stream — what follows is generation, not the load", async () => {
    const { provider, latchAt } = spy();
    const wrapped = latchedLocal(provider, "qwen");
    for await (const _chunk of wrapped.stream({ messages: [] })) void _chunk;
    expect(latchAt[0]).toMatchObject({ id: "qwen" });
    expect(latchAt[1]).toBeUndefined();
    expect(kv.has("localLoadLatch")).toBe(false);
  });

  it("clears it when the load throws — a caught error is not a crash", async () => {
    const angry = {
      id: "local-onnx",
      async models() {
        return [];
      },
      async readiness() {
        return { ready: true as const };
      },
      async chat() {
        throw new Error("the mirror said no");
      },
      async *stream() {
        yield { type: "text" as const, delta: "" };
      },
    };
    const wrapped = latchedLocal(angry as never, "qwen");
    await expect(wrapped.chat({ messages: [] })).rejects.toThrow("the mirror said no");
    expect(kv.has("localLoadLatch")).toBe(false);
  });

  it("refuses every road once the row has crashed twice, and never arms the latch again", async () => {
    kv.set("localLoadCrashes", { qwen: 2 });
    await recordBootCrash();
    const { provider, latchAt } = spy();
    const wrapped = latchedLocal(provider, "qwen") as typeof provider;
    await expect(wrapped.load()).rejects.toThrow(CRASH_BLOCKED_DETAIL);
    await expect(wrapped.chat({ messages: [] })).rejects.toThrow(CRASH_BLOCKED_DETAIL);
    await expect(wrapped.readiness()).resolves.toEqual({ ready: false, reason: "unsupported", detail: CRASH_BLOCKED_DETAIL });
    expect(latchAt).toEqual([]);
    expect(kv.has("localLoadLatch")).toBe(false);
  });

  it("forwards no load() for a provider that has none, so a duck-type stays honest", () => {
    const plain = {
      id: "x",
      async models() {
        return [];
      },
      async readiness() {
        return { ready: true as const };
      },
      async chat() {
        return { message: { role: "assistant" as const, content: "" }, finishReason: "stop" as const };
      },
      async *stream() {
        yield { type: "text" as const, delta: "" };
      },
    };
    expect((latchedLocal(plain as never, "x") as { load?: unknown }).load).toBeUndefined();
  });
});
