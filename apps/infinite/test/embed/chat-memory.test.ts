/**
 * THE CHAT REMEMBERS THE CONVERSATION (2026-12-25), and one long question no longer ends it.
 *
 * Until this day every question reached the model alone: "and for a whole year?" was a first question. These hold the
 * three halves: what is remembered (`history.ts`), that it reaches the model (`brain-impl.ts`, on the real runtime),
 * and that a request is made to fit the workspace brain's door (`overblast/fit-body.ts`).
 */
import { readFileSync } from "node:fs";
import type { ChatRequest, ChatResponse, ModelProvider } from "@00/agent-models";
import { describe, expect, it } from "vitest";
import { createBrain } from "../../embed/src/brain-impl.js";
import { HISTORY_CHARS, HISTORY_ROW_CHARS, historyOf, type SaidRow } from "../../embed/src/history.js";
import { FIT_MAX_BYTES, FIT_MAX_MESSAGES, SHORTENED, fitBody } from "../../embed/src/overblast/fit-body.js";

const me = (text: string): SaidRow => ({ who: "me", text });
const them = (text: string): SaidRow => ({ who: "them", text });
const src = (path: string): string => readFileSync(new URL(`../../embed/src/${path}`, import.meta.url), "utf8");

describe("what is remembered", () => {
  it("is the conversation without the question being asked, and without the panel's own lines", () => {
    const rows = [me("What does Solo cost?"), { who: "status", text: "looking…" } as SaidRow, them("24.99 a month."), me("And a year?")];
    expect(historyOf(rows, HISTORY_CHARS)).toEqual([
      { role: "user", content: "What does Solo cost?" },
      { role: "assistant", content: "24.99 a month." },
    ]);
  });

  it("keeps the newest that fit, opens on the visitor, and caps one long line", () => {
    const rows = [me("first"), them("a".repeat(400)), me("second"), them("short"), me("now")];
    expect(historyOf(rows, 30).map((m) => m.content)).toEqual(["second", "short"]);
    const long = historyOf([me("q"), them("b".repeat(HISTORY_ROW_CHARS + 500)), me("now")], HISTORY_CHARS);
    expect(long[1]!.content.length).toBeLessThan(HISTORY_ROW_CHARS + 10);
    expect(historyOf([], HISTORY_CHARS)).toEqual([]);
    expect(historyOf([me("only")], HISTORY_CHARS)).toEqual([]);
  });
});

describe("the model is told", () => {
  function provider(local: boolean): ModelProvider & { seen: ChatRequest[] } {
    const seen: ChatRequest[] = [];
    const answer: ChatResponse = { message: { role: "assistant", content: "ok" }, finishReason: "stop" };
    return {
      id: "p", seen,
      async models() { return [{ id: "p", label: "P", class: "small", local, supportsTools: true }]; },
      async chat(req) { seen.push(structuredClone({ ...req, signal: undefined })); return answer; },
      async *stream(req) { yield { type: "done", response: await this.chat(req) }; },
      async readiness() { return { ready: true }; },
    };
  }
  const brainOn = (p: ModelProvider, rows: SaidRow[]) =>
    createBrain({ provider: p, tools: [], systemContext: () => "", history: () => rows, origin: "https://shop.example", askPermission: async () => ({ allowed: false }), onEvent: () => {} });

  it("the earlier question and answer arrive before the new question", async () => {
    const p = provider(false);
    await brainOn(p, [me("What does Solo cost?"), them("24.99 a month."), me("And a year?")]).ask("And a year?");
    const said = p.seen[0]!.messages.filter((m) => m.role !== "system").map((m) => [m.role, m.content]);
    expect(said).toEqual([["user", "What does Solo cost?"], ["assistant", "24.99 a month."], ["user", "And a year?"]]);
  });

  it("a model in the visitor's own browser is given less of it", async () => {
    const rows = Array.from({ length: 10 }, (_, i) => [me(`q${i} ${"x".repeat(300)}`), them(`a${i} ${"y".repeat(300)}`)]).flat();
    const [near, far] = [provider(true), provider(false)];
    await brainOn(near, [...rows, me("now")]).ask("now");
    await brainOn(far, [...rows, me("now")]).ask("now");
    expect(near.seen[0]!.messages.length).toBeGreaterThan(2);
    expect(near.seen[0]!.messages.length).toBeLessThan(far.seen[0]!.messages.length);
  });

  it("a turn carried over a page load is not told the conversation twice", async () => {
    const p = provider(false);
    await brainOn(p, [me("Where are prices?"), them("I will open them.")]).resume("Where are prices?", "/pricing", "visitor: Where are prices?");
    expect(p.seen[0]!.messages.filter((m) => m.role !== "system")).toHaveLength(1);
  });

  it("both brains the loader builds are given the panel's transcript", () => {
    expect(src("loader.ts").match(/history: \(\) => panel\?\.transcript \?\? \[\]/g)).toHaveLength(2);
  });
});

describe("a request is made to fit", () => {
  const size = (s: string): number => new TextEncoder().encode(s).byteLength;
  const call = (id: string) => ({ role: "assistant", content: "", tool_calls: [{ id, type: "function", function: { name: "business_info", arguments: "{}" } }] });
  const result = (id: string, n: number) => ({ role: "tool", tool_call_id: id, content: "é".repeat(n) });

  it("leaves one that fits exactly as it was written", () => {
    const body = JSON.stringify({ stream: true, messages: [{ role: "system", content: "s" }, { role: "user", content: "hi" }] });
    expect(fitBody(body)).toBe(body);
    expect(fitBody("not json")).toBe("not json");
  });

  it("lets the oldest conversation go first, never the question", () => {
    const old = Array.from({ length: 80 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `line ${i}` }));
    const out = JSON.parse(fitBody(JSON.stringify({ messages: [{ role: "system", content: "s" }, ...old, { role: "user", content: "the question" }] })));
    expect(out.messages.length).toBeLessThanOrEqual(FIT_MAX_MESSAGES);
    expect(out.messages[0].content).toBe("s");
    expect(out.messages.at(-1).content).toBe("the question");
    expect(out.messages.at(-2).content).toBe("line 79");
  });

  it("shortens the oldest readings of one question, and every call keeps its result", () => {
    const body = JSON.stringify({ messages: [{ role: "system", content: "s".repeat(8000) }, { role: "user", content: "q" }, call("a"), result("a", 14000), call("b"), result("b", 14000)] });
    expect(size(body)).toBeGreaterThan(FIT_MAX_BYTES);
    const fitted = fitBody(body);
    expect(size(fitted)).toBeLessThanOrEqual(FIT_MAX_BYTES);
    const m = JSON.parse(fitted).messages;
    expect(m).toHaveLength(6);
    expect(m[3].content.endsWith(SHORTENED)).toBe(true);
    expect(m[5].content).toHaveLength(14000);
    expect(m[1].content).toBe("q");
  });

  it("is what the workspace provider signs and sends", () => {
    const provider = src("overblast/provider.ts");
    expect(provider).toContain("fitBody(init.body)");
    expect(provider.match(/\.\.\.\(body \? \{ body \} : \{\}\)/g)).toHaveLength(2);
  });

  it("stays under the door's own numbers", () => {
    expect(FIT_MAX_BYTES).toBeLessThan(48 * 1024);
    expect(FIT_MAX_MESSAGES).toBeLessThan(64);
  });

  it("a question too long for the door leaves the brain for the next one", () => {
    expect(src("loader.ts")).toContain('if (refusal.code === "too_large" && workspaceBrain) return panel?.useBrain(workspaceBrain, refusal.sentence);');
  });
});

describe("a workspace's agent answers", () => {
  it("an iPhone's visitor is not told that no local brain fits", () => {
    const panel = readFileSync(new URL("../../embed/src/panel/panel.ts", import.meta.url), "utf8");
    const use = panel.slice(panel.indexOf("useBrain: (next, note) => {"), panel.indexOf("ownerPresence: (info) => {"));
    expect(use).toContain("if (next && !local && !offerBusy && (deps.localAi.blocked || !deps.config.tools?.localAi)) {\n        offerCard?.remove();\n        offerCard = offerBox = null;");
  });
});
