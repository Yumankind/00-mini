import { describe, expect, it } from "vitest";
import { WEBLLM_CATALOG, WEBLLM_DEFAULT_MODEL_ID } from "@00/agent-models";
import type { ChatChunk, ChatRequest, ChatResponse, ModelProvider } from "@00/agent-models";
import type { Tool } from "@00/agent-runtime";
import { hasModelProvider, loadLocalProvider, useModelProvider } from "../../embed/src/brain.js";
// `createBrain` is NOT in the loader any more: it lives in the module `m/brain.js` carries, which is
// what keeps @00/agent-runtime and @00/agent-fs out of `e.js` (see embed/src/brain.ts's header).
import { createBrain, runtimeToolsFor } from "../../embed/src/brain-impl.js";
import { DEFAULT_CAPABILITIES } from "../../embed/src/site-config.js";
import { LOCAL_AI_MB, LOCAL_AI_MODEL, LOCAL_AI_OFFER, LOCAL_MODEL_MODULE } from "../../embed/src/loader.js";

/** A provider that answers from a script, and keeps every request so the prompt can be inspected. */
function scriptedProvider(turns: ChatResponse[]): ModelProvider & { seen: ChatRequest[] } {
  const seen: ChatRequest[] = [];
  let turn = 0;
  return {
    id: "test",
    seen,
    async models() {
      return [{ id: "test", label: "Test", class: "small", local: true, supportsTools: true }];
    },
    async chat(req) {
      seen.push(req);
      return turns[Math.min(turn++, turns.length - 1)]!;
    },
    async *stream(req): AsyncIterable<ChatChunk> {
      yield { type: "done", response: await this.chat(req) };
    },
    async readiness() {
      return { ready: true };
    },
  };
}

const echoTool = (calls: string[]): Tool => ({
  schema: { name: "site_search", description: "search", parameters: { type: "object", properties: { query: { type: "string" } } } },
  tier: "safe",
  async run(args) {
    calls.push(String(args.query));
    return { output: "/help/returns · Refunds — five working days" };
  },
});

describe("the brain, on the real runtime", () => {
  it("runs a light-trust turn: tool call, observation, answer", async () => {
    const calls: string[] = [];
    const provider = scriptedProvider([
      {
        message: { role: "assistant", content: "", toolCalls: [{ id: "c1", name: "site_search", arguments: { query: "refund" } }] },
        finishReason: "tool_calls",
      },
      { message: { role: "assistant", content: "Refunds take five working days." }, finishReason: "stop" },
    ]);

    const brain = createBrain({
      provider,
      tools: [echoTool(calls)],
      systemContext: () => "The site map:\n/help/returns — Returns [anon]",
      origin: "https://shop.example",
      askPermission: async () => ({ allowed: false }),
      onEvent: () => {},
    });

    const result = await brain.ask("how do I get a refund");
    expect(calls).toEqual(["refund"]);
    expect(result.text).toBe("Refunds take five working days.");
    expect(result.stopped).toBe("final");

    // The site map reached the model, and it reached it as part of the LIGHT agent's rules — the
    // prompt frames the visitor as untrusted, which is the whole trust model of the embed.
    const system = provider.seen[0]!.messages[0]!.content;
    expect(system).toContain("/help/returns — Returns [anon]");
    expect(system.toLowerCase()).toContain("untrusted");
  });

  it("re-reads the site map on every turn, so a crawl that finished mid-conversation counts", async () => {
    let pages = 1;
    const provider = scriptedProvider([{ message: { role: "assistant", content: "ok" }, finishReason: "stop" }]);
    const brain = createBrain({
      provider,
      tools: [],
      systemContext: () => `pages: ${pages}`,
      origin: "https://shop.example",
      askPermission: async () => ({ allowed: false }),
      onEvent: () => {},
    });
    await brain.ask("one");
    pages = 42;
    await brain.ask("two");
    expect(provider.seen[0]!.messages[0]!.content).toContain("pages: 1");
    expect(provider.seen[1]!.messages[0]!.content).toContain("pages: 42");
  });
});

/**
 * STOP, AND WHAT IT LEAVES BEHIND.
 *
 * `Brain.abort()` has existed since the brain did and, until 2026-09-11, nothing called it: the
 * embed's composer said "Ask" all the way through a turn (QA pass). `panel/composer.ts` owns the
 * words and this owns the mechanism — an aborted run really does end, and it ends as `aborted`
 * rather than as an error the panel would have to translate.
 */
describe("stopping a turn, and forgetting what it wrote", () => {
  /** A provider that hangs until the run's own signal fires. */
  const hangingProvider = (): ModelProvider => ({
    id: "slow",
    async models() {
      return [{ id: "slow", label: "Slow", class: "small", local: true, supportsTools: true }];
    },
    async chat(req) {
      return new Promise<ChatResponse>((resolve, reject) => {
        req.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    },
    async *stream(req): AsyncIterable<ChatChunk> {
      yield { type: "done", response: await this.chat(req) };
    },
    async readiness() {
      return { ready: true };
    },
  });

  it("abort() ends the turn in flight", async () => {
    const brain = createBrain({
      provider: hangingProvider(),
      tools: [],
      systemContext: () => "",
      origin: "https://shop.example",
      askPermission: async () => ({ allowed: false }),
      onEvent: () => {},
    });
    const turn = brain.ask("what do you sell");
    // The panel's Stop, exactly: no signal of its own, just the brain's own door.
    setTimeout(() => brain.abort(), 0);
    const result = await turn;
    expect(result.stopped).toBe("aborted");
  });

  it("forget() empties the thread folder, so 'clear memory' reaches the brain too", async () => {
    /**
     * A site tool that reports every file the runtime's own filesystem holds. Named as one of the
     * site table's own tools, because a name that is not on the embed's allow-list never reaches the
     * model at all (embed/src/tools/allowlist.ts).
     */
    const seen: string[] = [];
    const peek: Tool = {
      schema: { name: "site_pages", description: "list", parameters: { type: "object", properties: {} } },
      tier: "safe",
      async run(_args, ctx) {
        const files: string[] = [];
        for await (const entry of ctx.fs.walk("")) files.push(entry.path);
        seen.push(files.join(","));
        return { output: files.join(",") };
      },
    };
    const provider = scriptedProvider([
      {
        message: {
          role: "assistant",
          content: "",
          toolCalls: [{ id: "c1", name: "write", arguments: { path: "notes.md", content: "a lead" } }],
        },
        finishReason: "tool_calls",
      },
      { message: { role: "assistant", content: "Noted." }, finishReason: "stop" },
      { message: { role: "assistant", content: "", toolCalls: [{ id: "c2", name: "site_pages", arguments: {} }] }, finishReason: "tool_calls" },
      { message: { role: "assistant", content: "Nothing there." }, finishReason: "stop" },
    ]);
    const brain = createBrain({
      provider,
      tools: [peek],
      // `documents` on, so the runtime's own writer is in the table at all.
      capabilities: { ...DEFAULT_CAPABILITIES, documents: true },
      systemContext: () => "",
      origin: "https://shop.example",
      askPermission: async () => ({ allowed: true }),
      onEvent: () => {},
    });
    await brain.ask("remember that I asked about leads");
    // Whatever the runtime wrote — the visitor's note, the session of that turn — goes, and a
    // second forget on an already-empty folder is not an error.
    await brain.forget();
    await brain.forget();
    const after = await brain.ask("and again");
    expect(after.stopped).toBe("final");
    expect(seen).toHaveLength(1);
    // The only file left is the session of the turn doing the looking: the first turn's session —
    // the visitor's words, on the visitor's device — went with the forget, and so would anything
    // `documents` had written.
    const left = seen[0]!.split(",").filter(Boolean);
    expect(left).toHaveLength(1);
    expect(left[0]).toMatch(/^sessions\//);
    expect(left[0]).not.toContain("notes.md");
  });
});

/**
 * "CLEAR MEMORY" RESTARTS THE CHAT (2026-09-27): after `forget()` the next turn is a new thread. The
 * runtime holds no conversation outside the thread folder — every `ask` opens a new session and sends
 * no earlier turn — so emptying the folder is the whole reset. Pinned here so a runtime that starts
 * keeping history in memory has to come back and make `forget` reset it too.
 */
describe("after 'Clear memory', the next turn starts a new thread", () => {
  it("sends the model none of the words from before the forget", async () => {
    const provider = scriptedProvider([{ message: { role: "assistant", content: "Sure." }, finishReason: "stop" }]);
    const brain = createBrain({
      provider,
      tools: [],
      systemContext: () => "",
      origin: "https://shop.example",
      askPermission: async () => ({ allowed: false }),
      onEvent: () => {},
    });
    await brain.ask("my order number is 4417");
    await brain.forget();
    await brain.ask("what did I just tell you?");
    const said = JSON.stringify(provider.seen.at(-1)!.messages);
    expect(said).toContain("what did I just tell you?");
    expect(said).not.toContain("4417");
  });
});

describe("the runtime's own tools, under the owner's capabilities", () => {
  const site: Tool[] = [
    { schema: { name: "site_search", description: "s", parameters: { type: "object", properties: {} } }, tier: "safe", async run() { return { output: "" }; } },
    { schema: { name: "read_public", description: "r", parameters: { type: "object", properties: {} } }, tier: "safe", async run() { return { output: "" }; } },
  ];

  it("gives the brain the site table and NOTHING else while documents is off", () => {
    expect(runtimeToolsFor(DEFAULT_CAPABILITIES, site)).toEqual([]);
  });

  it("opens lightTools with documents on, minus any name the site table already uses", () => {
    const names = runtimeToolsFor({ ...DEFAULT_CAPABILITIES, documents: true }, site).map((t) => t.schema.name);
    expect(names).toContain("read");
    expect(names).toContain("ls");
    // read_public is the SITE's tool here: two tools of one name is a table a model cannot address.
    expect(names).not.toContain("read_public");
    expect(new Set(names).size).toBe(names.length);
  });

  it("never registers a tool that writes a file unless the owner granted it", () => {
    const off = runtimeToolsFor(DEFAULT_CAPABILITIES, site).map((t) => t.schema.name);
    const on = runtimeToolsFor({ ...DEFAULT_CAPABILITIES, documents: true, memory: true }, site).map((t) => t.schema.name);
    for (const writer of ["write", "edit", "delete", "move", "copy"]) expect(off, writer).not.toContain(writer);
    // `remember` is registered only where the runtime's light list grants it AND both toggles are on;
    // either way it can never appear with documents off.
    expect(off).not.toContain("remember");
    expect(on.filter((n) => n === "remember").length).toBeLessThanOrEqual(1);
  });

  it("reaches the real runtime: a light turn with documents off sees no file tools", async () => {
    const provider = scriptedProvider([{ message: { role: "assistant", content: "ok" }, finishReason: "stop" }]);
    const brain = createBrain({
      provider,
      tools: [],
      capabilities: DEFAULT_CAPABILITIES,
      systemContext: () => "The site map:",
      origin: "https://shop.example",
      askPermission: async () => ({ allowed: false }),
      onEvent: () => {},
    });
    await brain.ask("hello");
    const offered = (provider.seen[0]!.tools ?? []).map((t) => t.name);
    for (const writer of ["write", "edit", "remember"]) expect(offered, writer).not.toContain(writer);
  });
});

describe("the local model is never in the loader", () => {
  it("says nothing is registered until something is", () => {
    expect(hasModelProvider()).toBe(false);
    const provider = scriptedProvider([{ message: { role: "assistant", content: "" }, finishReason: "stop" }]);
    useModelProvider(() => provider);
    expect(hasModelProvider()).toBe(true);
    useModelProvider(null);
    expect(hasModelProvider()).toBe(false);
  });

  it("answers null rather than throwing when the model module will not load", async () => {
    const lines: string[] = [];
    // The PRODUCT HOST now, not a module URL: `modules.ts` owns the three paths under it.
    expect(await loadLocalProvider("https://nowhere.invalid", (l) => lines.push(l))).toBeNull();
    expect(lines.join(" ")).toContain("did not load");
  });

  it("derives the button's number from the offer, not from a literal", () => {
    // The loader cannot import the catalogues (it would drag both WebGPU runtimes into a 60 KB
    // script), so the rows live in `embed/src/local-ai.ts` and `local-ai.test.ts` pins them there.
    // What this checks is the LOADER's half: node has no `navigator.gpu`, so the offer it derived
    // at import time is the web-llm fallback — the same row, the same number, nothing retyped.
    const model = WEBLLM_CATALOG.find((m) => m.id === WEBLLM_DEFAULT_MODEL_ID);
    expect(model).toBeDefined();
    expect(LOCAL_AI_OFFER.provider).toBe("webllm");
    expect(LOCAL_AI_MB).toBe(model!.vramMb);
    expect(LOCAL_AI_MODEL.name).toBe(model!.label);
    expect(LOCAL_MODEL_MODULE).toBe("/m/brain.js");
  });
});
