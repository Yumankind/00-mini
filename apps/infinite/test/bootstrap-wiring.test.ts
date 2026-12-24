// `createOwnedAgent` joins five capabilities other builders own: git operations (`createGitOps` in
// @00/agent-fs), the offline workspace index (`createWorkspaceIndex`), a real shell
// (`createBrowserShell` in this app's `src/power/`), the vault as `SecretsAccess`, and the network
// allow-list. They land at different times, so what this suite holds is the contract between "not
// there yet" and "there": the boot SUCCEEDS either way, and whatever is missing is NAMED in
// `agent.stubs` rather than silently absent — the day an export appears, the stub disappears and the
// capability is wired with no further edit.
//
// It boots the real thing (MemoryFs, because node has no OPFS and the bootstrap falls back to it by
// design), so it is also the only test that proves the whole construction still runs at all.

import { afterEach, describe, expect, it, vi } from "vitest";
import { companionOrSiteProxy, createOwnedAgent, proxyUrlFor } from "../src/runtime/bootstrap.js";
import {
  configureCompanion,
  connect,
  probeCompanionNow,
  resetCompanion,
} from "../src/state/companion.js";
import { MemoryDeviceKeyStore } from "@00/agent-models";
import { SPONSORED_PREFERRED_MODEL, resetSponsoredCatalog } from "../src/lib/sponsored-models.js";
import { parseAvatarChoice, type AvatarChoice } from "../src/avatars/choice.js";
import type { ChatChunk, ChatRequest, ModelProvider } from "@00/agent-models";

async function boot(): Promise<Awaited<ReturnType<typeof createOwnedAgent>>> {
  return createOwnedAgent({
    onStep: () => undefined,
    askPermission: async () => ({ allowed: false }),
    identity: { displayName: "Zero", emoji: "🟢" },
  });
}

describe("the boot", () => {
  it("comes up in a browser that has neither OPFS nor any of the parallel exports", async () => {
    const agent = await boot();
    expect(agent.profile.displayName).toBe("Zero");
    expect(agent.runtime).toBeTruthy();
    // The fallback is a decision, not an accident: an agent that lives only until the tab closes is
    // still an agent, and the shell says so from this same list.
    expect(agent.stubs.join(" ")).toContain("MemoryFs");
  });

  it("says nothing about the capabilities that HAVE landed", async () => {
    // Both of these were missing when this wiring was written and were exported the same day:
    // `createGitOps` in @00/agent-fs and `createBrowserShell` in src/power. A stub for either now
    // would mean the lookup went looking under the wrong name — which is the failure this whole
    // guarded style is exposed to, and the reason it is asserted rather than assumed.
    const said = (await boot()).stubs.join("\n");
    expect(said).not.toMatch(/git tools/);
    expect(said).not.toMatch(/bash answers 127/);
  });

  it("says nothing about a capability at all: every one of them landed", async () => {
    // The list is the record of what is NOT here. As of the end of this work it holds one line, and
    // that line is about this browser's storage, not about a missing module.
    const stubs = (await boot()).stubs;
    expect(stubs.filter((line) => !line.startsWith("MemoryFs"))).toEqual([]);
  });

  /**
   * THE FIRST VISIT DOWNLOADS A BRAIN THAT CAN WRITE A FILE.
   *
   * A node boot is a computer with WebGPU nowhere and no saved choice, which is exactly the state a
   * first visit is in when the default is decided: nothing here loads a model, and the CHOICE is
   * still made and still written. It used to be `null`, which meant the LiteRT provider's own default
   * row, Gemma 4 E2B, whose prompt-fallback tool calls come out with no arguments. Now it is the row
   * the catalogue marks for agent work, because the first thing this agent is asked to do is write
   * its own identity file.
   */
  it("starts a computer that has never chosen on the brain that can call a tool", async () => {
    const agent = await boot();
    const choice = agent.localBrain().choice;
    // The 1B at q4, which is the one export of it that answers on the pinned transformers.js
    // (measured 2026-09-17): the strong brain, in the slot Gemma 4 E2B used to hold.
    expect(choice?.id).toBe("granite-4.0-1b-onnx-q4");
    expect(choice?.runtime).toBe("transformers");
    expect(choice?.base).toBeTruthy();
    // And nothing is said about a brain that cannot finish the setup, because this one can.
    expect(agent.stubs.some((line) => line.includes("cannot finish the setup"))).toBe(false);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetSponsoredCatalog();
  });

  it("keeps the search index on the agent, so the no-brain pane and the tool share one", async () => {
    const agent = await boot();
    expect(agent.workspaceIndex).not.toBeNull();
    expect(typeof agent.workspaceIndex?.search).toBe("function");
  });

  /**
   * THE SPONSORED BRAIN IS BUILT WITH THE POOL'S OWN MODELS, or it cannot answer a sentence.
   *
   * A person's token spends the POOL: an id that is not the pool's is refused
   * `403 person_token_pool_only`, and the empty `model` an empty catalogue produces is not a request
   * either. So the wiring that matters is that the row in the settings and the token in the vault
   * together reach `GET /api/v1/models` with that token on it, and that what comes back becomes the
   * provider's catalogue and its default. Booted for real, against a stubbed door.
   */
  it("gives the sponsored brain the models the pool serves this person", async () => {
    resetSponsoredCatalog();
    const seen: { url: string; auth: string | null }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seen.push({ url: String(url), auth: headers.authorization ?? null });
      return {
        ok: true,
        status: 200,
        // The fixed door answers a PERSON token nothing but `sponsored/…` rows: the prefix is what
        // tells it to spend the public pool rather than money of the caller's own.
        json: async () => ({ data: [{ id: "sponsored/openai/gpt-6" }, { id: `sponsored/${SPONSORED_PREFERRED_MODEL}` }] }),
        text: async () => "{}",
      };
    });

    const agent = await boot();
    await agent.createVaultWithPassword("correct-horse-battery");
    await agent.vault.set("sponsored.personToken", "sk-st-p-abc.def");
    await agent.saveSettings({ ...agent.settings(), sponsored: { person: { id: "per_1", name: "Sam" } } });
    const handles = await agent.refreshBrains();

    const sponsored = handles.find((h) => h.peer === "sponsored");
    expect(await sponsored?.provider?.models()).toEqual([
      expect.objectContaining({ id: "sponsored/openai/gpt-6", label: "openai/gpt-6" }),
      expect.objectContaining({ id: `sponsored/${SPONSORED_PREFERRED_MODEL}`, label: SPONSORED_PREFERRED_MODEL }),
    ]);
    expect(sponsored?.readiness.ready).toBe(true);
    const asked = seen.find((call) => call.url.includes("/api/v1/models"));
    expect(asked?.auth).toBe("Bearer sk-st-p-abc.def");
  });

  it("asks the pool for nothing at all on a browser that has not signed in", async () => {
    resetSponsoredCatalog();
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      seen.push(String(url));
      return { ok: false, status: 404, json: async () => ({}), text: async () => "{}" };
    });
    const agent = await boot();
    const handles = await agent.refreshBrains();
    const sponsored = handles.find((h) => h.peer === "sponsored");
    // No person and no app: no provider, no catalogue read, and a line saying what is missing.
    expect(sponsored?.provider).toBeNull();
    expect(sponsored?.readiness.ready).toBe(false);
    expect(seen.some((url) => url.includes("sponsoredtokens.com"))).toBe(false);
  });

  it("wires the vault as `SecretsAccess`, and a locked vault answers null rather than throwing", async () => {
    const agent = await boot();
    expect(await agent.vault.list().catch(() => null)).toEqual([]);
    expect(agent.vault.unlocked).toBe(false);
  });
});

describe("the read-only proxy the network policy hands the tools", () => {
  it("points at this origin's own /~fetch and carries the whole URL, encoded", () => {
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: { origin: "https://0-0.chat" },
    });
    expect(proxyUrlFor(new URL("https://example.com/a?b=c#d"))).toBe(
      "https://0-0.chat/~fetch?url=https%3A%2F%2Fexample.com%2Fa%3Fb%3Dc%23d",
    );
  });

  it("is `null` where there is no page — a node host, or a sandboxed frame with no origin", () => {
    Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: "null" } });
    expect(proxyUrlFor(new URL("https://example.com/"))).toBeNull();
    Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: "" } });
    expect(proxyUrlFor(new URL("https://example.com/"))).toBeNull();
    Reflect.deleteProperty(globalThis, "location");
    expect(proxyUrlFor(new URL("https://example.com/"))).toBeNull();
  });
});

describe("the two roads a blocked fetch can take (the plan's `fetch` scope)", () => {
  function page(origin: string): void {
    Object.defineProperty(globalThis, "location", { configurable: true, value: { origin } });
  }

  it("is the site's own proxy while no computer is connected", async () => {
    resetCompanion();
    page("https://0-0.chat");
    expect(await companionOrSiteProxy(new URL("https://example.com/a"))).toBe(
      "https://0-0.chat/~fetch?url=https%3A%2F%2Fexample.com%2Fa",
    );
  });

  it("becomes the companion, with its signature, the moment one is paired", async () => {
    // The companion is strictly the better road: the site's Worker can reach public hosts, and the
    // person's own computer can reach the box on their desk.
    resetCompanion();
    page("https://0-0.chat");
    configureCompanion({
      store: new MemoryDeviceKeyStore(),
      matchMedia: () => ({ matches: false }),
      innerWidth: 1440,
      fetch: (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/health")) return new Response(JSON.stringify({ name: "Mac", engineFp: "ff11" }), { status: 200 });
        return new Response(JSON.stringify({ fingerprint: "d", engineName: "Mac", scopes: ["git", "fetch"] }), {
          status: 200,
        });
      }) as typeof globalThis.fetch,
    });
    await probeCompanionNow();
    await connect("amber lantern quiet");

    const target = await companionOrSiteProxy(new URL("http://192.168.1.9/status"));
    expect(typeof target).toBe("object");
    expect((target as { url: string }).url).toBe(
      "http://127.0.0.1:4600/api/companion/fetch?url=http%3A%2F%2F192.168.1.9%2Fstatus",
    );
    expect((target as { headers: Record<string, string> }).headers["x-00-sig"]).toBeTruthy();
    resetCompanion();
  });
});

/**
 * THE SURFACE'S CONTEXT ROAD (2026-09-11).
 *
 * The landing widget has to tell its agent which page it is standing on. It used to do that by
 * prepending the section map to the person's first message, where it became the visitor's own words
 * and, through `sessionTitle`, the name of the thread (QA pass). `RunOptions` is frozen and carries
 * no context field — but `AgentRuntime` re-reads its `context` options object on every run, so this
 * is the road: `setRunContext` writes into that object and the NEXT run's system prompt carries it.
 */
describe("setRunContext", () => {
  /** A provider that answers at once and keeps every request, so the system turn can be read. */
  function spyProvider(): ModelProvider & { seen: ChatRequest[] } {
    const seen: ChatRequest[] = [];
    return {
      id: "spy",
      seen,
      async models() {
        return [{ id: "spy", label: "Spy", class: "small", local: true, supportsTools: true }];
      },
      async chat(req) {
        seen.push(req);
        return { message: { role: "assistant", content: "ok" }, finishReason: "stop" };
      },
      async *stream(req): AsyncIterable<ChatChunk> {
        yield { type: "done", response: await this.chat(req) };
      },
      async readiness() {
        return { ready: true };
      },
    };
  }

  it("reaches the system prompt on the next run, and is taken away by null", async () => {
    const agent = await boot();
    const provider = spyProvider();
    agent.runtime.setProviders([provider]);

    // The runtime probes a provider once to learn whether it takes tools, so the turn under test is
    // the request that carries the words, not simply the first one.
    const turnFor = (prompt: string) => provider.seen.find((r) => r.messages.some((m) => m.content === prompt));

    agent.setRunContext("You are the 00 Mini widget on the 00 Mini landing page. Its sections: #vault Your keys.");
    await agent.runtime.run({ prompt: "where is the vault?" });
    const turn = turnFor("where is the vault?");
    expect(turn).toBeDefined();
    expect(turn!.messages[0]!.content).toContain("#vault Your keys.");
    // And it is CONTEXT, not the person's words: no message from the PERSON carries a syllable of it.
    const said = turn!.messages.filter((m) => m.role === "user").map((m) => m.content);
    expect(said).toContain("where is the vault?");
    expect(said.some((s) => s.includes("#vault Your keys."))).toBe(false);

    agent.setRunContext(null);
    await agent.runtime.run({ prompt: "and now?" });
    expect(turnFor("and now?")!.messages[0]!.content).not.toContain("#vault Your keys.");

    // Blank is the same as absent — a surface that has nothing to say says nothing.
    agent.setRunContext("   ");
    await agent.runtime.run({ prompt: "still nothing" });
    expect(turnFor("still nothing")!.messages[0]!.content).not.toContain("#vault");
  });

  /**
   * WHAT THE AGENT IS TOLD ABOUT ITS OWN RUNTIME (2026-09-18).
   *
   * The prompt used to render `shell: "none"` here — "there is no real shell in this browser" — in
   * front of an agent that has a real shell, a real `node` and a real `npm install`. An agent living
   * in the Mini worked the runtime out by trial instead and wrote its own notes, half of which were
   * wrong. This reads the system turn the loop actually sends, because a paragraph that is right in
   * `prompt-text.ts` and never reaches the model is the bug that was just fixed.
   */
  it("tells the agent what this runtime is, in the system turn the loop actually sends", async () => {
    const agent = await boot();
    const provider = spyProvider();
    agent.runtime.setProviders([provider]);
    await agent.runtime.run({ prompt: "what can you run?" });
    const turn = provider.seen.find((r) => r.messages.some((m) => m.content === "what can you run?"));
    const system = turn!.messages[0]!.content;

    expect(system).not.toContain("There is no shell in this browser");
    expect(system).toContain("`bash` is a REAL shell in this tab");
    expect(system).toContain("# This runtime");
    expect(system).toContain("which NAME");
    expect(system).toContain("`node file.js`");
    expect(system).toContain("registry.npmjs.org");
    expect(system).toContain("`<origin>/~/<port>/`");
    expect(system).toContain("`http_get` is read-only");
    // Said once, where it has always been said: the Outgoing rule of the standing bullets.
    expect(system).toContain("nothing you write leaves this device");
  });
});

/**
 * THE FACE LIVES IN `profile.json`, BESIDE THE NAME — and the write keeps everything else in it.
 *
 * The document carries fields this app never models (`capabilities`, `onboarded`, `engine`,
 * `installedChannels`), which is why `updateProfile` is a read-modify-write of the raw object rather
 * than a re-serialisation of the four fields `OwnedProfile` holds. Rewriting it from those four would
 * delete the rest — and for `onboarded` that would restart an interview that has already happened.
 */
describe("the agent's face, in its profile", () => {
  const read = async (agent: Awaited<ReturnType<typeof boot>>): Promise<Record<string, unknown>> =>
    JSON.parse(await agent.fs.readText("profile.json")) as Record<string, unknown>;

  it("carries none until one is chosen, and the mark is what that means", async () => {
    const agent = await boot();
    expect(agent.profile.avatar).toBeUndefined();
    expect((await read(agent)).avatar).toBeUndefined();
  });

  it("writes a chosen face and keeps every other field of the document", async () => {
    const agent = await boot();
    const before = await read(agent);
    const choice: AvatarChoice = { kind: "bloub", shape: "pebble", color: "turquoise" };
    await agent.updateProfile({ avatar: choice });

    const after = await read(agent);
    expect(after.avatar).toEqual(choice);
    expect(after.onboarded).toBe(before.onboarded);
    expect(after.capabilities).toEqual(before.capabilities);
    expect(after.createdAt).toBe(before.createdAt);
    expect(after.id).toBe(before.id);
    // And the object every pane already holds is updated in place rather than replaced.
    expect(agent.profile.avatar).toEqual(choice);
  });

  it("renames without touching the face, and re-faces without touching the name", async () => {
    const agent = await boot();
    await agent.updateProfile({ avatar: { kind: "pixel", face: "cat" } });
    await agent.updateProfile({ displayName: "Otto" });
    const doc = await read(agent);
    expect(doc.displayName).toBe("Otto");
    expect(doc.avatar).toEqual({ kind: "pixel", face: "cat" });
    expect(agent.profile.displayName).toBe("Otto");
  });

  it("leaves a Mac's own avatar in the file, readable as the face it draws", async () => {
    // The engine has written this shape for months: rows and colours at the top of the object, no
    // `kind` anywhere. An agent that arrives in a bundle from a Mac has one of these in its profile,
    // and a rename here must neither drop it nor rewrite it into a spelling the Mac cannot read.
    const agent = await boot();
    const mac = {
      rows: ["........", "........", "...aa...", "..baab..", "..bbbb..", "b..aa..b", ".a.bb.a.", "........"],
      colors: { a: "#9b8cff", b: "#5cc8e8" },
    };
    const doc = await read(agent);
    await agent.fs.writeFile("profile.json", `${JSON.stringify({ ...doc, avatar: mac }, null, 2)}\n`);
    await agent.updateProfile({ displayName: "Otto" });

    const after = await read(agent);
    expect(after.avatar).toEqual(mac);
    expect(parseAvatarChoice(after.avatar)).toEqual({ kind: "pixel", face: "custom", ...mac });

    // And a face chosen HERE goes back in the Mac's own spelling, so the trip works both ways.
    await agent.updateProfile({ avatar: parseAvatarChoice(mac)! });
    expect((await read(agent)).avatar).toMatchObject(mac);
  });

  it("writes into a profile that is not there at all rather than refusing", async () => {
    // A `MemoryFs` that never scaffolded, or a file an eviction took: the patch becomes the document.
    const agent = await boot();
    await agent.fs.remove("profile.json");
    await agent.updateProfile({ avatar: { kind: "none" } });
    expect((await read(agent)).avatar).toEqual({ kind: "none" });
  });
});
