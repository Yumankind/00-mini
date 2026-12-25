/**
 *   · IN PLACE on a single-page app (`chat/in-place.ts`, lent to the bridge by `m/chat.js`): pushState, a
 *     synthetic popstate, and a MutationObserver that decides whether the page drew. No reload, and the
 *     tool answers so the model's turn goes on.
 *   · A REAL LOAD otherwise (`page/dom-bridge.ts`), with the resume note (`panel/resume.ts`) that the next
 *     page takes exactly once and turns into a HIDDEN continuation turn when a brain is there to run it.
 *
 * No DOM library: a location, a history and an observer the test drives by hand, as `navigation.test.ts`
 * does, and a Map for `sessionStorage`.
 */

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatChunk, ChatRequest, ChatResponse, ModelProvider } from "@00/agent-models";
import { createDomBridge } from "../../embed/src/page/dom-bridge.js";
import { IN_PLACE_MAX_MS, IN_PLACE_QUIET_MS, navigateInPlace, type InPlaceWindow } from "../../embed/src/chat/in-place.js";
import { RESUME_MAX_AGE_MS, carryOn, continuation, leaveResume, resumeKey, takeResume } from "../../embed/src/panel/resume.js";
import { createBrain } from "../../embed/src/brain-impl.js";

const ORIGIN = "https://shop.example";
const panelSource = readFileSync(new URL("../../embed/src/panel/panel.ts", import.meta.url), "utf8");
const loaderSource = readFileSync(new URL("../../embed/src/loader.ts", import.meta.url), "utf8");

/** `sessionStorage`, as a Map. */
function memoryStore() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
  };
}

type Records = Parameters<ConstructorParameters<InPlaceWindow["MutationObserver"]>[0]>[0];

/** An element of `size` elements in all (itself included), optionally one of the embed's own. */
const element = (size: number, ours = false) => ({
  nodeType: 1,
  closest: (s: string) => (ours && s === "[data-infinite-agent]" ? {} : null),
  getElementsByTagName: () => ({ length: size - 1 }),
});
const body = element(1);
const swap = (added: number, removed: number): Records => [
  { type: "childList", target: body, addedNodes: [element(added)], removedNodes: [element(removed)] },
];

/**
 * A browser a router lives in: `onPop` is the site's popstate listener, which draws (or not) by handing
 * records to the live observer — asynchronously, as a real MutationObserver delivers them.
 */
function spaWindow(onPop: (w: { draw(records: Records): void; retitle(title: string): void }) => void) {
  let observer: ((r: Records) => void) | null = null;
  const pushed: (string | undefined)[] = [];
  const doc = { body, title: "Home", h1: "Welcome", querySelector: (s: string) => (s === "h1" ? { textContent: doc.h1 } : null) };
  const controls = {
    draw: (records: Records) => queueMicrotask(() => observer?.(records)),
    retitle: (title: string) => {
      doc.title = title;
    },
  };
  const win: InPlaceWindow = {
    history: {
      state: null,
      pushState: (_s, _t, url) => void pushed.push(url),
    },
    dispatchEvent: (e) => {
      if ((e as { type: string }).type === "popstate") onPop(controls);
      return true;
    },
    PopStateEvent: class {
      constructor(
        public type: string,
        public init?: { state?: unknown },
      ) {}
    },
    MutationObserver: class {
      constructor(cb: (r: Records) => void) {
        observer = cb;
      }
      observe() {}
      disconnect() {
        observer = null;
      }
    },
    document: doc,
  };
  return { win, pushed, controls, live: () => observer !== null };
}

/** The global `location` a real bridge navigates with, recorded. */
function stubLocation(href = `${ORIGIN}/`) {
  const location = { href, assign: vi.fn(), replace: vi.fn() };
  vi.stubGlobal("location", location);
  return location;
}

describe("page_open in place (chat/in-place.ts)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("moves in place when the router redraws: no reload, no note, and the turn is told to read the new page", async () => {
    const loc = stubLocation();
    const spa = spaWindow((w) => w.draw(swap(40, 30)));
    const beforeOpen = vi.fn();
    const bridge = createDomBridge({ origin: ORIGIN, authState: () => "anon", beforeOpen });
    const cleared = vi.fn();
    bridge.clearHighlights = cleared;
    bridge.inPlace = (href) => navigateInPlace(spa.win, href);

    const pending = bridge.open("/pricing");
    await vi.advanceTimersByTimeAsync(IN_PLACE_QUIET_MS + 1);
    const res = await pending;

    expect(res).toEqual({ ok: true, message: "opened /pricing in place; call page_current to read it" });
    expect(spa.pushed).toEqual([`${ORIGIN}/pricing`]);
    // The spotlight of the old page went BEFORE the move.
    expect(cleared).toHaveBeenCalledTimes(1);
    expect(loc.assign).not.toHaveBeenCalled();
    expect(loc.replace).not.toHaveBeenCalled();
    expect(beforeOpen).not.toHaveBeenCalled();
    expect(spa.live()).toBe(false);
  });

  it("waits for the page to go quiet: a router that draws in two bursts is read after the second", async () => {
    const spa = spaWindow((w) => {
      w.draw(swap(3, 2));
      setTimeout(() => w.draw(swap(30, 20)), IN_PLACE_QUIET_MS - 50);
    });
    let answer: boolean | null | undefined;
    void navigateInPlace(spa.win, "/a").then((v) => (answer = v));
    await vi.advanceTimersByTimeAsync(IN_PLACE_QUIET_MS + 10);
    expect(answer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(IN_PLACE_QUIET_MS);
    expect(answer).toBe(true);
  });

  it("counts a changed title or main heading as a move, however little else changed", async () => {
    const spa = spaWindow((w) => {
      w.retitle("Pricing");
      w.draw([{ type: "characterData", target: { nodeType: 3, parentElement: null }, addedNodes: [], removedNodes: [] }]);
    });
    const pending = navigateInPlace(spa.win, "/pricing");
    await vi.advanceTimersByTimeAsync(IN_PLACE_QUIET_MS + 1);
    expect(await pending).toBe(true);
  });

  it("does not count the embed's own nodes, nor a trickle of small changes", async () => {
    const spa = spaWindow((w) => {
      // The highlight layer emptied (ours), and a carousel's slide: under the bar.
      w.draw([
        { type: "childList", target: element(1, true), addedNodes: [], removedNodes: [element(50)] },
        { type: "childList", target: body, addedNodes: [element(50, true)], removedNodes: [] },
        { type: "childList", target: body, addedNodes: [element(4)], removedNodes: [element(4)] },
      ]);
    });
    const pending = navigateInPlace(spa.win, "/pricing");
    await vi.advanceTimersByTimeAsync(IN_PLACE_MAX_MS + 1);
    expect(await pending).toBe(false);
  });

  it("answers null, and pushes nothing, when history refuses", async () => {
    const spa = spaWindow(() => {});
    spa.win.history.pushState = () => {
      throw new Error("SecurityError");
    };
    expect(await navigateInPlace(spa.win, "/x")).toBeNull();
  });
});

describe("page_open as a real load (page/dom-bridge.ts)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("falls back when nothing drew: location.replace (the entry is already pushed), and the resume note is left", async () => {
    const loc = stubLocation();
    const store = memoryStore();
    const spa = spaWindow(() => {});
    // What the loader wires: the panel parks and, mid-turn, leaves the note (`PanelHandle.leaving`).
    const bridge = createDomBridge({
      origin: ORIGIN,
      authState: () => "anon",
      beforeOpen: (url) => leaveResume("ref1", { at: Date.now(), url, question: "how do I book?" }, store),
    });
    bridge.inPlace = (href) => navigateInPlace(spa.win, href);

    const pending = bridge.open("/book?x=1");
    await vi.advanceTimersByTimeAsync(IN_PLACE_MAX_MS + 1);
    expect(await pending).toEqual({ ok: true, message: "opening /book" });
    expect(spa.pushed).toEqual([`${ORIGIN}/book?x=1`]);
    // Replacing the pushed entry keeps Back to ONE step to the page the visitor was on.
    expect(loc.replace).toHaveBeenCalledWith(`${ORIGIN}/book?x=1`);
    expect(loc.assign).not.toHaveBeenCalled();
    expect(JSON.parse(store.map.get(resumeKey("ref1"))!)).toMatchObject({ url: `${ORIGIN}/book?x=1`, question: "how do I book?" });
  });

  it("is a plain location.assign, with the note, before m/chat.js has lent the in-app attempt", async () => {
    const loc = stubLocation();
    const beforeOpen = vi.fn();
    const bridge = createDomBridge({ origin: ORIGIN, authState: () => "anon", beforeOpen });
    expect(await bridge.open("/help")).toEqual({ ok: true, message: "opening /help" });
    expect(beforeOpen).toHaveBeenCalledWith(`${ORIGIN}/help`);
    expect(loc.assign).toHaveBeenCalledWith(`${ORIGIN}/help`);
  });

  it("refuses another origin before anything is pushed, parked or loaded", async () => {
    const loc = stubLocation();
    const beforeOpen = vi.fn();
    const inPlace = vi.fn(async () => true);
    const bridge = createDomBridge({ origin: ORIGIN, authState: () => "anon", beforeOpen });
    bridge.inPlace = inPlace;
    expect(await bridge.open("https://evil.example/pricing")).toEqual({ ok: false, message: "https://evil.example is not this site" });
    expect(await bridge.open("//evil.example/x")).toMatchObject({ ok: false });
    expect(inPlace).not.toHaveBeenCalled();
    expect(beforeOpen).not.toHaveBeenCalled();
    expect(loc.assign).not.toHaveBeenCalled();
    expect(loc.replace).not.toHaveBeenCalled();
  });
});

describe("the resume note (panel/resume.ts)", () => {
  const note = (at: number, url = `${ORIGIN}/book`) => ({ at, url, question: "how do I book?" });

  it("is taken exactly once: the second read, and every later reload, finds nothing", () => {
    const store = memoryStore();
    leaveResume("r", note(1_000), store);
    expect(takeResume("r", "/book", store, 2_000)).toEqual(note(1_000));
    expect(store.map.has(resumeKey("r"))).toBe(false);
    expect(takeResume("r", "/book", store, 2_500)).toBeNull();
  });

  it("is ignored once it is two minutes old, and removed all the same", () => {
    const store = memoryStore();
    leaveResume("r", note(0), store);
    expect(takeResume("r", "/book", store, RESUME_MAX_AGE_MS)).toBeNull();
    expect(store.map.size).toBe(0);
  });

  it("is ignored on a page other than the one it was written for (a redirect), and removed all the same", () => {
    const store = memoryStore();
    leaveResume("r", note(0), store);
    expect(takeResume("r", "/login", store, 10)).toBeNull();
    expect(store.map.size).toBe(0);
    // The query is not the path: `/book?x=1` is still `/book`.
    leaveResume("r", note(0, `${ORIGIN}/book?x=1`), store);
    expect(takeResume("r", "/book", store, 10)).not.toBeNull();
  });

  it("a visitor who went by themselves takes it to any page of the site", () => {
    const store = memoryStore();
    leaveResume("r", note(0, ""), store);
    expect(takeResume("r", "/anything", store, 10)).toEqual(note(0, ""));
    expect(continuation("how much?", "/two", "visitor: how much?", true)).toContain('The visitor went to /two before you had answered: "how much?". Answer that now.');
    // They may have pressed Send on a request just before: never sent twice.
    expect(continuation("q", "/two", "", true)).toContain("look at their requests before you send or change it again");
  });

  it("the page going, by any link, parks the question, what was typed, and opens nothing the visitor had closed", () => {
    const gone = panelSource.slice(panelSource.indexOf('window.addEventListener("pagehide"'), panelSource.indexOf('window.addEventListener("pageshow"'));
    expect(gone).toContain("draft: input.value");
    expect(gone).toContain('leaveResume(deps.ref, { at: Date.now(), url: "", question: lastQuestion });');
    expect(gone.indexOf("park(")).toBeLessThan(gone.indexOf("left = true;"));
    expect(panelSource).toContain("if (resume.url) setOpen(true);");
    const asked = panelSource.slice(panelSource.indexOf("    lastQuestion = question;\n"), panelSource.indexOf("// SENT BEFORE THE FIRST OPEN WAS READY"));
    expect(asked).toContain("if (!left) park(deps.ref, { open, transcript });");
  });

  it("is one per site: another ref's note is not this one's", () => {
    const store = memoryStore();
    leaveResume("other", note(0), store);
    expect(takeResume("r", "/book", store, 10)).toBeNull();
    expect(store.map.has(resumeKey("other"))).toBe(true);
  });

  it("keeps the visitor's question across the load: the cut turn is not an unsent line, and the old page never re-parks (2026-10-01)", () => {
    // The load aborts the brain request; read as a failed send, it took the question OUT of the transcript
    // and the `finally` parked that over what `leaving` had parked, so the next page showed the answer alone.
    const leaving = panelSource.slice(panelSource.indexOf("leaving: (url) => {"), panelSource.indexOf("repaint: paintStrings,"));
    expect(leaving).toContain("left = true;\n      setTimeout(() => (left = false), 5000);");
    expect(leaving.indexOf("left = true;")).toBeLessThan(leaving.indexOf("park(deps.ref"));
    expect(panelSource).toContain("if (failed && !left) {\n          keepUnsent(mine, question, pic, failed);");
    expect(panelSource).toContain("if (!left) park(deps.ref, { open, transcript });");
    expect(panelSource).not.toMatch(/\n\s+if \(failed\) keepUnsent\(/);
  });

  it("is only ever left mid-model-turn, and cleared with the conversation", () => {
    const leaving = panelSource.slice(panelSource.indexOf("leaving: (url) => {"), panelSource.indexOf("repaint: paintStrings,"));
    expect(leaving).toContain("if (busy && brain) leaveResume(deps.ref, { at: Date.now(), url, question: lastQuestion });");
    expect(loaderSource).toContain("beforeOpen: (url) => panel?.leaving(url),");
    const clear = readFileSync(new URL("../../embed/src/clear.ts", import.meta.url), "utf8");
    expect(clear).toContain("memory.session.removeItem(resumeKey(memory.ref));");
  });
});

describe("the hidden continuation", () => {
  it("runs once the brain had its chance and the connection's hold is over", async () => {
    const order: string[] = [];
    let release!: () => void;
    const settled = new Promise<void>((r) => (release = r));
    const run = vi.fn(async () => void order.push("run"));
    const going = carryOn({
      settled,
      held: () => (order.push("held"), Promise.resolve(true)),
      can: () => true,
      run,
    });
    await Promise.resolve();
    expect(run).not.toHaveBeenCalled();
    release();
    await going;
    expect(order).toEqual(["held", "run"]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("does not run without a brain (the site search): the note is simply gone", async () => {
    const run = vi.fn(async () => {});
    await carryOn({ settled: Promise.resolve(), held: () => null, can: () => false, run });
    expect(run).not.toHaveBeenCalled();
    const block = panelSource.slice(panelSource.indexOf("const resume = takeResume("), panelSource.indexOf("  return {\n    open: () => setOpen(true),"));
    expect(block).toContain("can: () => !!brain && !busy && !hiddenHere && !deps.answerBlocked?.(),");
    // A page the owner hid the widget on is no way in, for this as for everything else.
    expect(block).toContain("if (resume && !hiddenHere) {");
  });

  it("is never drawn or parked as a visitor line: it goes to the brain alone", () => {
    const block = panelSource.slice(panelSource.indexOf("const resume = takeResume("), panelSource.indexOf("  return {\n    open: () => setOpen(true),"));
    expect(block).toContain('await answerWithBrain("", active, () => active.resume(resume.question, location.pathname, transcriptFor(1500).text, !resume.url));');
    expect(block).not.toContain('say("me"');
    expect(block).not.toContain("ask(");
    expect(block).not.toContain('"visitor"');
    expect(block).not.toMatch(/who: "me"/);
    // `answerWithBrain` itself draws only the agent's bubble and remembers only the agent's answer.
    const answer = panelSource.slice(panelSource.indexOf("const answerWithBrain = async"), panelSource.indexOf("const answerWithoutBrain = async"));
    expect(answer).not.toContain('say("me"');
    expect(answer).not.toContain('who: "me"');
    expect(answer).not.toContain('"visitor"');
  });

  it("says which page was opened for which question, and puts that in the brain's history", async () => {
    const seen: ChatRequest[] = [];
    const reply: ChatResponse = { message: { role: "assistant", content: "Here is the form." }, finishReason: "stop" };
    const provider: ModelProvider = {
      id: "test",
      async models() {
        return [{ id: "test", label: "Test", class: "small", local: true, supportsTools: true }];
      },
      async chat(req) {
        seen.push(req);
        return reply;
      },
      async *stream(req): AsyncIterable<ChatChunk> {
        yield { type: "done", response: await this.chat(req) };
      },
      async readiness() {
        return { ready: true };
      },
    };
    const brain = createBrain({
      provider,
      tools: [],
      systemContext: () => "",
      origin: ORIGIN,
      askPermission: async () => ({ allowed: false }),
      onEvent: () => {},
    });
    const result = await brain.resume("how do I book?", "/book", "visitor: how do I book?\nagent: Opening the booking page.");
    expect(result.text).toBe("Here is the form.");
    const users = seen[0]!.messages.filter((m) => m.role === "user").map((m) => m.content);
    expect(users.at(-1)).toBe(continuation("how do I book?", "/book", "visitor: how do I book?\nagent: Opening the booking page."));
    expect(users.at(-1)).toContain('You opened /book to continue the visitor\'s request: "how do I book?"');
    expect(users.at(-1)).toContain("page_current");
    expect(users.at(-1)).toContain("Do not repeat what you already said.");
    expect(users.at(-1)).toContain("agent: Opening the booking page.");
  });

  it("carries no recap line when there is nothing parked", () => {
    expect(continuation("q", "/x", "")).toMatch(/^\(You opened \/x/);
  });
});
