/**
 * PAGE PROMPTS ON A CUSTOMER'S WEBSITE (2026-09-27): the line the chat says by itself, and its 1-to-5 question.
 *
 * The rules are the hosted chat's, so the cases below are its cases: the token's shape, the page,
 * show / wait / skip, once per visitor, never while typing, never after the visitor wrote, text only, the
 * answer and its refusals. What is the embed's own is the doors (the app's, not the workspace's), the page
 * (`location.pathname`, known rather than guessed), and the hand-off to the transcript turn through
 * `prompts/engage.ts`.
 *
 * No document: the controller is handed the page's pieces, and `prompts/view.ts` (the DOM) is not run here.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  COMMENT_MAX,
  RETRY_MS,
  TOKEN_RE,
  TYPING_QUIET_MS,
  bubbleText,
  decide,
  dueAt,
  feedbackBody,
  modelLine,
  pagePath,
  promptToken,
  readPrompt,
  refusalLine,
  resolveQuery,
  seenKey,
  shownRef,
} from "../../embed/src/prompts/model.js";
import { createPromptController, type Answer, type PromptDeps } from "../../embed/src/prompts/controller.js";
import { pagePromptLine, setPromptEngagement, takePagePrompt } from "../../embed/src/prompts/engage.js";
import { createTranscriptPoster, createTurnJoiner } from "../../embed/src/overblast/transcript.js";
import type { WorkspaceDoor } from "../../embed/src/overblast/wire.js";

const TOKEN = "abcdefgh.ABCDEFGHIJKLMNOPQRSTUV";
const APP = "iaa_shop_1234";

afterEach(() => setPromptEngagement(null));

describe("the pure half", () => {
  it("reads the token off the page's own query, shape-checked, and nothing malformed", () => {
    expect(promptToken(`?obp=${TOKEN}`)).toBe(TOKEN);
    expect(promptToken(`?utm_source=sms&obp=${TOKEN}&x=1`)).toBe(TOKEN);
    expect(promptToken(`?obp=${encodeURIComponent(` ${TOKEN} `)}`)).toBe(TOKEN);
    // An id with a letter the alphabet leaves out (i, l, o, 0, 1), a short tag, anything else.
    for (const bad of ["?obp=abcdefgi.ABCDEFGHIJKLMNOPQRSTUV", "?obp=abcdefgh.short", "?obp=", "?x=1", "", "?obp=<script>"]) {
      expect(promptToken(bad), bad).toBe("");
    }
    expect(TOKEN_RE.test(TOKEN)).toBe(true);
  });

  it("sends the page as a path only: no query, no fragment, at most 300 characters", () => {
    expect(pagePath("/pricing")).toBe("/pricing");
    expect(pagePath("/order?email=a@b.c#x")).toBe("/order");
    expect(pagePath("")).toBe("/");
    expect(pagePath(`/${"a".repeat(400)}`)).toHaveLength(300);
    expect(resolveQuery(TOKEN, "/pricing")).toBe(`?obp=${TOKEN}&page=%2Fpricing`);
    expect(resolveQuery("", "/pricing")).toBe("?page=%2Fpricing");
  });

  it("re-types the worker's answer, and refuses anything that is not a prompt with something to say", () => {
    expect(readPrompt({ prompt: { id: "r_abcd1234", source: "rule", message: "Hi", delaySeconds: 2, feedback: null } })).toEqual({
      id: "r_abcd1234",
      source: "rule",
      message: "Hi",
      delaySeconds: 2,
      feedback: null,
    });
    // A question-only prompt is a prompt; the scale is ours, fixed at five.
    expect(readPrompt({ prompt: { id: "abcdefgh", source: "link", message: "", delaySeconds: 99, feedback: { question: "How was it?", scale: 10 } } })).toEqual({
      id: "abcdefgh",
      source: "link",
      message: "",
      delaySeconds: 60,
      feedback: { question: "How was it?", scale: 5 },
    });
    expect(readPrompt({ prompt: { id: "abcdefgh", source: "link", message: "x" } })?.delaySeconds).toBe(4);
    for (const bad of [
      { prompt: null },
      {},
      null,
      { prompt: { id: "x", source: "other", message: "Hi" } },
      { prompt: { id: "has space", source: "rule", message: "Hi" } },
      { prompt: { id: "r_abcd1234", source: "rule", message: "" } },
      { prompt: { id: "r_abcd1234", source: "rule", message: 4 } },
      { prompt: { id: "r_abcd1234", source: "rule", message: "m".repeat(281) } },
    ]) {
      expect(readPrompt(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it("show, wait or skip: the hosted chat's rules, one by one", () => {
    const base = { now: 10_000, dueAt: 5_000, seen: false, spoke: false, visible: true, draft: false, lastKeyAt: 0 };
    expect(decide(base)).toEqual({ action: "show", ms: 0 });
    expect(decide({ ...base, seen: true }).action).toBe("skip");
    expect(decide({ ...base, spoke: true }).action).toBe("skip");
    expect(decide({ ...base, now: 1_000 })).toEqual({ action: "wait", ms: 4_000 });
    expect(decide({ ...base, visible: false })).toEqual({ action: "wait", ms: RETRY_MS });
    expect(decide({ ...base, draft: true })).toEqual({ action: "wait", ms: RETRY_MS });
    expect(decide({ ...base, lastKeyAt: 10_000 - TYPING_QUIET_MS + 1 }).action).toBe("wait");
    expect(decide({ ...base, lastKeyAt: 10_000 - TYPING_QUIET_MS }).action).toBe("show");
  });

  it("is due after the delay, clamped to 0..60 seconds", () => {
    expect(dueAt(1_000, 4)).toBe(5_000);
    expect(dueAt(0, 600)).toBe(60_000);
    expect(dueAt(0, -3)).toBe(0);
  });

  it("names a link with its token (the worker verifies it again) and a rule by id alone", () => {
    expect(shownRef({ id: "abcdefgh", source: "link" }, TOKEN, "/p")).toEqual({ id: "abcdefgh", source: "link", token: TOKEN, page: "/p" });
    expect(shownRef({ id: "r_abcd1234", source: "rule" }, TOKEN, "/p")).toEqual({ id: "r_abcd1234", source: "rule", page: "/p" });
  });

  it("says the message, or the question alone for a question-only prompt", () => {
    expect(bubbleText({ message: "Hi Maria", feedback: { question: "Q?", scale: 5 } })).toBe("Hi Maria");
    expect(bubbleText({ message: "", feedback: { question: "Q?", scale: 5 } })).toBe("Q?");
    expect(modelLine({ message: "Hi\nthere", feedback: null })).toContain('"Hi there"');
  });

  it("builds the answer's body: the reference, the score and a trimmed, clipped comment or none", () => {
    const ref = { id: "r_abcd1234", source: "rule" as const, page: "/" };
    expect(feedbackBody(ref, 4, "  ")).toEqual({ prompt: ref, score: 4 });
    expect(feedbackBody(ref, 5, " great ")).toEqual({ prompt: ref, score: 5, comment: "great" });
    expect(feedbackBody(ref, 5, "x".repeat(900)).comment).toHaveLength(COMMENT_MAX);
  });

  it("thanks a second answer rather than calling it an error, and has a sentence for the rest", () => {
    expect(refusalLine(409)).toBeNull();
    expect(refusalLine(429)).toMatch(/minute/);
    expect(refusalLine(404)).toMatch(/no longer asked/);
    expect(refusalLine(0)).toMatch(/Try again/);
  });

  it("remembers per app and per prompt", () => {
    expect(seenKey(APP, "r_abcd1234")).toBe("infinite-agent:prompt:iaa_shop_1234:r_abcd1234");
  });
});

/** A page, faked: a clock that timers advance, a storage, a composer, and the two doors. */
function page(opts: { answer?: Answer; token?: string; stored?: Record<string, string> } = {}) {
  let clock = 1_000_000;
  const timers: { at: number; fn: () => void }[] = [];
  const store: Record<string, string> = { ...(opts.stored ?? {}) };
  const queries: string[] = [];
  const sent: unknown[] = [];
  const shown: string[] = [];
  let updates = 0;
  const env = { visible: true, draft: false, spoke: false, feedback: { status: 201, body: { ok: true } } as Answer | Error };
  const deps: PromptDeps = {
    appId: APP,
    token: opts.token ?? "",
    page: "/pricing",
    resolve: async (q) => {
      queries.push(q);
      return opts.answer ?? { status: 200, body: { prompt: { id: "r_abcd1234", source: "rule", message: "Questions about plans?", delaySeconds: 4, feedback: { question: "How clear is this page?" } } } };
    },
    sendFeedback: async (body) => {
      sent.push(body);
      if (env.feedback instanceof Error) throw env.feedback;
      return env.feedback;
    },
    visible: () => env.visible,
    draft: () => env.draft,
    spoke: () => env.spoke,
    show: (p) => shown.push(p.id),
    update: () => void updates++,
    now: () => clock,
    later: (fn, ms) => {
      const t = { at: clock + ms, fn };
      timers.push(t);
      return t;
    },
    cancel: (h) => {
      const i = timers.indexOf(h as (typeof timers)[number]);
      if (i >= 0) timers.splice(i, 1);
    },
    storage: { get: (k) => store[k] ?? null, set: (k, v) => void (store[k] = v) },
  };
  /** Move the clock on, firing whatever falls due, in order. */
  const advance = (ms: number): void => {
    const end = clock + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (!next || next.at > end) break;
      timers.shift();
      clock = next.at;
      next.fn();
    }
    clock = end;
  };
  return { deps, env, store, queries, sent, shown, advance, updates: () => updates, tick: (ms: number) => (clock += ms) };
}

describe("the controller", () => {
  it("asks for this page, waits the delay, shows once and remembers it for this visitor", async () => {
    const p = page({ token: TOKEN });
    const ctl = createPromptController(p.deps);
    await ctl.start();
    expect(p.queries).toEqual([`?obp=${TOKEN}&page=%2Fpricing`]);
    p.advance(3_999);
    expect(p.shown).toEqual([]);
    p.advance(1);
    expect(p.shown).toEqual(["r_abcd1234"]);
    expect(p.store[seenKey(APP, "r_abcd1234")]).toBeDefined();
    p.advance(60_000);
    ctl.poke();
    expect(p.shown).toHaveLength(1);
  });

  it("asks for the page alone when the address carries no token", async () => {
    const p = page();
    await createPromptController(p.deps).start();
    expect(p.queries).toEqual(["?page=%2Fpricing"]);
  });

  it("shows nothing to a visitor who has had it, and nothing for an answer that is not a prompt", async () => {
    const seen = page({ stored: { [seenKey(APP, "r_abcd1234")]: "1" } });
    await createPromptController(seen.deps).start();
    seen.advance(10_000);
    expect(seen.shown).toEqual([]);

    for (const answer of [{ status: 404, body: {} }, { status: 200, body: { prompt: null } }, { status: 0, body: { code: "network" } }]) {
      const p = page({ answer });
      await createPromptController(p.deps).start();
      p.advance(10_000);
      expect(p.shown, JSON.stringify(answer)).toEqual([]);
    }
  });

  it("never interrupts typing, waits for a hidden tab, and never comes after the visitor wrote", async () => {
    const p = page();
    const ctl = createPromptController(p.deps);
    await ctl.start();
    p.env.draft = true;
    p.advance(6_000);
    expect(p.shown).toEqual([]);
    p.env.draft = false;
    ctl.keyed();
    p.advance(TYPING_QUIET_MS - RETRY_MS);
    expect(p.shown).toEqual([]);
    p.env.visible = false;
    p.advance(5_000);
    expect(p.shown).toEqual([]);
    p.env.visible = true;
    ctl.poke();
    expect(p.shown).toEqual(["r_abcd1234"]);

    const q = page();
    const quiet = createPromptController(q.deps);
    await quiet.start();
    q.env.spoke = true;
    q.advance(10_000);
    expect(q.shown).toEqual([]);
  });

  it("a line written before the bubble came means it never comes, and hands nothing to the turn", async () => {
    const p = page();
    const ctl = createPromptController(p.deps);
    await ctl.start();
    expect(ctl.take()).toBeNull();
    p.advance(10_000);
    expect(p.shown).toEqual([]);
  });

  it("hands its reference to the visitor's FIRST line after it, once, and tells the model what was said", async () => {
    const p = page({ token: TOKEN, answer: { status: 200, body: { prompt: { id: "abcdefgh", source: "link", message: "Hi Maria, how was your stay?", delaySeconds: 0, feedback: null } } } });
    const ctl = createPromptController(p.deps);
    expect(ctl.line()).toBe("");
    await ctl.start();
    expect(p.shown).toEqual(["abcdefgh"]);
    expect(ctl.line()).toContain("Hi Maria, how was your stay?");
    expect(ctl.take()).toEqual({ id: "abcdefgh", source: "link", token: TOKEN, page: "/pricing" });
    expect(ctl.take()).toBeNull();
  });

  it("takes one score and an optional comment, and says thanks", async () => {
    const p = page();
    const ctl = createPromptController(p.deps);
    await ctl.start();
    // Nothing is sent for a bubble that was never shown, or before a score is picked.
    await ctl.send();
    expect(p.sent).toEqual([]);
    p.advance(4_000);
    await ctl.send();
    expect(p.sent).toEqual([]);
    ctl.score(9);
    expect(ctl.state.picked).toBe(0);
    ctl.score(4);
    ctl.comment("  The table helped. ");
    await ctl.send();
    expect(p.sent).toEqual([{ prompt: { id: "r_abcd1234", source: "rule", page: "/pricing" }, score: 4, comment: "The table helped." }]);
    expect(ctl.state).toMatchObject({ answered: true, sending: false, error: "" });
    // Answered is answered: no second send, no new pick.
    ctl.score(1);
    await ctl.send();
    expect(p.sent).toHaveLength(1);
    expect(ctl.state.picked).toBe(4);
    expect(p.updates()).toBeGreaterThan(0);
  });

  it("thanks a visitor who already answered, and keeps the buttons with a sentence for a refusal", async () => {
    const dup = page();
    dup.env.feedback = { status: 409, body: { code: "already_answered" } };
    const a = createPromptController(dup.deps);
    await a.start();
    dup.advance(4_000);
    a.score(5);
    await a.send();
    expect(a.state.answered).toBe(true);

    const busy = page();
    busy.env.feedback = { status: 429, body: {} };
    const b = createPromptController(busy.deps);
    await b.start();
    busy.advance(4_000);
    b.score(2);
    await b.send();
    expect(b.state).toMatchObject({ answered: false, sending: false, error: refusalLine(429) });

    const down = page();
    down.env.feedback = new Error("offline");
    const c = createPromptController(down.deps);
    await c.start();
    down.advance(4_000);
    c.score(3);
    await c.send();
    expect(c.state.error).toBe(refusalLine(0));
  });
});

describe("the hand-off to the workspace module (`prompts/engage.ts`)", () => {
  const BASE = "https://registry.test/infinite";
  const door = (calls: string[]): WorkspaceDoor => ({
    base: BASE,
    appId: APP,
    fetchImpl: (async (_url: string, init: RequestInit) => {
      calls.push(String(init.body));
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch,
    sign: async () => ({ "X-Infinite-Device": "iad_this_browser" }),
  });

  it("is empty with no prompt module", () => {
    expect(takePagePrompt()).toBeNull();
    expect(pagePromptLine()).toBe("");
  });

  it("puts the reference on the turn of the line that answered the bubble, and on no other", async () => {
    const p = page({ answer: { status: 200, body: { prompt: { id: "r_abcd1234", source: "rule", message: "Need a hand?", delaySeconds: 0, feedback: null } } } });
    const ctl = createPromptController(p.deps);
    setPromptEngagement(ctl);
    await ctl.start();
    expect(pagePromptLine()).toContain("Need a hand?");

    const calls: string[] = [];
    const joiner = createTurnJoiner({ poster: createTranscriptPoster({ door: door(calls), turnId: () => "turn_abcdefgh" }), page: () => "/pricing" });
    joiner.visitor("yes, the plans");
    joiner.agent("Here they are.");
    joiner.visitor("thanks");
    joiner.flush();
    await new Promise((r) => setTimeout(r, 0));
    const bodies = calls.map((c) => JSON.parse(c) as Record<string, unknown>);
    expect(bodies[0]).toMatchObject({ visitor: "yes, the plans", agent: "Here they are.", pagePrompt: { id: "r_abcd1234", source: "rule", page: "/pricing" } });
    expect(bodies[1]).not.toHaveProperty("pagePrompt");
  });
});

/**
 * THE WORKER'S OWN NUMBERS, read from the sibling checkout when it is there (it is not on the Linux leg).
 * The token's shape and the two lengths are what the embed checks before it sends anything.
 */
const WORKER = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../server/worker/src/social/webchat-page-prompts.ts");
describe.skipIf(!existsSync(WORKER))("drift against server's webchat-page-prompts.ts", () => {
  it("has the same token shape and comment limit", () => {
    const source = readFileSync(WORKER, "utf8");
    expect(source).toContain("const TOKEN_RE = /^([a-hj-km-np-z2-9]{8})\\.([A-Za-z0-9_-]{22})$/;");
    expect(source).toMatch(new RegExp(`commentMax: ${COMMENT_MAX},`));
    expect(source).toContain("export const FEEDBACK_SCALE = 5;");
  });
});
